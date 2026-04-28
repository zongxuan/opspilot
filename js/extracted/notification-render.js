// notification-render.js - 通知渠道渲染模块

let notifChannels = [];
let notifTemplates = [];
let notifEscalations = [];
let logPage = 1;
let logLimit = 50;

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('channelsTable')) {
    loadChannels();
  }
  if (document.getElementById('templatesTable')) {
    loadTemplates();
  }
  if (document.getElementById('escalationsTable')) {
    loadEscalations();
  }
});

// ============ Tab切换 ============
function switchTab(tabName) {
  document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
  const tab = document.getElementById(`tab-${tabName}`);
  if (tab) tab.style.display = 'block';
  const btn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
  if (btn) btn.classList.add('active');

  if (tabName === 'channels') loadChannels();
  else if (tabName === 'templates') loadTemplates();
  else if (tabName === 'escalations') loadEscalations();
  else if (tabName === 'logs') loadLogs(1);
}

// ============ 渠道管理 ============
async function loadChannels() {
  try {
    const res = await fetch('/api/notifications/channels', { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    notifChannels = json.data;
    renderChannelsTable(json.data);
  } catch (err) {
    showToast('加载渠道失败: ' + err.message, 'error');
  }
}

function renderChannelsTable(channels) {
  const container = document.getElementById('channelsTable');
  if (!container) return;
  if (!channels || channels.length === 0) {
    container.innerHTML = '<div class="table-empty">暂无渠道配置</div>';
    return;
  }
  const typeLabels = { feishu: '飞书', email: '邮件', slack: 'Slack' };
  container.innerHTML = channels.map((ch, idx) => `
    <div class="table-row">
      <span style="flex:0 0 40px">${ch.id}</span>
      <span style="flex:0 0 150px;font-weight:500">${escapeHtml(ch.name)}</span>
      <span style="flex:0 0 80px"><span class="channel-type-badge">${typeLabels[ch.type] || ch.type}</span></span>
      <span style="flex:0 0 80px"><span class="status-badge ${ch.enabled ? 'status-resolved' : 'status-firing'}">${ch.enabled ? '启用' : '禁用'}</span></span>
      <span style="flex:0 0 140px">${formatTime(ch.created_at)}</span>
      <span style="flex:1;display:flex;gap:4px">
        <button class="btn-icon" onclick="editChannel(${ch.id})" title="编辑">✏️</button>
        <button class="btn-icon" onclick="testChannel(${ch.id})" title="测试">📨</button>
        <button class="btn-icon" onclick="deleteChannel(${ch.id})" title="删除">🗑️</button>
      </span>
    </div>
  `).join('');
}

function onChannelTypeChange(type) {
  const configFields = document.getElementById('configFields');
  if (type === 'feishu') {
    configFields.innerHTML = `
      <div class="form-group">
        <label>飞书 Webhook URL *</label>
        <input type="url" name="config_webhook_url" required placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/xxx">
      </div>
      <div class="form-group">
        <label>关键词(可选)</label>
        <input type="text" name="config_keyword" placeholder="用于签名验证">
      </div>`;
  } else if (type === 'email') {
    configFields.innerHTML = `
      <div class="form-group">
        <label>SMTP 服务器 *</label>
        <input type="text" name="config_smtp_host" placeholder="smtp.example.com">
      </div>
      <div class="form-group">
        <label>SMTP 端口</label>
        <input type="number" name="config_smtp_port" value="587">
      </div>
      <div class="form-group">
        <label>发件人邮箱 *</label>
        <input type="email" name="config_from" required>
      </div>
      <div class="form-group">
        <label>用户名</label>
        <input type="text" name="config_username">
      </div>
      <div class="form-group">
        <label>密码</label>
        <input type="password" name="config_password">
      </div>`;
  } else if (type === 'slack') {
    configFields.innerHTML = `
      <div class="form-group">
        <label>Slack Webhook URL *</label>
        <input type="url" name="config_webhook_url" required placeholder="https://hooks.slack.com/services/xxx">
      </div>`;
  } else {
    configFields.innerHTML = '';
  }
}

function openChannelModal(channel = null) {
  const isEdit = !!channel;
  document.getElementById('channelModalTitle').textContent = isEdit ? '编辑渠道' : '新增渠道';
  const form = document.getElementById('channelForm');
  form.reset();
  document.getElementById('configFields').innerHTML = '';

  if (isEdit) {
    form.name.value = channel.name;
    form.type.value = channel.type;
    form.enabled.checked = !!channel.enabled;
    onChannelTypeChange(channel.type);
    if (channel._decryptedConfig) {
      const cfg = channel._decryptedConfig;
      const setField = (name, val) => {
        const el = form.querySelector(`[name="${name}"]`);
        if (el) el.value = val || '';
      };
      setField('config_webhook_url', cfg.webhook_url);
      setField('config_keyword', cfg.keyword);
      setField('config_smtp_host', cfg.smtp_host);
      setField('config_smtp_port', cfg.smtp_port);
      setField('config_from', cfg.from);
      setField('config_username', cfg.username);
      setField('config_password', cfg.password);
    }
  }

  document.getElementById('channelModal').style.display = 'flex';
  form.dataset.editId = isEdit ? channel.id : '';
}

async function editChannel(id) {
  try {
    const res = await fetch(`/api/notifications/channels/${id}`, { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    openChannelModal(json.data);
  } catch (err) {
    showToast('加载失败: ' + err.message, 'error');
  }
}

async function saveChannel(e) {
  e.preventDefault();
  const form = e.target;
  const isEdit = !!form.dataset.editId;

  // 收集配置
  const type = form.type.value;
  const config = {};
  if (type === 'feishu') {
    config.webhook_url = form.config_webhook_url?.value || '';
    config.keyword = form.config_keyword?.value || '';
  } else if (type === 'email') {
    config.smtp_host = form.config_smtp_host?.value || '';
    config.smtp_port = parseInt(form.config_smtp_port?.value || '587');
    config.from = form.config_from?.value || '';
    config.username = form.config_username?.value || '';
    config.password = form.config_password?.value || '';
  } else if (type === 'slack') {
    config.webhook_url = form.config_webhook_url?.value || '';
  }

  const data = {
    name: form.name.value,
    type,
    config,
    enabled: form.enabled.checked
  };

  try {
    const url = isEdit ? `/api/notifications/channels/${isEdit}` : '/api/notifications/channels';
    const method = isEdit ? 'PUT' : 'POST';
    const res = await fetchWithCsrf(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('保存成功', 'success');
    closeChannelModal();
    loadChannels();
  } catch (err) {
    showToast('保存失败: ' + err.message, 'error');
  }
}

function closeChannelModal() {
  document.getElementById('channelModal').style.display = 'none';
}

async function testChannel(id) {
  if (!confirm('确认发送测试通知？')) return;
  try {
    const res = await fetchWithCsrf(`/api/notifications/channels/${id}/test`, { method: 'POST' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('测试通知已发送', 'success');
  } catch (err) {
    showToast('测试失败: ' + err.message, 'error');
  }
}

async function deleteChannel(id) {
  if (!confirm('确认删除该渠道？')) return;
  try {
    const res = await fetchWithCsrf(`/api/notifications/channels/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('删除成功', 'success');
    loadChannels();
  } catch (err) {
    showToast('删除失败: ' + err.message, 'error');
  }
}

// ============ 模板管理 ============
async function loadTemplates() {
  try {
    const res = await fetch('/api/notifications/templates', { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    notifTemplates = json.data;
    renderTemplatesTable(json.data);
  } catch (err) {
    showToast('加载模板失败: ' + err.message, 'error');
  }
}

function renderTemplatesTable(templates) {
  const container = document.getElementById('templatesTable');
  if (!container) return;
  if (!templates || templates.length === 0) {
    container.innerHTML = '<div class="table-empty">暂无模板</div>';
    return;
  }
  const typeLabels = { feishu: '飞书', email: '邮件', slack: 'Slack' };
  container.innerHTML = templates.map((t, idx) => `
    <div class="table-row">
      <span style="flex:0 0 40px">${t.id}</span>
      <span style="flex:0 0 150px;font-weight:500">${escapeHtml(t.name)}</span>
      <span style="flex:0 0 80px"><span class="channel-type-badge">${typeLabels[t.channel_type] || t.channel_type}</span></span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#666;font-size:13px" title="${escapeHtml(t.content)}">${escapeHtml(t.content)}</span>
      <span style="flex:0 0 100px;display:flex;gap:4px">
        <button class="btn-icon" onclick="editTemplate(${t.id})" title="编辑">✏️</button>
        <button class="btn-icon" onclick="deleteTemplate(${t.id})" title="删除">🗑️</button>
      </span>
    </div>
  `).join('');
}

function openTemplateModal(template = null) {
  const isEdit = !!template;
  document.getElementById('templateModalTitle').textContent = isEdit ? '编辑模板' : '新增模板';
  const form = document.getElementById('templateForm');
  form.reset();

  if (isEdit) {
    form.name.value = template.name;
    form.channel_type.value = template.channel_type;
    form.subject.value = template.subject || '';
    form.content.value = template.content || '';
    form.variables.value = Array.isArray(template.variables) ? template.variables.join(', ') : (template.variables || '');
    form.dataset.editId = template.id;
  } else {
    delete form.dataset.editId;
  }

  document.getElementById('templateModal').style.display = 'flex';
}

async function editTemplate(id) {
  const t = notifTemplates.find(t => t.id === id);
  if (t) openTemplateModal(t);
}

async function saveTemplate(e) {
  e.preventDefault();
  const form = e.target;
  const isEdit = !!form.dataset.editId;
  const variables = form.variables.value.split(',').map(s => s.trim()).filter(Boolean);

  const data = {
    name: form.name.value,
    channel_type: form.channel_type.value,
    subject: form.subject.value,
    content: form.content.value,
    variables
  };

  try {
    const url = isEdit ? `/api/notifications/templates/${isEdit}` : '/api/notifications/templates';
    const method = isEdit ? 'PUT' : 'POST';
    const res = await fetchWithCsrf(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('保存成功', 'success');
    closeTemplateModal();
    loadTemplates();
  } catch (err) {
    showToast('保存失败: ' + err.message, 'error');
  }
}

function closeTemplateModal() {
  document.getElementById('templateModal').style.display = 'none';
}

async function deleteTemplate(id) {
  if (!confirm('确认删除该模板？')) return;
  try {
    const res = await fetchWithCsrf(`/api/notifications/templates/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('删除成功', 'success');
    loadTemplates();
  } catch (err) {
    showToast('删除失败: ' + err.message, 'error');
  }
}

// ============ 升级规则 ============
async function loadEscalations() {
  try {
    const [escRes, chRes] = await Promise.all([
      fetch('/api/notifications/escalations', { credentials: 'include' }),
      fetch('/api/notifications/channels', { credentials: 'include' })
    ]);
    const escJson = await escRes.json();
    const chJson = await chRes.json();
    if (!escJson.success) throw new Error(escJson.error);
    notifEscalations = escJson.data;
    notifChannels = chJson.data || [];
    renderEscalationsTable(escJson.data);
  } catch (err) {
    showToast('加载升级规则失败: ' + err.message, 'error');
  }
}

function renderEscalationsTable(rules) {
  const container = document.getElementById('escalationsTable');
  if (!container) return;
  if (!rules || rules.length === 0) {
    container.innerHTML = '<div class="table-empty">暂无升级规则</div>';
    return;
  }
  const eventLabels = {
    alert_firing: '告警触发',
    alert_resolved: '告警解决',
    wo_created: '工单创建',
    wo_closed: '工单关闭'
  };
  container.innerHTML = rules.map(r => `
    <div class="table-row">
      <span style="flex:0 0 40px">${r.id}</span>
      <span style="flex:0 0 150px;font-weight:500">${escapeHtml(r.name)}</span>
      <span style="flex:0 0 100px">${eventLabels[r.event_type] || r.event_type}</span>
      <span style="flex:0 0 80px">第${r.step_order}步</span>
      <span style="flex:0 0 120px">${escapeHtml(r.channel_name || '-')}</span>
      <span style="flex:0 0 100px">${r.delay_seconds}秒</span>
      <span style="flex:0 0 80px"><span class="status-badge ${r.enabled ? 'status-resolved' : 'status-firing'}">${r.enabled ? '启用' : '禁用'}</span></span>
      <span style="flex:0 0 100px;display:flex;gap:4px">
        <button class="btn-icon" onclick="editEscalation(${r.id})" title="编辑">✏️</button>
        <button class="btn-icon" onclick="deleteEscalation(${r.id})" title="删除">🗑️</button>
      </span>
    </div>
  `).join('');
}

function openEscalationModal(rule = null) {
  const isEdit = !!rule;
  document.getElementById('escalationModalTitle').textContent = isEdit ? '编辑升级规则' : '新增升级规则';
  const form = document.getElementById('escalationForm');
  form.reset();

  // 填充渠道下拉
  const select = document.getElementById('escalationChannelSelect');
  select.innerHTML = '<option value="">选择渠道</option>' +
    notifChannels.filter(ch => ch.enabled).map(ch =>
      `<option value="${ch.id}">${escapeHtml(ch.name)}</option>`
    ).join('');

  if (isEdit) {
    form.name.value = rule.name;
    form.event_type.value = rule.event_type;
    form.condition_expr.value = rule.condition_expr || '';
    form.step_order.value = rule.step_order;
    form.delay_seconds.value = rule.delay_seconds || 0;
    form.channel_id.value = rule.channel_id;
    form.enabled.checked = !!rule.enabled;
    form.dataset.editId = rule.id;
  } else {
    delete form.dataset.editId;
  }

  document.getElementById('escalationModal').style.display = 'flex';
}

async function editEscalation(id) {
  const r = notifEscalations.find(r => r.id === id);
  if (r) openEscalationModal(r);
}

async function saveEscalation(e) {
  e.preventDefault();
  const form = e.target;
  const isEdit = !!form.dataset.editId;

  const data = {
    name: form.name.value,
    event_type: form.event_type.value,
    condition_expr: form.condition_expr.value,
    step_order: parseInt(form.step_order.value),
    channel_id: parseInt(form.channel_id.value),
    delay_seconds: parseInt(form.delay_seconds.value || '0'),
    enabled: form.enabled.checked
  };

  try {
    const url = isEdit ? `/api/notifications/escalations/${isEdit}` : '/api/notifications/escalations';
    const method = isEdit ? 'PUT' : 'POST';
    const res = await fetchWithCsrf(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('保存成功', 'success');
    closeEscalationModal();
    loadEscalations();
  } catch (err) {
    showToast('保存失败: ' + err.message, 'error');
  }
}

function closeEscalationModal() {
  document.getElementById('escalationModal').style.display = 'none';
}

async function deleteEscalation(id) {
  if (!confirm('确认删除该升级规则？')) return;
  try {
    const res = await fetchWithCsrf(`/api/notifications/escalations/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    showToast('删除成功', 'success');
    loadEscalations();
  } catch (err) {
    showToast('删除失败: ' + err.message, 'error');
  }
}

// ============ 发送日志 ============
async function loadLogs(page = 1) {
  logPage = page;
  const form = document.getElementById('logFilterForm');
  const fd = form ? new FormData(form) : new FormData();
  const params = new URLSearchParams({
    page: logPage,
    limit: logLimit,
    ...Object.fromEntries(fd.entries())
  });

  try {
    const res = await fetch(`/api/notifications/logs?${params}`, { credentials: 'include' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    renderLogsTable(json.data);
    renderLogsPagination(json.total, json.page, json.limit);
  } catch (err) {
    showToast('加载日志失败: ' + err.message, 'error');
  }
}

function renderLogsTable(logs) {
  const container = document.getElementById('logsTable');
  if (!container) return;
  if (!logs || logs.length === 0) {
    container.innerHTML = '<div class="table-empty">暂无发送记录</div>';
    return;
  }
  const eventLabels = {
    alert_firing: '告警触发',
    alert_resolved: '告警解决',
    wo_created: '工单创建',
    wo_closed: '工单关闭'
  };
  const statusClass = { sent: 'status-resolved', failed: 'status-firing', pending: '' };
  const statusText = { sent: '已发送', failed: '失败', pending: '待处理' };

  container.innerHTML = logs.map(log => `
    <div class="table-row ${log.status === 'failed' ? 'row-error' : ''}">
      <span style="flex:0 0 40px">${log.id}</span>
      <span style="flex:0 0 120px">${eventLabels[log.event_type] || log.event_type}</span>
      <span style="flex:0 0 100px">${escapeHtml(log.channel_name || '-')}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#666;font-size:13px" title="${escapeHtml(log.target)}">${escapeHtml(log.target)}</span>
      <span style="flex:0 0 80px"><span class="status-badge ${statusClass[log.status] || ''}">${statusText[log.status] || log.status}</span></span>
      <span style="flex:0 0 140px">${formatTime(log.sent_at || log.created_at)}</span>
    </div>
  `).join('');
}

function renderLogsPagination(total, page, limit) {
  const container = document.getElementById('logsPagination');
  if (!container) return;
  const totalPages = Math.ceil(total / limit);
  if (totalPages <= 1) { container.innerHTML = ''; return; }

  let html = `<button ${page <= 1 ? 'disabled' : ''} onclick="loadLogs(${page - 1})">‹</button>`;
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 2 && i <= page + 2)) {
      html += `<button class="${i === page ? 'active' : ''}" onclick="loadLogs(${i})">${i}</button>`;
    } else if (i === page - 3 || i === page + 3) {
      html += `<span style="padding:0 6px;color:#999">…</span>`;
    }
  }
  html += `<button ${page >= totalPages ? 'disabled' : ''} onclick="loadLogs(${page + 1})">›</button>`;
  container.innerHTML = html;
}

// ============ 工具函数 ============
function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTime(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

function showToast(message, type = 'info') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.style.cssText = 'position:fixed;top:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:8px;';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.textContent = message;
  const bgMap = { error: '#dc2626', success: '#16a34a', info: '#2563eb' };
  toast.style.cssText = `padding:10px 16px;background:${bgMap[type] || '#333'};color:#fff;border-radius:6px;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,0.3);animation:slideIn 0.3s ease`;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = 'opacity 0.3s'; setTimeout(() => toast.remove(), 300); }, 3000);
}
