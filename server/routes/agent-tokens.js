/**
 * Agent Token 管理 API
 * - 创建/撤销/列出 Agent Token
 * - P1: Agent 管理功能
 */

const express = require('express');
const { authMiddleware } = require('../middleware/auth');
const { generateAgentToken, hashToken, createAgentToken, revokeAgentToken } = require('../middleware/agent-auth');
const { success, error, badRequest, notFound } = require('../lib/response');

const router = express.Router();

// 所有路由需要认证
router.use(authMiddleware);

/**
 * @swagger
 * /api/agent-tokens:
 *   get:
 *     summary: 获取 Agent Token 列表
 *     tags: [AgentTokens]
 */
router.get('/', (req, res) => {
  try {
    const { page = 1, limit = 50, enabled } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    // 安全构建 WHERE 条件
    const whereConditions = ['1=1'];
    const params = [];

    if (enabled !== undefined) {
      whereConditions.push('enabled = ?');
      params.push(enabled === 'true' || enabled === '1' ? 1 : 0);
    }

    // 使用参数化查询，避免 SQL 注入
    const whereClause = whereConditions.join(' AND ');

    // 查询总数
    const countStmt = global.db.prepare(`SELECT COUNT(*) as total FROM agent_tokens WHERE ${whereClause}`);
    if (params.length) countStmt.bind(params);
    const countResult = [];
    while (countStmt.step()) countResult.push(countStmt.getAsObject());
    countStmt.free();
    const total = countResult[0]?.total || 0;

    // 查询列表
    const listStmt = global.db.prepare(`
      SELECT t.id, t.agent_id, t.host_id, t.name, t.description, t.enabled,
              t.last_used_at, t.expires_at, t.created_at, t.created_by,
              h.name as host_name
       FROM agent_tokens t
       LEFT JOIN monitor_hosts h ON t.host_id = h.id
       WHERE ${whereClause}
       ORDER BY t.created_at DESC
       LIMIT ? OFFSET ?
    `);
    const listParams = [...params, parseInt(limit), offset];
    listStmt.bind(listParams);
    const tokens = [];
    while (listStmt.step()) {
      const row = listStmt.getAsObject();
      tokens.push({
        id: row.id,
        agent_id: row.agent_id,
        host_id: row.host_id,
        name: row.name,
        description: row.description,
        enabled: row.enabled === 1,
        last_used_at: row.last_used_at,
        expires_at: row.expires_at,
        created_at: row.created_at,
        created_by: row.created_by,
        host_name: row.host_name
      });
    }
    listStmt.free();

    res.json(success({
      tokens,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    }));
  } catch (err) {
    console.error('[AgentTokens] List error:', err);
    res.status(500).json(error(500, '获取 Agent Token 列表失败', 'LIST_ERROR'));
  }
});

/**
 * @swagger
 * /api/agent-tokens:
 *   post:
 *     summary: 创建 Agent Token
 *     tags: [AgentTokens]
 */
router.post('/', (req, res) => {
  try {
    const { agent_id, host_id, name, description, expires_at } = req.body;

    if (!agent_id) {
      return res.status(400).json(badRequest('缺少 agent_id'));
    }

    // 检查 agent_id 是否已存在
    const existing = global.db.exec(
      'SELECT id FROM agent_tokens WHERE agent_id = ?',
      [agent_id]
    );
    if (existing[0]?.values?.length) {
      return res.status(400).json(badRequest('agent_id 已存在'));
    }

    // 创建 Token
    const token = createAgentToken(
      agent_id,
      host_id || null,
      name || agent_id,
      req.user?.username || 'system',
      expires_at || null
    );

    console.log(`[AgentTokens] Created token for agent: ${agent_id}`);

    res.status(201).json(success({
      agent_id,
      token,
      message: 'Token 创建成功，请妥善保存（仅显示一次）'
    }));
  } catch (err) {
    console.error('[AgentTokens] Create error:', err);
    res.status(500).json(error(500, '创建 Agent Token 失败', 'CREATE_ERROR'));
  }
});

/**
 * @swagger
 * /api/agent-tokens/:id:
 *   get:
 *     summary: 获取单个 Agent Token 详情
 *     tags: [AgentTokens]
 */
router.get('/:id', (req, res) => {
  try {
    const { id } = req.params;

    const result = global.db.exec(
      `SELECT t.id, t.agent_id, t.host_id, t.name, t.description, t.enabled,
              t.last_used_at, t.expires_at, t.created_at, t.created_by,
              h.name as host_name
       FROM agent_tokens t
       LEFT JOIN monitor_hosts h ON t.host_id = h.id
       WHERE t.id = ?`,
      [id]
    );

    if (!result[0]?.values?.length) {
      return res.status(404).json(notFound('Agent Token 不存在'));
    }

    const row = result[0].values[0];
    res.json(success({
      id: row[0],
      agent_id: row[1],
      host_id: row[2],
      name: row[3],
      description: row[4],
      enabled: row[5] === 1,
      last_used_at: row[6],
      expires_at: row[7],
      created_at: row[8],
      created_by: row[9],
      host_name: row[10]
    }));
  } catch (err) {
    console.error('[AgentTokens] Get error:', err);
    res.status(500).json(error(500, '获取 Agent Token 详情失败', 'GET_ERROR'));
  }
});

/**
 * @swagger
 * /api/agent-tokens/:id/revoke:
 *   post:
 *     summary: 撤销 Agent Token
 *     tags: [AgentTokens]
 */
router.post('/:id/revoke', (req, res) => {
  try {
    const { id } = req.params;

    // 检查 Token 是否存在
    const existing = global.db.exec(
      'SELECT id, agent_id FROM agent_tokens WHERE id = ?',
      [id]
    );
    if (!existing[0]?.values?.length) {
      return res.status(404).json(notFound('Agent Token 不存在'));
    }

    revokeAgentToken(id);

    const agentId = existing[0].values[0][1];
    console.log(`[AgentTokens] Revoked token: ${agentId}`);

    res.json(success({ message: 'Token 已撤销' }));
  } catch (err) {
    console.error('[AgentTokens] Revoke error:', err);
    res.status(500).json(error(500, '撤销 Agent Token 失败', 'REVOKE_ERROR'));
  }
});

/**
 * @swagger
 * /api/agent-tokens/:id:
 *   delete:
 *     summary: 删除 Agent Token
 *     tags: [AgentTokens]
 */
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;

    // 检查 Token 是否存在
    const existing = global.db.exec(
      'SELECT id, agent_id FROM agent_tokens WHERE id = ?',
      [id]
    );
    if (!existing[0]?.values?.length) {
      return res.status(404).json(notFound('Agent Token 不存在'));
    }

    global.db.run('DELETE FROM agent_tokens WHERE id = ?', [id]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    const agentId = existing[0].values[0][1];
    console.log(`[AgentTokens] Deleted token: ${agentId}`);

    res.json(success({ message: 'Token 已删除' }));
  } catch (err) {
    console.error('[AgentTokens] Delete error:', err);
    res.status(500).json(error(500, '删除 Agent Token 失败', 'DELETE_ERROR'));
  }
});

/**
 * @swagger
 * /api/agent-tokens/:id/enable:
 *   post:
 *     summary: 启用 Agent Token
 *     tags: [AgentTokens]
 */
router.post('/:id/enable', (req, res) => {
  try {
    const { id } = req.params;

    global.db.run('UPDATE agent_tokens SET enabled = 1 WHERE id = ?', [id]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    res.json(success({ message: 'Token 已启用' }));
  } catch (err) {
    console.error('[AgentTokens] Enable error:', err);
    res.status(500).json(error(500, '启用 Agent Token 失败', 'ENABLE_ERROR'));
  }
});

/**
 * @swagger
 * /api/agent-tokens/:id/disable:
 *   post:
 *     summary: 禁用 Agent Token
 *     tags: [AgentTokens]
 */
router.post('/:id/disable', (req, res) => {
  try {
    const { id } = req.params;

    global.db.run('UPDATE agent_tokens SET enabled = 0 WHERE id = ?', [id]);

    const data = global.db.export();
    require('fs').writeFileSync(
      require('path').join(__dirname, '..', 'ops.db'),
      Buffer.from(data)
    );

    res.json(success({ message: 'Token 已禁用' }));
  } catch (err) {
    console.error('[AgentTokens] Disable error:', err);
    res.status(500).json(error(500, '禁用 Agent Token 失败', 'DISABLE_ERROR'));
  }
});

module.exports = router;
