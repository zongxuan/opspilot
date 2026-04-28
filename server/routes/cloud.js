const express = require('express');
const router = express.Router();
const { opsMiddleware, authMiddleware } = require('../middleware/auth');
const crypto = require('crypto');
const path = require('path');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

// 同步状态记录表（如果不存在）
try {
  if (global.db) global.db.exec(`CREATE TABLE IF NOT EXISTS cloud_sync_log (id INTEGER PRIMARY KEY, provider TEXT, synced_at TEXT, assets_added INTEGER, status TEXT)`);
} catch(e) { console.error("[cloud.js] Error:", e.message); }

router.post('/sync', opsMiddleware, async (req, res) => {
  try {
    const { provider } = req.body; // aliyun/aws
    let added = 0;

    if (provider === 'aliyun') {
      // 模拟Aliyun ECS同步（实际需要 aliyun-openapi-sdk）
      // 这里用模拟数据演示
      console.log('[Cloud] Aliyun sync triggered');
      added = 0; // 真实环境调用SDK获取实例列表
    }

    global.db.run(`INSERT INTO cloud_sync_log (provider, synced_at, assets_added, status) VALUES (?, ?, ?, 'success')`,
      [provider, new Date().toISOString(), added]);
    saveDatabase();
    res.json({ success: true, provider, added, synced_at: new Date().toISOString() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/status', authMiddleware, (req, res) => {
  try {
    const rows = global.db.exec(`SELECT * FROM cloud_sync_log ORDER BY synced_at DESC LIMIT 10`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
    });
    res.json({ success: true, data });
  } catch (err) { 
    console.error('[CLOUD] Query error:', err.message);
    res.status(500).json({ success: false, error: 'Internal server error' }); 
  }
});

router.get('/providers', authMiddleware, (req, res) => {
  res.json({ success: true, data: ['aliyun', 'aws', 'huawei', 'tencent'] });
});

module.exports = router;
