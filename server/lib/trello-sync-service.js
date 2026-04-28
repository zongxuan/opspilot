/**
 * Trello Sync Service
 * 
 * Features:
 * - Bidirectional sync between work_orders and Trello cards
 * - Event-driven sync via EventEmitter
 * - Sync queue for reliability
 * - Conflict detection and resolution
 */

const EventEmitter = require('events');
const path = require('path');
const fs = require('fs');

// Workorder types for display
const TYPE_LABELS = {
  incident: '故障报修',
  change: '变更申请',
  access: '权限申请',
  query: '问题咨询',
  optimization: '优化建议'
};

const PRIORITY_LABELS = {
  urgent: '🔴 紧急',
  high: '🟠 高',
  medium: '🟡 中',
  low: '🟢 低'
};

class TrelloSyncService extends EventEmitter {
  constructor(config = {}) {
    super();
    
    // Timeout alert configuration (hours) - configurable via environment
    this.timeoutConfig = {
      warningHours: parseInt(process.env.TRELLO_TIMEOUT_WARNING_HOURS || '24'),
      escalationHours: parseInt(process.env.TRELLO_TIMEOUT_ESCALATION_HOURS || '72'),
      dueWarningHours: parseInt(process.env.TRELLO_DUE_WARNING_HOURS || '24'),
      checkIntervalMs: parseInt(process.env.TRELLO_TIMEOUT_CHECK_INTERVAL_MS || String(30 * 60 * 1000)), // default 30min
      // Processing stages for progress visualization
      processingStages: config.processingStages || [
        '初步分析',
        '已联系用户',
        '正在处理',
        '等待验证'
      ],
      // Base URL for quick links
      opsBaseUrl: config.opsBaseUrl || process.env.OPS_BASE_URL || 'http://localhost:3000'
    };
    
    this.config = {
      enabled: config.enabled ?? true,
      syncEnabled: config.syncEnabled ?? true,
      webhookEnabled: config.webhookEnabled ?? true,
      boards: config.boards || {},
      ...config,
      // Merge timeout config
      ...this.timeoutConfig
    };
    
    this.trello = config.trelloClient;
    this.db = config.db; // Will be set from global.db
    
    // Sync status tracking
    this.syncStatus = {
      lastSyncAt: null,
      queueSize: 0,
      errorCount: 0,
      successCount: 0
    };
    
    // Conflict resolution strategy
    this.conflictStrategy = config.conflictStrategy || 'newer_wins';
    
    // Start queue processor
    this.startQueueProcessor();
    
    // Start timeout alert checker
    this.startTimeoutChecker();
  }
  
  // ================== Database Helpers ==================
  
  queryAll(sql, params = []) {
    const stmt = this.db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  }
  
  queryOne(sql, params = []) {
    const results = this.queryAll(sql, params);
    return results.length > 0 ? results[0] : null;
  }
  
  runSql(sql, params = []) {
    this.db.run(sql, params);
    return { lastId: this.db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] };
  }
  
  saveDatabase() {
    if (global.db) {
      const data = global.db.export();
      const dbPath = path.join(__dirname, '..', 'ops.db');
      fs.writeFileSync(dbPath, Buffer.from(data));
    }
  }
  
  // ================== Board Configuration ==================
  
  /**
   * Get board config for workorder type
   */
  getBoardConfig(workorderType) {
    return this.config.boards[workorderType] || this.config.boards['default'] || null;
  }
  
  /**
   * Map workorder status to Trello list ID
   */
  getListId(boardConfig, status) {
    if (!boardConfig?.listMapping) return null;
    return boardConfig.listMapping[status] || boardConfig.listMapping['pending'];
  }
  
  /**
   * Map priority to Trello label ID
   */
  getLabelIds(boardConfig, priority, type) {
    const labels = [];
    if (!boardConfig?.priorityLabels) return labels;
    
    const priorityLabel = boardConfig.priorityLabels[priority];
    if (priorityLabel) labels.push(priorityLabel);
    
    const typeLabel = boardConfig.typeLabels?.[type];
    if (typeLabel) labels.push(typeLabel);
    
    return labels;
  }
  
  // ================== Sync: Workorder → Trello ==================
  
  /**
   * Sync workorder to Trello (create or update)
   */
  async syncToTrello(workorderId, force = false) {
    if (!this.config.enabled || !this.config.syncEnabled) {
      console.log('[TrelloSync] Sync disabled, skipping');
      return { success: false, reason: 'disabled' };
    }
    
    if (!this.trello?.isConfigured()) {
      console.warn('[TrelloSync] Trello not configured');
      return { success: false, reason: 'not_configured' };
    }
    
    const workorder = this.queryOne('SELECT * FROM work_orders WHERE id = ?', [workorderId]);
    if (!workorder) {
      return { success: false, reason: 'workorder_not_found' };
    }
    
    const boardConfig = this.getBoardConfig(workorder.type);
    if (!boardConfig) {
      console.log(`[TrelloSync] No board config for type: ${workorder.type}`);
      return { success: false, reason: 'no_board_config' };
    }
    
    try {
      // Check if already synced
      if (workorder.trello_card_id && !force) {
        return await this.updateTrelloCard(workorder, boardConfig);
      }
      
      // Check for existing card by name
      const cardName = `[${workorder.workorder_code}] ${workorder.title}`;
      const existingCard = await this.trello.findCardByName(boardConfig.boardId, `[${workorder.workorder_code}]`);
      
      if (existingCard) {
        // Link existing card
        this.runSql(`
          UPDATE work_orders SET trello_card_id = ?, trello_board_id = ?, sync_status = 'synced', last_sync_at = ?
          WHERE id = ?
        `, [existingCard.id, boardConfig.boardId, new Date().toISOString(), workorderId]);
        
        return { success: true, action: 'linked', cardId: existingCard.id };
      }
      
      // Create new card
      return await this.createTrelloCard(workorder, boardConfig);
    } catch (error) {
      console.error('[TrelloSync] syncToTrello error:', error);
      
      // Add to retry queue
      this.addToSyncQueue(workorderId, 'to_trello', error.message);
      
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Create Trello card from workorder
   */
  async createTrelloCard(workorder, boardConfig) {
    const cardName = `[${workorder.workorder_code}] ${workorder.title}`;
    const listId = this.getListId(boardConfig, workorder.status);
    const labelIds = this.getLabelIds(boardConfig, workorder.priority, workorder.type);
    
    const cardOptions = {
      name: cardName,
      desc: this.buildCardDescription(workorder),
      idList: listId,
      idLabels: labelIds,
      due: workorder.due_date || null,
      pos: 'top'
    };
    
    const result = await this.trello.createCard(cardOptions);
    
    if (!result.success) {
      throw new Error('Failed to create Trello card');
    }
    
    const card = result.data;
    const now = new Date().toISOString();
    
    // Update workorder with Trello info
    this.runSql(`
      UPDATE work_orders SET 
        trello_card_id = ?, 
        trello_board_id = ?, 
        trello_list_id = ?,
        trello_url = ?,
        sync_status = 'synced',
        sync_version = sync_version + 1,
        last_sync_at = ?
      WHERE id = ?
    `, [card.id, boardConfig.boardId, listId, card.url, now, workorder.id]);
    
    // Log sync
    this.logSync(workorder.id, 'to_trello', 'create', 'success', cardOptions, card);
    
    this.emit('card_created', { workorderId: workorder.id, cardId: card.id });
    
    // Create processing stages checklist on the new card
    try {
      await this.createProcessingChecklist(card.id);
    } catch (e) {
      console.warn('[TrelloSync] Failed to create processing checklist:', e.message);
    }
    
    this.syncStatus.successCount++;
    this.syncStatus.lastSyncAt = now;
    
    return { success: true, action: 'created', cardId: card.id, cardUrl: card.url };
  }
  
  /**
   * Sync workorder to Trello (create or update)
   * Wrapper for use in routes
   */
  async syncWorkorderToTrello(workorder) {
    if (!this.config.enabled || !this.trello?.isConfigured()) {
      return null;
    }
    
    const boardConfig = this.getBoardConfig(workorder.type);
    if (!boardConfig) return null;
    
    const result = await this.createTrelloCard(workorder, boardConfig);
    return result.success ? { id: result.cardId, url: result.cardUrl } : null;
  }
  
  /**
   * Update Trello card (wrapper for routes)
   */
  async updateTrelloCard(workorder, boardConfig) {
    if (!workorder.trello_card_id) {
      return { success: false, reason: 'no_card_id' };
    }
    
    const cardName = `[${workorder.workorder_code}] ${workorder.title}`;
    const listId = this.getListId(boardConfig, workorder.status);
    const labelIds = this.getLabelIds(boardConfig, workorder.priority, workorder.type);
    
    const cardOptions = {
      name: cardName,
      desc: this.buildCardDescription(workorder),
      idList: listId,
      idLabels: labelIds,
      due: workorder.due_date || null
    };
    
    const result = await this.trello.updateCard(workorder.trello_card_id, cardOptions);
    
    if (!result.success) {
      // Card may have been deleted
      if (result.error?.includes('404')) {
        // Clear card ID and recreate
        this.runSql(`UPDATE work_orders SET trello_card_id = NULL, sync_status = 'pending' WHERE id = ?`, [workorder.id]);
        return await this.createTrelloCard(workorder, boardConfig);
      }
      throw new Error('Failed to update Trello card');
    }
    
    const now = new Date().toISOString();
    
    this.runSql(`
      UPDATE work_orders SET 
        trello_list_id = ?,
        sync_status = 'synced',
        sync_version = sync_version + 1,
        last_sync_at = ?
      WHERE id = ?
    `, [listId, now, workorder.id]);
    
    this.logSync(workorder.id, 'to_trello', 'update', 'success', cardOptions, result.data);
    
    this.emit('card_updated', { workorderId: workorder.id, cardId: workorder.trello_card_id });
    
    return { success: true, action: 'updated', cardId: workorder.trello_card_id };
  }
  
  /**
   * Delete Trello card
   */
  async deleteFromTrello(workorderId) {
    const workorder = this.queryOne('SELECT * FROM work_orders WHERE id = ?', [workorderId]);
    
    if (!workorder?.trello_card_id) {
      return { success: true, reason: 'no_card' };
    }
    
    try {
      await this.trello.deleteCard(workorder.trello_card_id);
      
      this.runSql(`
        UPDATE work_orders SET trello_card_id = NULL, trello_url = NULL, sync_status = 'deleted'
        WHERE id = ?
      `, [workorderId]);
      
      this.emit('card_deleted', { workorderId, cardId: workorder.trello_card_id });
      
      return { success: true };
    } catch (error) {
      console.error('[TrelloSync] deleteFromTrello error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Move card to a specific list based on status
   */
  async moveCardToList(cardId, status) {
    if (!this.config.enabled || !this.trello?.isConfigured()) {
      return { success: false, reason: 'disabled' };
    }
    
    // Find workorder to get type
    const workorder = this.queryOne('SELECT * FROM work_orders WHERE trello_card_id = ?', [cardId]);
    if (!workorder) {
      return { success: false, reason: 'workorder_not_found' };
    }
    
    const boardConfig = this.getBoardConfig(workorder.type);
    if (!boardConfig) {
      return { success: false, reason: 'no_board_config' };
    }
    
    const listId = this.getListId(boardConfig, status);
    if (!listId) {
      return { success: false, reason: 'no_list_mapping' };
    }
    
    try {
      const result = await this.trello.updateCard(cardId, { idList: listId });
      
      if (result.success) {
        this.runSql(`UPDATE work_orders SET trello_list_id = ?, last_sync_at = ? WHERE id = ?`,
          [listId, new Date().toISOString(), workorder.id]);
        this.saveDatabase();
      }
      
      return result;
    } catch (error) {
      console.error('[TrelloSync] moveCardToList error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Archive Trello card (soft delete)
   */
  async archiveTrelloCard(cardId) {
    if (!this.config.enabled || !this.trello?.isConfigured()) {
      return { success: false, reason: 'disabled' };
    }
    
    try {
      const result = await this.trello.updateCard(cardId, { closed: true });
      return result;
    } catch (error) {
      console.error('[TrelloSync] archiveTrelloCard error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Build card description from workorder
   */
  buildCardDescription(workorder) {
    const baseUrl = this.config.opsBaseUrl || 'http://localhost:3000';
    const lines = [
      `**工单编号:** ${workorder.workorder_code}`,
      `**类型:** ${this.getTypeLabel(workorder.type)}`,
      `**优先级:** ${this.getPriorityLabel(workorder.priority)}`,
      `**创建人:** ${workorder.creator || '-'}`,
      `**指派人:** ${workorder.assignee || '-'}`,
      workorder.due_date ? `**SLA截止:** ${workorder.due_date}` : '',
      '',
      '---',
      '',
      workorder.description || '',
      '',
      '---',
      `🔗 [在运维平台查看](${baseUrl}/workorder/${workorder.id})`,
      `⚡ [快速处理](${baseUrl}/workorder/${workorder.id}/action)`
    ];
    
    return lines.filter(l => l !== '').join('\n');
  }
  
  getTypeLabel(type) {
    const labels = {
      incident: '故障报修',
      change: '变更申请',
      access: '权限申请',
      query: '问题咨询',
      optimization: '优化建议'
    };
    return labels[type] || type;
  }
  
  getPriorityLabel(priority) {
    const labels = {
      urgent: '🔴 紧急',
      high: '🟠 高',
      medium: '🟡 中',
      low: '🟢 低'
    };
    return labels[priority] || priority;
  }
  
  // ================== Sync: Trello → Workorder ==================
  
  /**
   * Handle Trello webhook event
   */
  async handleTrelloWebhook(payload) {
    if (!this.config.enabled || !this.config.webhookEnabled) {
      return { success: true, reason: 'disabled' };
    }
    
    const { action } = payload;
    if (!action) return { success: true, reason: 'no_action' };
    
    console.log(`[TrelloSync] Webhook received: ${action.type}`);
    
    try {
      switch (action.type) {
        case 'updateCard':
          return await this.handleCardUpdate(action.data);
        
        case 'addMemberToCard':
          return await this.handleMemberAdded(action.data);
        
        case 'removeMemberFromCard':
          return await this.handleMemberRemoved(action.data);
        
        case 'addCommentToCard':
          return await this.handleCommentAdded(action.data);
        
        case 'deleteCard':
          return await this.handleCardDeleted(action.data);
        
        case 'updateChecklistItem':
          return await this.handleChecklistItemUpdate(action.data);
        
        case 'addChecklistItem':
          return await this.handleChecklistItemAdd(action.data);
        
        case 'removeChecklistItem':
          return await this.handleChecklistItemRemove(action.data);
        
        default:
          console.log(`[TrelloSync] Unhandled action type: ${action.type}`);
          return { success: true, reason: 'unhandled_type' };
      }
    } catch (error) {
      console.error('[TrelloSync] Webhook handling error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Handle card update (status change)
   */
  async handleCardUpdate(data) {
    const { card, old } = data;
    
    // Find workorder by Trello card ID
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ? AND deleted_at IS NULL
    `, [card.id]);
    
    if (!workorder) {
      console.log(`[TrelloSync] No workorder found for card: ${card.id}`);
      return { success: true, reason: 'workorder_not_found' };
    }
    
    const updates = [];
    const now = new Date().toISOString();
    
    // List change → status change
    if (card.idList !== old?.idList) {
      const newStatus = this.mapListToStatus(card.idList, workorder.type);
      if (newStatus && newStatus !== workorder.status) {
        // Validate transition
        if (this.isValidTransition(workorder.status, newStatus)) {
          updates.push(`status = '${newStatus}'`);
          
          // Record status change
          this.runSql(`
            INSERT INTO workorder_records (workorder_id, operator, action, content, before_status, after_status, created_at)
            VALUES (?, 'trello', 'status_change', 'Trello 卡片移动', ?, ?, ?)
          `, [workorder.id, workorder.status, newStatus, now]);
        }
      }
    }
    
    // Due date change
    if (card.due !== old?.due) {
      updates.push(`due_date = ${card.due ? `'${card.due}'` : 'NULL'}`);
    }
    
    if (updates.length > 0) {
      updates.push(`updated_at = '${now}'`);
      updates.push(`sync_version = sync_version + 1`);
      
      this.runSql(`UPDATE work_orders SET ${updates.join(', ')} WHERE id = ?`, [workorder.id]);
      this.saveDatabase();
      
      this.logSync(workorder.id, 'from_trello', 'update', 'success', data, { updates });
      this.emit('workorder_updated', { workorderId: workorder.id, source: 'trello' });
    }
    
    return { success: true };
  }
  
  /**
   * Map Trello list ID to workorder status
   */
  mapListToStatus(listId, workorderType) {
    const boardConfig = this.getBoardConfig(workorderType);
    if (!boardConfig?.listMapping) return null;
    
    // Reverse mapping
    for (const [status, id] of Object.entries(boardConfig.listMapping)) {
      if (id === listId) return status;
    }
    
    return null;
  }
  
  /**
   * Validate status transition
   */
  isValidTransition(from, to) {
    const ALLOWED_TRANSITIONS = {
      pending: ['assigned', 'processing'],
      assigned: ['pending', 'processing'],
      processing: ['pending_verify', 'resolved', 'pending'],
      pending_verify: ['resolved', 'processing'],
      resolved: ['closed', 'processing'],
      closed: []
    };
    
    return ALLOWED_TRANSITIONS[from]?.includes(to) || false;
  }
  
  /**
   * Handle member added to card
   */
  async handleMemberAdded(data) {
    const { card, member } = data;
    
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ?
    `, [card.id]);
    
    if (!workorder) return { success: true };
    
    // Map Trello member to local user (requires mapping table)
    const localUser = this.mapTrelloMember(member.id);
    
    if (localUser && localUser !== workorder.assignee) {
      const now = new Date().toISOString();
      
      this.runSql(`
        UPDATE work_orders SET assignee = ?, handler = ?, updated_at = ? WHERE id = ?
      `, [localUser, localUser, now, workorder.id]);
      
      this.runSql(`
        INSERT INTO workorder_records (workorder_id, operator, action, content, created_at)
        VALUES (?, 'trello', 'assign', 'Trello 成员分配: ${member.fullName}', ?)
      `, [workorder.id, now]);
      
      this.saveDatabase();
      this.emit('workorder_assigned', { workorderId: workorder.id, assignee: localUser });
    }
    
    return { success: true };
  }
  
  /**
   * Handle member removed from card
   */
  async handleMemberRemoved(data) {
    // Similar to handleMemberAdded but remove assignee
    return { success: true };
  }
  
  /**
   * Handle comment added
   */
  async handleCommentAdded(data) {
    const { card, member, text } = data;
    
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ?
    `, [card.id]);
    
    if (!workorder) return { success: true };
    
    // Add comment as workorder record (Trello comments are always public)
    this.runSql(`
      INSERT INTO workorder_records (workorder_id, operator, action, content, visibility, created_at)
      VALUES (?, ?, 'comment', ?, 'public', ?)
    `, [workorder.id, member?.fullName || 'trello', text, new Date().toISOString()]);
    
    this.saveDatabase();
    
    return { success: true };
  }
  
  /**
   * Handle card deleted
   */
  async handleCardDeleted(data) {
    const { card } = data;
    
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ?
    `, [card.id]);
    
    if (!workorder) return { success: true };
    
    // Clear Trello reference (don't delete workorder)
    this.runSql(`
      UPDATE work_orders SET trello_card_id = NULL, trello_url = NULL, sync_status = 'card_deleted'
      WHERE id = ?
    `, [workorder.id]);
    
    this.saveDatabase();
    this.emit('card_deleted_remotely', { workorderId: workorder.id });
    
    return { success: true };
  }
  
  // ================== Checklist Item Handlers (Trello → Workorder) ==================
  
  /**
   * Handle checklist item update (check/uncheck) from Trello webhook
   * Trello → Workorder: When user checks item in Trello, mark subtask complete in workorder
   */
  async handleChecklistItemUpdate(data) {
    const { card, checklist, checkItem } = data;
    
    if (!checkItem || !checklist) {
      return { success: true, reason: 'missing_data' };
    }
    
    // Find workorder by Trello card ID
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ? AND deleted_at IS NULL
    `, [card.id]);
    
    if (!workorder) {
      return { success: true, reason: 'workorder_not_found' };
    }
    
    // Find the subtask by Trello checkitem ID
    const subtask = this.queryOne(`
      SELECT * FROM workorder_subtasks WHERE trello_checkitem_id = ? AND workorder_id = ?
    `, [checkItem.id, workorder.id]);
    
    if (!subtask) {
      // Check if this is the "processing stages" checklist (special handling)
      const isProcessingChecklist = this.isProcessingChecklist(checklist.name);
      if (isProcessingChecklist) {
        return this.handleProcessingStageUpdate(workorder, checklist, checkItem);
      }
      return { success: true, reason: 'subtask_not_found' };
    }
    
    const now = new Date().toISOString();
    const completed = checkItem.state === 'complete' ? 1 : 0;
    
    // Update subtask completion status
    this.runSql(`
      UPDATE workorder_subtasks SET completed = ?, updated_at = ? WHERE id = ?
    `, [completed, now, subtask.id]);
    
    // Log the sync
    this.logSubtaskSync(subtask.id, 'from_trello', 'update', 'success', { state: checkItem.state });
    
    // Record in workorder history
    const stageLabel = completed ? '☑' : '☐';
    this.runSql(`
      INSERT INTO workorder_records (workorder_id, operator, action, content, created_at)
      VALUES (?, 'trello', 'subtask_update', ?, ?)
    `, [workorder.id, `${stageLabel} ${checkItem.name}`, now]);
    
    this.saveDatabase();
    this.emit('subtask_updated', { workorderId: workorder.id, subtaskId: subtask.id, completed });
    
    return { success: true, subtaskId: subtask.id, completed };
  }
  
  /**
   * Handle checklist item add from Trello webhook
   * Trello → Workorder: When user adds item in Trello, create subtask in workorder
   */
  async handleChecklistItemAdd(data) {
    const { card, checklist, checkItem } = data;
    
    if (!checkItem || !checklist) {
      return { success: true, reason: 'missing_data' };
    }
    
    // Find workorder by Trello card ID
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ? AND deleted_at IS NULL
    `, [card.id]);
    
    if (!workorder) {
      return { success: true, reason: 'workorder_not_found' };
    }
    
    // Check if this is the processing stages checklist - skip adding as subtask
    if (this.isProcessingChecklist(checklist.name)) {
      return { success: true, reason: 'processing_checklist_ignored' };
    }
    
    const now = new Date().toISOString();
    
    // Get max sort_order for this workorder
    const maxOrder = this.queryOne(`
      SELECT MAX(sort_order) as max_order FROM workorder_subtasks WHERE workorder_id = ?
    `, [workorder.id]);
    
    const sortOrder = (maxOrder?.max_order || 0) + 1;
    
    // Create new subtask
    const result = this.runSql(`
      INSERT INTO workorder_subtasks (workorder_id, trello_checklist_id, trello_checkitem_id, title, completed, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?)
    `, [workorder.id, checklist.id, checkItem.id, checkItem.name, sortOrder, now, now]);
    
    const subtaskId = result.lastId;
    
    // Log the sync
    this.logSubtaskSync(subtaskId, 'from_trello', 'add', 'success', { title: checkItem.name });
    
    // Record in workorder history
    this.runSql(`
      INSERT INTO workorder_records (workorder_id, operator, action, content, created_at)
      VALUES (?, 'trello', 'subtask_add', '☐ ${checkItem.name}', ?)
    `, [workorder.id, now]);
    
    this.saveDatabase();
    this.emit('subtask_added', { workorderId: workorder.id, subtaskId });
    
    return { success: true, subtaskId };
  }
  
  /**
   * Handle checklist item remove from Trello webhook
   * Trello → Workorder: When user removes item in Trello, delete subtask in workorder
   */
  async handleChecklistItemRemove(data) {
    const { card, checklist, checkItem } = data;
    
    if (!checkItem) {
      return { success: true, reason: 'missing_data' };
    }
    
    // Find workorder by Trello card ID
    const workorder = this.queryOne(`
      SELECT * FROM work_orders WHERE trello_card_id = ? AND deleted_at IS NULL
    `, [card.id]);
    
    if (!workorder) {
      return { success: true, reason: 'workorder_not_found' };
    }
    
    // Find and delete the subtask
    const subtask = this.queryOne(`
      SELECT * FROM workorder_subtasks WHERE trello_checkitem_id = ? AND workorder_id = ?
    `, [checkItem.id, workorder.id]);
    
    if (!subtask) {
      return { success: true, reason: 'subtask_not_found' };
    }
    
    const now = new Date().toISOString();
    
    // Delete subtask
    this.runSql(`DELETE FROM workorder_subtasks WHERE id = ?`, [subtask.id]);
    
    // Log the sync
    this.logSubtaskSync(subtask.id, 'from_trello', 'remove', 'success', { title: subtask.title });
    
    // Record in workorder history
    this.runSql(`
      INSERT INTO workorder_records (workorder_id, operator, action, content, created_at)
      VALUES (?, 'trello', 'subtask_remove', '❌ ${subtask.title}', ?)
    `, [workorder.id, now]);
    
    this.saveDatabase();
    this.emit('subtask_removed', { workorderId: workorder.id, subtaskId: subtask.id });
    
    return { success: true, subtaskId: subtask.id };
  }
  
  /**
   * Check if checklist name is the special "processing stages" checklist
   */
  isProcessingChecklist(name) {
    return name && (name.includes('处理阶段') || name.includes('处理进度') || name === 'Processing Stages');
  }
  
  /**
   * Handle processing stage update (special checklist for workorder status)
   * Maps checklist items to workorder processing_stage field
   */
  async handleProcessingStageUpdate(workorder, checklist, checkItem) {
    const now = new Date().toISOString();
    const completed = checkItem.state === 'complete' ? 1 : 0;
    
    // Update workorder processing_stage
    this.runSql(`
      UPDATE work_orders SET processing_stage = ?, updated_at = ? WHERE id = ?
    `, [checkItem.name, now, workorder.id]);
    
    // Record in workorder history
    const stageLabel = completed ? '☑' : '☐';
    this.runSql(`
      INSERT INTO workorder_records (workorder_id, operator, action, content, created_at)
      VALUES (?, 'trello', 'stage_update', ?, ?)
    `, [workorder.id, `${stageLabel} ${checkItem.name}`, now]);
    
    this.saveDatabase();
    this.emit('processing_stage_updated', { workorderId: workorder.id, stage: checkItem.name });
    
    return { success: true, stage: checkItem.name };
  }
  
  /**
   * Log subtask sync operation
   */
  logSubtaskSync(subtaskId, direction, operation, status, extra = {}) {
    try {
      this.runSql(`
        INSERT INTO subtask_sync_log (subtask_id, direction, trello_action, status, created_at)
        VALUES (?, ?, ?, ?, ?)
      `, [subtaskId, direction, operation, status, new Date().toISOString()]);
    } catch (e) {
      console.error('[TrelloSync] Subtask log error:', e);
    }
  }
  
  // ================== Subtask Sync (Workorder → Trello) ==================
  
  /**
   * Sync workorder subtasks to Trello checklist
   * Creates or updates checklist on Trello card
   */
  async syncSubtasksToTrello(workorderId) {
    if (!this.trello?.isConfigured()) {
      return { success: false, reason: 'not_configured' };
    }
    
    const workorder = this.queryOne('SELECT * FROM work_orders WHERE id = ?', [workorderId]);
    if (!workorder || !workorder.trello_card_id) {
      return { success: false, reason: 'workorder_or_card_not_found' };
    }
    
    const subtasks = this.queryAll(`
      SELECT * FROM workorder_subtasks WHERE workorder_id = ? ORDER BY sort_order
    `, [workorderId]);
    
    if (subtasks.length === 0) {
      return { success: true, reason: 'no_subtasks' };
    }
    
    try {
      // Get existing checklists on card
      const checklistsResult = await this.trello.getCardChecklists(workorder.trello_card_id);
      
      // Find or create the subtasks checklist
      let subtasksChecklist = null;
      if (checklistsResult.success && checklistsResult.data) {
        subtasksChecklist = checklistsResult.data.find(cl => 
          !this.isProcessingChecklist(cl.name)
        );
      }
      
      if (!subtasksChecklist) {
        // Create new checklist
        const createResult = await this.trello.createChecklist(workorder.trello_card_id, '子任务');
        if (!createResult.success) {
          return { success: false, error: 'failed_to_create_checklist' };
        }
        subtasksChecklist = createResult.data;
      }
      
      // Sync each subtask
      const synced = [];
      for (const subtask of subtasks) {
        if (subtask.trello_checkitem_id) {
          // Update existing item
          await this.trello.updateCheckItem(
            subtask.trello_checkitem_id,
            subtask.completed ? 'complete' : 'incomplete',
            subtasksChecklist.id
          );
        } else {
          // Add new item
          const itemResult = await this.trello.addCheckItem(
            subtasksChecklist.id,
            subtask.title,
            subtask.sort_order
          );
          if (itemResult.success) {
            // Save Trello item ID
            this.runSql(`
              UPDATE workorder_subtasks SET trello_checklist_id = ?, trello_checkitem_id = ?, updated_at = ?
              WHERE id = ?
            `, [subtasksChecklist.id, itemResult.data.id, new Date().toISOString(), subtask.id]);
          }
        }
        synced.push(subtask.id);
      }
      
      this.saveDatabase();
      return { success: true, syncedCount: synced.length };
    } catch (error) {
      console.error('[TrelloSync] syncSubtasksToTrello error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Create processing stages checklist on Trello card
   * Called when creating a new Trello card from workorder
   */
  async createProcessingChecklist(cardId, stages = null) {
    if (!stages) {
      stages = this.config.processingStages || [
        '初步分析',
        '已联系用户',
        '正在处理',
        '等待验证'
      ];
    }
    
    try {
      // Create the checklist
      const result = await this.trello.createChecklist(cardId, '处理进度');
      if (!result.success) {
        return { success: false };
      }
      
      const checklist = result.data;
      
      // Add each stage as an item
      for (let i = 0; i < stages.length; i++) {
        await this.trello.addCheckItem(checklist.id, stages[i], i);
      }
      
      return { success: true, checklistId: checklist.id };
    } catch (error) {
      console.error('[TrelloSync] createProcessingChecklist error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Map Trello member ID to local username
   */
  mapTrelloMember(trelloMemberId) {
    // Query mapping table
    const mapping = this.queryOne(`
      SELECT local_username FROM trello_member_mapping WHERE trello_member_id = ?
    `, [trelloMemberId]);
    
    return mapping?.local_username || null;
  }
  
  // ================== Sync Queue ==================
  
  /**
   * Add item to sync queue
   */
  addToSyncQueue(workorderId, direction, errorMessage = null) {
    const workorder = this.queryOne('SELECT * FROM work_orders WHERE id = ?', [workorderId]);
    if (!workorder) return;
    
    this.runSql(`
      INSERT INTO sync_queue (entity_type, entity_id, operation, payload, status, error_message, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?)
    `, ['workorder', workorderId, direction, JSON.stringify(workorder), errorMessage, new Date().toISOString()]);
    
    this.syncStatus.queueSize++;
    this.saveDatabase();
  }
  
  /**
   * Start queue processor
   */
  startQueueProcessor() {
    // Process queue every 30 seconds
    setInterval(() => this.processQueue(), 30000);
  }
  
  /**
   * Process pending queue items
   */
  async processQueue() {
    if (!this.config.syncEnabled || !this.trello?.isConfigured()) return;
    
    const items = this.queryAll(`
      SELECT * FROM sync_queue 
      WHERE status = 'pending' AND retry_count < max_retries
      ORDER BY created_at ASC
      LIMIT 10
    `);
    
    for (const item of items) {
      try {
        this.runSql(`UPDATE sync_queue SET status = 'processing', retry_count = retry_count + 1 WHERE id = ?`, [item.id]);
        
        const payload = JSON.parse(item.payload);
        
        if (item.operation === 'to_trello') {
          await this.syncToTrello(item.entity_id, true);
        } else if (item.operation === 'delete') {
          await this.deleteFromTrello(item.entity_id);
        }
        
        this.runSql(`UPDATE sync_queue SET status = 'success', processed_at = ? WHERE id = ?`, [new Date().toISOString(), item.id]);
        this.syncStatus.queueSize--;
      } catch (error) {
        this.runSql(`
          UPDATE sync_queue SET status = 'failed', error_message = ? WHERE id = ?
        `, [error.message, item.id]);
      }
    }
    
    this.saveDatabase();
  }
  
  // ================== Logging ==================
  
  /**
   * Log sync operation
   */
  logSync(workorderId, direction, operation, status, request, response) {
    try {
      this.runSql(`
        INSERT INTO sync_logs (entity_type, entity_id, direction, operation, status, request_payload, response_payload, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, ['workorder', workorderId, direction, operation, status, JSON.stringify(request), JSON.stringify(response), new Date().toISOString()]);
    } catch (e) {
      console.error('[TrelloSync] Log error:', e);
    }
  }
  
  // ================== Timeout Alert System ==================
  
  /**
   * Start the periodic timeout checker
   */
  startTimeoutChecker() {
    const interval = this.timeoutConfig.checkIntervalMs || (30 * 60 * 1000);
    console.log(`[TrelloSync] Starting timeout checker (interval: ${interval / 1000 / 60}min)`);
    setInterval(() => {
      this.checkTimeoutAlerts().catch(e => {
        console.error('[TrelloSync] Timeout check error:', e.message);
      });
    }, interval);
  }
  
  /**
   * Check for timeout conditions on pending/processing workorders
   * Creates alerts for workorders that have exceeded thresholds
   */
  async checkTimeoutAlerts() {
    if (!this.config.enabled) return;
    
    const { warningHours, escalationHours } = this.timeoutConfig;
    const now = new Date();
    
    // Find pending workorders that exceeded warning threshold
    const pendingWorkorders = this.queryAll(`
      SELECT * FROM work_orders 
      WHERE status = 'pending' 
        AND trello_card_id IS NOT NULL
        AND deleted_at IS NULL
    `);
    
    for (const wo of pendingWorkorders) {
      const createdAt = new Date(wo.created_at);
      const hoursElapsed = (now - createdAt) / (1000 * 60 * 60);
      
      if (hoursElapsed >= escalationHours) {
        await this.createTimeoutAlert(wo.id, 'escalation', escalationHours);
      } else if (hoursElapsed >= warningHours) {
        await this.createTimeoutAlert(wo.id, 'warning', warningHours);
      }
    }
    
    // Find processing workorders that exceeded escalation threshold
    const processingWorkorders = this.queryAll(`
      SELECT * FROM work_orders 
      WHERE status = 'processing' 
        AND trello_card_id IS NOT NULL
        AND deleted_at IS NULL
    `);
    
    for (const wo of processingWorkorders) {
      const createdAt = new Date(wo.created_at);
      const hoursElapsed = (now - createdAt) / (1000 * 60 * 60);
      
      if (hoursElapsed >= escalationHours) {
        await this.createTimeoutAlert(wo.id, 'escalation', escalationHours);
      }
    }
  }
  
  /**
   * Create a timeout alert for a workorder
   */
  async createTimeoutAlert(workorderId, alertType, thresholdHours) {
    // Check if alert already exists (not acknowledged)
    const existing = this.queryOne(`
      SELECT * FROM workorder_timeout_alerts 
      WHERE workorder_id = ? AND alert_type = ? AND acknowledged = 0
    `, [workorderId, alertType]);
    
    if (existing) {
      return; // Already has active alert
    }
    
    const now = new Date().toISOString();
    
    this.runSql(`
      INSERT INTO workorder_timeout_alerts (workorder_id, alert_type, threshold_hours, triggered_at)
      VALUES (?, ?, ?, ?)
    `, [workorderId, alertType, thresholdHours, now]);
    
    // Update Trello card label to indicate timeout
    if (this.trello?.isConfigured()) {
      const workorder = this.queryOne('SELECT * FROM work_orders WHERE id = ?', [workorderId]);
      if (workorder?.trello_card_id) {
        try {
          await this.updateTimeoutLabel(workorder, alertType);
        } catch (e) {
          console.warn('[TrelloSync] Failed to update timeout label:', e.message);
        }
      }
    }
    
    // Record in workorder history
    this.runSql(`
      INSERT INTO workorder_records (workorder_id, operator, action, content, created_at)
      VALUES (?, 'system', 'timeout_alert', ?, ?)
    `, [workorderId, alertType === 'escalation' ? '🔴 工单处理超时，已升级' : '🟠 工单处理超时警告', now]);
    
    this.saveDatabase();
    
    console.log(`[TrelloSync] Timeout alert created: workorder=${workorderId} type=${alertType}`);
    this.emit('timeout_alert', { workorderId, alertType, thresholdHours });
  }
  
  /**
   * Update Trello card label based on timeout status
   */
  async updateTimeoutLabel(workorder, alertType) {
    const boardConfig = this.getBoardConfig(workorder.type);
    if (!boardConfig?.timeoutLabels) return;
    
    const labelId = alertType === 'escalation' 
      ? boardConfig.timeoutLabels.escalation 
      : boardConfig.timeoutLabels.warning;
    
    if (labelId) {
      await this.trello.addLabelToCard(workorder.trello_card_id, labelId);
    }
  }
  
  /**
   * Check SLA due dates and update Trello labels
   * Called periodically to sync due date colors
   */
  async checkAndSyncDueLabels() {
    if (!this.trello?.isConfigured()) return;
    
    const { dueWarningHours } = this.timeoutConfig;
    const now = new Date();
    const warningThreshold = new Date(now.getTime() + dueWarningHours * 60 * 60 * 1000);
    
    // Find workorders with due dates in the warning window
    const workorders = this.queryAll(`
      SELECT * FROM work_orders 
      WHERE due_date IS NOT NULL 
        AND trello_card_id IS NOT NULL
        AND deleted_at IS NULL
        AND status NOT IN ('resolved', 'closed')
    `);
    
    for (const wo of workorders) {
      const dueDate = new Date(wo.due_date);
      
      try {
        if (dueDate < now) {
          // Overdue - add red label
          await this.syncDueLabel(wo, 'overdue');
        } else if (dueDate < warningThreshold) {
          // Due soon - add yellow label
          await this.syncDueLabel(wo, 'due_soon');
        } else {
          // Clear due labels
          await this.clearDueLabels(wo);
        }
      } catch (e) {
        console.warn(`[TrelloSync] Failed to sync due label for workorder ${wo.id}:`, e.message);
      }
    }
  }
  
  /**
   * Sync due date label to Trello card
   */
  async syncDueLabel(workorder, labelType) {
    const boardConfig = this.getBoardConfig(workorder.type);
    if (!boardConfig?.dueLabels) return;
    
    const labelId = boardConfig.dueLabels[labelType];
    if (labelId) {
      await this.trello.addLabelToCard(workorder.trello_card_id, labelId);
    }
  }
  
  /**
   * Clear due date labels from Trello card (placeholder - Trello requires label ID tracking)
   */
  async clearDueLabels(workorder) {
    // Note: Trello doesn't support removing labels by type, only by ID
    // For full implementation, need to track assigned label IDs
  }
  
  /**
   * Sync a comment from workorder to Trello card
   * Called when a public comment is added to a workorder
   */
  async syncCommentToTrello(workorder, text, operator = 'system') {
    if (!this.trello?.isConfigured?.()) {
      return { success: false, reason: 'not_configured' };
    }
    
    if (!workorder?.trello_card_id) {
      return { success: false, reason: 'no_trello_card' };
    }
    
    try {
      // Format comment with operator prefix
      const commentText = `[${operator}] ${text}`;
      
      const result = await this.trello.addComment(workorder.trello_card_id, commentText);
      
      if (result.success) {
        console.log(`[TrelloSync] Comment synced to card ${workorder.trello_card_id}`);
      }
      
      return result;
    } catch (error) {
      console.error('[TrelloSync] syncCommentToTrello error:', error);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Handle internal comment (workorder → Trello blocked)
   * Records the comment but does NOT sync to Trello
   */
  handleInternalComment(workorderId, text, operator) {
    // Already handled by the route - this is a no-op placeholder
    // Internal comments are stored with visibility='internal' and never synced
    return { success: true, reason: 'internal_only' };
  }
  
  // ================== Status & Health ==================
  
  /**
   * Get sync status
   */
  getStatus() {
    const queueCount = this.queryOne(`SELECT COUNT(*) as count FROM sync_queue WHERE status = 'pending'`);
    const lastLog = this.queryOne(`SELECT * FROM sync_logs ORDER BY created_at DESC LIMIT 1`);
    
    return {
      enabled: this.config.enabled,
      configured: this.trello?.isConfigured() || false,
      lastSyncAt: lastLog?.created_at || null,
      queueSize: queueCount?.count || 0,
      errorCount: this.syncStatus.errorCount,
      successCount: this.syncStatus.successCount
    };
  }
}

module.exports = { TrelloSyncService };
