/**
 * P0 阶段新增 API：SLA 管理和报表
 * 路由: /api/sla/*
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');

// ========== 常量定义 ==========
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const DEFAULT_PERIOD_DAYS = 30;

// ========== 辅助函数 ==========

function saveDatabase() {
  const data = global.db.export();
  fs.writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

function queryOne(sql, params = []) {
  try {
    const stmt = global.db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    while (stmt.step()) {
      const result = stmt.getAsObject();
      stmt.free();
      return result;
    }
    stmt.free();
    return null;
  } catch (err) {
    return null;
  }
}

function queryAll(sql, params = []) {
  try {
    const stmt = global.db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  } catch (err) {
    return [];
  }
}

function runSql(sql, params = []) {
  global.db.run(sql, params);
  return { changes: global.db.getRowsModified() };
}

// ========== 1. 获取所有 SLA 配置 ==========
/**
 * GET /api/sla/configs
 */
router.get('/configs', authMiddleware, (req, res) => {
  try {
    const configs = queryAll('SELECT * FROM sla_configs WHERE enabled = 1 ORDER BY id');
    res.json({ success: true, data: configs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 2. 创建/更新 SLA 配置 ==========
/**
 * POST /api/sla/configs
 */
router.post('/configs', opsMiddleware, (req, res) => {
  const { name, service_name, metric_type, target_value, warning_threshold, critical_threshold, measurement_period } = req.body;

  if (!name || !metric_type || target_value === undefined) {
    return res.status(400).json({ success: false, error: 'name, metric_type, target_value are required' });
  }

  try {
    const now = new Date().toISOString();
    const result = runSql(`
      INSERT INTO sla_configs (name, service_name, metric_type, target_value, warning_threshold, critical_threshold, measurement_period, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [name, service_name || '', metric_type, target_value, warning_threshold || null, critical_threshold || null, measurement_period || 'monthly', now, now]);

    saveDatabase();

    res.json({
      success: true,
      message: 'SLA config created successfully',
      data: { id: result.lastId || 'created' }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 3. SLA 达成率报表 ==========
/**
 * GET /api/sla/report
 * 返回各 SLA 指标的达成率
 */
router.get('/report', authMiddleware, (req, res) => {
  const { period = '30d' } = req.query;
  const days = parseInt(period.replace('d', '')) || 30;

  try {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    const startISO = startDate.toISOString();

    // 优化: 预取所有数据，避免 N+1 查询
    const [downtimeResult, responseResult, mttrResult, woResult] = [
      queryOne(`SELECT SUM(mttr_seconds) as total_downtime FROM alerts WHERE severity = 'critical' AND resolved_at IS NOT NULL AND created_at >= ?`, [startISO]),
      queryOne(`SELECT AVG((julianday(acknowledged_at) - julianday(created_at)) * 24 * 60) as avg_response_minutes FROM alerts WHERE acknowledged_at IS NOT NULL AND created_at >= ?`, [startISO]),
      queryOne(`SELECT AVG(mttr_seconds / 60) as avg_mttr_minutes FROM alerts WHERE resolved_at IS NOT NULL AND mttr_seconds IS NOT NULL AND created_at >= ?`, [startISO]),
      queryOne(`SELECT COUNT(*) as total, SUM(CASE WHEN status = 'closed' OR status = 'resolved' THEN 1 ELSE 0 END) as completed FROM work_orders WHERE created_at >= ?`, [startISO])
    ];

    // 获取所有 SLA 配置
    const configs = queryAll('SELECT * FROM sla_configs WHERE enabled = 1');

    // 计算每个 SLA 的实际值（使用预取的数据）
    const report = configs.map(config => {
      let actualValue = 0;
      let status = 'unknown';
      let details = {};

      switch (config.metric_type) {
        case 'availability':
          const totalSeconds = days * 24 * 3600;
          const downtimeSeconds = downtimeResult?.total_downtime || 0;
          actualValue = ((totalSeconds - downtimeSeconds) / totalSeconds * 100).toFixed(3);
          details = { downtime_hours: (downtimeSeconds / 3600).toFixed(2) };
          break;
        case 'response_time_minutes':
          actualValue = Math.round(responseResult?.avg_response_minutes || 0);
          details = { unit: 'minutes' };
          break;
        case 'mttr_minutes':
          actualValue = Math.round(mttrResult?.avg_mttr_minutes || 0);
          details = { unit: 'minutes' };
          break;
        case 'completion_rate':
          const total = woResult?.total || 0;
          const completed = woResult?.completed || 0;
          actualValue = total > 0 ? ((completed / total) * 100).toFixed(1) : 100;
          details = { total, completed };
          break;
        default:
          actualValue = 0;
      }

      // 计算状态
      const target = config.target_value;
      const warning = config.warning_threshold;
      const critical = config.critical_threshold;

      if (critical !== null && actualValue < critical) {
        status = 'critical';
      } else if (warning !== null && actualValue < warning) {
        status = 'warning';
      } else if (actualValue >= target) {
        status = 'healthy';
      } else {
        status = 'warning';
      }

      // 计算达成率
      const achievementRate = target > 0 ? Math.min(100, (actualValue / target * 100)).toFixed(1) : 0;

      return {
        id: config.id,
        name: config.name,
        service_name: config.service_name,
        metric_type: config.metric_type,
        target_value: config.target_value,
        actual_value: parseFloat(actualValue),
        achievement_rate: parseFloat(achievementRate),
        status,
        warning_threshold: config.warning_threshold,
        critical_threshold: config.critical_threshold,
        period: `${days}d`,
        details
      };
    });

    // 汇总统计
    const summary = {
      total_slas: report.length,
      healthy: report.filter(r => r.status === 'healthy').length,
      warning: report.filter(r => r.status === 'warning').length,
      critical: report.filter(r => r.status === 'critical').length,
      avg_achievement_rate: report.length > 0
        ? (report.reduce((sum, r) => sum + r.achievement_rate, 0) / report.length).toFixed(1)
        : 0
    };

    res.json({
      success: true,
      period: `${days}d`,
      summary,
      data: report
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 4. SLA 趋势 ==========
/**
 * GET /api/sla/trend
 * 返回 SLA 达成率趋势
 */
router.get('/trend', authMiddleware, (req, res) => {
  const { days = '30', sla_id } = req.query;
  const dayCount = parseInt(days) || 30;

  try {
    // 按天聚合告警数据
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - dayCount);
    const startISO = startDate.toISOString();

    const dailyStats = queryAll(`
      SELECT
        date(created_at) as date,
        COUNT(*) as alert_count,
        SUM(CASE WHEN resolved_at IS NOT NULL THEN 1 ELSE 0 END) as resolved_count,
        AVG(mttr_seconds) as avg_mttr
      FROM alerts
      WHERE created_at >= ?
      GROUP BY date(created_at)
      ORDER BY date(created_at)
    `, [startISO]);

    // 计算每日 SLA
    const trend = dailyStats.map(day => {
      const alertCount = day.alert_count || 0;
      const resolvedCount = day.resolved_count || 0;
      const resolutionRate = alertCount > 0 ? ((resolvedCount / alertCount) * 100).toFixed(1) : 100;

      return {
        date: day.date,
        alert_count: alertCount,
        resolved_count: resolvedCount,
        resolution_rate: parseFloat(resolutionRate),
        avg_mttr_minutes: day.avg_mttr ? Math.round(day.avg_mttr / 60) : 0
      };
    });

    res.json({
      success: true,
      period: `${dayCount}d`,
      trend
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 5. 更新 SLA 配置 ==========
/**
 * PUT /api/sla/configs/:id
 */
router.put('/configs/:id', (req, res) => {
  const { id } = req.params;
  const { name, service_name, metric_type, target_value, warning_threshold, critical_threshold, measurement_period, enabled } = req.body;

  try {
    const now = new Date().toISOString();
    runSql(`
      UPDATE sla_configs
      SET name = COALESCE(?, name),
          service_name = COALESCE(?, service_name),
          metric_type = COALESCE(?, metric_type),
          target_value = COALESCE(?, target_value),
          warning_threshold = COALESCE(?, warning_threshold),
          critical_threshold = COALESCE(?, critical_threshold),
          measurement_period = COALESCE(?, measurement_period),
          enabled = COALESCE(?, enabled),
          updated_at = ?
      WHERE id = ?
    `, [name, service_name, metric_type, target_value, warning_threshold, critical_threshold, measurement_period, enabled, now, id]);

    saveDatabase();

    res.json({ success: true, message: 'SLA config updated', id: parseInt(id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 6. 删除 SLA 配置 ==========
/**
 * DELETE /api/sla/configs/:id
 */
router.delete('/configs/:id', (req, res) => {
  const { id } = req.params;

  try {
    runSql('UPDATE sla_configs SET enabled = 0 WHERE id = ?', [id]);
    saveDatabase();

    res.json({ success: true, message: 'SLA config disabled' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 7. SLA 违规列表 ==========
/**
 * GET /api/sla/breaches
 * 返回 SLA 违规事件列表
 */
router.get('/breaches', authMiddleware, (req, res) => {
  const { period = '30d', severity = 'all' } = req.query;
  const days = parseInt(period.replace('d', '')) || 30;

  try {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    const startISO = startDate.toISOString();

    // 获取 MTTR 超过阈值的告警（假设 SLA 为 60 分钟）
    const breaches = queryAll(`
      SELECT
        id, alertname, severity, status,
        created_at, acknowledged_at, resolved_at,
        mttr_seconds,
        acknowledged_by, resolved_by,
        CASE
          WHEN mttr_seconds > 14400 THEN 'critical'
          WHEN mttr_seconds > 7200 THEN 'warning'
          ELSE 'normal'
        END as breach_level
      FROM alerts
      WHERE resolved_at IS NOT NULL
        AND mttr_seconds IS NOT NULL
        AND created_at >= ?
        AND mttr_seconds > 3600
      ORDER BY mttr_seconds DESC
      LIMIT 100
    `, [startISO]);

    res.json({
      success: true,
      period: `${days}d`,
      count: breaches.length,
      data: breaches.map(b => ({
        ...b,
        mttr_human: formatDuration(b.mttr_seconds),
        mttr_minutes: Math.round(b.mttr_seconds / 60)
      }))
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 辅助函数 ==========
function formatDuration(seconds) {
  if (!seconds || seconds < 0) return '0秒';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours}小时`);
  if (minutes > 0) parts.push(`${minutes}分钟`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}秒`);
  return parts.join('');
}

// ========== P2 新增：SLA 预警检测 ==========
/**
 * GET /api/sla/warnings
 * 检测即将违规的 SLA
 */
router.get('/warnings', authMiddleware, (req, res) => {
  try {
    const warnings = [];

    // 获取所有启用的 SLA 配置
    const configs = queryAll('SELECT * FROM sla_configs WHERE enabled = 1');

    // 获取当前统计数据
    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dayStartISO = dayStart.toISOString();

    configs.forEach(config => {
      let currentValue = 0;
      let trend = 'stable';

      switch (config.metric_type) {
        case 'response_time_minutes': {
          // 今日平均响应时间
          const result = queryOne(`
            SELECT AVG((julianday(acknowledged_at) - julianday(created_at)) * 24 * 60) as avg_response
            FROM alerts
            WHERE acknowledged_at IS NOT NULL
              AND created_at >= ?
          `, [dayStartISO]);
          currentValue = Math.round(result?.avg_response || 0);
          break;
        }
        case 'mttr_minutes': {
          // 今日平均 MTTR
          const result = queryOne(`
            SELECT AVG(mttr_seconds / 60) as avg_mttr
            FROM alerts
            WHERE resolved_at IS NOT NULL
              AND mttr_seconds IS NOT NULL
              AND created_at >= ?
          `, [dayStartISO]);
          currentValue = Math.round(result?.avg_mttr || 0);
          break;
        }
        case 'availability': {
          // 今日可用性
          const downtime = queryOne(`
            SELECT SUM(mttr_seconds) as total_downtime
            FROM alerts
            WHERE severity = 'critical'
              AND resolved_at IS NOT NULL
              AND created_at >= ?
          `, [dayStartISO]);
          const totalSeconds = 24 * 3600;
          const downtimeSeconds = downtime?.total_downtime || 0;
          currentValue = ((totalSeconds - downtimeSeconds) / totalSeconds * 100).toFixed(3);
          break;
        }
        case 'completion_rate': {
          // 今日工单完成率
          const result = queryOne(`
            SELECT
              COUNT(*) as total,
              SUM(CASE WHEN status = 'closed' OR status = 'resolved' THEN 1 ELSE 0 END) as completed
            FROM work_orders
            WHERE created_at >= ?
          `, [dayStartISO]);
          const total = result?.total || 0;
          const completed = result?.completed || 0;
          currentValue = total > 0 ? ((completed / total) * 100).toFixed(1) : 100;
          break;
        }
      }

      // 检查是否接近违规阈值
      const warningThreshold = config.warning_threshold;
      const criticalThreshold = config.critical_threshold;

      let status = 'healthy';
      let margin = 0;

      // 对于可用性和完成率，越高越好
      if (config.metric_type === 'availability' || config.metric_type === 'completion_rate') {
        const current = parseFloat(currentValue);
        margin = current - criticalThreshold;

        if (current < criticalThreshold) {
          status = 'critical';
        } else if (current < warningThreshold) {
          status = 'warning';
        } else if (current < config.target_value) {
          status = 'attention';
        }
      } else {
        // 对于响应时间和 MTTR，越低越好
        const current = parseFloat(currentValue);
        margin = criticalThreshold - current;

        if (current > criticalThreshold) {
          status = 'critical';
        } else if (current > warningThreshold) {
          status = 'warning';
        } else if (current > config.target_value) {
          status = 'attention';
        }
      }

      if (status !== 'healthy') {
        warnings.push({
          sla_id: config.id,
          sla_name: config.name,
          metric_type: config.metric_type,
          target_value: config.target_value,
          current_value: parseFloat(currentValue),
          warning_threshold: warningThreshold,
          critical_threshold: criticalThreshold,
          status,
          margin: Math.round(margin * 100) / 100,
          message: status === 'critical'
            ? `已违规：当前值 ${currentValue}，超过阈值 ${criticalThreshold}`
            : status === 'warning'
            ? `接近违规：当前值 ${currentValue}，阈值为 ${warningThreshold}`
            : `需关注：当前值 ${currentValue}，目标为 ${config.target_value}`
        });
      }
    });

    res.json({
      success: true,
      warnings_count: warnings.length,
      critical_count: warnings.filter(w => w.status === 'critical').length,
      warning_count: warnings.filter(w => w.status === 'warning').length,
      data: warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== P2 新增：服务级 SLA 关联 ==========
/**
 * POST /api/sla/service-binding
 * 绑定 SLA 到特定服务
 */
router.post('/service-binding', opsMiddleware, (req, res) => {
  const { sla_id, service_name, service_type, auto_notify } = req.body;

  if (!sla_id || !service_name) {
    return res.status(400).json({ success: false, error: 'sla_id and service_name are required' });
  }

  try {
    // 创建服务 SLA 绑定表（如果不存在）
    global.db.run(`
      CREATE TABLE IF NOT EXISTS sla_service_bindings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sla_id INTEGER NOT NULL,
        service_name TEXT NOT NULL,
        service_type TEXT,
        auto_notify BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sla_id) REFERENCES sla_configs(id)
      )
    `);

    const now = new Date().toISOString();
    global.db.run(`
      INSERT INTO sla_service_bindings (sla_id, service_name, service_type, auto_notify, created_at)
      VALUES (?, ?, ?, ?, ?)
    `, [sla_id, service_name, service_type || 'application', auto_notify !== false ? 1 : 0, now]);

    saveDatabase();

    res.json({ success: true, message: 'SLA service binding created' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/sla/service-bindings
 * 获取所有服务 SLA 绑定
 */
router.get('/service-bindings', authMiddleware, (req, res) => {
  try {
    const bindings = queryAll(`
      SELECT sb.*, sc.name as sla_name, sc.metric_type, sc.target_value
      FROM sla_service_bindings sb
      LEFT JOIN sla_configs sc ON sb.sla_id = sc.id
      ORDER BY sb.service_name
    `);

    res.json({ success: true, data: bindings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 仪表盘数据 ==========
/**
 * GET /api/sla/dashboard
 * 仪表盘 SLA 数据
 */
router.get('/dashboard', authMiddleware, (req, res) => {
  try {
    // 获取当前 SLA 配置
    const configs = queryAll('SELECT * FROM sla_configs ORDER BY id');
    
    // 计算实际可用性
    let totalUptime = 0;
    let configCount = 0;
    
    for (const config of configs) {
      const { target_value, metric_type } = config;
      
      // 从 alerts 表获取数据
      const alertsResult = global.db.exec(`
        SELECT 
          COUNT(*) as total,
          SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as resolved
        FROM alerts 
        WHERE created_at >= datetime('now', '-24 hours')
      `);
      
      if (alertsResult[0]?.values[0]) {
        const total = alertsResult[0].values[0][0] || 0;
        const resolved = alertsResult[0].values[0][1] || 0;
        const uptime = total > 0 ? (resolved / total * 100) : 100;
        totalUptime += uptime;
        configCount++;
      }
    }
    
    const current_sla = {
      availability: configCount > 0 ? Math.round(totalUptime / configCount) : 99.9,
      total_configs: configs.length,
      period: '24h'
    };
    
    res.json({
      success: true,
      current_sla,
      configs: configs.slice(0, 5)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
