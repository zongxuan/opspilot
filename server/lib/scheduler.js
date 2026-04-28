/**
 * P1 阶段：定时任务调度器
 * - 定时聚合告警历史
 * - 定时趋势分析
 * - 定时容量检查
 */

const cron = require('node-cron');
const trendAnalysis = require('./trend-analysis');
const capacityPrediction = require('./capacity-prediction');
const retrospective = require('./retrospective');

let scheduledJobs = [];

// ========== 任务状态 ==========
const taskStatus = {
  alertAggregation: { lastRun: null, status: 'idle', error: null },
  anomalyDetection: { lastRun: null, status: 'idle', error: null },
  capacityCheck: { lastRun: null, status: 'idle', error: null },
  retrospectiveCheck: { lastRun: null, status: 'idle', error: null }
};

// ========== 1. 告警聚合任务（每小时） ==========
function scheduleAlertAggregation() {
  // 每小时第5分钟执行
  const job = cron.schedule('5 * * * *', async () => {
    console.log('\n⏰ [Scheduled] Alert Aggregation -', new Date().toISOString());
    taskStatus.alertAggregation.status = 'running';

    try {
      await trendAnalysis.aggregateAlertHistory();
      taskStatus.alertAggregation.lastRun = new Date().toISOString();
      taskStatus.alertAggregation.status = 'success';
      taskStatus.alertAggregation.error = null;
    } catch (err) {
      taskStatus.alertAggregation.status = 'failed';
      taskStatus.alertAggregation.error = err.message;
      console.error('  ❌ Error:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });

  scheduledJobs.push({ name: 'alertAggregation', job });
  console.log('✅ Scheduled: Alert Aggregation (every hour at :05)');
}

// ========== 2. 异常检测任务（每小时） ==========
function scheduleAnomalyDetection() {
  // 每小时第10分钟执行
  const job = cron.schedule('10 * * * *', async () => {
    console.log('\n⏰ [Scheduled] Anomaly Detection -', new Date().toISOString());
    taskStatus.anomalyDetection.status = 'running';

    try {
      const anomalies = await trendAnalysis.detectAnomalies();

      // 如果有严重异常，触发通知（这里简化为日志）
      if (anomalies.length > 0) {
        console.log(`  🚨 Found ${anomalies.length} anomalies:`);
        anomalies.forEach(a => {
          console.log(`     - [${a.severity}] ${a.message}`);
        });
      }

      taskStatus.anomalyDetection.lastRun = new Date().toISOString();
      taskStatus.anomalyDetection.status = 'success';
      taskStatus.anomalyDetection.error = null;
    } catch (err) {
      taskStatus.anomalyDetection.status = 'failed';
      taskStatus.anomalyDetection.error = err.message;
      console.error('  ❌ Error:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });

  scheduledJobs.push({ name: 'anomalyDetection', job });
  console.log('✅ Scheduled: Anomaly Detection (every hour at :10)');
}

// ========== 3. 容量检查任务（每天） ==========
function scheduleCapacityCheck() {
  // 每天 08:00 执行
  const job = cron.schedule('0 8 * * *', async () => {
    console.log('\n⏰ [Scheduled] Capacity Check -', new Date().toISOString());
    taskStatus.capacityCheck.status = 'running';

    try {
      const result = await capacityPrediction.generateCapacityReport();

      // 如果有容量预警，记录
      if (result.alerts.length > 0) {
        console.log(`  ⚠️  ${result.alerts.length} capacity alerts generated`);
      }

      taskStatus.capacityCheck.lastRun = new Date().toISOString();
      taskStatus.capacityCheck.status = 'success';
      taskStatus.capacityCheck.error = null;
    } catch (err) {
      taskStatus.capacityCheck.status = 'failed';
      taskStatus.capacityCheck.error = err.message;
      console.error('  ❌ Error:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });

  scheduledJobs.push({ name: 'capacityCheck', job });
  console.log('✅ Scheduled: Capacity Check (daily at 08:00)');
}

// ========== 4. 趋势预测任务（每6小时） ==========
function scheduleTrendPrediction() {
  // 每6小时执行一次（0, 6, 12, 18）
  const job = cron.schedule('0 */6 * * *', async () => {
    console.log('\n⏰ [Scheduled] Trend Prediction -', new Date().toISOString());

    try {
      const prediction = await trendAnalysis.predictTrend();
      if (prediction) {
        console.log(`  📊 Next 24h: ${prediction.next_24h_alerts} alerts predicted`);
        console.log(`     Trend: ${prediction.trend} (${prediction.trend_percent > 0 ? '+' : ''}${prediction.trend_percent}%)`);
      }
    } catch (err) {
      console.error('  ❌ Error:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });

  scheduledJobs.push({ name: 'trendPrediction', job });
  console.log('✅ Scheduled: Trend Prediction (every 6 hours)');
}

// ========== 5. 复盘检查任务（每天） ==========
function scheduleRetrospectiveCheck() {
  // 每天 09:00 执行
  const job = cron.schedule('0 9 * * *', async () => {
    console.log('\n⏰ [Scheduled] Retrospective Check -', new Date().toISOString());
    taskStatus.retrospectiveCheck.status = 'running';

    try {
      const report = retrospective.runRetrospectiveCheck();
      taskStatus.retrospectiveCheck.lastRun = new Date().toISOString();
      taskStatus.retrospectiveCheck.status = 'success';
      taskStatus.retrospectiveCheck.error = null;

      if (report.retrospectives.created > 0 || report.optimizations.created > 0) {
        console.log(`  📋 Created ${report.retrospectives.created} retrospectives, ${report.optimizations.created} optimizations`);
      }
    } catch (err) {
      taskStatus.retrospectiveCheck.status = 'failed';
      taskStatus.retrospectiveCheck.error = err.message;
      console.error('  ❌ Error:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });

  scheduledJobs.push({ name: 'retrospectiveCheck', job });
  console.log('✅ Scheduled: Retrospective Check (daily at 09:00)');
}

// ========== 启动所有任务 ==========
function startAllScheduledTasks() {
  console.log('\n📋 Starting scheduled tasks...\n');

  scheduleAlertAggregation();
  scheduleAnomalyDetection();
  scheduleCapacityCheck();
  scheduleTrendPrediction();
  scheduleRetrospectiveCheck();

  console.log('\n✅ All scheduled tasks started\n');
}

// ========== 停止所有任务 ==========
function stopAllScheduledTasks() {
  scheduledJobs.forEach(({ name, job }) => {
    job.stop();
    console.log(`  ⏹️  Stopped: ${name}`);
  });
  scheduledJobs = [];
}

// ========== 获取任务状态 ==========
function getTaskStatus() {
  return taskStatus;
}

// ========== 手动触发任务 ==========
async function runTaskManually(taskName) {
  console.log(`\n🔄 Manual trigger: ${taskName}`);

  switch (taskName) {
    case 'alertAggregation':
      return await trendAnalysis.aggregateAlertHistory();
    case 'anomalyDetection':
      return await trendAnalysis.detectAnomalies();
    case 'capacityCheck':
      return await capacityPrediction.generateCapacityReport();
    case 'trendPrediction':
      return await trendAnalysis.predictTrend();
    case 'retrospectiveCheck':
      return retrospective.runRetrospectiveCheck();
    default:
      throw new Error(`Unknown task: ${taskName}`);
  }
}

// ========== 导出 ==========
module.exports = {
  startAllScheduledTasks,
  stopAllScheduledTasks,
  getTaskStatus,
  runTaskManually,
  taskStatus
};
