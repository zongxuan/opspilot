/**
 * 数据约束验证模块
 * DB-2: 状态字段约束（应用层实现）
 */

/**
 * 枚举定义
 */
const Enums = {
  // 资产状态
  AssetStatus: {
    values: ['active', 'inactive', 'maintenance', 'retired', 'disposed'],
    labels: {
      active: '在用',
      inactive: '停用',
      maintenance: '维护中',
      retired: '已退役',
      disposed: '已报废'
    }
  },

  // 资产分类
  AssetCategory: {
    values: [
      'physical-server', 'virtual-machine', 'cloud-server',
      'network-device', 'storage-device', 'security-device',
      'database', 'middleware', 'domain', 'ssl-cert',
      'cdn', 'lb', 'oss', 'facility', 'terminal', 'other'
    ]
  },

  // 环境
  Environment: {
    values: ['production', 'staging', 'development', 'testing', 'office'],
    labels: {
      production: '生产环境',
      staging: '预发布环境',
      development: '开发环境',
      testing: '测试环境',
      office: '办公环境'
    }
  },

  // 工单状态
  WorkorderStatus: {
    values: ['pending', 'processing', 'pending_verify', 'resolved', 'closed', 'cancelled'],
    labels: {
      pending: '待处理',
      processing: '处理中',
      pending_verify: '待验收',
      resolved: '已完成',
      closed: '已关闭',
      cancelled: '已取消'
    }
  },

  // 工单类型
  WorkorderType: {
    values: ['incident', 'request', 'change', 'problem', 'task'],
    labels: {
      incident: '故障处理',
      request: '服务请求',
      change: '变更申请',
      problem: '问题处理',
      task: '日常任务'
    }
  },

  // 优先级
  Priority: {
    values: ['low', 'medium', 'high', 'urgent'],
    labels: {
      low: '低',
      medium: '中',
      high: '高',
      urgent: '紧急'
    }
  },

  // 告警状态
  AlertStatus: {
    values: ['firing', 'resolved', 'acknowledged', 'silenced'],
    labels: {
      firing: '告警中',
      resolved: '已恢复',
      acknowledged: '已确认',
      silenced: '已静默'
    }
  },

  // 告警级别
  AlertSeverity: {
    values: ['critical', 'warning', 'info'],
    labels: {
      critical: '严重',
      warning: '警告',
      info: '信息'
    }
  },

  // 用户状态
  UserStatus: {
    values: ['active', 'inactive', 'locked'],
    labels: {
      active: '启用',
      inactive: '禁用',
      locked: '锁定'
    }
  },

  // 用户角色
  UserRole: {
    values: ['admin', 'operator', 'viewer', 'user'],
    labels: {
      admin: '管理员',
      operator: '运维人员',
      viewer: '只读用户',
      user: '普通用户'
    }
  }
};

/**
 * 验证枚举值
 */
function validateEnum(enumName, value) {
  const enumDef = Enums[enumName];
  if (!enumDef) {
    throw new Error(`Unknown enum: ${enumName}`);
  }

  if (!enumDef.values.includes(value)) {
    return {
      valid: false,
      error: `Invalid value '${value}'. Allowed values: ${enumDef.values.join(', ')}`
    };
  }

  return { valid: true };
}

/**
 * 获取枚举标签
 */
function getEnumLabel(enumName, value) {
  const enumDef = Enums[enumName];
  if (!enumDef || !enumDef.labels) {
    return value;
  }
  return enumDef.labels[value] || value;
}

/**
 * 枚举验证中间件
 */
function enumValidator(enumName, field) {
  return (req, res, next) => {
    const value = req.body[field] || req.query[field];
    
    if (value !== undefined) {
      const result = validateEnum(enumName, value);
      if (!result.valid) {
        return res.status(400).json({
          success: false,
          error: result.error
        });
      }
    }
    
    next();
  };
}

/**
 * 创建带约束的 INSERT/UPDATE 语句
 */
function createConstrainedQuery(table, data, isUpdate = false) {
  const errors = [];
  
  // 根据表名检查约束
  switch (table) {
    case 'assets':
      if (data.status && !Enums.AssetStatus.values.includes(data.status)) {
        errors.push(`Invalid asset status: ${data.status}`);
      }
      if (data.environment && !Enums.Environment.values.includes(data.environment)) {
        errors.push(`Invalid environment: ${data.environment}`);
      }
      break;
      
    case 'work_orders':
      if (data.status && !Enums.WorkorderStatus.values.includes(data.status)) {
        errors.push(`Invalid workorder status: ${data.status}`);
      }
      if (data.type && !Enums.WorkorderType.values.includes(data.type)) {
        errors.push(`Invalid workorder type: ${data.type}`);
      }
      if (data.priority && !Enums.Priority.values.includes(data.priority)) {
        errors.push(`Invalid priority: ${data.priority}`);
      }
      break;
      
    case 'alerts':
      if (data.status && !Enums.AlertStatus.values.includes(data.status)) {
        errors.push(`Invalid alert status: ${data.status}`);
      }
      if (data.severity && !Enums.AlertSeverity.values.includes(data.severity)) {
        errors.push(`Invalid alert severity: ${data.severity}`);
      }
      break;
      
    case 'users':
      if (data.status && !Enums.UserStatus.values.includes(data.status)) {
        errors.push(`Invalid user status: ${data.status}`);
      }
      if (data.role && !Enums.UserRole.values.includes(data.role)) {
        errors.push(`Invalid user role: ${data.role}`);
      }
      break;
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

module.exports = {
  Enums,
  validateEnum,
  getEnumLabel,
  enumValidator,
  createConstrainedQuery
};
