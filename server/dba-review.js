const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = '/root/.openclaw/workspace/ops-platform/server/ops.db';

async function main() {
  const SQL = await initSqlJs();
  const buffer = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(buffer);

  console.log('=== 数据库文件大小 ===');
  const stats = fs.statSync(DB_PATH);
  console.log(`Size: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);

  console.log('\n=== 所有表清单 ===');
  const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  console.log(tables[0]?.values?.map(v => v[0]).join('\n') || 'No tables');

  console.log('\n=== 监控相关表结构 ===');
  const monitorTables = [
    'monitor_hosts', 'monitor_templates', 'monitor_checks', 'monitor_metrics',
    'metric_data_raw', 'metric_data_hourly', 'metric_data_daily',
    'alert_conditions', 'alert_history', 'alert_silences', 'alert_inhibitions',
    'threshold_configs', 'monitor_collectors', 'monitor_events'
  ];

  for (const tbl of monitorTables) {
    console.log(`\n--- ${tbl} ---`);
    try {
      const schema = db.exec(`SELECT sql FROM sqlite_master WHERE type='table' AND name='${tbl}'`);
      if (schema[0]?.values[0]?.[0]) {
        console.log(schema[0].values[0][0]);
      } else {
        console.log('TABLE NOT FOUND');
      }
    } catch (e) {
      console.log('ERROR:', e.message);
    }
  }

  console.log('\n\n=== 索引清单 ===');
  const indexes = db.exec("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY tbl_name, name");
  if (indexes[0]?.values) {
    indexes[0].values.forEach(v => console.log(`${v[1]}.${v[0]}`));
  }

  console.log('\n\n=== 监控表数据统计 ===');
  for (const tbl of monitorTables) {
    try {
      const count = db.exec(`SELECT COUNT(*) FROM ${tbl}`);
      console.log(`${tbl}: ${count[0]?.values[0]?.[0] || 0} rows`);
    } catch (e) {
      console.log(`${tbl}: ERROR - ${e.message}`);
    }
  }

  console.log('\n\n=== metric_data_raw 数据分析 ===');
  try {
    // 时间范围
    const timeRange = db.exec(`SELECT MIN(timestamp), MAX(timestamp) FROM metric_data_raw`);
    console.log('Time range:', timeRange[0]?.values[0]?.join(' to ') || 'NO DATA');
    
    // 按 host 统计
    const hostStats = db.exec(`SELECT host_id, COUNT(*) as cnt FROM metric_data_raw GROUP BY host_id ORDER BY cnt DESC LIMIT 10`);
    console.log('\nTop 10 hosts by data count:');
    hostStats[0]?.values?.forEach(v => console.log(`  host_id=${v[0]}: ${v[1]} rows`));
    
    // 按 metric 统计
    const metricStats = db.exec(`SELECT metric_name, COUNT(*) as cnt FROM metric_data_raw GROUP BY metric_name ORDER BY cnt DESC`);
    console.log('\nMetrics distribution:');
    metricStats[0]?.values?.forEach(v => console.log(`  ${v[0]}: ${v[1]} rows`));
  } catch (e) {
    console.log('ERROR:', e.message);
  }

  console.log('\n\n=== monitor_hosts 数据检查 ===');
  try {
    const hosts = db.exec(`SELECT id, asset_id, monitor_mode, status, enabled, collect_interval, last_check_at FROM monitor_hosts LIMIT 20`);
    console.log('Columns:', hosts[0]?.columns?.join(' | '));
    hosts[0]?.values?.forEach(v => console.log(v.join(' | ')));
  } catch (e) {
    console.log('ERROR:', e.message);
  }

  console.log('\n\n=== 数据异常检查 ===');
  
  // 空值检查
  const nullChecks = [
    `SELECT COUNT(*) as null_assets FROM monitor_hosts WHERE asset_id IS NULL`,
    `SELECT COUNT(*) as null_name FROM monitor_metrics WHERE metric_name IS NULL OR metric_name = ''`,
    `SELECT COUNT(*) as null_host FROM metric_data_raw WHERE host_id IS NULL`,
    `SELECT COUNT(*) as null_metric FROM metric_data_raw WHERE metric_name IS NULL OR metric_name = ''`,
    `SELECT COUNT(*) as null_timestamp FROM metric_data_raw WHERE timestamp IS NULL OR timestamp = ''`,
  ];
  
  for (const sql of nullChecks) {
    try {
      const result = db.exec(sql);
      console.log(sql.split('as ')[1]?.split(' ')[0] || sql, ':', result[0]?.values[0]?.[0] || 0);
    } catch (e) {
      console.log(sql, 'ERROR:', e.message);
    }
  }

  console.log('\n\n=== 外键约束检查 ===');
  try {
    // 孤儿记录检查
    const orphanChecks = [
      { name: 'monitor_hosts -> assets', sql: `SELECT COUNT(*) FROM monitor_hosts mh WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.id = mh.asset_id)` },
      { name: 'metric_data_raw -> monitor_hosts', sql: `SELECT COUNT(*) FROM metric_data_raw mdr WHERE NOT EXISTS (SELECT 1 FROM monitor_hosts mh WHERE mh.id = mdr.host_id)` },
      { name: 'monitor_checks -> monitor_hosts', sql: `SELECT COUNT(*) FROM monitor_checks mc WHERE NOT EXISTS (SELECT 1 FROM monitor_hosts mh WHERE mh.id = mc.host_id)` },
    ];
    
    for (const check of orphanChecks) {
      const result = db.exec(check.sql);
      console.log(`${check.name}: ${result[0]?.values[0]?.[0] || 0} orphan records`);
    }
  } catch (e) {
    console.log('ERROR:', e.message);
  }

  console.log('\n\n=== 数据增长预估 ===');
  try {
    const rowCount = db.exec(`SELECT COUNT(*) FROM metric_data_raw`);
    const totalRows = rowCount[0]?.values[0]?.[0] || 0;
    const hosts = db.exec(`SELECT COUNT(*) FROM monitor_hosts WHERE enabled = 1`);
    const hostCount = hosts[0]?.values[0]?.[0] || 0;
    
    console.log(`当前数据量: ${totalRows} rows`);
    console.log(`活跃监控主机: ${hostCount}`);
    console.log(`平均每主机数据: ${hostCount > 0 ? Math.round(totalRows / hostCount) : 0} rows`);
    
    // 假设每分钟采集一次，每个主机平均10个指标
    const dailyPerHost = 10 * 60 * 24; // 14400 rows/day
    const monthlyPerHost = dailyPerHost * 30;
    console.log(`\n预估增长:`);
    console.log(`  每主机每天: ~${dailyPerHost} rows`);
    console.log(`  每主机每月: ~${monthlyPerHost} rows`);
    console.log(`  ${hostCount}主机每月: ~${hostCount * monthlyPerHost} rows (~${((hostCount * monthlyPerHost * 100) / 1024 / 1024).toFixed(0)} MB)`);
  } catch (e) {
    console.log('ERROR:', e.message);
  }
}

main().catch(console.error);
