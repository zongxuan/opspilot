/**
 * 前端日志工具
 * P2-3: 替代 console.log，支持生产环境禁用
 */

/**
 * 日志级别
 */
const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
  NONE: 4
};

/**
 * 日志配置
 */
const LogConfig = {
  // 生产环境只输出 WARN 和 ERROR
  level: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? LogLevel.DEBUG
    : LogLevel.WARN,

  // 是否发送到服务器
  sendToServer: false,

  // 服务器日志端点
  serverEndpoint: '/api/logs',

  // 是否在控制台显示时间戳
  showTimestamp: true,

  // 是否显示调用位置
  showCaller: false
};

/**
 * 格式化日志
 */
function formatLog(level, message, data) {
  const timestamp = new Date().toISOString();
  const levelNames = ['DEBUG', 'INFO', 'WARN', 'ERROR'];
  const levelName = levelNames[level] || 'LOG';

  let output = '';
  if (LogConfig.showTimestamp) {
    output += `[${timestamp}] `;
  }
  output += `[${levelName}] `;
  output += message;

  return output;
}

/**
 * 获取调用位置
 */
function getCaller() {
  const stack = new Error().stack;
  if (!stack) return '';

  const lines = stack.split('\n');
  // 跳过前几行（Error, getCaller, 日志方法）
  for (let i = 3; i < lines.length; i++) {
    const line = lines[i];
    if (line && !line.includes('logger.js')) {
      const match = line.match(/at\s+(.+)\s+\((.+):(\d+):(\d+)\)/);
      if (match) {
        return `${match[1]} (${match[2].split('/').pop()}:${match[3]})`;
      }
    }
  }
  return '';
}

/**
 * 发送日志到服务器
 */
async function sendToServer(level, message, data) {
  if (!LogConfig.sendToServer) return;

  try {
    await fetch(LogConfig.serverEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        level,
        message,
        data,
        url: window.location.href,
        userAgent: navigator.userAgent,
        timestamp: new Date().toISOString()
      })
    });
  } catch (e) {
    // 静默失败，避免日志死循环
  }
}

/**
 * 日志器
 */
const logger = {
  /**
   * 设置日志级别
   */
  setLevel(level) {
    LogConfig.level = level;
  },

  /**
   * 启用服务器日志
   */
  enableServerLogging(endpoint) {
    LogConfig.sendToServer = true;
    if (endpoint) {
      LogConfig.serverEndpoint = endpoint;
    }
  },

  /**
   * 调试日志
   */
  debug(message, data) {
    if (LogConfig.level <= LogLevel.DEBUG) {
      const formatted = formatLog(LogLevel.DEBUG, message, data);
      console.debug(formatted, data || '');
      sendToServer('DEBUG', message, data);
    }
  },

  /**
   * 信息日志
   */
  info(message, data) {
    if (LogConfig.level <= LogLevel.INFO) {
      const formatted = formatLog(LogLevel.INFO, message, data);
      console.info('%c' + formatted, 'color: #3b82f6', data || '');
      sendToServer('INFO', message, data);
    }
  },

  /**
   * 警告日志
   */
  warn(message, data) {
    if (LogConfig.level <= LogLevel.WARN) {
      const formatted = formatLog(LogLevel.WARN, message, data);
      console.warn('%c' + formatted, 'color: #f59e0b', data || '');
      sendToServer('WARN', message, data);
    }
  },

  /**
   * 错误日志
   */
  error(message, error, data) {
    if (LogConfig.level <= LogLevel.ERROR) {
      const formatted = formatLog(LogLevel.ERROR, message, data);
      console.error(formatted, error || '', data || '');
      sendToServer('ERROR', message, { error: error?.message, ...data });
    }
  },

  /**
   * 成功日志
   */
  success(message, data) {
    if (LogConfig.level <= LogLevel.INFO) {
      const formatted = formatLog(LogLevel.INFO, message, data);
      console.log('%c' + formatted, 'color: #22c55e', data || '');
    }
  },

  /**
   * 分组日志
   */
  group(label, fn) {
    if (LogConfig.level <= LogLevel.DEBUG) {
      console.group(label);
      try {
        fn();
      } finally {
        console.groupEnd();
      }
    }
  },

  /**
   * 表格日志
   */
  table(data) {
    if (LogConfig.level <= LogLevel.DEBUG) {
      console.table(data);
    }
  },

  /**
   * 时间追踪
   */
  time(label) {
    if (LogConfig.level <= LogLevel.DEBUG) {
      console.time(label);
    }
  },

  timeEnd(label) {
    if (LogConfig.level <= LogLevel.DEBUG) {
      console.timeEnd(label);
    }
  }
};

/**
 * 创建模块日志器
 */
function createLogger(module) {
  return {
    debug: (msg, data) => logger.debug(`[${module}] ${msg}`, data),
    info: (msg, data) => logger.info(`[${module}] ${msg}`, data),
    warn: (msg, data) => logger.warn(`[${module}] ${msg}`, data),
    error: (msg, err, data) => logger.error(`[${module}] ${msg}`, err, data),
    success: (msg, data) => logger.success(`[${module}] ${msg}`, data)
  };
}

// 导出
window.logger = logger;
window.createLogger = createLogger;
window.LogLevel = LogLevel;

// 替换全局 console（可选）
// window.console = new Proxy(console, {
//   get(target, prop) {
//     if (prop === 'log') return logger.info.bind(logger);
//     if (prop === 'debug') return logger.debug.bind(logger);
//     if (prop === 'warn') return logger.warn.bind(logger);
//     if (prop === 'error') return logger.error.bind(logger);
//     return target[prop];
//   }
// });
