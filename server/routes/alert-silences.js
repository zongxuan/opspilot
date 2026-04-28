/**
 * 告警静默规则管理 API
 * - 创建/更新/删除/查询静默规则
 * - P1: 静默规则 CRUD
 */

const express = require('express');
const { authMiddleware } = require('../middleware/auth');
const { success, error, badRequest, notFound } = require('../lib/response');

const router = express.Router();

// 所有路由需要认证
router.use(authMiddleware);

/**
 * @swagger
 * /api/alert-silences:
 *   get:
 *     summary: 获取静默规则列表
 *     tags: [AlertSilences]
 */
router.get('/', (req, res) => {
  try {
    const { page = 1, limit = 50, status } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let whereClause = '1=1';
    const params = [];

    if (status) {
      whereClause += ' AND status = ?';
      params.push(status);
    }

    // 查询总数
    const countResult = global.db.exec(
      `SELECT COUNT(*) as total FROM alert_silences WHERE ${whereClause}`,
      params
    );
    const total = countResult[0]?.values[0][0] || 0;

    // 查询列表
    const listResult = global.db.exec(
      `SELECT id, name, matchers, starts_at, ends_at, status, created_by, created_at, comment
       FROM alert_silences
       WHERE ${whereClause}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );

    const silences = (listResult[0]?.values || []).map(row => ({
      id: row[0],
      name: row[1],
      matchers: JSON.parse(row[2] || '{}'),
      starts_at: row[3],
      ends_at: row[4],
      status: row[5],
      created_by: row[6],
      created_at: row[7],
      comment: row[8]
    }));

    res.json(success({
      silences,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    }));
  } catch (err) {
    console.error('[AlertSilences] List error:', err);
    res.status(500).json(error(500, '获取静默规则列表失败', 'LIST_ERROR'));
  }
});

/**
 * @swagger
 * /api/alert-silences:
 *   post:
 *     summary: 创建静默规则
 *     tags: [AlertSilences]
 */
router.post('/', (req, res) => {
  try {
    const { name, matchers, starts_at, ends_at, comment } = req.body;

    if (!matchers || Object.keys(matchers).length === 0) {
      return res.status(400).json(badRequest('缺少 matchers 匹配规则'));
    }

    const now = new Date().toISOString();
    const startTime = starts_at || now;
    const endTime = ends_at || new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(); // 默认2小时

    global.db.run(`
      INSERT INTO alert_silences (name, matchers, starts_at, ends_at, status, created_by, created_at, comment)
      VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
    `, [
      name || `silence-${Date.now()}`,
      JSON.stringify(matchers),
      startTime,
      endTime,
      req.user?.username || 'system',
      now,
      comment || ''
    ]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    const idResult = global.db.exec('SELECT last_insert_rowid()');
    const id = idResult[0]?.values[0][0];

    console.log(`[AlertSilences] Created silence: ${name || id}`);

    res.status(201).json(success({
      id,
      name: name || `silence-${id}`,
      starts_at: startTime,
      ends_at: endTime,
      status: 'active'
    }));
  } catch (err) {
    console.error('[AlertSilences] Create error:', err);
    res.status(500).json(error(500, '创建静默规则失败', 'CREATE_ERROR'));
  }
});

/**
 * @swagger
 * /api/alert-silences/:id:
 *   get:
 *     summary: 获取单个静默规则详情
 *     tags: [AlertSilences]
 */
router.get('/:id', (req, res) => {
  try {
    const { id } = req.params;

    const result = global.db.exec(
      `SELECT id, name, matchers, starts_at, ends_at, status, created_by, created_at, comment
       FROM alert_silences WHERE id = ?`,
      [id]
    );

    if (!result[0]?.values?.length) {
      return res.status(404).json(notFound('静默规则不存在'));
    }

    const row = result[0].values[0];
    res.json(success({
      id: row[0],
      name: row[1],
      matchers: JSON.parse(row[2] || '{}'),
      starts_at: row[3],
      ends_at: row[4],
      status: row[5],
      created_by: row[6],
      created_at: row[7],
      comment: row[8]
    }));
  } catch (err) {
    console.error('[AlertSilences] Get error:', err);
    res.status(500).json(error(500, '获取静默规则详情失败', 'GET_ERROR'));
  }
});

/**
 * @swagger
 * /api/alert-silences/:id:
 *   put:
 *     summary: 更新静默规则
 *     tags: [AlertSilences]
 */
router.put('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, matchers, starts_at, ends_at, comment } = req.body;

    // 检查是否存在
    const existing = global.db.exec('SELECT id FROM alert_silences WHERE id = ?', [id]);
    if (!existing[0]?.values?.length) {
      return res.status(404).json(notFound('静默规则不存在'));
    }

    const now = new Date().toISOString();

    global.db.run(`
      UPDATE alert_silences SET
        name = COALESCE(?, name),
        matchers = COALESCE(?, matchers),
        starts_at = COALESCE(?, starts_at),
        ends_at = COALESCE(?, ends_at),
        comment = COALESCE(?, comment),
        updated_at = ?
      WHERE id = ?
    `, [
      name || null,
      matchers ? JSON.stringify(matchers) : null,
      starts_at || null,
      ends_at || null,
      comment || null,
      now,
      id
    ]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    console.log(`[AlertSilences] Updated silence: ${id}`);

    res.json(success({ message: '静默规则已更新' }));
  } catch (err) {
    console.error('[AlertSilences] Update error:', err);
    res.status(500).json(error(500, '更新静默规则失败', 'UPDATE_ERROR'));
  }
});

/**
 * @swagger
 * /api/alert-silences/:id:
 *   delete:
 *     summary: 删除静默规则
 *     tags: [AlertSilences]
 */
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;

    // 检查是否存在
    const existing = global.db.exec('SELECT id FROM alert_silences WHERE id = ?', [id]);
    if (!existing[0]?.values?.length) {
      return res.status(404).json(notFound('静默规则不存在'));
    }

    global.db.run('DELETE FROM alert_silences WHERE id = ?', [id]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    console.log(`[AlertSilences] Deleted silence: ${id}`);

    res.json(success({ message: '静默规则已删除' }));
  } catch (err) {
    console.error('[AlertSilences] Delete error:', err);
    res.status(500).json(error(500, '删除静默规则失败', 'DELETE_ERROR'));
  }
});

/**
 * @swagger
 * /api/alert-silences/:id/cancel:
 *   post:
 *     summary: 取消静默规则
 *     tags: [AlertSilences]
 */
router.post('/:id/cancel', (req, res) => {
  try {
    const { id } = req.params;

    // 检查是否存在
    const existing = global.db.exec('SELECT id FROM alert_silences WHERE id = ?', [id]);
    if (!existing[0]?.values?.length) {
      return res.status(404).json(notFound('静默规则不存在'));
    }

    global.db.run("UPDATE alert_silences SET status = 'cancelled' WHERE id = ?", [id]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    console.log(`[AlertSilences] Cancelled silence: ${id}`);

    res.json(success({ message: '静默规则已取消' }));
  } catch (err) {
    console.error('[AlertSilences] Cancel error:', err);
    res.status(500).json(error(500, '取消静默规则失败', 'CANCEL_ERROR'));
  }
});

/**
 * @swagger
 * /api/alert-silences/:id/expire:
 *   post:
 *     summary: 手动使静默规则过期
 *     tags: [AlertSilences]
 */
router.post('/:id/expire', (req, res) => {
  try {
    const { id } = req.params;

    // 检查是否存在
    const existing = global.db.exec('SELECT id FROM alert_silences WHERE id = ?', [id]);
    if (!existing[0]?.values?.length) {
      return res.status(404).json(notFound('静默规则不存在'));
    }

    const now = new Date().toISOString();
    global.db.run("UPDATE alert_silences SET status = 'expired', ends_at = ? WHERE id = ?", [now, id]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    console.log(`[AlertSilences] Expired silence: ${id}`);

    res.json(success({ message: '静默规则已过期' }));
  } catch (err) {
    console.error('[AlertSilences] Expire error:', err);
    res.status(500).json(error(500, '使静默规则过期失败', 'EXPIRE_ERROR'));
  }
});

module.exports = router;
