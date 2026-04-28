/**
 * 数据库工具模块
 * 统一数据库操作和持久化
 */
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'ops.db');

// 异步保存数据库
async function saveDatabaseAsync() {
  try {
    const data = global.db.export();
    await fs.promises.writeFile(DB_PATH, Buffer.from(data));
    return true;
  } catch (err) {
    console.error('[DB] Save error:', err.message);
    return false;
  }
}

// 同步保存数据库（保留兼容）
function saveDatabase() {
  try {
    const data = global.db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
    return true;
  } catch (err) {
    console.error('[DB] Save error:', err.message);
    return false;
  }
}

// 统一响应格式
function successResponse(res, data, message = 'OK') {
  res.json({ success: true, data, message });
}

function errorResponse(res, status, message) {
  res.status(status).json({ success: false, error: message });
}

// SQL参数转义（防注入）
function escapeSql(str) {
  if (str == null) return '';
  return String(str).replace(/'/g, "''");
}

module.exports = {
  saveDatabase,
  saveDatabaseAsync,
  successResponse,
  errorResponse,
  escapeSql,
  DB_PATH
};
