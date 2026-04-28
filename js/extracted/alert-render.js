// alert-render.js - 告警中心渲染模块

// ============ 全局状态 ============
let alertPage = 1;
let alertLimit = 50;
let alertFilters = {};
let currentAlertDetail = null;

// ============ 加载告警列表 ============
async function loadAlerts(page = 1, filters = {}) {
  alertPage = page;
  alertFilters = filters;
  const params = new URLSearchParams({
    page: alertPage,
    limit: alertLimit,
    ...filters
  });

  try {
    const res = await fetch(`/api/alerts?${params}`, { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    renderAlertTable(json.data);
    renderAlertPagination(json.total, json.page, json.limit);
    updateAlertStats();
  } catch (err) {
    showToast('加载告警失败: ' + err.message, 'error');
  }
}

// ============ 渲染告警表格 ============
function renderAlertTable(alerts) {
  const container = document.getElementById('alertTable');
  if (!container) return;

  if (!alerts || alerts.length === 0) {
    container.innerHTML = '<div class="table-empty">暂无告警记录</div>';
    return;
  }

  container.innerHTML = alerts.map(alert => {
    const severityClass = severityColor(alert.severity);
    const statusClass = alert.status === 'firing' ? 'status-firing' : 'status-resolved';
    const statusText = alert.status === 'firing' ? '触发中' : '已解决';
    const time = formatTime(alert.created_at);

    return `
      <div class="table-row alert-row" data-id="${alert.id}">
        <span class="cell-time">${time}</span>
        <span class="cell-severity"><span class="severity-badge ${severityClass}">${alert.severity}</span></span>
        <span class="cell-name" title="${escapeHtml(alert.alert_name)}">${escapeHtml(alert.alert_name)}</span>
        <span class="cell-source" title="${escapeHtml(alert.worker_name || alert.source || '')}">${escapeHtml(alert.worker_name || alert.source || '-')}</span>
        <span class="cell-status"><span class="status-badge ${statusClass}">${statusText}</span></span>
        <span class="cell-actions">
          <button class="btn-icon" onclick="showAlertDetail(${alert.id})" title="查看详情">👁️</button>
          ${alert.status === 'firing' && !alert.acknowledged_at ? `<button class="btn-icon" onclick="ackAlert(${alert.id})" title="确认">✅</button>` : ''}
          ${alert.acknowledged_at ? `<span style="color:#52c41a;font-size:12px">已确认✓</span>` : ''}
          ${alert.status === 'firing' ? `<button class="btn-icon" onclick="resolveAlert(${alert.id})" title="标记已处理">✓</button>` : ''}
        </span>
      </div>
    `;
  }).join('');
}

// ============ 告警分页渲染 ============
function renderAlertPagination(total, page, limit) {
  const container = document.getElementById('alertPagination');
  if (!container) return;
  const totalPages = Math.ceil(total / limit);
  if (totalPages <= 1) {
    container.innerHTML = '';
    return;
  }

  let html = `<button ${page <= 1 ? 'disabled' : ''} onclick="loadAlerts(${page - 1}, alertFilters)">‹</button>`;
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 2 && i <= page + 2)) {
      html += `<button class="${i === page ? 'active' : ''}" onclick="loadAlerts(${i}, alertFilters)">${i}</button>`;
    } else if (i === page - 3 || i === page + 3) {
      html += `<span class="pagination-ellipsis">…</span>`;
    }
  }
  html += `<button ${page >= totalPages ? 'disabled' : ''} onclick="loadAlerts(${page + 1}, alertFilters)">›</button>`;
  container.innerHTML = html;
}

// ============ 加载告警统计 ============
async function updateAlertStats() {
  try {
    const res = await fetch('/api/alerts/stats/summary', { credentials: 'include' });
    const json = await res.json();
    if (!json.success) return;

    const summary = json.summary || [];
    const total = summary.reduce((s, r) => s + (r.total || 0), 0);
    const firing = summary.reduce((s, r) => s + (r.firing || 0), 0);
    const critical = summary.find(r => r.severity === 'critical');
    const warning = summary.find(r => r.severity === 'warning');

    const statCards = document.querySelectorAll('.alert-stat-card');
    if (statCards[0]) {
      const val = statCards[0].querySelector('.value');
      if (val) val.textContent = critical?.firing || 0;
    }
    if (statCards[1]) {
      const val = statCards[1].querySelector('.value');
      if (val) val.textContent = warning?.firing || 0;
    }
    if (statCards[3]) {
      const val = statCards[3].querySelector('.value');
      if (val) val.textContent = total;
    }
  } catch (e) {}
}

// ============ 标记已处理 ============
async function resolveAlert(id) {
  if (!confirm('确认标记该告警为已处理？')) return;
  try {
    const res = await fetchWithCsrf(`/api/alerts/resolve/${id}`, {
      method: 'POST'
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('已标记为处理', 'success');
    loadAlerts(alertPage, alertFilters);
  } catch (err) {
    showToast('操作失败: ' + err.message, 'error');
  }
}

// ============ 自动创建工单提示 ============
function showAutoWoNotification(woId) {
  const existing = document.getElementById('auto-wo-toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.id = 'auto-wo-toast';
  toast.className = 'toast toast-success';
  toast.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:9999;background:#1a7f4b;color:#fff;padding:12px 20px;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.3);max-width:360px;';
  toast.innerHTML = `✅ 工单 #${escapeHtml(String(woId))} 已自动创建 &nbsp;<a href="workorder.html?id=${encodeURIComponent(String(woId))}" style="color:#7dd3fc;text-decoration:underline;">查看</a>`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 6000);
}

// ============ 确认告警 ============
async function ackAlert(id) {
  if (!confirm('确认该告警？')) return;
  try {
    const res = await fetchWithCsrf(`/api/alerts/ack/${id}`, {
      method: 'POST'
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('已确认告警', 'success');
    // 如果后端返回了自动创建的工单ID，显示提示
    if (json.auto_created_wo_id) {
      showAutoWoNotification(json.auto_created_wo_id);
    }
    loadAlerts(alertPage, alertFilters);
  } catch (err) {
    showToast('确认失败: ' + err.message, 'error');
  }
}

// ============ 告警详情 ============
async function showAlertDetail(id) {
  try {
    const res = await fetch(`/api/alerts/${id}`, { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    currentAlertDetail = json.data;
    openAlertDetailDrawer(json.data);
  } catch (err) {
    showToast('加载详情失败: ' + err.message, 'error');
  }
}

function openAlertDetailDrawer(alert) {
  let labels = {};
  try { labels = JSON.parse(alert.labels || '{}'); } catch (e) {}

  let annotations = {};
  try { annotations = JSON.parse(alert.annotations || '{}'); } catch (e) {}

  const severityClass = severityColor(alert.severity);
  const detailHtml = `
    <div class="drawer-section">
      <div class="drawer-row">
        <span class="drawer-label">告警名称</span>
        <span class="drawer-value">${escapeHtml(alert.alert_name)}</span>
      </div>
      <div class="drawer-row">
        <span class="drawer-label">级别</span>
        <span class="severity-badge ${severityClass}">${alert.severity}</span>
      </div>
      <div class="drawer-row">
        <span class="drawer-label">状态</span>
        <span class="status-badge ${alert.status === 'firing' ? 'status-firing' : 'status-resolved'}">${alert.status === 'firing' ? '触发中' : '已解决'}</span>
      </div>
      <div class="drawer-row">
        <span class="drawer-label">触发时间</span>
        <span class="drawer-value">${formatTime(alert.starts_at || alert.created_at)}</span>
      </div>
      ${alert.resolved_at ? `
      <div class="drawer-row">
        <span class="drawer-label">解决时间</span>
        <span class="drawer-value">${formatTime(alert.resolved_at)}</span>
      </div>` : ''}
      <div class="drawer-row">
        <span class="drawer-label">来源</span>
        <span class="drawer-value">${escapeHtml(alert.source || alert.worker_name || '-')}</span>
      </div>
      <div class="drawer-row">
        <span class="drawer-label">告警组</span>
        <span class="drawer-value">${escapeHtml(alert.alert_group || '-')}</span>
      </div>
    </div>
    ${alert.summary ? `
    <div class="drawer-section">
      <div class="drawer-label">摘要</div>
      <div class="drawer-content">${escapeHtml(alert.summary)}</div>
    </div>` : ''}
    ${alert.description ? `
    <div class="drawer-section">
      <div class="drawer-label">描述</div>
      <div class="drawer-content">${escapeHtml(alert.description)}</div>
    </div>` : ''}
    ${Object.keys(labels).length > 0 ? `
    <div class="drawer-section">
      <div class="drawer-label">Labels</div>
      <pre class="drawer-code">${escapeHtml(JSON.stringify(labels, null, 2))}</pre>
    </div>` : ''}
    ${Object.keys(annotations).length > 0 ? `
    <div class="drawer-section">
      <div class="drawer-label">Annotations</div>
      <pre class="drawer-code">${escapeHtml(JSON.stringify(annotations, null, 2))}</pre>
    </div>` : ''}
  `;

  openDrawer('告警详情', detailHtml, alert.status === 'firing' ? [
    { label: '标记已处理', class: 'btn-primary', onClick: `resolveAlert(${alert.id}); closeDrawer();` }
  ] : []);
}

// ============ 告警规则管理 ============
async function loadAlertRules() {
  try {
    const res = await fetch('/api/alerts/rules/list', { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    renderAlertRulesTable(json.data);
  } catch (err) {
    showToast('加载规则失败: ' + err.message, 'error');
  }
}

function renderAlertRulesTable(rules) {
  const container = document.getElementById('alertRulesTable');
  if (!container) return;

  if (!rules || rules.length === 0) {
    container.innerHTML = '<div class="table-empty">暂无告警规则</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-header">
      <span>规则名称</span>
      <span>指标</span>
      <span>条件</span>
      <span>级别</span>
      <span>状态</span>
      <span>操作</span>
    </div>
    ${rules.map(rule => `
      <div class="table-row">
        <span title="${escapeHtml(rule.name)}">${escapeHtml(rule.name)}</span>
        <span title="${escapeHtml(rule.metric_name)}">${escapeHtml(rule.metric_name)}</span>
        <span>${escapeHtml(rule.operator || '')} ${rule.threshold ?? ''}</span>
        <span><span class="severity-badge ${severityColor(rule.severity)}">${rule.severity}</span></span>
        <span><span class="status-badge ${rule.enabled ? 'status-resolved' : 'status-firing'}">${rule.enabled ? '启用' : '禁用'}</span></span>
        <span>
          <button class="btn-icon" onclick="editAlertRule(${rule.id})" title="编辑">✏️</button>
          <button class="btn-icon" onclick="deleteAlertRule(${rule.id})" title="删除">🗑️</button>
        </span>
      </div>
    `).join('')}
  `;
}

function openAlertRuleModal(rule = null) {
  const isEdit = !!rule;
  const title = isEdit ? '编辑告警规则' : '新增告警规则';
  const html = `
    <form id="alertRuleForm" onsubmit="saveAlertRule(event, ${rule?.id || 'null'})">
      <div class="form-group">
        <label>规则名称 *</label>
        <input type="text" name="name" value="${escapeHtml(rule?.name || '')}" required>
      </div>
      <div class="form-group">
        <label>描述</label>
        <textarea name="description">${escapeHtml(rule?.description || '')}</textarea>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>条件类型 *</label>
          <select name="condition_type" required>
            <option value="threshold" ${rule?.condition_type === 'threshold' ? 'selected' : ''}>阈值</option>
            <option value="dynamic" ${rule?.condition_type === 'dynamic' ? 'selected' : ''}>动态(PromQL)</option>
            <option value="static" ${rule?.condition_type === 'static' ? 'selected' : ''}>静态</option>
          </select>
        </div>
        <div class="form-group">
          <label>指标名称 *</label>
          <input type="text" name="metric_name" value="${escapeHtml(rule?.metric_name || '')}" required>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>操作符</label>
          <select name="operator">
            <option value="gt" ${rule?.operator === 'gt' ? 'selected' : ''}>></option>
            <option value="gte" ${rule?.operator === 'gte' ? 'selected' : ''}>>=</option>
            <option value="lt" ${rule?.operator === 'lt' ? 'selected' : ''}><</option>
            <option value="lte" ${rule?.operator === 'lte' ? 'selected' : ''}><=</option>
            <option value="eq" ${rule?.operator === 'eq' ? 'selected' : ''}>=</option>
          </select>
        </div>
        <div class="form-group">
          <label>阈值</label>
          <input type="number" step="any" name="threshold" value="${rule?.threshold ?? ''}">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>严重级别 *</label>
          <select name="severity" required>
            <option value="critical" ${rule?.severity === 'critical' ? 'selected' : ''}>严重</option>
            <option value="warning" ${rule?.severity === 'warning' ? 'selected' : ''}>警告</option>
            <option value="info" ${rule?.severity === 'info' ? 'selected' : ''}>提示</option>
          </select>
        </div>
        <div class="form-group">
          <label>持续时间(秒)</label>
          <input type="number" name="duration_sec" value="${rule?.duration_sec || 60}">
        </div>
      </div>
      <div class="form-group">
        <label>PromQL表达式</label>
        <textarea name="expr" placeholder="例如: rate(http_requests_total[5m]) > 100">${escapeHtml(rule?.expr || '')}</textarea>
      </div>
      <div class="form-group">
        <label>通知渠道</label>
        <input type="text" name="channels" value="${Array.isArray(rule?.channels) ? rule.channels.join(',') : (rule?.channels || '')}" placeholder="feishu,email">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>自动创建工单</label>
          <input type="checkbox" name="auto_create_wo" ${rule?.auto_create_wo ? 'checked' : ''}>
        </div>
        <div class="form-group">
          <label>启用规则</label>
          <input type="checkbox" name="enabled" ${rule?.enabled !== 0 ? 'checked' : ''}>
        </div>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn-primary">保存</button>
        <button type="button" class="btn-secondary" onclick="closeDrawer()">取消</button>
      </div>
    </form>
  `;
  openDrawer(title, html);
}

async function saveAlertRule(e, id) {
  e.preventDefault();
  const form = e.target;
  const formData = new FormData(form);
  const data = {
    name: formData.get('name'),
    description: formData.get('description'),
    condition_type: formData.get('condition_type'),
    metric_name: formData.get('metric_name'),
    operator: formData.get('operator'),
    threshold: formData.get('threshold') ? parseFloat(formData.get('threshold')) : null,
    severity: formData.get('severity'),
    duration_sec: parseInt(formData.get('duration_sec') || '60'),
    expr: formData.get('expr'),
    channels: formData.get('channels').split(',').map(s => s.trim()).filter(Boolean),
    auto_create_wo: form.querySelector('[name=auto_create_wo]').checked,
    enabled: form.querySelector('[name=enabled]').checked
  };

  try {
    const url = id ? `/api/alerts/rules/${id}` : '/api/alerts/rules';
    const method = id ? 'PUT' : 'POST';
    const res = await fetchWithCsrf(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('保存成功', 'success');
    closeDrawer();
    loadAlertRules();
  } catch (err) {
    showToast('保存失败: ' + err.message, 'error');
  }
}

async function deleteAlertRule(id) {
  if (!confirm('确认删除该告警规则？')) return;
  try {
    const res = await fetchWithCsrf(`/api/alerts/rules/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('删除成功', 'success');
    loadAlertRules();
  } catch (err) {
    showToast('删除失败: ' + err.message, 'error');
  }
}

function editAlertRule(id) {
  // 获取规则数据并打开编辑弹窗
  fetch(`/api/alerts/rules/list`, { credentials: 'include' })
    .then(r => r.json())
    .then(json => {
      if (!json.success) throw new Error(json.error);
      const rule = json.data.find(r => r.id === id);
      if (rule) openAlertRuleModal(rule);
    })
    .catch(err => showToast('加载失败: ' + err.message, 'error'));
}

// ============ 工具函数 ============
function severityColor(severity) {
  const map = {
    critical: 'severity-critical',
    warning: 'severity-warning',
    info: 'severity-info'
  };
  return map[severity] || 'severity-info';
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

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer') || (() => {
    const div = document.createElement('div');
    div.id = 'toastContainer';
    div.style.cssText = 'position:fixed;top:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:8px;';
    document.body.appendChild(div);
    return div;
  })();

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  toast.style.cssText = 'padding:10px 16px;background:#333;color:#fff;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,0.3);font-size:14px;animation:slideIn 0.3s ease';
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 300); }, 3000);
}

// Drawer helper
function openDrawer(title, content, buttons = []) {
  let existing = document.getElementById('drawerOverlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'drawerOverlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:1000;display:flex;justify-content:flex-end;';
  overlay.onclick = (e) => { if (e.target === overlay) closeDrawer(); };

  const drawer = document.createElement('div');
  drawer.style.cssText = 'width:480px;max-width:90vw;height:100%;background:#fff;overflow-y:auto;padding:24px;box-shadow:-4px 0 20px rgba(0,0,0,0.2);animation:slideInRight 0.3s ease';

  drawer.innerHTML = `
    <style>
      @keyframes slideInRight { from { transform: translateX(100%); } to { transform: translateX(0); } }
      .drawer-title { font-size:18px;font-weight:600;margin-bottom:20px;padding-bottom:12px;border-bottom:1px solid #eee; }
      .drawer-section { margin-bottom:16px; }
      .drawer-row { display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f5f5f5; }
      .drawer-label { color:#666;font-size:13px; }
      .drawer-value { font-weight:500; }
      .drawer-content { margin-top:6px;color:#333;line-height:1.6; }
      .drawer-code { background:#f5f5f5;padding:12px;border-radius:6px;font-size:12px;overflow-x:auto;white-space:pre; }
    </style>
    <div class="drawer-title">${escapeHtml(title)}</div>
    <div class="drawer-body">${content}</div>
  `;

  if (buttons.length > 0) {
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;margin-top:20px;padding-top:16px;border-top:1px solid #eee;';
    buttons.forEach(btn => {
      const b = document.createElement('button');
      b.className = btn.class || 'btn-secondary';
      b.textContent = btn.label;
      b.onclick = () => { eval(btn.onClick); };
      actions.appendChild(b);
    });
    drawer.querySelector('.drawer-body').appendChild(actions);
  }

  overlay.appendChild(drawer);
  document.body.appendChild(overlay);
}

function closeDrawer() {
  const overlay = document.getElementById('drawerOverlay');
  if (overlay) overlay.remove();
}

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('alertTable')) {
    loadAlerts(1, {});

    // 筛选事件绑定
    const filterForm = document.getElementById('alertFilterForm');
    if (filterForm) {
      filterForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(filterForm);
        const filters = {};
        if (fd.get('status')) filters.status = fd.get('status');
        if (fd.get('severity')) filters.severity = fd.get('severity');
        if (fd.get('search')) filters.search = fd.get('search');
        loadAlerts(1, filters);
      });
    }
  }
});
