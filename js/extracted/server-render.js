// server-render.js - 平台自监控渲染模块

let platformHealthTimer = null;

// ============ 平台状态轮询 ============
async function loadPlatformStats() {
  try {
    const [healthRes, statsRes] = await Promise.all([
      fetch('/api/health', { credentials: 'include' }),
      fetch('/api/stats', { credentials: 'include' })
    ]);
    const healthJson = await healthRes.json().catch(() => null);
    const statsJson = await statsRes.json().catch(() => null);

    renderPlatformHealth(healthJson, statsJson);
  } catch (err) {
    console.error('平台状态加载失败:', err);
    renderPlatformHealthError();
  }
}

function renderPlatformHealth(health, stats) {
  const container = document.getElementById('platformStats');
  if (!container) return;

  // API健康状态
  const apiOk = health && health.ok !== false;
  const apiStatusHtml = apiOk
    ? '<span class="platform-status-dot green"></span><span class="text-success">正常</span>'
    : '<span class="platform-status-dot red"></span><span class="text-danger">异常</span>';

  // 数据库大小
  const dbSize = health?.db_size
    ? formatBytes(health.db_size)
    : (stats?.db_size ? formatBytes(stats.db_size) : '-');

  // 内存使用
  const memUsed = health?.memory?.used
    ? formatBytes(health.memory.used)
    : (stats?.memory?.used ? formatBytes(stats.memory.used) : '-');
  const memTotal = health?.memory?.total
    ? formatBytes(health.memory.total)
    : (stats?.memory?.total ? formatBytes(stats.memory.total) : '-');
  const memPercent = health?.memory?.percent
    ? health.memory.percent + '%'
    : (stats?.memory?.percent ? stats.memory.percent + '%' : '-');

  // 最后告警时间
  const lastAlert = health?.last_alert_at || stats?.last_alert_at;
  const lastAlertHtml = lastAlert ? formatTime(lastAlert) : '<span class="text-muted">无</span>';

  // API延迟
  const apiLatency = health?.api_latency_ms
    ? health.api_latency_ms + 'ms'
    : (stats?.api_latency_ms ? stats.api_latency_ms + 'ms' : '-');

  // 队列深度
  const queueDepth = health?.queue_depth ?? (stats?.queue_depth ?? '-');

  // 告警统计
  const alertCritical = stats?.alert_summary?.critical ?? '-';
  const alertWarning = stats?.alert_summary?.warning ?? '-';
  const alertFiring = stats?.alert_summary?.firing ?? '-';

  container.innerHTML = `
    <div class="platform-stats-grid">
      <div class="platform-stat-card">
        <div class="platform-stat-label">API健康</div>
        <div class="platform-stat-value">${apiStatusHtml}</div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">数据库大小</div>
        <div class="platform-stat-value">${escapeHtml(dbSize)}</div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">内存使用</div>
        <div class="platform-stat-value">${escapeHtml(memUsed)} / ${escapeHtml(memTotal)} <span class="text-muted">(${escapeHtml(memPercent)})</span></div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">API延迟</div>
        <div class="platform-stat-value">${escapeHtml(apiLatency)}</div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">队列深度</div>
        <div class="platform-stat-value">${escapeHtml(String(queueDepth))}</div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">最后告警</div>
        <div class="platform-stat-value">${lastAlertHtml}</div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">严重告警(触发中)</div>
        <div class="platform-stat-value text-danger">${escapeHtml(String(alertCritical))}</div>
      </div>
      <div class="platform-stat-card">
        <div class="platform-stat-label">警告告警(触发中)</div>
        <div class="platform-stat-value text-warning">${escapeHtml(String(alertWarning))}</div>
      </div>
    </div>
    <div class="platform-refresh-time">最后刷新: ${formatTime(new Date().toISOString())}</div>
  `;
}

function renderPlatformHealthError() {
  const container = document.getElementById('platformStats');
  if (!container) return;
  container.innerHTML = `
    <div style="padding:20px;text-align:center;color:#ff4d4f;">
      <div>⚠️ 平台状态获取失败（API未就绪）</div>
      <div style="font-size:12px;margin-top:8px;color:#666;">请确认后端 /api/health 接口已部署</div>
    </div>
  `;
}

function pollPlatformHealth() {
  loadPlatformStats();
  if (platformHealthTimer) clearInterval(platformHealthTimer);
  platformHealthTimer = setInterval(loadPlatformStats, 30000);
}

function stopPlatformHealthPoll() {
  if (platformHealthTimer) {
    clearInterval(platformHealthTimer);
    platformHealthTimer = null;
  }
}

// ============ 工具函数 ============
function formatBytes(bytes) {
  if (bytes == null || isNaN(bytes)) return '-';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatTime(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('platformStats')) {
    pollPlatformHealth();
  }
});
