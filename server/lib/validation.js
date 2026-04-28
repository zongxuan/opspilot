/**
 * 输入验证工具库
 * P1-11: 输入验证库
 * 
 * 使用方式：
 * const { validate, rules } = require('../lib/validation');
 * 
 * // 验证请求体
 * const errors = validate(req.body, {
 *   name: [rules.required(), rules.string(), rules.maxLength(100)],
 *   email: [rules.required(), rules.email()],
 *   age: [rules.number(), rules.min(0), rules.max(150)]
 * });
 */

/**
 * 验证规则生成器
 */
const rules = {
  required: (message = '此字段为必填项') => ({
    validate: (value) => value !== undefined && value !== null && value !== '',
    message
  }),

  string: (message = '必须为字符串') => ({
    validate: (value) => typeof value === 'string',
    message
  }),

  number: (message = '必须为数字') => ({
    validate: (value) => !isNaN(Number(value)),
    message
  }),

  integer: (message = '必须为整数') => ({
    validate: (value) => Number.isInteger(Number(value)),
    message
  }),

  boolean: (message = '必须为布尔值') => ({
    validate: (value) => typeof value === 'boolean' || ['true', 'false', '1', '0'].includes(value),
    message
  }),

  email: (message = '邮箱格式不正确') => ({
    validate: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
    message
  }),

  url: (message = 'URL格式不正确') => ({
    validate: (value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    },
    message
  }),

  ip: (message = 'IP地址格式不正确') => ({
    validate: (value) => {
      const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
      const ipv6 = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
      return ipv4.test(value) || ipv6.test(value);
    },
    message
  }),

  phone: (message = '手机号格式不正确') => ({
    validate: (value) => /^1[3-9]\d{9}$/.test(value),
    message
  }),

  minLength: (min, message) => ({
    validate: (value) => String(value).length >= min,
    message: message || `长度不能少于 ${min} 个字符`
  }),

  maxLength: (max, message) => ({
    validate: (value) => String(value).length <= max,
    message: message || `长度不能超过 ${max} 个字符`
  }),

  min: (min, message) => ({
    validate: (value) => Number(value) >= min,
    message: message || `不能小于 ${min}`
  }),

  max: (max, message) => ({
    validate: (value) => Number(value) <= max,
    message: message || `不能大于 ${max}`
  }),

  pattern: (regex, message = '格式不正确') => ({
    validate: (value) => regex.test(value),
    message
  }),

  in: (values, message) => ({
    validate: (value) => values.includes(value),
    message: message || `必须为以下值之一: ${values.join(', ')}`
  }),

  date: (message = '日期格式不正确') => ({
    validate: (value) => !isNaN(Date.parse(value)),
    message
  }),

  json: (message = 'JSON格式不正确') => ({
    validate: (value) => {
      try {
        JSON.parse(value);
        return true;
      } catch {
        return false;
      }
    },
    message
  }),

  array: (message = '必须为数组') => ({
    validate: (value) => Array.isArray(value),
    message
  }),

  object: (message = '必须为对象') => ({
    validate: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
    message
  })
};

/**
 * 验证函数
 * @param {object} data - 待验证数据
 * @param {object} schema - 验证规则
 * @returns {object|null} 错误对象或 null
 */
function validate(data, schema) {
  const errors = {};

  for (const [field, fieldRules] of Object.entries(schema)) {
    const value = data[field];

    for (const rule of fieldRules) {
      // 跳过空值（除非有 required 规则）
      if (value === undefined || value === null || value === '') {
        if (rule.message === '此字段为必填项' || rule.message?.includes('必填')) {
          if (!rule.validate(value)) {
            errors[field] = rule.message;
            break;
          }
        }
        continue;
      }

      if (!rule.validate(value)) {
        errors[field] = rule.message;
        break;
      }
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * 验证中间件
 * @param {object} schema - 验证规则
 * @param {string} source - 数据来源 ('body', 'query', 'params')
 */
function validateMiddleware(schema, source = 'body') {
  return (req, res, next) => {
    const data = req[source];
    const errors = validate(data, schema);

    if (errors) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: errors
      });
    }

    next();
  };
}

/**
 * 清理输入数据
 * @param {object} data - 输入数据
 * @param {object} allowedFields - 允许的字段
 */
function sanitize(data, allowedFields) {
  const result = {};
  
  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      result[field] = data[field];
    }
  }
  
  return result;
}

/**
 * 转义 HTML 特殊字符
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return str;
  
  const escapeMap = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '/': '&#x2F;'
  };
  
  return str.replace(/[&<>"'/]/g, char => escapeMap[char]);
}

/**
 * 清理对象中的 HTML
 */
function sanitizeHtml(data, fields = null) {
  if (!data || typeof data !== 'object') return data;
  
  const result = {};
  const targetFields = fields || Object.keys(data);
  
  for (const field of targetFields) {
    if (data[field] !== undefined) {
      result[field] = typeof data[field] === 'string' 
        ? escapeHtml(data[field]) 
        : data[field];
    }
  }
  
  return result;
}

module.exports = {
  rules,
  validate,
  validateMiddleware,
  sanitize,
  sanitizeHtml,
  escapeHtml
};
