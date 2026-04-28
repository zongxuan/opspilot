/**
 * 工具模块入口
 * 统一导入所有工具
 */

// 加载顺序很重要
const UTIL_SCRIPTS = [
  '/js/utils/logger.js',       // 日志工具
  '/js/utils/helpers.js',      // 通用工具函数
  '/js/utils/xss.js',          // XSS 防护
  '/js/utils/api.js',          // API 封装
  '/js/utils/store.js',        // 状态管理
  '/js/utils/i18n.js',         // 国际化
  '/js/utils/theme.js',        // 主题管理
  '/js/utils/resource-manager.js', // 资源管理
  '/js/utils/error-boundary.js'    // 错误边界
];

/**
 * 加载脚本
 */
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

/**
 * 初始化所有工具模块
 */
async function initUtils() {
  console.log('[Utils] Loading utility modules...');

  for (const src of UTIL_SCRIPTS) {
    try {
      await loadScript(src);
      console.log(`[Utils] Loaded: ${src}`);
    } catch (e) {
      console.error(`[Utils] Failed to load ${src}:`, e);
    }
  }

  console.log('[Utils] All modules loaded');

  // 初始化各模块
  if (window.ThemeManager) {
    window.ThemeManager.init();
  }

  if (window.I18N) {
    await window.I18N.init();
  }

  if (window.ErrorHandler) {
    window.ErrorHandler.init();
  }

  console.log('[Utils] Initialization complete');
}

// 导出
window.initUtils = initUtils;
window.UTIL_SCRIPTS = UTIL_SCRIPTS;

// 自动初始化（可选）
// document.addEventListener('DOMContentLoaded', initUtils);
