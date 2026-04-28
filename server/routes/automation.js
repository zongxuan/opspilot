/**
 * P3 阶段新增 API：自动化规则管理
 * 路由: /api/automation/*
 */

const express = require('express');
const router = express.Router();
const automationEngine = require('../lib/automation-engine');

// ========== 初始化表（延迟到 DB ready 后）==========
let tablesInitialized = false;

function ensureTables() {
  if (!tablesInitialized && global.db) {
    automationEngine.initializeTables();
    tablesInitialized = true;
  }
}

// 确保表初始化的中间件
router.use((req, res, next) => {
  ensureTables();
  next();
});

// ========== 1. 获取所有规则 ==========
/**
 * GET /api/automation/rules
 */
router.get('/rules', (req, res) => {
  try {
    const { enabled_only } = req.query;
    const rules = automationEngine.getRules(enabled_only === 'true');
    res.json({ success: true, count: rules.length, data: rules });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 2. 创建规则 ==========
/**
 * @swagger
 * /api/automation/rules:
 *   post:
 *     summary: 创建自动化规则
 *     tags: [Automation]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AutomationRule'
 *     responses:
 *       200:
 *         description: 规则创建成功
 */
router.post('/rules', (req, res) => {
  try {
    const result = automationEngine.createRule(req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 3. 更新规则 ==========
/**
 * PUT /api/automation/rules/:id
 */
router.put('/rules/:id', (req, res) => {
  try {
    const result = automationEngine.updateRule(parseInt(req.params.id), req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 4. 删除规则 ==========
/**
 * DELETE /api/automation/rules/:id
 */
router.delete('/rules/:id', (req, res) => {
  try {
    const result = automationEngine.deleteRule(parseInt(req.params.id));
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 5. 手动触发规则 ==========
/**
 * POST /api/automation/trigger
 */
router.post('/trigger', (req, res) => {
  try {
    const { trigger_type, trigger_data } = req.body;

    if (!trigger_type) {
      return res.status(400).json({ success: false, error: 'trigger_type is required' });
    }

    const executions = automationEngine.processTrigger(trigger_type, trigger_data || {});
    res.json({ success: true, triggered: executions.length, executions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 6. 获取执行历史 ==========
/**
 * GET /api/automation/executions
 */
router.get('/executions', (req, res) => {
  try {
    const { limit, rule_id } = req.query;
    const history = automationEngine.getExecutionHistory(
      parseInt(limit) || 50,
      rule_id ? parseInt(rule_id) : null
    );
    res.json({ success: true, count: history.length, data: history });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 7. 获取待审批列表 ==========
/**
 * GET /api/automation/pending-approvals
 */
router.get('/pending-approvals', (req, res) => {
  try {
    const pending = automationEngine.getPendingApprovals();
    res.json({ success: true, count: pending.length, data: pending });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 8. 批准执行 ==========
/**
 * POST /api/automation/approve/:executionId
 */
router.post('/approve/:executionId', (req, res) => {
  try {
    const { approved_by } = req.body;
    const result = automationEngine.approveExecution(
      parseInt(req.params.executionId),
      approved_by || 'system'
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 9. 拒绝执行 ==========
/**
 * POST /api/automation/reject/:executionId
 */
router.post('/reject/:executionId', (req, res) => {
  try {
    const { rejected_by, reason } = req.body;
    const result = automationEngine.rejectExecution(
      parseInt(req.params.executionId),
      rejected_by || 'system',
      reason || 'No reason provided'
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 10. 回滚执行 ==========
/**
 * POST /api/automation/rollback/:executionId
 */
router.post('/rollback/:executionId', (req, res) => {
  try {
    const result = automationEngine.rollbackExecution(parseInt(req.params.executionId));
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 11. 测试条件评估 ==========
/**
 * POST /api/automation/test-conditions
 */
router.post('/test-conditions', (req, res) => {
  try {
    const { conditions, context } = req.body;

    if (!conditions || !context) {
      return res.status(400).json({ success: false, error: 'conditions and context are required' });
    }

    const result = automationEngine.evaluateConditions(conditions, context);
    res.json({ success: true, conditions_met: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 12. 创建默认规则 ==========
/**
 * POST /api/automation/init-default-rules
 */
router.post('/init-default-rules', (req, res) => {
  try {
    const defaultRules = [
      {
        name: 'P1 告警自动升级',
        description: 'P1 级别告警自动升级到值班负责人',
        trigger_type: 'alert_created',
        trigger_config: {},
        conditions: [
          { field: 'severity', operator: 'equals', value: 'critical' }
        ],
        actions: [
          { type: 'escalate', config: { target: 'oncall_lead' } },
          { type: 'log', config: { message: 'P1 告警 {{alertname}} 已自动升级' } }
        ],
        requires_approval: false,
        max_executions_per_hour: 20
      },
      {
        name: '重复告警自动降噪',
        description: '同一告警 1 小时内重复出现时，自动合并',
        trigger_type: 'alert_created',
        trigger_config: {},
        conditions: [
          { field: 'is_duplicate', operator: 'equals', value: true }
        ],
        actions: [
          { type: 'log', config: { message: '重复告警已自动降噪: {{alertname}}' } }
        ],
        requires_approval: false,
        max_executions_per_hour: 100
      },
      {
        name: '服务不可用自动通知',
        description: '服务可用性低于阈值时自动通知相关负责人',
        trigger_type: 'sla_breach',
        trigger_config: {},
        conditions: [
          { field: 'metric_type', operator: 'equals', value: 'availability' },
          { field: 'current_value', operator: '<', value: 99.5 }
        ],
        actions: [
          { type: 'send_notification', config: { channel: 'feishu', template: 'sla_breach_warning' } },
          { type: 'log', config: { message: 'SLA 预警: {{service_name}} 可用性 {{current_value}}%' } }
        ],
        requires_approval: false,
        max_executions_per_hour: 10
      },
      {
        name: '高危操作需审批',
        description: '高危自动化操作需要二次审批',
        trigger_type: 'manual',
        trigger_config: {},
        conditions: [
          { field: 'risk_level', operator: 'equals', value: 'high' }
        ],
        actions: [
          { type: 'webhook', config: { url: '/api/internal/high-risk-action' } }
        ],
        requires_approval: true,
        approval_timeout_minutes: 60,
        max_executions_per_hour: 5
      }
    ];

    const results = [];
    for (const rule of defaultRules) {
      try {
        const result = automationEngine.createRule(rule);
        results.push({ name: rule.name, success: true });
      } catch (err) {
        results.push({ name: rule.name, success: false, error: err.message });
      }
    }

    res.json({ success: true, created: results.filter(r => r.success).length, results });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 13. 获取规则统计 ==========
/**
 * GET /api/automation/stats
 */
router.get('/stats', (req, res) => {
  try {
    const rules = automationEngine.getRules();

    const stats = {
      total_rules: rules.length,
      enabled_rules: rules.filter(r => r.enabled).length,
      requires_approval: rules.filter(r => r.requires_approval).length,
      total_executions: rules.reduce((sum, r) => sum + (r.execution_count || 0), 0)
    };

    res.json({ success: true, stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ========== 14. 审批人配置 ==========
/**
 * GET /api/automation/approvers
 * 获取审批人列表
 */
router.get('/approvers', (req, res) => {
  try {
    const { rule_type } = req.query;
    const approvers = automationEngine.getApprovers(rule_type);
    res.json({ success: true, count: approvers.length, data: approvers });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/automation/approvers
 * 添加审批人
 */
router.post('/approvers', (req, res) => {
  try {
    const { rule_type, user_id, username, priority } = req.body;
    if (!user_id || !username) {
      return res.status(400).json({ success: false, error: 'user_id and username are required' });
    }
    const result = automationEngine.addApprover({ rule_type, user_id, username, priority });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/automation/approvers/:id
 * 更新审批人
 */
router.put('/approvers/:id', (req, res) => {
  try {
    const result = automationEngine.updateApprover(parseInt(req.params.id), req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/automation/approvers/:id
 * 移除审批人
 */
router.delete('/approvers/:id', (req, res) => {
  try {
    const result = automationEngine.removeApprover(parseInt(req.params.id));
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
