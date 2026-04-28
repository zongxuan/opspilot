// NAVIGATION
// ============================================
function navigateTo(page) {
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

