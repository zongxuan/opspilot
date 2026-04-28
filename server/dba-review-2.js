const initSqlJs = require('sql.js');
const fs = require('fs');

const DB_PATH = '/root/.openclaw/workspace/ops-platform/server/ops.db';

async function main() {
  const SQL = await initSqlJs();
  const buffer = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(buffer);

  console.log('=== monitor_hosts 实际字段 ===');
  const cols = db.exec("PRAGMA table_info(monitor_hosts)");
  console.log(cols[0]?.columns?.join(' | '));
  cols[0]?.values?.forEach(v => console.log(`${v[1]} | ${v[2]} | ${v[3]} | ${v[4]}`));

  console.log('\n=== monitor_hosts 数据 ===');
  const hosts = db.exec("SELECT * FROM monitor_hosts");
  console.log('Columns:', hosts[0]?.columns?.join(' | '));
  hosts[0]?.values?.forEach(v => console.log(v.join(' | ')));

  console.log('\n=== metric_data_weekly 表结构 ===');
  const weeklySchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='metric_data_weekly'");
  console.log(weeklySchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== alert_history_hourly 表结构 ===');
  const hourlySchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='alert_history_hourly'");
  console.log(hourlySchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== monitor_metrics_raw 表结构 (如果存在) ===');
  const rawSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='monitor_metrics_raw'");
  console.log(rawSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== monitor_dashboards 表结构 ===');
  const dashSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='monitor_dashboards'");
  console.log(dashSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== 检查 CHECK 约束是否生效 ===');
  // SQLite 的 CHECK 约束
  const checkConstraints = [
    "SELECT COUNT(*) FROM monitor_hosts WHERE monitor_mode NOT IN ('agent', 'ssh', 'snmp', 'wmi', 'api', 'prometheus')",
    "SELECT COUNT(*) FROM monitor_hosts WHERE status NOT IN ('up', 'down', 'unknown', 'maintenance')",
    "SELECT COUNT(*) FROM monitor_checks WHERE check_type NOT IN ('metric', 'process', 'port', 'http', 'tcp', 'icmp', 'script')",
    "SELECT COUNT(*) FROM monitor_checks WHERE status NOT IN ('ok', 'warning', 'critical', 'unknown')",
    "SELECT COUNT(*) FROM monitor_metrics WHERE metric_type NOT IN ('gauge', 'counter', 'histogram', 'summary')",
    "SELECT COUNT(*) FROM monitor_events WHERE event_type NOT IN ('host_up', 'host_down', 'check_failed', 'check_recovered', 'threshold_breach', 'collection_error', 'config_change')",
  ];
  
  for (const sql of checkConstraints) {
    try {
      const result = db.exec(sql);
      console.log(sql.split('NOT IN')[0].split('FROM')[1].trim(), ':', result[0]?.values[0]?.[0] || 0, 'invalid values');
    } catch (e) {
      console.log(sql, 'ERROR:', e.message);
    }
  }

  console.log('\n=== monitor_metrics 数据检查 ===');
  const metrics = db.exec("SELECT metric_name, display_name, metric_type, unit, category, warning_threshold, critical_threshold FROM monitor_metrics");
  console.log('Columns:', metrics[0]?.columns?.join(' | '));
  metrics[0]?.values?.forEach(v => console.log(v.join(' | ')));

  console.log('\n=== monitor_collectors 数据检查 ===');
  const collectors = db.exec("SELECT * FROM monitor_collectors");
  console.log('Columns:', collectors[0]?.columns?.join(' | '));
  collectors[0]?.values?.forEach(v => console.log(v.join(' | ')));

  console.log('\n=== SLA 相关表检查 ===');
  const slaSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='sla_configs'");
  console.log(slaSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== automation 相关表检查 ===');
  const autoRulesSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='automation_rules'");
  console.log(autoRulesSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  const autoExecSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='automation_executions'");
  console.log(autoExecSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  const autoApprovalSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='automation_approvals'");
  console.log(autoApprovalSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== job_executions 表结构 ===');
  const jobExecSchema = db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='job_executions'");
  console.log(jobExecSchema[0]?.values[0]?.[0] || 'NOT FOUND');

  console.log('\n=== 检查是否启用了外键约束 ===');
  const fkCheck = db.exec("PRAGMA foreign_keys");
  console.log('Foreign keys enabled:', fkCheck[0]?.values[0]?.[0] || 'unknown');

  console.log('\n=== 数据一致性检查 ===');
  
  // 检查 monitor_hosts 的 name 是否唯一
  const dupNames = db.exec("SELECT name, COUNT(*) as cnt FROM monitor_hosts GROUP BY name HAVING COUNT(*) > 1");
  if (dupNames[0]?.values?.length > 0) {
    console.log('Duplicate host names:', dupNames[0].values);
  } else {
    console.log('No duplicate host names');
  }

  // 检查 IP 格式
  const invalidIPs = db.exec("SELECT id, ip FROM monitor_hosts WHERE ip IS NOT NULL AND ip != '' AND ip NOT LIKE '%.%'");
  if (invalidIPs[0]?.values?.length > 0) {
    console.log('Invalid IPs:', invalidIPs[0].values);
  } else {
    console.log('All IPs valid or empty');
  }
}

main().catch(console.error);
