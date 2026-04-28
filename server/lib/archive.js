/**
 * 数据归档和轮转策略
 * DB-5: 数据分区策略（SQLite 通过归档实现）
 */

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

/**
 * 归档配置
 */
const ARCHIVE_CONFIG = {
  // 归档目录
  archiveDir: process.env.ARCHIVE_DIR || path.join(__dirname, '../../archives'),
  
  // 需要归档的表配置
  tables: {
    operation_logs: {
      retentionDays: 90,
      dateColumn: 'created_at',
      batchSize: 10000
    },
    alert_history: {
      retentionDays: 30,
      dateColumn: 'created_at',
      batchSize: 5000
    },
    notification_log: {
      retentionDays: 30,
      dateColumn: 'created_at',
      batchSize: 5000
    },
    login_log: {
      retentionDays: 180,
      dateColumn: 'login_time',
      batchSize: 5000
    },
    system_logs: {
      retentionDays: 30,
      dateColumn: 'created_at',
      batchSize: 10000
    }
  },
  
  // 归档文件命名格式
  getArchiveFilename: (table, startDate, endDate) => {
    const start = startDate.toISOString().split('T')[0];
    const end = endDate.toISOString().split('T')[0];
    return `${table}_${start}_to_${end}.db`;
  }
};

/**
 * 归档管理器
 */
class ArchiveManager {
  constructor(db, config = ARCHIVE_CONFIG) {
    this.db = db;
    this.config = config;
    this.ensureArchiveDir();
  }

  /**
   * 确保归档目录存在
   */
  ensureArchiveDir() {
    if (!fs.existsSync(this.config.archiveDir)) {
      fs.mkdirSync(this.config.archiveDir, { recursive: true });
    }
  }

  /**
   * 获取表的数据范围
   */
  getTableDateRange(table, dateColumn) {
    const result = this.db.exec(`
      SELECT 
        MIN(${dateColumn}) as min_date,
        MAX(${dateColumn}) as max_date,
        COUNT(*) as total_count
      FROM ${table}
      WHERE ${dateColumn} IS NOT NULL
    `);

    if (!result[0] || !result[0].values[0]) {
      return null;
    }

    const [minDate, maxDate, totalCount] = result[0].values[0];
    
    return {
      minDate: minDate ? new Date(minDate) : null,
      maxDate: maxDate ? new Date(maxDate) : null,
      totalCount
    };
  }

  /**
   * 归档旧数据
   */
  async archiveTable(table) {
    const tableConfig = this.config.tables[table];
    if (!tableConfig) {
      throw new Error(`Unknown table: ${table}`);
    }

    const { retentionDays, dateColumn, batchSize } = tableConfig;
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    console.log(`[Archive] Archiving ${table} before ${cutoffDate.toISOString()}`);

    // 获取需要归档的数据量
    const countResult = this.db.exec(`
      SELECT COUNT(*) FROM ${table}
      WHERE ${dateColumn} < '${cutoffDate.toISOString()}'
    `);

    const totalCount = countResult[0]?.values[0]?.[0] || 0;
    
    if (totalCount === 0) {
      console.log(`[Archive] No data to archive for ${table}`);
      return { archived: 0 };
    }

    console.log(`[Archive] Found ${totalCount} records to archive`);

    // 创建归档数据库
    const SQL = await initSqlJs();
    const archiveDb = new SQL.Database();

    // 获取原表结构
    const schemaResult = this.db.exec(`
      SELECT sql FROM sqlite_master 
      WHERE type='table' AND name='${table}'
    `);

    if (schemaResult[0]?.values[0]?.[0]) {
      // 创建归档表
      archiveDb.run(schemaResult[0].values[0][0]);
    }

    // 分批复制数据
    let archivedCount = 0;
    let offset = 0;

    while (offset < totalCount) {
      const batchResult = this.db.exec(`
        SELECT * FROM ${table}
        WHERE ${dateColumn} < '${cutoffDate.toISOString()}'
        LIMIT ${batchSize} OFFSET ${offset}
      `);

      if (!batchResult[0] || batchResult[0].values.length === 0) {
        break;
      }

      // 插入到归档库
      const columns = batchResult[0].columns;
      const placeholders = columns.map(() => '?').join(', ');
      const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;

      for (const row of batchResult[0].values) {
        archiveDb.run(insertSql, row);
        archivedCount++;
      }

      offset += batchSize;
      console.log(`[Archive] Archived ${archivedCount}/${totalCount} records`);
    }

    // 保存归档文件
    const range = this.getTableDateRange(table, dateColumn);
    const archiveFilename = this.config.getArchiveFilename(
      table,
      range.minDate || new Date(),
      cutoffDate
    );
    const archivePath = path.join(this.config.archiveDir, archiveFilename);

    fs.writeFileSync(archivePath, Buffer.from(archiveDb.export()));
    console.log(`[Archive] Saved to ${archivePath}`);

    // 删除已归档的数据
    this.db.run(`
      DELETE FROM ${table}
      WHERE ${dateColumn} < '${cutoffDate.toISOString()}'
    `);

    console.log(`[Archive] Deleted ${archivedCount} records from main database`);

    return {
      archived: archivedCount,
      file: archivePath
    };
  }

  /**
   * 归档所有配置的表
   */
  async archiveAll() {
    const results = {};
    
    for (const table of Object.keys(this.config.tables)) {
      try {
        results[table] = await this.archiveTable(table);
      } catch (error) {
        console.error(`[Archive] Failed to archive ${table}:`, error);
        results[table] = { error: error.message };
      }
    }

    return results;
  }

  /**
   * 恢复归档数据
   */
  async restoreArchive(archiveFile, table, options = {}) {
    const { merge = false, deleteAfter = false } = options;
    
    const archivePath = path.join(this.config.archiveDir, archiveFile);
    if (!fs.existsSync(archivePath)) {
      throw new Error(`Archive file not found: ${archivePath}`);
    }

    const SQL = await initSqlJs();
    const archiveData = fs.readFileSync(archivePath);
    const archiveDb = new SQL.Database(archiveData);

    // 如果不合并，先清空目标表
    if (!merge) {
      this.db.run(`DELETE FROM ${table}`);
    }

    // 复制数据
    const result = archiveDb.exec(`SELECT * FROM ${table}`);
    if (result[0]) {
      const columns = result[0].columns;
      const placeholders = columns.map(() => '?').join(', ');
      const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;

      for (const row of result[0].values) {
        this.db.run(insertSql, row);
      }
    }

    if (deleteAfter) {
      fs.unlinkSync(archivePath);
    }

    return { restored: result[0]?.values.length || 0 };
  }

  /**
   * 列出归档文件
   */
  listArchives(table = null) {
    const files = fs.readdirSync(this.config.archiveDir);
    
    let archives = files
      .filter(f => f.endsWith('.db'))
      .map(f => {
        const stats = fs.statSync(path.join(this.config.archiveDir, f));
        return {
          filename: f,
          size: stats.size,
          created: stats.birthtime,
          table: f.split('_')[0]
        };
      });

    if (table) {
      archives = archives.filter(a => a.table === table);
    }

    return archives;
  }

  /**
   * 清理过期归档
   */
  cleanOldArchives(maxAgeDays = 365) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - maxAgeDays);

    const archives = this.listArchives();
    const deleted = [];

    for (const archive of archives) {
      if (archive.created < cutoffDate) {
        const filePath = path.join(this.config.archiveDir, archive.filename);
        fs.unlinkSync(filePath);
        deleted.push(archive.filename);
        console.log(`[Archive] Deleted old archive: ${archive.filename}`);
      }
    }

    return deleted;
  }

  /**
   * 获取归档统计
   */
  getStats() {
    const archives = this.listArchives();
    const totalSize = archives.reduce((sum, a) => sum + a.size, 0);

    return {
      totalArchives: archives.length,
      totalSize,
      totalSizeMB: (totalSize / 1024 / 1024).toFixed(2),
      byTable: archives.reduce((acc, a) => {
        acc[a.table] = (acc[a.table] || 0) + 1;
        return acc;
      }, {})
    };
  }
}

/**
 * 定期归档调度
 */
function scheduleArchiving(db, intervalHours = 24) {
  const archiveManager = new ArchiveManager(db);

  const run = async () => {
    console.log('[Archive] Starting scheduled archiving...');
    try {
      const results = await archiveManager.archiveAll();
      console.log('[Archive] Archiving completed:', results);
    } catch (error) {
      console.error('[Archive] Archiving failed:', error);
    }
  };

  // 初始运行
  run();

  // 定期运行
  const interval = setInterval(run, intervalHours * 60 * 60 * 1000);

  return {
    stop: () => clearInterval(interval),
    runNow: run,
    manager: archiveManager
  };
}

module.exports = {
  ArchiveManager,
  ARCHIVE_CONFIG,
  scheduleArchiving
};
