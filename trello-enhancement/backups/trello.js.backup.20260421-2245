/**
 * Trello Webhook Routes
 * 
 * Endpoints:
 * - POST /api/trello/webhook - Receive Trello webhook events
 * - HEAD /api/trello/webhook - Webhook validation (Trello sends HEAD request)
 * - GET /api/trello/status - Sync status
 * - POST /api/trello/sync/:workorderId - Manually trigger sync
 * - POST /api/trello/webhooks/register - Register new webhook
 * - GET /api/trello/webhooks - List registered webhooks
 */

const express = require('express');
const router = express.Router();
const { getTrelloClient } = require('../lib/trello-client');
const { TrelloSyncService } = require('../lib/trello-sync-service');

// Get sync service instance
function getSyncService() {
  if (!global.trelloSyncService) {
    const TrelloClient = require('../lib/trello-client').TrelloClient;
    global.trelloSyncService = new TrelloSyncService({
      trelloClient: getTrelloClient(),
      db: global.db,
      enabled: process.env.TRELLO_ENABLED === 'true',
      boards: loadBoardConfig()
    });
  }
  return global.trelloSyncService;
}

// Load board configuration from database
function loadBoardConfig() {
  if (!global.db) return {};
  
  try {
    const mappings = global.db.exec(`
      SELECT * FROM trello_mappings WHERE enabled = 1
    `)[0]?.values || [];
    
    const config = {};
    for (const [id, localType, boardId, listMapping, priorityLabelMapping] of mappings) {
      config[localType] = {
        boardId,
        listMapping: JSON.parse(listMapping || '{}'),
        priorityLabels: JSON.parse(priorityLabelMapping || '{}')
      };
    }
    
    return config;
  } catch (e) {
    console.warn('[Trello] Failed to load board config:', e.message);
    return {};
  }
}

/**
 * Webhook validation endpoint (Trello sends HEAD request)
 */
router.head('/webhook', (req, res) => {
  res.status(200).send();
});

/**
 * Webhook receiver
 */
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const startTime = Date.now();
  
  try {
    // 1. Verify signature
    const signature = req.headers['x-trello-webhook'];
    const client = getTrelloClient();
    
    if (!client.verifyWebhookSignature(req.body, signature)) {
      console.warn('[Trello] Invalid webhook signature');
      return res.status(401).json({ error: 'Invalid signature' });
    }
    
    // 2. Parse payload
    const payload = JSON.parse(req.body.toString());
    console.log('[Trello] Webhook received:', JSON.stringify(payload.action?.type));
    
    // 3. Process via sync service
    const syncService = getSyncService();
    const result = await syncService.handleTrelloWebhook(payload);
    
    const duration = Date.now() - startTime;
    console.log(`[Trello] Webhook processed in ${duration}ms`);
    
    // 4. Always return 200 (Trello expects quick response)
    res.status(200).json({ received: true, ...result });
  } catch (error) {
    console.error('[Trello] Webhook error:', error);
    res.status(200).json({ received: true, error: error.message }); // Still return 200
  }
});

/**
 * Get sync status
 */
router.get('/status', (req, res) => {
  try {
    const syncService = getSyncService();
    const client = getTrelloClient();
    
    res.json({
      success: true,
      data: {
        ...syncService.getStatus(),
        rateLimiter: client.getRateLimiterStats()
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Manually trigger sync for a workorder
 */
router.post('/sync/:workorderId', async (req, res) => {
  try {
    const { workorderId } = req.params;
    const { force = false } = req.body;
    
    const syncService = getSyncService();
    const result = await syncService.syncToTrello(parseInt(workorderId), force);
    
    res.json({ success: result.success, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Sync all pending workorders
 */
router.post('/sync-all', async (req, res) => {
  try {
    if (!global.db) {
      return res.status(503).json({ error: 'Database not ready' });
    }
    
    // Get all workorders without Trello card
    const workorders = global.db.exec(`
      SELECT id FROM work_orders 
      WHERE trello_card_id IS NULL 
        AND deleted_at IS NULL
      LIMIT 50
    `)[0]?.values || [];
    
    const syncService = getSyncService();
    const results = [];
    
    for (const [id] of workorders) {
      try {
        const result = await syncService.syncToTrello(id);
        results.push({ workorderId: id, ...result });
      } catch (e) {
        results.push({ workorderId: id, success: false, error: e.message });
      }
    }
    
    res.json({
      success: true,
      data: {
        total: workorders.length,
        results
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Register webhook for a board
 */
router.post('/webhooks/register', async (req, res) => {
  try {
    const { boardId, callbackUrl } = req.body;
    
    if (!boardId) {
      return res.status(400).json({ error: 'boardId is required' });
    }
    
    const client = getTrelloClient();
    
    if (!client.isConfigured()) {
      return res.status(400).json({ error: 'Trello not configured' });
    }
    
    // Use provided callback URL or construct from env
    const webhookUrl = callbackUrl || `${process.env.PUBLIC_URL}/api/trello/webhook`;
    
    if (!webhookUrl) {
      return res.status(400).json({ error: 'callbackUrl or PUBLIC_URL is required' });
    }
    
    const result = await client.createWebhook(boardId, webhookUrl);
    
    if (result.success) {
      // Save to database
      global.db.run(`
        INSERT OR REPLACE INTO trello_webhooks (id, board_id, callback_url, description, active, created_at)
        VALUES (?, ?, ?, ?, 1, ?)
      `, [result.data.id, boardId, webhookUrl, result.data.description || '', new Date().toISOString()]);
      
      res.json({ success: true, data: result.data });
    } else {
      res.status(400).json({ error: 'Failed to create webhook' });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Save board configuration (with auto webhook registration)
 */
router.post('/config', async (req, res) => {
  try {
    const { type, boardId, listMapping, priorityLabels, typeLabels, registerWebhook } = req.body;
    
    if (!type || !boardId) {
      return res.status(400).json({ error: 'type and boardId are required' });
    }
    
    const client = getTrelloClient();
    const syncService = getSyncService();
    
    // Save to database
    global.db.run(`
      INSERT OR REPLACE INTO trello_mappings 
      (local_type, trello_board_id, trello_list_mapping, priority_label_mapping, type_label_mapping, enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `, [
      type, 
      boardId, 
      JSON.stringify(listMapping || {}), 
      JSON.stringify(priorityLabels || {}),
      JSON.stringify(typeLabels || {}),
      new Date().toISOString()
    ]);
    
    let webhookResult = null;
    
    // Auto-register webhook if requested or if PUBLIC_URL is configured
    if (registerWebhook !== false) {
      const webhookUrl = `${process.env.PUBLIC_URL}/api/trello/webhook`;
      
      if (webhookUrl && webhookUrl.startsWith('http')) {
        try {
          // Check if webhook already exists for this board
          const existing = global.db.exec(`
            SELECT id FROM trello_webhooks WHERE board_id = ? AND active = 1
          `, [boardId])[0]?.values[0];
          
          if (!existing) {
            webhookResult = await client.createWebhook(boardId, webhookUrl);
            
            if (webhookResult.success) {
              global.db.run(`
                INSERT OR REPLACE INTO trello_webhooks (id, board_id, callback_url, description, active, created_at)
                VALUES (?, ?, ?, ?, 1, ?)
              `, [webhookResult.data.id, boardId, webhookUrl, `OpsPlatform sync for ${type}`, new Date().toISOString()]);
              
              console.log(`[Trello] Webhook registered for board ${boardId}`);
            }
          } else {
            console.log(`[Trello] Webhook already exists for board ${boardId}`);
          }
        } catch (webhookError) {
          console.warn('[Trello] Failed to register webhook:', webhookError.message);
          // Don't fail the config save if webhook registration fails
        }
      }
    }
    
    // Refresh sync service config
    syncService.config.boards = loadBoardConfig();
    
    res.json({ 
      success: true, 
      data: {
        type,
        boardId,
        listMapping,
        webhookRegistered: webhookResult?.success || false
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Get board configuration
 */
router.get('/config', (req, res) => {
  try {
    const { type } = req.query;
    
    let sql = 'SELECT * FROM trello_mappings';
    let params = [];
    
    if (type) {
      sql += ' WHERE local_type = ?';
      params = [type];
    }
    
    const rows = global.db.exec(sql, params)[0]?.values || [];
    const columns = ['id', 'local_type', 'trello_board_id', 'trello_list_mapping', 'priority_label_mapping', 'type_label_mapping', 'enabled', 'created_at', 'updated_at'];
    
    const configs = rows.map(row => {
      const obj = {};
      columns.forEach((col, i) => obj[col] = row[i]);
      obj.trello_list_mapping = JSON.parse(obj.trello_list_mapping || '{}');
      obj.priority_label_mapping = JSON.parse(obj.priority_label_mapping || '{}');
      obj.type_label_mapping = JSON.parse(obj.type_label_mapping || '{}');
      return obj;
    });
    
    res.json({ success: true, data: configs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * List registered webhooks
 */
router.get('/webhooks', async (req, res) => {
  try {
    const client = getTrelloClient();
    
    if (!client.isConfigured()) {
      return res.json({ success: true, data: [] });
    }
    
    const result = await client.listWebhooks();
    
    res.json({ success: true, data: result.data || [] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Delete webhook
 */
router.delete('/webhooks/:webhookId', async (req, res) => {
  try {
    const { webhookId } = req.params;
    
    const client = getTrelloClient();
    const result = await client.deleteWebhook(webhookId);
    
    if (result.success) {
      // Remove from database
      global.db.run('DELETE FROM trello_webhooks WHERE id = ?', [webhookId]);
      
      res.json({ success: true });
    } else {
      res.status(400).json({ error: 'Failed to delete webhook' });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Test Trello connection
 */
router.get('/test', async (req, res) => {
  try {
    const client = getTrelloClient();
    
    if (!client.isConfigured()) {
      return res.json({
        success: false,
        error: 'Trello API key/token not configured'
      });
    }
    
    const result = await client.healthCheck();
    
    res.json({ success: result.healthy, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Get my boards (for configuration)
 */
router.get('/boards', async (req, res) => {
  try {
    const client = getTrelloClient();
    
    if (!client.isConfigured()) {
      return res.status(400).json({ error: 'Trello not configured' });
    }
    
    const result = await client.getBoards();
    
    if (!result.success) {
      return res.status(400).json({ error: 'Failed to fetch boards' });
    }
    
    // Return simplified board list
    const boards = result.data.map(b => ({
      id: b.id,
      name: b.displayName || b.name,
      url: b.url,
      closed: b.closed
    })).filter(b => !b.closed);
    
    res.json({ success: true, data: boards });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Get board lists (for configuration)
 */
router.get('/boards/:boardId/lists', async (req, res) => {
  try {
    const { boardId } = req.params;
    
    const client = getTrelloClient();
    const result = await client.getLists(boardId);
    
    res.json({ success: true, data: result.data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Get board labels (for configuration)
 */
router.get('/boards/:boardId/labels', async (req, res) => {
  try {
    const { boardId } = req.params;
    
    const client = getTrelloClient();
    const result = await client.getLabels(boardId);
    
    res.json({ success: true, data: result.data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
