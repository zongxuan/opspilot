/**
 * postmortem-render.js - Post-mortem页面渲染逻辑
 * F4: 故障复盘
 */

let currentPmId = null;

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function statusTag(status) {
  const map = {
    draft: 'draft',
    in_review: 'in_review',
    approved: 'approved',
    closed: 'closed'
  };
  const cls = map[status] || 'draft';
  const labels = {
    draft: '草稿',
    in_review: '审核中',
    approved: '已批准',
    closed: '已关闭'
  };
  return `<span class="status-tag ${cls}">${labels[cls] || status}</span>`;
}

async function loadPostmortems() {
  const tbody = document.querySelector('#pm-table-body');
  tbody.innerHTML = '<tr><td colspan="6" class="empty-state">加载中...</td></tr>';

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/postmortems', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const list = data.data || [];

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">暂无复盘记录</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(r => `
      <tr>
        <td>${r.id}</td>
        <td>${escapeHtml(r.title || '')}</td>
        <td>${statusTag(r.status)}</td>
        <td>${escapeHtml(r.created_by || '')}</td>
        <td>${escapeHtml(r.created_at || '')}</td>
        <td><button class="btn-link" onclick="viewPostmortem(${r.id})">查看</button></td>
      </tr>
    `).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state" style="color:#c00">加载失败: ${escapeHtml(err.message)}</td></tr>`;
  }
}

async function viewPostmortem(id) {
  currentPmId = id;
  const token = localStorage.getItem('token');
  const dialog = document.getElementById('view-dialog');
  const content = document.getElementById('pm-view-content');
  const titleEl = document.getElementById('pm-view-title');

  content.innerHTML = '<p>加载中...</p>';
  dialog.style.display = 'flex';

  try {
    const res = await fetch(`/api/postmortems/${id}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const r = data.data;

    titleEl.textContent = '#' + r.id + ' ' + (r.title || 'Post-mortem');

    // Parse JSON fields
    let timeline = [];
    let actionItems = [];
    try { timeline = JSON.parse(r.timeline || '[]'); } catch (_) {}
    try { actionItems = JSON.parse(r.action_items || '[]'); } catch (_) {}

    let html = '<div class="detail-grid">';
    html += `<div class="detail-item"><label>状态</label><span>${statusTag(r.status)}</span></div>`;
    html += `<div class="detail-item"><label>创建人</label><span>${escapeHtml(r.created_by || '')}</span></div>`;
    html += `<div class="detail-item"><label>工单ID</label><span>${r.workorder_id || '-'}</span></div>`;
    html += `<div class="detail-item"><label>告警ID</label><span>${r.alert_id || '-'}</span></div>`;
    html += `<div class="detail-item"><label>影响范围</label><span>${escapeHtml(r.impact || '')}</span></div>`;
    html += `<div class="detail-item"><label>创建时间</label><span>${escapeHtml(r.created_at || '')}</span></div>`;
    html += '</div>';

    html += '<div class="detail-section"><label>摘要</label><pre>' + escapeHtml(r.summary || '无') + '</pre></div>';
    html += '<div class="detail-section"><label>根因分析</label><pre>' + escapeHtml(r.root_cause || '无') + '</pre></div>';
    html += '<div class="detail-section"><label>时间线</label>';
    if (timeline.length > 0) {
      html += '<ul style="padding-left:20px;">';
      timeline.forEach(t => {
        html += `<li>${escapeHtml(t.time || '')} - ${escapeHtml(t.event || '')}</li>`;
      });
      html += '</ul>';
    } else {
      html += '<pre>无</pre>';
    }
    html += '</div>';

    html += '<div class="detail-section"><label>行动项</label>';
    if (actionItems.length > 0) {
      html += '<ul style="padding-left:20px;">';
      actionItems.forEach(a => {
        html += `<li>${escapeHtml(a.task || a || '')}</li>`;
      });
      html += '</ul>';
    } else {
      html += '<pre>无</pre>';
    }
    html += '</div>';

    html += '<div class="detail-section"><label>经验教训</label><pre>' + escapeHtml(r.lessons_learned || '无') + '</pre></div>';

    content.innerHTML = html;
    document.getElementById('pm-status-select').value = r.status || 'draft';
  } catch (err) {
    content.innerHTML = `<p style="color:#c00">加载失败: ${escapeHtml(err.message)}</p>`;
  }
}

function closeViewDialog() {
  document.getElementById('view-dialog').style.display = 'none';
  currentPmId = null;
}

async function updatePmStatus() {
  if (!currentPmId) return;
  const newStatus = document.getElementById('pm-status-select').value;
  const token = localStorage.getItem('token');

  try {
    const res = await fetch(`/api/postmortems/${currentPmId}/status`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ status: newStatus })
    });
    if (res.ok) {
      alert('状态已更新');
      closeViewDialog();
      loadPostmortems();
    } else {
      const data = await res.json();
      alert('更新失败: ' + (data.error || res.statusText));
    }
  } catch (err) {
    alert('更新失败: ' + err.message);
  }
}

function showCreateDialog() {
  alert('创建 Post-mortem 表单（可从工单或告警关联创建）');
}

document.addEventListener('DOMContentLoaded', loadPostmortems);
