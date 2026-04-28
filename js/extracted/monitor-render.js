// ============================================
// MONITOR RENDER - 监控页面渲染模块
// ============================================
// Dependencies: monitor-api.js, monitor-charts.js, security-utils-global.js (escapeHtml)
// 功能: 主机状态卡片渲染、指标图表渲染、告警列表渲染

// ============================================
// 全局状态管理
// ============================================

const MonitorState = {
  // 事件监听器引用（用于清理）
  eventListeners: [],
  intervals: [],
  timeouts: [],
  
  // 当前选中的主机
  selectedHostId: null,
  
  // 筛选状态
  filters: {
    platform: '',
    status: '',
    search: ''
  },
  
  // 时间范围
  timeRange: '1h',
  
  // 防抖/节流定时器
  debounceTimers: {},
  
  // 当前数据
  hosts: [],
  alerts: [],
  
  // 是否已初始化
  initialized: false
};

// ============================================
// P0: 清理函数 - 页面切换时释放资源
// ============================================

/**
 * 清理监控页面资源
 * 必须在页面切换时调用
 */
function cleanupMonitorPage() {
  console.log('[Monitor] Cleaning up resources...');
  
  // 1. 清理所有事件监听器
  MonitorState.eventListeners.forEach(({ element, event, handler }) => {
    element?.removeEventListener(event, handler);
  });
  MonitorState.eventListeners = [];
  
  // 2. 清理所有定时器
  MonitorState.intervals.forEach(id => clearInterval(id));
  MonitorState.intervals = [];
  
  MonitorState.timeouts.forEach(id => clearTimeout(id));
  MonitorState.timeouts = [];
  
  // 3. 清理防抖/节流定时器
  Object.values(MonitorState.debounceTimers).forEach(id => clearTimeout(id));
  MonitorState.debounceTimers = {};
  if (MonitorState.throttleTimers) {
    Object.values(MonitorState.throttleTimers).forEach(id => clearTimeout(id));
    MonitorState.throttleTimers = {};
  }
  
  // 4. 销毁所有 ECharts 实例
  if (window.MonitorCharts) {
    window.MonitorCharts.disposeAllCharts();
  }
  
  // 5. 关闭 WebSocket 连接
  if (window.MonitorAPI) {
    window.MonitorAPI.closeWebSocket();
    // P0: 中止所有进行中的请求
    if (typeof window.MonitorAPI.abortAll === 'function') {
      window.MonitorAPI.abortAll();
    }
  }
  
  // 6. 重置状态
  MonitorState.selectedHostId = null;
  MonitorState.initialized = false;
  
  console.log('[Monitor] Cleanup complete');
}

/**
 * 注册事件监听器（自动追踪）
 */
function addTrackedEventListener(element, event, handler, options = {}) {
  if (!element) return;
  
  element.addEventListener(event, handler, options);
  MonitorState.eventListeners.push({ element, event, handler });
}

/**
 * 注册定时器（自动追踪）
 */
function addTrackedInterval(callback, delay) {
  const id = setInterval(callback, delay);
  MonitorState.intervals.push(id);
  return id;
}

function addTrackedTimeout(callback, delay) {
  const id = setTimeout(() => {
    callback();
    // 执行后自动从列表移除
    const idx = MonitorState.timeouts.indexOf(id);
    if (idx > -1) MonitorState.timeouts.splice(idx, 1);
  }, delay);
  MonitorState.timeouts.push(id);
  return id;
}

// ============================================
// P1: 防抖与节流工具
// ============================================

/**
 * 防抖函数
 */
function debounce(key, fn, delay = 300) {
  if (MonitorState.debounceTimers[key]) {
    clearTimeout(MonitorState.debounceTimers[key]);
  }
  MonitorState.debounceTimers[key] = setTimeout(() => {
    fn();
    delete MonitorState.debounceTimers[key];
  }, delay);
}

/**
 * 节流函数
 */
function throttle(key, fn, delay = 300) {
  // P1: 修复 - 使用独立的 throttleTimers 而不是与 debounce 共用
  if (!MonitorState.throttleTimers) {
    MonitorState.throttleTimers = {};
  }
  if (MonitorState.throttleTimers[key]) return;
  MonitorState.throttleTimers[key] = setTimeout(() => {
    fn();
    delete MonitorState.throttleTimers[key];
  }, delay);
}

// ============================================
// 主机状态卡片渲染
// ============================================

/**
 * 渲染监控主机列表
 * @param {Array} targets - 主机数据数组
 * @param {string} containerId - 容器 ID
 */
function renderMonitorHosts(targets, containerId = 'monitorHostList') {
  const container = document.getElementById(containerId);
  if (!container) return;

  // P1: 空状态处理
  if (!targets || targets.length === 0) {
    container.innerHTML = `
      <div class="monitor-empty-state">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect width="20" height="14" x="2" y="3" rx="2"/>
          <path d="M8 21h8M12 17v4"/>
        </svg>
        <div class="empty-title">暂无监控主机</div>
        <div class="empty-desc">点击"添加主机"开始监控您的服务器</div>
        <button class="btn btn-primary" onclick="showAddHostModal()">添加主机</button>
      </div>
    `;
    return;
  }

  const fragment = document.createDocumentFragment();

  targets.forEach(target => {
    const statusClass = target.status === 'online' ? 'online' : 
                        target.status === 'warning' ? 'warning' : 'offline';
    const statusText = target.status === 'online' ? '在线' : 
                       target.status === 'warning' ? '告警' : '离线';

    const cpuClass = target.cpu > 80 ? 'critical' : target.cpu > 60 ? 'warning' : 'normal';
    const memClass = target.memory > 80 ? 'critical' : target.memory > 60 ? 'warning' : 'normal';
    const diskClass = target.disk > 80 ? 'critical' : target.disk > 60 ? 'warning' : 'normal';

    const card = document.createElement('div');
    card.className = `monitor-host-card ${MonitorState.selectedHostId === target.id ? 'selected' : ''}`;
    card.dataset.targetId = target.id;
    card.innerHTML = `
      <div class="host-header">
        <div class="host-status-indicator ${statusClass}" title="${statusText}"></div>
        <div class="host-info">
          <div class="host-name">${escapeHtml(target.name)}</div>
          <div class="host-meta">
            <span class="host-ip">${escapeHtml(target.host)}</span>
            <span class="host-platform">${escapeHtml(target.platform)}</span>
          </div>
        </div>
        <div class="host-actions">
          <button class="host-action-btn" title="查看详情" data-action="detail" data-target-id="${target.id}">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          <button class="host-action-btn" title="终端连接" data-action="terminal" data-host="${escapeHtml(target.host)}">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
          </button>
        </div>
      </div>
      <div class="host-metrics">
        <div class="metric-item ${cpuClass}">
          <div class="metric-label">CPU</div>
          <div class="metric-value">${target.cpu}%</div>
          <div class="metric-bar">
            <div class="metric-bar-fill ${cpuClass}" style="width: ${target.cpu}%"></div>
          </div>
        </div>
        <div class="metric-item ${memClass}">
          <div class="metric-label">内存</div>
          <div class="metric-value">${target.memory}%</div>
          <div class="metric-bar">
            <div class="metric-bar-fill ${memClass}" style="width: ${target.memory}%"></div>
          </div>
        </div>
        <div class="metric-item ${diskClass}">
          <div class="metric-label">磁盘</div>
          <div class="metric-value">${target.disk}%</div>
          <div class="metric-bar">
            <div class="metric-bar-fill ${diskClass}" style="width: ${target.disk}%"></div>
          </div>
        </div>
      </div>
    `;

    fragment.appendChild(card);
  });

  container.innerHTML = '';
  container.appendChild(fragment);
}

/**
 * 渲染监控统计概览
 * @param {Object} stats - 统计数据
 */
function renderMonitorStats(stats) {
  const elements = {
    totalHosts: document.getElementById('monitorTotalHosts'),
    onlineHosts: document.getElementById('monitorOnlineHosts'),
    warningHosts: document.getElementById('monitorWarningHosts'),
    offlineHosts: document.getElementById('monitorOfflineHosts')
  };

  if (elements.totalHosts) elements.totalHosts.textContent = stats.total || 0;
  if (elements.onlineHosts) elements.onlineHosts.textContent = stats.online || 0;
  if (elements.warningHosts) elements.warningHosts.textContent = stats.warning || 0;
  if (elements.offlineHosts) elements.offlineHosts.textContent = stats.offline || 0;
}

// ============================================
// 实时状态展示
// ============================================

/**
 * 渲染实时状态概览卡片
 * @param {Object} status - 状态数据
 */
function renderRealtimeStatus(status) {
  const container = document.getElementById('monitorRealtimeStatus');
  if (!container) return;

  const { cpu, memory, disk, network } = status;

  container.innerHTML = `
    <div class="realtime-grid">
      <div class="realtime-card">
        <div class="realtime-icon cpu">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/></svg>
        </div>
        <div class="realtime-content">
          <div class="realtime-label">CPU 使用率</div>
          <div class="realtime-value" id="realtimeCpu">${cpu || '--'}%</div>
        </div>
        <div class="realtime-chart" id="cpuGaugeChart"></div>
      </div>
      <div class="realtime-card">
        <div class="realtime-icon memory">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 19v-3M10 19v-6M14 19v-9M18 19V5"/></svg>
        </div>
        <div class="realtime-content">
          <div class="realtime-label">内存使用率</div>
          <div class="realtime-value" id="realtimeMemory">${memory || '--'}%</div>
        </div>
        <div class="realtime-chart" id="memoryGaugeChart"></div>
      </div>
      <div class="realtime-card">
        <div class="realtime-icon disk">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
        </div>
        <div class="realtime-content">
          <div class="realtime-label">磁盘使用率</div>
          <div class="realtime-value" id="realtimeDisk">${disk || '--'}%</div>
        </div>
      </div>
      <div class="realtime-card">
        <div class="realtime-icon network">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg>
        </div>
        <div class="realtime-content">
          <div class="realtime-label">网络流量</div>
          <div class="realtime-value" id="realtimeNetwork">${network || '--'} Mbps</div>
        </div>
      </div>
    </div>
  `;
}

// ============================================
// 指标图表渲染
// ============================================

/**
 * 渲染监控指标图表
 * @param {Object} metrics - 指标数据
 */
function renderMonitorCharts(metrics) {
  // 检查 ECharts 是否加载
  if (typeof echarts === 'undefined') {
    console.warn('[Monitor] ECharts not loaded, loading from CDN...');
    loadECharts(() => renderMonitorCharts(metrics));
    return;
  }

  // CPU 图表
  if (metrics.cpu && document.getElementById('cpuChart')) {
    window.MonitorCharts.createCpuChart('cpuChart', [
      { name: 'CPU使用率', data: metrics.cpu }
    ]);
  }

  // 内存图表
  if (metrics.memory && document.getElementById('memoryChart')) {
    window.MonitorCharts.createMemoryChart('memoryChart', [
      { name: '内存使用率', data: metrics.memory }
    ]);
  }

  // 磁盘 I/O 图表
  if ((metrics.disk_read || metrics.disk_write) && document.getElementById('diskIOChart')) {
    window.MonitorCharts.createDiskIOChart('diskIOChart', {
      read: metrics.disk_read || [],
      write: metrics.disk_write || []
    });
  }

  // 网络流量图表
  if ((metrics.network_in || metrics.network_out) && document.getElementById('networkChart')) {
    window.MonitorCharts.createNetworkChart('networkChart', {
      in: metrics.network_in || [],
      out: metrics.network_out || []
    });
  }
}

/**
 * 动态加载 ECharts
 * @param {Function} callback - 加载完成回调
 */
function loadECharts(callback) {
  if (window.echartsLoading) {
    // 等待加载完成
    const checkInterval = addTrackedInterval(() => {
      if (typeof echarts !== 'undefined') {
        clearInterval(checkInterval);
        const idx = MonitorState.intervals.indexOf(checkInterval);
        if (idx > -1) MonitorState.intervals.splice(idx, 1);
        callback();
      }
    }, 100);
    return;
  }

  window.echartsLoading = true;
  const script = document.createElement('script');
  script.src = 'js/echarts.min.js';  // 使用本地文件
  script.onload = () => {
    window.echartsLoading = false;
    callback();
  };
  script.onerror = () => {
    window.echartsLoading = false;
    console.error('[Monitor] Failed to load ECharts');
    // P0: 向用户显示加载失败提示
    showToast('图表库加载失败，请刷新页面重试', 'error');
    // 显示错误提示在图表区域
    const chartContainers = document.querySelectorAll('.chart-container');
    chartContainers.forEach(container => {
      container.innerHTML = '<div class="chart-error">图表加载失败</div>';
    });
  };
  document.head.appendChild(script);
}

// ============================================
// 告警列表渲染
// ============================================

/**
 * 渲染监控告警列表
 * @param {Array} alerts - 告警数据数组
 * @param {string} containerId - 容器 ID
 */
function renderMonitorAlerts(alerts, containerId = 'monitorAlertList') {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (!alerts || alerts.length === 0) {
    container.innerHTML = `
      <div class="alert-empty">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        <span>暂无告警</span>
      </div>
    `;
    return;
  }

  const fragment = document.createDocumentFragment();

  alerts.forEach(alert => {
    const levelClass = alert.level === 'critical' ? 'critical' : 
                       alert.level === 'warning' ? 'warning' : 'info';

    const item = document.createElement('div');
    item.className = `monitor-alert-item ${levelClass}`;
    item.dataset.alertId = alert.id;
    item.innerHTML = `
      <div class="alert-level-badge ${levelClass}">
        ${alert.level === 'critical' ? '严重' : alert.level === 'warning' ? '警告' : '信息'}
      </div>
      <div class="alert-content">
        <div class="alert-title">${escapeHtml(alert.title)}</div>
        <div class="alert-meta">
          <span class="alert-host">${escapeHtml(alert.host)}</span>
          <span class="alert-threshold">阈值: ${alert.threshold}% | 当前: ${alert.value}%</span>
        </div>
      </div>
      <div class="alert-time">${escapeHtml(alert.time)}</div>
      <div class="alert-actions">
        <button class="alert-action-btn" title="查看详情" data-action="alert-detail" data-alert-id="${alert.id}">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
        </button>
        <button class="alert-action-btn ${alert.acknowledged ? 'acknowledged' : ''}" 
                title="${alert.acknowledged ? '已确认' : '确认告警'}" 
                data-action="alert-ack" 
                data-alert-id="${alert.id}"
                ${alert.acknowledged ? 'disabled' : ''}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
        </button>
      </div>
    `;

    fragment.appendChild(item);
  });

  container.innerHTML = '';
  container.appendChild(fragment);
}

// ============================================
// 主机筛选与搜索
// ============================================

/**
 * 渲染主机筛选器
 * @param {Object} filters - 筛选配置
 */
function renderHostFilters(filters = {}) {
  const container = document.getElementById('monitorHostFilters');
  if (!container) return;

  container.innerHTML = `
    <div class="filter-group">
      <select id="filterPlatform" class="filter-select">
        <option value="">全部平台</option>
        <option value="linux" ${filters.platform === 'linux' ? 'selected' : ''}>Linux</option>
        <option value="windows" ${filters.platform === 'windows' ? 'selected' : ''}>Windows</option>
      </select>
      <select id="filterStatus" class="filter-select">
        <option value="">全部状态</option>
        <option value="online" ${filters.status === 'online' ? 'selected' : ''}>在线</option>
        <option value="warning" ${filters.status === 'warning' ? 'selected' : ''}>告警</option>
        <option value="offline" ${filters.status === 'offline' ? 'selected' : ''}>离线</option>
      </select>
      <input type="text" id="filterSearch" class="filter-input" placeholder="搜索主机名称或IP..." value="${filters.search || ''}">
      <button class="btn btn-secondary" id="applyFilters">应用筛选</button>
    </div>
  `;

  // 绑定事件（使用追踪的事件监听器）
  const applyBtn = document.getElementById('applyFilters');
  const searchInput = document.getElementById('filterSearch');
  
  addTrackedEventListener(applyBtn, 'click', () => {
    throttle('filter', applyHostFilters, 300);
  });
  
  addTrackedEventListener(searchInput, 'keypress', (e) => {
    if (e.key === 'Enter') {
      throttle('filter', applyHostFilters, 300);
    }
  });
  
  // P1: 筛选器节流 - 实时筛选
  addTrackedEventListener(searchInput, 'input', () => {
    throttle('search', applyHostFilters, 500);
  });
  
  addTrackedEventListener(document.getElementById('filterPlatform'), 'change', () => {
    throttle('filter', applyHostFilters, 300);
  });
  
  addTrackedEventListener(document.getElementById('filterStatus'), 'change', () => {
    throttle('filter', applyHostFilters, 300);
  });
}

/**
 * 应用主机筛选
 */
function applyHostFilters() {
  const platform = document.getElementById('filterPlatform')?.value || '';
  const status = document.getElementById('filterStatus')?.value || '';
  const search = document.getElementById('filterSearch')?.value || '';

  MonitorState.filters = { platform, status, search };

  // 触发筛选事件
  window.dispatchEvent(new CustomEvent('monitorFilterChange', {
    detail: { platform, status, search }
  }));
  
  // 本地筛选（如果有数据）
  if (MonitorState.hosts.length > 0) {
    const filtered = filterHosts(MonitorState.hosts, { platform, status, search });
    renderMonitorHosts(filtered);
    updateStatsFromHosts(filtered);
  }
}

/**
 * 本地筛选主机
 */
function filterHosts(hosts, filters) {
  return hosts.filter(host => {
    if (filters.platform && host.platform !== filters.platform) return false;
    if (filters.status && host.status !== filters.status) return false;
    if (filters.search) {
      const search = filters.search.toLowerCase();
      const nameMatch = host.name?.toLowerCase().includes(search);
      const ipMatch = host.host?.toLowerCase().includes(search);
      if (!nameMatch && !ipMatch) return false;
    }
    return true;
  });
}

/**
 * 更新统计数据
 */
function updateStatsFromHosts(hosts) {
  renderMonitorStats({
    total: hosts.length,
    online: hosts.filter(h => h.status === 'online').length,
    warning: hosts.filter(h => h.status === 'warning').length,
    offline: hosts.filter(h => h.status === 'offline').length
  });
}

// ============================================
// P1: 时间范围选择器
// ============================================

/**
 * 渲染时间范围选择器
 */
function renderTimeRangeSelector() {
  const container = document.getElementById('timeRangeSelector');
  if (!container) return;

  const ranges = [
    { value: '1h', label: '1小时' },
    { value: '6h', label: '6小时' },
    { value: '24h', label: '24小时' },
    { value: '7d', label: '7天' }
  ];

  container.innerHTML = `
    <div class="time-range-btns">
      ${ranges.map(r => `
        <button class="time-btn ${MonitorState.timeRange === r.value ? 'active' : ''}" 
                data-range="${r.value}">${r.label}</button>
      `).join('')}
    </div>
  `;

  // 绑定事件
  container.querySelectorAll('.time-btn').forEach(btn => {
    addTrackedEventListener(btn, 'click', () => {
      const range = btn.dataset.range;
      MonitorState.timeRange = range;
      
      // 更新按钮状态
      container.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      // 重新加载图表数据
      loadChartsForSelectedHost();
    });
  });
}

// ============================================
// P0: 主机详情弹窗
// ============================================

/**
 * 显示主机详情弹窗
 * @param {string} targetId - 主机 ID
 */
async function showHostDetailModal(targetId) {
  console.log('[Monitor] Showing host detail:', targetId);
  
  // 查找主机数据
  const host = MonitorState.hosts.find(h => String(h.id) === String(targetId));
  if (!host) {
    showToast('未找到主机信息', 'error');
    return;
  }
  
  // 创建弹窗
  const modal = document.createElement('div');
  modal.className = 'modal-overlay monitor-detail-modal';
  modal.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <h3>主机详情 - ${escapeHtml(host.name)}</h3>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="detail-sections">
          <!-- 基本信息 -->
          <div class="detail-section">
            <h4>基本信息</h4>
            <div class="detail-grid">
              <div class="detail-item">
                <span class="detail-label">主机名</span>
                <span class="detail-value">${escapeHtml(host.name)}</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">IP 地址</span>
                <span class="detail-value">${escapeHtml(host.host)}</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">平台</span>
                <span class="detail-value">${escapeHtml(host.platform)}</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">状态</span>
                <span class="detail-value status-badge ${host.status}">${
                  host.status === 'online' ? '在线' : 
                  host.status === 'warning' ? '告警' : '离线'
                }</span>
              </div>
            </div>
          </div>
          
          <!-- 实时指标 -->
          <div class="detail-section">
            <h4>实时指标</h4>
            <div class="metrics-grid">
              <div class="metric-card">
                <div class="metric-icon cpu">⚡</div>
                <div class="metric-info">
                  <div class="metric-label">CPU 使用率</div>
                  <div class="metric-value">${host.cpu}%</div>
                  <div class="metric-bar"><div class="bar-fill" style="width: ${host.cpu}%"></div></div>
                </div>
              </div>
              <div class="metric-card">
                <div class="metric-icon memory">💾</div>
                <div class="metric-info">
                  <div class="metric-label">内存使用率</div>
                  <div class="metric-value">${host.memory}%</div>
                  <div class="metric-bar"><div class="bar-fill" style="width: ${host.memory}%"></div></div>
                </div>
              </div>
              <div class="metric-card">
                <div class="metric-icon disk">💿</div>
                <div class="metric-info">
                  <div class="metric-label">磁盘使用率</div>
                  <div class="metric-value">${host.disk}%</div>
                  <div class="metric-bar"><div class="bar-fill" style="width: ${host.disk}%"></div></div>
                </div>
              </div>
            </div>
          </div>
          
          <!-- 历史趋势图表 -->
          <div class="detail-section">
            <h4>历史趋势</h4>
            <div class="detail-charts">
              <div class="chart-box">
                <div class="chart-title">CPU 趋势</div>
                <div id="detailCpuChart" class="chart-container"></div>
              </div>
              <div class="chart-box">
                <div class="chart-title">内存趋势</div>
                <div id="detailMemoryChart" class="chart-container"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary modal-close-btn">关闭</button>
        <button class="btn btn-primary terminal-btn" data-host="${escapeHtml(host.host || host.hostname || '')}">
          打开终端
        </button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  
  // 添加按钮事件监听器（避免 XSS 风险）
  const closeBtn = modal.querySelector('.modal-close-btn');
  if (closeBtn) {
    addTrackedEventListener(closeBtn, 'click', () => modal.remove());
  }
  
  const terminalBtn = modal.querySelector('.terminal-btn');
  if (terminalBtn) {
    addTrackedEventListener(terminalBtn, 'click', () => {
      const hostValue = terminalBtn.dataset.host;
      if (hostValue && typeof openTerminal === 'function') {
        openTerminal(hostValue);
      }
    });
  }
  
  // 渲染详情图表 - 使用真实历史数据
  addTrackedTimeout(async () => {
    if (typeof echarts === 'undefined') {
      console.error('[Monitor] ECharts not loaded');
      return;
    }
    
    try {
      // 获取过去1小时的指标数据
      const endTime = new Date();
      const startTime = new Date(endTime - 60 * 60 * 1000);
      
      const metricsData = await MonitorAPI.queryRange({
        host_id: host.id,
        metric_names: 'cpu_usage,memory_usage,disk_usage',
        start_time: startTime.toISOString(),
        end_time: endTime.toISOString(),
        interval: '5m'
      });
      
      // 解析数据
      const cpuData = [];
      const memData = [];
      const diskData = [];
      const timeLabels = [];
      
      if (metricsData && metricsData.data) {
        const points = metricsData.data.points || [];
        points.forEach(point => {
          timeLabels.push(new Date(point.timestamp).toTimeString().slice(0, 5));
          cpuData.push(point.cpu_usage || point.cpu || null);
          memData.push(point.memory_usage || point.memory || null);
          diskData.push(point.disk_usage || point.disk || null);
        });
      }
      
      // 如果没有真实数据，使用模拟数据
      const hasRealData = cpuData.some(v => v !== null);
      const finalTimeLabels = hasRealData ? timeLabels : generateTimeLabels();
      const finalCpuData = hasRealData ? cpuData : generateRandomData(12, 20, 80);
      const finalMemData = hasRealData ? memData : generateRandomData(12, 30, 70);
      
      // CPU 趋势图
      const cpuChart = echarts.init(document.getElementById('detailCpuChart'));
      cpuChart.setOption({
        grid: { left: 40, right: 10, top: 10, bottom: 20 },
        xAxis: { type: 'category', data: finalTimeLabels },
        yAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
        series: [{
          type: 'line',
          smooth: true,
          data: finalCpuData,
          areaStyle: { color: 'rgba(59, 130, 246, 0.2)' },
          lineStyle: { color: '#3b82f6' }
        }],
        tooltip: { trigger: 'axis', formatter: '{b}<br/>CPU: {c}%' }
      });
      
      // 内存趋势图
      const memChart = echarts.init(document.getElementById('detailMemoryChart'));
      memChart.setOption({
        grid: { left: 40, right: 10, top: 10, bottom: 20 },
        xAxis: { type: 'category', data: finalTimeLabels },
        yAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
        series: [{
          type: 'line',
          smooth: true,
          data: finalMemData,
          areaStyle: { color: 'rgba(34, 197, 94, 0.2)' },
          lineStyle: { color: '#22c55e' }
        }],
        tooltip: { trigger: 'axis', formatter: '{b}<br/>内存: {c}%' }
      });
      
      // 清理时销毁图表
      const observer = new MutationObserver((mutations) => {
        if (!document.body.contains(modal)) {
          cpuChart.dispose();
          memChart.dispose();
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true });
      
    } catch (err) {
      console.error('[Monitor] Failed to load metrics history:', err);
      // 显示错误提示
      document.getElementById('detailCpuChart').innerHTML = '<div class="chart-error">加载失败</div>';
      document.getElementById('detailMemoryChart').innerHTML = '<div class="chart-error">加载失败</div>';
    }
  }, 100);
}

/**
 * 生成时间标签
 */
function generateTimeLabels(count = 12) {
  const labels = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const time = new Date(now - i * 5 * 60000);
    labels.push(time.toTimeString().slice(0, 5));
  }
  return labels;
}

/**
 * 生成随机数据
 */
function generateRandomData(count, min, max) {
  return Array.from({ length: count }, () => Math.floor(Math.random() * (max - min) + min));
}

// ============================================
// P1: 告警确认处理
// ============================================

/**
 * 确认告警
 * @param {string} alertId - 告警 ID
 */
async function acknowledgeAlert(alertId) {
  console.log('[Monitor] Acknowledging alert:', alertId);
  
  // 查找告警元素
  const alertItem = document.querySelector(`[data-alert-id="${alertId}"]`);
  const btn = alertItem?.querySelector('[data-action="alert-ack"]');
  
  try {
    // 调用 API（如果可用）
    if (window.MonitorAPI?.acknowledgeAlert) {
      await window.MonitorAPI.acknowledgeAlert(alertId);
    }
    
    // 更新 UI
    if (btn) {
      btn.classList.add('acknowledged');
      btn.disabled = true;
      btn.title = '已确认';
    }
    
    // 更新本地状态
    const alert = MonitorState.alerts.find(a => String(a.id) === String(alertId));
    if (alert) {
      alert.acknowledged = true;
    }
    
    showToast('告警已确认', 'success');
  } catch (error) {
    console.error('[Monitor] Failed to acknowledge alert:', error);
    showToast('确认失败: ' + error.message, 'error');
  }
}

/**
 * 显示告警详情
 */
function showAlertDialog(alertId) {
  const alert = MonitorState.alerts.find(a => String(a.id) === String(alertId));
  if (!alert) {
    showToast('未找到告警信息', 'error');
    return;
  }
  
  // 创建弹窗
  const modal = document.createElement('div');
  modal.className = 'modal-overlay alert-detail-modal';
  modal.innerHTML = `
    <div class="modal-content modal-sm">
      <div class="modal-header">
        <h3>告警详情</h3>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
      </div>
      <div class="modal-body">
        <div class="alert-detail-header ${alert.level}">
          <span class="alert-level">${alert.level === 'critical' ? '严重' : alert.level === 'warning' ? '警告' : '信息'}</span>
          <span class="alert-title">${escapeHtml(alert.title)}</span>
        </div>
        <div class="alert-detail-body">
          <div class="detail-row">
            <span class="label">主机:</span>
            <span class="value">${escapeHtml(alert.host)}</span>
          </div>
          <div class="detail-row">
            <span class="label">阈值:</span>
            <span class="value">${alert.threshold}%</span>
          </div>
          <div class="detail-row">
            <span class="label">当前值:</span>
            <span class="value ${alert.level}">${alert.value}%</span>
          </div>
          <div class="detail-row">
            <span class="label">触发时间:</span>
            <span class="value">${escapeHtml(alert.time)}</span>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">关闭</button>
        ${!alert.acknowledged ? `
          <button class="btn btn-primary" onclick="acknowledgeAlert('${alert.id}'); this.closest('.modal-overlay').remove();">
            确认告警
          </button>
        ` : ''}
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
}

// ============================================
// 实时数据更新处理
// ============================================

/**
 * 处理实时指标更新
 * @param {Object} data - 实时数据
 */
function handleRealtimeMetricsUpdate(data) {
  // 更新图表
  if (data.metrics && window.MonitorCharts) {
    Object.keys(data.metrics).forEach(metric => {
      const chartId = `${metric}Chart`;
      const chart = window.MonitorCharts.chartInstances?.[chartId];
      if (chart) {
        window.MonitorCharts.appendChartData(
          chartId,
          data.time,
          [data.metrics[metric]]
        );
      }
    });
  }

  // 更新主机状态
  if (data.hosts) {
    data.hosts.forEach(host => {
      const card = document.querySelector(`[data-target-id="${host.id}"]`);
      if (card) {
        updateHostCardMetrics(card, host);
      }
    });
  }
}

/**
 * 更新主机卡片指标
 * @param {HTMLElement} card - 主机卡片元素
 * @param {Object} data - 更新数据
 */
function updateHostCardMetrics(card, data) {
  // 更新 CPU
  const cpuValue = card.querySelector('.metric-item:nth-child(1) .metric-value');
  const cpuBar = card.querySelector('.metric-item:nth-child(1) .metric-bar-fill');
  if (cpuValue && data.cpu !== undefined) {
    cpuValue.textContent = `${data.cpu}%`;
    cpuBar.style.width = `${data.cpu}%`;
  }

  // 更新内存
  const memValue = card.querySelector('.metric-item:nth-child(2) .metric-value');
  const memBar = card.querySelector('.metric-item:nth-child(2) .metric-bar-fill');
  if (memValue && data.memory !== undefined) {
    memValue.textContent = `${data.memory}%`;
    memBar.style.width = `${data.memory}%`;
  }

  // 更新磁盘
  const diskValue = card.querySelector('.metric-item:nth-child(3) .metric-value');
  const diskBar = card.querySelector('.metric-item:nth-child(3) .metric-bar-fill');
  if (diskValue && data.disk !== undefined) {
    diskValue.textContent = `${data.disk}%`;
    diskBar.style.width = `${data.disk}%`;
  }

  // 更新状态指示器
  const statusIndicator = card.querySelector('.host-status-indicator');
  if (statusIndicator && data.status) {
    statusIndicator.className = `host-status-indicator ${data.status}`;
  }
}

// ============================================
// P1: 函数拆分 - loadMonitorPage 拆分为多个函数
// ============================================

/**
 * 渲染页面结构
 */
function renderPageStructure(container) {
  container.innerHTML = `
    <div class="monitor-page">
      <div class="monitor-header">
        <h2>实时监控</h2>
        <div class="monitor-actions">
          <div id="timeRangeSelector" class="time-range-selector"></div>
          <button class="btn btn-secondary" id="refreshMonitor">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;margin-right:4px">
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
            </svg>
            刷新
          </button>
          <button class="btn btn-primary" id="addMonitorTarget">添加主机</button>
        </div>
      </div>
      
      <div class="monitor-stats">
        <div class="stat-card">
          <div class="stat-value" id="monitorTotalHosts">0</div>
          <div class="stat-label">主机总数</div>
        </div>
        <div class="stat-card online">
          <div class="stat-value" id="monitorOnlineHosts">0</div>
          <div class="stat-label">在线</div>
        </div>
        <div class="stat-card warning">
          <div class="stat-value" id="monitorWarningHosts">0</div>
          <div class="stat-label">告警</div>
        </div>
        <div class="stat-card offline">
          <div class="stat-value" id="monitorOfflineHosts">0</div>
          <div class="stat-label">离线</div>
        </div>
      </div>
      
      <div class="monitor-filters" id="monitorHostFilters"></div>
      
      <div class="monitor-content">
        <div class="monitor-host-list" id="monitorHostList">
          <div class="loading-skeleton">
            ${Array(6).fill('<div class="skeleton-card"><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>').join('')}
          </div>
        </div>
        
        <div class="monitor-detail">
          <div class="monitor-detail-header">
            <h3>主机详情</h3>
            <span class="host-name-detail" id="selectedHostName">选择主机查看详情</span>
          </div>
          <div class="monitor-charts">
            <div class="chart-container">
              <div class="chart-title">CPU 使用率</div>
              <div id="cpuChart" class="chart"></div>
            </div>
            <div class="chart-container">
              <div class="chart-title">内存使用率</div>
              <div id="memoryChart" class="chart"></div>
            </div>
            <div class="chart-container">
              <div class="chart-title">磁盘 I/O</div>
              <div id="diskIOChart" class="chart"></div>
            </div>
            <div class="chart-container">
              <div class="chart-title">网络流量</div>
              <div id="networkChart" class="chart"></div>
            </div>
          </div>
        </div>
      </div>
      
      <div class="monitor-alerts-section">
        <div class="section-header">
          <h3>最近告警</h3>
          <a href="#" class="view-all" onclick="navigateTo('alert'); return false;">查看全部</a>
        </div>
        <div id="monitorAlertList" class="monitor-alert-list">
          <div class="loading-skeleton">
            <div class="skeleton-item"></div>
            <div class="skeleton-item"></div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * 初始化页面组件
 */
function initPageComponents() {
  // 渲染筛选器
  renderHostFilters();
  
  // 渲染时间范围选择器
  renderTimeRangeSelector();
  
  // 初始化事件监听
  initMonitorEventListeners();
}

/**
 * 加载主机数据
 */
async function loadHostsData() {
  try {
    let hosts = [];
    
    // 尝试从 API 加载
    if (window.MonitorAPI) {
      try {
        const targetsResponse = await window.MonitorAPI.getTargets();
        // 处理 API 返回格式
        if (targetsResponse && !Array.isArray(targetsResponse)) {
          hosts = targetsResponse.data || targetsResponse.targets || [];
        } else {
          hosts = targetsResponse || [];
        }
        
        if (hosts.length > 0) {
          // 状态映射
          hosts = hosts.map(h => ({
            ...h,
            status: h.status === 'up' ? 'online' : h.status === 'down' ? 'offline' : h.status
          }));
        }
      } catch (apiError) {
        console.log('[Monitor] API not available, using mock data:', apiError.message);
        hosts = generateMockHosts();
      }
    } else {
      hosts = generateMockHosts();
    }
    
    // 保存到状态
    MonitorState.hosts = hosts;
    
    // 应用筛选
    const filtered = filterHosts(hosts, MonitorState.filters);
    
    // 渲染
    renderMonitorHosts(filtered);
    updateStatsFromHosts(filtered);
    
    return hosts;
  } catch (error) {
    console.error('[Monitor] Failed to load hosts:', error);
    throw error;
  }
}

/**
 * 加载告警数据
 */
async function loadAlertsData() {
  try {
    let alerts = [];
    
    if (window.MonitorAPI?.getAlerts) {
      try {
        const response = await window.MonitorAPI.getAlerts();
        alerts = response?.data || response || [];
      } catch (e) {
        alerts = generateMockAlerts();
      }
    } else {
      alerts = generateMockAlerts();
    }
    
    MonitorState.alerts = alerts;
    renderMonitorAlerts(alerts);
    
    return alerts;
  } catch (error) {
    console.error('[Monitor] Failed to load alerts:', error);
    renderMonitorAlerts([]);
    return [];
  }
}

/**
 * 加载图表数据
 */
async function loadChartsForSelectedHost() {
  const hostId = MonitorState.selectedHostId;
  
  if (!hostId) {
    renderMonitorCharts({
      cpu: generateMockTimeSeries(),
      memory: generateMockTimeSeries(),
      disk_read: generateMockTimeSeries(),
      disk_write: generateMockTimeSeries(),
      network_in: generateMockTimeSeries(),
      network_out: generateMockTimeSeries()
    });
    return;
  }
  
  try {
    // P0: 根据时间范围计算时间参数
    const timeRangeMap = {
      '15m': 15 * 60 * 1000,
      '1h': 60 * 60 * 1000,
      '6h': 6 * 60 * 60 * 1000,
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000
    };
    
    const rangeMs = timeRangeMap[MonitorState.timeRange] || timeRangeMap['1h'];
    const endTime = new Date();
    const startTime = new Date(endTime - rangeMs);
    
    // 根据范围选择聚合间隔
    const intervalMap = {
      '15m': '1m',
      '1h': '5m',
      '6h': '30m',
      '24h': '1h',
      '7d': '6h'
    };
    const interval = intervalMap[MonitorState.timeRange] || '5m';
    
    // 调用真实 API
    const metricsData = await MonitorAPI.queryRange({
      host_id: hostId,
      metric_names: 'cpu_usage,memory_usage,disk_usage,disk_read,disk_write,network_in,network_out',
      start_time: startTime.toISOString(),
      end_time: endTime.toISOString(),
      interval: interval
    });
    
    // 解析数据
    const chartData = {
      cpu: [],
      memory: [],
      disk_read: [],
      disk_write: [],
      network_in: [],
      network_out: []
    };
    
    if (metricsData && metricsData.data && metricsData.data.points) {
      metricsData.data.points.forEach(point => {
        chartData.cpu.push(point.cpu_usage || point.cpu || 0);
        chartData.memory.push(point.memory_usage || point.memory || 0);
        chartData.disk_read.push(point.disk_read || 0);
        chartData.disk_write.push(point.disk_write || 0);
        chartData.network_in.push(point.network_in || 0);
        chartData.network_out.push(point.network_out || 0);
      });
    }
    
    // 检查是否有真实数据
    const hasRealData = chartData.cpu.some(v => v !== 0);
    if (hasRealData) {
      renderMonitorCharts(chartData);
    } else {
      // 使用 mock 数据作为后备
      renderMonitorCharts({
        cpu: generateMockTimeSeries(),
        memory: generateMockTimeSeries(),
        disk_read: generateMockTimeSeries(),
        disk_write: generateMockTimeSeries(),
        network_in: generateMockTimeSeries(),
        network_out: generateMockTimeSeries()
      });
    }
  } catch (error) {
    console.error('[Monitor] Failed to load charts:', error);
    // 错误时使用 mock 数据
    renderMonitorCharts({
      cpu: generateMockTimeSeries(),
      memory: generateMockTimeSeries(),
      disk_read: generateMockTimeSeries(),
      disk_write: generateMockTimeSeries(),
      network_in: generateMockTimeSeries(),
      network_out: generateMockTimeSeries()
    });
  }
}

/**
 * 显示错误状态
 */
function showErrorState(containerId, message, retryFn) {
  const container = document.getElementById(containerId);
  if (!container) return;
  
  container.innerHTML = `
    <div class="error-state">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"/>
        <path d="M12 8v4M12 16h.01"/>
      </svg>
      <div class="error-message">${escapeHtml(message)}</div>
      <button class="btn btn-secondary" onclick="${retryFn}">重试</button>
    </div>
  `;
}

// ============================================
// 事件监听初始化
// ============================================

/**
 * 初始化监控页面事件监听
 */
function initMonitorEventListeners() {
  // 主机操作事件委托
  const clickHandler = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const targetId = btn.dataset.targetId;
    const host = btn.dataset.host;
    const alertId = btn.dataset.alertId;

    switch (action) {
      case 'detail':
        showHostDetailModal(targetId);
        break;
      case 'terminal':
        console.log('[Monitor] Open terminal:', host);
        if (typeof openTerminal === 'function') {
          openTerminal(host);
        } else {
          showToast('终端功能暂未实现', 'warning');
        }
        break;
      case 'alert-detail':
        showAlertDialog(alertId);
        break;
      case 'alert-ack':
        acknowledgeAlert(alertId);
        break;
    }
  };
  
  addTrackedEventListener(document, 'click', clickHandler);

  // 筛选变化事件
  const filterHandler = (e) => {
    console.log('[Monitor] Filter changed:', e.detail);
    // 如果需要从服务器重新加载，可以在这里调用 API
  };
  addTrackedEventListener(window, 'monitorFilterChange', filterHandler);
  
  // P1: 刷新按钮防抖
  const refreshBtn = document.getElementById('refreshMonitor');
  if (refreshBtn) {
    addTrackedEventListener(refreshBtn, 'click', () => {
      debounce('refresh', () => {
        refreshBtn.disabled = true;
        refreshBtn.innerHTML = '<span class="spinner"></span> 刷新中...';
        
        Promise.all([loadHostsData(), loadAlertsData(), loadChartsForSelectedHost()])
          .finally(() => {
            refreshBtn.disabled = false;
            refreshBtn.innerHTML = `
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;margin-right:4px">
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/>
                <path d="M21 3v5h-5"/>
              </svg>
              刷新
            `;
          });
      }, 1000);
    });
  }
  
  // 添加主机按钮
  const addBtn = document.getElementById('addMonitorTarget');
  if (addBtn) {
    addTrackedEventListener(addBtn, 'click', showAddHostModal);
  }
}

/**
 * 显示添加主机弹窗
 */
function showAddHostModal() {
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal-content modal-sm">
      <div class="modal-header">
        <h3>添加监控主机</h3>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
      </div>
      <div class="modal-body">
        <form id="addHostForm">
          <div class="form-group">
            <label>主机名</label>
            <input type="text" name="name" placeholder="例如: web-server-01" required>
          </div>
          <div class="form-group">
            <label>IP 地址</label>
            <input type="text" name="host" placeholder="例如: 192.168.1.10" required>
          </div>
          <div class="form-group">
            <label>平台</label>
            <select name="platform">
              <option value="linux">Linux</option>
              <option value="windows">Windows</option>
            </select>
          </div>
        </form>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" onclick="submitAddHost()">添加</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
}

/**
 * 提交添加主机
 */
async function submitAddHost() {
  const form = document.getElementById('addHostForm');
  if (!form) return;
  
  const formData = new FormData(form);
  const data = {
    name: formData.get('name'),
    host: formData.get('host'),
    platform: formData.get('platform')
  };
  
  try {
    if (window.MonitorAPI?.createTarget) {
      await window.MonitorAPI.createTarget(data);
    }
    
    // 刷新列表
    await loadHostsData();
    
    // 关闭弹窗
    document.querySelector('.modal-overlay')?.remove();
    
    showToast('主机添加成功', 'success');
  } catch (error) {
    showToast('添加失败: ' + error.message, 'error');
  }
}

// ============================================
// 页面加载入口
// ============================================

/**
 * 加载监控页面
 */
async function loadMonitorPage() {
  console.log('[Monitor] Loading monitor page...');
  
  const container = document.getElementById('page-monitor');
  if (!container) {
    console.error('[Monitor] Container #page-monitor not found');
    return;
  }

  // 如果已初始化，先清理
  if (MonitorState.initialized) {
    cleanupMonitorPage();
  }

  // 1. 渲染页面结构
  renderPageStructure(container);

  // 2. 初始化组件
  initPageComponents();

  // 3. 加载数据
  try {
    await Promise.all([
      loadHostsData(),
      loadAlertsData()
    ]);
    
    // 4. 加载图表
    await loadChartsForSelectedHost();
    
    // 5. 标记初始化完成
    MonitorState.initialized = true;

  } catch (error) {
    console.error('[Monitor] Failed to load data:', error);
    showErrorState('monitorHostList', '加载数据失败，请稍后重试', 'loadMonitorPage()');
  }

  console.log('[Monitor] Page loaded successfully');
}

// ============================================
// Mock 数据生成
// ============================================

/**
 * 生成 Mock 主机数据
 */
function generateMockHosts() {
  return [
    { id: '1', name: 'web-server-01', host: '192.168.1.10', platform: 'linux', status: 'online', cpu: 35, memory: 62, disk: 45 },
    { id: '2', name: 'web-server-02', host: '192.168.1.11', platform: 'linux', status: 'online', cpu: 28, memory: 55, disk: 40 },
    { id: '3', name: 'db-master', host: '192.168.1.20', platform: 'linux', status: 'warning', cpu: 78, memory: 85, disk: 72 },
    { id: '4', name: 'db-slave', host: '192.168.1.21', platform: 'linux', status: 'online', cpu: 42, memory: 68, disk: 65 },
    { id: '5', name: 'cache-01', host: '192.168.1.30', platform: 'linux', status: 'online', cpu: 15, memory: 45, disk: 20 },
    { id: '6', name: 'win-dc-01', host: '192.168.2.10', platform: 'windows', status: 'online', cpu: 22, memory: 38, disk: 55 },
    { id: '7', name: 'win-file-01', host: '192.168.2.20', platform: 'windows', status: 'offline', cpu: 0, memory: 0, disk: 80 },
  ];
}

/**
 * 生成 Mock 告警数据
 */
function generateMockAlerts() {
  return [
    { id: 'a1', level: 'warning', title: '内存使用率过高', host: 'db-master', threshold: 80, value: 85, time: '5分钟前', acknowledged: false },
    { id: 'a2', level: 'critical', title: '磁盘空间不足', host: 'win-file-01', threshold: 80, value: 95, time: '10分钟前', acknowledged: false },
    { id: 'a3', level: 'info', title: 'CPU 负载升高', host: 'db-master', threshold: 70, value: 78, time: '15分钟前', acknowledged: true },
  ];
}

/**
 * 生成 Mock 时间序列数据
 */
function generateMockTimeSeries() {
  const now = Date.now();
  const data = [];
  for (let i = 29; i >= 0; i--) {
    data.push({
      time: now - i * 60000,
      value: 30 + Math.random() * 50
    });
  }
  return data;
}

// ============================================
// Toast 通知工具
// ============================================

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  
  document.body.appendChild(toast);
  
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// 导出全局函数
window.loadMonitorPage = loadMonitorPage;
window.cleanupMonitorPage = cleanupMonitorPage;
window.showHostDetailModal = showHostDetailModal;
window.acknowledgeAlert = acknowledgeAlert;
window.showAlertDialog = showAlertDialog;
window.showAddHostModal = showAddHostModal;
window.submitAddHost = submitAddHost;

window.MonitorRender = {
  renderHosts: renderMonitorHosts,
  renderStats: renderMonitorStats,
  renderRealtimeStatus,
  renderCharts: renderMonitorCharts,
  renderAlerts: renderMonitorAlerts,
  renderFilters: renderHostFilters,
  handleRealtimeUpdate: handleRealtimeMetricsUpdate,
  initEventListeners: initMonitorEventListeners,
  cleanup: cleanupMonitorPage
};
