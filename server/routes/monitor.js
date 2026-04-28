const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const os = require('os');
const { authMiddleware } = require('../middleware/auth');
const { validateTableName, ALLOWED_TABLES } = require('../lib/db-helpers');
const { success, error, serverError } = require('../lib/response');

// ============ GET /api/health (公开) ============
router.get('/health', (req, res) => {
  try {
    const dbPath = path.join(__dirname, '..', 'ops.db');
    const dbSize = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    const mem = process.memoryUsage();
    const uptime = process.uptime();

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime_seconds: Math.floor(uptime),
      memory: {
        rss: Math.floor(mem.rss / 1024 / 1024) + 'MB',
        heapUsed: Math.floor(mem.heapUsed / 1024 / 1024) + 'MB'
      },
      db_size_bytes: dbSize,
      db_size_mb: (dbSize / 1024 / 1024).toFixed(2) + 'MB'
    });
  } catch (err) {
    return error(res, 500, err.message, 'HEALTH_CHECK_ERROR');
  }
});

// ============ 监控健康状态 API (需要认证) ============
router.get('/monitor/health', authMiddleware, (req, res) => {
  try {
    // 获取监控主机统计
    const hostStats = global.db.exec(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'up' THEN 1 ELSE 0 END) as online,
        SUM(CASE WHEN status = 'down' THEN 1 ELSE 0 END) as offline,
        SUM(CASE WHEN h.enabled = 1 AND h.status NOT IN ('up', 'down') THEN 1 ELSE 0 END) as warning
      FROM monitor_hosts h
    `);
    const stats = hostStats[0]?.values[0] || [0, 0, 0, 0];
    
    return success(res, {
      total: stats[0] || 0,
      online: stats[1] || 0,
      offline: stats[3] || 0,
      warning: stats[2] || 0
    });
  } catch (err) {
    return error(res, 500, err.message, 'MONITOR_HEALTH_ERROR');
  }
});

router.get('/monitor/health/targets', authMiddleware, (req, res) => {
  try {
    const hosts = global.db.exec(`
      SELECT h.id, h.status, h.last_check_at, a.name, a.hostname, a.primary_ip
      FROM monitor_hosts h
      LEFT JOIN assets a ON h.asset_id = a.id
      WHERE h.enabled = 1
      ORDER BY h.last_check_at DESC
      LIMIT 100
    `);
    
    const targets = hosts[0]?.values.map(row => ({
      id: row[0],
      status: row[1],
      last_check_at: row[2],
      name: row[3] || 'Unknown',
      hostname: row[4],
      ip: row[5]
    })) || [];
    
    return success(res, { targets });
  } catch (err) {
    return error(res, 500, err.message, 'TARGETS_FETCH_ERROR');
  }
});

router.get('/monitor/health/agents', authMiddleware, (req, res) => {
  try {
    // 获取最近告警
    const alerts = global.db.exec(`
      SELECT id, alert_name, severity, source, status, created_at
      FROM alerts
      WHERE status = 'open'
      ORDER BY created_at DESC
      LIMIT 10
    `);
    
    const alertList = alerts[0]?.values.map(row => ({
      id: row[0],
      title: row[1],
      level: row[2],
      host: row[3],
      status: row[4],
      time: row[5]
    })) || [];
    
    return success(res, { alerts: alertList });
  } catch (err) {
    return error(res, 500, err.message, 'AGENTS_FETCH_ERROR');
  }
});

// ============ GET /api/stats (需要认证 + SQL注入防护) ============
router.get('/stats', authMiddleware, (req, res) => {
  try {
    const stats = {};
    // P0-3: 使用白名单验证表名
    const allowedTables = ['assets', 'domains', 'ssl_certificates', 'work_orders', 'alerts', 'users', 'notification_channels', 'notification_templates'];
    
    allowedTables.forEach(t => {
      try {
        validateTableName(t);
        const r = global.db.exec(`SELECT COUNT(*) FROM ${t}`);
        stats[t] = r[0]?.values[0]?.[0] || 0;
      } catch (e) { 
        stats[t] = 0; 
      }
    });
    return success(res, { stats });
  } catch (err) {
    return error(res, 500, err.message, 'STATS_ERROR');
  }
});

// ============ GET /metrics (Prometheus格式，需要认证 + SQL注入防护) ============
router.get('/metrics', authMiddleware, (req, res) => {
  try {
    const lines = ['# HELP ops_platform_info Platform info', '# TYPE ops_platform_info gauge', 'ops_platform_info{version="2.0"} 1'];
    // P0-3: 使用白名单验证表名
    const allowedTables = ['assets','domains','ssl_certificates','work_orders','alerts','users','notification_channels','notification_templates'];
    
    allowedTables.forEach(t => {
      try {
        validateTableName(t);
        const r = global.db.exec(`SELECT COUNT(*) FROM ${t}`);
        const count = r[0]?.values[0]?.[0] || 0;
        // Prometheus metric name 只允许字母数字下划线
        const metricName = t.replace(/[^a-z0-9_]/gi, '_');
        lines.push(`# HELP ops_platform_${metricName}_count Total ${t}`);
        lines.push(`# TYPE ops_platform_${metricName}_count gauge`);
        lines.push(`ops_platform_${metricName}_count ${count}`);
      } catch(e) { console.error("[monitor.js] Error:", e.message); }
    });
    res.set('Content-Type', 'text/plain');
    res.send(lines.join('\n'));
  } catch (err) { 
    return error(res, 500, err.message, 'METRICS_ERROR'); 
  }
});

module.exports = router;
