const Database = require('sql.js');
const fs = require('fs');
const path = require('path');

async function init() {
  // 加载现有数据库
  const dbPath = path.join(__dirname, 'ops.db');
  const fileBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  
  const SQL = await Database();
  const db = new SQL.Database(fileBuffer);

  // 删除旧表重建（开发阶段）
  db.run('DROP TABLE IF EXISTS monitor_hosts');
  db.run('DROP TABLE IF EXISTS monitor_metrics_raw');
  
  // 创建监控主机表
  db.run(`
    CREATE TABLE monitor_hosts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      hostname TEXT,
      ip TEXT,
      monitor_mode TEXT NOT NULL DEFAULT 'agent',
      enabled INTEGER NOT NULL DEFAULT 1,
      collect_interval INTEGER NOT NULL DEFAULT 60,
      timeout INTEGER NOT NULL DEFAULT 10,
      labels TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'unknown',
      last_check_at TEXT,
      last_success_at TEXT,
      consecutive_failures INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // 检查是否有数据
  const count = db.exec("SELECT COUNT(*) FROM monitor_hosts");
  const hostCount = count[0]?.values[0]?.[0] || 0;

  if (hostCount === 0) {
    // 插入示例监控主机
    const hosts = [
      ['web-server-01', '192.168.1.10', 'agent', 'up', 'linux'],
      ['web-server-02', '192.168.1.11', 'agent', 'up', 'linux'],
      ['db-master', '192.168.1.20', 'agent', 'warning', 'linux'],
      ['db-slave', '192.168.1.21', 'ssh', 'up', 'linux'],
      ['cache-redis', '192.168.1.30', 'agent', 'up', 'linux'],
      ['win-dc-01', '192.168.2.10', 'agent', 'down', 'windows'],
      ['monitor-01', '192.168.1.100', 'snmp', 'up', 'linux']
    ];

    hosts.forEach(([name, ip, mode, status, os]) => {
      db.run(`
        INSERT INTO monitor_hosts (name, hostname, ip, monitor_mode, enabled, status, last_check_at, labels)
        VALUES (?, ?, ?, ?, 1, ?, datetime('now'), ?)
      `, [name, name, ip, mode, status, JSON.stringify({os, env: 'prod'})]);
    });

    console.log(`✅ Inserted ${hosts.length} sample monitor hosts`);
  } else {
    console.log(`ℹ️  monitor_hosts already has ${hostCount} records`);
  }

  // 创建监控指标表
  db.run(`
    CREATE TABLE IF NOT EXISTS monitor_metrics_raw (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      value REAL,
      timestamp TEXT NOT NULL,
      labels TEXT DEFAULT '{}',
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id)
    )
  `);

  // 为每个主机插入示例指标数据
  const hostIds = db.exec("SELECT id FROM monitor_hosts");
  if (hostIds[0]?.values.length > 0) {
    const now = Date.now();
    hostIds[0].values.forEach(([hostId]) => {
      // 插入最近60分钟的数据点
      for (let i = 0; i < 60; i++) {
        const ts = new Date(now - i * 60000).toISOString();
        const cpu = 20 + Math.random() * 60;
        const mem = 40 + Math.random() * 40;
        const disk = 30 + Math.random() * 40;
        
        db.run(`INSERT INTO monitor_metrics_raw (host_id, metric_name, value, timestamp) VALUES (?, 'cpu_usage', ?, ?)`, [hostId, cpu, ts]);
        db.run(`INSERT INTO monitor_metrics_raw (host_id, metric_name, value, timestamp) VALUES (?, 'memory_usage', ?, ?)`, [hostId, mem, ts]);
        db.run(`INSERT INTO monitor_metrics_raw (host_id, metric_name, value, timestamp) VALUES (?, 'disk_usage', ?, ?)`, [hostId, disk, ts]);
      }
    });
    console.log(`✅ Inserted sample metrics for ${hostIds[0].values.length} hosts`);
  }

  // 创建告警表（如果不存在）
  db.run(`
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_name TEXT NOT NULL,
      severity TEXT DEFAULT 'warning',
      source TEXT,
      message TEXT,
      status TEXT DEFAULT 'open',
      created_at TEXT DEFAULT (datetime('now')),
      acknowledged_at TEXT,
      resolved_at TEXT
    )
  `);

  // 插入示例告警
  const alertCount = db.exec("SELECT COUNT(*) FROM alerts WHERE status = 'open'");
  if ((alertCount[0]?.values[0]?.[0] || 0) === 0) {
    try {
      db.run(`INSERT INTO alerts (alert_name, severity, source, status) VALUES ('CPU 使用率过高', 'critical', 'db-master', 'open')`);
      db.run(`INSERT INTO alerts (alert_name, severity, source, status) VALUES ('内存使用率预警', 'warning', 'db-master', 'open')`);
      db.run(`INSERT INTO alerts (alert_name, severity, source, status) VALUES ('主机离线', 'critical', 'win-dc-01', 'open')`);
      console.log('✅ Inserted sample alerts');
    } catch (e) {
      console.log('⚠️  Could not insert alerts:', e.message);
    }
  }

  // 保存数据库
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(dbPath, buffer);
  console.log('✅ Database saved');
  
  db.close();
}

init().catch(console.error);
