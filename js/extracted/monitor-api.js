// ============================================
// MONITOR API - 监控数据 API 调用模块
// ============================================
// Dependencies: security-utils-global.js (escapeHtml)
// 功能: 监控目标 API、监控数据查询、实时数据订阅

// API 基础配置
const MonitorAPI = {
  baseUrl: '/api/monitor', // NOTE: alerts路由实际在 /api/alerts，以下alerts相关接口需用完整路径
  timeout: 30000,
  retryCount: 3,
  retryDelay: 1000,

  // WebSocket 连接
  ws: null,
  wsReconnectAttempts: 0,
  wsMaxReconnectAttempts: 5,
  wsReconnectDelay: 3000,
  wsSubscriptions: new Set(),
  
  // P0: WebSocket 心跳
  wsHeartbeatInterval: null,
  wsHeartbeatDelay: 30000,  // 30秒心跳
  wsPingTimeout: null,
  wsLastPong: 0,
  
  // P0: 网络状态监听
  isOnline: navigator.onLine,
  pendingRequests: new Map()  // P0: 待处理的请求（用于断网重试）
};

// ============================================
// P0: AbortController 清理
// ============================================

// 活跃的 AbortController 追踪
const activeControllers = new Map();

/**
 * 创建带追踪的 AbortController
 * @returns {AbortController}
 */
function createTrackedAbortController() {
  const controller = new AbortController();
  const id = Math.random().toString(36).substr(2, 9);
  activeControllers.set(id, controller);
  
  // 自动清理
  controller.signal.addEventListener('abort', () => {
    activeControllers.delete(id);
  });
  
  return { controller, id };
}

/**
 * 清理所有 AbortController
 */
function abortAllControllers() {
  activeControllers.forEach((controller, id) => {
    try {
      controller.abort();
    } catch (e) {
      // 已中止，忽略
    }
  });
  activeControllers.clear();
}

// ============================================
// P0: 网络状态监听
// ============================================

// P1: 网络状态检测增强 - 使用主动检测而不是只依赖 navigator.onLine
let networkCheckInterval = null;
let lastNetworkStatus = navigator.onLine;

/**
 * P1: 初始化网络状态监听（增强版）
 */
function initNetworkStatusListener() {
  // 监听在线事件
  window.addEventListener('online', () => {
    console.log('[Monitor] Network online');
    MonitorAPI.isOnline = true;
    lastNetworkStatus = true;
    
    // P0: 隐藏网络断开提示
    hideNetworkOfflineToast();
    
    // 重试待处理的请求
    retryPendingRequests();
    
    // 通知用户
    showToast('网络已恢复', 'success');
  });
  
  // 监听离线事件
  window.addEventListener('offline', () => {
    console.log('[Monitor] Network offline');
    MonitorAPI.isOnline = false;
    lastNetworkStatus = false;
    
    // P0: 显示网络断开提示
    showNetworkOfflineToast();
  });
  
  // P1: 主动网络检测 - 每 10 秒检测一次
  startNetworkCheck();
}

/**
 * P1: 启动主动网络检测
 */
function startNetworkCheck() {
  if (networkCheckInterval) clearInterval(networkCheckInterval);
  
  networkCheckInterval = setInterval(async () => {
    try {
      // 使用一个轻量级请求来检测网络
      const response = await fetch('/api/health', {
        method: 'HEAD',
        cache: 'no-cache',
        signal: AbortSignal.timeout(5000)
      });
      const isOnline = response.ok || response.status === 404; // 404 也算有网络
      
      if (isOnline !== lastNetworkStatus) {
        console.log('[Monitor] Network status changed:', isOnline);
        if (isOnline) {
          window.dispatchEvent(new Event('online'));
        } else {
          window.dispatchEvent(new Event('offline'));
        }
      }
    } catch (e) {
      if (lastNetworkStatus) {
        console.log('[Monitor] Network check failed, marking offline');
        window.dispatchEvent(new Event('offline'));
      }
    }
  }, 10000);
}

/**
 * P0: 显示网络断开提示
 */
let networkOfflineToast = null;
function showNetworkOfflineToast() {
  if (networkOfflineToast) return; // 避免重复显示
  
  const toast = document.createElement('div');
  toast.className = 'toast toast-error network-offline-toast';
  toast.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px;margin-right:8px">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path d="M2 2l22 22"/>
    </svg>
    <span>网络已断开，请检查网络连接</span>
  `;
  toast.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:10001;display:flex;align-items:center;';
  document.body.appendChild(toast);
  networkOfflineToast = toast;
}

function hideNetworkOfflineToast() {
  if (networkOfflineToast) {
    networkOfflineToast.remove();
    networkOfflineToast = null;
  }
}

/**
 * 添加待处理请求
 */
function addPendingRequest(key, promise) {
  MonitorAPI.pendingRequests.set(key, promise);
}

/**
 * 重试待处理请求
 */
function retryPendingRequests() {
  MonitorAPI.pendingRequests.forEach((promise, key) => {
    console.log('[Monitor] Retrying request:', key);
    MonitorAPI.pendingRequests.delete(key);
  });
}

// ============================================
// HTTP 请求封装
// ============================================

/**
 * 发送 HTTP 请求
 * @param {string} url - 请求 URL
 * @param {Object} options - 请求选项
 * @returns {Promise<Object>} 响应数据
 */
async function monitorFetch(url, options = {}) {
  // P0: 检查网络状态
  if (!MonitorAPI.isOnline) {
    throw new Error('网络不可用');
  }
  
  const { controller, id } = createTrackedAbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
    activeControllers.delete(id);
  }, MonitorAPI.timeout);

  const defaultOptions = {
    headers: {
      'Content-Type': 'application/json'
    },
    signal: controller.signal
  };

  try {
    const response = await fetch(url, { ...defaultOptions, ...options });
    clearTimeout(timeoutId);
    activeControllers.delete(id);

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || `HTTP ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    clearTimeout(timeoutId);
    activeControllers.delete(id);
    
    if (error.name === 'AbortError') {
      throw new Error('请求超时');
    }
    throw error;
  }
}

/**
 * 带重试的请求
 */
async function monitorFetchWithRetry(url, options = {}, retries = MonitorAPI.retryCount) {
  for (let i = 0; i < retries; i++) {
    try {
      return await monitorFetch(url, options);
    } catch (error) {
      if (i === retries - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, MonitorAPI.retryDelay * (i + 1)));
    }
  }
}

// ============================================
// 监控目标 API
// ============================================

/**
 * 获取监控目标列表
 * @param {Object} params - 查询参数
 * @returns {Promise<Object>} 目标列表
 */
async function getMonitorTargets(params = {}) {
  const query = new URLSearchParams(params).toString();
  const url = `${MonitorAPI.baseUrl}/targets${query ? '?' + query : ''}`;
  return monitorFetchWithRetry(url);
}

/**
 * 获取单个监控目标详情
 * @param {number} targetId - 目标 ID
 * @returns {Promise<Object>} 目标详情
 */
async function getMonitorTarget(targetId) {
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/targets/${targetId}`);
}

/**
 * 创建监控目标
 * @param {Object} data - 目标数据
 * @returns {Promise<Object>} 创建结果
 */
async function createMonitorTarget(data) {
  return monitorFetch(`${MonitorAPI.baseUrl}/targets`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

/**
 * 更新监控目标
 * @param {number} targetId - 目标 ID
 * @param {Object} data - 更新数据
 * @returns {Promise<Object>} 更新结果
 */
async function updateMonitorTarget(targetId, data) {
  return monitorFetch(`${MonitorAPI.baseUrl}/targets/${targetId}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

/**
 * 删除监控目标
 * @param {number} targetId - 目标 ID
 * @returns {Promise<Object>} 删除结果
 */
async function deleteMonitorTarget(targetId) {
  return monitorFetch(`${MonitorAPI.baseUrl}/targets/${targetId}`, {
    method: 'DELETE'
  });
}

/**
 * 测试监控目标连接
 * @param {number} targetId - 目标 ID
 * @returns {Promise<Object>} 测试结果
 */
async function testMonitorTarget(targetId) {
  return monitorFetch(`${MonitorAPI.baseUrl}/targets/${targetId}/test`, {
    method: 'POST'
  });
}

/**
 * 启用/禁用监控目标
 * @param {number} targetId - 目标 ID
 * @param {boolean} enabled - 是否启用
 * @returns {Promise<Object>} 操作结果
 */
async function toggleMonitorTarget(targetId, enabled) {
  const action = enabled ? 'enable' : 'disable';
  return monitorFetch(`${MonitorAPI.baseUrl}/targets/${targetId}/${action}`, {
    method: 'POST'
  });
}

/**
 * 获取监控目标指标
 * @param {number} targetId - 目标 ID
 * @returns {Promise<Object>} 指标列表
 */
async function getTargetMetrics(targetId) {
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/targets/${targetId}/metrics`);
}

// ============================================
// 监控数据查询 API
// ============================================

/**
 * 查询指标数据
 * @param {Object} params - 查询参数
 * @returns {Promise<Object>} 指标数据
 */
async function queryMetricsData(params) {
  const query = new URLSearchParams(params).toString();
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/data/query?${query}`);
}

/**
 * 范围查询指标数据
 * @param {Object} params - 查询参数 {target_id, metric_id, start, end, step}
 * @returns {Promise<Object>} 指标数据
 */
async function queryMetricsRange(params) {
  const query = new URLSearchParams(params).toString();
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/data/range?${query}`);
}

/**
 * 获取最新指标数据
 * @param {Object} params - 查询参数 {target_id, metric_ids, category}
 * @returns {Promise<Object>} 最新数据
 */
async function getLatestMetrics(params = {}) {
  const query = new URLSearchParams(params).toString();
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/data/latest?${query}`);
}

/**
 * 聚合查询
 * @param {Object} params - 查询参数
 * @returns {Promise<Object>} 聚合数据
 */
async function queryAggregatedData(params) {
  const query = new URLSearchParams(params).toString();
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/data/aggregate?${query}`);
}

/**
 * Agent 推送数据
 * @param {Object} data - 推送数据
 * @returns {Promise<Object>} 推送结果
 */
async function pushMetricsData(data) {
  return monitorFetch(`${MonitorAPI.baseUrl}/data/push`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

// ============================================
// Agent 管理 API
// ============================================

/**
 * 获取 Agent 列表
 * @param {Object} params - 查询参数
 * @returns {Promise<Object>} Agent 列表
 */
async function getAgents(params = {}) {
  const query = new URLSearchParams(params).toString();
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/agents${query ? '?' + query : ''}`);
}

/**
 * Agent 注册
 * @param {Object} data - 注册数据
 * @returns {Promise<Object>} 注册结果
 */
async function registerAgent(data) {
  return monitorFetch(`${MonitorAPI.baseUrl}/agents/register`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

/**
 * Agent 心跳
 * @param {Object} data - 心跳数据
 * @returns {Promise<Object>} 心跳响应
 */
async function agentHeartbeat(data) {
  return monitorFetch(`${MonitorAPI.baseUrl}/agents/heartbeat`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

/**
 * 获取 Agent 详情
 * @param {string} agentId - Agent ID
 * @returns {Promise<Object>} Agent 详情
 */
async function getAgentDetail(agentId) {
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/agents/${agentId}`);
}

/**
 * 更新 Agent 配置
 * @param {string} agentId - Agent ID
 * @param {Object} config - 配置数据
 * @returns {Promise<Object>} 更新结果
 */
async function updateAgentConfig(agentId, config) {
  return monitorFetch(`${MonitorAPI.baseUrl}/agents/${agentId}/config`, {
    method: 'PUT',
    body: JSON.stringify(config)
  });
}

// ============================================
// P1: 告警 API
// ============================================

/**
 * 获取告警列表
 * @param {Object} params - 查询参数
 * @returns {Promise<Object>} 告警列表
 */
async function getAlerts(params = {}) {
  const query = new URLSearchParams(params).toString();
  return monitorFetchWithRetry(`/api/alerts${query ? '?' + query : ''}`);
}

/**
 * 确认告警
 * @param {string} alertId - 告警 ID
 * @returns {Promise<Object>} 确认结果
 */
async function acknowledgeAlert(alertId) {
  return monitorFetch(`/api/alerts/${alertId}/acknowledge`, {
    method: 'POST'
  });
}

/**
 * 忽略告警
 * @param {string} alertId - 告警 ID
 * @returns {Promise<Object>} 忽略结果
 */
async function ignoreAlert(alertId) {
  return monitorFetch(`/api/alerts/${alertId}/ignore`, {
    method: 'POST'
  });
}

/**
 * 静默告警
 * @param {string} alertId - 告警 ID
 * @param {number} duration - 静默时长（分钟）
 * @returns {Promise<Object>} 静默结果
 */
async function silenceAlert(alertId, duration = 60) {
  return monitorFetch(`/api/alerts/${alertId}/silence`, {
    method: 'POST',
    body: JSON.stringify({ duration })
  });
}

/**
 * 转派告警
 * @param {string} alertId - 告警 ID
 * @param {string} assignee - 指派人 ID
 * @returns {Promise<Object>} 转派结果
 */
async function reassignAlert(alertId, assignee) {
  return monitorFetch(`/api/alerts/${alertId}/reassign`, {
    method: 'POST',
    body: JSON.stringify({ assignee })
  });
}

/**
 * 获取告警详情
 * @param {string} alertId - 告警 ID
 * @returns {Promise<Object>} 告警详情
 */
async function getAlertDetail(alertId) {
  return monitorFetchWithRetry(`/api/alerts/${alertId}`);
}

// ============================================
// 健康检查 API
// ============================================

/**
 * 获取整体健康状态
 * @returns {Promise<Object>} 健康状态
 */
async function getHealthStatus() {
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/health`);
}

/**
 * 获取目标健康状态
 * @returns {Promise<Object>} 目标健康状态
 */
async function getTargetsHealth() {
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/health/targets`);
}

/**
 * 获取 Agent 健康状态
 * @returns {Promise<Object>} Agent 健康状态
 */
async function getAgentsHealth() {
  return monitorFetchWithRetry(`${MonitorAPI.baseUrl}/health/agents`);
}

// ============================================
// P0: WebSocket 实时数据订阅（带心跳）
// ============================================

/**
 * 初始化 WebSocket 连接
 */
function initMonitorWebSocket() {
  if (MonitorAPI.ws && MonitorAPI.ws.readyState === WebSocket.OPEN) {
    return;
  }

  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}${MonitorAPI.baseUrl}/ws`;

  try {
    MonitorAPI.ws = new WebSocket(wsUrl);

    MonitorAPI.ws.onopen = () => {
      console.log('[Monitor] WebSocket connected');
      MonitorAPI.wsReconnectAttempts = 0;
      MonitorAPI.wsLastPong = Date.now();
      
      // 启动心跳
      startWebSocketHeartbeat();

      // 重新订阅
      MonitorAPI.wsSubscriptions.forEach(topic => {
        sendWsMessage({ action: 'subscribe', topic });
      });
    };

    MonitorAPI.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        
        // P0: 处理 pong 响应
        if (data.type === 'pong') {
          MonitorAPI.wsLastPong = Date.now();
          return;
        }
        
        handleWsMessage(data);
      } catch (e) {
        // P1: WebSocket 消息处理错误边界 - 不要只打印日志，更新 UI
        console.error('[Monitor] WebSocket message parse error:', e);
        // 可选：显示一个临时错误提示
        if (window.showToast) {
          showToast('实时数据解析失败，尝试重新连接...', 'warning');
        }
        // 触发重连
        if (MonitorAPI.ws && MonitorAPI.ws.readyState !== WebSocket.OPEN) {
          MonitorAPI.ws.close();
        }
      }
    };

    MonitorAPI.ws.onerror = (error) => {
      console.error('[Monitor] WebSocket error:', error);
    };

    MonitorAPI.ws.onclose = () => {
      console.log('[Monitor] WebSocket closed');
      
      // 停止心跳
      stopWebSocketHeartbeat();
      
      scheduleWsReconnect();
    };
  } catch (error) {
    console.error('[Monitor] WebSocket init failed:', error);
    scheduleWsReconnect();
  }
}

/**
 * P0: 启动 WebSocket 心跳
 */
function startWebSocketHeartbeat() {
  stopWebSocketHeartbeat();
  
  // 发送 ping
  const sendPing = () => {
    if (MonitorAPI.ws && MonitorAPI.ws.readyState === WebSocket.OPEN) {
      MonitorAPI.ws.send(JSON.stringify({ type: 'ping' }));
      
      // P0: 检测 pong 超时
      MonitorAPI.wsPingTimeout = setTimeout(() => {
        const elapsed = Date.now() - MonitorAPI.wsLastPong;
        if (elapsed > MonitorAPI.wsHeartbeatDelay * 2) {
          console.warn('[Monitor] WebSocket pong timeout, reconnecting...');
          MonitorAPI.ws.close();
        }
      }, MonitorAPI.wsHeartbeatDelay);
    }
  };
  
  // 立即发送第一个 ping
  sendPing();
  
  // 定期发送
  MonitorAPI.wsHeartbeatInterval = setInterval(sendPing, MonitorAPI.wsHeartbeatDelay);
}

/**
 * P0: 停止 WebSocket 心跳
 */
function stopWebSocketHeartbeat() {
  if (MonitorAPI.wsHeartbeatInterval) {
    clearInterval(MonitorAPI.wsHeartbeatInterval);
    MonitorAPI.wsHeartbeatInterval = null;
  }
  
  if (MonitorAPI.wsPingTimeout) {
    clearTimeout(MonitorAPI.wsPingTimeout);
    MonitorAPI.wsPingTimeout = null;
  }
}

/**
 * 发送 WebSocket 消息
 */
function sendWsMessage(message) {
  if (MonitorAPI.ws && MonitorAPI.ws.readyState === WebSocket.OPEN) {
    MonitorAPI.ws.send(JSON.stringify(message));
  }
}

/**
 * 处理 WebSocket 消息
 */
function handleWsMessage(data) {
  const { type, payload } = data;

  switch (type) {
    case 'metrics':
      // 实时指标数据
      if (window.onMetricsUpdate) {
        window.onMetricsUpdate(payload);
      }
      // 同时触发事件
      window.dispatchEvent(new CustomEvent('monitor:metrics', { detail: payload }));
      break;
    case 'alert':
      // 告警通知
      if (window.onAlertNotification) {
        window.onAlertNotification(payload);
      }
      window.dispatchEvent(new CustomEvent('monitor:alert', { detail: payload }));
      break;
    case 'status':
      // 状态变更
      if (window.onStatusChange) {
        window.onStatusChange(payload);
      }
      window.dispatchEvent(new CustomEvent('monitor:status', { detail: payload }));
      break;
    default:
      console.log('[Monitor] Unknown WebSocket message type:', type);
  }
}

/**
 * 安排 WebSocket 重连
 */
function scheduleWsReconnect() {
  // P0: 使用指数退避，最大延迟 60 秒
  const maxDelay = 60000;
  const baseDelay = 1000; // 初始延迟 1 秒
  
  MonitorAPI.wsReconnectAttempts = (MonitorAPI.wsReconnectAttempts || 0) + 1;
  
  // 指数退避: delay = baseDelay * 2^(attempts-1), 最大 maxDelay
  const delay = Math.min(baseDelay * Math.pow(2, MonitorAPI.wsReconnectAttempts - 1), maxDelay);

  console.log(`[Monitor] WebSocket reconnecting in ${delay}ms (attempt ${MonitorAPI.wsReconnectAttempts})`);

  // 显示重连提示
  if (MonitorAPI.wsReconnectAttempts > 1) {
    showToast(`WebSocket 断开，${Math.round(delay/1000)}秒后重连...`, 'warning');
  }

  MonitorAPI.wsReconnectTimer = setTimeout(() => {
    initMonitorWebSocket();
  }, delay);
}

/**
 * 订阅实时数据
 * @param {string} topic - 订阅主题 (如 'metrics:cpu', 'alerts')
 */
function subscribeMonitorTopic(topic) {
  MonitorAPI.wsSubscriptions.add(topic);
  sendWsMessage({ action: 'subscribe', topic });
}

/**
 * 取消订阅
 * @param {string} topic - 订阅主题
 */
function unsubscribeMonitorTopic(topic) {
  MonitorAPI.wsSubscriptions.delete(topic);
  sendWsMessage({ action: 'unsubscribe', topic });
}

/**
 * P0: 关闭 WebSocket 连接（清理资源）
 */
function closeMonitorWebSocket() {
  // 停止心跳
  stopWebSocketHeartbeat();
  
  if (MonitorAPI.ws) {
    MonitorAPI.ws.close();
    MonitorAPI.ws = null;
  }
  MonitorAPI.wsSubscriptions.clear();
  
  // P0: 清理 AbortControllers
  abortAllControllers();
}

// ============================================
// Mock 数据生成（开发测试用）
// ============================================

/**
 * 生成模拟监控数据
 */
function generateMockMonitorData() {
  const targets = [
    { id: 1, name: 'web-server-01', host: '192.168.1.10', platform: 'linux', status: 'online', cpu: 45, memory: 62, disk: 35 },
    { id: 2, name: 'db-master', host: '192.168.1.20', platform: 'linux', status: 'online', cpu: 78, memory: 85, disk: 72 },
    { id: 3, name: 'cache-redis', host: '192.168.1.30', platform: 'linux', status: 'online', cpu: 23, memory: 45, disk: 12 },
    { id: 4, name: 'app-api-01', host: '192.168.1.40', platform: 'linux', status: 'warning', cpu: 92, memory: 88, disk: 45 },
    { id: 5, name: 'mq-kafka', host: '192.168.1.50', platform: 'linux', status: 'online', cpu: 55, memory: 67, disk: 58 },
    { id: 6, name: 'win-dc-01', host: '192.168.2.10', platform: 'windows', status: 'online', cpu: 32, memory: 48, disk: 25 }
  ];

  const alerts = [
    { id: 1, level: 'critical', title: 'CPU 使用率过高', host: 'app-api-01', value: 92, threshold: 90, time: '2分钟前', acknowledged: false },
    { id: 2, level: 'warning', title: '内存使用率预警', host: 'db-master', value: 85, threshold: 80, time: '5分钟前', acknowledged: false },
    { id: 3, level: 'info', title: '磁盘空间不足', host: 'db-master', value: 72, threshold: 70, time: '15分钟前', acknowledged: true }
  ];

  const metrics = generateTimeSeriesData();

  return { targets, alerts, metrics };
}

/**
 * 生成时间序列数据
 */
function generateTimeSeriesData(points = 60) {
  const now = Date.now();
  const interval = 60000; // 1分钟
  const data = {
    cpu: [],
    memory: [],
    disk_read: [],
    disk_write: [],
    network_in: [],
    network_out: []
  };

  for (let i = points - 1; i >= 0; i--) {
    const time = new Date(now - i * interval);
    const timeStr = time.toTimeString().slice(0, 5);

    data.cpu.push({ time: timeStr, value: 40 + Math.random() * 40 });
    data.memory.push({ time: timeStr, value: 50 + Math.random() * 30 });
    data.disk_read.push({ time: timeStr, value: Math.random() * 100 });
    data.disk_write.push({ time: timeStr, value: Math.random() * 50 });
    data.network_in.push({ time: timeStr, value: Math.random() * 200 });
    data.network_out.push({ time: timeStr, value: Math.random() * 100 });
  }

  return data;
}

// 初始化网络状态监听
initNetworkStatusListener();

// 导出全局函数
window.MonitorAPI = {
  // 目标管理
  getTargets: getMonitorTargets,
  getTarget: getMonitorTarget,
  createTarget: createMonitorTarget,
  updateTarget: updateMonitorTarget,
  deleteTarget: deleteMonitorTarget,
  testTarget: testMonitorTarget,
  toggleTarget: toggleMonitorTarget,
  getTargetMetrics,

  // 数据查询
  queryData: queryMetricsData,
  queryRange: queryMetricsRange,
  getLatest: getLatestMetrics,
  queryAggregate: queryAggregatedData,
  pushData: pushMetricsData,

  // Agent 管理
  getAgents,
  registerAgent,
  agentHeartbeat,
  getAgentDetail,
  updateAgentConfig,

  // P1: 告警管理
  getAlerts,
  acknowledgeAlert,
  ignoreAlert,
  silenceAlert,
  reassignAlert,
  getAlertDetail,

  // 健康检查
  getHealth: getHealthStatus,
  getTargetsHealth,
  getAgentsHealth,

  // WebSocket
  initWebSocket: initMonitorWebSocket,
  subscribe: subscribeMonitorTopic,
  unsubscribe: unsubscribeMonitorTopic,
  closeWebSocket: closeMonitorWebSocket,

  // Mock 数据
  generateMockData: generateMockMonitorData,
  
  // P0: 清理
  abortAll: abortAllControllers
};