/**
 * 业务配置加载器
 * P2-16: 业务逻辑配置化
 */

const fs = require('fs');
const path = require('path');

let configCache = null;

/**
 * 加载配置
 */
function loadConfig(configPath) {
  if (configCache) return configCache;

  const defaultPath = path.join(__dirname, '../config/business-config.json');
  const filePath = configPath || defaultPath;

  try {
    const rawConfig = fs.readFileSync(filePath, 'utf-8');
    
    // 替换环境变量
    const configWithEnv = replaceEnvVariables(rawConfig);
    
    configCache = JSON.parse(configWithEnv);
    return configCache;
  } catch (error) {
    console.error('[Config] Failed to load config:', error);
    return getDefaultConfig();
  }
}

/**
 * 替换环境变量
 * 格式: ${VAR_NAME} 或 ${VAR_NAME:default_value}
 */
function replaceEnvVariables(str) {
  return str.replace(/\$\{([^}:]+)(?::([^}]*))?\}/g, (match, key, defaultValue) => {
    const value = process.env[key];
    if (value !== undefined) {
      return value;
    }
    if (defaultValue !== undefined) {
      return defaultValue;
    }
    return match; // 保留原样
  });
}

/**
 * 获取配置项
 */
function get(keyPath, defaultValue = undefined) {
  const config = loadConfig();
  
  const keys = keyPath.split('.');
  let value = config;
  
  for (const key of keys) {
    if (value && typeof value === 'object' && key in value) {
      value = value[key];
    } else {
      return defaultValue;
    }
  }
  
  return value;
}

/**
 * 获取资产状态配置
 */
function getAssetStatusConfig(status) {
  return get(`assets.statuses.${status}`, {
    label: status,
    color: '#6b7280',
    icon: 'circle'
  });
}

/**
 * 获取工单类型配置
 */
function getWorkorderTypeConfig(type) {
  return get(`workorders.types.${type}`, {
    label: type,
    sla: { medium: 48 },
    autoAssign: false
  });
}

/**
 * 获取告警严重级别配置
 */
function getAlertSeverityConfig(severity) {
  return get(`alerts.severities.${severity}`, {
    label: severity,
    color: '#6b7280',
    notify: ['email'],
    cooldown: 600
  });
}

/**
 * 获取 SLA 时间（小时）
 */
function getSLAHours(type, priority) {
  const typeConfig = getWorkorderTypeConfig(type);
  return typeConfig.sla?.[priority] || typeConfig.sla?.medium || 48;
}

/**
 * 获取监控阈值
 */
function getMonitoringThreshold(metric, level) {
  return get(`monitoring.thresholds.${metric}.${level}`);
}

/**
 * 获取通知渠道配置
 */
function getNotificationChannelConfig(channel) {
  return get(`notifications.channels.${channel}`);
}

/**
 * 获取自动化规则配置
 */
function getAutomationRuleConfig(ruleName) {
  return get(`automation.rules.${ruleName}`, { enabled: false });
}

/**
 * 检查功能是否启用
 */
function isFeatureEnabled(featurePath) {
  return get(`${featurePath}.enabled`, false);
}

/**
 * 获取 UI 配置
 */
function getUIConfig() {
  return get('ui', {
    theme: { default: 'dark' },
    language: { default: 'zh-CN' },
    pageSize: { default: 50 }
  });
}

/**
 * 获取安全配置
 */
function getSecurityConfig() {
  return get('security', {
    rateLimit: { windowMs: 60000, max: 100 },
    cors: { origins: '*' }
  });
}

/**
 * 默认配置（fallback）
 */
function getDefaultConfig() {
  return {
    app: { name: '运维平台', version: '1.0.0' },
    auth: {
      accessTokenExpiry: '2h',
      refreshTokenExpiry: '7d'
    },
    assets: {
      statuses: {
        active: { label: '运行中', color: '#22c55e' },
        inactive: { label: '已停用', color: '#6b7280' }
      }
    },
    workorders: {
      types: {
        incident: { label: '故障', sla: { medium: 24 } },
        request: { label: '请求', sla: { medium: 48 } }
      }
    },
    alerts: {
      severities: {
        critical: { label: '严重', color: '#ef4444', cooldown: 300 },
        warning: { label: '警告', color: '#f59e0b', cooldown: 600 }
      }
    }
  };
}

/**
 * 重置配置缓存
 */
function resetConfig() {
  configCache = null;
}

/**
 * 验证配置
 */
function validateConfig(config) {
  const errors = [];

  // 检查必需的配置
  if (!config.auth?.accessTokenExpiry) {
    errors.push('auth.accessTokenExpiry is required');
  }

  if (!config.assets?.statuses) {
    errors.push('assets.statuses is required');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// 初始化时加载配置
loadConfig();

module.exports = {
  loadConfig,
  get,
  getAssetStatusConfig,
  getWorkorderTypeConfig,
  getAlertSeverityConfig,
  getSLAHours,
  getMonitoringThreshold,
  getNotificationChannelConfig,
  getAutomationRuleConfig,
  isFeatureEnabled,
  getUIConfig,
  getSecurityConfig,
  getDefaultConfig,
  resetConfig,
  validateConfig
};
