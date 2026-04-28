/**
 * 首页总览统计数据 API
 * 路由: /api/overview/*
 */

const express = require('express');
const router = express.Router();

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

// ========== 1. 首页总览统计 ==========
/**
 * GET /api/overview/dashboard
 * 首页总览需要的统计数据
 */
router.get('/dashboard', (req, res) => {
  try {
    // 获取总主机数（排除已删除）
    const totalResult = global.db.exec('SELECT COUNT(*) as total FROM assets WHERE deleted_at IS NULL');
    const totalHosts = totalResult[0]?.values[0]?.[0] || 0;

    // 获取在线主机数（排除已删除）
    const onlineResult = global.db.exec(`
      SELECT COUNT(*) as online 
      FROM assets 
      WHERE deleted_at IS NULL
      AND status_id IN (SELECT id FROM asset_status WHERE name IN ('online', '运行中', '在线'))
    `);
    const onlineHosts = onlineResult[0]?.values[0]?.[0] || 0;

    // 计算在线率
    const onlineRate = totalHosts > 0 ? ((onlineHosts / totalHosts) * 100).toFixed(1) : 0;

    // 获取活跃告警数
    const alertsResult = global.db.exec(`
      SELECT COUNT(*) as count 
      FROM alerts 
      WHERE status = 'firing'
    `);
    const activeAlerts = alertsResult[0]?.values[0]?.[0] || 0;

    // 获取今日作业执行数
    const jobsResult = global.db.exec(`
      SELECT COUNT(*) as count 
      FROM job_executions 
      WHERE started_at >= datetime('now', '-24 hours')
    `);
    const todayJobs = jobsResult[0]?.values[0]?.[0] || 0;

    // 获取告警统计（按严重度）
    const alertsBySeverity = global.db.exec(`
      SELECT severity, COUNT(*) as count 
      FROM alerts 
      WHERE status = 'firing'
      GROUP BY severity
    `);
    const alertStats = {
      critical: 0,
      warning: 0,
      info: 0
    };
    if (alertsBySeverity[0]?.values) {
      for (const row of alertsBySeverity[0].values) {
        alertStats[row[0]] = row[1];
      }
    }

    res.json({
      success: true,
      data: {
        totalHosts: totalHosts,
        onlineHosts: onlineHosts,
        onlineRate: onlineRate,
        activeAlerts: activeAlerts,
        todayJobs: todayJobs,
        alertStats: alertStats
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;