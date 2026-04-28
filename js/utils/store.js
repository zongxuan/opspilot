/**
 * 前端状态管理模块
 * P1-12: 轻量级状态管理（类似 Zustand）
 */

/**
 * 创建状态存储
 * @param {object} initialState - 初始状态
 * @param {object} actions - 操作方法
 */
function createStore(initialState, actions = {}) {
  let state = { ...initialState };
  const listeners = new Set();

  const store = {
    /**
     * 获取当前状态
     */
    getState() {
      return { ...state };
    },

    /**
     * 更新状态
     */
    setState(updater) {
      const prevState = state;
      state = typeof updater === 'function' 
        ? { ...state, ...updater(state) } 
        : { ...state, ...updater };
      
      // 通知监听器
      listeners.forEach(listener => listener(state, prevState));
    },

    /**
     * 订阅状态变化
     */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /**
     * 重置状态
     */
    reset() {
      state = { ...initialState };
      listeners.forEach(listener => listener(state, initialState));
    }
  };

  // 绑定 actions
  Object.entries(actions).forEach(([name, action]) => {
    store[name] = (...args) => action(store, ...args);
  });

  return store;
}

/**
 * 全局应用状态
 */
const AppStore = createStore(
  // 初始状态
  {
    user: null,
    theme: localStorage.getItem('ops-theme') || 'dark',
    locale: localStorage.getItem('ops-locale') || 'zh-CN',
    sidebarCollapsed: false,
    notifications: [],
    
    // 资产相关
    assets: [],
    assetsLoading: false,
    assetsFilter: {},
    
    // 工单相关
    workorders: [],
    workordersLoading: false,
    workordersFilter: {},
    
    // 告警相关
    alerts: [],
    alertsLoading: false,
    alertsFilter: {},
    
    // 服务器相关
    servers: [],
    serversLoading: false,
    
    // 统计数据
    stats: {
      onlineHosts: 0,
      alertHosts: 0,
      pendingWorkorders: 0,
      activeAlerts: 0
    }
  },
  
  // Actions
  {
    // 用户操作
    setUser(store, user) {
      store.setState({ user });
    },
    
    logout(store) {
      store.setState({ user: null });
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    },
    
    // 主题操作
    setTheme(store, theme) {
      localStorage.setItem('ops-theme', theme);
      document.documentElement.setAttribute('data-theme', theme);
      store.setState({ theme });
    },
    
    toggleTheme(store) {
      const newTheme = store.getState().theme === 'dark' ? 'light' : 'dark';
      store.setTheme(newTheme);
    },
    
    // 语言操作
    setLocale(store, locale) {
      localStorage.setItem('ops-locale', locale);
      document.documentElement.setAttribute('lang', locale);
      store.setState({ locale });
    },
    
    // 侧边栏
    toggleSidebar(store) {
      store.setState({ sidebarCollapsed: !store.getState().sidebarCollapsed });
    },
    
    // 通知
    addNotification(store, notification) {
      const id = Date.now();
      const notifications = [...store.getState().notifications, { ...notification, id }];
      store.setState({ notifications });
      
      // 自动移除
      if (notification.duration !== 0) {
        setTimeout(() => store.removeNotification(id), notification.duration || 5000);
      }
      
      return id;
    },
    
    removeNotification(store, id) {
      const notifications = store.getState().notifications.filter(n => n.id !== id);
      store.setState({ notifications });
    },
    
    // 资产操作
    setAssets(store, assets) {
      store.setState({ assets, assetsLoading: false });
    },
    
    setAssetsLoading(store, loading) {
      store.setState({ assetsLoading: loading });
    },
    
    setAssetsFilter(store, filter) {
      store.setState({ assetsFilter: { ...store.getState().assetsFilter, ...filter } });
    },
    
    // 工单操作
    setWorkorders(store, workorders) {
      store.setState({ workorders, workordersLoading: false });
    },
    
    setWorkordersLoading(store, loading) {
      store.setState({ workordersLoading: loading });
    },
    
    // 告警操作
    setAlerts(store, alerts) {
      store.setState({ alerts, alertsLoading: false });
    },
    
    setAlertsLoading(store, loading) {
      store.setState({ alertsLoading: loading });
    },
    
    // 服务器操作
    setServers(store, servers) {
      store.setState({ servers, serversLoading: false });
    },
    
    // 统计数据
    setStats(store, stats) {
      store.setState({ stats: { ...store.getState().stats, ...stats } });
    }
  }
);

/**
 * React Hooks 风格的状态订阅
 */
function useStore(store, selector = state => state) {
  const [state, setState] = React.useState(() => selector(store.getState()));
  
  React.useEffect(() => {
    return store.subscribe((newState) => {
      const selected = selector(newState);
      if (selected !== state) {
        setState(selected);
      }
    });
  }, [selector]);
  
  return state;
}

/**
 * 非 React 环境的简单订阅
 */
function observeStore(store, selector, onChange) {
  let currentState = selector(store.getState());
  
  return store.subscribe((state) => {
    const nextState = selector(state);
    if (nextState !== currentState) {
      currentState = nextState;
      onChange(currentState);
    }
  });
}

// 导出到全局
window.createStore = createStore;
window.AppStore = AppStore;
window.useStore = typeof React !== 'undefined' ? useStore : null;
window.observeStore = observeStore;

console.log('[Store] State management initialized');
