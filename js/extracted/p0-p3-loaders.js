// ============================================
// P0-P3 新功能页面加载器
// ============================================

// SLA 仪表盘加载
async function loadSlaDashboard() {
  console.log('Loading SLA Dashboard...');
  try {
    const res = await fetch('/api/sla/dashboard');
    if (res.ok) {
      const data = await res.json();
      console.log('SLA Dashboard data:', data);
      // 页面已在 HTML 中渲染，这里可以更新动态数据
    }
  } catch (e) {
    console.error('Failed to load SLA dashboard:', e);
  }
}

// 趋势分析加载
async function loadTrendDashboard() {
  console.log('Loading Trend Dashboard...');
  try {
    const res = await fetch('/api/trend/prediction');
    if (res.ok) {
      const data = await res.json();
      console.log('Trend data:', data);
    }
  } catch (e) {
    console.error('Failed to load trend dashboard:', e);
  }
}

// 自动化管理页面加载
async function loadAutomationPage() {
  console.log('Loading Automation Page...');
  try {
    const res = await fetch('/api/automation/rules');
    if (res.ok) {
      const data = await res.json();
      console.log('Automation rules:', data);
    }
  } catch (e) {
    console.error('Failed to load automation page:', e);
  }
}

// 仪表盘实时数据加载（P0-P3 指标）
async function loadDashboardMetrics() {
  try {
    // 首页总览数据
    const overviewRes = await fetch('/api/overview/dashboard');
    if (overviewRes.ok) {
      const overviewData = await overviewRes.json();
      if (overviewData.success && overviewData.data) {
        const d = overviewData.data;
        
        // 更新总主机数
        const totalHostEl = document.querySelector('.metric-card .metric-value');
        if (totalHostEl) totalHostEl.textContent = d.totalHosts;
        
        // 更新在线率
        const onlineRateEl = document.querySelectorAll('.metric-card .metric-value')[1];
        if (onlineRateEl) onlineRateEl.textContent = d.onlineRate + '%';
        
        // 更新活跃告警
        const activeAlertsEl = document.querySelectorAll('.metric-card .metric-value')[2];
        if (activeAlertsEl) activeAlertsEl.textContent = d.activeAlerts;
        
        // 更新作业执行
        const jobsEl = document.querySelectorAll('.metric-card .metric-value')[3];
        if (jobsEl) jobsEl.textContent = d.todayJobs.toLocaleString();
        
        // 更新左下角状态栏
        const onlineEl = document.getElementById('onlineHostsCount');
        if (onlineEl) onlineEl.textContent = d.onlineHosts;
        
        const alertEl = document.getElementById('alertHostsCount');
        if (alertEl) alertEl.textContent = d.activeAlerts;
      }
    }
    
    // 趋势预测
    const trendRes = await fetch('/api/trend/prediction');
    if (trendRes.ok) {
      const trendData = await trendRes.json();
      const el = document.getElementById('predictedAlerts');
      if (el && trendData.next_24h_alerts) {
        el.textContent = trendData.next_24h_alerts;
      }
    }
    
    // SLA 数据
    const slaRes = await fetch('/api/sla/dashboard');
    if (slaRes.ok) {
      const slaData = await slaRes.json();
      const el = document.getElementById('slaScore');
      if (el && slaData.current_sla) {
        el.textContent = slaData.current_sla.availability + '%';
      }
    }
    
    // 自动化规则
    const autoRes = await fetch('/api/automation/stats');
    if (autoRes.ok) {
      const autoData = await autoRes.json();
      const el = document.getElementById('activeRules');
      if (el && autoData.active_rules) {
        el.textContent = autoData.active_rules;
      }
    }
    
    // MTTR
    const statsRes = await fetch('/api/alerts/stats/summary');
    if (statsRes.ok) {
      const statsData = await statsRes.json();
      const el = document.getElementById('avgMttr');
      if (el && statsData.avg_mttr_seconds) {
        const minutes = Math.round(statsData.avg_mttr_seconds / 60);
        el.textContent = minutes + 'min';
      }
    }
  } catch (e) {
    console.error('Failed to load dashboard metrics:', e);
  }
  
  // 设置定时刷新（每30秒）
  setTimeout(loadDashboardMetrics, 30000);
}

// 页面加载后自动获取仪表盘数据
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(loadDashboardMetrics, 1000);
  });
} else {
  setTimeout(loadDashboardMetrics, 1000);
}

console.log('[P0-P3] Page loaders initialized');
