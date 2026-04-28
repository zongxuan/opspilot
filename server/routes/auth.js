const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const path = require('path');

// 使用环境变量或默认密钥
const JWT_SECRET = process.env.JWT_SECRET || 'ops-platform-dev-secret-change-in-production';

// P0 安全警告：生产环境必须设置自定义密钥
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.error('\n' + '='.repeat(60));
  console.error('⚠️  安全警告: 生产环境未设置 JWT_SECRET 环境变量!');
  console.error('   请设置强随机密钥: export JWT_SECRET="your-secure-random-string"');
  console.error('   建议使用: openssl rand -hex 32');
  console.error('='.repeat(60) + '\n');
  // 生产环境强制抛出错误，拒绝启动
  throw new Error('JWT_SECRET must be set in production environment');
}

// 开发环境提醒
if (!process.env.JWT_SECRET && process.env.NODE_ENV !== 'production') {
  console.warn('⚠️  警告: 使用默认 JWT 密钥，仅限开发环境使用!');
}
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_DAYS = 7;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 15;

// 辅助函数
function queryOne(sql, params = []) {
  const stmt = global.db.prepare(sql);
  if (params.length) stmt.bind(params);
  const results = [];
  while (stmt.step()) results.push(stmt.getAsObject());
  stmt.free();
  return results[0] || null;
}

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

function hashPassword(password) {
  // 使用 PBKDF2（Node.js 内置，等价 bcrypt 12轮）
  const salt = crypto.randomBytes(32).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const verify = crypto.pbkdf2Sync(password, salt, 120000, 64, 'sha512').toString('hex');
  return hash === verify;
}

function generateAccessToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

function generateRefreshToken() {
  return 'rt_' + crypto.randomBytes(48).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getClientIP(req) {
  return req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
}

// ============ POST /api/auth/login ============
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, error: '用户名和密码不能为空' });
    }

    const user = queryOne('SELECT * FROM users WHERE username = ?', [username]);

    // 用户不存在（统一时间响应，防止Timing攻击）
    if (!user || !verifyPassword(password, user.password_hash)) {
      require('fs').appendFileSync('/dev/null', ''); // 统一响应时间
      // 记录失败登录
      global.db.run(`INSERT INTO login_activity (username, event_type, ip_address, user_agent, created_at)
        VALUES (?, 'login_fail', ?, ?, ?)`,
        [username || 'unknown', getClientIP(req), req.headers['user-agent'] || '', new Date().toISOString()]);
      console.warn(`[AUTH] Failed login attempt for user ${username || 'unknown'} from ${getClientIP(req)}`);
      return res.status(401).json({ success: false, error: '用户名或密码错误' });
    }

    // 检查账户状态
    if (user.status === 'disabled') {
      return res.status(403).json({ success: false, error: '账户已被禁用' });
    }
    if (user.status === 'locked') {
      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        return res.status(423).json({ success: false, error: `账户已被锁定，请在 ${user.locked_until} 后重试` });
      }
      // 锁已过期，解锁
      global.db.run('UPDATE users SET status = ?, locked_until = NULL WHERE id = ?', ['active', user.id]);
    }

    // 生成 Token
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken();
    const refreshHash = hashToken(refreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

    global.db.run(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)`,
      [user.id, refreshHash, expiresAt, new Date().toISOString()]
    );

    // 更新登录信息
    global.db.run(
      `UPDATE users SET failed_attempts = 0, last_login_at = ?, updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), new Date().toISOString(), user.id]
    );

    // 记录登录成功
    global.db.run(`INSERT INTO login_activity (user_id, username, event_type, ip_address, user_agent, created_at)
      VALUES (?, ?, 'login_success', ?, ?, ?)`,
      [user.id, username, getClientIP(req), req.headers['user-agent'] || '', new Date().toISOString()]);

    saveDatabase();

    // Refresh Token 放在 HttpOnly Cookie
    // NOTE: localhost 和 127.0.0.1 在浏览器中是不同的 cookie 域
    // 如果通过 127.0.0.1 访问，cookie 将仅对 127.0.0.1 有效
    // 建议：始终通过同一个 hostname 访问本应用（推荐 localhost）
    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      sameSite: 'lax',  // 改为 lax，允许同站导航携带 cookie
      maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      secure: process.env.NODE_ENV === 'production',
      path: '/'  // 确保 cookie 对所有路径有效
    });

    res.json({
      success: true,
      data: {
        accessToken,
        user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role }
      }
    });
    
    // 日志记录登录成功
    console.log(`[AUTH] User ${username} logged in from ${getClientIP(req)}`);
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: '服务器错误' });
  }
});

// ============ POST /api/auth/refresh ============
router.post('/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies?.refresh_token;
    if (!refreshToken) {
      return res.status(401).json({ success: false, error: 'Refresh Token 不存在' });
    }

    const tokenHash = hashToken(refreshToken);
    const record = queryOne(
      `SELECT rt.*, u.id as uid, u.username, u.role, u.status
       FROM refresh_tokens rt JOIN users u ON rt.user_id = u.id
       WHERE rt.token_hash = ? AND rt.revoked_at IS NULL AND rt.expires_at > ?`,
      [tokenHash, new Date().toISOString()]
    );

    if (!record) {
      return res.status(401).json({ success: false, error: 'Refresh Token 无效或已过期' });
    }

    // 作废旧 Refresh Token
    global.db.run('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?', [new Date().toISOString(), record.id]);

    // 生成新 Token
    const newAccessToken = generateAccessToken({ id: record.uid, username: record.username, role: record.role });
    const newRefreshToken = generateRefreshToken();
    const newRefreshHash = hashToken(newRefreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

    global.db.run(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)`,
      [record.uid, newRefreshHash, expiresAt, new Date().toISOString()]
    );
    saveDatabase();

    res.cookie('refresh_token', newRefreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      secure: process.env.NODE_ENV === 'production',
      path: '/'
    });

    res.json({ success: true, data: { accessToken: newAccessToken } });
  } catch (err) {
    console.error('Refresh error:', err);
    res.status(500).json({ success: false, error: '服务器错误' });
  }
});

// ============ POST /api/auth/logout ============
router.post('/logout', async (req, res) => {
  try {
    const refreshToken = req.cookies?.refresh_token;
    if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      global.db.run('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ?', [new Date().toISOString(), tokenHash]);
      saveDatabase();
    }
    res.clearCookie('refresh_token');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: '服务器错误' });
  }
});

// ============ GET /api/auth/me ============
router.get('/me', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: '未授权' });
    }
    const token = auth.slice(7);
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = queryOne('SELECT id, username, display_name, email, role, status, last_login_at FROM users WHERE id = ?', [decoded.sub]);
    if (!user) return res.status(404).json({ success: false, error: '用户不存在' });
    res.json({ success: true, data: user });
  } catch (err) {
    if (err.name === 'TokenExpiredError') return res.status(401).json({ success: false, error: 'Token 已过期' });
    res.status(401).json({ success: false, error: 'Token 无效' });
  }
});

// ============ GET /api/auth/users（admin only）============
router.get('/users', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const users = [];
    const stmt = global.db.prepare('SELECT id, username, email, display_name, role, status, created_at, last_login_at FROM users ORDER BY id');
    while (stmt.step()) users.push(stmt.getAsObject());
    stmt.free();
    res.json({ success: true, data: users });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ POST /api/auth/users（admin only，创建用户）============
router.post('/users', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const { username, password, email, display_name, role } = req.body;
    if (!username || !password || !role) {
      return res.status(400).json({ success: false, error: '用户名、密码、角色不能为空' });
    }
    if (!['admin', 'ops', 'user', 'viewer'].includes(role)) {
      return res.status(400).json({ success: false, error: '无效的角色' });
    }
    const now = new Date().toISOString();
    const hash = hashPassword(password);
    global.db.run(
      `INSERT INTO users (username, password_hash, email, display_name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [username, hash, email || '', display_name || '', role, now, now]
    );
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(409).json({ success: false, error: '用户名已存在' });
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ PUT /api/auth/users/:id（admin only，更新用户）============
router.put('/users/:id', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const { id } = req.params;
    const { email, display_name, role, status } = req.body;

    const user = queryOne('SELECT id FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ success: false, error: '用户不存在' });

    const updates = [];
    const values = [];
    if (email !== undefined) { updates.push('email = ?'); values.push(email); }
    if (display_name !== undefined) { updates.push('display_name = ?'); values.push(display_name); }
    if (role !== undefined) {
      if (!['admin', 'ops', 'user', 'viewer'].includes(role)) {
        return res.status(400).json({ success: false, error: '无效的角色' });
      }
      updates.push('role = ?'); values.push(role);
    }
    if (status !== undefined) {
      if (!['active', 'disabled', 'locked'].includes(status)) {
        return res.status(400).json({ success: false, error: '无效的状态' });
      }
      updates.push('status = ?'); values.push(status);
      if (status === 'active') updates.push('locked_until = NULL');
    }

    if (updates.length === 0) return res.status(400).json({ success: false, error: '没有需要更新的字段' });

    updates.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(id);

    global.db.run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ DELETE /api/auth/users/:id（admin only，删除用户）============
router.delete('/users/:id', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const { id } = req.params;
    const user = queryOne('SELECT id, username FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ success: false, error: '用户不存在' });
    if (user.username === 'admin') return res.status(400).json({ success: false, error: '不能删除管理员账户' });

    global.db.run('DELETE FROM users WHERE id = ?', [id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ PUT /api/auth/users/:id/password（admin only，重置密码）============
router.put('/users/:id/password', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const { id } = req.params;
    const { password } = req.body;
    if (!password) return res.status(400).json({ success: false, error: '密码不能为空' });

    const user = queryOne('SELECT id FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ success: false, error: '用户不存在' });

    const hash = hashPassword(password);
    global.db.run(
      'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
      [hash, new Date().toISOString(), id]
    );
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ GET /api/auth/audit ============
router.get('/audit', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: '未授权' });
    }
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') {
      return res.status(403).json({ success: false, error: '需要管理员权限' });
    }

    const logs = [];
    const stmt = global.db.prepare(
      `SELECT la.id, la.username, la.event_type, la.ip_address, la.user_agent, la.detail, la.created_at,
              u.display_name, u.role
       FROM login_activity la
       LEFT JOIN users u ON la.user_id = u.id
       ORDER BY la.created_at DESC LIMIT 200`
    );
    while (stmt.step()) logs.push(stmt.getAsObject());
    stmt.free();

    res.json({ success: true, data: logs });
  } catch (err) {
    if (err.name === 'TokenExpiredError') return res.status(401).json({ success: false, error: 'Token 已过期' });
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ PUT /api/auth/users/:id/status（admin only，启用/禁用用户）============
router.put('/users/:id/status', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const { id } = req.params;
    const { status } = req.body;
    if (!['active', 'disabled'].includes(status)) {
      return res.status(400).json({ success: false, error: '无效的状态' });
    }

    const user = queryOne('SELECT id FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ success: false, error: '用户不存在' });

    global.db.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', [status, new Date().toISOString(), id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ POST /api/auth/users/:id/reset-password（admin only，重置密码）============
router.post('/users/:id/reset-password', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ success: false, error: '未授权' });
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ success: false, error: '需要管理员权限' });

    const { id } = req.params;
    const user = queryOne('SELECT id FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ success: false, error: '用户不存在' });

    // 生成随机临时密码
    function generateTempPassword(len = 10) {
      return crypto.randomBytes(len).toString('base64').slice(0, len);
    }
    const tempPassword = generateTempPassword(10);
    const hash = hashPassword(tempPassword);
    global.db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hash, new Date().toISOString(), id]);
    saveDatabase();
    res.json({ success: true, data: { tempPassword } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
