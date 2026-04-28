/**
 * P1 阶段：趋势分析和预测模块
 * - 定时聚合告警历史
 * - 异常检测
 * - 趋势预测
 */

const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

// ========== 配置 ==========
const AGGREGATION_INTERVAL_MS = 60 * 60 * 1000; // 1小时
const ANOMALY_THRESHOLD_MULTIPLIER = 2; // 超过平均值2倍视为异常
const PREDICTION_WINDOW_HOURS = 24; // 预测未来24小时

let db = null;
let SQL = null;

// ========== 初始化数据库 ==========
async function initDB() {
  if (db) return db;

  SQL = await initSqlJs();
  const dbPath = path.join(__dirname, '..', 'ops.db');
  const dbBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  db = new SQL.Database(dbBuffer);

  return db;
}

function saveDB() {
  if (!db) return;
  const data = db.export();
  const dbPath = path.join(__dirname, '..', 'ops.db');
  fs.writeFileSync(dbPath, Buffer.from(data));
}

function queryOne(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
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
    const stmt = db.prepare(sql);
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
  db.run(sql, params);
}

// ========== 1. 告警数据聚合 ==========
/**
 * 聚合过去一小时的告警数据到历史表
 */
async function aggregateAlertHistory() {
  await initDB();

  const now = new Date();
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);
  const hourISO = hourStart.toISOString();
  const prevHourISO = new Date(hourStart.getTime() - 3600000).toISOString();

  console.log(`📊 Aggregating alerts for hour: ${hourISO}`);

  try {
    // 统计过去一小时的数据
    const stats = queryOne(`
      SELECT
        COUNT(*) as alert_count,
        SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) as p1_count,
        SUM(CASE WHEN severity = 'warning' THEN 1 ELSE 0 END) as p2_count,
        SUM(CASE WHEN severity = 'info' THEN 1 ELSE 0 END) as p3_count,
        AVG(mttr_seconds) as avg_mttr_seconds,
        SUM(CASE WHEN acknowledged_at IS NOT NULL THEN 1 ELSE 0 END) as acknowledged_count,
        SUM(CASE WHEN resolved_at IS NOT NULL THEN 1 ELSE 0 END) as resolved_count
      FROM alerts
      WHERE created_at >= ? AND created_at < ?
    `, [prevHourISO, hourISO]);

    if (!stats) {
      console.log('  ⚠️  No alerts found for this hour');
      return null;
    }

    // 插入或更新历史表
    try {
      runSql(`
        INSERT INTO alert_history_hourly (hour, alert_count, p1_count, p2_count, p3_count, avg_mttr_seconds, acknowledged_count, resolved_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        prevHourISO,
        stats.alert_count || 0,
        stats.p1_count || 0,
        stats.p2_count || 0,
        stats.p3_count || 0,
        Math.round(stats.avg_mttr_seconds) || 0,
        stats.acknowledged_count || 0,
        stats.resolved_count || 0
      ]);
      saveDB();
      console.log(`  ✅ Aggregated: ${stats.alert_count} alerts, P1=${stats.p1_count}, P2=${stats.p2_count}`);
    } catch (e) {
      // 如果已存在，则更新
      if (e.message.includes('UNIQUE constraint failed')) {
        runSql(`
          UPDATE alert_history_hourly
          SET alert_count = ?, p1_count = ?, p2_count = ?, p3_count = ?,
              avg_mttr_seconds = ?, acknowledged_count = ?, resolved_count = ?
          WHERE hour = ?
        `, [
          stats.alert_count || 0,
          stats.p1_count || 0,
          stats.p2_count || 0,
          stats.p3_count || 0,
          Math.round(stats.avg_mttr_seconds) || 0,
          stats.acknowledged_count || 0,
          stats.resolved_count || 0,
          prevHourISO
        ]);
        saveDB();
        console.log(`  ✅ Updated: ${stats.alert_count} alerts`);
      } else {
        throw e;
      }
    }

    return stats;
  } catch (err) {
    console.error('  ❌ Aggregation failed:', err.message);
    return null;
  }
}

// ========== 2. 异常检测 ==========
/**
 * 检测告警量异常
 */
async function detectAnomalies() {
  await initDB();

  console.log('🔍 Detecting anomalies...');

  // 获取过去24小时的数据
  const history = queryAll(`
    SELECT * FROM alert_history_hourly
    WHERE hour >= datetime('now', '-24 hours')
    ORDER BY hour DESC
    LIMIT 24
  `);

  if (history.length < 3) {
    console.log('  ⚠️  Not enough data for anomaly detection');
    return [];
  }

  const anomalies = [];

  // 计算平均值和标准差
  const counts = history.map(h => h.alert_count || 0);
  const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
  const variance = counts.reduce((sum, val) => sum + Math.pow(val - avg, 2), 0) / counts.length;
  const stdDev = Math.sqrt(variance);

  // 最新一小时的数据
  const latest = history[0];
  const latestCount = latest.alert_count || 0;

  // Z-score 检测
  const zScore = stdDev > 0 ? (latestCount - avg) / stdDev : 0;

  if (zScore > 2) {
    anomalies.push({
      type: 'alert_spike',
      severity: zScore > 3 ? 'critical' : 'warning',
      hour: latest.hour,
      current_value: latestCount,
      avg_value: Math.round(avg),
      z_score: Math.round(zScore * 10) / 10,
      message: `告警量异常：当前 ${latestCount} 次，平均值 ${Math.round(avg)} 次，Z-score ${zScore.toFixed(1)}`
    });
    console.log(`  🚨 Anomaly detected: alert spike (z=${zScore.toFixed(1)})`);
  }

  // P1 告警激增检测
  const p1Counts = history.map(h => h.p1_count || 0);
  const p1Avg = p1Counts.reduce((a, b) => a + b, 0) / p1Counts.length;
  const latestP1 = latest.p1_count || 0;

  if (latestP1 > p1Avg * 2 && latestP1 > 3) {
    anomalies.push({
      type: 'p1_spike',
      severity: 'warning',
      hour: latest.hour,
      current_value: latestP1,
      avg_value: Math.round(p1Avg),
      message: `P1 告警激增：当前 ${latestP1} 次，平均值 ${Math.round(p1Avg)} 次`
    });
    console.log(`  ⚠️  P1 spike detected: ${latestP1} vs avg ${Math.round(p1Avg)}`);
  }

  // MTTR 异常检测
  const mttrs = history.filter(h => h.avg_mttr_seconds && h.avg_mttr_seconds > 0).map(h => h.avg_mttr_seconds);
  if (mttrs.length >= 3 && latest.avg_mttr_seconds) {
    const mttrAvg = mttrs.reduce((a, b) => a + b, 0) / mttrs.length;
    const latestMttr = latest.avg_mttr_seconds;

    if (latestMttr > mttrAvg * 1.5) {
      anomalies.push({
        type: 'mttr_increase',
        severity: 'warning',
        hour: latest.hour,
        current_value: Math.round(latestMttr / 60),
        avg_value: Math.round(mttrAvg / 60),
        message: `MTTR 增加：当前 ${Math.round(latestMttr / 60)} 分钟，平均值 ${Math.round(mttrAvg / 60)} 分钟`
      });
      console.log(`  ⚠️  MTTR increase detected`);
    }
  }

  return anomalies;
}

// ========== 3. 趋势预测 ==========
/**
 * 预测未来告警量
 */
async function predictTrend() {
  await initDB();

  console.log('📈 Predicting trend...');

  // 获取过去7天的数据
  const history = queryAll(`
    SELECT hour, alert_count, p1_count
    FROM alert_history_hourly
    WHERE hour >= datetime('now', '-7 days')
    ORDER BY hour ASC
  `);

  if (history.length < 24) {
    console.log('  ⚠️  Not enough data for prediction');
    return null;
  }

  // 简单移动平均预测
  const recentHours = history.slice(-24);
  const recentCounts = recentHours.map(h => h.alert_count || 0);
  const recentP1s = recentHours.map(h => h.p1_count || 0);

  const avgAlerts = recentCounts.reduce((a, b) => a + b, 0) / 24;
  const avgP1s = recentP1s.reduce((a, b) => a + b, 0) / 24;

  // 趋势方向（最近6小时 vs 前6小时）
  const last6 = recentCounts.slice(-6);
  const prev6 = recentCounts.slice(-12, -6);
  const last6Avg = last6.reduce((a, b) => a + b, 0) / 6;
  const prev6Avg = prev6.reduce((a, b) => a + b, 0) / 6;

  let trend = 'stable';
  let trendPercent = 0;
  if (prev6Avg > 0) {
    trendPercent = ((last6Avg - prev6Avg) / prev6Avg * 100);
    if (trendPercent > 20) trend = 'increasing';
    else if (trendPercent < -20) trend = 'decreasing';
  }

  // 预测未来24小时
  const prediction = {
    next_24h_alerts: Math.round(avgAlerts * 24),
    next_24h_p1: Math.round(avgP1s * 24),
    trend: trend,
    trend_percent: Math.round(trendPercent),
    confidence: history.length >= 168 ? 'high' : 'medium', // 168 = 7天
    hourly_avg: Math.round(avgAlerts),
    p1_hourly_avg: Math.round(avgP1s)
  };

  console.log(`  📊 Prediction: ${prediction.next_24h_alerts} alerts in next 24h (${trend})`);

  return prediction;
}

// ========== 4. 生成预警报告 ==========
/**
 * 生成综合预警报告
 */
async function generateAlertReport() {
  console.log('\n' + '='.repeat(50));
  console.log('📊 OPS Platform Trend Analysis Report');
  console.log('  Time:', new Date().toISOString());
  console.log('='.repeat(50));

  // 聚合数据
  const aggResult = await aggregateAlertHistory();

  // 检测异常
  const anomalies = await detectAnomalies();

  // 预测趋势
  const prediction = await predictTrend();

  // 生成报告
  const report = {
    timestamp: new Date().toISOString(),
    aggregation: aggResult,
    anomalies: anomalies,
    prediction: prediction,
    recommendations: []
  };

  // 添加建议
  if (anomalies.length > 0) {
    report.recommendations.push({
      priority: 'high',
      action: '检查告警异常',
      reason: `检测到 ${anomalies.length} 个异常指标`
    });
  }

  if (prediction && prediction.trend === 'increasing') {
    report.recommendations.push({
      priority: 'medium',
      action: '关注告警趋势',
      reason: `告警量呈上升趋势（+${prediction.trend_percent}%）`
    });
  }

  console.log('\n📋 Recommendations:');
  report.recommendations.forEach((rec, i) => {
    console.log(`  ${i + 1}. [${rec.priority.toUpperCase()}] ${rec.action}`);
    console.log(`     Reason: ${rec.reason}`);
  });

  console.log('\n' + '='.repeat(50) + '\n');

  return report;
}

// ========== 导出 ==========
module.exports = {
  initDB,
  aggregateAlertHistory,
  detectAnomalies,
  predictTrend,
  generateAlertReport
};

// ========== 命令行执行 ==========
if (require.main === module) {
  generateAlertReport().catch(err => {
    console.error('❌ Error:', err);
    process.exit(1);
  });
}
