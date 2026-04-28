const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'ops.db');

async function main() {
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(DB_PATH));
  
  const errors = [];
  const ok = [];

  function run(sql) {
    try { db.run(sql); return true; } catch(e) { errors.push(sql.substring(0,60) + ': ' + e.message); return false; }
  }

  // 1. Add mac_address column
  if (run('ALTER TABLE assets ADD COLUMN mac_address TEXT')) ok.push('mac_address');

  // 2. Add indexes on assets
  [
    'CREATE INDEX idx_assets_category_id ON assets(category_id)',
    'CREATE INDEX idx_assets_status_id ON assets(status_id)',
    'CREATE INDEX idx_assets_hostname ON assets(hostname)',
    'CREATE INDEX idx_assets_primary_ip ON assets(primary_ip)',
    'CREATE INDEX idx_assets_created_at ON assets(created_at)',
    'CREATE INDEX idx_assets_server_role ON assets(server_role)',
    'CREATE INDEX idx_assets_business_line ON assets(business_line)',
    'CREATE INDEX idx_assets_environment ON assets(environment)',
    'CREATE INDEX idx_assets_os_name ON assets(os_name)',
  ].forEach(sql => { if(run(sql)) ok.push(sql.split(' ')[2]); });

  // 3. Add indexes on work_orders
  [
    'CREATE INDEX idx_work_orders_assignee ON work_orders(assignee)',
    'CREATE INDEX idx_work_orders_creator ON work_orders(creator)',
    'CREATE INDEX idx_work_orders_due_date ON work_orders(due_date)',
  ].forEach(sql => { if(run(sql)) ok.push(sql.split(' ')[2]); });

  // 4. Add indexes on operation_logs
  [
    'CREATE INDEX idx_operation_logs_asset_id ON operation_logs(asset_id)',
    'CREATE INDEX idx_operation_logs_created_at ON operation_logs(created_at)',
    'CREATE INDEX idx_operation_logs_operator ON operation_logs(operator)',
  ].forEach(sql => { if(run(sql)) ok.push(sql.split(' ')[2]); });

  // 5. Add index on workorder_records
  if(run('CREATE INDEX idx_workorder_records_operator ON workorder_records(operator)')) ok.push('idx_workorder_records_operator');

  // Save
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
  console.log('Saved to', DB_PATH, '(' + data.length + ' bytes)');
  console.log('Success:', ok.join(', '));
  if (errors.length) console.log('Errors:', errors);
  
  // Verify
  const db2 = new SQL.Database(fs.readFileSync(DB_PATH));
  const cols = db2.exec('PRAGMA table_info(assets)');
  const mac = cols[0].values.find(r=>r[1]==='mac_address');
  console.log('\nVerification:');
  console.log('mac_address:', mac ? 'EXISTS' : 'MISSING');
  const idx = db2.exec('PRAGMA index_list(assets)');
  console.log('assets indexes:', idx[0] ? idx[0].values.map(r=>r[1]).filter(n=>!n.startsWith('sqlite_')).join(', ') : 'none');
  const woIdx = db2.exec('PRAGMA index_list(work_orders)');
  console.log('work_orders indexes:', woIdx[0] ? woIdx[0].values.map(r=>r[1]).filter(n=>!n.startsWith('sqlite_')).join(', ') : 'none');
  db2.close();
}

main().catch(console.error);
