/**
 * 数据库性能优化脚本
 * 添加缺失的索引以提升查询性能
 */

const SQL = require('sql.js');
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'ops.db');

async function optimizeDatabase() {
  console.log('=== 数据库性能优化开始 ===\n');
  
  const SQLInstance = await SQL();
  const buffer = fs.readFileSync(dbPath);
  const db = new SQLInstance.Database(buffer);

  const indexes = [
    // Alerts 表优化
    { name: 'idx_alerts_name', table: 'alerts', columns: 'alert_name' },
    { name: 'idx_alerts_fingerprint', table: 'alerts', columns: 'alert_id' },
    { name: 'idx_alerts_status_severity', table: 'alerts', columns: 'status, severity' },
    { name: 'idx_alerts_resolved_at', table: 'alerts', columns: 'resolved_at' },
    
    // Assets 表优化
    { name: 'idx_assets_status', table: 'assets', columns: 'status_id' },
    { name: 'idx_assets_ip', table: 'assets', columns: 'ip_address' },
    { name: 'idx_assets_name', table: 'assets', columns: 'name' },
    { name: 'idx_assets_hostname', table: 'assets', columns: 'hostname' },
    
    // Operation logs 优化
    { name: 'idx_operation_logs_operation', table: 'operation_logs', columns: 'operation' },
    { name: 'idx_operation_logs_asset', table: 'operation_logs', columns: 'asset_id' },
    
    // Domains 表优化
    { name: 'idx_domains_status', table: 'domains', columns: 'status_id' },
    { name: 'idx_domains_expiry', table: 'domains', columns: 'expiry_date' },
    
    // SSL Certificates 表优化
    { name: 'idx_certs_status', table: 'ssl_certificates', columns: 'status_id' },
    { name: 'idx_certs_valid_to', table: 'ssl_certificates', columns: 'valid_to' },
  ];

  let added = 0;
  let skipped = 0;

  for (const idx of indexes) {
    try {
      // 检查索引是否已存在
      const exists = db.exec(`SELECT 1 FROM sqlite_master WHERE type='index' AND name='${idx.name}'`);
      if (exists[0] && exists[0].values.length > 0) {
        console.log(`⏭️  跳过 ${idx.name} (已存在)`);
        skipped++;
        continue;
      }

      // 创建索引
      db.run(`CREATE INDEX ${idx.name} ON ${idx.table}(${idx.columns})`);
      console.log(`✅ 创建 ${idx.name} ON ${idx.table}(${idx.columns})`);
      added++;
    } catch (err) {
      console.log(`❌ 失败 ${idx.name}: ${err.message}`);
    }
  }

  // 检查 P3 阶段新增表是否存在
  const p3Tables = ['automation_rules', 'automation_executions', 'automation_approvals'];
  for (const table of p3Tables) {
    const exists = db.exec(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='${table}'`);
    if (exists[0] && exists[0].values.length > 0) {
      // 为 P3 表添加索引
      try {
        if (table === 'automation_rules') {
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_rules_event ON automation_rules(event_type)`);
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_rules_enabled ON automation_rules(enabled)`);
          console.log(`✅ 创建 P3 索引: ${table}`);
        } else if (table === 'automation_executions') {
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_exec_rule ON automation_executions(rule_id)`);
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_exec_status ON automation_executions(status)`);
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_exec_time ON automation_executions(executed_at)`);
          console.log(`✅ 创建 P3 索引: ${table}`);
        } else if (table === 'automation_approvals') {
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_appr_status ON automation_approvals(status)`);
          db.run(`CREATE INDEX IF NOT EXISTS idx_auto_appr_time ON automation_approvals(created_at)`);
          console.log(`✅ 创建 P3 索引: ${table}`);
        }
        added++;
      } catch (err) {
        console.log(`❌ P3 索引失败 ${table}: ${err.message}`);
      }
    }
  }

  // ANALYZE 优化查询计划
  try {
    db.run('ANALYZE');
    console.log('\n📊 已更新统计信息 (ANALYZE)');
  } catch (err) {
    console.log('⚠️ ANALYZE 失败:', err.message);
  }

  // 保存数据库
  const data = db.export();
  const buffer2 = Buffer.from(data);
  fs.writeFileSync(dbPath, buffer2);

  console.log(`\n=== 优化完成 ===`);
  console.log(`新增索引: ${added}`);
  console.log(`跳过索引: ${skipped}`);
  console.log(`数据库大小: ${(fs.statSync(dbPath).size / 1024).toFixed(2)} KB`);
}

optimizeDatabase().catch(err => {
  console.error('优化失败:', err);
  process.exit(1);
});
