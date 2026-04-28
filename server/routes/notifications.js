const express = require('express');
const crypto = require('crypto');
const path = require('path');
const nodemailer = require('nodemailer');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');
const router = express.Router();

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY; // 32字节hex字符串

// ========== 安全基础设施 ==========
if (!ENCRYPTION_KEY || ENCRYPTION_KEY.length < 32) {
  console.warn('[WARN] ENCRYPTION_KEY not set or too short! Channel configs will be stored in base64 (INSECURE). Set a 64-char hex string in env.');
}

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

// 验证飞书/Slack Webhook URL白名单（防止SSRF）
function validateWebhookUrl(url, channelType) {
  try {
    const parsed = new URL(url);
    // 必须使用HTTPS
    if (parsed.protocol !== 'https:') {
      console.warn(`[SSRF] Blocked non-HTTPS URL: ${url}`);
      return false;
    }
    // 检查是否为内部/私有IP
    const hostname = parsed.hostname.toLowerCase();
    const blockedPatterns = [
      /^localhost$/i, /^127\.\d+\.\d+\.\d+$/i, /^::1$/i,
      /^10\./i, /^172\.(1[6-9]|2\d|3[01])\./i, /^192\.168\./i,
      /^172\.16\./i, /^127\./i, /^0\./i,
      /\.local$/i, /^localhost$/i,
      /^metadata\.google\.internal$/i
    ];
    if (blockedPatterns.some(p => p.test(hostname))) {
      console.warn(`[SSRF] Blocked internal hostname: ${hostname}`);
      return false;
    }
    // 飞书域名白名单
    if (channelType === 'feishu') {
      const allowedDomains = ['open.feishu.cn', 'applink.feishu.cn'];
      return allowedDomains.includes(hostname);
    }
    // Slack 域名白名单
    if (channelType === 'slack') {
      return hostname.startsWith('hooks.slack.com');
    }
    return true;
  } catch (e) {
    console.error(`[SSRF] Invalid URL: ${url}`, e.message);
    return false;
  }
}

// ============ AES-256-GCM 加密工具 ============
function encrypt(plaintext) {
  if (!ENCRYPTION_KEY || ENCRYPTION_KEY.length < 32) throw new Error('ENCRYPTION_KEY must be set and at least 32 characters');
  const key = Buffer.from(ENCRYPTION_KEY, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${encrypted.toString('base64')}:${authTag.toString('base64')}`;
}

function decrypt(encryptedStr) {
  if (!ENCRYPTION_KEY) return Buffer.from(encryptedStr, 'base64').toString('utf8');
  try {
    const [ivB64, dataB64, tagB64] = encryptedStr.split(':');
    const iv = Buffer.from(ivB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const key = Buffer.from(ENCRYPTION_KEY, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (e) {
    return null;
  }
}

// ============ 渠道抽象接口 ============
async function sendNotification(channelType, template, payload, target) {
  switch (channelType) {
    case 'feishu':
      return sendFeishuNotification(template, payload, target);
    case 'email':
      return sendEmailNotification(target, template, payload);
    case 'slack':
      return sendSlackNotification(template, payload, target);
    default:
      throw new Error(`Unsupported channel type: ${channelType}`);
  }
}

async function sendFeishuNotification(template, payload, target) {
  const webhookUrl = target;
  const card = buildFeishuCard(template, payload, payload.alertId);

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      msg_type: 'interactive',
      card: card
    })
  });

  const result = await res.json();
  if (!res.ok || result.code !== 0) {
    throw new Error(result.msg || 'Feishu API error');
  }
  return result;
}

function buildFeishuCard(template, payload, alertId) {
  const content = renderTemplate(template.content || '', payload);
  const subject = renderTemplate(template.subject || '', payload);

  const severity = payload.severity || 'warning';
  const colorMap = {
    critical: 'red',
    warning: 'orange',
    info: 'blue'
  };
  const templateColor = colorMap[severity] || 'blue';

  return {
    header: {
      title: { tag: 'plain_text', content: subject },
      template: templateColor
    },
    elements: [
      {
        tag: 'div',
        content: {
          tag: 'lark_md',
          content: content
        }
      },
      ...(payload.alertUrl ? [{
        tag: 'action',
        elements: [
          {
            tag: 'button',
            text: { tag: 'lark_md', content: '处理工单' },
            type: 'primary',
            url: payload.woUrl || 'http://ops-platform/workorder'
          },
          {
            tag: 'button',
            text: { tag: 'lark_md', content: '查看详情' },
            type: 'default',
            url: payload.alertUrl || 'http://ops-platform/alert'
          }
        ]
      }] : []),
      // V-12: 如果传入了 alertId，加ACK按钮
      ...(alertId ? [{
        tag: 'action',
        actions: [
          {
            tag: 'button',
            text: { tag: 'plain_text', content: '✅ 确认告警' },
            type: 'primary',
            action_type: 'navigate_url',
            navigate_url: `${process.env.BASE_URL || 'http://localhost:3000'}/api/alerts/ack/${alertId}?token=${Buffer.from(String(alertId)).toString('base64')}`
          }
        ]
      }] : [])
    ]
  };
}

function renderTemplate(templateStr, vars) {
  if (!templateStr) return '';
  return templateStr.replace(/\{\{(\w+(?:\.\w+)*)\}\}/g, (match, key) => {
    const val = key.split('.').reduce((obj, k) => obj?.[k], vars);
    return val != null ? escapeHtml(String(val)) : match;
  });
}

// ============ Email Transporter（V-11）============
let emailTransporter = null;
function getEmailTransporter() {
  if (!emailTransporter && process.env.SMTP_HOST) {
    emailTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
  }
  return emailTransporter;
}

async function sendEmailNotification(target, template, payload) {
  const t = getEmailTransporter();
  if (!t) {
    console.log(`[Email] SMTP not configured, skipping: ${target}`);
    return { success: false, message: 'SMTP not configured' };
  }
  const html = renderTemplate(template.content || '', payload);
  const subject = renderTemplate(template.subject || '', payload);
  await t.sendMail({
    from: process.env.SMTP_FROM || 'ops@company.com',
    to: target,
    subject,
    html
  });
  console.log(`[Email] Sent to ${target}: ${subject}`);
  return { success: true };
}

async function sendSlackNotification(template, payload, target) {
  // Slack通知占位（需集成Slack Webhook）
  console.log(`[Slack] To: ${target}, Text: ${renderTemplate(template.subject || '', payload)}`);
  return { success: true, message: 'Slack queued (Webhook not configured)' };
}

// ============ 渠道 CRUD ============
router.get('/channels', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT id, name, type, enabled, created_at, updated_at FROM notification_channels ORDER BY id DESC`);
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

router.post('/channels', requireAdmin, (req, res) => {
  try {
    const { name, type, config, enabled } = req.body;
    if (!name || !type || !config) {
      return res.status(400).json({ error: 'Missing required fields: name, type, config' });
    }
    // URL白名单校验
    if ((type === 'feishu' || type === 'slack') && config.webhook_url && !validateWebhookUrl(config.webhook_url, type)) {
      return res.status(400).json({ error: 'Invalid webhook URL: must start with https://open.feishu.cn/ or https://hooks.slack.com/' });
    }
    const encryptedConfig = encrypt(JSON.stringify(config));
    const now = new Date().toISOString();
    global.db.run(`
      INSERT INTO notification_channels (name, type, config, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [escapeHtml(name), type, encryptedConfig, enabled !== false ? 1 : 0, now, now]);
    saveDatabase();
    const idResult = global.db.exec('SELECT last_insert_rowid()');
    res.json({ success: true, id: idResult[0]?.values[0]?.[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/channels/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { name, type, config, enabled } = req.body;
    // URL白名单校验
    if (config && ((type === 'feishu' || type === 'slack')) && config.webhook_url && !validateWebhookUrl(config.webhook_url, type)) {
      return res.status(400).json({ error: 'Invalid webhook URL: must start with https://open.feishu.cn/ or https://hooks.slack.com/' });
    }
    const encryptedConfig = config ? encrypt(JSON.stringify(config)) : null;
    const now = new Date().toISOString();

    if (encryptedConfig) {
      global.db.run(`UPDATE notification_channels SET name=?, type=?, config=?, enabled=?, updated_at=? WHERE id=?`,
        [escapeHtml(name), type, encryptedConfig, enabled !== false ? 1 : 0, now, id]);
    } else {
      global.db.run(`UPDATE notification_channels SET name=?, type=?, enabled=?, updated_at=? WHERE id=?`,
        [escapeHtml(name), type, enabled !== false ? 1 : 0, now, id]);
    }
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/channels/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    global.db.run(`DELETE FROM notification_channels WHERE id = ?`, [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/channels/:id', (req, res) => {
  try {
    const { id } = req.params;
    const rows = global.db.exec(`SELECT * FROM notification_channels WHERE id = ?`, [id]);
    if (!rows[0]?.values?.length) return res.status(404).json({ error: 'Not found' });

    const fields = rows[0].columns;
    const row = rows[0].values[0];
    const obj = {};
    fields.forEach((f, i) => obj[f] = row[i]);

    // 解密config
    if (obj.config) {
      try {
        const decrypted = decrypt(obj.config);
        obj._decryptedConfig = JSON.parse(decrypted);
      } catch (e) {
        obj._decryptedConfig = {};
      }
    }
    res.json({ success: true, data: obj });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/channels/:id/test', async (req, res) => {
  try {
    const { id } = req.params;
    const rows = global.db.exec(`SELECT * FROM notification_channels WHERE id = ? AND enabled=1`, [id]);
    if (!rows[0]?.values?.length) return res.status(404).json({ error: 'Channel not found or disabled' });

    const fields = rows[0].columns;
    const row = rows[0].values[0];
    const channel = {};
    fields.forEach((f, i) => channel[f] = row[i]);

    let config;
    try {
      config = JSON.parse(decrypt(channel.config));
    } catch (e) {
      return res.status(400).json({ error: 'Cannot decrypt channel config' });
    }

    const testPayload = {
      severity: 'info',
      alertName: '测试告警',
      summary: '这是一条测试通知',
      description: '来自运维平台的测试通知',
      created_at: new Date().toISOString(),
      alertUrl: 'http://ops-platform/alert'
    };

    const target = channel.type === 'feishu' ? config.webhook_url : config.email || '';
    await sendNotification(channel.type, { subject: '【测试】{{alertName}}', content: '**告警名称**: {{alertName}}\n**摘要**: {{summary}}' }, testPayload, target);

    res.json({ success: true, message: 'Test notification sent' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 模板 CRUD ============
router.get('/templates', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT id, name, channel_type, subject, content, variables, created_at, updated_at FROM notification_templates ORDER BY id DESC`);
    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      if (obj.variables) {
        try { obj.variables = JSON.parse(obj.variables); } catch (e) {}
      }
      return obj;
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/templates', requireAdmin, (req, res) => {
  try {
    const { name, channel_type, subject, content, variables } = req.body;
    if (!name || !channel_type || !content) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const now = new Date().toISOString();
    const variablesJson = Array.isArray(variables) ? JSON.stringify(variables) : variables;
    global.db.run(`
      INSERT INTO notification_templates (name, channel_type, subject, content, variables, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [escapeHtml(name), channel_type, escapeHtml(subject || ''), escapeHtml(content), variablesJson || '[]', now, now]);
    saveDatabase();
    const idResult = global.db.exec('SELECT last_insert_rowid()');
    res.json({ success: true, id: idResult[0]?.values[0]?.[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/templates/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { name, channel_type, subject, content, variables } = req.body;
    const now = new Date().toISOString();
    const variablesJson = Array.isArray(variables) ? JSON.stringify(variables) : variables;
    global.db.run(`
      UPDATE notification_templates SET name=?, channel_type=?, subject=?, content=?, variables=?, updated_at=? WHERE id=?
    `, [escapeHtml(name), channel_type, escapeHtml(subject || ''), escapeHtml(content), variablesJson || '[]', now, id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/templates/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    global.db.run(`DELETE FROM notification_templates WHERE id = ?`, [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 升级规则 CRUD ============
router.get('/escalations', (req, res) => {
  try {
    const rows = global.db.exec(`
      SELECT e.id, e.name, e.event_type, e.condition_expr, e.step_order,
             e.channel_id, e.delay_seconds, e.enabled, e.created_at,
             c.name as channel_name, c.type as channel_type
      FROM notification_escalations e
      LEFT JOIN notification_channels c ON e.channel_id = c.id
      ORDER BY e.step_order ASC
    `);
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

router.post('/escalations', requireAdmin, (req, res) => {
  try {
    const { name, event_type, condition_expr, step_order, channel_id, delay_seconds, enabled } = req.body;
    if (!name || !event_type || !step_order || !channel_id) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const now = new Date().toISOString();
    global.db.run(`
      INSERT INTO notification_escalations (name, event_type, condition_expr, step_order, channel_id, delay_seconds, enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [escapeHtml(name), event_type, escapeHtml(condition_expr || ''), step_order, channel_id, delay_seconds || 0, enabled !== false ? 1 : 0, now]);
    saveDatabase();
    const idResult = global.db.exec('SELECT last_insert_rowid()');
    res.json({ success: true, id: idResult[0]?.values[0]?.[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/escalations/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { name, event_type, condition_expr, step_order, channel_id, delay_seconds, enabled } = req.body;
    global.db.run(`
      UPDATE notification_escalations SET name=?, event_type=?, condition_expr=?, step_order=?, channel_id=?, delay_seconds=?, enabled=? WHERE id=?
    `, [escapeHtml(name), event_type, escapeHtml(condition_expr || ''), step_order, channel_id, delay_seconds || 0, enabled !== false ? 1 : 0, id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/escalations/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    global.db.run(`DELETE FROM notification_escalations WHERE id = ?`, [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 通知日志 ============
router.get('/logs', (req, res) => {
  try {
    const { page = 1, limit = 50, status, event_type, channel_id } = req.query;
    // V-16: cap limit at 200
    const cappedLimit = Math.min(parseInt(limit) || 50, 200);
    const offset = (parseInt(page) - 1) * cappedLimit;
    const conditions = ['1=1'];
    const params = [];
    if (status) { conditions.push('l.status = ?'); params.push(status); }
    if (event_type) { conditions.push('l.event_type = ?'); params.push(event_type); }
    if (channel_id) { conditions.push('l.channel_id = ?'); params.push(channel_id); }
    const where = conditions.join(' AND ');

    const countResult = global.db.exec(`SELECT COUNT(*) FROM notification_logs l WHERE ${where}`, params);
    const total = countResult[0]?.values[0][0] || 0;

    const rows = global.db.exec(`
      SELECT l.id, l.event_type, l.target, l.status, l.error_msg, l.sent_at, l.created_at,
             c.name as channel_name, c.type as channel_type,
             t.name as template_name
      FROM notification_logs l
      LEFT JOIN notification_channels c ON l.channel_id = c.id
      LEFT JOIN notification_templates t ON l.template_id = t.id
      WHERE ${where}
      ORDER BY l.created_at DESC LIMIT ? OFFSET ?
    `, [...params, cappedLimit, offset]);

    const fields = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(row => {
      const obj = {};
      fields.forEach((f, i) => obj[f] = row[i]);
      return obj;
    });

    res.json({ success: true, data, total, page: parseInt(page), limit: cappedLimit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ 发送通知（内部API） ============
router.post('/send', opsMiddleware, async (req, res) => {
  try {
    const { channel_id, template_id, event_type, target, payload } = req.body;
    if (!channel_id || !event_type || !target) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // 获取渠道和模板
    const channelRows = global.db.exec(`SELECT * FROM notification_channels WHERE id = ? AND enabled=1`, [channel_id]);
    if (!channelRows[0]?.values?.length) {
      return res.status(404).json({ error: 'Channel not found or disabled' });
    }

    let config;
    try {
      config = JSON.parse(decrypt(channelRows[0].values[0][3])); // config字段
    } catch (e) {
      return res.status(400).json({ error: 'Cannot decrypt channel config' });
    }

    let template = { subject: '', content: '' };
    if (template_id) {
      const tRows = global.db.exec(`SELECT * FROM notification_templates WHERE id = ?`, [template_id]);
      if (tRows[0]?.values?.length) {
        const tf = tRows[0].columns;
        template.subject = tRows[0].values[0][tf.indexOf('subject')];
        template.content = tRows[0].values[0][tf.indexOf('content')];
      }
    }

    const now = new Date().toISOString();
    let logId;
    try {
      const sendTarget = channelRows[0].values[0][2] === 'feishu' ? config.webhook_url : target;
      // 飞书URL白名单校验（防止SSRF）
      if (channelRows[0].values[0][2] === 'feishu' && !validateWebhookUrl(sendTarget, 'feishu')) {
        throw new Error('Invalid Feishu webhook URL');
      }
      await sendNotification(channelRows[0].values[0][2], template, payload, sendTarget);

      global.db.run(`
        INSERT INTO notification_logs (channel_id, template_id, event_type, target, payload, status, sent_at, created_at)
        VALUES (?, ?, ?, ?, ?, 'sent', ?, ?)
      `, [channel_id, template_id || null, event_type, target, JSON.stringify(payload), now, now]);
      saveDatabase();
      const idResult = global.db.exec('SELECT last_insert_rowid()');
      logId = idResult[0]?.values[0]?.[0];
    } catch (err) {
      global.db.run(`
        INSERT INTO notification_logs (channel_id, template_id, event_type, target, payload, status, error_msg, created_at)
        VALUES (?, ?, ?, ?, ?, 'failed', ?, ?)
      `, [channel_id, template_id || null, event_type, target, JSON.stringify(payload), err.message, now]);
      saveDatabase();
      return res.status(500).json({ error: err.message });
    }

    res.json({ success: true, log_id: logId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
