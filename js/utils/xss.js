/**
 * XSS 防护工具
 * P2-7: XSS 风险修复
 */

const XSS = {
  /**
   * HTML 转义映射
   */
  escapeMap: {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '/': '&#x2F;',
    '`': '&#x60;',
    '=': '&#x3D;'
  },

  /**
   * 转义 HTML 特殊字符
   * @param {string} str - 待转义字符串
   * @returns {string} 转义后的字符串
   */
  escape(str) {
    if (typeof str !== 'string') {
      return str;
    }
    return str.replace(/[&<>"'`=/]/g, char => this.escapeMap[char]);
  },

  /**
   * 反转义 HTML
   * @param {string} str - HTML 字符串
   * @returns {string} 原始字符串
   */
  unescape(str) {
    if (typeof str !== 'string') {
      return str;
    }
    const unescapeMap = {};
    Object.entries(this.escapeMap).forEach(([k, v]) => {
      unescapeMap[v] = k;
    });
    return str.replace(/&(?:amp|lt|gt|quot|#x27|#x2F|#x60|#x3D);/g, entity => unescapeMap[entity] || entity);
  },

  /**
   * 安全设置 innerHTML
   * @param {HTMLElement} element - DOM 元素
   * @param {string} html - HTML 字符串
   */
  setHTML(element, html) {
    if (typeof element === 'string') {
      element = document.querySelector(element);
    }
    if (!element) return;
    
    // 先清空
    element.textContent = '';
    
    // 使用 DOMParser 解析
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    
    // 移除危险元素
    const dangerous = doc.querySelectorAll('script, iframe, object, embed, form, input');
    dangerous.forEach(el => el.remove());
    
    // 移除危险属性
    const allElements = doc.querySelectorAll('*');
    allElements.forEach(el => {
      // 移除事件处理器
      Array.from(el.attributes).forEach(attr => {
        if (attr.name.startsWith('on') || attr.name === 'href' && attr.value.startsWith('javascript:')) {
          el.removeAttribute(attr.name);
        }
      });
    });
    
    // 安全插入
    element.innerHTML = doc.body.innerHTML;
  },

  /**
   * 安全创建元素
   * @param {string} tag - 标签名
   * @param {object} attrs - 属性
   * @param {string} text - 文本内容
   * @returns {HTMLElement}
   */
  createElement(tag, attrs = {}, text = '') {
    const el = document.createElement(tag);
    
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'className') {
        el.className = value;
      } else if (key === 'style' && typeof value === 'object') {
        Object.assign(el.style, value);
      } else if (key.startsWith('data') || key.startsWith('aria')) {
        el.setAttribute(key, value);
      } else if (key === 'href' || key === 'src') {
        // 验证 URL
        if (this.isSafeUrl(value)) {
          el.setAttribute(key, value);
        }
      } else {
        el.setAttribute(key, this.escape(value));
      }
    });
    
    if (text) {
      el.textContent = text;
    }
    
    return el;
  },

  /**
   * 检查 URL 是否安全
   * @param {string} url - URL 字符串
   * @returns {boolean}
   */
  isSafeUrl(url) {
    if (!url) return false;
    
    // 允许的协议
    const allowedProtocols = ['http:', 'https:', 'mailto:', 'tel:'];
    
    try {
      const parsed = new URL(url, window.location.origin);
      return allowedProtocols.includes(parsed.protocol) || parsed.protocol === window.location.protocol;
    } catch {
      // 相对 URL
      return !url.startsWith('javascript:');
    }
  },

  /**
   * 清理 HTML 字符串
   * @param {string} html - 原始 HTML
   * @returns {string} 清理后的 HTML
   */
  sanitize(html) {
    if (!html || typeof html !== 'string') {
      return '';
    }
    
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    
    // 白名单标签
    const allowedTags = ['p', 'br', 'b', 'i', 'u', 'strong', 'em', 'a', 'img', 'ul', 'ol', 'li', 'span', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'pre', 'code', 'blockquote'];
    
    // 白名单属性
    const allowedAttrs = ['href', 'src', 'alt', 'title', 'class', 'id', 'target'];
    
    const walk = (node) => {
      const toRemove = [];
      
      node.childNodes.forEach(child => {
        if (child.nodeType === Node.ELEMENT_NODE) {
          const tagName = child.tagName.toLowerCase();
          
          if (!allowedTags.includes(tagName)) {
            toRemove.push(child);
            return;
          }
          
          // 清理属性
          Array.from(child.attributes).forEach(attr => {
            if (!allowedAttrs.includes(attr.name.toLowerCase())) {
              child.removeAttribute(attr.name);
            } else if (attr.name === 'href' || attr.name === 'src') {
              if (!this.isSafeUrl(attr.value)) {
                child.removeAttribute(attr.name);
              }
            }
          });
          
          walk(child);
        } else if (child.nodeType === Node.TEXT_NODE) {
          // 文本节点保持不变
        } else {
          toRemove.push(child);
        }
      });
      
      toRemove.forEach(el => el.remove());
    };
    
    walk(doc.body);
    
    return doc.body.innerHTML;
  },

  /**
   * 安全的文本渲染（自动转义）
   * @param {string} text - 原始文本
   * @returns {string} 安全的 HTML
   */
  text(text) {
    return this.escape(text);
  },

  /**
   * 格式化用户输入，保留换行
   * @param {string} text - 原始文本
   * @returns {string} 格式化后的 HTML
   */
  formatText(text) {
    if (!text) return '';
    return this.escape(text)
      .replace(/\n/g, '<br>')
      .replace(/  /g, ' &nbsp;');
  }
};

// 便捷方法
const escapeHtml = XSS.escape.bind(XSS);
const sanitizeHtml = XSS.sanitize.bind(XSS);
const safeSetHTML = XSS.setHTML.bind(XSS);

// 导出到全局
window.XSS = XSS;
window.escapeHtml = escapeHtml;
window.sanitizeHtml = sanitizeHtml;
window.safeSetHTML = safeSetHTML;

// 重写 innerHTML setter（可选，开发模式使用）
if (process?.env?.NODE_ENV === 'development') {
  const originalDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  Object.defineProperty(Element.prototype, 'innerHTML', {
    set(value) {
      console.warn('[XSS] Direct innerHTML assignment detected. Consider using safeSetHTML() instead.');
      originalDescriptor.set.call(this, value);
    },
    get() {
      return originalDescriptor.get.call(this);
    }
  });
}
