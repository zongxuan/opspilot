const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { opsMiddleware } = require('../middleware/auth');

// ============ 数据库备份（V-22）============
router.get('/db', opsMiddleware, (req, res) => {
  try {
    const dbPath = path.join(__dirname, '..', 'ops.db');
    const data = fs.readFileSync(dbPath);
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    res.setHeader('Content-Disposition', `attachment; filename=ops-backup-${ts}.db`);
    res.setHeader('Content-Length', data.length);
    res.send(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
