/**
 * 告警引擎
 * - 基于阈值的告警
 * - 多条件告警
 * - 告警静默/抑制
 * - 告警通知
 */

const crypto = require('crypto');

// 告警状态缓存（用于持续时长判断）
const alertStateCache = new Map();
// 缓存持久化路径
const CACHE_FILE = require('path').join(__dirname, '..', 'alert-state-cache.json');

/**
 * 保存告警状态缓存到文件
 */
function saveAlertStateCache() {
  try {
    const data = {};
    for (const [key, val] of alertStateCache) {
      data[key] = val;
    }
    require('fs').writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('[AlertEngine] Failed to save cache:', e.message);
  }
}

/**
 * 加载告警状态缓存
 */
function loadAlertStateCache() {
  try {
    if (require('fs').existsSync(CACHE_FILE)) {
      const data = JSON.parse(require('fs').readFileSync(CACHE_FILE, 'utf8'));
      for (const [key, val] of Object.entries(data)) {
        alertStateCache.set(key, val);
      }
      console.log('[AlertEngine] Loaded alert state cache:', alertStateCache.size, 'entries');
    }
  } catch (e) {
    console.error('[AlertEngine] Failed to load cache:', e.message);
  }
}

/**
 * 发送告警通知
 */
async function sendAlertNotification(alert, channelConfig) {
  if (!global.db) return;
  
  try {
    const notificationModule = require('../lib/notifications');
    if (notificationModule && notificationModule.sendAlertNotification) {
      await notificationModule.sendAlertNotification(alert, channelConfig);
    }
  } catch (e) {
    console.error('[AlertEngine] Notification error:', e.message);
  }
}

/**
 * 获取告警通知渠道配置
 */
function getAlertNotificationChannels(severity) {
  if (!global.db) return [];
  
  const rows = global.db.exec(`
    SELECT id, channel_type, config, severity_filter
    FROM notification_channels
    WHERE enabled = 1 AND alert_enabled = 1
  `);
  
  const channels = [];
  for (const row of (rows[0]?.values || [])) {
    const [id, channel_type, config, severity_filter] = row;
    let severityOk = !severity_filter || severity_filter === severity;
    if (severityOk) {
      channels.push({ id, channel_type, config: JSON.parse(config || '{}') });
    }
  }
  return channels;
}

/**
 * 检查单个指标是否触发阈值
 */
function checkMetricThreshold(metricName, value, thresholds) {
  const { warning_threshold, critical_threshold, warning_operator = '>', critical_operator = '>' } = thresholds;

  const operators = {
    '>': (a, b) => a > b,
    '>=': (a, b) => a >= b,
    '<': (a, b) => a < b,
    '<=': (a, b) => a <= b,
    '==': (a, b) => a === b,
    '!=': (a, b) => a !== b
  };

  // 先检查 critical
  if (critical_threshold !== null && critical_threshold !== undefined) {
    const op = operators[critical_operator] || operators['>'];
    if (op(value, critical_threshold)) {
      return { triggered: true, severity: 'critical', threshold: critical_threshold, operator: critical_operator };
    }
  }

  // 再检查 warning
  if (warning_threshold !== null && warning_threshold !== undefined) {
    const op = operators[warning_operator] || operators['>'];
    if (op(value, warning_threshold)) {
      return { triggered: true, severity: 'warning', threshold: warning_threshold, operator: warning_operator };
    }
  }

  return { triggered: false };
}

/**
 * 检查静默规则
 */
function checkSilence(alertName, labels = {}) {
  if (!global.db) return { silenced: false };

  const now = new Date().toISOString();

  const rows = global.db.exec(`
    SELECT id, name, matchers 
    FROM alert_silences 
    WHERE status = 'active' 
    AND starts_at <= ? 
    AND ends_at >= ?
  `, [now, now]);

  for (const row of (rows[0]?.values || [])) {
    const [id, name, matchersJson] = row;
    let matchers = {};

    try {
      matchers = JSON.parse(matchersJson);
    } catch (e) {
      continue;
    }

    // 检查匹配器
    let matched = true;
    for (const [key, pattern] of Object.entries(matchers)) {
      if (key === 'alertname') {
        if (alertName !== pattern && !new RegExp(pattern).test(alertName)) {
          matched = false;
          break;
        }
      } else if (labels[key]) {
        if (labels[key] !== pattern && !new RegExp(pattern).test(labels[key])) {
          matched = false;
          break;
        }
      } else {
        matched = false;
        break;
      }
    }

    if (matched) {
      return { silenced: true, silence_id: id, silence_name: name };
    }
  }

  return { silenced: false };
}

/**
 * 检查抑制规则
 */
function checkInhibition(alertName, labels = {}) {
  if (!global.db) return { inhibited: false };

  const rows = global.db.exec(`
    SELECT id, name, source_matchers, target_matchers, equal_labels
    FROM alert_inhibitions
    WHERE enabled = 1
  `);

  for (const row of (rows[0]?.values || [])) {
    const [id, name, sourceMatchersJson, targetMatchersJson, equalLabelsJson] = row;

    let sourceMatchers = {}, targetMatchers = {}, equalLabels = [];
    try {
      sourceMatchers = JSON.parse(sourceMatchersJson);
      targetMatchers = JSON.parse(targetMatchersJson);
      equalLabels = JSON.parse(equalLabelsJson);
    } catch (e) {
      continue;
    }

    // 检查当前告警是否匹配 target_matchers
    let targetMatched = true;
    for (const [key, pattern] of Object.entries(targetMatchers)) {
      const value = key === 'alertname' ? alertName : labels[key];
      if (!value || (value !== pattern && !new RegExp(pattern).test(value))) {
        targetMatched = false;
        break;
      }
    }

    if (!targetMatched) continue;

    // 查找是否有匹配 source_matchers 的活跃告警
    const activeAlerts = global.db.exec(`
      SELECT labels FROM alerts WHERE status IN ('firing', 'acknowledged')
    `);

    for (const alertRow of (activeAlerts[0]?.values || [])) {
      let alertLabels = {};
      try {
        alertLabels = JSON.parse(alertRow[0] || '{}');
      } catch (e) {
        continue;
      }

      // 检查 source_matchers
      let sourceMatched = true;
      for (const [key, pattern] of Object.entries(sourceMatchers)) {
        const value = alertLabels[key];
        if (!value || (value !== pattern && !new RegExp(pattern).test(value))) {
          sourceMatched = false;
          break;
        }
      }

      if (sourceMatched) {
        // 检查 equal_labels
        if (equalLabels.length > 0) {
          let allEqual = true;
          for (const labelKey of equalLabels) {
            if (labels[labelKey] !== alertLabels[labelKey]) {
              allEqual = false;
              break;
            }
          }
          if (!allEqual) continue;
        }

        return { inhibited: true, inhibition_id: id, inhibition_name: name };
      }
    }
  }

  return { inhibited: false };
}

/**
 * 创建告警
 */
function createAlert(hostId, metricName, value, thresholdInfo, labels = {}) {
  if (!global.db) return null;

  const now = new Date().toISOString();
  const alertName = labels.alertname || `MetricThreshold:${metricName}`;

  // 生成告警 ID
  const alertId = crypto
    .createHash('md5')
    .update(`${hostId}:${metricName}:${alertName}`)
    .digest('hex');

  // 检查静默
  const silenceResult = checkSilence(alertName, labels);
  if (silenceResult.silenced) {
    console.log(`[AlertEngine] Alert ${alertName} is silenced by ${silenceResult.silence_name}`);
    return { silenced: true, silence_id: silenceResult.silence_id };
  }

  // 检查抑制
  const inhibitionResult = checkInhibition(alertName, labels);
  if (inhibitionResult.inhibited) {
    console.log(`[AlertEngine] Alert ${alertName} is inhibited by ${inhibitionResult.inhibition_name}`);
    return { inhibited: true, inhibition_id: inhibitionResult.inhibition_id };
  }

  // 检查是否已存在相同告警
  const existingAlert = global.db.exec(
    'SELECT id, status FROM alerts WHERE alert_id = ? AND status IN (?, ?)',
    [alertId, 'firing', 'acknowledged']
  );

  if (existingAlert[0]?.values?.length) {
    // 更新现有告警
    global.db.run(`
      UPDATE alerts SET 
        description = ?,
        labels = ?,
        updated_at = ?
      WHERE alert_id = ?
    `, [
      `指标 ${metricName} 当前值 ${value}，${thresholdInfo.operator} 阈值 ${thresholdInfo.threshold}`,
      JSON.stringify({ ...labels, host_id: hostId, metric_name: metricName, current_value: value }),
      now,
      alertId
    ]);

    return { updated: true, alert_id: alertId };
  }

  // 创建新告警
  global.db.run(`
    INSERT INTO alerts (
      alert_id, status, severity, alert_name, summary, description,
      source, labels, annotations, starts_at, created_at, dedup_key
    ) VALUES (?, 'firing', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    alertId,
    thresholdInfo.severity,
    alertName,
    `指标 ${metricName} 超过阈值`,
    `指标 ${metricName} 当前值 ${value}，${thresholdInfo.operator} 阈值 ${thresholdInfo.threshold}`,
    'monitor',
    JSON.stringify({ ...labels, host_id: hostId, metric_name: metricName, current_value: value }),
    JSON.stringify({ value, threshold: thresholdInfo.threshold }),
    now,
    now,
    alertId
  ]);

  // 记录告警历史
  global.db.run(`
    INSERT INTO alert_history (alert_id, event_type, event_time, operator_type, details, metric_value, metric_name, host_id)
    VALUES (?, 'created', ?, 'auto', ?, ?, ?, ?)
  `, [alertId, now, JSON.stringify({ threshold: thresholdInfo }), value, metricName, hostId]);

  console.log(`[AlertEngine] Created alert: ${alertName} (${thresholdInfo.severity})`);

  // 广播告警到 WebSocket 客户端
  if (global.broadcastToClients) {
    global.broadcastToClients('alert', {
      alert_id: alertId,
      alert_name: alertName,
      severity: thresholdInfo.severity,
      host_id: hostId,
      metric_name: metricName,
      value: value,
      threshold: thresholdInfo.threshold,
      timestamp: now
    });
  }

  return { created: true, alert_id: alertId, severity: thresholdInfo.severity };
}

/**
 * 解除告警
 */
function resolveAlert(hostId, metricName, labels = {}) {
  if (!global.db) return;

  const now = new Date().toISOString();
  const alertName = labels.alertname || `MetricThreshold:${metricName}`;

  const alertId = crypto
    .createHash('md5')
    .update(`${hostId}:${metricName}:${alertName}`)
    .digest('hex');

  // 更新告警状态
  const result = global.db.run(`
    UPDATE alerts SET status = 'resolved', resolved_at = ?
    WHERE alert_id = ? AND status IN (?, ?)
  `, [now, alertId, 'firing', 'acknowledged']);

  if (result.changes > 0) {
    // 记录告警历史
    global.db.run(`
      INSERT INTO alert_history (alert_id, event_type, event_time, operator_type, details, metric_name, host_id)
      VALUES (?, 'resolved', ?, 'auto', ?, ?, ?)
    `, [alertId, now, JSON.stringify({ reason: 'threshold_recovered' }), metricName, hostId]);

    console.log(`[AlertEngine] Resolved alert: ${alertName}`);
  }
}

/**
 * 检查单个主机的阈值
 */
async function checkThresholdsForHost(hostId, metrics) {
  if (!global.db || !metrics || metrics.length === 0) return [];

  const triggeredAlerts = [];

  // 获取该主机的阈值配置
  const thresholdRows = global.db.exec(`
    SELECT metric_name, warning_threshold, warning_operator, critical_threshold, critical_operator, for_duration
    FROM threshold_configs
    WHERE (host_id = ? OR host_id IS NULL) AND enabled = 1
    ORDER BY priority DESC
  `, [hostId]);

  const thresholds = {};
  for (const row of (thresholdRows[0]?.values || [])) {
    const [metric_name, warning_threshold, warning_operator, critical_threshold, critical_operator, for_duration] = row;
    if (!thresholds[metric_name]) {
      thresholds[metric_name] = {
        warning_threshold,
        warning_operator: warning_operator || '>',
        critical_threshold,
        critical_operator: critical_operator || '>',
        for_duration: for_duration || 60
      };
    }
  }

  // 也获取内置指标的默认阈值
  const metricRows = global.db.exec(`
    SELECT metric_name, warning_threshold, critical_threshold, operator
    FROM monitor_metrics
    WHERE enabled = 1
  `);

  for (const row of (metricRows[0]?.values || [])) {
    const [metric_name, warning_threshold, critical_threshold, operator] = row;
    if (!thresholds[metric_name]) {
      thresholds[metric_name] = {
        warning_threshold,
        critical_threshold,
        warning_operator: operator || '>',
        critical_operator: operator || '>',
        for_duration: 60
      };
    }
  }

  // 检查每个指标
  for (const metric of metrics) {
    const { name, value } = metric;
    if (value === undefined || value === null) continue;

    const threshold = thresholds[name];
    if (!threshold) continue;

    const result = checkMetricThreshold(name, value, threshold);
    const cacheKey = `${hostId}:${name}`;
    const now = Date.now();
    const forDurationSec = threshold.for_duration || 60;
    const forDurationMs = forDurationSec * 1000;

    if (result.triggered) {
      // 记录触发时间或检查持续时长
      const firstTriggered = alertStateCache.get(cacheKey);
      if (!firstTriggered) {
        // 首次触发，记录时间
        alertStateCache.set(cacheKey, now);
        console.log(`[AlertEngine] Metric ${name} triggered, waiting ${forDurationSec}s`);
        // 不立即创建告警，等待持续时长
        continue;
      }
      
      // 检查是否已满足持续时长
      const elapsed = now - firstTriggered;
      if (elapsed >= forDurationMs) {
        // 满足持续时长，创建告警
        const alertResult = createAlert(hostId, name, value, result, { metric_name: name });
        if (alertResult && alertResult.created) {
          // 发送通知
          const channels = getAlertNotificationChannels(result.severity);
          for (const ch of channels) {
            sendAlertNotification({
              alert_id: alertResult.alert_id,
              alert_name: name,
              severity: result.severity,
              host_id: hostId,
              metric_name: name,
              value: value,
              threshold: result.threshold,
              message: `指标 ${name} 超过 ${result.severity} 阈值持续 ${forDurationSec} 秒`
            }, ch);
          }
          triggeredAlerts.push({
            metric_name: name,
            value,
            severity: result.severity,
            threshold: result.threshold,
            duration_sec: forDurationSec,
            ...alertResult
          });
        }
      } else {
        // 持续触发中，更新缓存
        alertStateCache.set(cacheKey, firstTriggered); // 保持首次触发时间
      }
    } else {
      // 值恢复正常，解除告警并清除缓存
      alertStateCache.delete(cacheKey);
      resolveAlert(hostId, name, { metric_name: name });
    }
  }

  return triggeredAlerts;
}

/**
 * 检查阈值（接收 Agent 推送的数据）
 */
async function checkThresholds(hostId, metrics, timestamp) {
  return checkThresholdsForHost(hostId, metrics);
}

/**
 * 运行所有活跃主机的阈值检查
 */
async function runThresholdChecks() {
  if (!global.db) return;

  console.log('[AlertEngine] Running threshold checks...');

  // 获取所有活跃主机
  const hostRows = global.db.exec(`
    SELECT h.id, h.asset_id, a.name, a.primary_ip
    FROM monitor_hosts h
    LEFT JOIN assets a ON h.asset_id = a.id
    WHERE h.enabled = 1 AND h.status = 'up'
  `);

  let checkedCount = 0;
  let alertCount = 0;

  for (const hostRow of (hostRows[0]?.values || [])) {
    const [hostId, assetId, assetName, primaryIp] = hostRow;

    // 获取该主机最新的指标数据
    const metricRows = global.db.exec(`
      SELECT metric_name, value, timestamp
      FROM metric_data_raw
      WHERE host_id = ?
      GROUP BY metric_name
      HAVING MAX(timestamp)
    `, [hostId]);

    if (!metricRows[0]?.values?.length) continue;

    const metrics = metricRows[0].values.map(row => ({
      name: row[0],
      value: row[1]
    }));

    const alerts = await checkThresholdsForHost(hostId, metrics);
    checkedCount++;
    alertCount += alerts.length;
  }

  console.log(`[AlertEngine] Checked ${checkedCount} hosts, triggered ${alertCount} alerts`);
}

/**
 * 创建静默规则
 */
function createSilence(params) {
  if (!global.db) return null;

  const { name, description, matchers, starts_at, ends_at, created_by, comment } = params;
  const now = new Date().toISOString();

  global.db.run(`
    INSERT INTO alert_silences (name, description, matchers, starts_at, ends_at, created_by, comment, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `, [name, description || '', JSON.stringify(matchers || {}), starts_at, ends_at, created_by || '', comment || '', now, now]);

  const idResult = global.db.exec('SELECT last_insert_rowid()');
  return idResult[0]?.values[0]?.[0];
}

/**
 * 取消静默规则
 */
function cancelSilence(id) {
  if (!global.db) return false;

  const now = new Date().toISOString();
  global.db.run(`
    UPDATE alert_silences SET status = 'cancelled', updated_at = ?
    WHERE id = ? AND status = 'active'
  `, [now, id]);

  return true;
}

/**
 * 创建抑制规则
 */
function createInhibition(params) {
  if (!global.db) return null;

  const { name, description, source_matchers, target_matchers, equal_labels, created_by } = params;
  const now = new Date().toISOString();

  global.db.run(`
    INSERT INTO alert_inhibitions (name, description, source_matchers, target_matchers, equal_labels, enabled, created_at, updated_at, created_by)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
  `, [
    name, description || '',
    JSON.stringify(source_matchers || {}),
    JSON.stringify(target_matchers || {}),
    JSON.stringify(equal_labels || []),
    now, now, created_by || ''
  ]);

  const idResult = global.db.exec('SELECT last_insert_rowid()');
  return idResult[0]?.values[0]?.[0];
}

/**
 * 获取静默规则列表
 */
function getSilences(status = null) {
  if (!global.db) return [];

  const conditions = status ? 'WHERE status = ?' : '';
  const params = status ? [status] : [];

  const rows = global.db.exec(`
    SELECT * FROM alert_silences ${conditions} ORDER BY created_at DESC
  `, params);

  const fields = rows[0]?.columns || [];
  return (rows[0]?.values || []).map(row => {
    const obj = {};
    fields.forEach((f, i) => obj[f] = row[i]);
    if (obj.matchers) try { obj.matchers = JSON.parse(obj.matchers); } catch (e) {}
    return obj;
  });
}

/**
 * 获取抑制规则列表
 */
function getInhibitions(enabled = null) {
  if (!global.db) return [];

  const conditions = enabled !== null ? 'WHERE enabled = ?' : '';
  const params = enabled !== null ? [enabled ? 1 : 0] : [];

  const rows = global.db.exec(`
    SELECT * FROM alert_inhibitions ${conditions} ORDER BY created_at DESC
  `, params);

  const fields = rows[0]?.columns || [];
  return (rows[0]?.values || []).map(row => {
    const obj = {};
    fields.forEach((f, i) => obj[f] = row[i]);
    if (obj.source_matchers) try { obj.source_matchers = JSON.parse(obj.source_matchers); } catch (e) {}
    if (obj.target_matchers) try { obj.target_matchers = JSON.parse(obj.target_matchers); } catch (e) {}
    if (obj.equal_labels) try { obj.equal_labels = JSON.parse(obj.equal_labels); } catch (e) {}
    return obj;
  });
}

/**
 * 清理过期的静默规则
 */
function cleanupExpiredSilences() {
  if (!global.db) return;

  const now = new Date().toISOString();
  global.db.run(`
    UPDATE alert_silences SET status = 'expired', updated_at = ?
    WHERE status = 'active' AND ends_at < ?
  `, [now, now]);
}

// 定期清理过期静默规则
setInterval(cleanupExpiredSilences, 60 * 1000);

module.exports = {
  checkThresholds,
  checkThresholdsForHost,
  runThresholdChecks,
  checkMetricThreshold,
  checkSilence,
  checkInhibition,
  createAlert,
  resolveAlert,
  createSilence,
  cancelSilence,
  createInhibition,
  getSilences,
  getInhibitions,
  cleanupExpiredSilences
};
