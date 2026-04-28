// ============================================
// ASSET RENDER - Asset List Table & Pagination Rendering
// ============================================
// Dependencies: asset-api (loadAssets calls these), DOM structure (.asset-table, .pagination)
// Security: All user data is escaped via escapeHtml()

function updateAssetTableHeader(assets) {
  const header = document.getElementById('assetTableHeader');
  // Always use standard header: 资产编号, 资产名称, 分类, 购买日期, 保修到期, 购买价格, 供应商, 状态
  header.style.gridTemplateColumns = 'repeat(9, 1fr)';
  header.innerHTML = `
    <span>资产编号</span>
    <span>资产名称</span>
    <span>分类</span>
    <span>购买日期</span>
    <span>保修到期</span>
    <span>购买价格</span>
    <span>供应商</span>
    <span>状态</span>
    <span>操作</span>`;
}

function renderAssetTable(assets) {
  const container = document.getElementById('assetTable');
  if (!assets || assets.length === 0) {
    container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-muted)">暂无数据</div>';
    return;
  }

  // 使用DocumentFragment优化性能
  const fragment = document.createDocumentFragment();
  
  assets.forEach(a => {
    // Standard columns: 资产编号, 资产名称, 分类, 购买日期, 保修到期, 购买价格, 供应商, 状态, 操作
    const purchaseDate = a.purchase_date ? new Date(a.purchase_date).toLocaleDateString('zh-CN') : (a.creation_time ? new Date(a.creation_time).toLocaleDateString('zh-CN') : '-');
    const warrantyExpiry = a.warranty_expiry ? new Date(a.warranty_expiry).toLocaleDateString('zh-CN') : (a.expired_time ? new Date(a.expired_time).toLocaleDateString('zh-CN') : '-');
    const price = a.purchase_price ? '¥' + a.purchase_price.toLocaleString() : '-';
    const supplier = a.supplier || a.cloud_provider || '-';
    const statusColor = escapeHtml(a.status_color || '');
    const statusBg = statusColor ? statusColor + '20' : '';
    
    // XSS安全的HTML模板
    const row = document.createElement('div');
    row.className = 'table-row';
    row.style.gridTemplateColumns = 'repeat(9, 1fr)';
    row.dataset.assetId = a.id;
    
    row.innerHTML = `
      <span style="font-family:var(--font-mono);color:var(--primary);font-size:12px;cursor:pointer;text-decoration:underline" data-action="detail" data-id="${a.id}" title="点击查看详情">${escapeHtml(a.asset_code)}</span>
      <span style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(a.name || '')}">${escapeHtml(a.name || '-')}</span>
      <span style="font-size:12px;color:var(--text-secondary)">${escapeHtml(a.category_name || '-')}</span>
      <span style="font-size:12px;color:var(--text-secondary)">${escapeHtml(purchaseDate)}</span>
      <span style="font-size:12px;color:var(--text-secondary)">${escapeHtml(warrantyExpiry)}</span>
      <span style="font-size:12px;font-family:var(--font-mono)">${escapeHtml(price)}</span>
      <span style="font-size:12px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(supplier)}">${escapeHtml(supplier)}</span>
      <span><span class="status-badge" style="background:${statusBg};color:${statusColor}">${escapeHtml(a.status_name || '-')}</span></span>
      <span class="action-btns">
        <button class="action-btn" title="编辑" data-action="edit" data-id="${a.id}">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="action-btn" title="删除" data-action="delete" data-id="${a.id}" data-code="${escapeHtml(a.asset_code)}" style="color:var(--danger)">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
        </button>
      </span>
    `;
    
    fragment.appendChild(row);
  });
  
  container.innerHTML = '';
  container.appendChild(fragment);
  
  // 事件委托处理操作按钮点击
  setupAssetEventDelegation();
}

// 事件委托 - 优化性能
function setupAssetEventDelegation() {
  const container = document.getElementById('assetTable');
  if (!container) return;
  
  // 移除旧的监听器（如果有）
  container._assetClickHandler && container.removeEventListener('click', container._assetClickHandler);
  
  container._assetClickHandler = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const code = btn.dataset.code;
    
    switch (action) {
      case 'detail':
        openDetailModal && openDetailModal(parseInt(id));
        break;
      case 'edit':
        openEditModal && openEditModal(parseInt(id));
        break;
      case 'delete':
        deleteAsset && deleteAsset(parseInt(id), code);
        break;
    }
  };
  
  container.addEventListener('click', container._assetClickHandler);
}

function renderPagination(pagination) {
  const { page, totalPages, total } = pagination;
  document.getElementById('pageInfo').textContent = `第 ${page} / ${totalPages} 页，共 ${total} 条`;
  document.getElementById('prevPageBtn').disabled = page <= 1;
  document.getElementById('nextPageBtn').disabled = page >= totalPages;
}

// 显示加载骨架屏
function showAssetLoadingSkeleton() {
  const container = document.getElementById('assetTable');
  if (!container) return;
  
  container.innerHTML = `
    <div class="skeleton-wrapper">
      ${Array(8).fill(`
        <div class="skeleton-row" style="display:grid;grid-template-columns:repeat(9,1fr);gap:8px;padding:12px 16px;border-bottom:1px solid var(--border-light)">
          <div class="skeleton-cell skeleton-text"></div>
          <div class="skeleton-cell skeleton-text"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text-short"></div>
          <div class="skeleton-cell skeleton-text"></div>
          <div class="skeleton-cell skeleton-badge"></div>
          <div class="skeleton-cell skeleton-actions"></div>
        </div>
      `).join('')}
    </div>
  `;
}
