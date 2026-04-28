/**
 * runbook-render.js - Runbook管理页面渲染逻辑
 * F3: 告警处理手册
 */

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function severityTag(sev) {
  const cls = {
    critical: 'critical',
    major: 'major',
    warning: 'warning',
    low: 'low'
  }[sev] || '';
  return cls ? `<span class="tag ${cls}">${escapeHtml(sev)}</span>` : escapeHtml(sev || '');
}

async function loadRunbooks() {
  const tbody = document.querySelector('#runbook-table-body');
  tbody.innerHTML = '<tr><td colspan="4" class="empty-state">加载中...</td></tr>';

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/runbooks', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const list = data.data || [];

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">暂无Runbook，试试新建一个</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(r => `
      <tr>
        <td>${escapeHtml(r.alert_name || '')}</td>
        <td>${severityTag(r.severity)}</td>
        <td>${escapeHtml(r.title || '')}</td>
        <td>
          <button class="btn-link" onclick="viewRunbook(${r.id})">查看</button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-state" style="color:#c00">加载失败: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function showCreateDialog() {
  document.getElementById('create-dialog').style.display = 'flex';
  // Reset form
  document.getElementById('rb-alert-name').value = '';
  document.getElementById('rb-severity').value = '';
  document.getElementById('rb-title').value = '';
  document.getElementById('rb-procedure').value = '';
  document.getElementById('rb-sop-url').value = '';
}

function closeCreateDialog() {
  document.getElementById('create-dialog').style.display = 'none';
}

async function submitRunbook() {
  const payload = {
    alert_name: document.getElementById('rb-alert-name').value.trim(),
    severity: document.getElementById('rb-severity').value,
    title: document.getElementById('rb-title').value.trim(),
    procedure: document.getElementById('rb-procedure').value.trim(),
    sop_url: document.getElementById('rb-sop-url').value.trim()
  };

  if (!payload.title) {
    alert('标题不能为空');
    return;
  }

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/runbooks', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      closeCreateDialog();
      loadRunbooks();
    } else {
      alert('创建失败: ' + (data.error || res.statusText));
    }
  } catch (err) {
    alert('创建失败: ' + err.message);
  }
}

async function viewRunbook(id) {
  const token = localStorage.getItem('token');
  const dialog = document.getElementById('view-dialog');
  const content = document.getElementById('view-content');
  const titleEl = document.getElementById('view-title');

  content.innerHTML = '<p>加载中...</p>';
  dialog.style.display = 'flex';

  try {
    const res = await fetch(`/api/runbooks/${id}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const r = data.data;

    titleEl.textContent = 'Runbook: ' + (r.title || id);

    let html = '<div class="detail-grid">';
    html += `<div class="detail-item"><label>告警名称</label><span>${escapeHtml(r.alert_name || '')}</span></div>`;
    html += `<div class="detail-item"><label>级别</label><span>${severityTag(r.severity)}</span></div>`;
    html += `<div class="detail-item"><label>创建时间</label><span>${escapeHtml(r.created_at || '')}</span></div>`;
    if (r.sop_url) {
      html += `<div class="detail-item"><label>SOP链接</label><a href="${escapeHtml(r.sop_url)}" target="_blank">${escapeHtml(r.sop_url)}</a></div>`;
    }
    html += '</div>';
    html += `<div class="detail-section"><label>处理步骤</label><pre style="white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:4px;">${escapeHtml(r.procedure || '无')}</pre></div>`;

    content.innerHTML = html;
  } catch (err) {
    content.innerHTML = `<p style="color:#c00">加载失败: ${escapeHtml(err.message)}</p>`;
  }
}

function closeViewDialog() {
  document.getElementById('view-dialog').style.display = 'none';
}

document.addEventListener('DOMContentLoaded', loadRunbooks);
