/**
 * catalog-render.js - 服务目录渲染逻辑
 * F10: 服务目录/自服务
 */

let currentSvcId = null;

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function categoryTag(cat) {
  const cls = {
    compute: 'compute',
    storage: 'storage',
    network: 'network',
    security: 'security',
    database: 'database'
  }[cat] || '';
  const labels = {
    compute: '计算',
    storage: '存储',
    network: '网络',
    security: '安全',
    database: '数据库'
  };
  return `<span class="cat-tag ${cls}">${labels[cat] || cat}</span>`;
}

async function loadCatalog() {
  const list = document.getElementById('catalog-list');
  list.innerHTML = '<div class="empty-state">加载中...</div>';

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/catalog', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const services = data.data || [];

    if (services.length === 0) {
      list.innerHTML = '<div class="empty-state">暂无服务目录项</div>';
      return;
    }

    list.innerHTML = services.map(s => `
      <div class="catalog-item">
        <h3>${escapeHtml(s.name || '')}</h3>
        <p>${escapeHtml(s.description || '暂无描述')}</p>
        <div class="catalog-meta">
          ${categoryTag(s.category)}
          <span>👤 ${escapeHtml(s.owner_team || '未知')}</span>
        </div>
        <button class="btn btn-primary" onclick="viewServiceDetail(${s.id})" style="margin-top:8px;width:100%;">查看详情</button>
      </div>
    `).join('');
  } catch (err) {
    list.innerHTML = `<div class="empty-state" style="color:#c00">加载失败: ${escapeHtml(err.message)}</div>`;
  }
}

async function viewServiceDetail(id) {
  currentSvcId = id;
  const token = localStorage.getItem('token');
  const dialog = document.getElementById('detail-dialog');
  const content = document.getElementById('svc-detail-content');
  const titleEl = document.getElementById('svc-title');

  dialog.style.display = 'flex';
  content.innerHTML = '<p>加载中...</p>';

  const list = data => data.data || [];
  try {
    const res = await fetch('/api/catalog', { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    const s = list(data).find(x => String(x.id) === String(id));

    if (!s) {
      content.innerHTML = '<p>未找到该服务</p>';
      return;
    }

    titleEl.textContent = escapeHtml(s.name || '服务详情');

    let html = '<div class="service-detail">';
    html += `<div class="sd-row"><label>描述</label><span>${escapeHtml(s.description || '无')}</span></div>`;
    html += `<div class="sd-row"><label>分类</label><span>${categoryTag(s.category)}</span></div>`;
    html += `<div class="sd-row"><label>负责团队</label><span>${escapeHtml(s.owner_team || '未知')}</span></div>`;
    html += `<div class="sd-row"><label>需要审批</label><span>${s.approval_required ? '是' : '否'}</span></div>`;
    html += `<div class="sd-row"><label>状态</label><span>${s.enabled ? '✅ 可用' : '❌ 不可用'}</span></div>`;
    html += '</div>';

    content.innerHTML = html;
  } catch (err) {
    content.innerHTML = `<p style="color:#c00">加载失败: ${escapeHtml(err.message)}</p>`;
  }
}

function closeDetailDialog() {
  document.getElementById('detail-dialog').style.display = 'none';
  currentSvcId = null;
}

async function applyService() {
  if (!currentSvcId) return;
  closeDetailDialog();

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/catalog', { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    const s = (data.data || []).find(x => String(x.id) === String(currentSvcId));
    if (!s) return;

    document.getElementById('apply-catalog-id').value = currentSvcId;
    document.getElementById('apply-service-name').textContent = '申请: ' + (s.name || '');
    document.getElementById('apply-approval-note').textContent = s.approval_required
      ? '⚠️ 此服务需要审批，提交后等待管理员审核'
      : '✅ 此服务无需审批，提交后将自动处理';
    document.getElementById('apply-reason').value = '';
    document.getElementById('apply-dialog').style.display = 'flex';
  } catch (err) {
    alert('加载失败: ' + err.message);
  }
}

function closeApplyDialog() {
  document.getElementById('apply-dialog').style.display = 'none';
}

async function submitRequest() {
  const catalogId = document.getElementById('apply-catalog-id').value;
  const reason = document.getElementById('apply-reason').value.trim();

  if (!reason) { alert('请填写申请说明'); return; }

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/catalog/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ catalog_id: parseInt(catalogId), variables: { reason } })
    });
    if (res.ok) {
      alert('申请已提交！');
      closeApplyDialog();
      loadCatalog();
    } else {
      const data = await res.json();
      alert('提交失败: ' + (data.error || res.statusText));
    }
  } catch (err) {
    alert('提交失败: ' + err.message);
  }
}

async function showMyRequests() {
  const section = document.getElementById('requests-section');
  const list = document.getElementById('requests-list');

  section.style.display = 'block';
  list.innerHTML = '<div class="empty-state">加载中...</div>';

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/catalog/requests', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const requests = data.data || [];

    if (requests.length === 0) {
      list.innerHTML = '<div class="empty-state">暂无申请记录</div>';
      return;
    }

    list.innerHTML = requests.map(r => {
      const statusLabel = { pending: '待审批', approved: '已批准', rejected: '已拒绝', completed: '已完成' };
      const cls = r.status || 'pending';
      return `<div class="request-item">
        <span class="req-status ${cls}">${statusLabel[cls] || r.status}</span>
        <span style="flex:1">${escapeHtml(r.catalog_name || '服务 #' + r.catalog_id)}</span>
        <span style="color:#888;font-size:12px;">${escapeHtml(r.created_at || '')}</span>
      </div>`;
    }).join('');
  } catch (err) {
    list.innerHTML = `<div class="empty-state" style="color:#c00">加载失败: ${escapeHtml(err.message)}</div>`;
  }
}

document.addEventListener('DOMContentLoaded', loadCatalog);
