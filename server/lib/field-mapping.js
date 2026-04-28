/**
 * 字段命名标准化工具
 * P2-14: 字段命名不一致修复
 * 
 * 规则：
 * - 使用 snake_case（数据库）
 * - 主键统一为 id
 * - 外键统一为 {table}_id
 * - 时间戳统一为 created_at, updated_at, deleted_at
 */

const FIELD_MAPPINGS = {
  // 需要重命名的字段
  rename: {
    // 用户表
    'users': {
      'userName': 'username',
      'userEmail': 'email',
      'userRole': 'role',
      'createTime': 'created_at',
      'updateTime': 'updated_at'
    },
    
    // 资产表
    'assets': {
      'assetCode': 'asset_code',
      'assetName': 'name',
      'categoryId': 'category_id',
      'dataCenterId': 'data_center_id',
      'ipAddress': 'ip_address',
      'privateIp': 'private_ip',
      'osType': 'os_type',
      'cpuCores': 'cpu_cores',
      'memoryGb': 'memory_gb',
      'diskGb': 'disk_gb',
      'createTime': 'created_at',
      'updateTime': 'updated_at'
    },
    
    // 工单表
    'workorders': {
      'workorderId': 'id',
      'workorderType': 'type',
      'assetId': 'asset_id',
      'createdBy': 'created_by',
      'assignedTo': 'assigned_to',
      'createTime': 'created_at',
      'updateTime': 'updated_at',
      'closeTime': 'closed_at'
    },
    
    // 告警表
    'alerts': {
      'alertId': 'id',
      'ruleId': 'rule_id',
      'assetId': 'asset_id',
      'fireTime': 'fired_at',
      'resolveTime': 'resolved_at',
      'createTime': 'created_at'
    },
    
    // 告警规则表
    'alert_rules': {
      'ruleId': 'id',
      'thresholdValue': 'threshold',
      'createTime': 'created_at',
      'updateTime': 'updated_at'
    },
    
    // 机房表
    'data_centers': {
      'centerId': 'id',
      'centerName': 'name',
      'centerCode': 'code',
      'createTime': 'created_at'
    }
  },

  // 字段类型标准化
  types: {
    'created_at': 'DATETIME DEFAULT CURRENT_TIMESTAMP',
    'updated_at': 'DATETIME DEFAULT CURRENT_TIMESTAMP',
    'deleted_at': 'DATETIME NULL',
    'id': 'INTEGER PRIMARY KEY AUTOINCREMENT',
    'status': 'TEXT NOT NULL DEFAULT "active"',
    'priority': 'TEXT NOT NULL DEFAULT "medium"',
    'severity': 'TEXT NOT NULL DEFAULT "warning"'
  }
};

/**
 * 生成字段重命名 SQL
 */
function generateRenameSQL(tableName, oldName, newName) {
  // SQLite 不支持直接重命名列，需要重建表
  return `
-- 重命名 ${tableName}.${oldName} -> ${newName}
-- SQLite 需要重建表
ALTER TABLE ${tableName} RENAME TO ${tableName}_old;

CREATE TABLE ${tableName} (
  -- 新表结构，使用新字段名
);

INSERT INTO ${tableName} 
SELECT ... FROM ${tableName}_old;

DROP TABLE ${tableName}_old;
`;
}

/**
 * 生成迁移脚本
 */
function generateMigrationScript() {
  let sql = `-- 字段命名标准化迁移脚本
-- 生成时间: ${new Date().toISOString()}
-- 目的: 统一使用 snake_case 命名

BEGIN TRANSACTION;

`;

  for (const [table, fields] of Object.entries(FIELD_MAPPINGS.rename)) {
    sql += `-- 表: ${table}\n`;
    for (const [oldName, newName] of Object.entries(fields)) {
      if (oldName !== newName) {
        sql += `--   ${oldName} -> ${newName}\n`;
      }
    }
    sql += '\n';
  }

  sql += `COMMIT;
`;
  return sql;
}

/**
 * 验证字段命名
 */
function validateFieldNames(tableName, fields) {
  const issues = [];
  const camelCasePattern = /[a-z][A-Z]/;

  for (const field of fields) {
    // 检查是否为驼峰命名
    if (camelCasePattern.test(field)) {
      const suggestedName = field.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
      issues.push({
        field,
        issue: 'camelCase',
        suggestion: suggestedName
      });
    }

    // 检查是否有空格或特殊字符
    if (!/^[a-z_][a-z0-9_]*$/.test(field)) {
      issues.push({
        field,
        issue: 'invalid_characters',
        suggestion: field.toLowerCase().replace(/[^a-z0-9_]/g, '_')
      });
    }
  }

  return issues;
}

/**
 * 检查数据库字段命名
 */
function checkDatabaseFields(db) {
  const tablesResult = db.exec(`
    SELECT name FROM sqlite_master 
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
  `);

  const report = {};

  tablesResult[0]?.values.forEach(row => {
    const tableName = row[0];
    const columnsResult = db.exec(`PRAGMA table_info(${tableName})`);
    
    if (columnsResult[0]) {
      const fields = columnsResult[0].values.map(col => col[1]);
      const issues = validateFieldNames(tableName, fields);
      
      if (issues.length > 0) {
        report[tableName] = issues;
      }
    }
  });

  return report;
}

/**
 * 标准化响应数据
 */
function normalizeResponse(data, tableName) {
  if (!data || !FIELD_MAPPINGS.rename[tableName]) {
    return data;
  }

  const mapping = FIELD_MAPPINGS.rename[tableName];
  
  if (Array.isArray(data)) {
    return data.map(item => normalizeObject(item, mapping));
  }
  
  return normalizeObject(data, mapping);
}

function normalizeObject(obj, mapping) {
  const normalized = {};
  
  for (const [key, value] of Object.entries(obj)) {
    const newKey = mapping[key] || key;
    normalized[newKey] = value;
  }
  
  return normalized;
}

/**
 * API 响应字段映射中间件
 */
function fieldNormalizationMiddleware(req, res, next) {
  const originalJson = res.json.bind(res);
  
  res.json = function(data) {
    // 检查是否有表名标记
    const tableName = req.route?.path?.split('/')[2];
    
    if (tableName && data && FIELD_MAPPINGS.rename[tableName]) {
      data = normalizeResponse(data, tableName);
    }
    
    return originalJson(data);
  };
  
  next();
}

/**
 * 字段命名指南文档
 */
const FIELD_NAMING_GUIDE = `
# 字段命名规范

## 基本规则

1. **使用 snake_case**（下划线分隔）
   - ✅ \`created_at\`, \`user_id\`, \`asset_code\`
   - ❌ \`createdAt\`, \`userId\`, \`assetCode\`

2. **主键统一为 \`id\`**
   - ✅ \`id INTEGER PRIMARY KEY AUTOINCREMENT\`
   - ❌ \`user_id\`, \`asset_id\`（作为主键时）

3. **外键统一为 \`{table}_id\`**
   - ✅ \`user_id\`, \`asset_id\`, \`category_id\`
   - ❌ \`userId\`, \`assetId\`, \`categoryId\`

4. **时间戳统一格式**
   - \`created_at\` - 创建时间
   - \`updated_at\` - 更新时间
   - \`deleted_at\` - 软删除时间

5. **布尔字段使用 \`is_\` 前缀**
   - ✅ \`is_active\`, \`is_enabled\`, \`is_deleted\`
   - ❌ \`active\`, \`enabled\`, \`deleted\`

6. **数量/计数使用 \`_count\` 后缀**
   - ✅ \`view_count\`, \`error_count\`, \`attempt_count\`

7. **时间使用 \`_at\` 后缀**
   - ✅ \`fired_at\`, \`resolved_at\`, \`expired_at\`

8. **日期使用 \`_date\` 后缀**
   - ✅ \`birth_date\`, \`start_date\`, \`end_date\`

## 常见字段模板

\`\`\`sql
-- 通用字段
id INTEGER PRIMARY KEY AUTOINCREMENT,
status TEXT NOT NULL DEFAULT 'active',
created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
deleted_at DATETIME NULL,

-- 外键
user_id INTEGER REFERENCES users(id),
asset_id INTEGER REFERENCES assets(id),

-- 布尔
is_active BOOLEAN DEFAULT 1,
is_deleted BOOLEAN DEFAULT 0,

-- 计数
view_count INTEGER DEFAULT 0,
attempt_count INTEGER DEFAULT 0,

-- 时间
fired_at DATETIME NULL,
resolved_at DATETIME NULL,
expired_at DATETIME NULL
\`\`\`
`;

module.exports = {
  FIELD_MAPPINGS,
  generateRenameSQL,
  generateMigrationScript,
  validateFieldNames,
  checkDatabaseFields,
  normalizeResponse,
  fieldNormalizationMiddleware,
  FIELD_NAMING_GUIDE
};
