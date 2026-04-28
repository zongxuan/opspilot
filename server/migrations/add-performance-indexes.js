/**
 * 数据库性能索引迁移脚本
 * 添加缺失的索引以提升查询性能
 */

const fs = require('fs');
const path = require('path');

const initSQL = `
// ========== 告警表索引 ==========
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity);
CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts(created_at);
CREATE INDEX IF NOT EXISTS idx_alerts_alert_name ON alerts(alert_name);
CREATE INDEX IF NOT EXISTS idx_alerts_dedup_key ON alerts(dedup_key);

-- ========== 工单表索引 ==========
CREATE INDEX IF NOT EXISTS idx_work_orders_status ON work_orders(status);
CREATE INDEX IF NOT EXISTS idx_work_orders_assignee ON work_orders(assignee);
CREATE INDEX IF NOT EXISTS idx_work_orders_created_at ON work_orders(created_at);

-- ========== 资产表索引 ==========
CREATE INDEX IF NOT EXISTS idx_assets_category_id ON assets(category_id);
CREATE INDEX IF NOT EXISTS idx_assets_status_id ON assets(status_id);
CREATE INDEX IF NOT EXISTS idx_assets_hostname ON assets(hostname);
CREATE INDEX IF NOT EXISTS idx_assets_primary_ip ON assets(primary_ip);

-- ========== 审计日志表索引 ==========
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

-- ========== 通知日志表索引 ==========
CREATE INDEX IF NOT EXISTS idx_notification_logs_created_at ON notification_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_notification_logs_channel ON notification_logs(channel);

-- ========== 变更日历表索引 ==========
CREATE INDEX IF NOT EXISTS idx_change_calendar_planned_date ON change_calendar(planned_date);
CREATE INDEX IF NOT EXISTS idx_change_calendar_status ON change_calendar(status);

-- ========== 监控相关索引 (如果表存在) ==========
CREATE INDEX IF NOT EXISTS idx_monitor_hosts_status ON monitor_hosts(status);
CREATE INDEX IF NOT EXISTS idx_monitor_metrics_host_time ON metric_data_raw(host_id, timestamp);

-- ========== SSL证书表索引 ==========
CREATE INDEX IF NOT EXISTS idx_ssl_certs_valid_to ON ssl_certificates(valid_to);
`;

async function migrate() {
  console.log('[MIGRATION] Adding performance indexes...');
  
  try {
    // 执行索引创建语句
    const statements = initSQL.split(';').filter(s => s.trim());
    let created = 0;
    
    for (const stmt of statements) {
      if (stmt.trim()) {
        try {
          global.db.exec(stmt);
          created++;
        } catch (e) {
          // 索引可能已存在，跳过
          console.log(`[INDEX] ${stmt.match(/idx_\w+/)?.[0] || 'unknown'}: ${e.message.includes('already exists') ? 'exists' : 'error'}`);
        }
      }
    }
    
    console.log(`[MIGRATION] ✅ Created ${created} indexes`);
    
    // 保存数据库
    const data = global.db.export();
    fs.writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
    console.log('[MIGRATION] ✅ Database saved');
    
  } catch (err) {
    console.error('[MIGRATION] ❌ Error:', err.message);
  }
}

module.exports = { migrate, initSQL };

// 如果直接运行
if (require.main === module) {
  migrate();
}
