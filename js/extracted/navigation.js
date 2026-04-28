// ============================================
// NAVIGATION - Page Routing, Init & Event Bindings
// ============================================
// Dependencies: All other modules (render-utils, chart-utils, topology-visualizer, asset-api, asset-render)

// Page content cache to avoid re-fetching
const pageContentCache = {};

async function navigateTo(page) {
  // Lazy load page content if not already loaded
  const pageDiv = document.getElementById(`page-${page}`);
  if (pageDiv && !pageDiv.innerHTML.trim()) {
    // Content not yet loaded, try to fetch from partial
    if (!pageContentCache[page]) {
      try {
        const res = await fetch(`html/${page}.html`);
        if (res.ok) {
          const html = await res.text();
          pageContentCache[page] = html;
          pageDiv.innerHTML = html;
        } else {
          // Page doesn't have a partial file yet, or content is handled via JS
          console.log(`Page ${page} uses JS rendering`);
        }
      } catch (e) {
        // File doesn't exist, page renders via JS
        console.log(`Page ${page}: no partial file`);
      }
    } else {
      pageDiv.innerHTML = pageContentCache[page];
    }
  }
  
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  
  document.getElementById(`page-${page}`).classList.add('active');
  document.querySelector(`[data-page="${page}"]`).classList.add('active');
  
  // Re-render charts when page becomes visible
  if (page === 'dashboard') {
    renderAlertList();
  } else if (page === 'server') {
    renderServerTable();
  } else if (page === 'app') {
    drawTopology();
    drawLineChart('qpsChart', generateChartData(60, 20), '#3b82f6', '#3b82f6');
    drawLineChart('latencyChart', generateChartData(45, 15), '#f59e0b', '#f59e0b');
    drawLineChart('errorChart', generateChartData(12, 8), '#ef4444', '#ef4444');
  } else if (page === 'alert') {
    renderAlertTable();
  } else if (page === 'job') {
    renderJobList();
  } else if (page === 'log') {
    renderLogList();
  } else if (page === 'asset') {
    loadAssets(1);
    loadStats();
  } else if (page === 'workorder') {
    loadWorkorders(1);
  } else if (page === 'user') {
    loadUserList();
  } else if (page === 'audit') {
    loadAuditLog();
  } else if (page === 'sla-dashboard') {
    loadSlaDashboard();
  } else if (page === 'trend-dashboard') {
    loadTrendDashboard();
  } else if (page === 'automation') {
    loadAutomationPage();
  } else if (page === 'config') {
    injectTrelloConfigButton();
  } else if (page === 'monitor') {
    loadMonitorPage();
  }
}

// Sidebar nav click
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => navigateTo(item.dataset.page));
});

// Asset tabs
document.querySelectorAll('.asset-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.asset-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
  });
});

// Tree items
document.querySelectorAll('.tree-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
  });
});

// ============================================
// INIT & LIVE UPDATE
// ============================================
function updateTime() {
  const now = new Date();
  document.getElementById('lastUpdateTime').textContent = 
    now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function init() {
  renderServerTable();
  renderAlertList();
  renderJobList();
  renderLogList();
  renderAlertTable();
  drawTopology();
  loadMeta();
  
  // Initial charts
  drawLineChart('mainChart', generateChartData(50, 25, 30), '#3b82f6', '#3b82f6');
  drawLineChart('qpsChart', generateChartData(60, 20), '#3b82f6', '#3b82f6');
  drawLineChart('latencyChart', generateChartData(45, 15), '#f59e0b', '#f59e0b');
  drawLineChart('errorChart', generateChartData(12, 8), '#ef4444', '#ef4444');
  
  updateTime();
  
  // Live chart update - 存储ID以便清理
  window._chartIntervalId = setInterval(() => {
    const cpuData = generateChartData(50, 25, 30);
    
    if (document.getElementById('page-dashboard').classList.contains('active')) {
      drawLineChart('mainChart', cpuData, '#3b82f6', '#3b82f6');
    }
  }, 5000);
  
  // 默认显示首页总览
  navigateTo('dashboard');
}

// 清理函数 - 防止内存泄漏
function cleanupNavigation() {
  if (window._chartIntervalId) {
    clearInterval(window._chartIntervalId);
    delete window._chartIntervalId;
  }
}

// 页面卸载时清理
window.addEventListener('beforeunload', cleanupNavigation);

document.addEventListener('DOMContentLoaded', () => {
  init();
});
