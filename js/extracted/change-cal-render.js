/**
 * change-cal-render.js - 变更日历渲染逻辑
 * F5: 变更日历
 */

let currentMonth = new Date().toISOString().slice(0, 7);

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function riskClass(risk) {
  const map = { critical: 'critical', high: 'high', medium: 'medium', low: 'low' };
  return map[risk] || 'medium';
}

function changeTypeTag(type) {
  const map = { production: '生产', hotfix: '热修', maintenance: '维护' };
  const cls = { production: 'production', hotfix: 'hotfix', maintenance: 'maintenance' };
  return `<span class="change-type-tag ${cls[type] || ''}">${map[type] || type}</span>`;
}

async function loadCalendar() {
  const grid = document.getElementById('cal-grid');
  grid.innerHTML = '<p style="padding:24px;text-align:center;color:#888;">加载中...</p>';
  document.getElementById('cal-month').textContent = currentMonth;

  const token = localStorage.getItem('token');
  try {
    const res = await fetch(`/api/changes?month=${currentMonth}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const changes = data.data || [];
    renderGrid(changes);
  } catch (err) {
    grid.innerHTML = `<p style="color:#c00;padding:24px;">加载失败: ${escapeHtml(err.message)}</p>`;
  }
}

function renderGrid(changes) {
  const grid = document.getElementById('cal-grid');

  // Build a map of date -> changes
  const byDate = {};
  changes.forEach(c => {
    const d = c.planned_date ? c.planned_date.slice(0, 10) : 'unknown';
    if (!byDate[d]) byDate[d] = [];
    byDate[d].push(c);
  });

  // Generate calendar days for the month
  const [year, month] = currentMonth.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = currentMonth + '-';

  let html = '';
  for (let d = 1; d <= daysInMonth; d++) {
    const dayStr = monthPrefix + String(d).padStart(2, '0');
    const isToday = dayStr === today;
    const dayChanges = byDate[dayStr] || [];
    const dayLabel = `${month}月${d}日`;

    html += `<div class="cal-day${isToday ? ' today' : ''}">
      <div class="cal-day-date">${dayLabel}</div>`;

    if (dayChanges.length === 0) {
      html += '<div class="empty-day">无变更</div>';
    } else {
      dayChanges.forEach(c => {
        const rc = riskClass(c.risk_level);
        const typeTag = changeTypeTag(c.change_type);
        const statusLabel = { planned: '📋', in_progress: '🔄', completed: '✅', cancelled: '❌' }[c.status] || '';
        html += `<div class="cal-item ${rc}" title="${escapeHtml(c.title)}" onclick="viewChangeDetail(${c.id})">
          ${statusLabel} ${escapeHtml(c.title)}${typeTag}
        </div>`;
      });
    }

    html += '</div>';
  }

  grid.innerHTML = html;
}

function prevMonth() {
  currentMonth = adjustMonth(currentMonth, -1);
  loadCalendar();
}

function nextMonth() {
  currentMonth = adjustMonth(currentMonth, 1);
  loadCalendar();
}

function adjustMonth(m, d) {
  const [y, mo] = m.split('-').map(Number);
  const dt = new Date(y, mo - 1 + d, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function showCreateDialog() {
  document.getElementById('create-dialog').style.display = 'flex';
  document.getElementById('ch-title').value = '';
  document.getElementById('ch-desc').value = '';
  document.getElementById('ch-type').value = 'production';
  document.getElementById('ch-env').value = 'production';
  document.getElementById('ch-date').value = currentMonth + '-01';
  document.getElementById('ch-duration').value = '60';
  document.getElementById('ch-risk').value = 'medium';
  document.getElementById('ch-status').value = 'planned';
  document.getElementById('ch-rollback').value = '';
}

function closeCreateDialog() {
  document.getElementById('create-dialog').style.display = 'none';
}

async function submitChange() {
  const title = document.getElementById('ch-title').value.trim();
  if (!title) { alert('标题不能为空'); return; }

  const payload = {
    title,
    description: document.getElementById('ch-desc').value.trim(),
    change_type: document.getElementById('ch-type').value,
    environment: document.getElementById('ch-env').value,
    planned_date: document.getElementById('ch-date').value,
    duration_minutes: parseInt(document.getElementById('ch-duration').value) || 60,
    risk_level: document.getElementById('ch-risk').value,
    status: document.getElementById('ch-status').value,
    rollback_plan: document.getElementById('ch-rollback').value.trim()
  };

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/changes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      closeCreateDialog();
      loadCalendar();
    } else {
      const data = await res.json();
      alert('创建失败: ' + (data.error || res.statusText));
    }
  } catch (err) {
    alert('创建失败: ' + err.message);
  }
}

async function viewChangeDetail(id) {
  const token = localStorage.getItem('token');
  try {
    const changes = await fetch('/api/changes', { headers: { Authorization: `Bearer ${token}` } });
    const data = await changes.json();
    const c = (data.data || []).find(x => x.id === id);
    if (!c) { alert('未找到该变更'); return; }
    alert(`变更详情: ${c.title}\n类型: ${c.change_type}\n环境: ${c.environment}\n风险: ${c.risk_level}\n状态: ${c.status}`);
  } catch (err) {
    alert('加载失败: ' + err.message);
  }
}

document.addEventListener('DOMContentLoaded', loadCalendar);
