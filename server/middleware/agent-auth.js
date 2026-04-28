/**
 * Agent 认证中间件
 * 用于验证监控 Agent 上报数据的身份
 */

const crypto = require('crypto');

// Agent Token 存储表（如果不存在则创建）
const CREATE_AGENT_TOKENS_TABLE = `
  CREATE TABLE IF NOT EXISTS agent_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    agent_id TEXT NOT NULL UNIQUE,
    host_id INTEGER,
    name TEXT,
    description TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_used_at TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_by TEXT,
    FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE SET NULL
  )
`;

/**
 * 生成 Agent Token
 * 格式: agent_<random_32_chars>
 */
function generateAgentToken() {
  const random = crypto.randomBytes(24).toString('base64url');
  return `agent_${random}`;
}

/**
 * 计算 Token Hash
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * 初始化 Agent Tokens 表
 */
function initAgentTokensTable() {
  try {
    global.db.exec(CREATE_AGENT_TOKENS_TABLE);
    global.db.exec('CREATE INDEX IF NOT EXISTS idx_agent_tokens_hash ON agent_tokens(token_hash)');
    global.db.exec('CREATE INDEX IF NOT EXISTS idx_agent_tokens_agent_id ON agent_tokens(agent_id)');
  } catch (err) {
    console.error('Failed to create agent_tokens table:', err.message);
  }
}

/**
 * Agent 认证中间件
 * 支持两种认证方式：
 * 1. Authorization: Bearer <token>
 * 2. X-Agent-Token: <token>
 */
function agentAuthMiddleware(req, res, next) {
  // 从 Header 获取 Token
  let token = null;
  
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7);
  } else if (req.headers['x-agent-token']) {
    token = req.headers['x-agent-token'];
  }
  
  if (!token) {
    return res.status(401).json({
      success: false,
      error: '缺少 Agent Token',
      code: 'MISSING_AGENT_TOKEN'
    });
  }
  
  // 验证 Token 格式
  if (!token.startsWith('agent_')) {
    return res.status(401).json({
      success: false,
      error: '无效的 Agent Token 格式',
      code: 'INVALID_TOKEN_FORMAT'
    });
  }
  
  const tokenHash = hashToken(token);
  
  // 查询 Token
  const result = global.db.exec(`
    SELECT t.id, t.agent_id, t.host_id, t.enabled, t.expires_at, t.name,
           h.status as host_status
    FROM agent_tokens t
    LEFT JOIN monitor_hosts h ON t.host_id = h.id
    WHERE t.token_hash = ?
  `, [tokenHash]);
  
  if (!result[0]?.values?.length) {
    return res.status(401).json({
      success: false,
      error: '无效的 Agent Token',
      code: 'INVALID_TOKEN'
    });
  }
  
  const agent = {
    id: result[0].values[0][0],
    agent_id: result[0].values[0][1],
    host_id: result[0].values[0][2],
    enabled: result[0].values[0][3],
    expires_at: result[0].values[0][4],
    name: result[0].values[0][5],
    host_status: result[0].values[0][6]
  };
  
  // 检查是否启用
  if (!agent.enabled) {
    return res.status(401).json({
      success: false,
      error: 'Agent Token 已禁用',
      code: 'TOKEN_DISABLED'
    });
  }
  
  // 检查是否过期
  if (agent.expires_at && new Date(agent.expires_at) < new Date()) {
    return res.status(401).json({
      success: false,
      error: 'Agent Token 已过期',
      code: 'TOKEN_EXPIRED'
    });
  }
  
  // 更新最后使用时间
  global.db.run(
    'UPDATE agent_tokens SET last_used_at = ? WHERE id = ?',
    [new Date().toISOString(), agent.id]
  );
  
  // 将 Agent 信息附加到请求对象
  req.agent = agent;
  
  next();
}

/**
 * 可选的 Agent 认证中间件
 * 如果提供了 Token 则验证，否则跳过
 */
function optionalAgentAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const agentToken = req.headers['x-agent-token'];
  
  if (authHeader?.startsWith('Bearer agent_') || agentToken?.startsWith('agent_')) {
    return agentAuthMiddleware(req, res, next);
  }
  
  next();
}

/**
 * 创建 Agent Token
 */
function createAgentToken(agentId, hostId, name, createdBy, expiresAt = null) {
  const token = generateAgentToken();
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();
  
  global.db.run(`
    INSERT INTO agent_tokens (token_hash, agent_id, host_id, name, expires_at, created_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [tokenHash, agentId, hostId, name || agentId, expiresAt, now, createdBy]);
  
  // 保存数据库
  const data = global.db.export();
  require('fs').writeFileSync(
    require('path').join(__dirname, '..', 'ops.db'),
    Buffer.from(data)
  );
  
  return token;
}

/**
 * 撤销 Agent Token
 */
function revokeAgentToken(tokenId) {
  global.db.run('UPDATE agent_tokens SET enabled = 0 WHERE id = ?', [tokenId]);
  
  const data = global.db.export();
  require('fs').writeFileSync(
    require('path').join(__dirname, '..', 'ops.db'),
    Buffer.from(data)
  );
}

module.exports = {
  agentAuthMiddleware,
  optionalAgentAuth,
  initAgentTokensTable,
  generateAgentToken,
  hashToken,
  createAgentToken,
  revokeAgentToken
};
