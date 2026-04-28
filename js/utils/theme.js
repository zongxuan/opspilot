/**
 * 主题管理模块
 * P1-6: 深色/浅色模式切换
 */

const ThemeManager = {
  STORAGE_KEY: 'ops-theme',
  
  // 获取当前主题
  getTheme() {
    return localStorage.getItem(this.STORAGE_KEY) || 'dark';
  },
  
  // 设置主题
  setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(this.STORAGE_KEY, theme);
    this.updateToggleButton();
  },
  
  // 切换主题
  toggle() {
    const current = this.getTheme();
    const next = current === 'dark' ? 'light' : 'dark';
    this.setTheme(next);
  },
  
  // 更新切换按钮图标
  updateToggleButton() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    
    const theme = this.getTheme();
    const sunIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="5"/>
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>
    </svg>`;
    const moonIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
    </svg>`;
    
    btn.innerHTML = theme === 'dark' ? sunIcon : moonIcon;
    btn.title = theme === 'dark' ? '切换到浅色模式' : '切换到深色模式';
  },
  
  // 初始化
  init() {
    // 应用保存的主题
    const savedTheme = this.getTheme();
    this.setTheme(savedTheme);
    
    // 监听系统主题变化
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
        // 如果用户没有手动设置，跟随系统
        if (!localStorage.getItem(this.STORAGE_KEY)) {
          this.setTheme(e.matches ? 'dark' : 'light');
        }
      });
    }
    
    console.log('[Theme] Initialized with theme:', savedTheme);
  }
};

// 页面加载时初始化
document.addEventListener('DOMContentLoaded', () => {
  ThemeManager.init();
});

// 导出到全局
window.ThemeManager = ThemeManager;
