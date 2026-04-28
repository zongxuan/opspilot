/**
 * 应用常量配置
 * P2-17: 消除魔法数字
 */

const APP_CONFIG = {
  // ========== 分页 ==========
  pagination: {
    defaultPage: 1,
    defaultLimit: 50,
    maxLimit: 500
  },

  // ========== 超时（毫秒）==========
  timeout: {
    request: 30000,       // API 请求超时
    websocket: 60000,     // WebSocket 心跳间隔
    debounce: 300,        // 默认防抖延迟
    throttle: 300,        // 默认节流间隔
    toast: 5000,          // Toast 显示时间
    session: 24 * 60 * 60 * 1000  // 会话有效期 24h
  },

  // ========== 文件上传 ==========
  upload: {
    maxSize: 10 * 1024 * 1024,  // 10MB
    maxFiles: 10,
    allowedTypes: ['jpg', 'jpeg', 'png', 'gif', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'log', 'zip']
  },

  // ========== 数据保留期（天）==========
  retention: {
    operationLogs: 90,
    alertHistory: 30,
    notificationLog: 30,
    loginLog: 180,
    systemLog: 30,
    auditLog: 365
  },

  // ========== 密码策略 ==========
  password: {
    minLength: 8,
    maxLength: 128,
    requireUppercase: true,
    requireLowercase: true,
    requireNumber: true,
    requireSpecial: true,
    maxAttempts: 5,
    lockoutDuration: 30 * 60 * 1000  // 30 分钟
  },

  // ========== Token ==========
  token: {
    accessTokenExpiry: '2h',
    refreshTokenExpiry: '7d',
    algorithm: 'HS256'
  },

  // ========== 日志清理 ==========
  cleanup: {
    interval: 60 * 60 * 1000,  // 每小时
    expiryCheckInterval: 6 * 60 * 60 * 1000  // 每6小时
  },

  // ========== 监控 ==========
  monitor: {
    collectInterval: 60000,    // 采集间隔 1分钟
    alertCooldown: 300000,     // 告警冷却 5分钟
    silenceMaxDuration: 24 * 60 * 60 * 1000  // 静默最长 24h
  },

  // ========== 状态码 ==========
  httpStatus: {
    OK: 200,
    CREATED: 201,
    NO_CONTENT: 204,
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    UNPROCESSABLE_ENTITY: 422,
    TOO_MANY_REQUESTS: 429,
    INTERNAL_ERROR: 500,
    SERVICE_UNAVAILABLE: 503
  },

  // ========== 分隔符 ==========
  delimiter: {
    csv: ',',
    line: '\n',
    tab: '\t'
  },

  // ========== 正则表达式 ==========
  regex: {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    phone: /^1[3-9]\d{9}$/,
    ip: /^(\d{1,3}\.){3}\d{1,3}$/,
    url: /^https?:\/\/.+/,
    username: /^[a-zA-Z][a-zA-Z0-9_-]{2,19}$/,
    password: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/,
    assetCode: /^[A-Z]{2,4}-\d{4,6}$/,
    hex: /^#?([a-fA-F0-9]{6}|[a-fA-F0-9]{3})$/
  },

  // ========== 动画时长（毫秒）==========
  animation: {
    fast: 150,
    normal: 200,
    slow: 300,
    modal: 250
  },

  // ========== 断点（px）==========
  breakpoint: {
    xs: 480,
    sm: 640,
    md: 768,
    lg: 1024,
    xl: 1280,
    '2xl': 1536
  }
};

// 冻结配置，防止修改
Object.freeze(APP_CONFIG);
Object.values(APP_CONFIG).forEach(obj => {
  if (typeof obj === 'object') {
    Object.freeze(obj);
  }
});

// 便捷访问
const PAGINATION = APP_CONFIG.pagination;
const TIMEOUT = APP_CONFIG.timeout;
const UPLOAD = APP_CONFIG.upload;
const RETENTION = APP_CONFIG.retention;
const PASSWORD = APP_CONFIG.password;
const HTTP_STATUS = APP_CONFIG.httpStatus;
const REGEX = APP_CONFIG.regex;

// 导出
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    APP_CONFIG,
    PAGINATION,
    TIMEOUT,
    UPLOAD,
    RETENTION,
    PASSWORD,
    HTTP_STATUS,
    REGEX
  };
} else {
  window.APP_CONFIG = APP_CONFIG;
  window.PAGINATION = PAGINATION;
  window.TIMEOUT = TIMEOUT;
  window.UPLOAD = UPLOAD;
  window.RETENTION = RETENTION;
  window.PASSWORD = PASSWORD;
  window.HTTP_STATUS = HTTP_STATUS;
  window.REGEX = REGEX;
}
