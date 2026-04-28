const express = require('express');
const router = express.Router();
const { opsMiddleware } = require('../middleware/auth');

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS postmortems (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workorder_id INTEGER, alert_id INTEGER, title TEXT NOT NULL, summary TEXT,
    timeline TEXT, root_cause TEXT, impact TEXT, action_items TEXT,
    status TEXT DEFAULT 'draft', created_by TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch(e) { console.error("[postmortems.js] Error:", e.message); }

router.get('/', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM postmortems ORDER BY created_at DESC LIMIT 100`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM postmortems WHERE id = ?`, [req.params.id]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data: data[0] || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', opsMiddleware, (req, res) => {
  try {
    const { workorder_id, alert_id, title, summary, timeline, root_cause, impact, action_items } = req.body;
    if (!title) return res.status(400).json({ error: 'title required' });
    global.db.run(`INSERT INTO postmortems (workorder_id, alert_id, title, summary, timeline, root_cause, impact, action_items, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [workorder_id||null, alert_id||null, title, summary||'', JSON.stringify(timeline||[]), root_cause||'', impact||'', JSON.stringify(action_items||[]), req.user.username, new Date().toISOString()]);
    saveDatabase();
    res.json({ success: true, id: global.db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', opsMiddleware, (req, res) => {
  try {
    const { title, summary, timeline, root_cause, impact, action_items, status } = req.body;
    const { id } = req.params;
    global.db.run(`UPDATE postmortems SET title=?, summary=?, timeline=?, root_cause=?, impact=?, action_items=?, status=? WHERE id=?`,
      [title||'', summary||'', JSON.stringify(timeline||[]), root_cause||'', impact||'', JSON.stringify(action_items||[]), status||'draft', id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id/status', opsMiddleware, (req, res) => {
  try {
    const { status } = req.body;
    const { id } = req.params;
    global.db.run(`UPDATE postmortems SET status=? WHERE id=?`, [status||'draft', id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
