// ============ User Management ============
async function loadUserList() {
  const res = await AUTH.request('/users');
  if (!res) return;
  const json = await res.json();
  if (!json.success) return;
  renderUserTable(json.data || []);
  updateUserStats(json.data || []);
}

function updateUserStats(users) {
  const total = users.length;
  const active = users.filter(u => u.status === 'active').length;
  const disabled = users.filter(u => u.status === 'disabled').length;
  document.getElementById('um-stat-total').textContent = total;
  document.getElementById('um-stat-active').textContent = active;
  document.getElementById('um-stat-disabled').textContent = disabled;
}

function renderUserTable(users) {
  const tbody = document.getElementById('userTableBody');
  if (!users || users.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-secondary);padding:40px">暂无用户</td></tr>';
    return;
  }
  tbody.innerHTML = users.map(u => {
    const roleClass = u.role === 'admin' ? 'badge-admin' : u.role === 'ops' ? 'badge-ops' : 'badge-viewer';
    const statusClass = u.status === 'active' ? 'status-active' : 'status-disabled';
    const statusLabel = u.status === 'active' ? '正常' : '已禁用';
    const lastLogin = u.lastLogin ? new Date(u.lastLogin).toLocaleString('zh-CN') : '从未登录';
    return `<tr>
      <td><strong>${u.username || u.name || '-'}</strong></td>
      <td><span class="badge ${roleClass}">${roleLabel(u.role)}</span></td>
      <td><span class="status-dot ${statusClass}">${statusLabel}</span></td>
      <td style="color:var(--text-secondary);font-size:12px">${lastLogin}</td>
      <td>
        <div style="display:flex;gap:8px">
          ${u.status === 'active' ? `<button class="btn btn-sm btn-danger" onclick="toggleUserStatus('${u.id || u.username}', 'disabled')">禁用</button>` : `<button class="btn btn-sm btn-success" onclick="toggleUserStatus('${u.id || u.username}', 'active')">启用</button>`}
          <button class="btn btn-sm btn-secondary" onclick="resetUserPassword('${u.id || u.username}')">重置密码</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function roleLabel(role) {
  return { admin: '管理员', ops: '运维', viewer: '访客' }[role] || role;
}

function filterUserTable() {
  const q = document.getElementById('um-search').value.toLowerCase();
  const rows = document.querySelectorAll('#userTableBody tr');
  rows.forEach(row => {
    row.style.display = row.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
}

async function toggleUserStatus(uid, status) {
  if (!confirm(`确认${status === 'disabled' ? '禁用' : '启用'}该用户？`)) return;
  const res = await AUTH.request(`/users/${uid}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status })
  });
  if (res && res.ok) loadUserList();
}

async function resetUserPassword(uid) {
  if (!confirm('确认重置该用户密码？')) return;
  const res = await AUTH.request(`/users/${uid}/reset-password`, { method: 'POST' });
  if (res && res.ok) {
    const json = await res.json();
    alert('密码已重置为: ' + (json.data?.tempPassword || '请查看邮件'));
  }
}

function openCreateUserModal() {
  const username = prompt('请输入用户名:');
  if (!username) return;
  const role = prompt('请输入角色 (admin/ops/viewer):', 'viewer');
  if (!role) return;
  AUTH.request('/users', {
    method: 'POST',
    body: JSON.stringify({ username, role })
  }).then(res => {
    if (res && res.ok) loadUserList();
  });
}

// ============ Audit Log ============
async function loadAuditLog() {
  const res = await AUTH.request('/auth/audit');
  if (!res) return;
  const json = await res.json();
  if (!json.success) return;
  renderAuditTable(json.data || []);
  updateAuditStats(json.data || []);
}

function updateAuditStats(logs) {
  document.getElementById('audit-stat-total').textContent = logs.length;
  const danger = logs.filter(l => ['delete', 'deploy'].includes(l.type)).length;
  document.getElementById('audit-stat-danger').textContent = danger;
}

function renderAuditTable(logs) {
  const tbody = document.getElementById('auditTableBody');
  const typeFilter = document.getElementById('audit-type-filter')?.value || '';
  const search = document.getElementById('audit-search')?.value.toLowerCase() || '';
  let filtered = logs;
  if (typeFilter) filtered = filtered.filter(l => l.type === typeFilter);
  if (search) filtered = filtered.filter(l => (l.user || '').toLowerCase().includes(search) || (l.desc || '').toLowerCase().includes(search));
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);padding:40px">暂无记录</td></tr>';
    return;
  }
  tbody.innerHTML = filtered.map(l => {
    const time = l.time ? new Date(l.time).toLocaleString('zh-CN') : '-';
    const typeColor = { login: '#3b82f6', create: '#22c55e', update: '#f59e0b', delete: '#ef4444', deploy: '#a855f7' }[l.type] || '#94a3b8';
    return `<tr>
      <td style="color:var(--text-secondary);font-size:12px">${time}</td>
      <td><strong>${l.user || '-'}</strong></td>
      <td><span style="color:${typeColor};font-weight:600;font-size:12px">${l.type || '-'}</span></td>
      <td style="font-size:13px">${l.desc || '-'}</td>
      <td style="color:var(--text-secondary);font-size:12px">${l.ip || '-'}</td>
      <td><span class="status-dot ${l.success ? 'status-active' : 'status-disabled'}">${l.success ? '成功' : '失败'}</span></td>
    </tr>`;
  }).join('');
}

// Register page handlers in navigateTo
document.addEventListener('DOMContentLoaded', () => {
  const _navigateTo = window.navigateTo;
  window.navigateTo = function(page) {
    _navigateTo(page);
    if (page === 'user') loadUserList();
    if (page === 'audit') loadAuditLog();
  };
});
