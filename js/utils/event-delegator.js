/**
 * 事件委托工具
 * P2-2: 替换内联事件处理器
 * 
 * 使用方法：
 * 1. 替换 onclick="handleClick()" 为 data-action="click:handleClick"
 * 2. 初始化 EventDelegator.getInstance()
 */

class EventDelegator {
  constructor(root = document) {
    this.root = root;
    this.handlers = new Map();
    this.boundHandler = this.handleEvent.bind(this);
    this.init();
  }

  static instance = null;

  static getInstance(root = document) {
    if (!EventDelegator.instance) {
      EventDelegator.instance = new EventDelegator(root);
    }
    return EventDelegator.instance;
  }

  /**
   * 初始化事件监听
   */
  init() {
    const events = ['click', 'dblclick', 'change', 'input', 'submit', 'focus', 'blur', 'keydown', 'keyup', 'keypress'];
    
    events.forEach(eventType => {
      this.root.addEventListener(eventType, this.boundHandler, true);
    });
  }

  /**
   * 注册处理函数
   */
  register(actionName, handler, options = {}) {
    this.handlers.set(actionName, { handler, ...options });
    return this;
  }

  /**
   * 批量注册
   */
  registerAll(handlers) {
    Object.entries(handlers).forEach(([name, handler]) => {
      this.register(name, handler);
    });
    return this;
  }

  /**
   * 注销处理函数
   */
  unregister(actionName) {
    this.handlers.delete(actionName);
    return this;
  }

  /**
   * 事件处理入口
   */
  handleEvent(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;

    const actionAttr = target.dataset.action;
    if (!actionAttr) return;

    // 解析 action: "click:save" 或 "click:save,change:validate"
    const actions = actionAttr.split(',').map(a => a.trim());
    
    for (const action of actions) {
      const [eventType, handlerName] = action.split(':');
      
      if (eventType === event.type && handlerName) {
        const handlerConfig = this.handlers.get(handlerName);
        
        if (handlerConfig) {
          try {
            // 阻止默认行为（可选）
            if (handlerConfig.preventDefault) {
              event.preventDefault();
            }
            
            // 阻止冒泡（可选）
            if (handlerConfig.stopPropagation) {
              event.stopPropagation();
            }

            // 调用处理函数
            handlerConfig.handler(event, target);
          } catch (error) {
            console.error(`[EventDelegator] Handler "${handlerName}" error:`, error);
          }
        } else {
          console.warn(`[EventDelegator] Unknown handler: ${handlerName}`);
        }
      }
    }
  }

  /**
   * 销毁
   */
  destroy() {
    const events = ['click', 'dblclick', 'change', 'input', 'submit', 'focus', 'blur', 'keydown', 'keyup', 'keypress'];
    events.forEach(eventType => {
      this.root.removeEventListener(eventType, this.boundHandler, true);
    });
    this.handlers.clear();
    EventDelegator.instance = null;
  }
}

/**
 * 通用事件处理器集合
 */
const CommonHandlers = {
  // 表单提交
  submitForm: (event, target) => {
    event.preventDefault();
    const form = target.closest('form');
    if (!form) return;

    const formData = new FormData(form);
    const action = form.action || window.location.href;
    const method = form.method || 'POST';

    // 触发自定义事件
    form.dispatchEvent(new CustomEvent('form:submit', {
      detail: { formData, action, method },
      bubbles: true
    }));
  },

  // 切换显示/隐藏
  toggleVisibility: (event, target) => {
    const selector = target.dataset.toggleTarget;
    if (!selector) return;

    const element = document.querySelector(selector);
    if (element) {
      element.classList.toggle('hidden');
      element.classList.toggle('visible');
    }
  },

  // 切换类
  toggleClass: (event, target) => {
    const className = target.dataset.toggleClass;
    const selector = target.dataset.toggleTarget;
    
    if (selector && className) {
      const element = document.querySelector(selector);
      if (element) {
        element.classList.toggle(className);
      }
    } else if (className) {
      target.classList.toggle(className);
    }
  },

  // 确认删除
  confirmDelete: (event, target) => {
    const message = target.dataset.confirm || '确定要删除吗？';
    if (!confirm(message)) {
      event.preventDefault();
      event.stopPropagation();
      return false;
    }
    // 继续执行删除逻辑
    const deleteUrl = target.dataset.deleteUrl;
    if (deleteUrl) {
      // 发送删除请求
      fetch(deleteUrl, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
          target.dispatchEvent(new CustomEvent('delete:success', { detail: data, bubbles: true }));
        })
        .catch(error => {
          target.dispatchEvent(new CustomEvent('delete:error', { detail: error, bubbles: true }));
        });
    }
  },

  // 复制到剪贴板
  copyToClipboard: async (event, target) => {
    const text = target.dataset.copyText || target.textContent || target.value;
    try {
      await navigator.clipboard.writeText(text);
      target.dispatchEvent(new CustomEvent('copy:success', { bubbles: true }));
      // 显示反馈
      const originalText = target.textContent;
      target.textContent = '已复制!';
      setTimeout(() => target.textContent = originalText, 2000);
    } catch (error) {
      target.dispatchEvent(new CustomEvent('copy:error', { detail: error, bubbles: true }));
    }
  },

  // 加载更多
  loadMore: async (event, target) => {
    if (target.disabled || target.dataset.loading === 'true') return;

    target.dataset.loading = 'true';
    target.disabled = true;
    const originalText = target.textContent;
    target.textContent = '加载中...';

    const url = target.dataset.loadUrl;
    const page = parseInt(target.dataset.page || '1') + 1;

    try {
      const res = await fetch(`${url}?page=${page}`);
      const html = await res.text();
      
      const container = document.querySelector(target.dataset.loadTarget);
      if (container) {
        container.insertAdjacentHTML('beforeend', html);
      }
      
      target.dataset.page = page.toString();
      target.textContent = originalText;
    } catch (error) {
      console.error('[LoadMore] Error:', error);
      target.textContent = '加载失败';
    } finally {
      target.dataset.loading = 'false';
      target.disabled = false;
    }
  },

  // 模态框打开
  openModal: (event, target) => {
    const modalId = target.dataset.modalId;
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.add('active');
      modal.style.display = 'flex';
      document.body.style.overflow = 'hidden';
    }
  },

  // 模态框关闭
  closeModal: (event, target) => {
    const modal = target.closest('.modal-overlay');
    if (modal) {
      modal.classList.remove('active');
      modal.style.display = 'none';
      document.body.style.overflow = '';
    }
  },

  // Tab 切换
  switchTab: (event, target) => {
    const tabGroup = target.dataset.tabGroup;
    const tabId = target.dataset.tabId;

    // 移除所有 active
    document.querySelectorAll(`[data-tab-group="${tabGroup}"]`).forEach(el => {
      el.classList.remove('active');
    });
    document.querySelectorAll(`[data-tab-content="${tabGroup}"]`).forEach(el => {
      el.classList.remove('active');
    });

    // 激活当前
    target.classList.add('active');
    const content = document.querySelector(`[data-tab-content="${tabGroup}"][data-tab-id="${tabId}"]`);
    if (content) {
      content.classList.add('active');
    }
  },

  // 下拉菜单切换
  toggleDropdown: (event, target) => {
    const dropdownId = target.dataset.dropdownId;
    const dropdown = document.getElementById(dropdownId);
    if (dropdown) {
      dropdown.classList.toggle('open');
    }
    // 点击外部关闭
    const closeDropdown = (e) => {
      if (!dropdown.contains(e.target) && !target.contains(e.target)) {
        dropdown.classList.remove('open');
        document.removeEventListener('click', closeDropdown);
      }
    };
    setTimeout(() => document.addEventListener('click', closeDropdown), 0);
  }
};

/**
 * 初始化应用事件
 */
function initAppEvents() {
  const delegator = EventDelegator.getInstance();
  
  // 注册通用处理器
  delegator.registerAll(CommonHandlers);

  // 应用特定处理器可以在这里添加
  delegator.register('saveAsset', async (event, target) => {
    const form = target.closest('form');
    if (!form) return;

    const formData = new FormData(form);
    const id = target.dataset.assetId;
    const url = id ? `/api/assets/${id}` : '/api/assets';
    const method = id ? 'PUT' : 'POST';

    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(formData))
      });
      const data = await res.json();
      
      if (data.success) {
        window.dispatchEvent(new CustomEvent('asset:saved', { detail: data }));
      }
    } catch (error) {
      console.error('[SaveAsset] Error:', error);
    }
  });

  delegator.register('deleteAsset', async (event, target) => {
    if (!confirm('确定要删除此资产吗？')) return;
    
    const id = target.dataset.assetId;
    try {
      const res = await fetch(`/api/assets/${id}`, { method: 'DELETE' });
      const data = await res.json();
      
      if (data.success) {
        const row = target.closest('tr');
        if (row) row.remove();
      }
    } catch (error) {
      console.error('[DeleteAsset] Error:', error);
    }
  });

  return delegator;
}

// 导出
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { EventDelegator, CommonHandlers, initAppEvents };
} else {
  window.EventDelegator = EventDelegator;
  window.CommonHandlers = CommonHandlers;
  window.initAppEvents = initAppEvents;
}
