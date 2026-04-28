/**
 * 告警规则管理 API
 * P1-7: 告警规则 CRUD API
 */

const express = require('express');
const { authMiddleware, opsMiddleware } = require('../middleware/auth');
const { saveDatabase, queryAll, queryOne, queryCount } = require('../lib/db-helpers');
const { success, error, badRequest, notFound } = require('../lib/response');

const router = express.Router();

/**
 * @swagger
 * /api/alert-rules:
 *   get:
 *     summary: 获取告警规则列表
 *     tags: [AlertRules]
 */
router.get('/', authMiddleware, (req, res) => {
  try {
    const { page = 1, limit = 50, enabled, severity, search } = req.query;
    const cappedLimit = Math.min(parseInt(limit) || 50, 200);
    const offset = (parseInt(page) - 1) * cappedLimit;

    const conditions = ['1=1'];
    const params = [];

    if (enabled !== undefined) {
      conditions.push('enabled = ?');
      params.push(enabled === 'true' || enabled === '1' ? 1 : 0);
    }
    if (severity) {
      conditions.push('severity = ?');
      params.push(severity);
    }
    if (search) {
      conditions.push('(name LIKE ? OR description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    const where = conditions.join(' AND ');

    // 获取总数
    const total = queryCount('alert_rules', where, params);

    // 获取列表
    const rules = queryAll(`
      SELECT * FROM alert_rules
      WHERE ${where}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `, [...params, cappedLimit, offset]);

    // 解析 JSON 字段
    rules.forEach(rule => {
      if (rule.channels) try { rule.channels = JSON.parse(rule.channels); } catch (e) { rule.channels = []; }
    });

    return success(res, { data: rules, total, page: parseInt(page), limit: cappedLimit });
  } catch (err) {
    console.error('List alert rules error:', err);
    return error(res, 500, err.message, 'LIST_ALERT_RULES_ERROR');
  }
});

/**
 * @swagger
 * /api/alert-rules/:id:
 *   get:
 *     summary: 获取告警规则详情
 *     tags: [AlertRules]
 */
router.get('/:id', authMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const rule = queryOne('SELECT * FROM alert_rules WHERE id = ?', [id]);

    if (!rule) {
      return notFound(res, '告警规则不存在');
    }

    // 解析 JSON 字段
    if (rule.channels) try { rule.channels = JSON.parse(rule.channels); } catch (e) { rule.channels = []; }

    // 获取关联的告警条件
    const conditions = queryAll(
      'SELECT * FROM alert_conditions WHERE rule_id = ? ORDER BY condition_order',
      [id]
    );

    rule.conditions = conditions;

    return success(res, { data: rule });
  } catch (err) {
    console.error('Get alert rule error:', err);
    return error(res, 500, err.message, 'GET_ALERT_RULE_ERROR');
  }
});

/**
 * @swagger
 * /api/alert-rules:
 *   post:
 *     summary: 创建告警规则
 *     tags: [AlertRules]
 */
router.post('/', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const {
      name, description, condition_type, metric_name, expr,
      threshold, operator, severity, duration_sec, channels,
      auto_create_wo, wo_template_id, enabled, conditions
    } = req.body;

    if (!name || !condition_type || !metric_name || !severity) {
      return badRequest(res, 'name, condition_type, metric_name, severity 是必填字段');
    }

    // 验证 severity
    const validSeverities = ['critical', 'warning', 'info'];
    if (!validSeverities.includes(severity)) {
      return badRequest(res, `severity 必须是: ${validSeverities.join(', ')}`);
    }

    const now = new Date().toISOString();
    const username = req.user?.username || 'unknown';

    // 插入主规则
    global.db.run(`
      INSERT INTO alert_rules (
        name, description, condition_type, metric_name, expr,
        threshold, operator, severity, duration_sec, channels,
        auto_create_wo, wo_template_id, enabled, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      name, description || '', condition_type, metric_name, expr || null,
      threshold || null, operator || '>', severity, duration_sec || 60,
      JSON.stringify(channels || []), auto_create_wo ? 1 : 0, wo_template_id || null,
      enabled !== false ? 1 : 0, username, now, now
    ]);

    const idResult = global.db.exec('SELECT last_insert_rowid()');
    const ruleId = idResult[0]?.values[0]?.[0];

    // 插入告警条件（如果有）
    if (conditions && Array.isArray(conditions)) {
      conditions.forEach((cond, index) => {
        global.db.run(`
          INSERT INTO alert_conditions (
            rule_id, condition_order, metric_name, operator, threshold, threshold_str,
            for_duration, aggregation, aggregation_window, logic_op, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          ruleId, index, cond.metric_name, cond.operator || '>',
          cond.threshold || null, cond.threshold_str || null,
          cond.for_duration || 60, cond.aggregation || 'avg',
          cond.aggregation_window || 300, cond.logic_op || 'AND', now
        ]);
      });
    }

    saveDatabase();

    return success(res, { id: ruleId }, '告警规则创建成功');
  } catch (err) {
    console.error('Create alert rule error:', err);
    return error(res, 500, err.message, 'CREATE_ALERT_RULE_ERROR');
  }
});

/**
 * @swagger
 * /api/alert-rules/:id:
 *   put:
 *     summary: 更新告警规则
 *     tags: [AlertRules]
 */
router.put('/:id', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const {
      name, description, condition_type, metric_name, expr,
      threshold, operator, severity, duration_sec, channels,
      auto_create_wo, wo_template_id, enabled, conditions
    } = req.body;

    // 检查是否存在
    const existing = queryOne('SELECT id FROM alert_rules WHERE id = ?', [id]);
    if (!existing) {
      return notFound(res, '告警规则不存在');
    }

    const now = new Date().toISOString();

    // 更新主规则
    global.db.run(`
      UPDATE alert_rules SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        condition_type = COALESCE(?, condition_type),
        metric_name = COALESCE(?, metric_name),
        expr = COALESCE(?, expr),
        threshold = COALESCE(?, threshold),
        operator = COALESCE(?, operator),
        severity = COALESCE(?, severity),
        duration_sec = COALESCE(?, duration_sec),
        channels = COALESCE(?, channels),
        auto_create_wo = COALESCE(?, auto_create_wo),
        wo_template_id = COALESCE(?, wo_template_id),
        enabled = COALESCE(?, enabled),
        updated_at = ?
      WHERE id = ?
    `, [
      name, description, condition_type, metric_name, expr,
      threshold, operator, severity, duration_sec,
      channels ? JSON.stringify(channels) : null,
      auto_create_wo !== undefined ? (auto_create_wo ? 1 : 0) : null,
      wo_template_id, enabled !== undefined ? (enabled ? 1 : 0) : null,
      now, id
    ]);

    // 更新告警条件（如果提供了）
    if (conditions && Array.isArray(conditions)) {
      // 删除旧条件
      global.db.run('DELETE FROM alert_conditions WHERE rule_id = ?', [id]);

      // 插入新条件
      conditions.forEach((cond, index) => {
        global.db.run(`
          INSERT INTO alert_conditions (
            rule_id, condition_order, metric_name, operator, threshold, threshold_str,
            for_duration, aggregation, aggregation_window, logic_op, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          id, index, cond.metric_name, cond.operator || '>',
          cond.threshold || null, cond.threshold_str || null,
          cond.for_duration || 60, cond.aggregation || 'avg',
          cond.aggregation_window || 300, cond.logic_op || 'AND', now
        ]);
      });
    }

    saveDatabase();

    return success(res, {}, '告警规则更新成功');
  } catch (err) {
    console.error('Update alert rule error:', err);
    return error(res, 500, err.message, 'UPDATE_ALERT_RULE_ERROR');
  }
});

/**
 * @swagger
 * /api/alert-rules/:id:
 *   delete:
 *     summary: 删除告警规则
 *     tags: [AlertRules]
 */
router.delete('/:id', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;

    // 检查是否存在
    const existing = queryOne('SELECT id FROM alert_rules WHERE id = ?', [id]);
    if (!existing) {
      return notFound(res, '告警规则不存在');
    }

    // 删除关联的告警条件
    global.db.run('DELETE FROM alert_conditions WHERE rule_id = ?', [id]);

    // 删除规则
    global.db.run('DELETE FROM alert_rules WHERE id = ?', [id]);

    saveDatabase();

    return success(res, {}, '告警规则删除成功');
  } catch (err) {
    console.error('Delete alert rule error:', err);
    return error(res, 500, err.message, 'DELETE_ALERT_RULE_ERROR');
  }
});

/**
 * @swagger
 * /api/alert-rules/:id/toggle:
 *   post:
 *     summary: 启用/禁用告警规则
 *     tags: [AlertRules]
 */
router.post('/:id/toggle', authMiddleware, opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const { enabled } = req.body;

    const existing = queryOne('SELECT id, enabled FROM alert_rules WHERE id = ?', [id]);
    if (!existing) {
      return notFound(res, '告警规则不存在');
    }

    const newEnabled = enabled !== undefined ? (enabled ? 1 : 0) : (existing.enabled ? 0 : 1);

    global.db.run(
      'UPDATE alert_rules SET enabled = ?, updated_at = ? WHERE id = ?',
      [newEnabled, new Date().toISOString(), id]
    );

    saveDatabase();

    return success(res, { enabled: newEnabled }, newEnabled ? '规则已启用' : '规则已禁用');
  } catch (err) {
    console.error('Toggle alert rule error:', err);
    return error(res, 500, err.message, 'TOGGLE_ALERT_RULE_ERROR');
  }
});

/**
 * @swagger
 * /api/alert-rules/test:
 *   post:
 *     summary: 测试告警规则
 *     tags: [AlertRules]
 */
router.post('/test', authMiddleware, async (req, res) => {
  try {
    const { rule_id, host_id } = req.body;

    if (!rule_id) {
      return badRequest(res, 'rule_id 是必填参数');
    }

    const rule = queryOne('SELECT * FROM alert_rules WHERE id = ?', [rule_id]);
    if (!rule) {
      return notFound(res, '告警规则不存在');
    }

    // 获取测试结果
    const result = {
      rule_id,
      rule_name: rule.name,
      metric_name: rule.metric_name,
      threshold: rule.threshold,
      operator: rule.operator,
      test_time: new Date().toISOString(),
      triggered: false,
      current_value: null,
      message: ''
    };

    // 如果提供了 host_id，获取当前指标值
    if (host_id) {
      const metric = queryOne(`
        SELECT value, timestamp FROM metric_data_raw
        WHERE host_id = ? AND metric_name = ?
        ORDER BY timestamp DESC LIMIT 1
      `, [host_id, rule.metric_name]);

      if (metric) {
        result.current_value = metric.value;
        result.current_time = metric.timestamp;

        // 检查是否触发阈值
        const ops = {
          '>': (a, b) => a > b,
          '>=': (a, b) => a >= b,
          '<': (a, b) => a < b,
          '<=': (a, b) => a <= b,
          '==': (a, b) => a === b,
          '!=': (a, b) => a !== b
        };

        const checkFn = ops[rule.operator] || ops['>'];
        result.triggered = checkFn(metric.value, rule.threshold);
        result.message = result.triggered
          ? `当前值 ${metric.value} ${rule.operator} 阈值 ${rule.threshold}，规则已触发`
          : `当前值 ${metric.value} 未超过阈值 ${rule.threshold}`;
      } else {
        result.message = '未找到该主机的指标数据';
      }
    } else {
      result.message = '请提供 host_id 以测试规则';
    }

    return success(res, result);
  } catch (err) {
    console.error('Test alert rule error:', err);
    return error(res, 500, err.message, 'TEST_ALERT_RULE_ERROR');
  }
});

module.exports = router;
