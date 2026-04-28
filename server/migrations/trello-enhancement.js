/**
 * Trello Integration Enhancement Migration
 * 
 * Adds:
 * - workorder_subtasks table for workorder subtasks
 * - Enhanced sync for checklist ↔ subtask bidirectional sync
 * - Trello board checklist sync
 */

const migrations = {
  // 1. Workorder subtasks table
  createSubtasksTable: `
    CREATE TABLE IF NOT EXISTS workorder_subtasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workorder_id INTEGER NOT NULL,
      trello_checklist_id TEXT,
      trello_checkitem_id TEXT,
      title TEXT NOT NULL,
      completed INTEGER DEFAULT 0,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (workorder_id) REFERENCES work_orders(id)
    );
  `,
  
  // 2. Subtask sync log
  createSubtaskSyncLog: `
    CREATE TABLE IF NOT EXISTS subtask_sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subtask_id INTEGER NOT NULL,
      direction TEXT NOT NULL,
      trello_action TEXT,
      status TEXT,
      error TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `,
  
  // 3. Board checklist cache
  createChecklistCache: `
    CREATE TABLE IF NOT EXISTS trello_checklist_cache (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL,
      name TEXT,
      position REAL,
      synced_at TEXT
    );
  `,
  
  // 4. Workorder timeout alerts
  createTimeoutAlertsTable: `
    CREATE TABLE IF NOT EXISTS workorder_timeout_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workorder_id INTEGER NOT NULL,
      alert_type TEXT NOT NULL,
      threshold_hours INTEGER NOT NULL,
      triggered_at TEXT DEFAULT CURRENT_TIMESTAMP,
      acknowledged INTEGER DEFAULT 0,
      acknowledged_by TEXT,
      acknowledged_at TEXT,
      FOREIGN KEY (workorder_id) REFERENCES work_orders(id)
    );
  `,
  
  // 5. Add visibility column to workorder_records
  addVisibilityToRecords: `
    ALTER TABLE workorder_records ADD COLUMN visibility TEXT DEFAULT 'public';
  `
};

const indexes = [
  'CREATE INDEX IF NOT EXISTS idx_subtasks_workorder ON workorder_subtasks(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_subtasks_trello ON workorder_subtasks(trello_checkitem_id)',
  'CREATE INDEX IF NOT EXISTS idx_subtask_sync ON subtask_sync_log(subtask_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_checklist_cache_card ON trello_checklist_cache(card_id)',
  'CREATE INDEX IF NOT EXISTS idx_timeout_alerts_workorder ON workorder_timeout_alerts(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_timeout_alerts_triggered ON workorder_timeout_alerts(triggered_at)'
];

/**
 * Run enhancement migrations
 */
function runEnhancementMigrations(db) {
  console.log('[Trello] Running enhancement migrations...');
  
  // Run each migration
  for (const [name, sql] of Object.entries(migrations)) {
    try {
      const statements = sql.split(';').filter(s => s.trim());
      for (const stmt of statements) {
        if (stmt.trim()) {
          db.run(stmt);
        }
      }
      console.log(`[Trello] ✓ ${name}`);
    } catch (error) {
      if (error.message.includes('duplicate column') || error.message.includes('already exists')) {
        console.log(`[Trello] ⚠ ${name}: already exists`);
      } else {
        console.error(`[Trello] ✗ ${name}:`, error.message);
      }
    }
  }
  
  // Create indexes
  for (const idx of indexes) {
    try {
      db.run(idx);
    } catch (e) {
      // Index may already exist
    }
  }
  
  console.log('[Trello] Enhancement migrations complete');
  return true;
}

module.exports = {
  migrations,
  indexes,
  runEnhancementMigrations
};