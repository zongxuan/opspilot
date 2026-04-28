// ============================================
// GLOBAL SECURITY UTILS
// Must be loaded BEFORE all other scripts
// ============================================

/**
 * HTML实体转义 - 防止XSS攻击
 * 所有用户输入必须通过此函数转义后再插入DOM
 */
window.escapeHtml = function(str) {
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
};

/**
 * 安全设置元素文本内容 - 自动转义
 */
window.safeText = function(element, text) {
  if (element) {
    element.textContent = text || '';
  }
};

/**
 * 安全设置元素HTML内容 - 需要手动转义
 */
window.safeHtml = function(element, html) {
  if (element) {
    element.innerHTML = html;
  }
};

/**
 * 显示加载骨架屏
 */
window.showAssetLoadingSkeleton = function() {
  const container = document.getElementById('assetTable');
  if (!container) return;
  
  container.innerHTML = `
    <div class="skeleton-wrapper">
      ${Array(8).fill(`
        <div class="skeleton-row" style="display:grid;grid-template-columns:repeat(9,1fr);gap:8px;padding:12px 16px;border-bottom:1px solid var(--border-light)">
          <div class="skeleton-cell skeleton-text"></div>
          <div class="skeleton-cell skeleton-text"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text"></div>
          <div class="skeleton-cell skeleton-badge"></div>
          <div class="skeleton-cell skeleton-actions"></div>
        </div>
      `).join('')}
    </div>
  `;
};

// 防抖函数
window.debounce = function(fn, delay = 300) {
  let timer = null;
  return function(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
};

// 节流函数
window.throttle = function(fn, limit = 100) {
  let inThrottle = false;
  return function(...args) {
    if (!inThrottle) {
      fn.apply(this, args);
      inThrottle = true;
      setTimeout(() => inThrottle = false, limit);
    }
  };
};

console.log('[Security] escapeHtml and utility functions loaded');
