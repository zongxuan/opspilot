/**
 * 数据库辅助函数
 */

const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'ops.db');

/**
 * 保存数据库到文件
 */
function saveDatabase() {
  if (!global.db) return;
  const data = global.db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

/**
 * 执行事务（批量操作）
 * @param {Function} fn - 事务函数，接收 db 参数
 */
function transaction(fn) {
  if (!global.db) throw new Error('Database not initialized');
  
  try {
    global.db.run('BEGIN TRANSACTION');
    const result = fn(global.db);
    global.db.run('COMMIT');
    return result;
  } catch (err) {
    global.db.run('ROLLBACK');
    throw err;
  }
}

/**
 * 安全的表名白名单验证
 */
const ALLOWED_TABLES = [
  'assets', 'domains', 'ssl_certificates', 'work_orders', 'alerts',
  'users', 'notification_channels', 'notification_templates',
  'monitor_hosts', 'monitor_checks', 'monitor_metrics', 'monitor_templates',
  'metric_data_raw', 'metric_data_hourly', 'metric_data_daily',
  'alert_rules', 'alert_conditions', 'alert_history', 'alert_silences',
  'threshold_configs', 'monitor_events', 'monitor_collectors',
  'refresh_tokens', 'login_activity', 'audit_logs', 'operation_logs',
  'workorder_records', 'notification_logs', 'notification_escalations',
  'escalation_timers', 'service_topology', 'capacity_trends',
  'service_catalog', 'service_requests', 'postmortems', 'change_calendar',
  'cloud_sync_log', 'alert_runbooks', 'cleanup_jobs', 'migrations'
];

/**
 * 验证表名是否合法
 */
function validateTableName(tableName) {
  if (!ALLOWED_TABLES.includes(tableName)) {
    throw new Error(`Invalid table name: ${tableName}`);
  }
  return tableName;
}

/**
 * 批量插入数据
 * @param {string} table - 表名
 * @param {string[]} columns - 列名数组
 * @param {Array[]} rows - 数据行数组
 * @param {number} batchSize - 每批插入数量（默认 100）
 */
function batchInsert(table, columns, rows, batchSize = 100) {
  validateTableName(table);
  
  if (!rows || rows.length === 0) return 0;
  
  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
  
  let inserted = 0;
  
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    for (const row of batch) {
      try {
        global.db.run(sql, row);
        inserted++;
      } catch (err) {
        console.error(`Batch insert error at row ${i}:`, err.message);
      }
    }
  }
  
  return inserted;
}

/**
 * 查询辅助函数
 */
function queryOne(sql, params = []) {
  const result = global.db.exec(sql, params);
  if (!result[0]?.values?.length) return null;
  
  const columns = result[0].columns;
  const row = result[0].values[0];
  const obj = {};
  columns.forEach((col, i) => obj[col] = row[i]);
  return obj;
}

function queryAll(sql, params = []) {
  const result = global.db.exec(sql, params);
  if (!result[0]?.values?.length) return [];
  
  const columns = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    columns.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

function queryCount(table, where = '1=1', params = []) {
  validateTableName(table);
  const result = global.db.exec(`SELECT COUNT(*) FROM ${table} WHERE ${where}`, params);
  return result[0]?.values[0]?.[0] || 0;
}

module.exports = {
  saveDatabase,
  transaction,
  validateTableName,
  ALLOWED_TABLES,
  batchInsert,
  queryOne,
  queryAll,
  queryCount
};
