const express = require('express');
const path = require('path');
const router = express.Router();
const { opsMiddleware, authMiddleware } = require('../middleware/auth');

// 数据库持久化函数
function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS service_topology (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_type TEXT, source_id INTEGER, target_type TEXT, target_id INTEGER,
    relation_type TEXT, description TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch(e) { console.error("[topology.js] Error:", e.message); }

router.get('/', authMiddleware, (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM service_topology ORDER BY id ASC`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { 
    console.error('[TOPOLOGY] Query error:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' }); 
  }
});

router.post('/', opsMiddleware, (req, res) => {
  try {
    const { source_type, source_id, target_type, target_id, relation_type, description } = req.body;
    if (!source_type || !source_id || !target_type || !target_id) return res.status(400).json({ error: 'missing required fields' });
    global.db.run(`INSERT INTO service_topology (source_type, source_id, target_type, target_id, relation_type, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [source_type, source_id, target_type, target_id, relation_type||'', description||'', new Date().toISOString()]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', opsMiddleware, (req, res) => {
  try {
    global.db.run(`DELETE FROM service_topology WHERE id = ?`, [req.params.id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/impact/:assetId', (req, res) => {
  try {
    const { assetId } = req.params;
    const rows = global.db.exec(`SELECT * FROM service_topology WHERE source_id = ? OR target_id = ?`, [assetId, assetId]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
