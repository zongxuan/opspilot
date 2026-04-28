// ============================================
// COMPONENTS - Dashboard Render Functions
// ============================================
// Security: All user data is escaped via escapeHtml()
// Performance: Uses DocumentFragment for batch rendering

// ============================================
// RENDER FUNCTIONS
// ============================================
function renderServerTable() {
  const container = document.getElementById('serverTable');
  if (!container || typeof servers === 'undefined') return;
  
  // 使用 DocumentFragment 批量渲染
  const fragment = document.createDocumentFragment();
  
  servers.forEach(s => {
    const cpuClass = s.cpu > 80 ? 'high' : s.cpu > 60 ? 'mid' : 'low';
    const memClass = s.mem > 80 ? 'high' : s.mem > 60 ? 'mid' : 'low';
    const diskClass = s.disk > 80 ? 'high' : s.disk > 60 ? 'mid' : 'low';
    const statusText = s.status === 'online' ? '在线' : s.status === 'offline' ? '离线' : '告警';
    
    const row = document.createElement('div');
    row.className = 'table-row';
    row.innerHTML = `
      <span>${escapeHtml(s.name)}</span>
      <span style="font-family:var(--font-mono);color:var(--text-secondary)">${escapeHtml(s.ip)}</span>
      <span><span class="status-badge ${escapeHtml(s.status)}"><span class="dot"></span>${escapeHtml(statusText)}</span></span>
      <span><div class="progress-bar"><div class="fill ${cpuClass}" style="width:${s.cpu}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.cpu}%</span></span>
      <span><div class="progress-bar"><div class="fill ${memClass}" style="width:${s.mem}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.mem}%</span></span>
      <span><div class="progress-bar"><div class="fill ${diskClass}" style="width:${s.disk}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.disk}%</span></span>
      <span class="action-btns">
        <button class="action-btn" title="详情" data-action="server-detail" data-name="${escapeHtml(s.name)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button>
        <button class="action-btn" title="终端" data-action="terminal" data-ip="${escapeHtml(s.ip)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg></button>
      </span>
    `;
    fragment.appendChild(row);
  });
  
  container.innerHTML = '';
  container.appendChild(fragment);
}

function renderAlertList() {
  const container = document.getElementById('alertList');
  if (!container || typeof alerts === 'undefined') return;
  
  const fragment = document.createDocumentFragment();
  
  alerts.forEach(a => {
    const item = document.createElement('div');
    item.className = 'alert-item';
    item.innerHTML = `
      <span class="alert-level ${escapeHtml(a.level)}"></span>
      <div class="alert-content">
        <div class="alert-title">${escapeHtml(a.title)}</div>
        <div class="alert-meta">${escapeHtml(a.host)}</div>
      </div>
      <span class="alert-time">${escapeHtml(a.time)}</span>
    `;
    fragment.appendChild(item);
  });
  
  container.innerHTML = '';
  container.appendChild(fragment);
}

function renderAlertTable() {
  const container = document.getElementById('alertTable');
  if (!container || typeof alerts === 'undefined') return;
  
  const fragment = document.createDocumentFragment();
  
  alerts.forEach(a => {
    const statusBadgeClass = a.status === '触发中' ? 'warning' : a.status === '已恢复' ? 'online' : '';
    const row = document.createElement('div');
    row.className = 'table-row';
    row.innerHTML = `
      <span style="font-family:var(--font-mono);color:var(--text-muted)">${escapeHtml(a.time)}</span>
      <span><span class="log-level-tag ${escapeHtml(a.level)}">${escapeHtml(a.level.toUpperCase())}</span></span>
      <span>${escapeHtml(a.title)}</span>
      <span style="color:var(--text-secondary)">${escapeHtml(a.host)}</span>
      <span><span class="status-badge ${escapeHtml(statusBadgeClass)}">${escapeHtml(a.status)}</span></span>
    `;
    fragment.appendChild(row);
  });
  
  container.innerHTML = '';
  container.appendChild(fragment);
}

function renderJobList() {
  const container = document.getElementById('jobList');
  if (!container || typeof jobs === 'undefined') return;
  
  const fragment = document.createDocumentFragment();
  
  jobs.forEach(j => {
    const card = document.createElement('div');
    card.className = 'job-card';
    card.innerHTML = `
      <div class="job-icon">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>
      </div>
      <div class="job-info">
        <div class="job-name">${escapeHtml(j.name)}</div>
        <div class="job-meta">
          <span>类型: ${escapeHtml(j.type)}</span>
          <span>执行 ${j.execCount} 次</span>
          <span>最后: ${escapeHtml(j.lastExec)}</span>
        </div>
      </div>
      <div class="job-actions">
        <button class="btn btn-secondary" data-action="run-job" data-job="${escapeHtml(j.name)}">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
          立即执行
        </button>
        <button class="btn btn-secondary" data-action="schedule-job" data-job="${escapeHtml(j.name)}">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          定时
        </button>
      </div>
    `;
    fragment.appendChild(card);
  });
  
  container.innerHTML = '';
  container.appendChild(fragment);
}

function renderLogList() {
  const container = document.getElementById('logList');
  if (!container || typeof logs === 'undefined') return;
  
  const fragment = document.createDocumentFragment();
  
  logs.forEach(l => {
    const item = document.createElement('div');
    item.className = 'log-item';
    item.innerHTML = `
      <span class="log-time">${escapeHtml(l.time)}</span>
      <span class="log-level-tag ${escapeHtml(l.level)}">${escapeHtml(l.level.toUpperCase())}</span>
      <span class="log-content">${escapeHtml(l.content)}</span>
      <span class="log-source">${escapeHtml(l.source)}</span>
    `;
    fragment.appendChild(item);
  });
  
  container.innerHTML = '';
  container.appendChild(fragment);
}

// ============================================
// EVENT DELEGATION
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  // 全局事件委托
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    
    const action = btn.dataset.action;
    const data = btn.dataset;
    
    switch (action) {
      case 'server-detail':
        break;
      case 'terminal':
        break;
      case 'run-job':
        break;
      case 'schedule-job':
        break;
    }
  });
});
