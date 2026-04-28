/**
 * 结构化日志模块
 * P2-24: 统一日志管理
 */

/**
 * 日志级别
 */
const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
  FATAL: 4
};

/**
 * 结构化日志器
 */
class Logger {
  constructor(options = {}) {
    this.service = options.service || 'ops-platform';
    this.level = options.level || this.parseLevel(process.env.LOG_LEVEL || 'INFO');
    this.format = options.format || 'json'; // json | text
    this.outputs = options.outputs || ['console'];
    
    // 请求上下文
    this.context = {};
  }

  parseLevel(level) {
    if (typeof level === 'number') return level;
    return LogLevel[level.toUpperCase()] ?? LogLevel.INFO;
  }

  /**
   * 设置上下文
   */
  setContext(ctx) {
    this.context = { ...this.context, ...ctx };
    return this;
  }

  /**
   * 清除上下文
   */
  clearContext() {
    this.context = {};
    return this;
  }

  /**
   * 创建日志条目
   */
  createEntry(level, message, data = {}) {
    const entry = {
      timestamp: new Date().toISOString(),
      level: Object.keys(LogLevel).find(k => LogLevel[k] === level) || 'UNKNOWN',
      service: this.service,
      message,
      ...this.context,
      ...data
    };

    // 添加错误堆栈
    if (data.error instanceof Error) {
      entry.error = {
        message: data.error.message,
        stack: data.error.stack,
        name: data.error.name
      };
    }

    return entry;
  }

  /**
   * 格式化输出
   */
  formatEntry(entry) {
    if (this.format === 'json') {
      return JSON.stringify(entry);
    }

    // 文本格式
    const levelColors = {
      DEBUG: '\x1b[36m', // cyan
      INFO: '\x1b[32m',  // green
      WARN: '\x1b[33m',  // yellow
      ERROR: '\x1b[31m', // red
      FATAL: '\x1b[35m'  // magenta
    };
    const reset = '\x1b[0m';
    const color = levelColors[entry.level] || '';

    return `${entry.timestamp} ${color}[${entry.level}]${reset} [${entry.service}] ${entry.message}` +
      (Object.keys(entry).length > 4 ? ` ${JSON.stringify(entry)}` : '');
  }

  /**
   * 输出日志
   */
  log(level, message, data) {
    if (level < this.level) return;

    const entry = this.createEntry(level, message, data);
    const formatted = this.formatEntry(entry);

    this.outputs.forEach(output => {
      if (output === 'console') {
        if (level >= LogLevel.ERROR) {
          console.error(formatted);
        } else if (level >= LogLevel.WARN) {
          console.warn(formatted);
        } else {
          console.log(formatted);
        }
      }
    });

    return entry;
  }

  /**
   * 日志方法
   */
  debug(message, data) {
    return this.log(LogLevel.DEBUG, message, data);
  }

  info(message, data) {
    return this.log(LogLevel.INFO, message, data);
  }

  warn(message, data) {
    return this.log(LogLevel.WARN, message, data);
  }

  error(message, data) {
    return this.log(LogLevel.ERROR, message, data);
  }

  fatal(message, data) {
    const entry = this.log(LogLevel.FATAL, message, data);
    // FATAL 级别可以触发告警
    if (process.env.ALERT_ON_FATAL === 'true') {
      this.sendAlert(entry);
    }
    return entry;
  }

  /**
   * 发送告警
   */
  async sendAlert(entry) {
    // 可以集成到告警系统
    console.error('[ALERT] Fatal error:', entry.message);
  }

  /**
   * 创建子日志器
   */
  child(options = {}) {
    const childLogger = new Logger({
      service: options.service || this.service,
      level: options.level || this.level,
      format: options.format || this.format,
      outputs: options.outputs || this.outputs
    });
    childLogger.context = { ...this.context, ...options.context };
    return childLogger;
  }
}

/**
 * 请求日志中间件
 */
function requestLogger(logger) {
  return (req, res, next) => {
    const start = Date.now();
    const requestId = req.headers['x-request-id'] || 
      `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // 设置上下文
    logger.setContext({
      requestId,
      method: req.method,
      path: req.path,
      ip: req.ip || req.connection.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    // 记录请求
    logger.info('Request started', {
      query: req.query,
      body: req.method !== 'GET' ? '[REDACTED]' : undefined
    });

    // 记录响应
    const originalEnd = res.end;
    res.end = function(chunk, encoding) {
      const duration = Date.now() - start;
      
      logger.info('Request completed', {
        statusCode: res.statusCode,
        duration: `${duration}ms`,
        contentLength: res.getHeader('content-length')
      });

      logger.clearContext();
      originalEnd.call(this, chunk, encoding);
    };

    next();
  };
}

/**
 * 性能日志
 */
class PerformanceLogger {
  constructor(logger) {
    this.logger = logger;
    this.timers = new Map();
  }

  start(name) {
    this.timers.set(name, { start: process.hrtime.bigint(), name });
  }

  end(name, data = {}) {
    const timer = this.timers.get(name);
    if (!timer) return;

    const end = process.hrtime.bigint();
    const durationMs = Number(end - timer.start) / 1_000_000;

    this.logger.debug(`Performance: ${name}`, {
      ...data,
      duration: `${durationMs.toFixed(2)}ms`
    });

    this.timers.delete(name);
    return durationMs;
  }
}

/**
 * 审计日志
 */
class AuditLogger {
  constructor(logger) {
    this.logger = logger.child({ service: 'audit' });
  }

  log(userId, action, resource, details = {}) {
    this.logger.info(`Audit: ${action}`, {
      userId,
      action,
      resource,
      ...details,
      timestamp: new Date().toISOString()
    });
  }
}

// 创建默认日志器
const defaultLogger = new Logger();

// 导出
module.exports = {
  Logger,
  LogLevel,
  requestLogger,
  PerformanceLogger,
  AuditLogger,
  logger: defaultLogger,

  // 便捷方法
  debug: defaultLogger.debug.bind(defaultLogger),
  info: defaultLogger.info.bind(defaultLogger),
  warn: defaultLogger.warn.bind(defaultLogger),
  error: defaultLogger.error.bind(defaultLogger),
  fatal: defaultLogger.fatal.bind(defaultLogger)
};
