/**
 * 监控目标管理 API
 * - 监控主机的增删改查
 * - 监控模板管理
 * - 监控检查任务管理
const { maskObject } = require('../lib/sensitive');
 * - 连接测试
 */

const express = require('express');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(require('path').join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, error: '需要管理员权限' });
  }
  next();
}

const router = express.Router();

// ============ 监控主机 CRUD ============

/**
 * @swagger
 * /api/monitor/targets:
 *   get:
 *     summary: 获取监控目标列表
 *     tags: [Monitor]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [up, down, unknown, maintenance]
 *       - in: query
 *         name: monitor_mode
 *         schema:
 *           type: string
 *           enum: [agent, ssh, snmp, wmi, api, prometheus]
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *           schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: 监控目标列表
 */
router.get('/targets', authMiddleware, (req, res) => {
  try {
    const { page = 1, limit = 50, status, monitor_mode, search, enabled } = req.query;
    const cappedLimit = Math.min(parseInt(limit) || 50, 200);
    const offset = (parseInt(page) - 1) * cappedLimit;

    const conditions = ['1=1'];
    const params = [];

    if (status) {
      conditions.push('status = ?');
      params.push(status);
    }
    if (monitor_mode) {
      conditions.push('monitor_mode = ?');
      params.push(monitor_mode);
    }
    if (enabled !== undefined) {
      conditions.push('enabled = ?');
      params.push(enabled === 'true' || enabled === '1' ? 1 : 0);
    }
    if (search) {
      conditions.push('(name LIKE ? OR hostname LIKE ? OR ip LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    const where = conditions.join(' AND ');

    // 获取总数
    const countResult = global.db.exec(
      `SELECT COUNT(*) FROM monitor_hosts WHERE ${where}`,
      params
    );
    const total = countResult[0]?.values[0]?.[0] || 0;

    // 获取列表
    const rows = global.db.exec(
      `SELECT id, name, hostname, ip, monitor_mode, enabled, collect_interval, 
              timeout, labels, status, last_check_at, last_success_at, consecutive_failures,
              created_at, updated_at
       FROM monitor_hosts
       WHERE ${where}
       ORDER BY updated_at DESC
       LIMIT ? OFFSET ?`,
      [...params, cappedLimit, offset]
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => {
        obj[f] = row[i];
      });
      // 解析 JSON 字段
      if (obj.labels) try { obj.labels = JSON.parse(obj.labels); } catch (e) { obj.labels = {}; }
      // 计算模拟指标（实际应从 metrics 表获取）
      obj.cpu = Math.floor(20 + Math.random() * 60);
      obj.memory = Math.floor(40 + Math.random() * 40);
      obj.disk = Math.floor(30 + Math.random() * 50);
      obj.platform = obj.labels?.os || 'linux';
      return obj;
    });

    // 获取统计
    const statsRows = global.db.exec(`
      SELECT status, COUNT(*) as cnt FROM monitor_hosts GROUP BY status
    `);
    const stats = { total, up: 0, down: 0, warning: 0, unknown: 0 };
    (statsRows[0]?.values || []).forEach(row => {
      stats[row[0]] = row[1];
    });

    res.json({ success: true, data, total, page: parseInt(page), limit: cappedLimit, stats });
  } catch (err) {
    console.error('List monitor targets error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/targets/:id:
 *   get:
 *     summary: 获取监控目标详情
 *     tags: [Monitor]
 */
router.get('/targets/:id', authMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const rows = global.db.exec(
      `SELECT h.*, a.name as asset_name, a.hostname, a.primary_ip, a.os_type, a.os_name
       FROM monitor_hosts h
       LEFT JOIN assets a ON h.asset_id = a.id
       WHERE h.id = ?`,
      [id]
    );

    if (!rows[0]?.values?.length) {
      return res.status(404).json({ error: '监控目标不存在' });
    }

    const fields = rows[0].columns;
    const host = {};
    fields.forEach((f, i) => host[f] = rows[0].values[0][i]);

    // 解析 JSON 字段
    if (host.labels) try { host.labels = JSON.parse(host.labels); } catch (e) { host.labels = {}; }
    if (host.connection_config) try { host.connection_config = JSON.parse(host.connection_config); } catch (e) { host.connection_config = {}; }
    if (host.template_ids) {
      host.template_ids = host.template_ids ? host.template_ids.split(',').map(Number).filter(Boolean) : [];
    }

    // 获取关联的检查任务
    const checksRows = global.db.exec(
      `SELECT * FROM monitor_checks WHERE host_id = ?`,
      [id]
    );
    host.checks = (checksRows[0]?.values || []).map(row => {
      const obj = {};
      (checksRows[0].columns || []).forEach((f, i) => obj[f] = row[i]);
      if (obj.check_params) try { obj.check_params = JSON.parse(obj.check_params); } catch (e) {}
      return obj;
    });

    res.json({ success: true, data: host });
  } catch (err) {
    console.error('Get monitor target error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/targets:
 *   post:
 *     summary: 添加监控目标
 *     tags: [Monitor]
 */
router.post('/targets', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const {
      asset_id, monitor_mode = 'agent', enabled = 1, collect_interval = 60,
      timeout = 10, retry_count = 3, retry_interval = 5,
      connection_config = {}, labels = {}, template_ids = []
    } = req.body;

    if (!asset_id) {
      return res.status(400).json({ error: 'asset_id 是必填字段' });
    }

    // 检查资产是否存在
    const assetExists = global.db.exec('SELECT id FROM assets WHERE id = ?', [asset_id]);
    if (!assetExists[0]?.values?.length) {
      return res.status(400).json({ error: '关联的资产不存在' });
    }

    // 检查是否已存在
    const exists = global.db.exec('SELECT id FROM monitor_hosts WHERE asset_id = ?', [asset_id]);
    if (exists[0]?.values?.length) {
      return res.status(400).json({ error: '该资产已配置监控' });
    }

    const now = new Date().toISOString();
    const username = req.user?.username || 'unknown';

    global.db.run(`
      INSERT INTO monitor_hosts (
        asset_id, monitor_mode, enabled, collect_interval, timeout, retry_count, retry_interval,
        connection_config, labels, template_ids, status, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?, ?)
    `, [
      asset_id, monitor_mode, enabled ? 1 : 0, collect_interval, timeout, retry_count, retry_interval,
      JSON.stringify(connection_config), JSON.stringify(labels), template_ids.join(','),
      now, now, username
    ]);

    saveDatabase();

    const idResult = global.db.exec('SELECT last_insert_rowid()');
    const newId = idResult[0]?.values[0]?.[0];

    // 记录审计日志
    global.db.run(`
      INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, created_at)
      VALUES (?, ?, 'monitor_target_create', 'monitor_host', ?, ?, ?)
    `, [req.user?.id, username, newId, JSON.stringify({ asset_id, monitor_mode }), now]);
    saveDatabase();

    res.json({ success: true, id: newId });
  } catch (err) {
    console.error('Create monitor target error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/targets/:id:
 *   put:
 *     summary: 更新监控目标
 *     tags: [Monitor]
 */
router.put('/targets/:id', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const {
      monitor_mode, enabled, collect_interval, timeout, retry_count, retry_interval,
      connection_config, labels, template_ids, status
    } = req.body;

    // 检查是否存在
    const exists = global.db.exec('SELECT id FROM monitor_hosts WHERE id = ?', [id]);
    if (!exists[0]?.values?.length) {
      return res.status(404).json({ error: '监控目标不存在' });
    }

    const now = new Date().toISOString();
    const username = req.user?.username || 'unknown';

    const updates = [];
    const params = [];

    if (monitor_mode !== undefined) { updates.push('monitor_mode = ?'); params.push(monitor_mode); }
    if (enabled !== undefined) { updates.push('enabled = ?'); params.push(enabled ? 1 : 0); }
    if (collect_interval !== undefined) { updates.push('collect_interval = ?'); params.push(collect_interval); }
    if (timeout !== undefined) { updates.push('timeout = ?'); params.push(timeout); }
    if (retry_count !== undefined) { updates.push('retry_count = ?'); params.push(retry_count); }
    if (retry_interval !== undefined) { updates.push('retry_interval = ?'); params.push(retry_interval); }
    if (connection_config !== undefined) { updates.push('connection_config = ?'); params.push(JSON.stringify(connection_config)); }
    if (labels !== undefined) { updates.push('labels = ?'); params.push(JSON.stringify(labels)); }
    if (template_ids !== undefined) { updates.push('template_ids = ?'); params.push(Array.isArray(template_ids) ? template_ids.join(',') : template_ids); }
    if (status !== undefined) { updates.push('status = ?'); params.push(status); }

    if (updates.length === 0) {
      return res.status(400).json({ error: '没有要更新的字段' });
    }

    updates.push('updated_at = ?');
    params.push(now);
    params.push(id);

    global.db.run(`UPDATE monitor_hosts SET ${updates.join(', ')} WHERE id = ?`, params);
    saveDatabase();

    // 审计日志
    global.db.run(`
      INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, created_at)
      VALUES (?, ?, 'monitor_target_update', 'monitor_host', ?, ?, ?)
    `, [req.user?.id, username, id, JSON.stringify(maskObject(req.body)), now]);
    saveDatabase();

    res.json({ success: true });
  } catch (err) {
    console.error('Update monitor target error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/targets/:id:
 *   delete:
 *     summary: 删除监控目标
 *     tags: [Monitor]
 */
router.delete('/targets/:id', authMiddleware, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;

    const exists = global.db.exec('SELECT id FROM monitor_hosts WHERE id = ?', [id]);
    if (!exists[0]?.values?.length) {
      return res.status(404).json({ error: '监控目标不存在' });
    }

    // 级联删除：monitor_checks, metric_data_raw, metric_data_hourly, metric_data_daily
    global.db.run('DELETE FROM monitor_checks WHERE host_id = ?', [id]);
    global.db.run('DELETE FROM metric_data_raw WHERE host_id = ?', [id]);
    global.db.run('DELETE FROM metric_data_hourly WHERE host_id = ?', [id]);
    global.db.run('DELETE FROM metric_data_daily WHERE host_id = ?', [id]);
    global.db.run('DELETE FROM monitor_hosts WHERE id = ?', [id]);
    saveDatabase();

    // 审计日志
    global.db.run(`
      INSERT INTO audit_logs (user_id, username, action, target_type, target_id, created_at)
      VALUES (?, ?, 'monitor_target_delete', 'monitor_host', ?, ?)
    `, [req.user?.id, req.user?.username || 'unknown', id, new Date().toISOString()]);
    saveDatabase();

    res.json({ success: true });
  } catch (err) {
    console.error('Delete monitor target error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/monitor/targets/:id/test:
 *   post:
 *     summary: 测试监控目标连接
 *     tags: [Monitor]
 */
router.post('/targets/:id/test', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    const rows = global.db.exec(
      `SELECT h.*, a.hostname, a.primary_ip, a.os_type 
       FROM monitor_hosts h 
       LEFT JOIN assets a ON h.asset_id = a.id 
       WHERE h.id = ?`,
      [id]
    );

    if (!rows[0]?.values?.length) {
      return res.status(404).json({ error: '监控目标不存在' });
    }

    const host = {};
    rows[0].columns.forEach((f, i) => host[f] = rows[0].values[0][i]);

    let result = { success: false, message: '', latency: 0, details: {} };

    const startTime = Date.now();

    try {
      if (host.monitor_mode === 'ssh') {
        // SSH 连接测试
        const sshCollector = require('../lib/monitor-collector-ssh');
        result = await sshCollector.testConnection(host);
      } else if (host.monitor_mode === 'agent') {
        // Agent 模式：检查是否有 agent 上报
        result = {
          success: true,
          message: 'Agent 模式需要 Agent 主动连接',
          latency: 0,
          details: { mode: 'agent', note: '等待 Agent 上报数据' }
        };
      } else if (host.monitor_mode === 'prometheus') {
        // Prometheus 抓取测试
        const config = host.connection_config ? JSON.parse(host.connection_config) : {};
        const endpoint = config.endpoint || `http://${host.primary_ip}:9090/metrics`;
        const fetch = require('node:fetch');
        const resp = await fetch(endpoint, { method: 'GET', timeout: 10000 });
        if (resp.ok) {
          result.success = true;
          result.message = 'Prometheus 端点可访问';
          result.details = { endpoint, status: resp.status };
        } else {
          result.message = `HTTP ${resp.status}`;
        }
      } else {
        result.message = `暂不支持 ${host.monitor_mode} 模式的测试`;
      }
    } catch (testErr) {
      result.message = testErr.message;
      result.details = { error: testErr.code || 'unknown' };
    }

    result.latency = Date.now() - startTime;

    res.json({ success: true, test: result });
  } catch (err) {
    console.error('Test monitor target error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ============ 监控模板 CRUD ============

router.get('/templates', authMiddleware, (req, res) => {
  try {
    const { category, enabled } = req.query;
    const conditions = ['1=1'];
    const params = [];

    if (category) {
      conditions.push('category = ?');
      params.push(category);
    }
    if (enabled !== undefined) {
      conditions.push('enabled = ?');
      params.push(enabled === 'true' || enabled === '1' ? 1 : 0);
    }

    const rows = global.db.exec(
      `SELECT * FROM monitor_templates WHERE ${conditions.join(' AND ')} ORDER BY is_builtin DESC, name`,
      params
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      if (obj.content) try { obj.content = JSON.parse(obj.content); } catch (e) {}
      if (obj.os_types) try { obj.os_types = JSON.parse(obj.os_types); } catch (e) { obj.os_types = []; }
      if (obj.asset_types) try { obj.asset_types = JSON.parse(obj.asset_types); } catch (e) { obj.asset_types = []; }
      return obj;
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/templates', authMiddleware, requireAdmin, (req, res) => {
  try {
    const { name, display_name, description, category, content, os_types, asset_types, enabled } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'name 是必填字段' });
    }

    const now = new Date().toISOString();
    global.db.run(`
      INSERT INTO monitor_templates (name, display_name, description, category, content, os_types, asset_types, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      name, display_name || name, description || '', category || 'server',
      JSON.stringify(content || {}), JSON.stringify(os_types || []),
      JSON.stringify(asset_types || []), enabled !== false ? 1 : 0,
      now, now
    ]);
    saveDatabase();

    const idResult = global.db.exec('SELECT last_insert_rowid()');
    res.json({ success: true, id: idResult[0]?.values[0]?.[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/templates/:id', authMiddleware, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { display_name, description, category, content, os_types, asset_types, enabled } = req.body;

    const now = new Date().toISOString();
    global.db.run(`
      UPDATE monitor_templates SET
        display_name = COALESCE(?, display_name),
        description = COALESCE(?, description),
        category = COALESCE(?, category),
        content = COALESCE(?, content),
        os_types = COALESCE(?, os_types),
        asset_types = COALESCE(?, asset_types),
        enabled = COALESCE(?, enabled),
        updated_at = ?
      WHERE id = ?
    `, [
      display_name, description, category,
      content ? JSON.stringify(content) : null,
      os_types ? JSON.stringify(os_types) : null,
      asset_types ? JSON.stringify(asset_types) : null,
      enabled !== undefined ? (enabled ? 1 : 0) : null,
      now, id
    ]);
    saveDatabase();

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/templates/:id', authMiddleware, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;

    // 检查是否是内置模板
    const rows = global.db.exec('SELECT is_builtin FROM monitor_templates WHERE id = ?', [id]);
    if (rows[0]?.values?.[0]?.[0]) {
      return res.status(400).json({ error: '内置模板不能删除' });
    }

    global.db.run('DELETE FROM monitor_templates WHERE id = ?', [id]);
    saveDatabase();

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 监控检查任务 CRUD ============

router.get('/checks', authMiddleware, (req, res) => {
  try {
    const { host_id, check_type, status, page = 1, limit = 50 } = req.query;
    const cappedLimit = Math.min(parseInt(limit) || 50, 200);
    const offset = (parseInt(page) - 1) * cappedLimit;

    const conditions = ['1=1'];
    const params = [];

    if (host_id) {
      conditions.push('host_id = ?');
      params.push(host_id);
    }
    if (check_type) {
      conditions.push('check_type = ?');
      params.push(check_type);
    }
    if (status) {
      conditions.push('status = ?');
      params.push(status);
    }

    const where = conditions.join(' AND ');

    const countResult = global.db.exec(`SELECT COUNT(*) FROM monitor_checks WHERE ${where}`, params);
    const total = countResult[0]?.values[0]?.[0] || 0;

    const rows = global.db.exec(
      `SELECT * FROM monitor_checks WHERE ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      [...params, cappedLimit, offset]
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      if (obj.check_params) try { obj.check_params = JSON.parse(obj.check_params); } catch (e) {}
      return obj;
    });

    res.json({ success: true, data, total, page: parseInt(page), limit: cappedLimit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/checks', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const {
      host_id, template_id, check_name, check_type, check_params,
      collect_interval, enabled, alert_rule_id
    } = req.body;

    if (!host_id || !check_name || !check_type) {
      return res.status(400).json({ error: 'host_id, check_name, check_type 是必填字段' });
    }

    const now = new Date().toISOString();
    global.db.run(`
      INSERT INTO monitor_checks (
        host_id, template_id, check_name, check_type, check_params,
        collect_interval, enabled, alert_rule_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      host_id, template_id || null, check_name, check_type,
      JSON.stringify(check_params || {}),
      collect_interval || 60, enabled !== false ? 1 : 0, alert_rule_id || null,
      now, now
    ]);
    saveDatabase();

    const idResult = global.db.exec('SELECT last_insert_rowid()');
    res.json({ success: true, id: idResult[0]?.values[0]?.[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/checks/:id', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const { check_name, check_params, collect_interval, enabled, alert_rule_id } = req.body;

    const now = new Date().toISOString();
    global.db.run(`
      UPDATE monitor_checks SET
        check_name = COALESCE(?, check_name),
        check_params = COALESCE(?, check_params),
        collect_interval = COALESCE(?, collect_interval),
        enabled = COALESCE(?, enabled),
        alert_rule_id = COALESCE(?, alert_rule_id),
        updated_at = ?
      WHERE id = ?
    `, [
      check_name,
      check_params ? JSON.stringify(check_params) : null,
      collect_interval, enabled !== undefined ? (enabled ? 1 : 0) : null,
      alert_rule_id, now, id
    ]);
    saveDatabase();

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/checks/:id', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    global.db.run('DELETE FROM monitor_checks WHERE id = ?', [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 监控指标元数据 CRUD ============

router.get('/metrics', authMiddleware, (req, res) => {
  try {
    const { category } = req.query;
    const conditions = ['enabled = 1'];
    const params = [];

    if (category) {
      conditions.push('category = ?');
      params.push(category);
    }

    const rows = global.db.exec(
      `SELECT * FROM monitor_metrics WHERE ${conditions.join(' AND ')} ORDER BY category, metric_name`,
      params
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      return obj;
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
