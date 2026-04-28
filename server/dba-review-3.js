const initSqlJs = require('sql.js');
const fs = require('fs');

const DB_PATH = '/root/.openclaw/workspace/ops-platform/server/ops.db';

async function main() {
  const SQL = await initSqlJs();
  const buffer = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(buffer);

  // 检查 monitor_hosts 的 status 值分布
  console.log('=== monitor_hosts status 分布 ===');
  const statusDist = db.exec("SELECT status, COUNT(*) as cnt FROM monitor_hosts GROUP BY status");
  console.log(statusDist[0]?.values);

  // 检查 index.js 中定义的迁移脚本和实际表结构对比
  console.log('\n=== 迁移脚本定义 vs 实际表结构 ===');
  
  // 迁移脚本中定义的字段
  const expectedFields = [
    'id', 'asset_id', 'monitor_mode', 'enabled', 'collect_interval', 'timeout',
    'retry_count', 'retry_interval', 'connection_config', 'labels', 'template_ids',
    'status', 'last_check_at', 'last_success_at', 'consecutive_failures',
    'created_at', 'updated_at', 'created_by'
  ];
  
  // 实际字段
  const actualCols = db.exec("PRAGMA table_info(monitor_hosts)");
  const actualFields = actualCols[0]?.values?.map(v => v[1]) || [];
  
  console.log('期望字段:', expectedFields.join(', '));
  console.log('实际字段:', actualFields.join(', '));
  
  const missing = expectedFields.filter(f => !actualFields.includes(f));
  const extra = actualFields.filter(f => !expectedFields.includes(f));
  
  console.log('\n缺失字段:', missing.join(', ') || '无');
  console.log('额外字段:', extra.join(', ') || '无');

  // 检查 metric_data_raw 和 monitor_metrics_raw 的区别
  console.log('\n=== metric_data_raw vs monitor_metrics_raw ===');
  const rawCols = db.exec("PRAGMA table_info(metric_data_raw)");
  const monRawCols = db.exec("PRAGMA table_info(monitor_metrics_raw)");
  
  console.log('metric_data_raw 字段:', rawCols[0]?.values?.map(v => v[1]).join(', '));
  console.log('monitor_metrics_raw 字段:', monRawCols[0]?.values?.map(v => v[1]).join(', '));
  
  // 检查数据量
  const rawCount = db.exec("SELECT COUNT(*) FROM metric_data_raw");
  const monRawCount = db.exec("SELECT COUNT(*) FROM monitor_metrics_raw");
  console.log('metric_data_raw 数据量:', rawCount[0]?.values[0]?.[0] || 0);
  console.log('monitor_metrics_raw 数据量:', monRawCount[0]?.values[0]?.[0] || 0);

  // 检查缺失的索引
  console.log('\n=== 缺失的索引检查 ===');
  
  const recommendedIndexes = [
    { table: 'monitor_hosts', columns: ['name'], unique: true },
    { table: 'monitor_hosts', columns: ['status'] },
    { table: 'monitor_hosts', columns: ['enabled'] },
    { table: 'metric_data_raw', columns: ['host_id', 'timestamp'] },
    { table: 'metric_data_raw', columns: ['metric_name', 'timestamp'] },
    { table: 'alert_history', columns: ['host_id'] },
    { table: 'monitor_events', columns: ['host_id'] },
  ];
  
  const existingIndexes = db.exec("SELECT name, sql FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'");
  const indexNames = existingIndexes[0]?.values?.map(v => v[0]) || [];
  
  console.log('现有索引:', indexNames.join(', '));
  
  // 检查外键关系
  console.log('\n=== 外键关系检查 ===');
  const fkTables = [
    'metric_data_raw', 'metric_data_hourly', 'metric_data_daily', 'metric_data_weekly',
    'monitor_checks', 'monitor_events', 'alert_history', 'alert_conditions',
    'threshold_configs', 'automation_executions', 'automation_approvals'
  ];
  
  for (const tbl of fkTables) {
    try {
      const schema = db.exec(`SELECT sql FROM sqlite_master WHERE type='table' AND name='${tbl}'`);
      const sql = schema[0]?.values[0]?.[0] || '';
      const hasFK = sql.includes('FOREIGN KEY');
      console.log(`${tbl}: ${hasFK ? '有外键定义' : '无外键定义'}`);
    } catch (e) {
      console.log(`${tbl}: ERROR - ${e.message}`);
    }
  }

  // 检查清理任务表
  console.log('\n=== cleanup_jobs 表检查 ===');
  const cleanupSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='cleanup_jobs'");
  console.log(cleanupSchema[0]?.values[0]?.[0] || 'NOT FOUND');
  
  const cleanupData = db.exec("SELECT * FROM cleanup_jobs");
  console.log('数据量:', cleanupData[0]?.values?.length || 0);

  // 检查告警相关表
  console.log('\n=== 告警表数据统计 ===');
  const alertTables = ['alerts', 'alert_rules', 'alert_history', 'alert_silences', 'alert_inhibitions'];
  for (const tbl of alertTables) {
    const count = db.exec(`SELECT COUNT(*) FROM ${tbl}`);
    console.log(`${tbl}: ${count[0]?.values[0]?.[0] || 0} rows`);
  }
}

main().catch(console.error);
