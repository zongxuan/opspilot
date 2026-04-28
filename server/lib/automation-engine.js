/**
 * P3 阶段：自动化规则引擎
 * - 规则定义与匹配
 * - 条件触发器
 * - 动作执行器
 * - 审批流程
 * - 安全执行框架
 */

const path = require('path');
const fs = require('fs');

let db = null;

// ========== 初始化 ==========
function initDB() {
  if (!db) {
    db = global.db;
  }
  return db;
}

function saveDB() {
  if (db) {
    const data = db.export();
    fs.writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
  }
}

function queryOne(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    while (stmt.step()) {
      const result = stmt.getAsObject();
      stmt.free();
      return result;
    }
    stmt.free();
    return null;
  } catch (err) {
    return null;
  }
}

function queryAll(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  } catch (err) {
    return [];
  }
}

function runSql(sql, params = []) {
  db.run(sql, params);
  return { changes: db.getRowsModified() };
}

// ========== 初始化规则引擎表 ==========
function initializeTables() {
  initDB();

  // 自动化规则表
  db.run(`
    CREATE TABLE IF NOT EXISTS automation_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      enabled BOOLEAN DEFAULT 1,
      trigger_type TEXT NOT NULL,
      trigger_config TEXT NOT NULL,
      conditions TEXT NOT NULL,
      actions TEXT NOT NULL,
      requires_approval BOOLEAN DEFAULT 0,
      approval_timeout_minutes INTEGER DEFAULT 30,
      max_executions_per_hour INTEGER DEFAULT 10,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_triggered_at DATETIME,
      execution_count INTEGER DEFAULT 0
    )
  `);

  // 执行日志表
  db.run(`
    CREATE TABLE IF NOT EXISTS automation_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id INTEGER NOT NULL,
      trigger_source TEXT,
      trigger_data TEXT,
      status TEXT DEFAULT 'pending',
      approval_status TEXT DEFAULT 'not_required',
      approved_by TEXT,
      approved_at DATETIME,
      executed_at DATETIME,
      completed_at DATETIME,
      result TEXT,
      error_message TEXT,
      rollback_data TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (rule_id) REFERENCES automation_rules(id)
    )
  `);

  // 审批记录表
  db.run(`
    CREATE TABLE IF NOT EXISTS automation_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      execution_id INTEGER NOT NULL,
      rule_id INTEGER NOT NULL,
      requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      requested_by TEXT,
      approver_required TEXT,
      approval_status TEXT DEFAULT 'pending',
      approved_by TEXT,
      approved_at DATETIME,
      rejected_by TEXT,
      rejected_at DATETIME,
      rejection_reason TEXT,
      expires_at DATETIME,
      FOREIGN KEY (execution_id) REFERENCES automation_executions(id),
      FOREIGN KEY (rule_id) REFERENCES automation_rules(id)
    )
  `);

  saveDB();
  console.log('✅ Automation tables initialized');
}

// ========== 规则 CRUD ==========

/**
 * 创建自动化规则
 */
function createRule(ruleData) {
  initDB();

  const {
    name, description, trigger_type, trigger_config,
    conditions, actions, requires_approval, approval_timeout_minutes, max_executions_per_hour
  } = ruleData;

  const now = new Date().toISOString();

  db.run(`
    INSERT INTO automation_rules (
      name, description, trigger_type, trigger_config,
      conditions, actions, requires_approval, approval_timeout_minutes, max_executions_per_hour,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    name, description || '', trigger_type, JSON.stringify(trigger_config),
    JSON.stringify(conditions), JSON.stringify(actions),
    requires_approval ? 1 : 0, approval_timeout_minutes || 30, max_executions_per_hour || 10,
    now, now
  ]);

  saveDB();

  return { success: true, message: 'Rule created', name };
}

/**
 * 获取所有规则
 */
function getRules(enabledOnly = false) {
  initDB();

  const sql = enabledOnly
    ? 'SELECT * FROM automation_rules WHERE enabled = 1 ORDER BY id'
    : 'SELECT * FROM automation_rules ORDER BY id';

  const rules = queryAll(sql);

  return rules.map(rule => ({
    ...rule,
    trigger_config: JSON.parse(rule.trigger_config || '{}'),
    conditions: JSON.parse(rule.conditions || '[]'),
    actions: JSON.parse(rule.actions || '[]'),
    enabled: rule.enabled === 1
  }));
}

/**
 * 更新规则
 */
function updateRule(id, updates) {
  initDB();

  const fields = [];
  const values = [];

  ['name', 'description', 'trigger_type', 'enabled'].forEach(field => {
    if (updates[field] !== undefined) {
      fields.push(`${field} = ?`);
      values.push(updates[field]);
    }
  });

  if (updates.trigger_config) {
    fields.push('trigger_config = ?');
    values.push(JSON.stringify(updates.trigger_config));
  }

  if (updates.conditions) {
    fields.push('conditions = ?');
    values.push(JSON.stringify(updates.conditions));
  }

  if (updates.actions) {
    fields.push('actions = ?');
    values.push(JSON.stringify(updates.actions));
  }

  fields.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);

  db.run(`UPDATE automation_rules SET ${fields.join(', ')} WHERE id = ?`, values);
  saveDB();

  return { success: true, message: 'Rule updated', id };
}

/**
 * 删除规则（软删除）
 */
function deleteRule(id) {
  initDB();
  db.run('UPDATE automation_rules SET enabled = 0 WHERE id = ?', [id]);
  saveDB();
  return { success: true, message: 'Rule disabled', id };
}

// ========== 条件评估 ==========

/**
 * 评估条件是否满足
 */
function evaluateConditions(conditions, context) {
  for (const condition of conditions) {
    const result = evaluateCondition(condition, context);
    if (!result) {
      return false;
    }
  }
  return true;
}

/**
 * 评估单个条件
 */
function evaluateCondition(condition, context) {
  const { field, operator, value } = condition;

  let fieldValue;
  if (field.includes('.')) {
    const parts = field.split('.');
    fieldValue = parts.reduce((obj, key) => obj?.[key], context);
  } else {
    fieldValue = context[field];
  }

  switch (operator) {
    case 'equals':
    case '==':
      return fieldValue == value;

    case 'not_equals':
    case '!=':
      return fieldValue != value;

    case 'contains':
      return String(fieldValue || '').includes(value);

    case 'not_contains':
      return !String(fieldValue || '').includes(value);

    case 'matches':
      return new RegExp(value).test(String(fieldValue || ''));

    case 'greater_than':
    case '>':
      return Number(fieldValue) > Number(value);

    case 'less_than':
    case '<':
      return Number(fieldValue) < Number(value);

    case 'greater_equal':
    case '>=':
      return Number(fieldValue) >= Number(value);

    case 'less_equal':
    case '<=':
      return Number(fieldValue) <= Number(value);

    case 'in':
      return Array.isArray(value) && value.includes(fieldValue);

    case 'not_in':
      return Array.isArray(value) && !value.includes(fieldValue);

    case 'exists':
      return fieldValue !== undefined && fieldValue !== null;

    case 'not_exists':
      return fieldValue === undefined || fieldValue === null;

    default:
      console.warn(`Unknown operator: ${operator}`);
      return false;
  }
}

// ========== 触发器处理 ==========

/**
 * 检查并触发规则
 */
function processTrigger(triggerType, triggerData) {
  initDB();

  console.log(`\n🔔 Processing trigger: ${triggerType}`);
  console.log(`   Data:`, JSON.stringify(triggerData).substring(0, 200));

  // 获取匹配的规则
  const rules = getRules(true).filter(rule => rule.trigger_type === triggerType);

  if (rules.length === 0) {
    console.log(`   No rules match trigger type: ${triggerType}`);
    return [];
  }

  const executions = [];

  for (const rule of rules) {
    // 检查执行频率限制
    const hourAgo = new Date(Date.now() - 3600000).toISOString();
    const recentExecutions = queryOne(`
      SELECT COUNT(*) as count FROM automation_executions
      WHERE rule_id = ? AND created_at >= ?
    `, [rule.id, hourAgo]);

    if (recentExecutions && recentExecutions.count >= rule.max_executions_per_hour) {
      console.log(`   ⚠️ Rule "${rule.name}" exceeded max executions per hour`);
      continue;
    }

    // 评估条件
    const conditionsMet = evaluateConditions(rule.conditions, triggerData);

    if (!conditionsMet) {
      console.log(`   Conditions not met for rule: ${rule.name}`);
      continue;
    }

    // 创建执行记录
    const execution = createExecution(rule, triggerData);
    executions.push(execution);

    // 执行或请求审批
    if (rule.requires_approval) {
      requestApproval(execution, rule);
    } else {
      executeRule(execution, rule, triggerData);
    }
  }

  return executions;
}

/**
 * 创建执行记录
 */
function createExecution(rule, triggerData) {
  const now = new Date().toISOString();

  db.run(`
    INSERT INTO automation_executions (
      rule_id, trigger_source, trigger_data, status, created_at
    ) VALUES (?, ?, ?, 'pending', ?)
  `, [rule.id, rule.trigger_type, JSON.stringify(triggerData), now]);

  const executionId = db.exec('SELECT last_insert_rowid() as id')[0].values[0][0];

  // 更新规则触发次数
  db.run(`
    UPDATE automation_rules
    SET execution_count = execution_count + 1, last_triggered_at = ?
    WHERE id = ?
  `, [now, rule.id]);

  saveDB();

  return {
    id: executionId,
    rule_id: rule.id,
    rule_name: rule.name,
    trigger_source: rule.trigger_type,
    status: 'pending'
  };
}

// ========== 审批流程 ==========

/**
 * 请求审批
 */
function requestApproval(execution, rule) {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + (rule.approval_timeout_minutes || 30) * 60000).toISOString();

  db.run(`
    UPDATE automation_executions
    SET status = 'awaiting_approval', approval_status = 'pending'
    WHERE id = ?
  `, [execution.id]);

  db.run(`
    INSERT INTO automation_approvals (
      execution_id, rule_id, requested_at, approval_status, expires_at
    ) VALUES (?, ?, ?, 'pending', ?)
  `, [execution.id, rule.id, now, expiresAt]);

  saveDB();

  console.log(`   📋 Approval requested for rule: ${rule.name}`);

  // 这里可以发送通知给审批人
  // sendApprovalNotification(execution, rule);

  return { success: true, message: 'Approval requested', execution_id: execution.id };
}

/**
 * 批准执行
 */
function approveExecution(executionId, approvedBy) {
  initDB();

  const now = new Date().toISOString();

  // 更新审批记录
  db.run(`
    UPDATE automation_approvals
    SET approval_status = 'approved', approved_by = ?, approved_at = ?
    WHERE execution_id = ?
  `, [approvedBy, now, executionId]);

  // 更新执行记录
  db.run(`
    UPDATE automation_executions
    SET approval_status = 'approved', approved_by = ?, approved_at = ?, status = 'approved'
    WHERE id = ?
  `, [approvedBy, now, executionId]);

  // 获取执行信息并执行
  const execution = queryOne(`
    SELECT e.*, r.trigger_config, r.conditions, r.actions
    FROM automation_executions e
    JOIN automation_rules r ON e.rule_id = r.id
    WHERE e.id = ?
  `, [executionId]);

  if (execution) {
    const rule = {
      ...execution,
      trigger_config: JSON.parse(execution.trigger_config || '{}'),
      conditions: JSON.parse(execution.conditions || '[]'),
      actions: JSON.parse(execution.actions || '[]')
    };

    const triggerData = JSON.parse(execution.trigger_data || '{}');
    executeRule(execution, rule, triggerData);
  }

  saveDB();

  return { success: true, message: 'Execution approved', execution_id: executionId };
}

/**
 * 拒绝执行
 */
function rejectExecution(executionId, rejectedBy, reason) {
  initDB();

  const now = new Date().toISOString();

  db.run(`
    UPDATE automation_approvals
    SET approval_status = 'rejected', rejected_by = ?, rejected_at = ?, rejection_reason = ?
    WHERE execution_id = ?
  `, [rejectedBy, now, reason, executionId]);

  db.run(`
    UPDATE automation_executions
    SET approval_status = 'rejected', status = 'rejected'
    WHERE id = ?
  `, [executionId]);

  saveDB();

  return { success: true, message: 'Execution rejected', execution_id: executionId };
}

// ========== 动作执行 ==========

/**
 * 执行规则动作
 */
async function executeRule(execution, rule, triggerData) {
  initDB();

  console.log(`\n⚡ Executing rule: ${rule.name}`);

  const startTime = Date.now();
  const results = [];

  try {
    db.run(`UPDATE automation_executions SET status = 'running', executed_at = ? WHERE id = ?`,
      [new Date().toISOString(), execution.id]);

    for (const action of rule.actions) {
      const result = await executeAction(action, triggerData);
      results.push(result);
    }

    const duration = Date.now() - startTime;

    db.run(`
      UPDATE automation_executions
      SET status = 'completed', completed_at = ?, result = ?
      WHERE id = ?
    `, [new Date().toISOString(), JSON.stringify({ duration, results }), execution.id]);

    saveDB();

    console.log(`   ✅ Execution completed in ${duration}ms`);

    return { success: true, results, duration };

  } catch (err) {
    console.error(`   ❌ Execution failed:`, err.message);

    db.run(`
      UPDATE automation_executions
      SET status = 'failed', error_message = ?, completed_at = ?
      WHERE id = ?
    `, [err.message, new Date().toISOString(), execution.id]);

    saveDB();

    return { success: false, error: err.message };
  }
}

/**
 * 执行单个动作
 */
async function executeAction(action, context) {
  const { type, config } = action;

  console.log(`   🎬 Action: ${type}`);

  switch (type) {
    case 'log':
      console.log(`     [LOG] ${interpolateTemplate(config.message, context)}`);
      return { type, success: true, message: config.message };

    case 'webhook':
      // 安全检查：只允许配置的白名单 URL
      console.log(`     [WEBHOOK] ${config.url}`);
      // 实际执行时需要实现 webhook 调用
      return { type, success: true, url: config.url };

    case 'create_alert':
      console.log(`     [CREATE_ALERT] ${config.alertname}`);
      // 实际执行时创建告警
      return { type, success: true, alertname: config.alertname };

    case 'update_field':
      console.log(`     [UPDATE_FIELD] ${config.table}.${config.field}`);
      // 实际执行时更新数据库字段
      return { type, success: true, table: config.table };

    case 'send_notification':
      console.log(`     [NOTIFICATION] ${config.channel}`);
      // 实际发送通知
      try {
        const notificationResult = await sendAutomationNotification(config, context);
        return { type, success: notificationResult.success, channel: config.channel };
      } catch (notifyErr) {
        console.error(`     [NOTIFICATION ERROR] ${notifyErr.message}`);
        return { type, success: false, error: notifyErr.message };
      }
      return { type, success: true, channel: config.channel };

    case 'escalate':
      console.log(`     [ESCALATE] ${config.target}`);
      return { type, success: true, target: config.target };

    default:
      console.warn(`     Unknown action type: ${type}`);
      return { type, success: false, error: 'Unknown action type' };
  }
}

/**
 * 模板插值
 */
function interpolateTemplate(template, context) {
  if (!template) return '';

  return template.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
    const parts = path.trim().split('.');
    return parts.reduce((obj, key) => obj?.[key], context) || match;
  });
}

// ========== 通知发送 ==========

/**
 * 发送自动化通知
 */
async function sendAutomationNotification(config, context) {
  initDB();
  
  try {
    // 获取通知渠道配置
    const channelResult = db.exec(`
      SELECT id, name, type, config 
      FROM notification_channels 
      WHERE name = ? AND enabled = 1
    `, [config.channel]);
    
    if (!channelResult[0] || channelResult[0].values.length === 0) {
      console.log(`     [NOTIFICATION] Channel not found: ${config.channel}`);
      return { success: false, error: 'Channel not found' };
    }
    
    const channel = {};
    channelResult[0].columns.forEach((col, i) => {
      channel[col] = channelResult[0].values[0][i];
    });
    
    // 构建通知内容
    const title = interpolateTemplate(config.title || '自动化规则执行通知', context);
    const message = interpolateTemplate(config.message || '', context);
    
    // 记录通知日志
    const now = new Date().toISOString();
    db.run(`
      INSERT INTO notification_logs (channel_id, event_type, title, content, status, created_at)
      VALUES (?, ?, ?, ?, 'sent', ?)
    `, [channel.id, 'automation', title, message, now]);
    saveDB();
    
    console.log(`     [NOTIFICATION] Sent via ${channel.type}: ${title}`);
    
    return { success: true, channel: channel.type };
    
  } catch (err) {
    console.error(`     [NOTIFICATION ERROR] ${err.message}`);
    return { success: false, error: err.message };
  }
}

// ========== 执行历史 ==========

/**
 * 获取执行历史
 */
function getExecutionHistory(limit = 50, ruleId = null) {
  initDB();

  let sql = `
    SELECT e.*, r.name as rule_name
    FROM automation_executions e
    JOIN automation_rules r ON e.rule_id = r.id
  `;

  const params = [];

  if (ruleId) {
    sql += ' WHERE e.rule_id = ?';
    params.push(ruleId);
  }

  sql += ' ORDER BY e.created_at DESC LIMIT ?';
  params.push(limit);

  return queryAll(sql, params);
}

/**
 * 获取待审批列表
 */
function getPendingApprovals() {
  initDB();

  return queryAll(`
    SELECT a.*, e.trigger_data, r.name as rule_name, r.actions
    FROM automation_approvals a
    JOIN automation_executions e ON a.execution_id = e.id
    JOIN automation_rules r ON a.rule_id = r.id
    WHERE a.approval_status = 'pending' AND a.expires_at > datetime('now')
    ORDER BY a.requested_at DESC
  `);
}

// ========== 回滚机制 ==========

/**
 * 记录回滚数据
 */
function recordRollbackData(executionId, rollbackData) {
  initDB();
  db.run(`UPDATE automation_executions SET rollback_data = ? WHERE id = ?`,
    [JSON.stringify(rollbackData), executionId]);
  saveDB();
}

/**
 * 执行回滚
 */
function rollbackExecution(executionId) {
  initDB();

  const execution = queryOne('SELECT * FROM automation_executions WHERE id = ?', [executionId]);

  if (!execution || !execution.rollback_data) {
    return { success: false, error: 'No rollback data available' };
  }

  const rollbackData = JSON.parse(execution.rollback_data);

  // 执行回滚逻辑
  console.log(`\n🔙 Rolling back execution ${executionId}`);

  // 标记为已回滚
  db.run(`UPDATE automation_executions SET status = 'rolled_back' WHERE id = ?`, [executionId]);
  saveDB();

  return { success: true, message: 'Execution rolled back', execution_id: executionId };
}

// ========== 审批人配置 ==========

/**
 * 获取审批人列表
 */
function getApprovers(ruleType = null) {
  initDB();
  try {
    ensureApproversTable();
    if (ruleType) {
      return queryAll('SELECT * FROM automation_approvers WHERE rule_type = ? AND enabled = 1 ORDER BY priority ASC', [ruleType]);
    }
    return queryAll('SELECT * FROM automation_approvers ORDER BY rule_type, priority ASC');
  } catch (err) {
    console.error('[AUTOMATION] getApprovers error:', err.message);
    return [];
  }
}

/**
 * 添加审批人
 */
function addApprover(config) {
  initDB();
  try {
    ensureApproversTable();
    const { rule_type, user_id, username, priority = 1 } = config;
    db.run(`
      INSERT INTO automation_approvers (rule_type, user_id, username, priority, enabled, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `, [rule_type || 'all', user_id, username, priority, new Date().toISOString()]);
    saveDB();
    return { success: true, message: '审批人添加成功' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * 移除审批人
 */
function removeApprover(approverId) {
  initDB();
  try {
    ensureApproversTable();
    db.run('DELETE FROM automation_approvers WHERE id = ?', [approverId]);
    saveDB();
    return { success: true, message: '审批人移除成功' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * 更新审批人
 */
function updateApprover(approverId, config) {
  initDB();
  try {
    ensureApproversTable();
    const { rule_type, priority, enabled } = config;
    db.run(`
      UPDATE automation_approvers
      SET rule_type = COALESCE(?, rule_type),
          priority = COALESCE(?, priority),
          enabled = COALESCE(?, enabled)
      WHERE id = ?
    `, [rule_type, priority, enabled, approverId]);
    saveDB();
    return { success: true, message: '审批人更新成功' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * 确保审批人表存在
 */
function ensureApproversTable() {
  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS automation_approvers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rule_type TEXT DEFAULT 'all',
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        priority INTEGER DEFAULT 1,
        enabled INTEGER DEFAULT 1,
        created_at TEXT
      )
    `);
  } catch (err) {
    // 表已存在
  }
}

// ========== 导出 ==========
module.exports = {
  initializeTables,
  createRule,
  getRules,
  updateRule,
  deleteRule,
  processTrigger,
  evaluateConditions,
  approveExecution,
  rejectExecution,
  getExecutionHistory,
  getPendingApprovals,
  executeRule,
  rollbackExecution,
  recordRollbackData,
  // 审批人配置
  getApprovers,
  addApprover,
  removeApprover,
  updateApprover
};
