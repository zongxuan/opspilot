const express = require('express');
const router = express.Router();
const path = require('path');

function saveDatabase() {
  const data = global.db.export();
  require('fs').writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

// 飞书机器人回调
// 注意：此端点为飞书服务器回调，需要在飞书后台配置IP白名单
router.post('/webhook', (req, res) => {
  // 飞书事件回调格式
  const { event, bot } = req.body;
  if (!event) return res.status(200).json({}); // 飞书要求200

  const { message } = event;
  if (message && message.content) {
    try {
      const content = JSON.parse(message.content);
      const { text, type } = content;

      if (text && text.startsWith('/')) {
        const [cmd, ...args] = text.slice(1).split(' ');
        handleCommand(cmd, args, req.body, res);
        return;
      }
    } catch(e) { console.error("[chatops.js] Error:", e.message); }
  }

  res.status(200).json({});
});

async function handleCommand(cmd, args, req, res) {
  let reply = '';
  try {
    switch(cmd) {
      case 'stats':
        const rows = global.db.exec(`SELECT COUNT(*) FROM assets; SELECT COUNT(*) FROM alerts WHERE status='firing'; SELECT COUNT(*) FROM work_orders WHERE status='open'`);
        reply = `📊 当前状态\n资产: ${rows[0]?.values[0]?.[0]||0}\n告警: ${rows[1]?.values[0]?.[0]||0}\n工单: ${rows[2]?.values[0]?.[0]||0}`;
        break;
      case 'ack':
        if (args[0]) {
          global.db.run(`UPDATE alerts SET status='acknowledged', acknowledged_at=?, acknowledged_by='chatops' WHERE id=?`,
            [new Date().toISOString(), args[0]]);
          saveDatabase();
          reply = `✅ 告警 #${args[0]} 已确认`;
        } else reply = '用法: /ack <告警ID>';
        break;
      case 'help':
        reply = '可用命令: /stats, /ack <id>, /help';
        break;
      default:
        reply = `未知命令: ${cmd}，输入 /help 查看帮助`;
    }
  } catch(e) {
    reply = '命令执行失败: ' + e.message;
  }

  // 这里应该发送回飞书，实际通过飞书API
  console.log(`[CHATOPS] Reply: ${reply}`);
  res.status(200).json({});
}

module.exports = router;
