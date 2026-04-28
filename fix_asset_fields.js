/**
 * 资产字段修复脚本
 * 目标: 清理明显错误的数据
 * 
 * 修复规则:
 * 1. 机房设施(16): 清除 cpu, memory, disk_info (表单无此字段)
 * 2. 终端设备(17): 清除 cpu (数字), 保留 cpu_model, memory, disk_info (表单有)
 */

const initSqlJs = require('./server/node_modules/sql.js');
const fs = require('fs');

async function fix() {
  const buffer = fs.readFileSync('ops.db');
  const db = new initSqlJs().Database(buffer);

  console.log('=== 修复前统计 ===');
  
  // 修复前
  let before = db.exec(`
    SELECT category_id, 
           COUNT(*) as total,
           SUM(CASE WHEN cpu > 0 THEN 1 ELSE 0 END) as with_cpu,
           SUM(CASE WHEN memory > 0 THEN 1 ELSE 0 END) as with_memory
    FROM assets WHERE deleted_at IS NULL GROUP BY category_id
  `);
  
  if (before.length > 0) {
    console.log('分类ID | 总数 | 修复前CPU | 修复前内存');
    before[0].values.forEach(row => {
      console.log(row[0] + ' | ' + row[1] + ' | ' + row[2] + ' | ' + row[3]);
    });
  }

  // 执行修复
  console.log('\n=== 执行修复 ===');
  
  // 修复机房设施(16): 清除 cpu, memory, disk_info
  db.exec(`
    UPDATE assets 
    SET cpu = 0, 
        memory = 0, 
        disk_info = '',
        updated_at = datetime('now')
    WHERE category_id = 16 AND deleted_at IS NULL
  `);
  console.log('已清除 机房设施(16) 的 cpu, memory, disk_info');

  // 修复终端设备(17): 清除 cpu (保留 cpu_model, memory, disk_info)
  db.exec(`
    UPDATE assets 
    SET cpu = 0, 
        updated_at = datetime('now')
    WHERE category_id = 17 AND deleted_at IS NULL
  `);
  console.log('已清除 终端设备(17) 的 cpu (保留 cpu_model, memory, disk_info)');

  console.log('\n=== 修复后统计 ===');
  
  let after = db.exec(`
    SELECT category_id, 
           COUNT(*) as total,
           SUM(CASE WHEN cpu > 0 THEN 1 ELSE 0 END) as with_cpu,
           SUM(CASE WHEN memory > 0 THEN 1 ELSE 0 END) as with_memory
    FROM assets WHERE deleted_at IS NULL GROUP BY category_id
  `);
  
  if (after.length > 0) {
    console.log('分类ID | 总数 | 修复后CPU | 修复后内存');
    after[0].values.forEach(row => {
      console.log(row[0] + ' | ' + row[1] + ' | ' + row[2] + ' | ' + row[3]);
    });
  }

  // 保存
  const data = db.export();
  fs.writeFileSync('ops.db', Buffer.from(data));
  console.log('\n已保存到 ops.db');
  
  db.close();
}

fix().catch(console.error);
