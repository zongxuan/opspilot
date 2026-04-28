/**
 * 监控调度器
 * - 定时采集任务调度
 * - 支持多主机并行采集
 * - 采集结果存储
 * - 数据聚合和清理
 */

const cron = require('node-cron');

// 调度任务状态
const schedulerStatus = {
  isRunning: false,
  lastRun: null,
  activeHosts: 0,
  successCount: 0,
  errorCount: 0,
  errors: []
};

// 定时任务列表
let scheduledJobs = [];

// 采集器实例
let sshCollector = null;

/**
 * 初始化调度器
 */
function init() {
  try {
    sshCollector = require('./monitor-collector-ssh');
    console.log('[MonitorScheduler] SSH collector loaded');
  } catch (e) {
    console.warn('[MonitorScheduler] SSH collector not available:', e.message);
  }
}

/**
 * 获取需要采集的主机列表
 */
function getActiveHosts() {
  if (!global.db) return [];

  const rows = global.db.exec(`
    SELECT h.id, h.asset_id, h.monitor_mode, h.enabled, h.collect_interval,
           h.timeout, h.retry_count, h.retry_interval, h.connection_config,
           h.labels, h.template_ids, h.status,
           a.name as asset_name, a.hostname, a.primary_ip, a.os_type
    FROM monitor_hosts h
    LEFT JOIN assets a ON h.asset_id = a.id
    WHERE h.enabled = 1 AND a.deleted_at IS NULL
    ORDER BY h.id
  `);

  const fields = rows[0]?.columns || [];
  return (rows[0]?.values || []).map(row => {
    const host = {};
    fields.forEach((f, i) => host[f] = row[i]);
    if (host.connection_config) {
      try { host.connection_config = JSON.parse(host.connection_config); } catch (e) {}
    }
    return host;
  });
}

/**
 * 保存采集结果到数据库
 */
function saveMetrics(hostId, metrics) {
  if (!global.db || !metrics) return;

  const timestamp = metrics.timestamp || new Date().toISOString();
  const metricsList = [];

  // 遍历所有指标
  const metricFields = [
    'cpu_usage', 'cpu_load_1m', 'cpu_load_5m', 'cpu_load_15m', 'cpu_cores',
    'memory_total', 'memory_used', 'memory_available', 'memory_usage',
    'swap_total', 'swap_used', 'swap_usage',
    'disk_total', 'disk_used', 'disk_usage',
    'network_in_bytes', 'network_out_bytes', 'network_tcp_connections',
    'process_count', 'zombie_processes', 'uptime'
  ];

  for (const field of metricFields) {
    if (metrics[field] !== undefined && metrics[field] !== null) {
      metricsList.push({
        name: field,
        value: metrics[field]
      });
    }
  }

  // 批量插入
  for (const m of metricsList) {
    try {
      global.db.run(`
        INSERT INTO metric_data_raw (host_id, metric_name, timestamp, value, labels)
        VALUES (?, ?, ?, ?, '{}')
      `, [hostId, m.name, timestamp, m.value]);
    } catch (e) {
      console.error(`[MonitorScheduler] Insert metric error: ${e.message}`);
    }
  }

  return metricsList.length;
}

/**
 * 更新主机状态
 */
function updateHostStatus(hostId, status, errorMessage = null) {
  if (!global.db) return;

  const now = new Date().toISOString();

  if (status === 'up') {
    global.db.run(`
      UPDATE monitor_hosts 
      SET status = 'up', last_check_at = ?, last_success_at = ?, consecutive_failures = 0, updated_at = ?
      WHERE id = ?
    `, [now, now, now, hostId]);
  } else {
    // 增加连续失败计数
    global.db.run(`
      UPDATE monitor_hosts 
      SET status = 'down', last_check_at = ?, consecutive_failures = consecutive_failures + 1, updated_at = ?
      WHERE id = ?
    `, [now, now, hostId]);
  }

  // 记录事件
  if (status === 'down' && errorMessage) {
    global.db.run(`
      INSERT INTO monitor_events (event_type, severity, host_id, title, message, event_time)
      VALUES ('host_down', 'error', ?, '主机采集失败', ?, ?)
    `, [hostId, errorMessage, now]);
  }
}

/**
 * 执行一轮采集
 */
async function runCollection() {
  if (schedulerStatus.isRunning) {
    console.log('[MonitorScheduler] Previous collection still running, skip');
    return;
  }

  schedulerStatus.isRunning = true;
  schedulerStatus.lastRun = new Date().toISOString();
  schedulerStatus.errors = [];

  const hosts = getActiveHosts();
  schedulerStatus.activeHosts = hosts.length;

  console.log(`[MonitorScheduler] Starting collection for ${hosts.length} hosts`);

  if (hosts.length === 0) {
    schedulerStatus.isRunning = false;
    return;
  }

  // 按采集模式分组
  const sshHosts = hosts.filter(h => h.monitor_mode === 'ssh');
  const agentHosts = hosts.filter(h => h.monitor_mode === 'agent');
  const prometheusHosts = hosts.filter(h => h.monitor_mode === 'prometheus');

  let successCount = 0;
  let errorCount = 0;

  // SSH 采集
  if (sshHosts.length > 0 && sshCollector) {
    console.log(`[MonitorScheduler] SSH collection for ${sshHosts.length} hosts`);

    const results = await sshCollector.collectBatch(sshHosts, {
      concurrency: 5,
      timeout: 30000,
      retries: 2
    });

    for (const result of results) {
      if (result.success && result.metrics) {
        const count = saveMetrics(result.host_id, result.metrics);
        updateHostStatus(result.host_id, 'up');
        successCount++;
      } else {
        updateHostStatus(result.host_id, 'down', result.error);
        errorCount++;
        schedulerStatus.errors.push({
          host_id: result.host_id,
          error: result.error
        });
      }
    }
  }

  // Agent 模式：不主动采集，等待上报
  // 只更新最后检查时间（如果有上报）
  for (const host of agentHosts) {
    // Agent 模式的主机状态由数据上报更新
  }

  // Prometheus 抓取
  if (prometheusHosts.length > 0) {
    console.log(`[MonitorScheduler] Prometheus scrape for ${prometheusHosts.length} hosts`);

    for (const host of prometheusHosts) {
      try {
        const config = host.connection_config || {};
        const endpoint = config.endpoint || `http://${host.primary_ip}:9090/metrics`;

        const response = await fetch(endpoint, { timeout: 10000 });
        if (response.ok) {
          updateHostStatus(host.id, 'up');
          successCount++;
        } else {
          throw new Error(`HTTP ${response.status}`);
        }
      } catch (err) {
        updateHostStatus(host.id, 'down', err.message);
        errorCount++;
        schedulerStatus.errors.push({
          host_id: host.id,
          error: err.message
        });
      }
    }
  }

  schedulerStatus.successCount = successCount;
  schedulerStatus.errorCount = errorCount;

  // 保存数据库
  try {
    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );
  } catch (e) {
    console.error('[MonitorScheduler] Save database error:', e.message);
  }

  console.log(`[MonitorScheduler] Collection completed: ${successCount} success, ${errorCount} errors`);

  // 检查阈值并生成告警
  try {
    const alertEngine = require('./alert-engine');
    await alertEngine.runThresholdChecks();
  } catch (e) {
    console.error('[MonitorScheduler] Alert check error:', e.message);
  }

  schedulerStatus.isRunning = false;
}

/**
 * 数据聚合：原始 -> 小时
 */
async function aggregateToHourly() {
  if (!global.db) return;

  console.log('[MonitorScheduler] Running hourly aggregation');
  const now = new Date();
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);
  hourStart.setHours(hourStart.getHours() - 1);

  const hourEnd = new Date(hourStart.getTime() + 60 * 60 * 1000);

  try {
    const rows = global.db.exec(`
      SELECT 
        host_id,
        metric_name,
        AVG(value) as value_avg,
        MIN(value) as value_min,
        MAX(value) as value_max,
        SUM(value) as value_sum,
        COUNT(*) as value_count
      FROM metric_data_raw
      WHERE timestamp >= ? AND timestamp < ?
      GROUP BY host_id, metric_name
    `, [hourStart.toISOString(), hourEnd.toISOString()]);

    const timestamp = hourStart.toISOString();

    for (const row of (rows[0]?.values || [])) {
      const [host_id, metric_name, value_avg, value_min, value_max, value_sum, value_count] = row;

      // 使用 REPLACE 避免重复
      global.db.run(`
        INSERT OR REPLACE INTO metric_data_hourly 
        (host_id, metric_name, timestamp, value_avg, value_min, value_max, value_sum, value_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [host_id, metric_name, timestamp, value_avg, value_min, value_max, value_sum, value_count]);
    }

    console.log(`[MonitorScheduler] Hourly aggregation: ${rows[0]?.values?.length || 0} records`);

    // 保存数据库
    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );
  } catch (e) {
    console.error('[MonitorScheduler] Hourly aggregation error:', e.message);
  }
}

/**
 * 数据聚合：小时 -> 日
 */
async function aggregateToDaily() {
  if (!global.db) return;

  console.log('[MonitorScheduler] Running daily aggregation');
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  dayStart.setDate(dayStart.getDate() - 1);

  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  try {
    const rows = global.db.exec(`
      SELECT 
        host_id,
        metric_name,
        AVG(value_avg) as value_avg,
        MIN(value_min) as value_min,
        MAX(value_max) as value_max,
        SUM(value_sum) as value_sum,
        SUM(value_count) as value_count
      FROM metric_data_hourly
      WHERE timestamp >= ? AND timestamp < ?
      GROUP BY host_id, metric_name
    `, [dayStart.toISOString(), dayEnd.toISOString()]);

    const timestamp = dayStart.toISOString().split('T')[0] + 'T00:00:00.000Z';

    for (const row of (rows[0]?.values || [])) {
      const [host_id, metric_name, value_avg, value_min, value_max, value_sum, value_count] = row;

      global.db.run(`
        INSERT OR REPLACE INTO metric_data_daily 
        (host_id, metric_name, timestamp, value_avg, value_min, value_max, value_sum, value_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [host_id, metric_name, timestamp, value_avg, value_min, value_max, value_sum, value_count]);
    }

    console.log(`[MonitorScheduler] Daily aggregation: ${rows[0]?.values?.length || 0} records`);
  } catch (e) {
    console.error('[MonitorScheduler] Daily aggregation error:', e.message);
  }
}

/**
 * 清理过期数据
 */
async function cleanupOldData() {
  if (!global.db) return;

  console.log('[MonitorScheduler] Running data cleanup');

  try {
    // 原始数据保留7天
    const rawCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const rawResult = global.db.run(
      'DELETE FROM metric_data_raw WHERE timestamp < ?',
      [rawCutoff]
    );

    // 小时数据保留30天
    const hourlyCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const hourlyResult = global.db.run(
      'DELETE FROM metric_data_hourly WHERE timestamp < ?',
      [hourlyCutoff]
    );

    // 日数据保留365天
    const dailyCutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
    const dailyResult = global.db.run(
      'DELETE FROM metric_data_daily WHERE timestamp < ?',
      [dailyCutoff]
    );

    console.log(`[MonitorScheduler] Cleanup: raw=${rawResult.changes || 0}, hourly=${hourlyResult.changes || 0}, daily=${dailyResult.changes || 0}`);
  } catch (e) {
    console.error('[MonitorScheduler] Cleanup error:', e.message);
  }
}

/**
 * 启动调度器
 */
function start() {
  if (scheduledJobs.length > 0) {
    console.log('[MonitorScheduler] Already running');
    return;
  }

  console.log('[MonitorScheduler] Starting...');

  // 每分钟采集
  const collectJob = cron.schedule('* * * * *', async () => {
    await runCollection();
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });
  scheduledJobs.push({ name: 'collection', job: collectJob });

  // 每小时聚合（整点后5分钟）
  const hourlyJob = cron.schedule('5 * * * *', async () => {
    await aggregateToHourly();
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });
  scheduledJobs.push({ name: 'hourly_aggregation', job: hourlyJob });

  // 每天聚合（凌晨1点）
  const dailyJob = cron.schedule('0 1 * * *', async () => {
    await aggregateToDaily();
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });
  scheduledJobs.push({ name: 'daily_aggregation', job: dailyJob });

  // 每天清理（凌晨2点）
  const cleanupJob = cron.schedule('0 2 * * *', async () => {
    await cleanupOldData();
  }, {
    scheduled: true,
    timezone: 'Asia/Shanghai'
  });
  scheduledJobs.push({ name: 'cleanup', job: cleanupJob });

  console.log('[MonitorScheduler] Started with 4 scheduled jobs');
}

/**
 * 停止调度器
 */
function stop() {
  console.log('[MonitorScheduler] Stopping...');

  for (const { name, job } of scheduledJobs) {
    job.stop();
    console.log(`[MonitorScheduler] Stopped: ${name}`);
  }

  scheduledJobs = [];
  console.log('[MonitorScheduler] Stopped');
}

/**
 * 获取调度器状态
 */
function getStatus() {
  return {
    ...schedulerStatus,
    jobs: scheduledJobs.map(j => j.name)
  };
}

/**
 * 手动触发采集
 */
async function runManualCollection(hostIds = null) {
  if (hostIds && hostIds.length > 0) {
    // 只采集指定的主机
    const hosts = getActiveHosts().filter(h => hostIds.includes(h.id));

    if (hosts.length === 0) {
      return { success: false, message: 'No valid hosts found' };
    }

    const results = [];

    for (const host of hosts) {
      if (host.monitor_mode === 'ssh' && sshCollector) {
        const result = await sshCollector.collect(host);
        if (result.success) {
          saveMetrics(host.id, result.metrics);
          updateHostStatus(host.id, 'up');
        } else {
          updateHostStatus(host.id, 'down', result.error);
        }
        results.push({ host_id: host.id, success: result.success, error: result.error });
      }
    }

    return { success: true, results };
  }

  // 全量采集
  await runCollection();
  return { success: true };
}

// 初始化
init();

module.exports = {
  start,
  stop,
  getStatus,
  runCollection,
  runManualCollection,
  aggregateToHourly,
  aggregateToDaily,
  cleanupOldData
};
