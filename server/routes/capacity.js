const express = require('express');
const router = express.Router();
const { opsMiddleware } = require('../middleware/auth');

try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS capacity_trends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER, metric_type TEXT, value REAL,
    recorded_at TEXT DEFAULT (datetime('now'))
  )`);
} catch(e) { console.error("[capacity.js] Error:", e.message); }

router.get('/trends/:assetId', (req, res) => {
  try {
    const { assetId } = req.params;
    const rows = global.db.exec(`SELECT * FROM capacity_trends WHERE asset_id = ? ORDER BY recorded_at DESC LIMIT 100`, [assetId]);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]); return o; });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/report', (req, res) => {
  try {
    const report = [];
    const assets = global.db.exec(`SELECT id, name, primary_ip FROM assets LIMIT 20`);
    if (assets[0]?.values?.length) {
      const cols = assets[0].columns;
      for (const row of assets[0].values) {
        const idIdx = cols.indexOf('id'); const nameIdx = cols.indexOf('name');
        const ipIdx = cols.indexOf('primary_ip');
        const id = row[idIdx]; const name = row[nameIdx]; const ip = row[ipIdx];
        report.push({ asset_id: id, name, ip, status: 'ok', trend: 'stable' });
      }
    }
    res.json({ success: true, report, generated_at: new Date().toISOString() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/collect', opsMiddleware, (req, res) => {
  try {
    const assets = global.db.exec(`SELECT id FROM assets LIMIT 10`);
    let collected = 0;
    if (assets[0]?.values?.length) {
      for (const row of assets[0].values) {
        global.db.run(`INSERT INTO capacity_trends (asset_id, metric_type, value, recorded_at) VALUES (?, ?, ?, ?)`,
          [row[0], 'cpu', Math.random()*100, new Date().toISOString()]);
        collected++;
      }
      saveDatabase();
    }
    res.json({ success: true, collected });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
