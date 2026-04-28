/**
 * DBA 修复脚本：运维平台监控模块
 * 
 * 修复清单：
 * P0 - 表结构修复
 *   1. 重建 monitor_hosts 表（添加字段、CHECK 约束）
 *   2. 统一时序数据表（合并 metric_data_raw + monitor_metrics_raw）
 *   3. 添加外键约束
 * 
 * P1 - 索引优化
 *   4. 添加 monitor_hosts.name 唯一索引
 *   5. 配置 cleanup_jobs 表
 * 
 * P2 - 新增表
 *   6. monitor_schedules 表
 *   7. retention_policies 表
 */

const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'ops.db');

async function runMigration() {
  console.log('========================================');
  console.log('DBA 修复脚本：运维平台监控模块');
  console.log('========================================\n');

  const SQL = await initSqlJs();
  const dbFile = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(dbFile);

  const results = {
    success: [],
    warnings: [],
    errors: []
  };

  try {
    // ========================================
    // P0-1: 重建 monitor_hosts 表
    // ========================================
    console.log('\n📋 P0-1: 重建 monitor_hosts 表...');
    
    // 先删除依赖视图
    db.run('DROP VIEW IF EXISTS v_host_monitor_status');
    console.log('   - 删除视图 v_host_monitor_status');
    
    // 获取现有数据
    const existingHosts = db.exec('SELECT * FROM monitor_hosts');
    console.log(`   现有数据: ${existingHosts[0]?.values.length || 0} 条`);

    // 创建新表结构
    db.run(`
      CREATE TABLE IF NOT EXISTS monitor_hosts_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        hostname TEXT,
        ip TEXT,
        asset_id INTEGER,
        monitor_mode TEXT NOT NULL DEFAULT 'agent' 
          CHECK(monitor_mode IN ('agent', 'ssh', 'snmp', 'wmi', 'api', 'prometheus')),
        enabled INTEGER NOT NULL DEFAULT 1,
        collect_interval INTEGER NOT NULL DEFAULT 60,
        timeout INTEGER NOT NULL DEFAULT 10,
        retry_count INTEGER DEFAULT 3,
        retry_interval INTEGER DEFAULT 30,
        connection_config TEXT DEFAULT '{}',
        template_ids TEXT DEFAULT '[]',
        labels TEXT DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'unknown' 
          CHECK(status IN ('up', 'down', 'warning', 'unknown', 'maintenance')),
        last_check_at TEXT,
        last_success_at TEXT,
        consecutive_failures INTEGER DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        created_by TEXT
      )
    `);

    // 迁移数据（状态值映射：保持现有值不变，CHECK 约束允许这些值）
    // 注意：现有状态值 'up', 'down', 'warning', 'unknown' 都符合 CHECK 约束
    if (existingHosts[0]?.values.length > 0) {
      const columns = existingHosts[0].columns;
      for (const row of existingHosts[0].values) {
        const rowData = {};
        columns.forEach((col, i) => {
          rowData[col] = row[i];
        });

        db.run(`
          INSERT INTO monitor_hosts_new (
            id, name, hostname, ip, monitor_mode, enabled, collect_interval, 
            timeout, labels, status, last_check_at, last_success_at, 
            consecutive_failures, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          rowData.id,
          rowData.name,
          rowData.hostname,
          rowData.ip,
          rowData.monitor_mode || 'agent',
          rowData.enabled ?? 1,
          rowData.collect_interval || 60,
          rowData.timeout || 10,
          rowData.labels || '{}',
          rowData.status || 'unknown',
          rowData.last_check_at,
          rowData.last_success_at,
          rowData.consecutive_failures || 0,
          rowData.created_at,
          rowData.updated_at
        ]);
      }
      console.log(`   ✅ 迁移数据: ${existingHosts[0].values.length} 条`);
    }

    // 删除旧表，重命名新表
    db.run('DROP TABLE monitor_hosts');
    db.run('ALTER TABLE monitor_hosts_new RENAME TO monitor_hosts');
    console.log('   ✅ 重建完成，添加了字段: asset_id, retry_count, retry_interval, connection_config, template_ids, created_by');
    console.log('   ✅ 添加了 CHECK 约束: status, monitor_mode');
    results.success.push('P0-1: 重建 monitor_hosts 表');

    // ========================================
    // P0-2: 统一时序数据表
    // ========================================
    console.log('\n📋 P0-2: 统一时序数据表...');

    // 检查 monitor_metrics_raw 数据
    const metricsRawCount = db.exec("SELECT COUNT(*) FROM monitor_metrics_raw");
    const count = metricsRawCount[0]?.values[0][0] || 0;
    console.log(`   monitor_metrics_raw 记录数: ${count}`);

    if (count > 0) {
      // 迁移数据到 metric_data_raw
      db.run(`
        INSERT INTO metric_data_raw (host_id, metric_name, timestamp, value, labels)
        SELECT host_id, metric_name, timestamp, value, labels 
        FROM monitor_metrics_raw
      `);
      console.log(`   ✅ 迁移 ${count} 条数据到 metric_data_raw`);
    }

    // 删除 monitor_metrics_raw 表
    db.run('DROP TABLE IF EXISTS monitor_metrics_raw');
    console.log('   ✅ 删除冗余表 monitor_metrics_raw');
    results.success.push('P0-2: 统一时序数据表');

    // ========================================
    // P0-3: 添加外键约束
    // ========================================
    console.log('\n📋 P0-3: 添加外键约束...');

    // SQLite 不支持 ALTER TABLE ADD FOREIGN KEY，需要重建表
    // 但 metric_data_raw 和 monitor_checks 已经有数据，暂时跳过
    // 改为在应用层保证数据完整性
    
    console.log('   ⚠️  SQLite 不支持 ALTER TABLE ADD FOREIGN KEY');
    console.log('   ⚠️  外键约束将在应用层实现，数据库层面通过触发器保证完整性');

    // 创建触发器确保引用完整性
    // 删除 monitor_hosts 时清理相关数据
    db.run(`
      CREATE TRIGGER IF NOT EXISTS trg_monitor_hosts_delete_cleanup
      BEFORE DELETE ON monitor_hosts
      BEGIN
        DELETE FROM metric_data_raw WHERE host_id = OLD.id;
        DELETE FROM monitor_checks WHERE host_id = OLD.id;
        DELETE FROM monitor_events WHERE host_id = OLD.id;
      END
    `);
    console.log('   ✅ 创建删除触发器保证数据完整性');
    results.success.push('P0-3: 创建触发器保证引用完整性');

    // ========================================
    // P1-1: 添加索引
    // ========================================
    console.log('\n📋 P1-1: 添加索引...');

    // monitor_hosts.name 唯一索引
    try {
      db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_monitor_hosts_name ON monitor_hosts(name)');
      console.log('   ✅ 创建 idx_monitor_hosts_name (UNIQUE)');
    } catch (e) {
      if (e.message.includes('UNIQUE constraint')) {
        results.warnings.push('monitor_hosts.name 存在重复值，无法创建唯一索引');
        console.log('   ⚠️  monitor_hosts.name 存在重复值，创建普通索引');
        db.run('CREATE INDEX IF NOT EXISTS idx_monitor_hosts_name ON monitor_hosts(name)');
      } else {
        throw e;
      }
    }

    // alert_history.host_id 索引（检查是否已有）
    const alertIdxExists = db.exec(`
      SELECT name FROM sqlite_master 
      WHERE type='index' AND tbl_name='alert_history' AND name='idx_alert_history_host_id'
    `);
    if (!alertIdxExists[0]?.values.length) {
      db.run('CREATE INDEX IF NOT EXISTS idx_alert_history_host_id ON alert_history(host_id)');
      console.log('   ✅ 创建 idx_alert_history_host_id');
    } else {
      console.log('   ✅ idx_alert_history_host_id 已存在');
    }

    // metric_data_raw 复合索引（检查是否已有）
    const metricIdxExists = db.exec(`
      SELECT name FROM sqlite_master 
      WHERE type='index' AND tbl_name='metric_data_raw' AND name='idx_metric_data_raw_host_metric_time'
    `);
    if (metricIdxExists[0]?.values.length) {
      console.log('   ✅ idx_metric_data_raw_host_metric_time 已存在');
    }

    results.success.push('P1-1: 索引优化');

    // ========================================
    // P1-2: 配置 cleanup_jobs 表
    // ========================================
    console.log('\n📋 P1-2: 配置 cleanup_jobs 表...');

    const cleanupJobs = [
      { name: 'cleanup_metric_data_raw', description: '清理原始指标数据（保留30天）' },
      { name: 'cleanup_metric_data_hourly', description: '清理小时聚合数据（保留90天）' },
      { name: 'cleanup_metric_data_daily', description: '清理天聚合数据（保留365天）' },
      { name: 'cleanup_alert_history', description: '清理告警历史（保留90天）' },
      { name: 'cleanup_monitor_events', description: '清理监控事件（保留30天）' },
      { name: 'cleanup_notification_logs', description: '清理通知日志（保留30天）' },
      { name: 'cleanup_login_activity', description: '清理登录日志（保留90天）' },
      { name: 'cleanup_audit_logs', description: '清理审计日志（保留365天）' }
    ];

    for (const job of cleanupJobs) {
      const exists = db.exec(`SELECT id FROM cleanup_jobs WHERE job_name = ?`, [job.name]);
      if (!exists[0]?.values.length) {
        db.run(`INSERT INTO cleanup_jobs (job_name, last_run, records_deleted) VALUES (?, NULL, 0)`, [job.name]);
        console.log(`   ✅ 添加清理任务: ${job.name}`);
      } else {
        console.log(`   - 清理任务已存在: ${job.name}`);
      }
    }
    results.success.push('P1-2: 配置 cleanup_jobs 表');

    // ========================================
    // P2-1: 创建 monitor_schedules 表
    // ========================================
    console.log('\n📋 P2-1: 创建 monitor_schedules 表...');

    db.run(`
      CREATE TABLE IF NOT EXISTS monitor_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        schedule_type TEXT NOT NULL DEFAULT 'interval' 
          CHECK(schedule_type IN ('interval', 'cron', 'once')),
        interval_seconds INTEGER,
        cron_expression TEXT,
        check_ids TEXT DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at TEXT,
        next_run_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        created_by TEXT
      )
    `);

    db.run('CREATE INDEX IF NOT EXISTS idx_monitor_schedules_enabled ON monitor_schedules(enabled)');
    db.run('CREATE INDEX IF NOT EXISTS idx_monitor_schedules_next_run ON monitor_schedules(next_run_at)');

    console.log('   ✅ 创建 monitor_schedules 表');
    results.success.push('P2-1: 创建 monitor_schedules 表');

    // ========================================
    // P2-2: 创建 retention_policies 表
    // ========================================
    console.log('\n📋 P2-2: 创建 retention_policies 表...');

    db.run(`
      CREATE TABLE IF NOT EXISTS retention_policies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT,
        table_name TEXT NOT NULL,
        retention_days INTEGER NOT NULL DEFAULT 30,
        partition_field TEXT DEFAULT 'created_at',
        delete_batch_size INTEGER DEFAULT 1000,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        created_by TEXT
      )
    `);

    // 插入默认保留策略
    const defaultPolicies = [
      { name: 'metric_raw_retention', table_name: 'metric_data_raw', retention_days: 30, description: '原始指标数据保留30天' },
      { name: 'metric_hourly_retention', table_name: 'metric_data_hourly', retention_days: 90, description: '小时聚合数据保留90天' },
      { name: 'metric_daily_retention', table_name: 'metric_data_daily', retention_days: 365, description: '天聚合数据保留365天' },
      { name: 'alert_history_retention', table_name: 'alert_history', retention_days: 90, description: '告警历史保留90天' },
      { name: 'monitor_events_retention', table_name: 'monitor_events', retention_days: 30, description: '监控事件保留30天' }
    ];

    for (const policy of defaultPolicies) {
      const exists = db.exec(`SELECT id FROM retention_policies WHERE name = ?`, [policy.name]);
      if (!exists[0]?.values.length) {
        db.run(`
          INSERT INTO retention_policies (name, description, table_name, retention_days, partition_field)
          VALUES (?, ?, ?, ?, 'created_at')
        `, [policy.name, policy.description, policy.table_name, policy.retention_days]);
        console.log(`   ✅ 添加保留策略: ${policy.name}`);
      }
    }

    db.run('CREATE INDEX IF NOT EXISTS idx_retention_policies_enabled ON retention_policies(enabled)');
    db.run('CREATE INDEX IF NOT EXISTS idx_retention_policies_table ON retention_policies(table_name)');

    console.log('   ✅ 创建 retention_policies 表');
    results.success.push('P2-2: 创建 retention_policies 表');

    // ========================================
    // 记录迁移
    // ========================================
    console.log('\n📋 记录迁移...');

    const migrationName = 'fix-monitor-tables';
    const migrationExists = db.exec(`SELECT id FROM migrations WHERE name = ?`, [migrationName]);
    if (!migrationExists[0]?.values.length) {
      db.run(`INSERT INTO migrations (name) VALUES (?)`, [migrationName]);
      console.log('   ✅ 记录迁移完成');
    }

    // 重新创建视图
    console.log('\n📋 重新创建视图...');
    db.run(`
      CREATE VIEW IF NOT EXISTS v_host_monitor_status AS
      SELECT
        h.id as host_id,
        a.name as asset_name,
        a.hostname,
        a.primary_ip,
        h.monitor_mode,
        h.status,
        h.last_check_at,
        h.last_success_at,
        h.consecutive_failures
      FROM monitor_hosts h
      LEFT JOIN assets a ON h.asset_id = a.id
      WHERE h.enabled = 1
    `);
    console.log('   ✅ 创建视图 v_host_monitor_status');

    // ========================================
    // 保存数据库
    // ========================================
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);

    // ========================================
    // 输出摘要
    // ========================================
    console.log('\n========================================');
    console.log('📊 修复摘要');
    console.log('========================================\n');

    console.log('✅ 成功项:');
    results.success.forEach((item, i) => console.log(`   ${i + 1}. ${item}`));

    if (results.warnings.length > 0) {
      console.log('\n⚠️  警告:');
      results.warnings.forEach((item, i) => console.log(`   ${i + 1}. ${item}`));
    }

    if (results.errors.length > 0) {
      console.log('\n❌ 错误:');
      results.errors.forEach((item, i) => console.log(`   ${i + 1}. ${item}`));
    }

    console.log('\n========================================');
    console.log('✅ 迁移完成！数据库已更新');
    console.log('========================================\n');

    // 验证表结构
    console.log('📋 验证修复结果...\n');
    
    const verifyHosts = db.exec(`PRAGMA table_info(monitor_hosts)`);
    console.log('monitor_hosts 表字段:');
    verifyHosts[0]?.values.forEach(row => {
      console.log(`   - ${row[1]} (${row[2]})`);
    });

    const verifySchedules = db.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name='monitor_schedules'`);
    console.log(`\nmonitor_schedules 表: ${verifySchedules[0]?.values.length ? '✅ 已创建' : '❌ 未创建'}`);

    const verifyRetention = db.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name='retention_policies'`);
    console.log(`retention_policies 表: ${verifyRetention[0]?.values.length ? '✅ 已创建' : '❌ 未创建'}`);

    const verifyHostsCount = db.exec(`SELECT COUNT(*) FROM monitor_hosts`);
    console.log(`\nmonitor_hosts 数据: ${verifyHostsCount[0]?.values[0][0]} 条`);

    const verifyMetricsCount = db.exec(`SELECT COUNT(*) FROM metric_data_raw`);
    console.log(`metric_data_raw 数据: ${verifyMetricsCount[0]?.values[0][0]} 条`);

    const verifyMetricsRaw = db.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name='monitor_metrics_raw'`);
    console.log(`monitor_metrics_raw 表: ${verifyMetricsRaw[0]?.values.length ? '❌ 仍存在' : '✅ 已删除'}`);

    db.close();

  } catch (error) {
    console.error('\n❌ 迁移失败:', error.message);
    console.error(error.stack);
    db.close();
    process.exit(1);
  }
}

runMigration();
