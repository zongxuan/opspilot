/**
 * 敏感信息脱敏工具
 * 安全修复：日志敏感信息处理
 */

/**
 * 敏感字段列表
 */
const SENSITIVE_FIELDS = [
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'api_key',
  'privateKey',
  'private_key',
  'authorization',
  'cookie',
  'session',
  'credit_card',
  'cardNumber',
  'cvv',
  'ssn',
  'salt',
  'hash'
];

/**
 * 脱敏规则
 */
const MASK_RULES = {
  // 完全隐藏
  full: (value) => '***REDACTED***',
  
  // 部分显示（保留前后各2字符）
  partial: (value) => {
    if (typeof value !== 'string' || value.length <= 4) {
      return '***';
    }
    return value.slice(0, 2) + '***' + value.slice(-2);
  },
  
  // 中间隐藏（邮箱）
  email: (value) => {
    if (typeof value !== 'string' || !value.includes('@')) {
      return '***@***';
    }
    const [local, domain] = value.split('@');
    const maskedLocal = local.slice(0, 2) + '***';
    return maskedLocal + '@' + domain;
  },
  
  // 手机号隐藏
  phone: (value) => {
    if (typeof value !== 'string' || value.length < 7) {
      return '***';
    }
    return value.slice(0, 3) + '****' + value.slice(-4);
  },
  
  // IP 地址隐藏
  ip: (value) => {
    if (typeof value !== 'string') {
      return '***.***.***.***';
    }
    const parts = value.split('.');
    if (parts.length !== 4) return '***.***.***.***';
    return parts[0] + '.***.***.' + parts[3];
  },
  
  // Token 显示前后各4字符
  token: (value) => {
    if (typeof value !== 'string' || value.length <= 8) {
      return '***...***';
    }
    return value.slice(0, 4) + '...' + value.slice(-4);
  }
};

/**
 * 字段脱敏规则映射
 */
const FIELD_MASK_RULES = {
  password: 'full',
  passwd: 'full',
  pwd: 'full',
  secret: 'full',
  accessToken: 'token',
  refreshToken: 'token',
  token: 'token',
  apiKey: 'token',
  api_key: 'token',
  privateKey: 'full',
  authorization: 'token',
  email: 'email',
  phone: 'phone',
  mobile: 'phone',
  ip: 'ip',
  private_ip: 'ip',
  public_ip: 'ip'
};

/**
 * 脱敏单个值
 */
function maskValue(key, value) {
  if (value === null || value === undefined) {
    return value;
  }

  // 检查是否为敏感字段
  const lowerKey = key.toLowerCase();
  const ruleName = FIELD_MASK_RULES[lowerKey];
  
  if (ruleName && MASK_RULES[ruleName]) {
    return MASK_RULES[ruleName](value);
  }

  // 检查是否匹配敏感字段列表
  if (SENSITIVE_FIELDS.some(field => lowerKey.includes(field))) {
    return MASK_RULES.full(value);
  }

  return value;
}

/**
 * 脱敏对象
 */
function maskObject(obj, depth = 0) {
  if (depth > 10) {
    return '[MAX_DEPTH]';
  }

  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => 
      typeof item === 'object' ? maskObject(item, depth + 1) : item
    );
  }

  const masked = {};
  
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null) {
      masked[key] = maskObject(value, depth + 1);
    } else {
      masked[key] = maskValue(key, value);
    }
  }

  return masked;
}

/**
 * 脱敏字符串中的敏感信息
 */
function maskString(str) {
  if (typeof str !== 'string') {
    return str;
  }

  let masked = str;

  // 掩码 JWT Token
  masked = masked.replace(
    /eyJ[a-zA-Z0-9_-]*\.eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*/g,
    'eyJ***.eyJ***.***'
  );

  // 掩码邮箱
  masked = masked.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    (match) => MASK_RULES.email(match)
  );

  // 掩码手机号
  masked = masked.replace(
    /1[3-9]\d{9}/g,
    (match) => MASK_RULES.phone(match)
  );

  // 掩码 IP 地址
  masked = masked.replace(
    /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g,
    '$1.***.***.$4'
  );

  return masked;
}

/**
 * 安全日志输出
 */
function safeLog(level, message, data) {
  const maskedMessage = maskString(message);
  const maskedData = data ? maskObject(data) : undefined;
  
  return {
    level,
    message: maskedMessage,
    data: maskedData
  };
}

/**
 * 请求日志脱敏
 */
function maskRequest(req) {
  return {
    method: req.method,
    url: req.url,
    path: req.path,
    query: maskObject(req.query),
    headers: maskObject({
      'content-type': req.headers['content-type'],
      'user-agent': req.headers['user-agent'],
      'x-request-id': req.headers['x-request-id']
    }),
    body: req.body ? maskObject(req.body) : undefined,
    ip: MASK_RULES.ip(req.ip || req.connection?.remoteAddress)
  };
}

/**
 * 响应日志脱敏
 */
function maskResponse(res, body) {
  return {
    statusCode: res.statusCode,
    headers: maskObject(res.getHeaders()),
    body: body ? maskObject(body) : undefined
  };
}

/**
 * 错误日志脱敏
 */
function maskError(error) {
  return {
    name: error.name,
    message: maskString(error.message),
    stack: error.stack ? maskString(error.stack) : undefined
  };
}

/**
 * 创建安全日志中间件
 */
function safeLoggingMiddleware(logger) {
  return (req, res, next) => {
    const startTime = Date.now();

    // 请求日志
    logger.info('Request', {
      request: maskRequest(req)
    });

    // 捕获响应
    const originalSend = res.send;
    res.send = function(body) {
      const duration = Date.now() - startTime;
      
      // 响应日志
      logger.info('Response', {
        duration: `${duration}ms`,
        statusCode: res.statusCode
      });

      return originalSend.call(this, body);
    };

    next();
  };
}

module.exports = {
  SENSITIVE_FIELDS,
  MASK_RULES,
  FIELD_MASK_RULES,
  maskValue,
  maskObject,
  maskString,
  safeLog,
  maskRequest,
  maskResponse,
  maskError,
  safeLoggingMiddleware
};
