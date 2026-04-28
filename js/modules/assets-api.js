// ASSET API
// ============================================
const API_BASE = '/api';
let assetCurrentPage = 1;
let assetTotalPages = 1;
let assetCategories = [];
let assetStatuses = [];

async function loadMeta() {
  try {
    const [catRes, statRes] = await Promise.all([
      fetch(`${API_BASE}/assets/meta/categories`),
      fetch(`${API_BASE}/assets/meta/statuses`)
    ]);
    const catData = await catRes.json();
    const statData = await statRes.json();
    assetCategories = catData.data || [];
    assetStatuses = statData.data || [];
    
    // Populate filter dropdowns
    const catSelect = document.getElementById('filterCategory');
    const formCatSelect = document.getElementById('formCategory');
    assetCategories.forEach(c => {
      catSelect.innerHTML += `<option value="${c.id}">${XSS.escape(c.name || '')}</option>`;
      formCatSelect.innerHTML += `<option value="${c.id}">${XSS.escape(c.name || '')}</option>`;
    });
    
    const statSelect = document.getElementById('filterStatus');
    const formStatSelect = document.getElementById('formStatus');
    assetStatuses.forEach(s => {
      statSelect.innerHTML += `<option value="${s.id}">${XSS.escape(s.name || '')}</option>`;
      formStatSelect.innerHTML += `<option value="${s.id}">${XSS.escape(s.name || '')}</option>`;
    });
  } catch (err) {
    console.error('Failed to load meta:', err);
  }
}

async function loadStats() {
  try {
    const res = await fetch(`${API_BASE}/assets/meta/stats`);
    const data = await res.json();
    if (data.success) {
      const s = data.data;
      document.getElementById('statTotal').textContent = s.total;
      document.getElementById('statValue').textContent = s.totalValue > 0 ? `¥${(s.totalValue/10000).toFixed(1)}万` : '-';
      const online = s.byStatus.find(x => x.name === '在线');
      document.getElementById('statOnline').textContent = online ? online.count : 0;
      document.getElementById('statExpiringCount').textContent = `(${s.expiringWarranty || 0}台)`;
      document.getElementById('statCloudBandwidth').textContent = s.cloudBandwidth ? s.cloudBandwidth + ' Mbps' : '-';
    }
    
    // Load expiring warranty list
    loadExpiringWarranty();
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

async function loadExpiringWarranty() {
  try {
    const res = await fetch(`${API_BASE}/assets/meta/expiring-warranty?days=90`);
    const data = await res.json();
    const container = document.getElementById('expiringWarrantyList');
    if (data.success && data.data.length > 0) {
      container.innerHTML = data.data.map(a => {
        const date = new Date(a.warranty_expiry);
        const daysLeft = Math.ceil((date - new Date()) / (1000 * 60 * 60 * 24));
        const isUrgent = daysLeft <= 30;
        return `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border-color);color:${isUrgent ? 'var(--danger)' : 'var(--text-primary)'}">
          <span style="font-family:var(--font-mono);cursor:pointer;text-decoration:underline" onclick="openDetailModal(${a.id})">${a.asset_code}</span>
          <span style="color:${isUrgent ? 'var(--danger)' : 'var(--warning)'}">${date.toLocaleDateString('zh-CN')} (${daysLeft}天)</span>
        </div>`;
      }).join('');
    } else {
      container.innerHTML = '<div style="color:var(--text-muted);padding:8px 0">✅ 暂无即将到期的维保</div>';
    }
  } catch (err) {
    document.getElementById('expiringWarrantyList').innerHTML = '<div style="color:var(--danger);padding:8px 0">加载失败</div>';
  }
}

// Category Group Definitions
const categoryGroups = {
  'compute': {
    name: '🖥️ 计算资源',
    categories: [
      { id: 1, name: '物理服务器' },
      { id: 2, name: '云服务器' },
      { id: 3, name: '虚拟机' },
      { id: 5, name: '负载均衡' }
    ]
  },
  'network': {
    name: '🌐 网络CDN',
    categories: [
      { id: 4, name: '网络设备' },
      { id: 6, name: 'CDN' },
      { id: 7, name: 'DNS' },
      { id: 9, name: '对象存储' }
    ]
  },
  'software': {
    name: '⚙️ 软件服务',
    categories: [
      { id: 10, name: '操作系统' },
      { id: 11, name: '数据库' },
      { id: 12, name: '中间件' },
      { id: 14, name: 'SSL证书' }
    ]
  },
  'facility': {
    name: '🏢 硬件设施',
    categories: [
      { id: 8, name: '存储设备' },
      { id: 13, name: '域名' },
      { id: 15, name: '安全设备' },
      { id: 16, name: '机房设施' },
      { id: 17, name: '终端设备' }
    ]
  }
};

let currentGroup = 'all';
let currentCategory = '';

function selectCategoryGroup(group) {
  currentGroup = group;
  currentCategory = '';
  
  // Update group tab styles
  document.querySelectorAll('.category-group-tab').forEach(tab => {
    if (tab.dataset.group === group) {
      tab.style.background = 'var(--primary)';
      tab.style.color = 'white';
      tab.style.border = 'none';
    } else {
      tab.style.background = 'var(--bg-secondary)';
      tab.style.color = 'var(--text-primary)';
      tab.style.border = '1px solid var(--border-color)';
    }
  });
  
  const pillsContainer = document.getElementById('categoryPillsContainer');
  const pillsDiv = document.getElementById('categoryPills');
  const filterCategory = document.getElementById('filterCategory');
  
  if (group === 'all') {
    // Show all categories in dropdown
    pillsContainer.style.display = 'none';
    filterCategory.style.display = 'block';
    filterCategory.innerHTML = '<option value="">全部分类</option>';
    assetCategories.forEach(c => {
      filterCategory.innerHTML += `<option value="${c.id}">${XSS.escape(c.name || '')}</option>`;
    });
    filterCategory.value = '';
  } else {
    // Show category pills
    pillsContainer.style.display = 'flex';
    filterCategory.style.display = 'none';
    
    const groupData = categoryGroups[group];
    pillsDiv.innerHTML = `
      <button onclick="selectCategory('')" style="height:30px;padding:0 12px;background:${currentCategory === '' ? 'var(--primary)' : 'var(--bg-primary)'};color:${currentCategory === '' ? 'white' : 'var(--text-primary)'};border:1px solid ${currentCategory === '' ? 'var(--primary)' : 'var(--border-color)'};border-radius:15px;cursor:pointer;font-size:12px">全部</button>
    `;
    groupData.categories.forEach(cat => {
      pillsDiv.innerHTML += `
        <button onclick="selectCategory('${cat.id}')" style="height:30px;padding:0 12px;background:${currentCategory === String(cat.id) ? 'var(--primary)' : 'var(--bg-primary)'};color:${currentCategory === String(cat.id) ? 'white' : 'var(--text-primary)'};border:1px solid ${currentCategory === String(cat.id) ? 'var(--primary)' : 'var(--border-color)'};border-radius:15px;cursor:pointer;font-size:12px">${XSS.escape(cat.name || '')}</button>
      `;
    });
  }
  
  loadAssets(1);
}

function selectCategory(catId) {
  currentCategory = catId;
  document.getElementById('filterCategory').value = catId;
  
  // Update pill styles
  const pillsContainer = document.getElementById('categoryPillsContainer');
  const buttons = pillsContainer.querySelectorAll('button');
  buttons.forEach(btn => {
    const isAll = btn.textContent === '全部';
    const isSelected = (catId === '' && isAll) || (catId !== '' && btn.textContent.includes(categoryGroups[currentGroup].categories.find(c => String(c.id) === catId)?.name || ''));
    
    if (isAll && catId === '') {
      btn.style.background = 'var(--primary)';
      btn.style.color = 'white';
      btn.style.border = 'none';
    } else if (btn.textContent === categoryGroups[currentGroup].categories.find(c => String(c.id) === catId)?.name) {
      btn.style.background = 'var(--primary)';
      btn.style.color = 'white';
      btn.style.border = 'none';
    } else {
      btn.style.background = 'var(--bg-primary)';
      btn.style.color = 'var(--text-primary)';
      btn.style.border = '1px solid var(--border-color)';
    }
  });
  
  loadAssets(1);
}

async function loadAssets(page = 1) {
  const container = document.getElementById('assetTable');
  container.innerHTML = '<div style="padding:60px;text-align:center;color:var(--text-muted)">加载中...</div>';
  
  try {
    const keyword = document.getElementById('assetSearchInput').value;
    // Use currentCategory if set (via pills), otherwise use dropdown
    const category = currentCategory || document.getElementById('filterCategory').value;
    const status = document.getElementById('filterStatus').value;
    
    const params = new URLSearchParams({
      page,
      pageSize: 10,
      sortField: 'created_at',
      sortOrder: 'DESC'
    });
    if (keyword) params.append('keyword', keyword);
    if (category) params.append('category', category);
    if (status) params.append('status', status);
    
    const res = await fetch(`${API_BASE}/assets?${params}`);
    const data = await res.json();
    
    if (data.success) {
      assetCurrentPage = data.pagination.page;
      assetTotalPages = data.pagination.totalPages;
      renderAssetTable(data.data);
      renderPagination(data.pagination);
    } else {
      container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">加载失败: ${XSS.escape(data.error || '')}</div>`;
    }
  } catch (err) {
    container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">请求失败: ${XSS.escape(err.message || '')}<br><span style="font-size:12px">请确保后端服务运行在 http://localhost:3000</span></div>`;
  }
}

function updateAssetTableHeader(assets) {
  const header = document.getElementById('assetTableHeader');
  const hasCloud = assets && assets.some(a => a.cloud_provider);
  if (hasCloud) {
    header.style.gridTemplateColumns = 'repeat(9, 1fr)';
    header.innerHTML = `
      <span>资产编号</span>
      <span>实例名称</span>
      <span>规格</span>
      <span>CPU</span>
      <span>内存</span>
      <span>地域/可用区</span>
      <span>IP</span>
      <span>状态</span>
      <span>计费</span>
      <span>操作</span>`;
  } else {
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
}

function renderAssetTable(assets) {
  const container = document.getElementById('assetTable');
  if (!assets || assets.length === 0) {
    container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-muted)">暂无数据</div>';
    return;
  }
  
  // Environment tag colors
  const envColors = {
    'production': { bg: 'rgba(34,197,94,0.15)', color: '#22c55e' },
    'staging': { bg: 'rgba(245,158,11,0.15)', color: '#f59e0b' },
    'development': { bg: 'rgba(59,130,246,0.15)', color: '#3b82f6' },
    'office': { bg: 'rgba(148,163,184,0.15)', color: '#94a3b8' }
  };
  
  // Role tag colors
  const roleColors = {
    'web': { bg: 'rgba(59,130,246,0.15)', color: '#3b82f6' },
    'api': { bg: 'rgba(139,92,246,0.15)', color: '#8b5cf6' },
    'database': { bg: 'rgba(236,72,153,0.15)', color: '#ec4899' },
    'cache': { bg: 'rgba(6,182,212,0.15)', color: '#06b6d4' },
    'storage': { bg: 'rgba(249,115,22,0.15)', color: '#f97316' },
    'k8s-node': { bg: 'rgba(34,197,94,0.15)', color: '#22c55e' },
    'ci-cd': { bg: 'rgba(168,85,247,0.15)', color: '#a855f7' },
    'git': { bg: 'rgba(251,146,60,0.15)', color: '#fb923c' },
    'monitor': { bg: 'rgba(244,63,94,0.15)', color: '#f43f5e' }
  };
  
  container.innerHTML = assets.map(a => {
    const purchaseDate = a.purchase_date ? new Date(a.purchase_date).toLocaleDateString('zh-CN') : '-';
    const warrantyExpiry = a.warranty_expiry ? new Date(a.warranty_expiry).toLocaleDateString('zh-CN') : '-';
    const price = a.purchase_price ? '¥' + a.purchase_price.toLocaleString() : '-';
    
    return `
    <div class="table-row" >
      <span style="font-family:var(--font-mono);color:var(--primary);font-size:12px;cursor:pointer;text-decoration:underline" onclick="openDetailModal(${a.id})" title="点击查看详情">${a.asset_code}</span>
      <span style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${a.name}">${a.name}</span>
      <span style="font-size:12px;color:var(--text-secondary)">${a.category_name || '-'}</span>
      <span style="font-size:12px;color:var(--text-secondary)">${purchaseDate}</span>
      <span style="font-size:12px;color:var(--text-secondary)">${warrantyExpiry}</span>
      <span style="font-size:12px;font-family:var(--font-mono)">${price}</span>
      <span style="font-size:12px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${a.supplier || ''}">${a.supplier || '-'}</span>
      <span><span class="status-badge" style="background:${a.status_color ? a.status_color + '20' : ''};color:${a.status_color || ''}">${a.status_name || '-'}</span></span>
      <span class="action-btns">
        <button class="action-btn" title="编辑" onclick="openEditModal(${a.id})">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="action-btn" title="删除" onclick="deleteAsset(${a.id}, '${a.asset_code}')" style="color:var(--danger)">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
        </button>
      </span>
    </div>`;
  }).join('');
}

function renderPagination(pagination) {
  const { page, totalPages, total } = pagination;
  document.getElementById('pageInfo').textContent = `第 ${page} / ${totalPages} 页，共 ${total} 条`;
  document.getElementById('prevPageBtn').disabled = page <= 1;
  document.getElementById('nextPageBtn').disabled = page >= totalPages;
}

function changePage(delta) {
  const newPage = assetCurrentPage + delta;
  if (newPage >= 1 && newPage <= assetTotalPages) {
    loadAssets(newPage);
  }
}

function handleAssetSearch(event) {
  if (event.key === 'Enter') {
    loadAssets(1);
  }
}

// Current active section for form field access (fixes duplicate IDs across sections)
let currentActiveSection = null;

// Get form element by ID, searching within the active section first
// This fixes the issue where duplicate field IDs exist across different category sections
function getFormEl(id) {
  if (currentActiveSection) {
    const section = document.getElementById(currentActiveSection);
    if (section) {
      const el = section.querySelector('[id="' + id + '"]');
      if (el) return el;
    }
  }
  return document.getElementById(id);
}

function toggleFormSections(categoryId) {
  // Hide all form sections first
  const sections = [
    'sec-physical', 'sec-virtual', 'sec-network', 'sec-lb',
    'sec-cloud', 'sec-cdn', 'sec-dns', 'sec-oss',
    'sec-storage', 'sec-security', 'sec-facility',
    'sec-terminal', 'sec-software',
    'sec-database', 'sec-middleware', 'sec-domain', 'sec-cert'
  ];
  sections.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
  
  // Map category to section
  const categoryMap = {
    1: 'sec-physical',    // 物理服务器
    2: 'sec-cloud',       // 云服务器
    3: 'sec-virtual',     // 虚拟机
    4: 'sec-network',     // 网络设备
    5: 'sec-lb',          // 负载均衡
    6: 'sec-cdn',         // CDN
    7: 'sec-dns',         // DNS
    8: 'sec-storage',     // 存储设备
    9: 'sec-oss',         // 对象存储
    10: 'sec-software',   // 操作系统
    11: 'sec-database',  // 数据库
    12: 'sec-middleware', // 中间件
    13: 'sec-domain',     // 域名
    14: 'sec-cert',       // SSL证书
    15: 'sec-security',   // 安全设备
    16: 'sec-facility',   // 机房设施
    17: 'sec-terminal'    // 终端设备
  };
  
  const sectionId = categoryMap[parseInt(categoryId)];
  if (sectionId) {
    const section = document.getElementById(sectionId);
    if (section) section.style.display = 'block';
    currentActiveSection = sectionId;
  } else {
    currentActiveSection = null;
  }
}

function openCreateModal() {
  document.getElementById('modalTitle').textContent = '新增资产';
  document.getElementById('assetForm').reset();
  getFormEl('formId').value = '';
  document.getElementById('assetModal').style.display = 'flex';
  
  // Reset form fields to editable state
  const form = document.getElementById('assetForm');
  form.querySelectorAll('input, select, textarea').forEach(el => {
    el.readOnly = false;
    el.style.opacity = '';
    el.style.cursor = '';
  });
  
  // Show physical section by default (category 1)
  toggleFormSections(1);
  
  // Make asset_code editable for new assets
  document.getElementById('formAssetCode').readOnly = false;
  
  // Show submit button
  const submitBtn = document.getElementById('formSubmitBtn');
  if (submitBtn) submitBtn.style.display = 'inline-flex';
}

async function openDetailModal(id) {
  try {
    const res = await fetch(`${API_BASE}/assets/${id}`);
    const data = await res.json();
    if (data.success) {
      const a = data.data;
      document.getElementById('modalTitle').textContent = '资产详情';
      getFormEl('formId').value = a.id;
      getFormEl('formAssetCode').value = a.asset_code || '';
      getFormEl('formName').value = a.name || '';
      getFormEl('formCategory').value = a.category_id || 1;
      getFormEl('formStatus').value = a.status_id || 1;
      toggleFormSections(a.category_id);
      getFormEl('formHostname').value = a.hostname || '';
      getFormEl('formPrimaryIp').value = a.primary_ip || '';
      getFormEl('formServerRole').value = a.server_role || '';
      getFormEl('formEnvironment').value = a.environment || '';
      getFormEl('formModel').value = a.model || '';
      getFormEl('formManufacturer').value = a.manufacturer || '';
      getFormEl('formSerialNumber').value = a.serial_number || '';
      getFormEl('formCpuModel').value = a.cpu_model || '';
      getFormEl('formCpu').value = a.cpu || '';
      getFormEl('formMemory').value = a.memory || '';
      getFormEl('formDiskInfo').value = a.disk_info || '';
      getFormEl('formGpuInfo').value = a.gpu_info || '';
      getFormEl('formPowerSupply').value = a.power_supply || '';
      getFormEl('formCabinetLocation').value = a.cabinet_location || '';
      getFormEl('formIdcLocation').value = a.idc_location || '';
      getFormEl('formManagementIp').value = a.management_ip || '';
      getFormEl('formManagementInterface').value = a.management_interface || '';
      getFormEl('formManagementUrl').value = a.management_url || '';
      getFormEl('formCloudProvider').value = a.cloud_provider || 'Aliyun';
      getFormEl('formRegionId').value = a.region_id || '';
      getFormEl('formZoneId').value = a.zone_id || '';
      getFormEl('formInstanceId').value = a.instance_id || '';
      getFormEl('formInstanceType').value = a.instance_type || '';
      getFormEl('formOsName').value = a.os_name || '';
      getFormEl('formImageId').value = a.image_id || '';
      getFormEl('formVpcId').value = a.vpc_id || '';
      getFormEl('formVswitchId').value = a.vswitch_id || '';
      getFormEl('formPrivateIp').value = a.private_ip || '';
      getFormEl('formPublicIp').value = a.public_ip || '';
      getFormEl('formBandwidth').value = a.bandwidth || '';
      
      
      getFormEl('formNetworkType').value = a.network_type || 'vpc';
      getFormEl('formSecurityGroups').value = a.security_groups || '';
      if (a.creation_time) getFormEl('formCreationTime').value = a.creation_time.replace('Z', '').slice(0, 16);
      if (a.expired_time) getFormEl('formExpiredTime').value = a.expired_time.replace('Z', '').slice(0, 16);
      getFormEl('formHostServer').value = a.host_server || '';
      getFormEl('formVirtualPlatform').value = a.virtual_platform || '';
      getFormEl('formVmSpec').value = a.vm_spec || '';
      getFormEl('formSystemDisk').value = a.system_disk || '';
      getFormEl('formDataDisk').value = a.data_disks || '';
      getFormEl('formHostIp').value = a.host_ip || '';
      getFormEl('formResourcePool').value = a.resource_pool || '';
      getFormEl('formPortCount').value = a.port_count || '';
      getFormEl('formFirmwareVersion').value = a.firmware_version || '';
      getFormEl('formManagementVlan').value = a.management_vlan || '';
      getFormEl('formPowerInfo').value = a.power_info || '';
      getFormEl('formLbType').value = a.lb_type || '';
      getFormEl('formLbSpec').value = a.lb_spec || '';
      getFormEl('formLbProtocol').value = a.lb_protocol || '';
      getFormEl('formPort').value = a.port || '';
      getFormEl('formBackendPort').value = a.backend_port || '';
      getFormEl('formBackendServers').value = a.backend_servers || '';
      getFormEl('formPurchaseDate').value = a.purchase_date || '';
      getFormEl('formWarrantyExpiry').value = a.warranty_expiry || '';
      getFormEl('formPurchasePrice').value = a.purchase_price || '';
      getFormEl('formSupplier').value = a.supplier || '';
      getFormEl('formSupplierContact').value = a.supplier_contact || '';
      getFormEl('formAssignee').value = a.assignee || '';
      getFormEl('formAssigneeContact').value = a.assignee_contact || '';
      getFormEl('formRemarks').value = a.remarks || '';
      
      // Make all fields readonly and hide submit button
      const form = document.getElementById('assetForm');
      form.querySelectorAll('input, select, textarea').forEach(el => {
        el.readOnly = true;
        el.style.opacity = '0.7';
        el.style.cursor = 'default';
      });
      const submitBtn = document.getElementById('formSubmitBtn');
      if (submitBtn) submitBtn.style.display = 'none';
      
      document.getElementById('assetModal').style.display = 'flex';
    }
  } catch (err) {
    alert('加载失败: ' + err.message);
  }
}

async function openEditModal(id) {
  try {
    // Reset form to editable state first
    const form = document.getElementById('assetForm');
    form.querySelectorAll('input, select, textarea').forEach(el => {
      el.readOnly = false;
      el.style.opacity = '';
      el.style.cursor = '';
    });
    
    const res = await fetch(`${API_BASE}/assets/${id}`);
    const data = await res.json();
    if (data.success) {
      const a = data.data;
      document.getElementById('modalTitle').textContent = '编辑资产';
      getFormEl('formId').value = a.id;
      getFormEl('formAssetCode').value = a.asset_code || '';
      document.getElementById('formAssetCode').readOnly = true;
      getFormEl('formName').value = a.name || '';
      getFormEl('formCategory').value = a.category_id || 1;
      getFormEl('formStatus').value = a.status_id || 1;
      
      // Switch to the appropriate form section
      toggleFormSections(a.category_id);
      
      // Common fields
      getFormEl('formHostname').value = a.hostname || '';
      getFormEl('formPrimaryIp').value = a.primary_ip || '';
      getFormEl('formServerRole').value = a.server_role || '';
      getFormEl('formEnvironment').value = a.environment || '';
      
      // Physical server fields (category 1, 4, 8, 15, 16, 17)
      getFormEl('formModel').value = a.model || '';
      getFormEl('formManufacturer').value = a.manufacturer || '';
      getFormEl('formSerialNumber').value = a.serial_number || '';
      getFormEl('formCpuModel').value = a.cpu_model || '';
      getFormEl('formCpu').value = a.cpu || '';
      getFormEl('formMemory').value = a.memory || '';
      getFormEl('formDiskInfo').value = a.disk_info || '';
      getFormEl('formGpuInfo').value = a.gpu_info || '';
      getFormEl('formPowerSupply').value = a.power_supply || '';
      getFormEl('formCabinetLocation').value = a.cabinet_location || '';
      getFormEl('formIdcLocation').value = a.idc_location || '';
      getFormEl('formManagementIp').value = a.management_ip || '';
      getFormEl('formManagementInterface').value = a.management_interface || '';
      getFormEl('formManagementUrl').value = a.management_url || '';
      
      // Cloud server fields (category 2, 5, 6, 7, 9)
      getFormEl('formCloudProvider').value = a.cloud_provider || 'Aliyun';
      getFormEl('formRegionId').value = a.region_id || '';
      getFormEl('formZoneId').value = a.zone_id || '';
      getFormEl('formInstanceId').value = a.instance_id || '';
      getFormEl('formInstanceType').value = a.instance_type || '';
      if (a.cpu) getFormEl('formCpu').value = a.cpu;
      if (a.memory) getFormEl('formMemory').value = a.memory;
      getFormEl('formOsName').value = a.os_name || '';
      getFormEl('formImageId').value = a.image_id || '';
      getFormEl('formVpcId').value = a.vpc_id || '';
      getFormEl('formVswitchId').value = a.vswitch_id || '';
      getFormEl('formPrivateIp').value = a.private_ip || '';
      getFormEl('formPublicIp').value = a.public_ip || '';
      getFormEl('formBandwidth').value = a.bandwidth || '';
      
      
      getFormEl('formNetworkType').value = a.network_type || 'vpc';
      getFormEl('formSecurityGroups').value = a.security_groups || '';
      if (a.creation_time) getFormEl('formCreationTime').value = a.creation_time.replace('Z', '').slice(0, 16);
      if (a.expired_time) getFormEl('formExpiredTime').value = a.expired_time.replace('Z', '').slice(0, 16);
      
      // Virtual machine fields (category 3)
      getFormEl('formHostServer').value = a.host_server || '';
      getFormEl('formVirtualPlatform').value = a.virtual_platform || '';
      getFormEl('formVmSpec').value = a.vm_spec || '';
      getFormEl('formSystemDisk').value = a.system_disk || '';
      getFormEl('formDataDisk').value = a.data_disks || '';
      getFormEl('formHostIp').value = a.host_ip || '';
      getFormEl('formResourcePool').value = a.resource_pool || '';
      
      // Network device fields (category 4)
      getFormEl('formNetworkType').value = a.network_device_type || '';
      getFormEl('formPortCount').value = a.port_count || '';
      getFormEl('formFirmwareVersion').value = a.firmware_version || '';
      getFormEl('formManagementVlan').value = a.management_vlan || '';
      getFormEl('formPowerInfo').value = a.power_info || '';
      
      // Load balancer fields (category 5)
      getFormEl('formLbType').value = a.lb_type || '';
      getFormEl('formLbSpec').value = a.lb_spec || '';
      getFormEl('formLbProtocol').value = a.lb_protocol || '';
      getFormEl('formPort').value = a.port || '';
      getFormEl('formBackendPort').value = a.backend_port || '';
      getFormEl('formBackendServers').value = a.backend_servers || '';
      
      // Financial fields
      getFormEl('formPurchaseDate').value = a.purchase_date || '';
      getFormEl('formWarrantyExpiry').value = a.warranty_expiry || '';
      getFormEl('formPurchasePrice').value = a.purchase_price || '';
      getFormEl('formSupplier').value = a.supplier || '';
      getFormEl('formSupplierContact').value = a.supplier_contact || '';
      getFormEl('formAssignee').value = a.assignee || '';
      getFormEl('formAssigneeContact').value = a.assignee_contact || '';
      getFormEl('formRemarks').value = a.remarks || '';
      
      // Ensure submit button is visible in edit mode
      const submitBtn = document.getElementById('formSubmitBtn');
      if (submitBtn) submitBtn.style.display = 'inline-flex';
      
      document.getElementById('assetModal').style.display = 'flex';
    }
  } catch (err) {
    alert('加载失败: ' + err.message);
  }
}

function closeModal() {
  document.getElementById('assetModal').style.display = 'none';
  document.getElementById('formAssetCode').readOnly = false;
}

async function handleAssetSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('formId').value;
  const method = id ? 'PUT' : 'POST';
  const url = id ? `${API_BASE}/assets/${id}` : `${API_BASE}/assets`;
  const categoryId = parseInt(document.getElementById('formCategory').value) || 1;
  
  // Helper to get field value or null (uses getFormEl to find correct section field)
  const f = (id) => {
    const el = getFormEl(id);
    return el ? (el.value || null) : null;
  };
  const n = (id) => {
    const el = getFormEl(id);
    return el ? (parseFloat(el.value) || 0) : 0;
  };
  
  // Build body with all possible fields
  const body = {
    asset_code: f('formAssetCode'),
    name: f('formName'),
    category_id: categoryId,
    status_id: parseInt(f('formStatus')) || 1,
    
    // Common fields
    hostname: f('formHostname'),
    primary_ip: f('formPrimaryIp'),
    server_role: f('formServerRole'),
    environment: f('formEnvironment'),
    
    // Physical & Hardware fields
    model: f('formModel'),
    manufacturer: f('formManufacturer'),
    serial_number: f('formSerialNumber'),
    cpu_model: f('formCpuModel'),
    cpu: n('formCpu'),
    memory: n('formMemory'),
    disk_info: f('formDiskInfo'),
    gpu_info: f('formGpuInfo'),
    power_supply: n('formPowerSupply'),
    cabinet_location: f('formCabinetLocation'),
    idc_location: f('formIdcLocation'),
    management_ip: f('formManagementIp'),
    management_interface: f('formManagementInterface'),
    management_url: f('formManagementUrl'),
    
    // Cloud fields
    cloud_provider: f('formCloudProvider'),
    region_id: f('formRegionId'),
    zone_id: f('formZoneId'),
    instance_id: f('formInstanceId'),
    instance_type: f('formInstanceType'),
    os_name: f('formOsName'),
    image_id: f('formImageId'),
    vpc_id: f('formVpcId'),
    vswitch_id: f('formVswitchId'),
    private_ip: f('formPrivateIp'),
    public_ip: f('formPublicIp'),
    bandwidth: n('formBandwidth'),
    network_type: f('formNetworkType'),
    security_groups: f('formSecurityGroups'),
    creation_time: f('formCreationTime') ? f('formCreationTime') + ':00Z' : null,
    expired_time: f('formExpiredTime') ? f('formExpiredTime') + ':00Z' : null,
    
    // Virtual machine fields
    host_server: f('formHostServer'),
    virtual_platform: f('formVirtualPlatform'),
    vm_spec: f('formVmSpec'),
    system_disk: n('formSystemDisk'),
    data_disks: n('formDataDisk'),
    host_ip: f('formHostIp'),
    resource_pool: f('formResourcePool'),
    
    // Network device fields
    network_device_type: f('formNetworkType'),
    port_count: f('formPortCount'),
    firmware_version: f('formFirmwareVersion'),
    management_vlan: f('formManagementVlan'),
    power_info: f('formPowerInfo'),
    
    // Load balancer fields
    lb_type: f('formLbType'),
    lb_spec: f('formLbSpec'),
    lb_protocol: f('formLbProtocol'),
    port: n('formPort'),
    backend_port: n('formBackendPort'),
    backend_servers: f('formBackendServers'),
    
    // Storage device fields
    storage_type: f('formStorageType'),
    total_capacity: n('formTotalCapacity'),
    used_capacity: n('formUsedCapacity'),
    raid_config: f('formRaidConfig'),
    disk_type: f('formDiskType'),
    
    // Security device fields
    security_type: f('formSecurityType'),
    throughput: n('formThroughput'),
    
    // Facility fields
    facility_type: f('formFacilityType'),
    power_capacity: n('formPowerCapacity'),
    install_location: f('formInstallLocation'),
    
    // Terminal fields
    terminal_type: f('formTerminalType'),
    terminal_mac_address: f('formMacAddress'),
    terminal_department: f('formDepartment'),
    terminal_location: f('formLocation'),
    
    // Software fields
    software_type: f('formSoftwareType'),
    software_name: f('formSoftwareName'),
    software_version: f('formSoftwareVersion'),
    license_type: f('formLicenseType'),
    license_count: n('formLicenseCount'),
    used_count: n('formUsedCount'),
    expiry_date: f('formExpiryDate'),
    
    // Financial & Personnel fields
    purchase_date: f('formPurchaseDate') || null,
    warranty_expiry: f('formWarrantyExpiry') || null,
    purchase_price: n('formPurchasePrice'),
    supplier: f('formSupplier'),
    supplier_contact: f('formSupplierContact'),
    assignee: f('formAssignee'),
    assignee_contact: f('formAssigneeContact'),
    remarks: f('formRemarks')
  };
  
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (data.success) {
      closeModal();
      loadAssets(assetCurrentPage);
      loadStats();
    } else {
      alert('保存失败: ' + data.error);
    }
  } catch (err) {
    alert('请求失败: ' + err.message);
  }
}

async function deleteAsset(id, code) {
  if (!confirm(`确定删除资产 ${code} 吗？此操作不可恢复。`)) return;
  try {
    const res = await fetch(`${API_BASE}/assets/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      loadAssets(assetCurrentPage);
      loadStats();
    } else {
      alert('删除失败: ' + data.error);
    }
  } catch (err) {
    alert('请求失败: ' + err.message);
  }
}

async function exportAssets() {
  try {
    const res = await fetch(`${API_BASE}/assets/export/all`);
    const data = await res.json();
    if (data.success) {
      const blob = new Blob([JSON.stringify(data.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `assets-export-${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    alert('导出失败: ' + err.message);
  }
}


