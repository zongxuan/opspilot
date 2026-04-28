const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const JWT_SECRET = process.env.JWT_SECRET || 'ops-platform-dev-secret-change-in-production';
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_DAYS = 7;

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateAccessToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

function queryOne(sql, params = []) {
  const stmt = global.db.prepare(sql);
  if (params.length) stmt.bind(params);
  const results = [];
  while (stmt.step()) results.push(stmt.getAsObject());
  stmt.free();
  return results[0] || null;
}

// 验证 Access Token，返回 req.user
function authMiddleware(req, res, next) {
  // Webhook 路径由 hmacVerify 单独认证，跳过 JWT 检查
  const path = req.originalUrl || req.url;
  if (path.startsWith('/api/alerts/webhook')) return next();
  const auth = req.headers.authorization;
  const refreshToken = req.cookies?.refresh_token;

  // 优先：验证 Authorization header
  if (auth && auth.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
      req.user = { id: decoded.sub, username: decoded.username, role: decoded.role };
      return next();
    } catch (err) {
      // token 无效/过期，继续尝试 refresh cookie
    }
  }

  // 兜底：用 refresh cookie 自动换新 Access Token
  if (refreshToken) {
    const tokenHash = hashToken(refreshToken);
    const record = queryOne(
      `SELECT rt.*, u.id as uid, u.username, u.role, u.status
       FROM refresh_tokens rt JOIN users u ON rt.user_id = u.id
       WHERE rt.token_hash = ? AND rt.revoked_at IS NULL AND rt.expires_at > ?`,
      [tokenHash, new Date().toISOString()]
    );

    if (record) {
      const newAccessToken = generateAccessToken({ id: record.uid, username: record.username, role: record.role });
      req.user = { id: record.uid, username: record.username, role: record.role };
      res.setHeader('X-Access-Token', newAccessToken);
      return next();
    }
  }

  return res.status(401).json({ success: false, error: "未授权" });
}

// 仅限管理员
function adminMiddleware(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ success: false, error: '需要管理员权限' });
  }
  next();
}

// 仅限运维+管理员（写操作）
function opsMiddleware(req, res, next) {
  if (!['admin', 'ops'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, error: '权限不足' });
  }
  next();
}

module.exports = { authMiddleware, adminMiddleware, opsMiddleware };
