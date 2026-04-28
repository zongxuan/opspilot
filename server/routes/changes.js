const express = require('express');
const router = express.Router();
const { opsMiddleware } = require('../middleware/auth');
const path = require('path');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS change_calendar (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT,
    change_type TEXT, environment TEXT, planned_date TEXT, duration_minutes INTEGER,
    status TEXT DEFAULT 'planned', risk_level TEXT, rollback_plan TEXT,
    created_by TEXT, created_at TEXT DEFAULT (datetime('now')))`);
} catch(e) { console.error("[changes.js] Error:", e.message); }

router.get('/', (req, res) => {
  try {
    const { month } = req.query; // YYYY-MM
    let sql = `SELECT * FROM change_calendar`;
    const params = [];
    if (month) {
      // 参数校验：必须是 YYYY-MM 格式
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return res.status(400).json({ success: false, error: 'Invalid month format. Use YYYY-MM' });
      }
      sql += ` WHERE strftime('%Y-%m', planned_date) = ?`;
      params.push(month);
    }
    sql += ` ORDER BY planned_date ASC`;
    const rows = global.db.exec(sql, params);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    res.json({ success: true, data });
  } catch (err) { 
    console.error('[CHANGES] Query error:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' }); 
  }
});

router.post('/', opsMiddleware, (req, res) => {
  try {
    const { title, description, change_type, environment, planned_date, duration_minutes, risk_level, rollback_plan } = req.body;
    if (!title || !planned_date) return res.status(400).json({ error: 'title and planned_date required' });
    global.db.run(`INSERT INTO change_calendar (title, description, change_type, environment, planned_date, duration_minutes, risk_level, rollback_plan, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [title, description||'', change_type||'maintenance', environment||'production', planned_date, duration_minutes||60, risk_level||'medium', rollback_plan||'', req.user.username, new Date().toISOString()]);
    saveDatabase();
    res.json({ success: true, id: global.db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', opsMiddleware, (req, res) => {
  try {
    global.db.run(`DELETE FROM change_calendar WHERE id = ?`, [req.params.id]);
    saveDatabase();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
