/**
 * P2 阶段：自动复盘触发模块
 * - P1 故障自动创建复盘工单
 * - 重复告警标记优化需求
 * - 知识沉淀建议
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

// ========== 1. P1 故障自动复盘 ==========
/**
 * 检查已解决的 P1 告警，自动创建复盘工单
 */
function checkP1Retrospectives() {
  initDB();

  console.log('\n📋 Checking P1 alerts for retrospective creation...');

  // 查找已解决但未创建复盘工单的 P1 告警
  const p1Alerts = queryAll(`
    SELECT a.*, a.id as alert_id
    FROM alerts a
    LEFT JOIN work_orders wo ON wo.related_alert_id = a.id AND wo.workorder_type = 'retrospective'
    WHERE a.severity = 'critical'
      AND a.resolved_at IS NOT NULL
      AND wo.id IS NULL
      AND a.created_at >= datetime('now', '-7 days')
    LIMIT 10
  `);

  console.log(`  Found ${p1Alerts.length} P1 alerts without retrospective`);

  const created = [];

  p1Alerts.forEach(alert => {
    try {
      const now = new Date().toISOString();
      const workorderCode = `WO-RET-${Date.now()}`;

      // 创建复盘工单
      db.run(`
        INSERT INTO work_orders (
          workorder_code, title, description, workorder_type,
          priority, status, related_alert_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        workorderCode,
        `[复盘] ${alert.alertname || 'P1故障'} - ${new Date(alert.created_at).toLocaleDateString('zh-CN')}`,
        `## 故障回顾\n\n**告警名称**: ${alert.alertname || '-'}\n**发生时间**: ${alert.created_at}\n**恢复时间**: ${alert.resolved_at}\n**持续时间**: ${formatDuration(alert.mttr_seconds)}\n**处理人**: ${alert.resolved_by || '-'}\n\n## 待填写\n\n- [ ] 故障原因分析\n- [ ] 影响范围评估\n- [ ] 处理过程记录\n- [ ] 根本原因\n- [ ] 改进措施`,
        'retrospective',
        'high',
        'open',
        alert.alert_id,
        now,
        now
      ]);

      console.log(`  ✅ Created retrospective: ${workorderCode} for alert #${alert.alert_id}`);
      created.push({ alert_id: alert.alert_id, workorder_code: workorderCode });
    } catch (err) {
      console.error(`  ❌ Failed to create retrospective for alert #${alert.alert_id}:`, err.message);
    }
  });

  if (created.length > 0) {
    saveDB();
  }

  return created;
}

// ========== 2. 重复告警检测 ==========
/**
 * 检测重复告警，标记优化需求
 */
function detectRepeatedAlerts() {
  initDB();

  console.log('\n🔄 Detecting repeated alerts...');

  // 查找最近 7 天内出现 3 次以上的告警
  const repeatedAlerts = queryAll(`
    SELECT
      alertname,
      labels,
      COUNT(*) as occurrence_count,
      GROUP_CONCAT(id) as alert_ids,
      MIN(created_at) as first_occurrence,
      MAX(created_at) as last_occurrence
    FROM alerts
    WHERE created_at >= datetime('now', '-7 days')
    GROUP BY alertname
    HAVING occurrence_count >= 3
    ORDER BY occurrence_count DESC
    LIMIT 20
  `);

  console.log(`  Found ${repeatedAlerts.length} alert patterns with 3+ occurrences`);

  const optimizationCandidates = [];

  repeatedAlerts.forEach(alert => {
    // 检查是否已有优化工单
    const existingWO = queryOne(`
      SELECT id FROM work_orders
      WHERE title LIKE ?
        AND workorder_type = 'optimization'
        AND status != 'closed'
    `, [`%${alert.alertname}%`]);

    if (!existingWO) {
      optimizationCandidates.push({
        alertname: alert.alertname,
        occurrence_count: alert.occurrence_count,
        first_occurrence: alert.first_occurrence,
        last_occurrence: alert.last_occurrence,
        alert_ids: alert.alert_ids
      });
    }
  });

  console.log(`  ${optimizationCandidates.length} candidates for optimization`);

  return optimizationCandidates;
}

// ========== 3. 创建优化工单 ==========
/**
 * 为重复告警创建优化工单
 */
function createOptimizationWorkorders(candidates) {
  initDB();

  const created = [];

  candidates.forEach(candidate => {
    try {
      const now = new Date().toISOString();
      const workorderCode = `WO-OPT-${Date.now()}`;

      db.run(`
        INSERT INTO work_orders (
          workorder_code, title, description, workorder_type,
          priority, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        workorderCode,
        `[优化建议] 减少 ${candidate.alertname} 重复告警`,
        `## 问题说明\n\n**告警名称**: ${candidate.alertname}\n**出现次数**: ${candidate.occurrence_count} 次（最近7天）\n**首次出现**: ${candidate.first_occurrence}\n**最近出现**: ${candidate.last_occurrence}\n\n## 分析建议\n\n该告警在过去7天内出现了 ${candidate.occurrence_count} 次，建议：\n\n1. 分析告警触发条件是否过于敏感\n2. 检查是否有根本性问题未解决\n3. 考虑调整阈值或增加降噪规则\n\n## 相关告警\n\nID: ${candidate.alert_ids}`,
        'optimization',
        'medium',
        'open',
        now,
        now
      ]);

      console.log(`  ✅ Created optimization workorder: ${workorderCode}`);
      created.push({ alertname: candidate.alertname, workorder_code: workorderCode });
    } catch (err) {
      console.error(`  ❌ Failed:`, err.message);
    }
  });

  if (created.length > 0) {
    saveDB();
  }

  return created;
}

// ========== 4. 知识沉淀建议 ==========
/**
 * 分析已解决的告警，生成知识沉淀建议
 */
function generateKnowledgeSuggestions() {
  initDB();

  console.log('\n📚 Generating knowledge suggestions...');

  // 查找已解决且未沉淀的告警（有详细解决备注）
  const resolvedAlerts = queryAll(`
    SELECT *
    FROM alerts
    WHERE resolved_at IS NOT NULL
      AND resolution_note IS NOT NULL
      AND resolution_note != ''
      AND created_at >= datetime('now', '-30 days')
    ORDER BY created_at DESC
    LIMIT 50
  `);

  const suggestions = resolvedAlerts.map(alert => ({
    alert_id: alert.id,
    alertname: alert.alertname,
    resolved_at: alert.resolved_at,
    resolved_by: alert.resolved_by,
    mttr: formatDuration(alert.mttr_seconds),
    resolution_note: alert.resolution_note,
    suggestion: `建议将 "${alert.alertname}" 的处理经验沉淀到知识库，包含解决方案：${alert.resolution_note.substring(0, 100)}...`
  }));

  console.log(`  Generated ${suggestions.length} knowledge suggestions`);

  return suggestions;
}

// ========== 5. 完整复盘检查 ==========
/**
 * 执行完整的复盘检查流程
 */
function runRetrospectiveCheck() {
  console.log('\n' + '='.repeat(50));
  console.log('📋 Retrospective Check Report');
  console.log('  Time:', new Date().toISOString());
  console.log('='.repeat(50));

  // 1. P1 复盘工单
  const retrospectives = checkP1Retrospectives();

  // 2. 重复告警检测
  const repeatedAlerts = detectRepeatedAlerts();

  // 3. 创建优化工单
  const optimizations = createOptimizationWorkorders(repeatedAlerts.slice(0, 5));

  // 4. 知识沉淀建议
  const knowledgeSuggestions = generateKnowledgeSuggestions();

  const report = {
    timestamp: new Date().toISOString(),
    retrospectives: {
      created: retrospectives.length,
      details: retrospectives
    },
    optimizations: {
      candidates: repeatedAlerts.length,
      created: optimizations.length,
      details: optimizations
    },
    knowledge: {
      suggestions_count: knowledgeSuggestions.length,
      top_suggestions: knowledgeSuggestions.slice(0, 10)
    }
  };

  console.log('\n📊 Summary:');
  console.log(`  - Retrospectives created: ${report.retrospectives.created}`);
  console.log(`  - Optimization work_orders: ${report.optimizations.created}`);
  console.log(`  - Knowledge suggestions: ${report.knowledge.suggestions_count}`);
  console.log('\n' + '='.repeat(50) + '\n');

  return report;
}

// ========== 辅助函数 ==========
function formatDuration(seconds) {
  if (!seconds || seconds < 0) return '-';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}小时${minutes}分钟`;
  if (minutes > 0) return `${minutes}分钟`;
  return `${seconds}秒`;
}

// ========== 导出 ==========
module.exports = {
  initDB,
  checkP1Retrospectives,
  detectRepeatedAlerts,
  createOptimizationWorkorders,
  generateKnowledgeSuggestions,
  runRetrospectiveCheck
};

// ========== 命令行执行 ==========
if (require.main === module) {
  try {
    runRetrospectiveCheck();
  } catch (err) {
    console.error('❌ Error:', err);
    process.exit(1);
  }
}
