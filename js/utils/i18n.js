/**
 * 国际化支持模块
 * P1-9: 国际化 (i18n) 支持
 */

const I18N = {
  // 当前语言
  currentLocale: 'zh-CN',
  
  // 默认语言
  defaultLocale: 'zh-CN',
  
  // 支持的语言列表
  supportedLocales: ['zh-CN', 'en-US', 'ja-JP'],
  
  // 语言包存储
  messages: {},
  
  // 获取翻译文本
  t(key, params = {}) {
    const messages = this.messages[this.currentLocale] || {};
    let text = messages[key] || this.messages[this.defaultLocale]?.[key] || key;
    
    // 参数替换 {name} -> value
    Object.keys(params).forEach(k => {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), params[k]);
    });
    
    return text;
  },
  
  // 设置语言
  setLocale(locale) {
    if (this.supportedLocales.includes(locale)) {
      this.currentLocale = locale;
      localStorage.setItem('ops-locale', locale);
      document.documentElement.setAttribute('lang', locale);
      this.dispatchEvent('localeChange', locale);
    }
  },
  
  // 获取当前语言
  getLocale() {
    return this.currentLocale;
  },
  
  // 加载语言包
  async loadMessages(locale) {
    try {
      const response = await fetch(`/locales/${locale}.json`);
      const messages = await response.json();
      this.messages[locale] = messages;
      return true;
    } catch (err) {
      console.error(`[i18n] Failed to load messages for ${locale}:`, err);
      return false;
    }
  },
  
  // 初始化
  async init() {
    // 从 localStorage 获取保存的语言设置
    const savedLocale = localStorage.getItem('ops-locale');
    
    // 检测浏览器语言
    const browserLocale = navigator.language || navigator.userLanguage;
    
    // 确定使用的语言
    let locale = savedLocale || this.defaultLocale;
    
    // 如果没有保存，尝试使用浏览器语言
    if (!savedLocale && browserLocale) {
      const matchedLocale = this.supportedLocales.find(l => 
        l.toLowerCase().startsWith(browserLocale.toLowerCase().split('-')[0])
      );
      if (matchedLocale) locale = matchedLocale;
    }
    
    // 加载语言包
    await this.loadMessages(this.defaultLocale);
    if (locale !== this.defaultLocale) {
      await this.loadMessages(locale);
    }
    
    this.currentLocale = locale;
    document.documentElement.setAttribute('lang', locale);
    
    console.log(`[i18n] Initialized with locale: ${locale}`);
  },
  
  // 事件分发
  dispatchEvent(name, data) {
    window.dispatchEvent(new CustomEvent(`i18n:${name}`, { detail: data }));
  }
};

// 导出到全局
window.I18N = I18N;

// 简化使用方式
window.t = (key, params) => I18N.t(key, params);
