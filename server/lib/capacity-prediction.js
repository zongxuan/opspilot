/**
 * P1 阶段：容量预测模块
 * - 资源使用趋势分析
 * - 容量预警
 * - 资源耗尽预测
 */

const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

let db = null;

// ========== 初始化 ==========
async function initDB() {
  if (db) return db;

  const SQL = await initSqlJs();
  const dbPath = path.join(__dirname, '..', 'ops.db');
  const dbBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  db = new SQL.Database(dbBuffer);

  // 确保容量监控表存在
  db.run(`
    CREATE TABLE IF NOT EXISTS capacity_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER,
      asset_name TEXT,
      metric_type TEXT NOT NULL,
      metric_value REAL NOT NULL,
      unit TEXT,
      recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (asset_id) REFERENCES assets(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS capacity_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER,
      asset_name TEXT,
      metric_type TEXT NOT NULL,
      current_value REAL,
      predicted_full_date DATE,
      days_until_full INTEGER,
      trend_direction TEXT,
      growth_rate REAL,
      prediction_confidence TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const data = db.export();
  fs.writeFileSync(dbPath, Buffer.from(data));

  return db;
}

function saveDB() {
  if (!db) return;
  const data = db.export();
  const dbPath = path.join(__dirname, '..', 'ops.db');
  fs.writeFileSync(dbPath, Buffer.from(data));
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

// ========== 1. 记录容量指标 ==========
/**
 * 记录资产容量数据
 */
async function recordCapacityMetric(assetId, assetName, metricType, value, unit = '%') {
  await initDB();

  const now = new Date().toISOString();

  try {
    runSql(`
      INSERT INTO capacity_metrics (asset_id, asset_name, metric_type, metric_value, unit, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [assetId, assetName, metricType, value, unit, now]);

    saveDB();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// ========== 2. 分析容量趋势 ==========
/**
 * 分析单个资产的容量趋势
 */
async function analyzeCapacityTrend(assetId, metricType, days = 7) {
  await initDB();

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  const startISO = startDate.toISOString();

  const metrics = queryAll(`
    SELECT metric_value, recorded_at
    FROM capacity_metrics
    WHERE asset_id = ? AND metric_type = ?
      AND recorded_at >= ?
    ORDER BY recorded_at ASC
  `, [assetId, metricType, startISO]);

  if (metrics.length < 3) {
    return { has_trend: false, reason: 'Insufficient data points' };
  }

  // 线性回归计算趋势
  const n = metrics.length;
  const values = metrics.map(m => m.metric_value);
  const timestamps = metrics.map((m, i) => i); // 使用索引作为 X

  // 计算斜率（增长率）
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumX2 += i * i;
  }

  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;

  // 当前值
  const currentValue = values[n - 1];

  // 预测达到 100% 的时间
  let predictedFullDate = null;
  let daysUntilFull = null;

  if (slope > 0 && currentValue < 100) {
    // 计算何时达到 100%
    const hoursUntilFull = (100 - intercept) / slope - (n - 1);
    if (hoursUntilFull > 0) {
      daysUntilFull = hoursUntilFull / 24;
      const fullDate = new Date();
      fullDate.setHours(fullDate.getHours() + hoursUntilFull);
      predictedFullDate = fullDate.toISOString().split('T')[0];
    }
  }

  // 趋势方向
  let trendDirection = 'stable';
  if (slope > 0.1) trendDirection = 'increasing';
  else if (slope < -0.1) trendDirection = 'decreasing';

  // 增长率（每天）
  const growthRatePerDay = slope * 24;

  return {
    has_trend: true,
    current_value: Math.round(currentValue * 10) / 10,
    trend_direction: trendDirection,
    slope: Math.round(slope * 1000) / 1000,
    growth_rate_per_day: Math.round(growthRatePerDay * 10) / 10,
    predicted_full_date: predictedFullDate,
    days_until_full: daysUntilFull ? Math.round(daysUntilFull) : null,
    confidence: n >= 10 ? 'high' : 'medium',
    data_points: n
  };
}

// ========== 3. 生成容量预警 ==========
/**
 * 扫描所有资产，生成容量预警
 */
async function generateCapacityAlerts() {
  await initDB();

  console.log('\n📊 Analyzing capacity trends...\n');

  const alerts = [];

  // 获取所有服务器资产
  const servers = queryAll(`
    SELECT id, name, hostname, primary_ip, environment
    FROM assets
    WHERE category_id = 1  -- 服务器
      AND status_id = 1    -- 在线
    LIMIT 50
  `);

  console.log(`  Found ${servers.length} servers to analyze`);

  // 模拟采集数据（实际环境应从监控 API 获取）
  for (const server of servers) {
    // 模拟 CPU 使用率
    const cpuUsage = Math.random() * 80 + 10;
    await recordCapacityMetric(server.id, server.name, 'cpu_usage', cpuUsage, '%');

    // 模拟内存使用率
    const memUsage = Math.random() * 70 + 20;
    await recordCapacityMetric(server.id, server.name, 'memory_usage', memUsage, '%');

    // 模拟磁盘使用率
    const diskUsage = Math.random() * 60 + 30;
    await recordCapacityMetric(server.id, server.name, 'disk_usage', diskUsage, '%');

    // 检查是否接近阈值
    if (cpuUsage > 80) {
      alerts.push({
        asset_id: server.id,
        asset_name: server.name,
        metric_type: 'cpu_usage',
        current_value: cpuUsage,
        threshold: 80,
        severity: cpuUsage > 90 ? 'critical' : 'warning',
        message: `CPU 使用率 ${cpuUsage.toFixed(1)}%，超过阈值 80%`
      });
    }

    if (memUsage > 85) {
      alerts.push({
        asset_id: server.id,
        asset_name: server.name,
        metric_type: 'memory_usage',
        current_value: memUsage,
        threshold: 85,
        severity: memUsage > 95 ? 'critical' : 'warning',
        message: `内存使用率 ${memUsage.toFixed(1)}%，超过阈值 85%`
      });
    }

    if (diskUsage > 85) {
      alerts.push({
        asset_id: server.id,
        asset_name: server.name,
        metric_type: 'disk_usage',
        current_value: diskUsage,
        threshold: 85,
        severity: diskUsage > 95 ? 'critical' : 'warning',
        message: `磁盘使用率 ${diskUsage.toFixed(1)}%，超过阈值 85%`
      });
    }
  }

  console.log(`  Generated ${alerts.length} capacity alerts`);

  // 分析趋势并预测
  const predictions = [];

  for (const server of servers.slice(0, 10)) { // 只分析前10台做示例
    const trend = await analyzeCapacityTrend(server.id, 'disk_usage', 7);
    if (trend.has_trend && trend.days_until_full && trend.days_until_full < 30) {
      predictions.push({
        asset_id: server.id,
        asset_name: server.name,
        metric_type: 'disk_usage',
        current_value: trend.current_value,
        predicted_full_date: trend.predicted_full_date,
        days_until_full: trend.days_until_full,
        growth_rate: trend.growth_rate_per_day
      });

      // 保存预测结果
      runSql(`
        INSERT INTO capacity_predictions
          (asset_id, asset_name, metric_type, current_value, predicted_full_date, days_until_full, trend_direction, growth_rate, prediction_confidence)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        server.id, server.name, 'disk_usage', trend.current_value,
        trend.predicted_full_date, trend.days_until_full, trend.trend_direction,
        trend.growth_rate_per_day, trend.confidence
      ]);
    }
  }

  if (predictions.length > 0) {
    saveDB();
  }

  return { alerts, predictions };
}

// ========== 4. 容量报告 ==========
async function generateCapacityReport() {
  await initDB();

  console.log('\n' + '='.repeat(50));
  console.log('📊 Capacity Prediction Report');
  console.log('  Time:', new Date().toISOString());
  console.log('='.repeat(50));

  const result = await generateCapacityAlerts();

  console.log('\n🚨 Capacity Alerts:');
  if (result.alerts.length === 0) {
    console.log('  ✅ No capacity alerts');
  } else {
    result.alerts.forEach(alert => {
      console.log(`  [${alert.severity.toUpperCase()}] ${alert.asset_name}: ${alert.message}`);
    });
  }

  console.log('\n📈 Capacity Predictions (next 30 days):');
  if (result.predictions.length === 0) {
    console.log('  ✅ No imminent capacity issues');
  } else {
    result.predictions.forEach(pred => {
      console.log(`  ⚠️  ${pred.asset_name}: 磁盘预计 ${pred.days_until_full} 天后满 (${pred.predicted_full_date})`);
    });
  }

  console.log('\n' + '='.repeat(50) + '\n');

  return result;
}

// ========== 导出 ==========
module.exports = {
  initDB,
  recordCapacityMetric,
  analyzeCapacityTrend,
  generateCapacityAlerts,
  generateCapacityReport
};

// ========== 命令行执行 ==========
if (require.main === module) {
  generateCapacityReport().catch(err => {
    console.error('❌ Error:', err);
    process.exit(1);
  });
}
