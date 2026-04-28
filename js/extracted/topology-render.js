/**
 * topology-render.js - 服务依赖拓扑渲染逻辑
 * F6: 依赖拓扑图
 */

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function typeBadge(type) {
  return `<span class="topo-type-badge ${type}">${escapeHtml(type)}</span>`;
}

function relLabel(rel) {
  const map = { depends_on: '依赖', communicates_with: '通信' };
  return map[rel] || rel;
}

async function loadTopology() {
  const graph = document.getElementById('topology-graph');
  const stats = document.getElementById('topo-stats');
  graph.innerHTML = '<div class="topo-empty">加载中...</div>';

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/topology', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const links = data.data || [];

    stats.innerHTML = `<span>总关系数: <b>${links.length}</b></span>`;

    if (links.length === 0) {
      graph.innerHTML = '<div class="topo-empty">暂无拓扑数据，试试添加依赖关系</div>';
      return;
    }

    // Group by source_type
    const bySource = {};
    links.forEach(l => {
      const key = `${l.source_type}:${l.source_id}`;
      if (!bySource[key]) bySource[key] = [];
      bySource[key].push(l);
    });

    let html = '';
    Object.entries(bySource).forEach(([key, items]) => {
      const [stype, sid] = key.split(':');
      html += `<div class="topo-group">
        <div class="topo-group-title">${typeBadge(stype)} ID:${sid}</div>`;
      items.forEach(l => {
        const relLabelText = relLabel(l.relation_type);
        html += `<div class="topo-link">
          <span class="topo-source">${typeBadge(l.source_type)}:${l.source_id}</span>
          <span class="topo-rel">${relLabelText}</span>
          <span style="color:#ccc;">→</span>
          <span class="topo-target">${typeBadge(l.target_type)}:${l.target_id}</span>
          <span style="margin-left:auto;font-size:11px;color:#999;">${escapeHtml(l.description || '')}</span>
        </div>`;
      });
      html += '</div>';
    });

    graph.innerHTML = html;
  } catch (err) {
    graph.innerHTML = `<div class="topo-empty" style="color:#c00">加载失败: ${escapeHtml(err.message)}</div>`;
  }
}

function showAddDialog() {
  document.getElementById('add-dialog').style.display = 'flex';
  document.getElementById('topo-source-type').value = 'asset';
  document.getElementById('topo-source-id').value = '';
  document.getElementById('topo-rel-type').value = 'depends_on';
  document.getElementById('topo-target-type').value = 'asset';
  document.getElementById('topo-target-id').value = '';
  document.getElementById('topo-desc').value = '';
}

function closeAddDialog() {
  document.getElementById('add-dialog').style.display = 'none';
}

async function submitTopology() {
  const source_type = document.getElementById('topo-source-type').value;
  const source_id = parseInt(document.getElementById('topo-source-id').value);
  const target_type = document.getElementById('topo-target-type').value;
  const target_id = parseInt(document.getElementById('topo-target-id').value);
  const relation_type = document.getElementById('topo-rel-type').value;
  const description = document.getElementById('topo-desc').value.trim();

  if (!source_id || !target_id) {
    alert('源ID和目标ID不能为空');
    return;
  }

  const payload = { source_type, source_id, target_type, target_id, relation_type, description };
  const token = localStorage.getItem('token');

  try {
    const res = await fetch('/api/topology', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      closeAddDialog();
      loadTopology();
    } else {
      const data = await res.json();
      alert('添加失败: ' + (data.error || res.statusText));
    }
  } catch (err) {
    alert('添加失败: ' + err.message);
  }
}

document.addEventListener('DOMContentLoaded', loadTopology);
