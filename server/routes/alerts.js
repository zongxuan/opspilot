const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, error: '需要管理员权限' });
  }
  next();
}

const router = express.Router();

/**
 * @swagger
 * tags:
 *   name: Alerts
 *   description: 告警管理 API
 */

/**
 * @swagger
 * /api/alerts/webhook:
 *   post:
 *     summary: 接收 Alertmanager Webhook
 *     tags: [Alerts]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               alerts:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: 成功接收告警
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 received:
 *                   type: integer
 *                 deduped:
 *                   type: integer
 */

const WEBHOOK_SECRET = process.env.ALERTMANAGER_WEBHOOK_SECRET || '';
const DEDUP_WINDOW_MS = 30000; // 30秒去重窗口
const ALLOWED_ALERTMANAGER_IPS = (process.env.ALLOWED_ALERTMANAGER_IPS || '').split(',').filter(Boolean);

// ============ HMAC 验签中间件 ============
function hmacVerify(req, res, next) {
  // IP白名单检查（先于HMAC检查）
  if (ALLOWED_ALERTMANAGER_IPS.length > 0) {
    const clientIP = req.ip || req.connection.remoteAddress || '';
    const cleanIP = clientIP.replace(/^::ffff:/, '');
    if (!ALLOWED_ALERTMANAGER_IPS.some(allowed => cleanIP.startsWith(allowed.trim()) || allowed.trim() === '*')) {
      console.warn(`[WEBHOOK] Blocked IP not in whitelist: ${cleanIP}`);
      return res.status(403).json({ error: 'IP not allowed' });
    }
  }
  if (!WEBHOOK_SECRET) {
    // 无密钥配置则跳过验签（开发模式）
    return next();
  }
  const signature = req.headers['veteransignature-256'];
  if (!signature) {
    return res.status(403).json({ error: 'Missing signature header' });
  }
  const body = JSON.stringify(req.body);
  const expected = crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(body, 'utf8')
    .digest('hex');
  const received = signature.replace(/^sha256=/, '');
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) {
    return res.status(403).json({ error: 'Invalid signature' });
  }
  next();
}

// ============ 去重检查 ============
function checkDedup(dedupKey) {
  const now = Date.now();
  const key = `dedup:${dedupKey}`;
  const last = global.dedupCache?.get(key);
  if (last && now - last < DEDUP_WINDOW_MS) {
    return true;
  }
  if (!global.dedupCache) global.dedupCache = new Map();
  global.dedupCache.set(key, now);
  // 清理过期项
  for (const [k, v] of global.dedupCache) {
    if (now - v > DEDUP_WINDOW_MS * 2) global.dedupCache.delete(k);
  }
  return false;
}

// ============ Alertmanager Webhook 接收 ============
router.post('/webhook', hmacVerify, express.json({ limit: '1mb' }), async (req, res) => {
  try {
    const { alerts } = req.body;
    if (!Array.isArray(alerts)) {
      return res.status(400).json({ error: 'Invalid payload: alerts must be array' });
    }

    let received = 0, deduped = 0, needsSave = false;
    for (const alert of alerts) {
      const labels = alert.labels || {};
      const annotations = alert.annotations || {};

      // 生成去重Key
      const labelsHash = crypto
        .createHash('md5')
        .update(JSON.stringify(labels))
        .digest('hex');
      const dedupKey = `${labels.alertname || 'unknown'}:${labelsHash}`;

      if (checkDedup(dedupKey)) {
        deduped++;
        continue;
      }

      const now = new Date().toISOString();
      const status = alert.status === 'resolved' ? 'resolved' : 'firing';
      const severity = labels.severity || 'warning';
      const alertId = alert.fingerprint || labels.alertname || `am-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      global.db.run(`
        INSERT INTO alerts (
          alert_id, status, severity, alert_name, summary, description,
          source, labels, annotations, starts_at, ends_at,
          worker_name, alert_group, receiver, created_at, dedup_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(alert_id) DO UPDATE SET
          status = excluded.status,
          resolved_at = CASE WHEN excluded.status = 'resolved' THEN ? ELSE resolved_at END
      `, [
        alertId,
        status,
        severity,
        escapeHtml(labels.alertname || 'Unknown Alert'),
        escapeHtml(annotations.summary || ''),
        escapeHtml(annotations.description || ''),
        req.body.source || labels.source || '',
        JSON.stringify(labels),
        JSON.stringify(annotations),
        alert.startsAt || now,
        alert.endsAt || null,
        labels.worker_name || labels.job || '',
        labels.alertgroup || '',
        labels.receiver || '',
        now,
        dedupKey,
        status === 'resolved' ? now : null
      ]);
      received++;
      needsSave = true;

      // F3: 匹配Runbook
      try {
        const rbl = global.db.exec(`SELECT * FROM alert_runbooks WHERE alert_name = ? LIMIT 1`, [labels.alertname || '']);
        if (rbl[0]?.values?.length) {
          console.log(`[RUNBOOK] Matched runbook for alert: ${labels.alertname}`);
        }
      } catch(e) {
        console.error('[RUNBOOK] Error matching runbook:', e.message);
      }
    }
    if (needsSave) saveDatabase();

    // ========== P3: 自动化规则引擎触发 ==========
    try {
      const automationEngine = require('../lib/automation-engine');
      for (const alert of alerts) {
        const labels = alert.labels || {};
        const severity = labels.severity || 'warning';
        const alertName = labels.alertname || 'Unknown';
        
        // 触发 alert_created 事件
        await automationEngine.trigger('alert_created', {
          alert: {
            name: alertName,
            severity: severity,
            labels: labels,
            status: alert.status || 'firing',
            fingerprint: alert.fingerprint
          }
        });
        
        // 如果是 critical，额外触发 SLA 违规检查
        if (severity === 'critical') {
          await automationEngine.trigger('sla_breach', {
            alert: {
              name: alertName,
              severity: severity
            }
          });
        }
      }
    } catch (automationErr) {
      console.error('[AUTOMATION] Trigger error:', automationErr.message);
    }

    // ========== V-23: auto_create_wo 触发 ==========
    try {
      const alertIdResult = global.db.exec('SELECT last_insert_rowid()');
      const lastAlertId = alertIdResult[0]?.values[0]?.[0];
      if (lastAlertId) {
        const rules = global.db.exec(`SELECT * FROM alert_rules WHERE enabled = 1 AND auto_create_wo = 1`);
        if (rules[0]?.values?.length) {
          const cols = rules[0].columns;
          for (const row of rules[0].values) {
            const severity = row[cols.indexOf('expr')];
            if (severity === req.body.alerts?.[0]?.severity) {
              // 生成工单编号
              const now2 = new Date();
              const dateStr = now2.toISOString().slice(0, 10).replace(/-/g, '');
              const cntResult = global.db.exec(`SELECT COUNT(*) as cnt FROM work_orders WHERE workorder_code LIKE 'WO-${dateStr}%'`);
              const seq = String((cntResult[0]?.values[0]?.[0] || 0) + 1).padStart(4, '0');
              const woCode = `WO-${dateStr}-${seq}`;
              global.db.run(`
                INSERT INTO work_orders (workorder_code, title, type, status, priority, description, created_by, created_at, updated_at)
                VALUES (?, ?, 'incident', 'open', ?, ?, 'system', ?, ?)
              `, [woCode, `自动工单: ${req.body.alerts?.[0]?.labels?.alertname || 'Alert'}`, req.body.alerts?.[0]?.severity || 'medium', JSON.stringify(req.body.alerts?.[0]), new Date().toISOString(), new Date().toISOString()]);
              saveDatabase();
              console.log(`[AUTO-WO] Created workorder ${woCode} for alert ${lastAlertId}`);
              break;
            }
          }
        }
      }
    } catch (err) {
      console.error('[AUTO-WO] Error:', err.message);
    }

    res.json({ success: true, received, deduped });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警列表 ============
/**
 * @swagger
 * /api/alerts:
 *   get:
 *     summary: 获取告警列表
 *     tags: [Alerts]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [firing, resolved, acknowledged]
 *       - in: query
 *         name: severity
 *         schema:
 *           type: string
 *           enum: [critical, warning, info]
 *     responses:
 *       200:
 *         description: 告警列表
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 alerts:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Alert'
 *                 total:
 *                   type: integer
 *                 page:
 *                   type: integer
 */
router.get('/', (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      status,
      severity,
      search,
      start_date,
      end_date
    } = req.query;
    // V-16: cap limit at 200
    const cappedLimit = Math.min(parseInt(limit) || 50, 200);

    const offset = (parseInt(page) - 1) * cappedLimit;
    const conditions = ['1=1'];
    const params = [];

    if (status) {
      conditions.push('status = ?');
      params.push(status);
    }
    if (severity) {
      conditions.push('severity = ?');
      params.push(severity);
    }
    if (search) {
      conditions.push('(alert_name LIKE ? OR summary LIKE ? OR description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (start_date) {
      conditions.push('created_at >= ?');
      params.push(start_date);
    }
    if (end_date) {
      conditions.push('created_at <= ?');
      params.push(end_date);
    }

    // viewer角色只能看到自己创建的告警
    const role = req.user?.role;
    const username = req.user?.username;
    if (role === 'viewer') {
      conditions.push("(created_by = ? OR created_by IS NULL OR created_by = '')");
      params.push(username);
    }

    const where = conditions.join(' AND ');
    const countResult = global.db.exec(
      `SELECT COUNT(*) FROM alerts WHERE ${where}`,
      params
    );
    const total = countResult[0]?.values[0][0] || 0;

    const rows = global.db.exec(
      `SELECT id, alert_id, status, severity, alert_name, summary, description,
              source, worker_name, alert_group, receiver, created_at, resolved_at
       FROM alerts WHERE ${where}
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, cappedLimit, offset]
    );

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      return obj;
    });

    res.json({ success: true, data, total, page: parseInt(page), limit: cappedLimit });
  } catch (err) {
    console.error('List alerts error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警详情 ============
router.get('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const rows = global.db.exec(
      `SELECT * FROM alerts WHERE id = ?`,
      [id]
    );
    if (!rows[0]?.values?.length) {
      return res.status(404).json({ error: 'Alert not found' });
    }
    const fields = rows[0].columns;
    const row = rows[0].values[0];
    const alert = {};
    fields.forEach((f, i) => alert[f] = row[i]);
    // V-25: 净化原始数据，防止XSS
    if (alert.labels) {
      try {
        alert.labels = JSON.parse(escapeHtml(JSON.stringify(alert.labels)));
      } catch(e) {
        console.warn('[ALERT] Failed to parse labels:', e.message);
      }
    }
    if (alert.annotations) {
      try {
        alert.annotations = JSON.parse(escapeHtml(JSON.stringify(alert.annotations)));
      } catch(e) {
        console.warn('[ALERT] Failed to parse annotations:', e.message);
      }
    }
    res.json({ success: true, data: alert });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 标记已处理 ============
router.post('/resolve/:id', (req, res) => {
  try {
    const { id } = req.params;
    const now = new Date().toISOString();
    global.db.run(
      `UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE id = ?`,
      [now, id]
    );
    saveDatabase();
    // 写审计日志
    global.db.run(`
      INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [req.user?.id || null, req.user?.username || 'unknown', 'alert_resolve', 'alert', id, JSON.stringify({id, status: 'resolved'}), req.ip || '', new Date().toISOString()]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 确认告警 ============
router.post('/ack/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const now = new Date().toISOString();
    const username = req.user?.username || 'unknown';
    global.db.run(
      `UPDATE alerts SET status = 'acknowledged', acknowledged_at = ?, acknowledged_by = ? WHERE id = ?`,
      [now, username, id]
    );
    saveDatabase();
    // 写审计日志
    global.db.run(`
      INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [req.user?.id || null, req.user?.username || 'unknown', 'alert_ack', 'alert', id, JSON.stringify({id, status: 'acknowledged'}), req.ip || '', new Date().toISOString()]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 删除告警 ============
router.delete('/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    global.db.run(`DELETE FROM alerts WHERE id = ?`, [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警统计 ============
router.get('/stats/summary', (req, res) => {
  try {
    const { period = 'day' } = req.query;
    let groupBy, dateExpr;
    if (period === 'week') {
      groupBy = "strftime('%Y-%W', created_at)";
    } else if (period === 'month') {
      groupBy = "strftime('%Y-%m', created_at)";
    } else {
      groupBy = "DATE(created_at)";
    }

    const rows = global.db.exec(`
      SELECT
        ${groupBy} as period,
        severity,
        COUNT(*) as total,
        SUM(CASE WHEN status='resolved' THEN 1 ELSE 0 END) as resolved,
        SUM(CASE WHEN status='firing' THEN 1 ELSE 0 END) as firing
      FROM alerts
      GROUP BY ${groupBy}, severity
      ORDER BY period DESC
      LIMIT 30
    `);

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      return obj;
    });

    // 汇总统计
    const summary = global.db.exec(`
      SELECT
        severity,
        COUNT(*) as total,
        SUM(CASE WHEN status='resolved' THEN 1 ELSE 0 END) as resolved,
        SUM(CASE WHEN status='firing' THEN 1 ELSE 0 END) as firing
      FROM alerts
      GROUP BY severity
    `);

    const summaryFields = summary[0]?.columns || [];
    const summaryData = (summary[0]?.values || []).map(row => {
      const obj = {};
      summaryFields.forEach((f, i) => obj[f] = row[i]);
      return obj;
    });

    res.json({ success: true, data, summary: summaryData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警规则 CRUD ============
router.get('/rules/list', (req, res) => {
  try {
    const rows = global.db.exec(`
      SELECT id, name, description, condition_type, metric_name, expr,
             threshold, operator, severity, duration_sec, channels,
             auto_create_wo, wo_template_id, enabled, created_by,
             created_at, updated_at
      FROM alert_rules ORDER BY id DESC
    `);
    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      if (obj.channels) {
        try { obj.channels = JSON.parse(obj.channels); } catch (e) {}
      }
      return obj;
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/rules', requireAdmin, (req, res) => {
  try {
    const {
      name, description, condition_type, metric_name, expr,
      threshold, operator, severity, duration_sec, channels,
      auto_create_wo, wo_template_id, enabled, created_by
    } = req.body;

    if (!name || !condition_type || !metric_name || !severity) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const now = new Date().toISOString();
    const channelsJson = Array.isArray(channels) ? JSON.stringify(channels) : channels;

    const result = global.db.run(`
      INSERT INTO alert_rules (
        name, description, condition_type, metric_name, expr,
        threshold, operator, severity, duration_sec, channels,
        auto_create_wo, wo_template_id, enabled, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      name, description || '', condition_type, metric_name, expr || '',
      threshold ?? null, operator || '', severity,
      duration_sec ?? 60, channelsJson || '[]',
      auto_create_wo ? 1 : 0, wo_template_id || null, enabled !== false ? 1 : 0,
      created_by || '', now, now
    ]);
    saveDatabase();
    const idResult = global.db.exec('SELECT last_insert_rowid()');
    const newId = idResult[0]?.values[0]?.[0];

    res.json({ success: true, id: newId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/rules/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const {
      name, description, condition_type, metric_name, expr,
      threshold, operator, severity, duration_sec, channels,
      auto_create_wo, wo_template_id, enabled
    } = req.body;

    const now = new Date().toISOString();
    const channelsJson = Array.isArray(channels) ? JSON.stringify(channels) : channels;

    global.db.run(`
      UPDATE alert_rules SET
        name = ?, description = ?, condition_type = ?, metric_name = ?, expr = ?,
        threshold = ?, operator = ?, severity = ?, duration_sec = ?, channels = ?,
        auto_create_wo = ?, wo_template_id = ?, enabled = ?, updated_at = ?
      WHERE id = ?
    `, [
      name, description || '', condition_type, metric_name, expr || '',
      threshold ?? null, operator || '', severity,
      duration_sec ?? 60, channelsJson || '[]',
      auto_create_wo ? 1 : 0, wo_template_id || null, enabled !== false ? 1 : 0,
      now, id
    ]);
    saveDatabase();

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/rules/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    global.db.run(`DELETE FROM alert_rules WHERE id = ?`, [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警规则 CRUD ============
router.get('/rules/list', (req, res) => {
  try {
    const { page = 1, limit = 50, host_id, alert_id, event_type, start_time, end_time } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    
    let whereClause = '1=1';
    const params = [];
    
    if (host_id) {
      whereClause += ' AND host_id = ?';
      params.push(host_id);
    }
    if (alert_id) {
      whereClause += ' AND alert_id = ?';
      params.push(alert_id);
    }
    if (event_type) {
      whereClause += ' AND event_type = ?';
      params.push(event_type);
    }
    if (start_time) {
      whereClause += ' AND event_time >= ?';
      params.push(start_time);
    }
    if (end_time) {
      whereClause += ' AND event_time <= ?';
      params.push(end_time);
    }
    
    const countResult = global.db.exec(
      `SELECT COUNT(*) as total FROM alert_history WHERE ${whereClause}`,
      params
    );
    const total = countResult[0]?.values[0][0] || 0;
    
    const rows = global.db.exec(`
      SELECT h.id, h.alert_id, h.event_type, h.event_time, h.operator_type, 
             h.details, h.metric_value, h.metric_name, h.host_id,
             a.alert_name, a.severity
      FROM alert_history h
      LEFT JOIN alerts a ON h.alert_id = a.alert_id
      WHERE ${whereClause}
      ORDER BY h.event_time DESC
      LIMIT ? OFFSET ?
    `, [...params, parseInt(limit), offset]);
    
    const history = (rows[0]?.values || []).map(row => ({
      id: row[0],
      alert_id: row[1],
      event_type: row[2],
      event_time: row[3],
      operator_type: row[4],
      details: row[5] ? JSON.parse(row[5]) : null,
      metric_value: row[6],
      metric_name: row[7],
      host_id: row[8],
      alert_name: row[9],
      severity: row[10]
    }));
    
    res.json({
      success: true,
      data: history,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警确认 API ============
router.post('/confirm/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;
    const now = new Date().toISOString();
    
    // 更新告警状态
    global.db.run(`
      UPDATE alerts SET status = 'acknowledged', updated_at = ?, ack_comment = ?, ack_by = ?, ack_at = ?
      WHERE alert_id = ?
    `, [now, comment || '', req.user?.username || 'system', now, id]);
    
    // 记录历史
    global.db.run(`
      INSERT INTO alert_history (alert_id, event_type, event_time, operator_type, details)
      VALUES (?, 'acknowledged', ?, 'user', ?)
    `, [id, now, JSON.stringify({ comment, by: req.user?.username })]);
    
    saveDatabase();
    
    // 广播更新
    if (global.broadcastToClients) {
      global.broadcastToClients('alert', { alert_id: id, status: 'acknowledged' });
    }
    
    res.json({ success: true, message: '告警已确认' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 告警批量确认 API ============
router.post('/batch-confirm', (req, res) => {
  try {
    const { alert_ids, comment } = req.body;
    if (!alert_ids || !Array.isArray(alert_ids)) {
      return res.status(400).json({ error: '需要提供 alert_ids 数组' });
    }
    const now = new Date().toISOString();
    const confirmed = [];
    
    for (const alertId of alert_ids) {
      global.db.run(`
        UPDATE alerts SET status = 'acknowledged', updated_at = ?, ack_comment = ?, ack_by = ?, ack_at = ?
        WHERE alert_id = ?
      `, [now, comment || '', req.user?.username || 'system', now, alertId]);
      
      global.db.run(`
        INSERT INTO alert_history (alert_id, event_type, event_time, operator_type, details)
        VALUES (?, 'acknowledged', ?, 'user', ?)
      `, [alertId, now, JSON.stringify({ comment, by: req.user?.username })]);
      
      confirmed.push(alertId);
    }
    
    saveDatabase();
    
    res.json({ success: true, confirmed: confirmed.length, alert_ids: confirmed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = { router, hmacVerify };
