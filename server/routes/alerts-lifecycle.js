/**
 * P0 阶段新增 API：告警生命周期管理
 * 路由: /api/alerts/acknowledge, /api/alerts/resolve, /api/alerts/metrics
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');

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

// ========== 1. 确认告警 ==========
/**
 * POST /api/alerts/:id/acknowledge
 * 确认告警，记录确认时间和确认人
 */
router.post('/:id/acknowledge', (req, res) => {
  const { id } = req.params;
  const { acknowledged_by, note } = req.body;

  if (!acknowledged_by) {
    return res.status(400).json({ success: false, error: 'acknowledged_by is required' });
  }

  try {
    // 检查告警是否存在
    const alert = queryOne('SELECT * FROM alerts WHERE id = ?', [id]);
    if (!alert) {
      return res.status(404).json({ success: false, error: 'Alert not found' });
    }

    // 检查是否已确认
    if (alert.acknowledged_at) {
      return res.status(400).json({ success: false, error: 'Alert already acknowledged' });
    }

    const now = new Date().toISOString();

    // 更新告警
    runSql(`
      UPDATE alerts
      SET acknowledged_at = ?,
          acknowledged_by = ?,
          status = 'acknowledged',
          updated_at = ?
      WHERE id = ?
    `, [now, acknowledged_by, now, id]);

    // 记录操作日志
    runSql(`
      INSERT INTO operation_logs (asset_id, asset_code, operation, operator, detail, created_at)
      VALUES (?, ?, 'alert_acknowledge', ?, ?, ?)
    `, [id, alert.alertname || `alert-${id}`, acknowledged_by, note || '告警已确认', now]);

    saveDatabase();

    res.json({
      success: true,
      message: 'Alert acknowledged successfully',
      data: {
        id,
        acknowledged_at: now,
        acknowledged_by
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 2. 解决告警 ==========
/**
 * POST /api/alerts/:id/resolve
 * 解决告警，计算 MTTR
 */
router.post('/:id/resolve', (req, res) => {
  const { id } = req.params;
  const { resolved_by, resolution_note } = req.body;

  if (!resolved_by) {
    return res.status(400).json({ success: false, error: 'resolved_by is required' });
  }

  try {
    // 检查告警是否存在
    const alert = queryOne('SELECT * FROM alerts WHERE id = ?', [id]);
    if (!alert) {
      return res.status(404).json({ success: false, error: 'Alert not found' });
    }

    // 检查是否已解决
    if (alert.resolved_at) {
      return res.status(400).json({ success: false, error: 'Alert already resolved' });
    }

    const now = new Date().toISOString();
    const createdAt = new Date(alert.created_at || alert.startsAt);
    const resolvedAt = new Date(now);

    // 计算 MTTR（秒）
    const mttrSeconds = Math.floor((resolvedAt - createdAt) / 1000);

    // 更新告警
    runSql(`
      UPDATE alerts
      SET resolved_at = ?,
          resolved_by = ?,
          resolution_note = ?,
          mttr_seconds = ?,
          status = 'resolved',
          updated_at = ?
      WHERE id = ?
    `, [now, resolved_by, resolution_note || '', mttrSeconds, now, id]);

    // 记录操作日志
    runSql(`
      INSERT INTO operation_logs (asset_id, asset_code, operation, operator, detail, created_at)
      VALUES (?, ?, 'alert_resolve', ?, ?, ?)
    `, [id, alert.alertname || `alert-${id}`, resolved_by, resolution_note || '告警已解决', now]);

    saveDatabase();

    res.json({
      success: true,
      message: 'Alert resolved successfully',
      data: {
        id,
        resolved_at: now,
        resolved_by,
        mttr_seconds: mttrSeconds,
        mttr_human: formatDuration(mttrSeconds)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 3. 告警统计 ==========
/**
 * GET /api/alerts/metrics
 * 获取告警统计数据
 */
router.get('/metrics', (req, res) => {
  const { period = '7d' } = req.query;

  try {
    // 计算时间范围
    const days = parseInt(period.replace('d', '')) || 7;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    const startISO = startDate.toISOString();

    // 总告警数
    const totalResult = queryOne(`
      SELECT COUNT(*) as count FROM alerts
      WHERE created_at >= ? OR startsAt >= ?
    `, [startISO, startISO]);

    // 按严重程度统计
    const severityStats = queryAll(`
      SELECT severity, COUNT(*) as count
      FROM alerts
      WHERE created_at >= ? OR startsAt >= ?
      GROUP BY severity
    `, [startISO, startISO]);

    // 按状态统计
    const statusStats = queryAll(`
      SELECT status, COUNT(*) as count
      FROM alerts
      WHERE created_at >= ? OR startsAt >= ?
      GROUP BY status
    `, [startISO, startISO]);

    // 已解决的告警统计（计算平均 MTTR）
    const mttrResult = queryOne(`
      SELECT AVG(mttr_seconds) as avg_mttr, MIN(mttr_seconds) as min_mttr, MAX(mttr_seconds) as max_mttr
      FROM alerts
      WHERE resolved_at IS NOT NULL
        AND mttr_seconds IS NOT NULL
        AND (created_at >= ? OR startsAt >= ?)
    `, [startISO, startISO]);

    // 确认率
    const ackResult = queryOne(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN acknowledged_at IS NOT NULL THEN 1 ELSE 0 END) as acknowledged,
        SUM(CASE WHEN resolved_at IS NOT NULL THEN 1 ELSE 0 END) as resolved
      FROM alerts
      WHERE created_at >= ? OR startsAt >= ?
    `, [startISO, startISO]);

    // 按天统计趋势
    const dailyTrend = queryAll(`
      SELECT
        date(created_at) as date,
        COUNT(*) as total,
        SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) as critical,
        SUM(CASE WHEN severity = 'warning' THEN 1 ELSE 0 END) as warning
      FROM alerts
      WHERE created_at >= ?
      GROUP BY date(created_at)
      ORDER BY date(created_at)
    `, [startISO]);

    // Top 10 告警名称
    const topAlerts = queryAll(`
      SELECT alertname, COUNT(*) as count
      FROM alerts
      WHERE created_at >= ? OR startsAt >= ?
      GROUP BY alertname
      ORDER BY count DESC
      LIMIT 10
    `, [startISO, startISO]);

    const total = totalResult?.count || 0;
    const acknowledged = ackResult?.acknowledged || 0;
    const resolved = ackResult?.resolved || 0;

    res.json({
      success: true,
      period: `${days}d`,
      summary: {
        total: total,
        acknowledged: acknowledged,
        resolved: resolved,
        pending: total - resolved,
        acknowledgement_rate: total > 0 ? ((acknowledged / total) * 100).toFixed(1) + '%' : '0%',
        resolution_rate: total > 0 ? ((resolved / total) * 100).toFixed(1) + '%' : '0%'
      },
      mttr: {
        avg_seconds: Math.round(mttrResult?.avg_mttr || 0),
        avg_human: formatDuration(Math.round(mttrResult?.avg_mttr || 0)),
        min_seconds: mttrResult?.min_mttr || 0,
        max_seconds: mttrResult?.max_mttr || 0
      },
      by_severity: severityStats,
      by_status: statusStats,
      daily_trend: dailyTrend,
      top_alerts: topAlerts
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 4. 告警趋势分析 ==========
/**
 * GET /api/alerts/trend
 * 获取告警趋势和异常检测
 */
router.get('/trend', (req, res) => {
  const { days = '7' } = req.query;
  const dayCount = parseInt(days) || 7;

  try {
    // 从历史聚合表获取数据
    const history = queryAll(`
      SELECT * FROM alert_history_hourly
      WHERE hour >= datetime('now', '-${dayCount} days')
      ORDER BY hour DESC
    `);

    // 如果历史表为空，从原始数据聚合
    let trendData = history;
    if (history.length === 0) {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - dayCount);
      const startISO = startDate.toISOString();

      // 按小时聚合
      trendData = queryAll(`
        SELECT
          strftime('%Y-%m-%d %H:00:00', created_at) as hour,
          COUNT(*) as alert_count,
          SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) as p1_count,
          SUM(CASE WHEN severity = 'warning' THEN 1 ELSE 0 END) as p2_count,
          AVG(mttr_seconds) as avg_mttr_seconds
        FROM alerts
        WHERE created_at >= ?
        GROUP BY strftime('%Y-%m-%d %H:00:00', created_at)
        ORDER BY hour DESC
      `, [startISO]);
    }

    // 计算趋势
    const counts = trendData.map(d => d.alert_count || 0);
    const avgCount = counts.length > 0 ? counts.reduce((a, b) => a + b, 0) / counts.length : 0;

    // 异常检测（简单阈值：当前值 > 平均值 * 2）
    const latestCount = counts[0] || 0;
    const isAnomaly = latestCount > avgCount * 2 && avgCount > 0;

    res.json({
      success: true,
      period: `${dayCount} days`,
      trend: trendData,
      analysis: {
        avg_hourly_count: Math.round(avgCount * 10) / 10,
        latest_hourly_count: latestCount,
        is_anomaly: isAnomaly,
        anomaly_reason: isAnomaly ? `当前告警量(${latestCount})超过平均值(${Math.round(avgCount)})的2倍` : null,
        trend_direction: counts.length >= 2 ? (counts[0] > counts[counts.length - 1] ? 'increasing' : 'decreasing') : 'unknown'
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 辅助函数：格式化时长 ==========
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

module.exports = router;
