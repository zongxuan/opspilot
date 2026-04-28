// ============================================
// RENDER FUNCTIONS
// ============================================
function renderServerTable() {
  const container = document.getElementById('serverTable');
  container.innerHTML = servers.map(s => {
    const cpuClass = s.cpu > 80 ? 'high' : s.cpu > 60 ? 'mid' : 'low';
    const memClass = s.mem > 80 ? 'high' : s.mem > 60 ? 'mid' : 'low';
    const diskClass = s.disk > 80 ? 'high' : s.disk > 60 ? 'mid' : 'low';
    return `
      <div class="table-row">
        <span>${XSS.escape(s.name || '')}</span>
        <span style="font-family:var(--font-mono);color:var(--text-secondary)">${XSS.escape(s.ip || '')}</span>
        <span><span class="status-badge ${s.status}"><span class="dot"></span>${s.status === 'online' ? '在线' : s.status === 'offline' ? '离线' : '告警'}</span></span>
        <span><div class="progress-bar"><div class="fill ${cpuClass}" style="width:${s.cpu}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.cpu}%</span></span>
        <span><div class="progress-bar"><div class="fill ${memClass}" style="width:${s.mem}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.mem}%</span></span>
        <span><div class="progress-bar"><div class="fill ${diskClass}" style="width:${s.disk}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.disk}%</span></span>
        <span class="action-btns">
          <button class="action-btn" title="详情"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button>
          <button class="action-btn" title="终端"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg></button>
        </span>
      </div>
    `;
  }).join('');
}

function renderAlertList() {
  const container = document.getElementById('alertList');
  container.innerHTML = alerts.map(a => `
    <div class="alert-item">
      <span class="alert-level ${a.level}"></span>
      <div class="alert-content">
        <div class="alert-title">${XSS.escape(a.title || '')}</div>
        <div class="alert-meta">${XSS.escape(a.host || '')}</div>
      </div>
      <span class="alert-time">${a.time}</span>
    </div>
  `).join('');
}

function renderAlertTable() {
  const container = document.getElementById('alertTable');
  container.innerHTML = alerts.map(a => `
    <div class="table-row">
      <span style="font-family:var(--font-mono);color:var(--text-muted)">${a.time}</span>
      <span><span class="log-level-tag ${a.level}">${a.level.toUpperCase()}</span></span>
      <span>${XSS.escape(a.title || '')}</span>
      <span style="color:var(--text-secondary)">${XSS.escape(a.host || '')}</span>
      <span><span class="status-badge ${a.status === '触发中' ? 'warning' : a.status === '已恢复' ? 'online' : ''}">${a.status}</span></span>
    </div>
  `).join('');
}

function renderJobList() {
  const container = document.getElementById('jobList');
  container.innerHTML = jobs.map(j => `
    <div class="job-card">
      <div class="job-icon">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>
      </div>
      <div class="job-info">
        <div class="job-name">${XSS.escape(j.name || '')}</div>
        <div class="job-meta">
          <span>类型: ${XSS.escape(j.type || '')}</span>
          <span>执行 ${j.execCount} 次</span>
          <span>最后: ${j.lastExec}</span>
        </div>
      </div>
      <div class="job-actions">
        <button class="btn btn-secondary">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
          立即执行
        </button>
        <button class="btn btn-secondary">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          定时
        </button>
      </div>
    </div>
  `).join('');
}

function renderLogList() {
  const container = document.getElementById('logList');
  container.innerHTML = logs.map(l => `
    <div class="log-item">
      <span class="log-time">${XSS.escape(l.time || '')}</span>
      <span class="log-level-tag ${l.level}">${l.level.toUpperCase()}</span>
      <span class="log-content">${XSS.escape(l.content || '')}</span>
      <span class="log-source">${XSS.escape(l.source || '')}</span>
    </div>
  `).join('');
}

// ============================================
