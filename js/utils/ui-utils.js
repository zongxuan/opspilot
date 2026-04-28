/**
 * 全局 UI 工具函数
 * - showLoading() / hideLoading()
 * - showToast(message, type)
 * - showEmptyState(container, options)
 */

// ============ Loading ============
let loadingCount = 0;

function showLoading(text = '加载中...') {
  loadingCount++;
  
  let loader = document.getElementById('global-loading');
  if (!loader) {
    loader = document.createElement('div');
    loader.id = 'global-loading';
    loader.className = 'global-loading';
    loader.innerHTML = `
      <div style="text-align: center;">
        <div class="loading-spinner"></div>
        <div class="loading-text">${text}</div>
      </div>
    `;
    document.body.appendChild(loader);
  }
  
  loader.querySelector('.loading-text').textContent = text;
  loader.classList.add('show');
}

function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1);
  
  if (loadingCount === 0) {
    const loader = document.getElementById('global-loading');
    if (loader) {
      loader.classList.remove('show');
    }
  }
}

// ============ Toast ============
function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  
  const icons = {
    success: '✓',
    error: '✕',
    warning: '⚠',
    info: 'ℹ'
  };
  
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span>${icons[type] || ''}</span><span>${message}</span>`;
  
  container.appendChild(toast);
  
  setTimeout(() => {
    toast.style.animation = 'slideIn 0.3s ease reverse';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// ============ Empty State ============
function showEmptyState(container, options = {}) {
  const {
    icon = '📭',
    title = '暂无数据',
    desc = '这里还没有任何内容'
  } = options;
  
  if (typeof container === 'string') {
    container = document.querySelector(container);
  }
  
  if (!container) return;
  
  container.innerHTML = `
    <div class="empty-state">
      <div class="empty-state-icon">${icon}</div>
      <div class="empty-state-title">${title}</div>
      <div class="empty-state-desc">${desc}</div>
    </div>
  `;
}

// ============ 全局错误处理 ============
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason);
  showToast('操作失败，请稍后重试', 'error');
});

// 导出到全局
window.showLoading = showLoading;
window.hideLoading = hideLoading;
window.showToast = showToast;
window.showEmptyState = showEmptyState;

console.log('[UI Utils] Loaded');
