/**
 * 快速添加索引脚本
 */
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'ops.db');

async function addIndexes() {
  const SQL = await initSqlJs();
  const buffer = fs.readFileSync(DB_PATH);
  const db = new SQL.Database(buffer);
  
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status)',
    'CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity)',
    'CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_work_orders_status ON work_orders(status)',
    'CREATE INDEX IF NOT EXISTS idx_work_orders_assignee ON work_orders(assignee)',
    'CREATE INDEX IF NOT EXISTS idx_work_orders_created_at ON work_orders(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_assets_category_id ON assets(category_id)',
    'CREATE INDEX IF NOT EXISTS idx_assets_status_id ON assets(status_id)',
    'CREATE INDEX IF NOT EXISTS idx_assets_hostname ON assets(hostname)',
    'CREATE INDEX IF NOT EXISTS idx_assets_primary_ip ON assets(primary_ip)',
    'CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_notification_logs_created_at ON notification_logs(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_change_calendar_planned_date ON change_calendar(planned_date)',
    'CREATE INDEX IF NOT EXISTS idx_change_calendar_status ON change_calendar(status)',
    'CREATE INDEX IF NOT EXISTS idx_ssl_certs_valid_to ON ssl_certificates(valid_to)'
  ];
  
  let created = 0;
  for (const sql of indexes) {
    try {
      db.run(sql);
      created++;
      console.log(`✅ ${sql.match(/idx_\w+/)[0]}`);
    } catch (e) {
      console.log(`⚠️  ${sql.match(/idx_\w+/)[0]}: ${e.message}`);
    }
  }
  
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
  console.log(`\n✅ Created ${created} indexes, database saved`);
  
  db.close();
}

addIndexes().catch(console.error);
