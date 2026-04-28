/**
 * 前端资源管理器
 * P2-12: 防止内存泄漏
 */

/**
 * 资源管理器
 * 自动清理定时器、事件监听器、网络请求等
 */
class ResourceManager {
  constructor() {
    this.timers = new Set();
    this.intervals = new Set();
    this.listeners = new Map(); // element -> [{event, handler}]
    this.abortControllers = new Set();
    this.websockets = new Set();
  }

  /**
   * 创建定时器（自动清理）
   */
  setTimeout(fn, delay, ...args) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn(...args);
    }, delay);
    this.timers.add(id);
    return id;
  }

  /**
   * 创建间隔定时器（自动清理）
   */
  setInterval(fn, delay, ...args) {
    const id = setInterval(fn, delay, ...args);
    this.intervals.add(id);
    return id;
  }

  /**
   * 清除定时器
   */
  clearTimeout(id) {
    clearTimeout(id);
    this.timers.delete(id);
  }

  /**
   * 清除间隔定时器
   */
  clearInterval(id) {
    clearInterval(id);
    this.intervals.delete(id);
  }

  /**
   * 添加事件监听器（自动清理）
   */
  addEventListener(element, event, handler, options) {
    if (typeof element === 'string') {
      element = document.querySelector(element);
    }
    if (!element) return;

    element.addEventListener(event, handler, options);
    
    if (!this.listeners.has(element)) {
      this.listeners.set(element, []);
    }
    this.listeners.get(element).push({ event, handler });
  }

  /**
   * 移除事件监听器
   */
  removeEventListener(element, event, handler) {
    if (typeof element === 'string') {
      element = document.querySelector(element);
    }
    if (!element) return;

    element.removeEventListener(event, handler);
    
    if (this.listeners.has(element)) {
      const listeners = this.listeners.get(element);
      const index = listeners.findIndex(l => l.event === event && l.handler === handler);
      if (index !== -1) {
        listeners.splice(index, 1);
      }
    }
  }

  /**
   * 创建可取消的 fetch
   */
  async fetch(url, options = {}) {
    const controller = new AbortController();
    this.abortControllers.add(controller);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      return response;
    } finally {
      this.abortControllers.delete(controller);
    }
  }

  /**
   * 创建 WebSocket（自动清理）
   */
  createWebSocket(url) {
    const ws = new WebSocket(url);
    this.websockets.add(ws);
    
    ws.addEventListener('close', () => {
      this.websockets.delete(ws);
    });

    return ws;
  }

  /**
   * 清理所有资源
   */
  cleanup() {
    // 清理定时器
    this.timers.forEach(id => clearTimeout(id));
    this.timers.clear();

    // 清理间隔定时器
    this.intervals.forEach(id => clearInterval(id));
    this.intervals.clear();

    // 清理事件监听器
    this.listeners.forEach((listeners, element) => {
      listeners.forEach(({ event, handler }) => {
        element.removeEventListener(event, handler);
      });
    });
    this.listeners.clear();

    // 取消网络请求
    this.abortControllers.forEach(controller => {
      controller.abort();
    });
    this.abortControllers.clear();

    // 关闭 WebSocket
    this.websockets.forEach(ws => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    });
    this.websockets.clear();

    console.log('[ResourceManager] All resources cleaned up');
  }

  /**
   * 获取资源统计
   */
  getStats() {
    return {
      timers: this.timers.size,
      intervals: this.intervals.size,
      listeners: this.listeners.size,
      pendingRequests: this.abortControllers.size,
      websockets: this.websockets.size
    };
  }
}

/**
 * 页面级资源管理器
 * 在页面切换时自动清理
 */
class PageResourceManager extends ResourceManager {
  constructor() {
    super();
    this.pageId = null;
    this.onPageChange = null;
  }

  /**
   * 开始新页面
   */
  startPage(pageId) {
    // 先清理旧资源
    if (this.pageId && this.pageId !== pageId) {
      this.cleanup();
    }
    this.pageId = pageId;
  }

  /**
   * 结束页面
   */
  endPage() {
    this.cleanup();
    this.pageId = null;
  }
}

/**
 * 全局资源管理器实例
 */
const resourceManager = new PageResourceManager();

/**
 * 页面切换钩子
 */
function setupPageCleanup() {
  // 监听页面切换
  const originalPushState = history.pushState;
  history.pushState = function(...args) {
    resourceManager.cleanup();
    return originalPushState.apply(this, args);
  };

  // 监听浏览器后退
  window.addEventListener('popstate', () => {
    resourceManager.cleanup();
  });

  // 页面卸载时清理
  window.addEventListener('beforeunload', () => {
    resourceManager.cleanup();
  });

  console.log('[ResourceManager] Page cleanup hooks installed');
}

// 导出
window.ResourceManager = ResourceManager;
window.PageResourceManager = PageResourceManager;
window.resourceManager = resourceManager;
window.setupPageCleanup = setupPageCleanup;

// 自动初始化
document.addEventListener('DOMContentLoaded', () => {
  setupPageCleanup();
});
