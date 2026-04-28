/**
 * Trello Integration Database Migration
 * 
 * Tables:
 * - Extend work_orders with Trello fields
 * - sync_queue for reliable sync
 * - sync_logs for audit trail
 * - trello_mappings for board configuration
 * - trello_webhooks for webhook registry
 * - trello_member_mapping for member mapping
 */

const migrations = {
  // 1. Extend work_orders table
  extendWorkOrders: `
    ALTER TABLE work_orders ADD COLUMN trello_card_id TEXT;
    ALTER TABLE work_orders ADD COLUMN trello_board_id TEXT;
    ALTER TABLE work_orders ADD COLUMN trello_list_id TEXT;
    ALTER TABLE work_orders ADD COLUMN trello_url TEXT;
    ALTER TABLE work_orders ADD COLUMN sync_status TEXT DEFAULT 'pending';
    ALTER TABLE work_orders ADD COLUMN sync_version INTEGER DEFAULT 1;
    ALTER TABLE work_orders ADD COLUMN last_sync_at TEXT;
    ALTER TABLE work_orders ADD COLUMN conflict_data TEXT;
  `,
  
  // 2. Sync queue table
  createSyncQueue: `
    CREATE TABLE IF NOT EXISTS sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      operation TEXT NOT NULL,
      payload TEXT,
      retry_count INTEGER DEFAULT 0,
      max_retries INTEGER DEFAULT 3,
      status TEXT DEFAULT 'pending',
      error_message TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      processed_at TEXT
    );
  `,
  
  // 3. Sync logs table
  createSyncLogs: `
    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      direction TEXT NOT NULL,
      operation TEXT NOT NULL,
      status TEXT NOT NULL,
      request_payload TEXT,
      response_payload TEXT,
      error_message TEXT,
      duration_ms INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `,
  
  // 4. Trello mappings table
  createTrelloMappings: `
    CREATE TABLE IF NOT EXISTS trello_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      local_type TEXT NOT NULL UNIQUE,
      trello_board_id TEXT NOT NULL,
      trello_list_mapping TEXT NOT NULL,
      priority_label_mapping TEXT,
      type_label_mapping TEXT,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT
    );
  `,
  
  // 5. Trello webhooks table
  createTrelloWebhooks: `
    CREATE TABLE IF NOT EXISTS trello_webhooks (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      callback_url TEXT NOT NULL,
      description TEXT,
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `,
  
  // 6. Trello member mapping
  createTrelloMemberMapping: `
    CREATE TABLE IF NOT EXISTS trello_member_mapping (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trello_member_id TEXT NOT NULL UNIQUE,
      trello_username TEXT,
      trello_fullname TEXT,
      local_username TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `
};

// Indexes
const indexes = [
  'CREATE INDEX IF NOT EXISTS idx_sync_queue_status ON sync_queue(status, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_sync_logs_entity ON sync_logs(entity_type, entity_id)',
  'CREATE INDEX IF NOT EXISTS idx_workorders_trello ON work_orders(trello_card_id)',
  'CREATE INDEX IF NOT EXISTS idx_workorders_sync_status ON work_orders(sync_status)'
];

/**
 * Run all migrations
 */
function runMigrations(db) {
  console.log('[Trello] Running database migrations...');
  
  // Check if migrations already run
  const tableCheck = db.exec(`
    SELECT name FROM sqlite_master 
    WHERE type='table' AND name='sync_queue'
  `);
  
  if (tableCheck.length > 0 && tableCheck[0].values.length > 0) {
    console.log('[Trello] Migrations already applied');
    return false;
  }
  
  // Run each migration
  for (const [name, sql] of Object.entries(migrations)) {
    try {
      // Split by semicolon for multiple statements
      const statements = sql.split(';').filter(s => s.trim());
      for (const stmt of statements) {
        if (stmt.trim()) {
          db.run(stmt);
        }
      }
      console.log(`[Trello] ✓ ${name}`);
    } catch (error) {
      // ALTER TABLE may fail if column exists - that's OK
      if (error.message.includes('duplicate column')) {
        console.log(`[Trello] ⚠ ${name}: columns already exist`);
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
  
  console.log('[Trello] Migrations complete');
  return true;
}

/**
 * Insert default configuration
 */
function insertDefaults(db) {
  // Check if defaults already exist
  const existing = db.exec(`SELECT COUNT(*) FROM trello_mappings`);
  if (existing.length > 0 && existing[0].values[0][0] > 0) {
    return;
  }
  
  console.log('[Trello] Inserting default mappings...');
  
  // Default board mappings (will need to be configured with actual IDs)
  const defaults = [
    {
      local_type: 'incident',
      trello_board_id: '',
      trello_list_mapping: JSON.stringify({
        pending: '',
        assigned: '',
        processing: '',
        pending_verify: '',
        resolved: ''
      }),
      priority_label_mapping: JSON.stringify({
        urgent: '',
        high: '',
        medium: '',
        low: ''
      })
    },
    {
      local_type: 'change',
      trello_board_id: '',
      trello_list_mapping: JSON.stringify({
        pending: '',
        assigned: '',
        processing: '',
        pending_verify: '',
        resolved: ''
      }),
      priority_label_mapping: JSON.stringify({
        urgent: '',
        high: '',
        medium: '',
        low: ''
      })
    },
    {
      local_type: 'access',
      trello_board_id: '',
      trello_list_mapping: JSON.stringify({
        pending: '',
        assigned: '',
        processing: '',
        pending_verify: '',
        resolved: ''
      }),
      priority_label_mapping: JSON.stringify({
        urgent: '',
        high: '',
        medium: '',
        low: ''
      })
    }
  ];
  
  for (const def of defaults) {
    db.run(`
      INSERT INTO trello_mappings (local_type, trello_board_id, trello_list_mapping, priority_label_mapping)
      VALUES (?, ?, ?, ?)
    `, [def.local_type, def.trello_board_id, def.trello_list_mapping, def.priority_label_mapping]);
  }
  
  console.log('[Trello] Default mappings inserted');
}

module.exports = {
  migrations,
  indexes,
  runMigrations,
  insertDefaults
};
