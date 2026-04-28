const express = require('express');
const path = require('path');
const router = express.Router();
const { opsMiddleware } = require('../middleware/auth');

// 数据库持久化函数
function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS service_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
    category TEXT, owner_team TEXT, request_template TEXT,
    approval_required INTEGER DEFAULT 1, enabled INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch(e) { console.error("[catalog.js] Error:", e.message); }

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS service_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, catalog_id INTEGER,
    requester TEXT, status TEXT DEFAULT 'pending', variables TEXT,
    approver TEXT, approved_at TEXT, completed_at TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch(e) { console.error("[catalog.js] Error:", e.message); }

router.get('/', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM service_catalog WHERE enabled=1 ORDER BY name`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/requests', (req, res) => {
  try {
    const { catalog_id, variables } = req.body;
    if (!catalog_id) return res.status(400).json({ error: 'catalog_id required' });
    global.db.run(`INSERT INTO service_requests (catalog_id, requester, variables, created_at) VALUES (?, ?, ?, ?)`,
      [catalog_id, req.user?.username || 'anonymous', JSON.stringify(variables||{}), new Date().toISOString()]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/requests', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM service_requests WHERE requester = ? ORDER BY created_at DESC`,
      [req.user?.username || '']);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/requests/:id/approve', opsMiddleware, (req, res) => {
  try {
    global.db.run(`UPDATE service_requests SET status='approved', approver=?, approved_at=? WHERE id=?`,
      [req.user.username, new Date().toISOString(), req.params.id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/requests/:id/reject', opsMiddleware, (req, res) => {
  try {
    global.db.run(`UPDATE service_requests SET status='rejected' WHERE id=?`, [req.params.id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
