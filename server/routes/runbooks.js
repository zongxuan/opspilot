const express = require('express');
const router = express.Router();
const { opsMiddleware } = require('../middleware/auth');
const path = require('path');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS alert_runbooks (id INTEGER PRIMARY KEY, alert_name TEXT, severity TEXT, title TEXT NOT NULL, procedure TEXT, sop_url TEXT, auto_execute INTEGER DEFAULT 0, created_at TEXT)`);
} catch(e) { console.error("[runbooks.js] Error:", e.message); }

router.get('/', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM alert_runbooks ORDER BY created_at DESC`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', opsMiddleware, (req, res) => {
  try {
    const { alert_name, severity, title, procedure, sop_url, auto_execute } = req.body;
    if (!title) return res.status(400).json({ error: 'title required' });
    global.db.run(`INSERT INTO alert_runbooks (alert_name, severity, title, procedure, sop_url, auto_execute, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [alert_name||'', severity||'', title, procedure||'', sop_url||'', auto_execute?1:0, new Date().toISOString()]);
    saveDatabase();
    const id = global.db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0];
    res.json({ success: true, id });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/match/:alertName', (req, res) => {
  try {
    const { alertName } = req.params;
    const rows = global.db.exec(`SELECT * FROM alert_runbooks WHERE alert_name = ? OR alert_name = '*' ORDER BY severity DESC LIMIT 5`, [alertName]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM alert_runbooks WHERE id = ?`, [req.params.id]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    res.json({ success: true, data: data[0] || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
