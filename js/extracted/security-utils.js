// ============================================
// SECURITY UTILS - XSS Prevention & Safe Rendering
// ============================================

/**
 * HTML实体转义 - 防止XSS攻击
 * 所有用户输入必须通过此函数转义后再插入DOM
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  const escapeMap = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '/': '&#x2F;',
    '`': '&#x60;',
    '=': '&#x3D;'
  };
  return String(str).replace(/[&<>"'`=/]/g, char => escapeMap[char]);
}

/**
 * 安全设置元素文本内容 - 自动转义
 * 推荐用于显示用户输入
 */
function safeText(element, text) {
  if (element) {
    element.textContent = text || '';
  }
}

/**
 * 安全设置元素HTML内容 - 需要手动转义
 * 仅在确定内容安全时使用
 */
function safeHtml(element, html) {
  if (element) {
    element.innerHTML = html;
  }
}

/**
 * 创建安全DOM元素工厂函数
 * 使用textContent自动转义文本内容
 */
function createElement(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  
  // 设置属性
  Object.entries(attrs).forEach(([key, value]) => {
    if (key === 'className') {
      el.className = value;
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign(el.style, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'dataset' && typeof value === 'object') {
      Object.entries(value).forEach(([k, v]) => el.dataset[k] = v);
    } else {
      el.setAttribute(key, value);
    }
  });
  
  // 添加子元素
  children.forEach(child => {
    if (typeof child === 'string') {
      el.appendChild(document.createTextNode(child)); // 自动转义
    } else if (child instanceof Node) {
      el.appendChild(child);
    }
  });
  
  return el;
}

/**
 * 使用DocumentFragment批量渲染列表
 * 性能优化：减少DOM重绘次数
 */
function renderList(container, items, renderItem) {
  const fragment = document.createDocumentFragment();
  items.forEach((item, index) => {
    const el = renderItem(item, index);
    if (el) {
      if (typeof el === 'string') {
        const div = document.createElement('div');
        div.innerHTML = el;
        while (div.firstChild) {
          fragment.appendChild(div.firstChild);
        }
      } else if (el instanceof Node) {
        fragment.appendChild(el);
      }
    }
  });
  container.innerHTML = '';
  container.appendChild(fragment);
}

/**
 * 事件委托封装
 * 性能优化：减少事件监听器数量
 */
function delegate(container, eventType, selector, handler) {
  container.addEventListener(eventType, (event) => {
    const target = event.target.closest(selector);
    if (target && container.contains(target)) {
      handler.call(target, event, target);
    }
  });
}

/**
 * 显示加载状态/骨架屏
 */
function showLoading(container, type = 'skeleton') {
  const skeletonHTML = `
    <div class="skeleton-wrapper">
      ${Array(5).fill('<div class="skeleton-row"><div class="skeleton-cell skeleton-text"></div><div class="skeleton-cell skeleton-text-short"></div><div class="skeleton-cell skeleton-badge"></div></div>').join('')}
    </div>
  `;
  container.innerHTML = skeletonHTML;
}

/**
 * 防抖函数
 */
function debounce(fn, delay = 300) {
  let timer = null;
  return function(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

/**
 * 节流函数
 */
function throttle(fn, limit = 100) {
  let inThrottle = false;
  return function(...args) {
    if (!inThrottle) {
      fn.apply(this, args);
      inThrottle = true;
      setTimeout(() => inThrottle = false, limit);
    }
  };
}

// 导出工具函数
if (typeof window !== 'undefined') {
  window.SecurityUtils = {
    escapeHtml,
    safeText,
    safeHtml,
    createElement,
    renderList,
    delegate,
    showLoading,
    debounce,
    throttle
  };
}
