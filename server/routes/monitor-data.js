/**
 * 监控数据 API
 * - 指标数据查询
 * - Agent 数据推送接收
 * - 数据聚合查询
 * - 数据保留策略
 */

const express = require('express');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');
const { agentAuthMiddleware, optionalAgentAuth } = require('../middleware/agent-auth');
const { saveDatabase, transaction, batchInsert, queryAll, queryOne } = require('../lib/db-helpers');
const { success, error, badRequest } = require('../lib/response');

const router = express.Router();

// ============ 指标数据查询 ============

/**
 * @swagger
 * /api/monitor/data:
 *   get:
 *     summary: 查询监控数据
 *     tags: [Monitor]
 *     parameters:
 *       - in: query
 *         name: host_id
 *         schema:
 *           type: integer
 *       - in: query
 *         name: metric_name
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: resolution
 *         schema:
 *           type: string
 *           enum: [raw, hourly, daily]
 *           default: hourly
 */
router.get('/data', authMiddleware, (req, res) => {
  try {
    const {
      host_id, metric_name, start_time, end_time,
      resolution = 'hourly', limit = 500
    } = req.query;

    const cappedLimit = Math.min(parseInt(limit) || 500, 5000);

    // 确定查询的表
    const tableMap = {
      raw: 'metric_data_raw',
      hourly: 'metric_data_hourly',
      daily: 'metric_data_daily'
    };
    const table = tableMap[resolution] || 'metric_data_hourly';

    // 构建查询条件
    const conditions = [];
    const params = [];

    if (host_id) {
      conditions.push('host_id = ?');
      params.push(parseInt(host_id));
    }
    if (metric_name) {
      conditions.push('metric_name = ?');
      params.push(metric_name);
    }
    if (start_time) {
      conditions.push('timestamp >= ?');
      params.push(start_time);
    }
    if (end_time) {
      conditions.push('timestamp <= ?');
      params.push(end_time);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // 选择字段
    let selectFields = 'id, host_id, metric_name, timestamp';
    if (resolution === 'raw') {
      selectFields += ', value, value_str, labels';
    } else if (resolution === 'hourly' || resolution === 'daily') {
      selectFields += ', value_avg, value_min, value_max, value_sum, value_count';
      if (resolution === 'daily') {
        selectFields += ', value_p95, value_p99';
      }
    }

    const rows = global.db.exec(
      `SELECT ${selectFields} FROM ${table} ${where} ORDER BY timestamp DESC LIMIT ?`,
      [...params, cappedLimit]
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      if (obj.labels) try { obj.labels = JSON.parse(obj.labels); } catch (e) {}
      return obj;
    });

    // 反转顺序（时间升序）
    data.reverse();

    res.json({ success: true, data, resolution, count: data.length });
  } catch (err) {
    console.error('Query monitor data error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/data/latest:
 *   get:
 *     summary: 获取最新监控数据
 *     tags: [Monitor]
 */
router.get('/data/latest', authMiddleware, (req, res) => {
  try {
    const { host_id, metric_names } = req.query;

    if (!host_id) {
      return res.status(400).json({ error: 'host_id 是必填参数' });
    }

    const hostId = parseInt(host_id);
    let metrics = [];
    if (metric_names) {
      metrics = metric_names.split(',').map(s => s.trim()).filter(Boolean);
    }

    // 如果没有指定指标，获取所有最新的
    let query, params;
    if (metrics.length > 0) {
      query = `
        SELECT m.metric_name, m.value, m.timestamp, m.labels,
               mm.display_name, mm.unit, mm.category
        FROM metric_data_raw m
        LEFT JOIN monitor_metrics mm ON m.metric_name = mm.metric_name
        WHERE m.host_id = ? AND m.metric_name IN (${metrics.map(() => '?').join(',')})
        GROUP BY m.metric_name
        HAVING MAX(m.timestamp)
      `;
      params = [hostId, ...metrics];
    } else {
      query = `
        SELECT m.metric_name, m.value, m.timestamp, m.labels,
               mm.display_name, mm.unit, mm.category
        FROM metric_data_raw m
        LEFT JOIN monitor_metrics mm ON m.metric_name = mm.metric_name
        WHERE m.host_id = ?
        GROUP BY m.metric_name
        HAVING MAX(m.timestamp)
      `;
      params = [hostId];
    }

    const rows = global.db.exec(query, params);

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      if (obj.labels) try { obj.labels = JSON.parse(obj.labels); } catch (e) {}
      return obj;
    });

    res.json({ success: true, data, host_id: hostId, timestamp: new Date().toISOString() });
  } catch (err) {
    console.error('Get latest monitor data error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/data:
 *   post:
 *     summary: 接收 Agent 推送的监控数据
 *     tags: [Monitor]
 *     description: Agent 通过此接口上报监控指标数据，需要 Agent Token 认证
 *     security:
 *       - AgentToken: []
 */
router.post('/data', agentAuthMiddleware, async (req, res) => {
  try {
    const { host_id, agent_id, metrics, timestamp } = req.body;

    if (!host_id || !metrics || !Array.isArray(metrics)) {
      return res.status(400).json({ error: 'host_id 和 metrics (数组) 是必填字段' });
    }

    // 验证 host_id 是否存在且启用了 agent 模式
    const hostRows = global.db.exec(
      'SELECT id, monitor_mode, enabled FROM monitor_hosts WHERE id = ?',
      [host_id]
    );

    if (!hostRows[0]?.values?.length) {
      return res.status(400).json({ error: '监控目标不存在' });
    }

    const host = {
      id: hostRows[0].values[0][0],
      monitor_mode: hostRows[0].values[0][1],
      enabled: hostRows[0].values[0][2]
    };

    if (!host.enabled) {
      return res.status(400).json({ error: '监控目标已禁用' });
    }

    const now = timestamp || new Date().toISOString();
    let inserted = 0;
    const metricNames = new Set();

    // P1-9: 批量插入优化 - 构建批量插入数据
    const insertRows = [];
    
    for (const m of metrics) {
      const { name, value, value_str, labels } = m;
      if (!name) continue;
      metricNames.add(name);
      insertRows.push([
        host_id,
        name,
        now,
        value !== undefined ? parseFloat(value) : null,
        value_str || null,
        JSON.stringify(labels || {})
      ]);
    }

    // P0-4: 事务保护 + 批量插入
    if (insertRows.length > 0) {
      transaction(() => {
        inserted = batchInsert(
          'metric_data_raw',
          ['host_id', 'metric_name', 'timestamp', 'value', 'value_str', 'labels'],
          insertRows
        );
      });
    }

    // 更新主机状态
    global.db.run(`
      UPDATE monitor_hosts 
      SET last_check_at = ?, last_success_at = ?, status = 'up', consecutive_failures = 0, updated_at = ?
      WHERE id = ?
    `, [now, now, now, host_id]);

    // 检查阈值并生成告警
    try {
      const alertEngine = require('../lib/alert-engine');
      await alertEngine.checkThresholds(host_id, metrics, now);
    } catch (alertErr) {
      console.error('Alert check error:', alertErr.message);
    }

    saveDatabase();

    return success(res, {
      received: metrics.length,
      inserted,
      host_id,
      timestamp: now
    });
  } catch (err) {
    console.error('Receive monitor data error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/data/aggregate:
 *   get:
 *     summary: 聚合数据查询
 *     tags: [Monitor]
 *     description: 支持多主机、多指标的聚合统计
 */
router.get('/data/aggregate', authMiddleware, (req, res) => {
  try {
    const {
      host_ids, metric_name, start_time, end_time,
      aggregation = 'avg', group_by = 'host'
    } = req.query;

    if (!metric_name) {
      return res.status(400).json({ error: 'metric_name 是必填参数' });
    }

    // 解析主机列表
    let hosts = [];
    if (host_ids) {
      hosts = host_ids.split(',').map(s => parseInt(s.trim())).filter(Boolean);
    }

    // 默认时间范围：最近24小时
    const endTime = end_time ? new Date(end_time) : new Date();
    const startTime = start_time ? new Date(start_time) : new Date(endTime - 24 * 60 * 60 * 1000);

    // 构建 SQL
    const conditions = [
      'metric_name = ?',
      'timestamp >= ?',
      'timestamp <= ?'
    ];
    const params = [metric_name, startTime.toISOString(), endTime.toISOString()];

    if (hosts.length > 0) {
      conditions.push(`host_id IN (${hosts.map(() => '?').join(',')})`);
      params.push(...hosts);
    }

    const where = conditions.join(' AND ');

    // 按主机分组聚合
    let groupByClause = '';
    let selectClause = '';

    if (group_by === 'host') {
      groupByClause = 'GROUP BY host_id';
      selectClause = `
        host_id,
        AVG(value_avg) as value_avg,
        MIN(value_min) as value_min,
        MAX(value_max) as value_max,
        SUM(value_sum) as value_sum,
        SUM(value_count) as value_count
      `;
    } else if (group_by === 'time') {
      groupByClause = 'GROUP BY timestamp';
      selectClause = `
        timestamp,
        AVG(value_avg) as value_avg,
        MIN(value_min) as value_min,
        MAX(value_max) as value_max,
        SUM(value_sum) as value_sum,
        SUM(value_count) as value_count
      `;
    } else {
      // 不分组，返回整体聚合
      selectClause = `
        AVG(value_avg) as value_avg,
        MIN(value_min) as value_min,
        MAX(value_max) as value_max,
        SUM(value_sum) as value_sum,
        SUM(value_count) as value_count
      `;
    }

    // 从小时表查询
    const rows = global.db.exec(
      `SELECT ${selectClause} FROM metric_data_hourly WHERE ${where} ${groupByClause}`,
      params
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      return obj;
    });

    // 获取指标元数据
    const metaRows = global.db.exec(
      'SELECT display_name, unit, category FROM monitor_metrics WHERE metric_name = ?',
      [metric_name]
    );
    const meta = metaRows[0]?.values?.[0] ? {
      display_name: metaRows[0].values[0][0],
      unit: metaRows[0].values[0][1],
      category: metaRows[0].values[0][2]
    } : {};

    res.json({
      success: true,
      data,
      metric: metric_name,
      meta,
      aggregation,
      group_by,
      time_range: {
        start: startTime.toISOString(),
        end: endTime.toISOString()
      }
    });
  } catch (err) {
    console.error('Aggregate query error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/data/hosts/batch:
 *   get:
 *     summary: 批量获取多主机最新数据
 *     tags: [Monitor]
 *     description: P0-5: N+1 查询优化，改为单次查询
 */
router.get('/data/hosts/batch', authMiddleware, (req, res) => {
  try {
    const { host_ids, metrics } = req.query;

    if (!host_ids) {
      return badRequest(res, 'host_ids 是必填参数');
    }

    const hostIdList = host_ids.split(',').map(s => parseInt(s.trim())).filter(Boolean);
    const metricList = metrics ? metrics.split(',').map(s => s.trim()).filter(Boolean) : [];

    if (hostIdList.length === 0) {
      return badRequest(res, '无效的 host_ids');
    }

    // P0-5: N+1 查询优化 - 单次查询获取所有主机信息
    const hostInfos = global.db.exec(`
      SELECT h.id, h.status, h.last_check_at, a.name, a.hostname, a.primary_ip
      FROM monitor_hosts h
      LEFT JOIN assets a ON h.asset_id = a.id
      WHERE h.id IN (${hostIdList.map(() => '?').join(',')})
    `, hostIdList);

    const hostMap = {};
    (hostInfos[0]?.values || []).forEach(row => {
      hostMap[row[0]] = {
        id: row[0],
        status: row[1],
        last_check_at: row[2],
        name: row[3] || 'Unknown',
        hostname: row[4],
        primary_ip: row[5],
        metrics: []
      };
    });

    // 单次查询获取所有主机的最新指标
    let metricQuery = `
      SELECT m.host_id, m.metric_name, m.value, m.timestamp, mm.display_name, mm.unit
      FROM metric_data_raw m
      LEFT JOIN monitor_metrics mm ON m.metric_name = mm.metric_name
      WHERE m.host_id IN (${hostIdList.map(() => '?').join(',')})
    `;
    const params = [...hostIdList];

    if (metricList.length > 0) {
      metricQuery += ` AND m.metric_name IN (${metricList.map(() => '?').join(',')})`;
      params.push(...metricList);
    }

    // 使用子查询获取每个主机每个指标的最新记录
    metricQuery = `
      SELECT m.host_id, m.metric_name, m.value, m.timestamp, mm.display_name, mm.unit
      FROM metric_data_raw m
      LEFT JOIN monitor_metrics mm ON m.metric_name = mm.metric_name
      INNER JOIN (
        SELECT host_id, metric_name, MAX(timestamp) as max_ts
        FROM metric_data_raw
        WHERE host_id IN (${hostIdList.map(() => '?').join(',')})
        ${metricList.length > 0 ? `AND metric_name IN (${metricList.map(() => '?').join(',')})` : ''}
        GROUP BY host_id, metric_name
      ) latest ON m.host_id = latest.host_id 
            AND m.metric_name = latest.metric_name 
            AND m.timestamp = latest.max_ts
    `;

    const metricRows = global.db.exec(metricQuery, params);

    // 将指标分配到对应主机
    (metricRows[0]?.values || []).forEach(row => {
      const hostId = row[0];
      if (hostMap[hostId]) {
        hostMap[hostId].metrics.push({
          name: row[1],
          value: row[2],
          timestamp: row[3],
          display_name: row[4],
          unit: row[5]
        });
      }
    });

    return success(res, { data: hostMap });
  } catch (err) {
    console.error('Batch query error:', err);
    return error(res, 500, err.message, 'BATCH_QUERY_ERROR');
  }
});

// ============ 数据清理 ============

/**
 * 清理过期的原始数据（保留7天）
 */
router.post('/data/cleanup', authMiddleware, async (req, res) => {
  try {
    const { retention_days = 7 } = req.body;

    const cutoff = new Date(Date.now() - retention_days * 24 * 60 * 60 * 1000).toISOString();

    // 清理原始数据
    const rawResult = global.db.run(
      'DELETE FROM metric_data_raw WHERE timestamp < ?',
      [cutoff]
    );

    // 清理小时数据（保留30天）
    const hourlyCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const hourlyResult = global.db.run(
      'DELETE FROM metric_data_hourly WHERE timestamp < ?',
      [hourlyCutoff]
    );

    // 清理日数据（保留365天）
    const dailyCutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
    const dailyResult = global.db.run(
      'DELETE FROM metric_data_daily WHERE timestamp < ?',
      [dailyCutoff]
    );

    saveDatabase();

    res.json({
      success: true,
      cleaned: {
        raw: rawResult.changes || 0,
        hourly: hourlyResult.changes || 0,
        daily: dailyResult.changes || 0
      }
    });
  } catch (err) {
    console.error('Cleanup error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ============ 数据聚合任务 ============

/**
 * 将原始数据聚合到小时表
 */
router.post('/data/aggregate/hourly', authMiddleware, async (req, res) => {
  try {
    const { hour } = req.body;

    // 默认聚合上一个小时
    const targetHour = hour ? new Date(hour) : new Date(Date.now() - 60 * 60 * 1000);
    const hourStart = new Date(targetHour);
    hourStart.setMinutes(0, 0, 0);
    const hourEnd = new Date(hourStart.getTime() + 60 * 60 * 1000);

    // 按 host_id 和 metric_name 分组聚合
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

    let aggregated = 0;

    for (const row of (rows[0]?.values || [])) {
      const [host_id, metric_name, value_avg, value_min, value_max, value_sum, value_count] = row;

      const timestamp = hourStart.toISOString().split('.')[0] + ':00:00';

      // 检查是否已存在
      const exists = global.db.exec(`
        SELECT id FROM metric_data_hourly 
        WHERE host_id = ? AND metric_name = ? AND timestamp = ?
      `, [host_id, metric_name, timestamp]);

      if (exists[0]?.values?.length) {
        // 更新
        global.db.run(`
          UPDATE metric_data_hourly SET
            value_avg = ?, value_min = ?, value_max = ?, value_sum = ?, value_count = ?
          WHERE host_id = ? AND metric_name = ? AND timestamp = ?
        `, [value_avg, value_min, value_max, value_sum, value_count, host_id, metric_name, timestamp]);
      } else {
        // 插入
        global.db.run(`
          INSERT INTO metric_data_hourly (host_id, metric_name, timestamp, value_avg, value_min, value_max, value_sum, value_count)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [host_id, metric_name, timestamp, value_avg, value_min, value_max, value_sum, value_count]);
      }
      aggregated++;
    }

    saveDatabase();

    res.json({
      success: true,
      aggregated,
      hour: hourStart.toISOString()
    });
  } catch (err) {
    console.error('Aggregate hourly error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
