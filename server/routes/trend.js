/**
 * P1 阶段新增 API：趋势分析和预测
 * 路由: /api/trend/*
 */

const express = require('express');
const router = express.Router();
const trendAnalysis = require('../lib/trend-analysis');
const capacityPrediction = require('../lib/capacity-prediction');
const scheduler = require('../lib/scheduler');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');

// ========== 1. 获取趋势分析报告 ==========
/**
 * GET /api/trend/report
 * 综合趋势分析报告
 */
router.get('/report', authMiddleware, async (req, res) => {
  const { period = '24h' } = req.query;

  try {
    const report = await trendAnalysis.generateAlertReport();

    res.json({
      success: true,
      period,
      ...report
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 2. 告警趋势预测 ==========
/**
 * GET /api/trend/alerts
 * 告警趋势预测
 */
router.get('/alerts', authMiddleware, async (req, res) => {
  try {
    const prediction = await trendAnalysis.predictTrend();

    res.json({
      success: true,
      prediction
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 3. 异常检测结果 ==========
/**
 * GET /api/trend/anomalies
 * 当前异常检测结果
 */
router.get('/anomalies', authMiddleware, async (req, res) => {
  try {
    const anomalies = await trendAnalysis.detectAnomalies();

    res.json({
      success: true,
      count: anomalies.length,
      data: anomalies
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 4. 容量预测 ==========
/**
 * GET /api/trend/capacity
 * 容量预测报告
 */
router.get('/capacity', authMiddleware, async (req, res) => {
  try {
    const result = await capacityPrediction.generateCapacityAlerts();

    res.json({
      success: true,
      alerts_count: result.alerts.length,
      predictions_count: result.predictions.length,
      alerts: result.alerts,
      predictions: result.predictions
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 5. 单个资产容量趋势 ==========
/**
 * GET /api/trend/capacity/:assetId
 * 单个资产的容量趋势
 */
router.get('/capacity/:assetId', authMiddleware, async (req, res) => {
  const { assetId } = req.params;
  const { metric_type = 'disk_usage', days = '7' } = req.query;

  try {
    const trend = await capacityPrediction.analyzeCapacityTrend(
      parseInt(assetId),
      metric_type,
      parseInt(days)
    );

    res.json({
      success: true,
      asset_id: parseInt(assetId),
      metric_type,
      ...trend
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 6. 定时任务状态 ==========
/**
 * GET /api/trend/scheduler/status
 * 获取定时任务状态
 */
router.get('/scheduler/status', (req, res) => {
  const status = scheduler.getTaskStatus();

  res.json({
    success: true,
    tasks: status,
    scheduled_count: Object.keys(status).length
  });
});

// ========== 7. 手动触发任务 ==========
/**
 * POST /api/trend/scheduler/run
 * 手动触发定时任务
 */
router.post('/scheduler/run', opsMiddleware, async (req, res) => {
  const { task } = req.body;

  const validTasks = ['alertAggregation', 'anomalyDetection', 'capacityCheck', 'trendPrediction'];
  if (!task || !validTasks.includes(task)) {
    return res.status(400).json({
      success: false,
      error: `Invalid task. Valid tasks: ${validTasks.join(', ')}`
    });
  }

  try {
    const result = await scheduler.runTaskManually(task);

    res.json({
      success: true,
      task,
      result
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 8. 历史趋势数据 ==========
/**
 * GET /api/trend/history
 * 历史趋势数据（用于图表）
 */
router.get('/history', authMiddleware, async (req, res) => {
  const { days = '7' } = req.query;
  const dayCount = parseInt(days) || 7;

  try {
    await trendAnalysis.initDB();

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - dayCount);
    const startISO = startDate.toISOString();

    // 从数据库查询历史数据
    const db = trendAnalysis.db;
    const stmt = db.prepare(`
      SELECT * FROM alert_history_hourly
      WHERE hour >= ?
      ORDER BY hour ASC
    `);
    stmt.bind([startISO]);

    const history = [];
    while (stmt.step()) {
      history.push(stmt.getAsObject());
    }
    stmt.free();

    res.json({
      success: true,
      period: `${dayCount}d`,
      data_points: history.length,
      data: history
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 9. 综合仪表盘数据 ==========
/**
 * GET /api/trend/dashboard
 * 仪表盘综合数据
 */
router.get('/dashboard', authMiddleware, async (req, res) => {
  try {
    // 并行获取所有数据
    const [prediction, anomalies, capacity] = await Promise.all([
      trendAnalysis.predictTrend(),
      trendAnalysis.detectAnomalies(),
      capacityPrediction.generateCapacityAlerts()
    ]);

    // 汇总统计
    const summary = {
      prediction: prediction ? {
        next_24h_alerts: prediction.next_24h_alerts,
        trend: prediction.trend,
        trend_percent: prediction.trend_percent
      } : null,
      anomalies: {
        count: anomalies.length,
        critical: anomalies.filter(a => a.severity === 'critical').length,
        warning: anomalies.filter(a => a.severity === 'warning').length
      },
      capacity: {
        alerts_count: capacity.alerts.length,
        predictions_count: capacity.predictions.length,
        critical_alerts: capacity.alerts.filter(a => a.severity === 'critical').length
      }
    };

    res.json({
      success: true,
      summary,
      details: {
        prediction,
        anomalies,
        capacity
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 10. 趋势预测（仪表盘用）==========
/**
 * GET /api/trend/prediction
 * 仪表盘趋势预测数据
 */
router.get('/prediction', authMiddleware, async (req, res) => {
  try {
    const prediction = await trendAnalysis.predictTrend();
    res.json({
      success: true,
      next_24h_alerts: prediction?.next_24h_alerts || 0,
      trend: prediction?.trend || 'stable',
      trend_percent: prediction?.trend_percent || 0
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
