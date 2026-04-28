const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { opsMiddleware } = require('../middleware/auth');
const path = require('path');
const { Client } = require('ssh2');
const { spawn } = require('child_process');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

function maskObject(obj) {
  if (!obj) return null;
  const masked = { ...obj };
  const sensitive = ['password', 'token', 'privateKey', 'passphrase', 'secret'];
  sensitive.forEach(k => { if (masked[k]) masked[k] = '***'; });
  return masked;
}

// ============ job_executions 表 ============
function ensureTable() {
  try {
    global.db.exec(`CREATE TABLE IF NOT EXISTS job_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      execution_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      job_type TEXT DEFAULT 'shell',
      status TEXT DEFAULT 'pending',
      targets TEXT,
      command TEXT,
      result TEXT,
      error TEXT,
      started_at TEXT,
      finished_at TEXT,
      created_by TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`);
    global.db.exec(`CREATE INDEX IF NOT EXISTS idx_job_executions_created_at ON job_executions(created_at)`);
    global.db.exec(`CREATE INDEX IF NOT EXISTS idx_job_executions_status ON job_executions(status)`);
  } catch (e) { console.error('[Jobs] ensureTable failed:', e.message); }
}

// ============ preset_scripts 表（脚本库） ============
function ensureScriptsTable() {
  try {
    global.db.exec(`CREATE TABLE IF NOT EXISTS preset_scripts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      script_type TEXT DEFAULT 'shell',
      content TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`);
  } catch (e) { console.error('[Jobs] ensureScriptsTable failed:', e.message); }
}

// ============ 辅助函数 ============
function generateCode(prefix) {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(2).toString('hex');
  return `${prefix}-${ts}-${rand}`.toUpperCase();
}

// ============ 预设脚本库 CRUD ============
router.get('/scripts', opsMiddleware, (req, res) => {
  try {
    ensureScriptsTable();
    const rows = global.db.exec(`SELECT * FROM preset_scripts ORDER BY created_at DESC`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.post('/scripts', opsMiddleware, (req, res) => {
  try {
    ensureScriptsTable();
    const { name, description, script_type = 'shell', content } = req.body;
    if (!name || !content) return res.status(400).json({ success: false, error: 'name and content required' });
    global.db.run(`INSERT INTO preset_scripts (name, description, script_type, content, created_by) VALUES (?, ?, ?, ?, ?)`,
      [name, description || '', script_type, content, req.user.username]);
    saveDatabase();
    const id = global.db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0];
    res.json({ success: true, id });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.put('/scripts/:id', opsMiddleware, (req, res) => {
  try {
    ensureScriptsTable();
    const { name, description, script_type, content } = req.body;
    global.db.run(`UPDATE preset_scripts SET name = COALESCE(?, name), description = COALESCE(?, description), script_type = COALESCE(?, script_type), content = COALESCE(?, content) WHERE id = ?`,
      [name, description, script_type, content, parseInt(req.params.id)]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.delete('/scripts/:id', opsMiddleware, (req, res) => {
  try {
    ensureScriptsTable();
    global.db.run(`DELETE FROM preset_scripts WHERE id = ?`, [parseInt(req.params.id)]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 作业列表 ============
router.get('/', opsMiddleware, (req, res) => {
  try {
    ensureTable();
    const { page = 1, limit = 20, status, type, search } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    
    let where = ['1=1'];
    let params = [];
    if (status) { where.push('status = ?'); params.push(status); }
    if (type) { where.push('job_type = ?'); params.push(type); }
    if (search) { where.push('(name LIKE ? OR description LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
    
    const countRows = global.db.exec(`SELECT COUNT(*) as total FROM job_executions WHERE ${where.join(' AND ')}`, params);
    const total = countRows[0]?.values[0]?.[0] || 0;
    
    const rows = global.db.exec(`SELECT * FROM job_executions WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, parseInt(limit), offset]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    
    res.json({ success: true, data, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 作业详情 ============
router.get('/:id', opsMiddleware, (req, res) => {
  try {
    ensureTable();
    const rows = global.db.exec(`SELECT * FROM job_executions WHERE id = ?`, [parseInt(req.params.id)]);
    if (!rows[0]?.values?.length) return res.status(404).json({ success: false, error: 'Not found' });
    const cols = rows[0].columns;
    const o = {}; cols.forEach((c, i) => o[c] = rows[0].values[0][i]);
    res.json({ success: true, data: o });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 新建作业（Shell命令） ============
router.post('/', opsMiddleware, (req, res) => {
  try {
    ensureTable();
    const { name, description, job_type = 'shell', targets = [], command } = req.body;
    if (!name || !command) return res.status(400).json({ success: false, error: 'name and command required' });
    
    const execution_code = generateCode('JOB');
    const username = req.user?.username || 'system';
    const now = new Date().toISOString();
    
    global.db.run(`INSERT INTO job_executions (execution_code, name, description, job_type, status, targets, command, started_at, created_by) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      [execution_code, name, description || '', job_type, JSON.stringify(targets), command, now, username]);
    
    const idResult = global.db.exec('SELECT last_insert_rowid()');
    const jobId = idResult[0]?.values[0]?.[0];
    saveDatabase();
    
    res.json({ success: true, job_id: jobId, execution_code, message: 'Job created. Use /run/:id to execute.' });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 执行作业（本地Shell） ============
router.post('/run/:id', opsMiddleware, async (req, res) => {
  try {
    ensureTable();
    const { id } = req.params;
    
    const rows = global.db.exec(`SELECT * FROM job_executions WHERE id = ?`, [parseInt(id)]);
    if (!rows[0]?.values?.length) return res.status(404).json({ success: false, error: 'Job not found' });
    
    const cols = rows[0].columns;
    const job = {}; cols.forEach((c, i) => job[c] = rows[0].values[0][i]);
    
    if (!['pending', 'failed'].includes(job.status)) {
      return res.status(400).json({ success: false, error: `Cannot run job in status: ${job.status}` });
    }
    
    // 更新状态为running
    global.db.run(`UPDATE job_executions SET status = 'running', started_at = ? WHERE id = ?`, [new Date().toISOString(), parseInt(id)]);
    saveDatabase();
    
    // 异步执行命令（本地）
    const { exec } = require('child_process');
    exec(job.command, { timeout: 300000 }, (err, stdout, stderr) => {
      const now = new Date().toISOString();
      if (err) {
        global.db.run(`UPDATE job_executions SET status = 'failed', finished_at = ?, error = ? WHERE id = ?`,
          [now, err.message, parseInt(id)]);
      } else {
        global.db.run(`UPDATE job_executions SET status = 'success', finished_at = ?, result = ? WHERE id = ?`,
          [now, JSON.stringify({ stdout, stderr }), parseInt(id)]);
      }
      saveDatabase();
    });
    
    res.json({ success: true, job_id: parseInt(id), status: 'running', message: 'Job started' });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ F1: SSH远程执行 ============
router.post('/ssh', opsMiddleware, async (req, res) => {
  try {
    const { host, port = 22, username, password, privateKey, passphrase, command, timeout = 30000 } = req.body;
    if (!host || !username || !command) return res.status(400).json({ success: false, error: 'host, username, command required' });
    if (!password && !privateKey) return res.status(400).json({ success: false, error: 'password or privateKey required' });

    const conn = new Client();
    const connectConfig = {
      host, port,
      username,
      readyTimeout: parseInt(timeout),
      ...(password && { password }),
      ...(privateKey && { privateKey, passphrase: passphrase || undefined })
    };

    await new Promise((resolve, reject) => {
      conn.on('ready', () => {
        conn.exec(command, (err, stream) => {
          if (err) { conn.end(); return reject(err); }
          let output = '', error = '';
          stream.on('close', () => { conn.end(); resolve({ output, error }); });
          stream.on('data', (data) => { output += data.toString(); });
          stream.stderr.on('data', (data) => { error += data.toString(); });
        });
      }).on('error', reject).connect(connectConfig);
    }).then(({ output, error }) => {
      res.json({ success: true, output, error, host });
    }).catch(err => {
      res.status(500).json({ success: false, error: err.message, host });
    });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ F2: 批量主机选择执行 ============
router.post('/batch-ssh', opsMiddleware, async (req, res) => {
  try {
    const { hosts, username, password, privateKey, passphrase, command, timeout = 30000 } = req.body;
    // hosts: [{host, port?, username, password?, privateKey?}, ...]
    if (!hosts || !Array.isArray(hosts) || hosts.length === 0) {
      return res.status(400).json({ success: false, error: 'hosts array required' });
    }
    if (!username || !command) return res.status(400).json({ success: false, error: 'username, command required' });
    if (!password && !privateKey) return res.status(400).json({ success: false, error: 'password or privateKey required' });

    const results = [];
    const errors = [];

    // 并发执行（限制最大并发为10）
    const concurrency = 10;
    for (let i = 0; i < hosts.length; i += concurrency) {
      const batch = hosts.slice(i, i + concurrency);
      const batchResults = await Promise.allSettled(
        batch.map(({ host, port = 22 }) => {
          return new Promise((resolve) => {
            const conn = new Client();
            const connectConfig = {
              host, port,
              username,
              readyTimeout: parseInt(timeout),
              ...(password && { password }),
              ...(privateKey && { privateKey, passphrase: passphrase || undefined })
            };
            conn.on('ready', () => {
              conn.exec(command, (err, stream) => {
                if (err) { conn.end(); return resolve({ host, success: false, error: err.message }); }
                let output = '', error = '';
                stream.on('close', () => { conn.end(); resolve({ host, success: true, output, error }); });
                stream.on('data', (data) => { output += data.toString(); });
                stream.stderr.on('data', (data) => { error += data.toString(); });
              });
            }).on('error', (err) => resolve({ host, success: false, error: err.message })).connect(connectConfig);
          });
        })
      );
      batchResults.forEach(r => {
        if (r.status === 'fulfilled') results.push(r.value);
        else results.push({ host: 'unknown', success: false, error: r.reason?.message || 'Unknown error' });
      });
    }

    // 记录执行结果
    try {
      ensureTable();
      const execution_code = generateCode('BATCH');
      global.db.run(`INSERT INTO job_executions (execution_code, name, description, job_type, status, targets, command, result, started_at, finished_at, created_by) VALUES (?, ?, ?, ?, 'success', ?, ?, ?, ?, ?, ?)`,
        [execution_code, `Batch SSH: ${hosts.length} hosts`, `Batch command on ${hosts.length} hosts`, 'batch_ssh',
         JSON.stringify(hosts.map(h => h.host)), command, JSON.stringify(results),
         new Date().toISOString(), new Date().toISOString(), req.user.username]);
      saveDatabase();
    } catch (e) { console.error('[Jobs] batch result log failed:', e.message); }

    const successCount = results.filter(r => r.success).length;
    res.json({ success: true, total: hosts.length, success: successCount, failed: hosts.length - successCount, results });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 从资产清单选择主机 ============
router.get('/assets/hosts', opsMiddleware, (req, res) => {
  try {
    const { category, status, search } = req.query;
    // 查询有 primary_ip 的服务器资产
    let where = ["a.primary_ip IS NOT NULL AND a.primary_ip != ''"];
    let params = [];
    if (category) { where.push('c.name = ?'); params.push(category); }
    if (status) { where.push('s.name = ?'); params.push(status); }
    if (search) { where.push('(a.name LIKE ? OR a.hostname LIKE ? OR a.primary_ip LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    
    const rows = global.db.exec(`
      SELECT a.id, a.asset_code, a.name, a.hostname, a.primary_ip, a.management_ip, c.name as category, s.name as status
      FROM assets a
      LEFT JOIN asset_category c ON a.category_id = c.id
      LEFT JOIN asset_status s ON a.status_id = s.id
      WHERE ${where.join(' AND ')}
      ORDER BY a.created_at DESC
      LIMIT 200
    `, params);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 预设脚本库 CRUD ============
router.get('/scripts', opsMiddleware, (req, res) => {
  try {
    ensureScriptsTable();
    const rows = global.db.exec(`SELECT * FROM preset_scripts ORDER BY created_at DESC`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ============ 作业历史记录 ============
router.get('/history', opsMiddleware, (req, res) => {
  try {
    ensureTable();
    const { page = 1, limit = 50 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const rows = global.db.exec(`SELECT * FROM job_executions ORDER BY created_at DESC LIMIT ? OFFSET ?`, [parseInt(limit), offset]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o; });
    const total = global.db.exec(`SELECT COUNT(*) FROM job_executions`)[0]?.values[0]?.[0] || 0;
    res.json({ success: true, data, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

module.exports = router;
