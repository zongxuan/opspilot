/**
 * capacity-render.js - 容量规划渲染逻辑
 * F9: 容量规划
 */

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function usageColor(pct) {
  if (pct >= 90) return 'red';
  if (pct >= 70) return 'yellow';
  return 'green';
}

function usageClass(pct) {
  if (pct >= 90) return 'cap-danger';
  if (pct >= 70) return 'cap-warn';
  return 'cap-ok';
}

async function loadCapacityReport() {
  const output = document.getElementById('capacity-output');
  const summary = document.getElementById('capacity-summary');
  const chart = document.getElementById('chart-placeholder');

  output.textContent = '加载中...';
  chart.innerHTML = '<div class="empty-state">加载中...</div>';

  const token = localStorage.getItem('token');
  try {
    const res = await fetch('/api/capacity/report', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    output.textContent = JSON.stringify(data, null, 2);

    // Render summary cards
    const report = data.data || {};
    const metrics = report.metrics || [];

    if (metrics.length === 0) {
      summary.innerHTML = '<div class="empty-state" style="grid-column:1/-1">暂无容量数据</div>';
      chart.innerHTML = '<div class="empty-state">暂无趋势数据</div>';
      return;
    }

    summary.innerHTML = metrics.slice(0, 6).map(m => {
      const pct = Math.round(m.value || 0);
      const cls = usageClass(pct);
      return `<div class="cap-card ${cls}">
        <div class="label">${escapeHtml(m.metric_type || m.asset_name || 'Unknown')}</div>
        <div class="value">${pct}%</div>
        <div class="metric-bar"><div class="metric-fill ${usageColor(pct)}" style="width:${Math.min(pct,100)}%"></div></div>
        <div class="sub">${escapeHtml(m.asset_name || '')} · ${escapeHtml(m.recorded_at || '')}</div>
      </div>`;
    }).join('');

    // Simple chart as ASCII
    chart.innerHTML = '<pre style="font-size:11px;line-height:1.4;">' + renderAsciiChart(metrics) + '</pre>';
  } catch (err) {
    output.textContent = '加载失败: ' + err.message;
    summary.innerHTML = '';
    chart.innerHTML = '<div class="empty-state" style="color:#c00">' + escapeHtml(err.message) + '</div>';
  }
}

function renderAsciiChart(metrics) {
  const lines = ['资源使用率示意图 (ASCII)', ''];
  metrics.slice(0, 8).forEach(m => {
    const name = (m.metric_type || 'unknown').substring(0, 10).padEnd(10);
    const pct = Math.round(m.value || 0);
    const filled = Math.round(pct / 5);
    const bar = '█'.repeat(filled) + '░'.repeat(20 - filled);
    const color = usageColor(pct);
    const colorMark = { green: '🟢', yellow: '🟡', red: '🔴' }[color];
    lines.push(`${colorMark} ${name} ${bar} ${pct}%`);
  });
  lines.push('');
  lines.push('图例: 🟢 &lt;70%  🟡 70-89%  🔴 ≥90%');
  return lines.join('\n');
}

document.addEventListener('DOMContentLoaded', () => {});
