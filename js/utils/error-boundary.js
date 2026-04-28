/**
 * 前端错误处理模块
 * P1-13: 错误边界 + 全局错误捕获
 */

/**
 * 全局错误处理器
 */
const ErrorHandler = {
  // 错误日志
  errors: [],
  
  // 最大日志数量
  maxErrors: 100,
  
  // 错误回调
  callbacks: [],
  
  /**
   * 记录错误
   */
  log(error, context = {}) {
    const errorRecord = {
      id: Date.now(),
      message: error.message || String(error),
      stack: error.stack,
      timestamp: new Date().toISOString(),
      context,
      url: window.location.href,
      userAgent: navigator.userAgent
    };
    
    this.errors.unshift(errorRecord);
    
    // 限制日志数量
    if (this.errors.length > this.maxErrors) {
      this.errors = this.errors.slice(0, this.maxErrors);
    }
    
    // 打印到控制台
    console.error('[ErrorHandler]', errorRecord);
    
    // 触发回调
    this.callbacks.forEach(cb => {
      try {
        cb(errorRecord);
      } catch (e) {
        console.error('[ErrorHandler] Callback error:', e);
      }
    });
    
    return errorRecord;
  },
  
  /**
   * 注册错误回调
   */
  onError(callback) {
    this.callbacks.push(callback);
    return () => {
      this.callbacks = this.callbacks.filter(cb => cb !== callback);
    };
  },
  
  /**
   * 获取错误日志
   */
  getErrors(limit = 50) {
    return this.errors.slice(0, limit);
  },
  
  /**
   * 清空错误日志
   */
  clearErrors() {
    this.errors = [];
  },
  
  /**
   * 初始化全局错误捕获
   */
  init() {
    // 捕获 JavaScript 错误
    window.onerror = (message, source, lineno, colno, error) => {
      this.log(error || new Error(message), {
        source,
        line: lineno,
        column: colno
      });
      
      // 返回 true 阻止默认错误处理
      return false;
    };
    
    // 捕获 Promise 未处理 rejection
    window.addEventListener('unhandledrejection', (event) => {
      this.log(event.reason, {
        type: 'unhandledrejection'
      });
    });
    
    // 捕获资源加载错误
    window.addEventListener('error', (event) => {
      if (event.target && (event.target.tagName === 'SCRIPT' || event.target.tagName === 'LINK' || event.target.tagName === 'IMG')) {
        this.log(new Error(`Resource load failed: ${event.target.src || event.target.href}`), {
          type: 'resource',
          element: event.target.tagName,
          src: event.target.src || event.target.href
        });
      }
    }, true);
    
    console.log('[ErrorHandler] Global error handler initialized');
  }
};

/**
 * 错误边界组件（用于页面级错误捕获）
 */
class ErrorBoundary {
  constructor(options = {}) {
    this.fallback = options.fallback || this.defaultFallback;
    this.onError = options.onError;
    this.hasError = false;
    this.error = null;
  }
  
  defaultFallback(error, retry) {
    return `
      <div class="error-boundary" style="
        padding: 40px;
        text-align: center;
        background: var(--bg-secondary);
        border: 1px solid var(--danger);
        border-radius: 12px;
        margin: 20px;
      ">
        <div style="font-size: 48px; margin-bottom: 16px;">⚠️</div>
        <h3 style="color: var(--danger); margin-bottom: 12px;">页面出错了</h3>
        <p style="color: var(--text-secondary); margin-bottom: 20px;">
          ${error.message}
        </p>
        <button onclick="${retry}" style="
          padding: 8px 24px;
          background: var(--primary);
          color: white;
          border: none;
          border-radius: 6px;
          cursor: pointer;
        ">重试</button>
      </div>
    `;
  }
  
  /**
   * 包裹一个渲染函数
   */
  wrap(renderFn, containerId) {
    try {
      if (this.hasError) {
        return this.fallback(this.error, `ErrorBoundary.reset('${containerId}')`);
      }
      
      const result = renderFn();
      return result;
    } catch (error) {
      this.hasError = true;
      this.error = error;
      
      ErrorHandler.log(error, { containerId });
      
      if (this.onError) {
        this.onError(error);
      }
      
      return this.fallback(error, `ErrorBoundary.reset('${containerId}')`);
    }
  }
  
  /**
   * 重置错误状态
   */
  reset(containerId) {
    this.hasError = false;
    this.error = null;
    
    const container = document.getElementById(containerId);
    if (container && window.renderPage) {
      window.renderPage(containerId);
    }
  }
}

// 静态方法用于全局重置
ErrorBoundary.reset = function(containerId) {
  const boundaries = window.__errorBoundaries || {};
  if (boundaries[containerId]) {
    boundaries[containerId].reset(containerId);
  }
};

// 存储全局错误边界实例
window.__errorBoundaries = {};

/**
 * 创建错误边界
 */
function createErrorBoundary(id, options = {}) {
  const boundary = new ErrorBoundary(options);
  window.__errorBoundaries[id] = boundary;
  return boundary;
}

/**
 * 安全执行函数
 */
function safeExecute(fn, fallback = null, context = {}) {
  try {
    return fn();
  } catch (error) {
    ErrorHandler.log(error, context);
    return fallback;
  }
}

/**
 * 安全异步执行
 */
async function safeAsync(fn, fallback = null, context = {}) {
  try {
    return await fn();
  } catch (error) {
    ErrorHandler.log(error, context);
    return fallback;
  }
}

/**
 * 页面错误提示
 */
function showError(message, duration = 5000) {
  const container = document.createElement('div');
  container.className = 'global-error-toast';
  container.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    padding: 16px 24px;
    background: var(--danger);
    color: white;
    border-radius: 8px;
    z-index: 10000;
    animation: slideIn 0.3s ease;
    max-width: 400px;
  `;
  container.innerHTML = `
    <div style="display: flex; align-items: center; gap: 12px;">
      <span style="font-size: 20px;">⚠️</span>
      <span>${message}</span>
    </div>
  `;
  
  document.body.appendChild(container);
  
  if (duration > 0) {
    setTimeout(() => {
      container.style.animation = 'slideOut 0.3s ease';
      setTimeout(() => container.remove(), 300);
    }, duration);
  }
}

// 导出到全局
window.ErrorHandler = ErrorHandler;
window.ErrorBoundary = ErrorBoundary;
window.createErrorBoundary = createErrorBoundary;
window.safeExecute = safeExecute;
window.safeAsync = safeAsync;
window.showError = showError;

// 自动初始化
document.addEventListener('DOMContentLoaded', () => {
  ErrorHandler.init();
});
