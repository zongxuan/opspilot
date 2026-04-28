const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { opsMiddleware } = require('../middleware/auth');
const { maskObject } = require('../lib/sensitive');

// Trello 同步服务
let trelloSyncService = null;
function getTrelloSyncService() {
  if (!trelloSyncService) {
    try {
      const { TrelloSyncService } = require('../lib/trello-sync-service');
      const { getTrelloClient } = require('../lib/trello-client');
      trelloSyncService = new TrelloSyncService({
        trelloClient: getTrelloClient(),
        db: global.db,
        enabled: process.env.TRELLO_ENABLED === 'true'
      });
    } catch (e) {
      console.warn('[Workorder] Trello sync not available:', e.message);
    }
  }
  return trelloSyncService;
}

function queryAll(sql, params = []) {
  try {
    const stmt = global.db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  } catch (err) {
    throw err;
  }
}

function queryOne(sql, params = []) {
  const results = queryAll(sql, params);
  return results.length > 0 ? results[0] : null;
}

function runSql(sql, params = []) {
  global.db.run(sql, params);
  return { lastId: global.db.exec("SELECT last_insert_rowid()")[0].values[0][0] };
}

function saveDatabase() {
  const data = global.db.export();
  fs.writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

function logOperation(workorderId, workorderCode, operation, operator, detail, beforeStatus, afterStatus) {
  try {
    global.db.run(`INSERT INTO operation_logs (asset_id, asset_code, operation, operator, detail, before_value, after_value, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [workorderId, workorderCode, operation, operator, detail || '', beforeStatus || '', afterStatus || '', new Date().toISOString()]);
  } catch (e) {
    console.error('Log operation error:', e.message);
  }
}

function buildWhere(conditions, params) {
  const where = [];
  // 默认过滤已软删除的工单
  where.push('wo.deleted_at IS NULL');
  if (conditions.keyword) {
    where.push('(wo.title LIKE ? OR wo.workorder_code LIKE ? OR wo.creator LIKE ? OR wo.assignee LIKE ?)');
    params.push(`%${conditions.keyword}%`, `%${conditions.keyword}%`, `%${conditions.keyword}%`, `%${conditions.keyword}%`);
  }
  if (conditions.status) {
    where.push('wo.status = ?');
    params.push(conditions.status);
  }
  if (conditions.type) {
    where.push('wo.type = ?');
    params.push(conditions.type);
  }
  if (conditions.priority) {
    where.push('wo.priority = ?');
    params.push(conditions.priority);
  }
  if (conditions.assignee) {
    where.push('wo.assignee = ?');
    params.push(conditions.assignee);
  }
  if (conditions.creator) {
    where.push('wo.creator = ?');
    params.push(conditions.creator);
  }
  return where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
}

// ============ 工单列表（支持分页/筛选） ============
// NOTE: This route must come AFTER specific paths like /stats, /categories, /export
// to avoid /:id matching 'stats' as an id.
router.get('/', (req, res) => {
  try {
    const {
      keyword, status, type, priority, assignee, creator,
      page = 1, pageSize = 20,
      sortField = 'created_at', sortOrder = 'DESC'
    } = req.query;
    const cappedPageSize = Math.min(parseInt(pageSize) || 20, 200);

    const params = [];
    let whereClause = buildWhere({ keyword, status, type, priority, assignee, creator }, params);

    // viewer角色只能看到自己创建的工单
    const role = req.user?.role;
    const username = req.user?.username;
    if (role === 'viewer') {
      params.push(username);
      const viewerCond = "(wo.creator = ? OR wo.creator IS NULL OR wo.creator = '')";
      whereClause = whereClause ? whereClause + ' AND ' + viewerCond : 'WHERE ' + viewerCond;
    }

    const validSortFields = ['created_at', 'updated_at', 'priority', 'status', 'workorder_code', 'due_date'];
    const sort = validSortFields.includes(sortField) ? sortField : 'created_at';
    const order = sortOrder === 'ASC' ? 'ASC' : 'DESC';
    const offset = (parseInt(page) - 1) * cappedPageSize;

    const totalResult = queryOne(`SELECT COUNT(*) as total FROM work_orders wo ${whereClause}`, params);
    const total = totalResult ? totalResult.total : 0;
    const totalPages = Math.ceil(total / cappedPageSize);

    const sql = `
      SELECT wo.*,
             ar.name as asset_name,
             ar.asset_code as asset_code
      FROM work_orders wo
      LEFT JOIN assets ar ON wo.asset_id = ar.id
      ${whereClause}
      ORDER BY wo.${sort} ${order}
      LIMIT ${cappedPageSize} OFFSET ${offset}
    `;

    const rows = queryAll(sql, params);

return res.json({
      success: true,
      data: rows,
      pagination: {
        page: parseInt(page),
        pageSize: cappedPageSize,
        total,
        totalPages
      }
    });
  } catch (err) {
    console.error('Error fetching workorders:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 工单统计数据 ============
router.get('/meta/stats', (req, res) => {
  try {
    const total = queryOne('SELECT COUNT(*) as total FROM work_orders');
    const byStatus = queryAll(`SELECT status, COUNT(*) as count FROM work_orders GROUP BY status`);
    const byPriority = queryAll(`SELECT priority, COUNT(*) as count FROM work_orders GROUP BY priority`);
    const byType = queryAll(`SELECT type, COUNT(*) as count FROM work_orders GROUP BY type`);
    const recent7Days = queryOne(`SELECT COUNT(*) as count FROM work_orders WHERE created_at >= datetime('now', '-7 days')`);
    const resolved7Days = queryOne(`SELECT COUNT(*) as count FROM work_orders WHERE resolved_at >= datetime('now', '-7 days')`);

    const statusMap = {};
    for (const s of byStatus) statusMap[s.status] = s.count;
    const priorityMap = {};
    for (const p of byPriority) priorityMap[p.priority] = p.count;
    const typeMap = {};
    for (const t of byType) typeMap[t.type] = t.count;

return res.json({
      success: true,
      data: {
        total: total ? total.total : 0,
        byStatus: statusMap,
        byPriority: priorityMap,
        byType: typeMap,
        recent7Days: recent7Days ? recent7Days.count : 0,
        resolved7Days: resolved7Days ? resolved7Days.count : 0
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Alias: /api/workorders/stats
router.get('/stats', (req, res) => {
  try {
    const total = queryOne('SELECT COUNT(*) as total FROM work_orders');
    const byStatus = queryAll(`SELECT status, COUNT(*) as count FROM work_orders GROUP BY status`);
    const byPriority = queryAll(`SELECT priority, COUNT(*) as count FROM work_orders GROUP BY priority`);
    const byType = queryAll(`SELECT type, COUNT(*) as count FROM work_orders GROUP BY type`);
    const pending = queryOne(`SELECT COUNT(*) as count FROM work_orders WHERE status IN ('pending','assigned')`);
    const processing = queryOne(`SELECT COUNT(*) as count FROM work_orders WHERE status = 'processing'`);
    const resolved = queryOne(`SELECT COUNT(*) as count FROM work_orders WHERE status IN ('pending_verify','resolved','closed')`);

    const statusMap = {};
    for (const s of byStatus) statusMap[s.status] = s.count;
    const priorityMap = {};
    for (const p of byPriority) priorityMap[p.priority] = p.count;
    const typeMap = {};
    for (const t of byType) typeMap[t.type] = t.count;

return res.json({
      success: true,
      data: {
        total: total ? total.total : 0,
        pending: pending ? pending.count : 0,
        processing: processing ? processing.count : 0,
        resolved: resolved ? resolved.count : 0,
        byStatus: statusMap,
        byPriority: priorityMap,
        byType: typeMap
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 工单分类列表 ============
router.get('/meta/categories', (req, res) => {
  const categories = [
    { value: 'incident', label: '故障报修' },
    { value: 'change', label: '变更申请' },
    { value: 'access', label: '权限申请' },
    { value: 'query', label: '问题咨询' },
    { value: 'optimization', label: '优化建议' },
  ];
return res.json({ success: true, data: categories });
});

// Alias: /api/workorders/categories
router.get('/categories', (req, res) => {
  const categories = [
    { value: 'incident', label: '故障报修' },
    { value: 'change', label: '变更申请' },
    { value: 'access', label: '权限申请' },
    { value: 'query', label: '问题咨询' },
    { value: 'optimization', label: '优化建议' },
  ];
return res.json({ success: true, data: categories });
});

// ============ 导出工单 ============
router.get('/export', (req, res) => {
  try {
    const { status, type, priority, keyword } = req.query;
    const params = [];
    const whereClause = buildWhere({ status, type, priority, keyword }, params);

    const rows = queryAll(`
      SELECT wo.workorder_code, wo.title, wo.type, wo.priority, wo.status,
             wo.creator, wo.assignee, wo.handler, wo.due_date,
             wo.resolved_at, wo.closed_at, wo.created_at, wo.updated_at,
             wo.trello_card_id, wo.trello_card_url,
             ar.name as asset_name, ar.asset_code as asset_code
      FROM work_orders wo
      LEFT JOIN assets ar ON wo.asset_id = ar.id
      ${whereClause}
      ORDER BY wo.created_at DESC
    `, params);

return res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 获取工单处理记录 ============
router.get('/:id/records', (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const records = queryAll(
      'SELECT * FROM workorder_records WHERE workorder_id = ? ORDER BY created_at ASC',
      [id]
    );
return res.json({ success: true, data: records });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 添加处理记录 ============
router.post('/:id/records', async (req, res) => {
  try {
    const now = new Date().toISOString();
    const id = parseInt(req.params.id);
    const { operator, action, content, before_status, after_status, visibility } = req.body;

    // visibility: 'public' (sync to Trello) or 'internal' (local only)
    const recordVisibility = visibility === 'internal' ? 'internal' : 'public';

    const existing = queryOne('SELECT * FROM work_orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Workorder not found' });
    }

    const result = runSql(
      `INSERT INTO workorder_records (workorder_id, operator, action, content, before_status, after_status, visibility, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, operator || 'system', action || 'comment', content || '', before_status || existing.status, after_status || existing.status, recordVisibility, now]
    );

    if (operator) {
      global.db.run('UPDATE work_orders SET handler = ?, updated_at = ? WHERE id = ?', [operator, now, id]);
    }

    logOperation(id, existing.workorder_code, action || 'comment', operator || 'system', content || '', before_status || '', after_status || '');
    
    // Sync public comments to Trello
    if (recordVisibility === 'public' && existing.trello_card_id) {
      const trelloService = getTrelloSyncService();
      if (trelloService?.trello?.isConfigured?.()) {
        try {
          await trelloService.syncCommentToTrello(existing, content, operator || 'system');
        } catch (e) {
          console.warn('[Workorder] Failed to sync comment to Trello:', e.message);
        }
      }
    }
    
    saveDatabase();

    const record = queryOne('SELECT * FROM workorder_records WHERE id = ?', [result.lastId]);
return res.json({ success: true, data: record });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 获取单个工单 ============
// NOTE: This route MUST come after specific paths like /stats, /categories, /export, /:id/records
router.get('/:id', (req, res) => {
  try {
    const sql = `
      SELECT wo.*,
             ar.name as asset_name,
             ar.asset_code as asset_code
      FROM work_orders wo
      LEFT JOIN assets ar ON wo.asset_id = ar.id
      WHERE wo.id = ?
    `;
    const workorder = queryOne(sql, [parseInt(req.params.id)]);

    if (!workorder) {
      return res.status(404).json({ success: false, error: 'Workorder not found' });
    }

    if (workorder.tags) {
      try { workorder.tags = JSON.parse(workorder.tags); } catch (e) {}
    }

return res.json({ success: true, data: workorder });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 创建工单 ============
router.post('/', opsMiddleware, async (req, res) => {
  try {
    const now = new Date().toISOString();
    const d = req.body;

    if (!d.title || !d.type) {
      return res.status(400).json({ success: false, error: 'title and type are required' });
    }

    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
    const countResult = queryOne(`SELECT COUNT(*) as cnt FROM work_orders WHERE workorder_code LIKE ?`, [`WO-${dateStr}%`]);
    const seq = String((countResult ? countResult.cnt : 0) + 1).padStart(4, '0');
    const workorderCode = `WO-${dateStr}-${seq}`;

    const fields = ['workorder_code', 'title', 'type', 'priority', 'status', 'description',
      'creator', 'creator_dept', 'assignee', 'handler', 'asset_id', 'asset_code',
      'due_date', 'tags', 'remarks', 'created_at', 'updated_at'];

    const values = [
      workorderCode,
      d.title,
      d.type,
      d.priority || 'medium',
      d.status || 'pending',
      d.description || '',
      d.creator || '',
      d.creator_dept || '',
      d.assignee || '',
      d.handler || '',
      d.asset_id || null,
      d.asset_code || '',
      d.due_date || '',
      d.tags ? JSON.stringify(d.tags) : '[]',
      d.remarks || '',
      now,
      now
    ];

    const sql = `INSERT INTO work_orders (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`;
    const result = runSql(sql, values);
    const workorderId = result.lastId;

    // Record creation
    global.db.run(`INSERT INTO workorder_records (workorder_id, operator, action, content, before_status, after_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [workorderId, d.creator || 'system', 'create', d.description || '创建工单', '', 'pending', now]);

    logOperation(workorderId, workorderCode, 'create', d.creator || 'system', `创建工单: ${d.title}`, '', 'pending');
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'create', 'workorder', workorderId, JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const newWorkorder = queryOne('SELECT * FROM work_orders WHERE id = ?', [workorderId]);
    
    // Trello 同步：创建卡片
    try {
      const trelloSync = getTrelloSyncService();
      if (trelloSync && trelloSync.enabled) {
        const trelloCard = await trelloSync.syncWorkorderToTrello(newWorkorder);
        if (trelloCard) {
          // 更新工单的 trello_card_id
          global.db.run('UPDATE work_orders SET trello_card_id = ?, trello_card_url = ? WHERE id = ?',
            [trelloCard.id, trelloCard.url, workorderId]);
          newWorkorder.trello_card_id = trelloCard.id;
          newWorkorder.trello_card_url = trelloCard.url;
          console.log(`[Trello] Card created for workorder ${workorderCode}: ${trelloCard.id}`);
        }
      }
    } catch (trelloErr) {
      console.error('[Trello] Sync failed:', trelloErr.message);
      // 不影响工单创建本身
    }
    
return res.json({ success: true, data: newWorkorder });
  } catch (err) {
    console.error('Error creating workorder:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 更新工单 ============
router.put('/:id', opsMiddleware, async (req, res) => {
  try {
    const now = new Date().toISOString();
    const id = parseInt(req.params.id);
    const d = req.body;

    const existing = queryOne('SELECT * FROM work_orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Workorder not found' });
    }

    const allowedFields = ['title', 'type', 'priority', 'status', 'description',
      'assignee', 'handler', 'asset_id', 'asset_code', 'due_date', 'tags', 'remarks'];
    const updates = [];
    const values = [];

    for (const field of allowedFields) {
      if (d[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(field === 'tags' ? JSON.stringify(d[field]) : d[field]);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid fields to update' });
    }

    updates.push('updated_at = ?');
    values.push(now);
    values.push(id);

    const sql = `UPDATE work_orders SET ${updates.join(',')} WHERE id = ?`;
    global.db.run(sql, values);

    logOperation(id, existing.workorder_code, 'update', d.operator || 'system',
      `更新工单: ${d.title || existing.title}`, existing.status, existing.status);
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'update', 'workorder', id, JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const updated = queryOne('SELECT * FROM work_orders WHERE id = ?', [id]);
    
    // Trello 同步：更新卡片
    try {
      const trelloSync = getTrelloSyncService();
      if (trelloSync && trelloSync.enabled && updated.trello_card_id) {
        await trelloSync.updateTrelloCard(updated);
        console.log(`[Trello] Card updated for workorder ${existing.workorder_code}`);
      }
    } catch (trelloErr) {
      console.error('[Trello] Update sync failed:', trelloErr.message);
    }
    
return res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Error updating workorder:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 删除工单 ============
router.delete('/:id', opsMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const existing = queryOne('SELECT * FROM work_orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Workorder not found' });
    }

    global.db.run('UPDATE work_orders SET deleted_at = datetime(\'now\') WHERE id = ?', [id]);

    logOperation(id, existing.workorder_code, 'delete', req.body.operator || 'system', `删除工单: ${existing.title}`, existing.status, '');
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'delete', 'workorder', id, JSON.stringify(existing), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    // Trello 同步：归档卡片
    try {
      const trelloSync = getTrelloSyncService();
      if (trelloSync && trelloSync.enabled && existing.trello_card_id) {
        await trelloSync.archiveTrelloCard(existing.trello_card_id);
        console.log(`[Trello] Card archived for workorder ${existing.workorder_code}`);
      }
    } catch (trelloErr) {
      console.error('[Trello] Archive failed:', trelloErr.message);
    }

return res.json({ success: true, data: { id } });
  } catch (err) {
    console.error('Error deleting workorder:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 更新工单状态 ============
// 工单状态流转规则白名单
const ALLOWED_TRANSITIONS = {
  pending:       ['assigned', 'processing'],
  assigned:      ['pending', 'processing'],
  processing:    ['pending_verify', 'resolved', 'pending'],
  pending_verify: ['resolved', 'processing'],  // 验收通过 或 打回重处理
  resolved:      ['closed', 'processing'],     // 关闭 或 重开启
  closed:        []                            // 终态
};

const VALID_STATUSES = ['pending', 'assigned', 'processing', 'pending_verify', 'resolved', 'closed'];

router.put('/:id/status', opsMiddleware, async (req, res) => {
  try {
    const now = new Date().toISOString();
    const id = parseInt(req.params.id);
    const { status, operator, content, action } = req.body;

    if (!status) {
      return res.status(400).json({ success: false, error: 'status is required' });
    }

    // 校验状态值合法性
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, error: `非法状态值: ${status}` });
    }

    const existing = queryOne('SELECT * FROM work_orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Workorder not found' });
    }

    const beforeStatus = existing.status;

    // 校验状态流转规则
    if (beforeStatus !== status) {
      const allowed = ALLOWED_TRANSITIONS[beforeStatus] || [];
      if (!allowed.includes(status)) {
        return res.status(400).json({
          success: false,
          error: `不允许的状态流转: ${beforeStatus} → ${status}（允许: ${allowed.join(',') || '无'}）`
        });
      }
    }

    // V-21: change类型工单需要审批才能resolved
    if (status === 'resolved') {
      const wo = queryOne('SELECT type, approval_status FROM work_orders WHERE id = ?', [id]);
      if (wo && wo.type === 'change' && wo.approval_status !== 'approved') {
        return res.status(400).json({ error: 'Change workorder requires approval before resolving' });
      }
    }

    let resolvedAt = existing.resolved_at;
    let closedAt = existing.closed_at;

    if (status === 'resolved' && !resolvedAt) {
      resolvedAt = now;
    }
    if (status === 'closed' && !closedAt) {
      closedAt = now;
    }
    // 打回重处理时，清空 resolved_at（重新处理不算已解决）
    if (status === 'processing' && beforeStatus === 'pending_verify') {
      resolvedAt = null;
    }

    const updates = ['status = ?', 'updated_at = ?'];
    const values = [status, now];

    if (resolvedAt !== undefined) {
      updates.push('resolved_at = ?');
      values.push(resolvedAt);
    }
    if (closedAt !== undefined) {
      updates.push('closed_at = ?');
      values.push(closedAt);
    }

    values.push(id);
    global.db.run(`UPDATE work_orders SET ${updates.join(',')} WHERE id = ?`, values);

    // 判断实际 action：打回用 reject，验收通过用 verify，其他用 status_change
    let logAction = action || 'status_change';
    if (!action) {
      if (beforeStatus === 'pending_verify' && status === 'resolved') {
        logAction = 'verify';      // 验收通过
      } else if (beforeStatus === 'pending_verify' && status === 'processing') {
        logAction = 'reject';     // 打回重处理
      } else if (beforeStatus !== status) {
        logAction = 'status_change';
      }
    }

    global.db.run(`INSERT INTO workorder_records (workorder_id, operator, action, content, before_status, after_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, operator || 'system', logAction, content || `状态变更为: ${status}`, beforeStatus, status, now]);

    logOperation(id, existing.workorder_code, logAction, operator || 'system',
      `状态变更: ${beforeStatus} → ${status}`, beforeStatus, status);
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'update', 'workorder', id, JSON.stringify({status, operator, content, action: logAction}), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const updated = queryOne('SELECT * FROM work_orders WHERE id = ?', [id]);
    
    // Trello 同步：移动卡片到对应列表
    try {
      const trelloSync = getTrelloSyncService();
      if (trelloSync && trelloSync.enabled && updated.trello_card_id) {
        await trelloSync.moveCardToList(updated.trello_card_id, status);
        console.log(`[Trello] Card moved to '${status}' list for workorder ${existing.workorder_code}`);
      }
    } catch (trelloErr) {
      console.error('[Trello] Move card failed:', trelloErr.message);
    }
    
return res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Error updating workorder status:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ V-21: 变更审批流 - 审批/拒绝 ============
router.post('/:id/approve', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;
    global.db.run(`UPDATE work_orders SET approval_status = 'approved', approved_by = ?, approved_at = ?, approval_comment = ?, updated_at = ? WHERE id = ?`,
      [req.user.username, new Date().toISOString(), comment || '', new Date().toISOString(), id]);
    saveDatabase();
return res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/reject', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;
    global.db.run(`UPDATE work_orders SET approval_status = 'rejected', approved_by = ?, approved_at = ?, approval_comment = ?, updated_at = ? WHERE id = ?`,
      [req.user.username, new Date().toISOString(), comment || '', new Date().toISOString(), id]);
    saveDatabase();
return res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
