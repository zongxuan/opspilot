// ============================================
// WORKORDER - API & Render
// ============================================

// ---- HTML Escape Utility (XSS prevention) ----
function escapeHtml(str) {
  if (str == null) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

// ---- State Config (Single Source of Truth) ----
// 所有状态定义集中于此，消除硬编码
const WORKFLOW_STATUS = {
  pending:       { label: '待处理',  cls: 'warning' },
  assigned:      { label: '已派发',  cls: 'primary' },
  processing:    { label: '处理中',  cls: 'primary' },
  pending_verify:{ label: '待验收',  cls: 'warning' },
  resolved:      { label: '已完成',  cls: 'success' },
  closed:        { label: '已关闭',  cls: 'muted' }
};

// 每个状态对应的可用操作（用于渲染按钮和 next_status 选项）
const STATUS_ACTIONS = {
  pending:       [{ nextStatus: 'processing',   label: '处理中' }, { nextStatus: 'assigned',  label: '已派发' }],
  assigned:      [{ nextStatus: 'processing',   label: '处理中' }, { nextStatus: 'pending',   label: '待处理' }],
  processing:    [{ nextStatus: 'pending_verify', label: '待验收' }, { nextStatus: 'pending',   label: '待处理' }],
  pending_verify:[{ nextStatus: 'resolved',      label: '验收通过' }, { nextStatus: 'processing', label: '打回重处理' }],
  resolved:      [{ nextStatus: 'closed',        label: '已关闭' }, { nextStatus: 'processing', label: '重开启' }],
  closed:        []
};

// ---- API Layer ----
const workorderAPI = {
  async getList(params = {}) {
    const q = new URLSearchParams({
      page: params.page || 1,
      pageSize: params.pageSize || 20,
      ...params
    });
    const res = await fetch(`/api/workorders?${q}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '获取工单列表失败');
    return json;
  },

  async getOne(id) {
    const res = await fetch(`/api/workorders/${id}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '获取工单详情失败');
    return json;
  },

  async create(data) {
    const res = await fetchWithCsrf('/api/workorders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '创建工单失败');
    return json;
  },

  async update(id, data) {
    const res = await fetchWithCsrf(`/api/workorders/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '更新工单失败');
    return json;
  },

  async delete(id) {
    const res = await fetchWithCsrf(`/api/workorders/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '删除工单失败');
    return json;
  },

  async getStats() {
    const res = await fetch('/api/workorders/stats');
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '获取统计数据失败');
    return json;
  },

  async getRecords(id) {
    const res = await fetch(`/api/workorders/${id}/records`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '获取处理记录失败');
    return json;
  },

  async addRecord(id, data) {
    const res = await fetchWithCsrf(`/api/workorders/${id}/records`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || '添加处理记录失败');
    return json;
  }
};

// ---- State ----
let woCurrentPage = 1;
let woTotalPages = 1;
let woPageSize = 20;

// ---- Priority / Status / Type helpers ----
const PRIORITY_MAP = {
  low: { label: '低', cls: 'info' },
  medium: { label: '中', cls: 'warning' },
  high: { label: '高', cls: 'danger' },
  urgent: { label: '紧急', cls: 'danger' }
};

const STATUS_MAP = {
  pending: { label: '待处理', cls: 'warning' },
  assigned: { label: '已派发', cls: 'primary' },
  processing: { label: '处理中', cls: 'primary' },
  pending_verify: { label: '待验收', cls: 'warning' },
  resolved: { label: '已完成', cls: 'success' },
  closed: { label: '已关闭', cls: 'muted' }
};

const TYPE_MAP = {
  incident: '故障报修',
  change: '变更申请',
  access: '权限申请',
  query: '问题咨询',
  optimization: '优化建议'
};

// ---- Public: Load list ----
async function loadWorkorders(page = 1) {
  const search = document.getElementById('wo-search').value.trim();
  const priority = document.getElementById('wo-filter-priority').value;
  const status = document.getElementById('wo-filter-status').value;
  const type = document.getElementById('wo-filter-type').value;

  const params = { page, pageSize: woPageSize };
  if (search) params.search = search;
  if (priority) params.priority = priority;
  if (status) params.status = status;
  if (type) params.type = type;

  try {
    const [listResult, statsResult] = await Promise.all([
      workorderAPI.getList(params),
      workorderAPI.getStats()
    ]);
    const list = listResult.data || [];
    woCurrentPage = listResult.pagination?.page || 1;
    woTotalPages = listResult.pagination?.totalPages || 1;
    renderWorkOrderTable(list);
    renderWorkOrderStats(statsResult.data);
    renderWoPagination();
  } catch (e) {
    document.getElementById('wo-list').innerHTML =
      `<div style="padding:40px;text-align:center;color:var(--danger)">加载失败: ${e.message}</div>`;
  }
}

// ---- Public: Open modal (create / edit / view) ----
async function openWorkorderModal(workorderId) {
  const modal = document.getElementById('workorderModal');
  const titleEl = document.getElementById('wo-modal-title');
  const form = document.getElementById('workorderForm');
  const handlerSection = document.getElementById('wo-form-handler-section');
  const responseSection = document.getElementById('wo-form-response-section');
  const submitBtn = document.getElementById('wo-form-submit-btn');

  form.reset();
  document.getElementById('wo-form-id').value = '';
  handlerSection.style.display = 'none';
  responseSection.style.display = 'none';
  submitBtn.style.display = 'none';

  if (workorderId) {
    // Edit or View mode
    try {
      const result = await workorderAPI.getOne(workorderId);
      const wo = result.data;
      titleEl.textContent = '工单详情';
      document.getElementById('wo-form-id').value = wo.id;
      document.getElementById('wo-form-title').value = wo.title || '';
      document.getElementById('wo-form-type').value = wo.type || '';
      document.getElementById('wo-form-priority').value = wo.priority || 'medium';
      document.getElementById('wo-form-assignee').value = wo.assignee || '';
      document.getElementById('wo-form-due-date').value = wo.due_date || '';
      document.getElementById('wo-form-asset').value = wo.asset_code || '';
      document.getElementById('wo-form-description').value = wo.description || '';

      // Show handler records
      try {
        const recResult = await workorderAPI.getRecords(workorderId);
        const records = recResult.data || [];
        if (records.length > 0) {
          handlerSection.style.display = 'block';
          document.getElementById('wo-handler-records').innerHTML = records.map(r => {
            const actionLabel = {
              create:   '📝 创建工单',
              assign:   '👤 已派发给 ' + escapeHtml(r.operator),
              accept:   '✅ 已接单',
              response: '💬 ' + escapeHtml(r.content || ''),
              verify:   '🎉 验收通过',
              reject:   '🔄 打回重处理',
              close:    '🔒 已关闭',
              status_change: '🔄 状态变更'
            }[r.action] || ('🔄 ' + escapeHtml(r.action));
            const isResponse = r.action === 'response';
            return `<div style="padding:10px 12px;background:var(--bg-primary);border-radius:var(--radius-sm);margin-bottom:8px;border-left:3px solid:var(--primary)">
              <div style="display:flex;justify-content:space-between;margin-bottom:4px">
                <span style="font-weight:600;font-size:12px">${escapeHtml(r.operator)}</span>
                <span style="font-size:11px;color:var(--text-muted)">${r.created_at ? new Date(r.created_at).toLocaleString('zh-CN') : '-'}</span>
              </div>
              <div style="font-size:12px;color:var(--text-secondary)">${actionLabel}</div>
              ${r.content && !isResponse ? `<div style="font-size:12px;color:var(--text-primary);margin-top:4px">${escapeHtml(r.content)}</div>` : ''}
            </div>`;
          }).join('');
        } else {
          document.getElementById('wo-handler-records').innerHTML =
            '<div style="font-size:12px;color:var(--text-muted)">暂无处理记录</div>';
        }
      } catch (e) {
        document.getElementById('wo-handler-records').innerHTML =
          '<div style="font-size:12px;color:var(--text-muted)">暂无处理记录</div>';
      }

      // Show response section for actionable statuses
      const actions = STATUS_ACTIONS[wo.status] || [];
      if (actions.length > 0) {
        responseSection.style.display = 'block';
        // 动态填充 next_status 选项
        const nextStatusSelect = document.getElementById('wo-form-next-status');
        nextStatusSelect.innerHTML = actions.map(a =>
          `<option value="${a.nextStatus}">${a.label}</option>`
        ).join('');
        // 默认选中第一个选项
        nextStatusSelect.value = actions[0].nextStatus;
        // 按钮文案动态化
        const btnLabels = {
          pending:       '提交工单',
          assigned:      '提交工单',
          processing:    '提交处理结果',
          pending_verify:'验收通过',
          resolved:      '关闭工单'
        };
        submitBtn.textContent = btnLabels[wo.status] || '提交工单';
      } else {
        responseSection.style.display = 'none';
        submitBtn.textContent = '提交工单';
      }

      // Trello 卡片链接
      if ((wo.trello_card_url && wo.trello_card_url !== 'null' && String(wo.trello_card_url).trim())) {
        const existingLink = document.querySelector('.wo-trello-link');
        if (existingLink) existingLink.remove();
        const trelloLink = document.createElement('a');
        trelloLink.className = 'wo-trello-link';
        trelloLink.href = wo.trello_card_url;
        trelloLink.target = '_blank';
        trelloLink.rel = 'noopener noreferrer';
        trelloLink.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:8px 14px;background:rgba(0,82,204,0.15);border:1px solid rgba(0,82,204,0.3);border-radius:8px;font-size:12px;color:#0052cc;text-decoration:none;transition:all 0.15s';
        trelloLink.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="#0052cc"><path d="M22 5.3c0-.8-.7-1.5-1.5-1.5-.1 0-.3 0-.4.1L17 5.9c-1.3 0-2.4.9-2.7 2.1l-2.4-1.2c-.2-.1-.4-.1-.6 0L7.7 8.9c-.8.4-1.3 1.2-1.3 2.1 0 .3 0 .6.1.8L4.1 18.1c-.4 1.1 0 2.3 1 3l2.8 2.8c.7.7 1.8 1 2.7.7l5.6-2.6c.2-.1.3-.1.5 0l5.6 2.6c.9.4 2 0 2.7-.7l2.8-2.8c.7-.7.9-1.9.5-3L23.3 9c.3-.4.4-.8.4-1.3 0-.8-.4-1.5-1.2-1.8-.4-.1-.5-.4-.5-.6z"/></svg> 在 Trello 中查看';
        responseSection.parentNode.insertBefore(trelloLink, responseSection.nextSibling);
      }

      submitBtn.style.display = actions.length > 0 ? '' : 'none';

      // V-21: 变更审批流 — 当类型为 change 且状态为 pending_approval 时显示审批按钮
      if (wo.type === 'change' && (wo.status === 'pending_approval' || wo.status === 'open')) {
        const approvalDiv = document.getElementById('wo-approval-section') || (() => {
          const d = document.createElement('div');
          d.id = 'wo-approval-section';
          responseSection.parentNode.insertBefore(d, responseSection);
          return d;
        })();
        approvalDiv.innerHTML = `
          <div style="margin-top:16px;padding:16px;background:rgba(250,204,21,0.1);border:1px solid rgba(250,204,21,0.3);border-radius:8px">
            <div style="font-size:13px;font-weight:600;color:#ca8a04;margin-bottom:12px">⚠️ 变更审批</div>
            <div style="font-size:12px;color:var(--text-secondary);margin-bottom:12px">此工单为变更申请，需要审批后才能执行。</div>
            <div style="display:flex;gap:12px">
              <button class="btn" style="background:#22c55e;color:#fff;border:none" onclick="approveWorkorder(${wo.id})">✅ 批准执行</button>
              <button class="btn" style="background:#ef4444;color:#fff;border:none" onclick="rejectWorkorder(${wo.id})">❌ 拒绝</button>
            </div>
          </div>`;
        approvalDiv.style.display = '';
      } else {
        const approvalDiv = document.getElementById('wo-approval-section');
        if (approvalDiv) approvalDiv.style.display = 'none';
      }
    } catch (e) {
      alert('加载工单详情失败: ' + e.message);
      return;
    }
  } else {
    // Create mode
    titleEl.textContent = '新建工单';
    responseSection.style.display = 'none';
    handlerSection.style.display = 'none';
    submitBtn.style.display = '';
  }

  modal.style.display = 'flex';
}

// ---- Public: Close modal ----
function closeWorkorderModal() {
  document.getElementById('workorderModal').style.display = 'none';
}

// ---- Public: Form submit ----
async function handleWorkorderSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('wo-form-id').value;
  const data = {
    title: document.getElementById('wo-form-title').value.trim(),
    type: document.getElementById('wo-form-type').value,
    priority: document.getElementById('wo-form-priority').value,
    assignee: document.getElementById('wo-form-assignee').value.trim(),
    due_date: document.getElementById('wo-form-due-date').value,
    asset_code: document.getElementById('wo-form-asset').value.trim(),
    description: document.getElementById('wo-form-description').value.trim(),
    creator: AUTH.getUser()?.username || ''
  };

  if (!data.title || !data.type || !data.description) {
    alert('请填写必填字段');
    return;
  }

  try {
    if (id) {
      // Update: check if there's a response/verification to add
      const responseContent = document.getElementById('wo-form-response').value.trim();
      const nextStatus = document.getElementById('wo-form-next-status').value;

      if (responseContent || nextStatus) {
        // 根据状态流转决定 action 类型
        const woStatus = document.getElementById('wo-form-id').value ? 'editing' : 'create';
        let action = 'response';
        if (nextStatus === 'pending_verify') {
          action = 'response';        // 处理完成，申请验收
        } else if (nextStatus === 'resolved') {
          action = 'verify';          // 验收通过
        } else if (nextStatus === 'processing') {
          // 打回重处理：判断是从 pending_verify 打回还是其他
          action = 'reject';         // 打回重处理
        } else if (nextStatus === 'closed') {
          action = 'close';          // 关闭工单
        }
        await workorderAPI.addRecord(id, {
          action,
          content: responseContent,
          after_status: nextStatus
        });
        await workorderAPI.update(id, { status: nextStatus });
      } else {
        await workorderAPI.update(id, data);
      }
    } else {
      await workorderAPI.create(data);
    }
    closeWorkorderModal();
    loadWorkorders(woCurrentPage);
  } catch (e) {
    alert((id ? '更新' : '创建') + '工单失败: ' + e.message);
  }
}

// ---- Public: Delete ----
async function deleteWorkorder(id) {
  if (!confirm('确定要删除此工单吗？')) return;
  try {
    await workorderAPI.delete(id);
    loadWorkorders(woCurrentPage);
  } catch (e) {
    alert('删除失败: ' + e.message);
  }
}

// ---- Public: Change status ----
async function changeWorkorderStatus(id, newStatus) {
  try {
    await workorderAPI.update(id, { status: newStatus });
    loadWorkorders(woCurrentPage);
  } catch (e) {
    alert('状态更新失败: ' + e.message);
  }
}

// ---- Public: Export ----
function exportWorkorders() {
  const search = document.getElementById('wo-search').value.trim();
  const priority = document.getElementById('wo-filter-priority').value;
  const status = document.getElementById('wo-filter-status').value;
  const type = document.getElementById('wo-filter-type').value;
  const q = new URLSearchParams({ search, priority, status, type, pageSize: 1000 });
  window.open(`/api/workorders/export?${q}`, '_blank');
}

// ---- Public: Pagination ----
function changeWoPage(delta) {
  const next = woCurrentPage + delta;
  if (next < 1 || next > woTotalPages) return;
  loadWorkorders(next);
}

let woSearchTimer = null;
function handleWOSearchInput(value) {
  clearTimeout(woSearchTimer);
  woSearchTimer = setTimeout(() => loadWorkorders(1), 400);
}

// ---- Render: Stats ----
function renderWorkOrderStats(stats) {
  if (!stats) return;
  document.getElementById('wo-stat-total').textContent = stats.total ?? '-';
  document.getElementById('wo-stat-pending').textContent = stats.pending ?? '-';
  document.getElementById('wo-stat-processing').textContent = stats.processing ?? '-';
  document.getElementById('wo-stat-resolved').textContent = stats.resolved ?? '-';
}

// ---- Render: Table ----
function renderWorkOrderTable(list) {
  const container = document.getElementById('wo-list');
  if (!list || list.length === 0) {
    container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-muted)">暂无工单数据</div>';
    return;
  }
  container.innerHTML = list.map(wo => {
    const priority = PRIORITY_MAP[wo.priority] || PRIORITY_MAP.medium;
    const status = STATUS_MAP[wo.status] || STATUS_MAP.pending;
    const type = TYPE_MAP[wo.type] || wo.type;

    const priorityBadge = `<span class="status-badge ${priority.cls}" style="font-size:11px;padding:2px 8px">${priority.label}</span>`;
    const statusBadge = `<span class="status-badge ${status.cls}" style="font-size:11px;padding:2px 8px">${status.label}</span>`;
    const trelloBadge = (wo.trello_card_url && wo.trello_card_url !== 'null' && String(wo.trello_card_url).trim())
      ? `<a href="${wo.trello_card_url}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" style="display:inline-flex;align-items:center;margin-left:6px" title="Trello"><svg width="14" height="14" viewBox="0 0 24 24" fill="#0052cc"><path d="M22 5.3c0-.8-.7-1.5-1.5-1.5-.1 0-.3 0-.4.1L17 5.9c-1.3 0-2.4.9-2.7 2.1l-2.4-1.2c-.2-.1-.4-.1-.6 0L7.7 8.9c-.8.4-1.3 1.2-1.3 2.1 0 .3 0 .6.1.8L4.1 18.1c-.4 1.1 0 2.3 1 3l2.8 2.8c.7.7 1.8 1 2.7.7l5.6-2.6c.2-.1.3-.1.5 0l5.6 2.6c.9.4 2 0 2.7-.7l2.8-2.8c.7-.7.9-1.9.5-3L23.3 9c.3-.4.4-.8.4-1.3 0-.8-.4-1.5-1.2-1.8-.4-.1-.5-.4-.5-.6z"/></svg></a>`
      : '';

    return `
      <div class="table-row" style="grid-template-columns:140px 80px 1fr 100px 100px 100px 100px 80px">
        <span style="font-family:var(--font-mono);font-size:12px;color:var(--primary)">${wo.workorder_code || '-'}</span>
        <span style="font-size:12px">${type}</span>
        <span style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:200px" title="${wo.title || ''}">${wo.title || '-'}</span>
        <span>${priorityBadge}</span>
        <span style="display:flex;align-items:center">${statusBadge}${trelloBadge}</span>
        <span style="font-size:12px">${wo.creator || '-'}</span>
        <span style="font-size:11px;color:var(--text-muted)">${wo.created_at ? wo.created_at.substring(0, 10) : '-'}</span>
        <span>
          <div style="display:flex;gap:4px">
            <button class="action-btn" onclick="openWorkorderModal(${wo.id})" title="查看详情">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <button class="action-btn" onclick="deleteWorkorder(${wo.id})" title="删除">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
            </button>
          </div>
        </span>
      </div>
    `;
  }).join('');
}

// ---- Render: Pagination controls ----
function renderWoPagination() {
  const prevBtn = document.getElementById('wo-prev-btn');
  const nextBtn = document.getElementById('wo-next-btn');
  const pageInfo = document.getElementById('wo-page-info');

  prevBtn.disabled = woCurrentPage <= 1;
  nextBtn.disabled = woCurrentPage >= woTotalPages;
  pageInfo.textContent = `第 ${woCurrentPage} / ${woTotalPages} 页，共 ${woTotalPages} 页`;
}

// ---- Init: wire up search enter key ----
// ---- V-21: 变更审批 ----
async function approveWorkorder(id) {
  const comment = prompt('审批意见（可选）:');
  const token = localStorage.getItem('token');
  try {
    const res = await fetch(`${API_BASE}/workorders/${id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ comment: comment || '' })
    });
    const data = await res.json();
    if (data.success) {
      alert('✅ 已批准，工单将进入执行阶段');
      location.reload();
    } else {
      alert('审批失败: ' + (data.error || '未知错误'));
    }
  } catch (e) {
    alert('审批请求失败: ' + e.message);
  }
}

async function rejectWorkorder(id) {
  const comment = prompt('拒绝原因（必填）:');
  if (comment === null || comment.trim() === '') { alert('请填写拒绝原因'); return; }
  const token = localStorage.getItem('token');
  try {
    const res = await fetch(`${API_BASE}/workorders/${id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ comment: comment.trim() })
    });
    const data = await res.json();
    if (data.success) {
      alert('❌ 已拒绝，工单已关闭');
      location.reload();
    } else {
      alert('拒绝失败: ' + (data.error || '未知错误'));
    }
  } catch (e) {
    alert('请求失败: ' + e.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const searchInput = document.getElementById('wo-search');
  if (searchInput) {
    searchInput.addEventListener('keyup', (e) => {
      if (e.key === 'Enter') loadWorkorders(1);
    });
  }
});
