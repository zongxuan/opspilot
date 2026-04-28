/**
 * P0 阶段迁移脚本：建立反馈闭环
 * 运行方式：node server/migrations/p0-feedback-loop.js
 */

const fs = require('fs');
const path = require('path');

// 动态导入 sql.js
async function runMigration() {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();

  const dbPath = path.join(__dirname, '..', 'ops.db');
  const dbBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  const db = new SQL.Database(dbBuffer);

  console.log('🔄 Running P0 migration: Feedback Loop...\n');

  // ========== 1. 告警表增强 ==========
  console.log('📦 [1/4] Enhancing alerts table...');

  const alertColumns = [
    { name: 'acknowledged_at', type: 'DATETIME', default: null },
    { name: 'resolved_at', type: 'DATETIME', default: null },
    { name: 'mttr_seconds', type: 'INTEGER', default: null },
    { name: 'escalated', type: 'BOOLEAN', default: 0 },
    { name: 'escalation_level', type: 'INTEGER', default: 0 },
    { name: 'acknowledged_by', type: 'TEXT', default: null },
    { name: 'resolved_by', type: 'TEXT', default: null },
    { name: 'resolution_note', type: 'TEXT', default: null },
  ];

  alertColumns.forEach(col => {
    try {
      db.run(`ALTER TABLE alerts ADD COLUMN ${col.name} ${col.type} DEFAULT ${col.default === null ? 'NULL' : col.default}`);
      console.log(`   ✅ Added column: alerts.${col.name}`);
    } catch (e) {
      if (e.message.includes('duplicate column')) {
        console.log(`   ⏭️  Column exists: alerts.${col.name}`);
      } else {
        console.log(`   ⚠️  Error adding alerts.${col.name}: ${e.message}`);
      }
    }
  });

  // ========== 2. 工单表增强 ==========
  console.log('\n📦 [2/4] Enhancing workorders table...');

  const workorderColumns = [
    { name: 'sla_due_at', type: 'DATETIME', default: null },
    { name: 'sla_breached', type: 'BOOLEAN', default: 0 },
    { name: 'first_response_at', type: 'DATETIME', default: null },
    { name: 'resolution_hours', type: 'DECIMAL(10,2)', default: null },
    { name: 'first_responded_by', type: 'TEXT', default: null },
  ];

  workorderColumns.forEach(col => {
    try {
      db.run(`ALTER TABLE workorders ADD COLUMN ${col.name} ${col.type} DEFAULT ${col.default === null ? 'NULL' : col.default}`);
      console.log(`   ✅ Added column: workorders.${col.name}`);
    } catch (e) {
      if (e.message.includes('duplicate column')) {
        console.log(`   ⏭️  Column exists: workorders.${col.name}`);
      } else {
        console.log(`   ⚠️  Error adding workorders.${col.name}: ${e.message}`);
      }
    }
  });

  // ========== 3. 新增告警历史聚合表 ==========
  console.log('\n📦 [3/4] Creating alert_history_hourly table...');

  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS alert_history_hourly (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hour DATETIME NOT NULL,
        alert_count INTEGER DEFAULT 0,
        p1_count INTEGER DEFAULT 0,
        p2_count INTEGER DEFAULT 0,
        p3_count INTEGER DEFAULT 0,
        avg_mttr_seconds INTEGER,
        acknowledged_count INTEGER DEFAULT 0,
        resolved_count INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(hour)
      )
    `);
    console.log('   ✅ Created table: alert_history_hourly');

    // 创建索引
    db.run(`CREATE INDEX IF NOT EXISTS idx_alert_history_hour ON alert_history_hourly(hour)`);
    console.log('   ✅ Created index: idx_alert_history_hour');
  } catch (e) {
    console.log(`   ⚠️  Error: ${e.message}`);
  }

  // ========== 4. 新增 SLA 配置表 ==========
  console.log('\n📦 [4/4] Creating sla_configs table...');

  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS sla_configs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        service_name TEXT,
        metric_type TEXT NOT NULL,
        target_value DECIMAL(10,2) NOT NULL,
        warning_threshold DECIMAL(10,2),
        critical_threshold DECIMAL(10,2),
        measurement_period TEXT DEFAULT 'monthly',
        enabled BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('   ✅ Created table: sla_configs');

    // 插入默认 SLA 配置
    const defaultSLAs = [
      ['核心服务可用性', 'core-services', 'availability', 99.9, 99.5, 99.0, 'monthly'],
      ['告警响应时间', 'alerts', 'response_time_minutes', 15, 30, 60, 'daily'],
      ['P1故障修复时间', 'incidents', 'mttr_minutes', 60, 120, 240, 'daily'],
      ['工单按时完成率', 'workorders', 'completion_rate', 95, 90, 80, 'monthly'],
    ];

    const insertSLA = db.prepare(`
      INSERT OR IGNORE INTO sla_configs (name, service_name, metric_type, target_value, warning_threshold, critical_threshold, measurement_period)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    defaultSLAs.forEach(sla => {
      try {
        insertSLA.run(sla);
        console.log(`   ✅ Inserted SLA: ${sla[0]}`);
      } catch (e) {
        // Ignore duplicates
      }
    });
  } catch (e) {
    console.log(`   ⚠️  Error: ${e.message}`);
  }

  // ========== 保存数据库 ==========
  console.log('\n💾 Saving database...');
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(dbPath, buffer);

  // ========== 验证 ==========
  console.log('\n📊 Verification:');

  try {
    const alertCols = db.exec("PRAGMA table_info(alerts)");
    const alertColNames = alertCols[0]?.values?.map(v => v[1]) || [];
    console.log(`   alerts columns: ${alertColNames.length} total`);
    console.log(`   → New fields present: ${['acknowledged_at', 'resolved_at', 'mttr_seconds'].filter(c => alertColNames.includes(c)).join(', ')}`);
  } catch (e) {}

  try {
    const woCols = db.exec("PRAGMA table_info(workorders)");
    const woColNames = woCols[0]?.values?.map(v => v[1]) || [];
    console.log(`   workorders columns: ${woColNames.length} total`);
    console.log(`   → New fields present: ${['sla_due_at', 'sla_breached', 'first_response_at'].filter(c => woColNames.includes(c)).join(', ')}`);
  } catch (e) {}

  try {
    const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('alert_history_hourly', 'sla_configs')");
    console.log(`   new tables: ${tables[0]?.values?.map(v => v[0]).join(', ') || 'none'}`);
  } catch (e) {}

  console.log('\n✅ P0 Migration completed successfully!');

  db.close();
}

runMigration().catch(err => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
