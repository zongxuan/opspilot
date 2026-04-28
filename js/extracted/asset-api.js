const API_BASE = '/api';
// ASSET API - Asset Data Communication & State Management
// ============================================
// Dependencies: fetch API, DOM environment
let assetCurrentPage = 1;
let assetTotalPages = 1;
let assetCategories = [];
let assetStatuses = [];

// ============================================
// 统一错误处理工具
// ============================================
function alert(msg, redirectLogin = false) {
  window.alert(msg);
  if (redirectLogin) {
    setTimeout(() => { window.location.href = '/login.html'; }, 1500);
  }
}

function handleApiError(err, fallbackMsg, container = null) {
  console.error(fallbackMsg, err);
  const msg = err.message || (err.error || fallbackMsg);
  if (container) {
    container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">${msg}</div>`;
  } else {
    alert(msg);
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
let currentActiveSection = null;

// Get form element by ID, searching within the active section first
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

async function loadMeta() {
  try {
    const [catRes, statRes] = await Promise.all([
      fetch(`${API_BASE}/assets/meta/categories`),
      fetch(`${API_BASE}/assets/meta/statuses`)
    ]);

    if (catRes.status === 401 || statRes.status === 401) {
      AUTH.logout();
      return;
    }
    if (!catRes.ok || !statRes.ok) {
      const errMsg = !catRes.ok ? '资产分类加载失败' : '资产状态加载失败';
      console.error(errMsg, catRes.status, statRes.status);
      return;
    }

    const catData = await catRes.json();
    const statData = await statRes.json();
    assetCategories = catData.data || [];
    assetStatuses = statData.data || [];

    const catSelect = document.getElementById('filterCategory');
    const formCatSelect = document.getElementById('formCategory');
    assetCategories.forEach(c => {
      if (catSelect) catSelect.innerHTML += `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`;
      formCatSelect.innerHTML += `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`;
    });

    const statSelect = document.getElementById('filterStatus');
    const formStatSelect = document.getElementById('formStatus');
    assetStatuses.forEach(s => {
      if (statSelect) statSelect.innerHTML += `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`;
      formStatSelect.innerHTML += `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`;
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
      // 使用 DocumentFragment 优化性能
      const fragment = document.createDocumentFragment();
      data.data.forEach(a => {
        const date = new Date(a.warranty_expiry || null);
        const daysLeft = Math.ceil((date - new Date()) / (1000 * 60 * 60 * 24));
        const isUrgent = daysLeft <= 30;
        const textColor = isUrgent ? 'var(--danger)' : 'var(--text-primary)';
        const daysColor = isUrgent ? 'var(--danger)' : 'var(--warning)';
        
        const div = document.createElement('div');
        div.style.cssText = `display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border-color);color:${textColor}`;
        div.innerHTML = `
          <span style="font-family:var(--font-mono);cursor:pointer;text-decoration:underline" data-action="detail" data-id="${a.id}">${escapeHtml(a.asset_code)}</span>
          <span style="color:${daysColor}">${escapeHtml(date.toLocaleDateString('zh-CN'))} (${escapeHtml(String(daysLeft))}天)</span>
        `;
        fragment.appendChild(div);
      });
      container.innerHTML = '';
      container.appendChild(fragment);
      
      // 事件委托
      container.querySelectorAll('[data-action="detail"]').forEach(el => {
        el.addEventListener('click', () => {
          const id = parseInt(el.dataset.id);
          openDetailModal && openDetailModal(id);
        });
      });
    } else {
      container.innerHTML = '<div style="color:var(--text-muted);padding:8px 0">✅ 暂无即将到期的维保</div>';
    }
  } catch (err) {
    console.error('Failed to load expiring warranty:', err);
    if (document.getElementById('expiringWarrantyList')) {
      document.getElementById('expiringWarrantyList').innerHTML = '<div style="color:var(--danger);padding:8px 0">加载失败</div>';
    }
  }
}

function selectCategoryGroup(group) {
  currentGroup = group;
  currentCategory = '';
  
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
    pillsContainer.style.display = 'none';
    filterCategory.style.display = 'block';
    filterCategory.innerHTML = '<option value="">全部分类</option>';
    assetCategories.forEach(c => {
      filterCategory.innerHTML += `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`;
    });
    filterCategory.value = '';
  } else {
    pillsContainer.style.display = 'flex';
    filterCategory.style.display = 'none';
    
    const groupData = categoryGroups[group];
    pillsDiv.innerHTML = `
      <button onclick="selectCategory('')" style="height:30px;padding:0 12px;background:${currentCategory === '' ? 'var(--primary)' : 'var(--bg-primary)'};color:${currentCategory === '' ? 'white' : 'var(--text-primary)'};border:1px solid ${currentCategory === '' ? 'var(--primary)' : 'var(--border-color)'};border-radius:15px;cursor:pointer;font-size:12px">全部</button>
    `;
    groupData.categories.forEach(cat => {
      pillsDiv.innerHTML += `
        <button onclick="selectCategory('${cat.id}')" style="height:30px;padding:0 12px;background:${currentCategory === String(cat.id) ? 'var(--primary)' : 'var(--bg-primary)'};color:${currentCategory === String(cat.id) ? 'white' : 'var(--text-primary)'};border:1px solid ${currentCategory === String(cat.id) ? 'var(--primary)' : 'var(--border-color)'};border-radius:15px;cursor:pointer;font-size:12px">${cat.name}</button>
      `;
    });
  }
  
  loadAssets(1);
}

function selectCategory(catId) {
  currentCategory = catId;
  document.getElementById('filterCategory').value = catId;
  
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
  // 显示骨架屏加载动画
  if (typeof showAssetLoadingSkeleton === 'function') {
    showAssetLoadingSkeleton();
  } else {
    container.innerHTML = '<div style="padding:60px;text-align:center;color:var(--text-muted)">加载中...</div>';
  }
  
  try {
    const keyword = document.getElementById('assetSearchInput').value;
    const category = (currentGroup === 'all' ? '' : currentCategory) || document.getElementById('filterCategory').value;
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
    
    if (res.status === 401) {
      container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">登录已过期，请重新登录</div>`;
      setTimeout(() => { window.location.href = '/login.html'; }, 1500);
      return;
    }
    if (res.status === 403) {
      container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">您没有权限进行此操作</div>`;
      return;
    }
    if (res.status === 404) {
      container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">请求的资源不存在</div>`;
      return;
    }
    if (res.status >= 500) {
      container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">服务器异常，请稍后重试</div>`;
      return;
    }
    
    const data = await res.json();
    
    if (data.success) {
      assetCurrentPage = data.pagination.page;
      assetTotalPages = data.pagination.totalPages;
      renderAssetTable(data.data);
      renderPagination(data.pagination);
    } else {
      const errMsg = data.error || '加载失败';
      container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">${errMsg}</div>`;
    }
  } catch (err) {
    container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">网络异常，请检查网络连接</div>`;
  }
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

function toggleFormSections(categoryId) {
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
  
  const categoryMap = {
    1: 'sec-physical',
    2: 'sec-cloud',
    3: 'sec-virtual',
    4: 'sec-network',
    5: 'sec-lb',
    6: 'sec-cdn',
    7: 'sec-dns',
    8: 'sec-storage',
    9: 'sec-oss',
    10: 'sec-software',
    11: 'sec-database',
    12: 'sec-middleware',
    13: 'sec-domain',
    14: 'sec-cert',
    15: 'sec-security',
    16: 'sec-facility',
    17: 'sec-terminal'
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
  
  const form = document.getElementById('assetForm');
  form.querySelectorAll('input, select, textarea').forEach(el => {
    el.readOnly = false;
    el.style.opacity = '';
    el.style.cursor = '';
  });
  
  toggleFormSections(1);
  document.getElementById('formAssetCode').readOnly = false;
  
  const submitBtn = document.getElementById('formSubmitBtn');
  if (submitBtn) submitBtn.style.display = 'inline-flex';
}

async function openDetailModal(id) {
  try {
    const res = await fetch(`${API_BASE}/assets/${id}`);
    
    if (res.status === 401) {
      alert('登录已过期，请重新登录', true);
      return;
    }
    if (res.status === 403) {
      alert('您没有权限进行此操作');
      return;
    }
    if (res.status === 404) {
      alert('请求的资源不存在');
      return;
    }
    if (res.status >= 500) {
      alert('服务器异常，请稍后重试');
      return;
    }
    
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
    alert('网络异常，请检查网络连接');
  }
}

async function openEditModal(id) {
  try {
    const form = document.getElementById('assetForm');
    form.querySelectorAll('input, select, textarea').forEach(el => {
      el.readOnly = false;
      el.style.opacity = '';
      el.style.cursor = '';
    });
    
    const res = await fetch(`${API_BASE}/assets/${id}`);
    
    if (res.status === 401) {
      alert('登录已过期，请重新登录', true);
      return;
    }
    if (res.status === 403) {
      alert('您没有权限进行此操作');
      return;
    }
    if (res.status === 404) {
      alert('请求的资源不存在');
      return;
    }
    if (res.status >= 500) {
      alert('服务器异常，请稍后重试');
      return;
    }
    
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
      getFormEl('formHostServer').value = a.host_server || '';
      getFormEl('formVirtualPlatform').value = a.virtual_platform || '';
      getFormEl('formVmSpec').value = a.vm_spec || '';
      getFormEl('formSystemDisk').value = a.system_disk || '';
      getFormEl('formDataDisk').value = a.data_disks || '';
      getFormEl('formHostIp').value = a.host_ip || '';
      getFormEl('formResourcePool').value = a.resource_pool || '';
      getFormEl('formNetworkType').value = a.network_device_type || '';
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
      
      const submitBtn = document.getElementById('formSubmitBtn');
      if (submitBtn) submitBtn.style.display = 'inline-flex';
      
      document.getElementById('assetModal').style.display = 'flex';
    }
  } catch (err) {
    alert('网络异常，请检查网络连接');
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
  
  const f = (id) => {
    const el = getFormEl(id);
    return el ? (el.value || null) : null;
  };
  const n = (id) => {
    const el = getFormEl(id);
    return el ? (parseFloat(el.value) || 0) : 0;
  };
  
  const body = {
    asset_code: f('formAssetCode'),
    name: f('formName'),
    category_id: categoryId,
    status_id: parseInt(f('formStatus')) || 1,
    hostname: f('formHostname'),
    primary_ip: f('formPrimaryIp'),
    server_role: f('formServerRole'),
    environment: f('formEnvironment'),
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
    internet_charge_type: f('formInternetChargeType'),
    instance_charge_type: f('formInstanceChargeType'),
    host_server: f('formHostServer'),
    virtual_platform: f('formVirtualPlatform'),
    vm_spec: f('formVmSpec'),
    system_disk: n('formSystemDisk'),
    data_disks: n('formDataDisk'),
    host_ip: f('formHostIp'),
    resource_pool: f('formResourcePool'),
    network_device_type: f('formNetworkType'),
    port_count: f('formPortCount'),
    firmware_version: f('formFirmwareVersion'),
    management_vlan: f('formManagementVlan'),
    power_info: f('formPowerInfo'),
    lb_type: f('formLbType'),
    lb_spec: f('formLbSpec'),
    lb_protocol: f('formLbProtocol'),
    port: n('formPort'),
    backend_port: n('formBackendPort'),
    backend_servers: f('formBackendServers'),
    storage_type: f('formStorageType'),
    total_capacity: n('formTotalCapacity'),
    used_capacity: n('formUsedCapacity'),
    raid_config: f('formRaidConfig'),
    disk_type: f('formDiskType'),
    security_type: f('formSecurityType'),
    throughput: n('formThroughput'),
    facility_type: f('formFacilityType'),
    power_capacity: n('formPowerCapacity'),
    install_location: f('formInstallLocation'),
    terminal_type: f('formTerminalType'),
    terminal_mac_address: f('formMacAddress'),
    terminal_department: f('formDepartment'),
    terminal_location: f('formLocation'),
    software_type: f('formSoftwareType'),
    software_name: f('formSoftwareName'),
    software_version: f('formSoftwareVersion'),
    license_type: f('formLicenseType'),
    license_count: n('formLicenseCount'),
    used_count: n('formUsedCount'),
    expiry_date: f('formExpiryDate'),
    purchase_date: f('formPurchaseDate') || null,
    warranty_expiry: f('formWarrantyExpiry') || null,
    purchase_price: n('formPurchasePrice'),
    supplier: f('formSupplier'),
    supplier_contact: f('formSupplierContact'),
    assignee: f('formAssignee'),
    assignee_contact: f('formAssigneeContact'),
    remarks: f('formRemarks'),

    // CDN
    cdn_provider: f('formCdnProvider'),
    cdn_domain: f('formCdnDomain'),
    cdn_type: f('formCdnType'),
    origin_host: f('formOriginHost'),
    origin_type: f('formOriginType'),
    origin_protocol: f('formOriginProtocol'),
    cdn_port: f('formCdnPort'),
    cdn_bandwidth: n('formCdnBandwidth'),
    cdn_charge_type: f('formCdnChargeType'),
    cdn_cert: f('formCdnCert'),
    cdn_cache_rule: f('formCdnCacheRule'),

    // DNS
    dns_provider: f('formDnsProvider'),
    domain: f('formDomain'),
    dns_type: f('formDnsRecordType'),
    dns_value: f('formDnsValue'),
    dns_host: f('formDnsHost'),
    dns_ttl: n('formDnsTtl'),
    dns_priority: n('formDnsPriority'),
    dns_line: f('formDnsLine'),
    dns_status: f('formDnsStatus'),

    // OSS
    oss_provider: f('formOssProvider'),
    bucket_name: f('formBucketName'),
    oss_region: f('formOssRegion'),
    oss_endpoint: f('formOssEndpoint'),
    oss_storage_type: f('formOssStorageType'),
    oss_acl: f('formOssAcl'),
    oss_capacity: n('formOssCapacity'),
    oss_used: n('formOssUsed'),
    oss_traffic: n('formOssTraffic'),
    oss_cdn_enabled: f('formOssCdnEnabled'),
    oss_static_website: f('formOssStaticWebsite'),
    oss_cors: f('formOssCors'),

    // 域名
    domain_name: f('formDomainName'),
    domain_type: f('formDomainType'),
    domain_registrar: f('formDomainRegistrar'),
    domain_reg_date: f('formDomainRegDate'),
    domain_expiry_date: f('formDomainExpiryDate'),
    domain_renew_status: f('formDomainRenewStatus'),
    domain_records: f('formDomainRecords'),
    domain_icp: f('formDomainIcp'),
    domain_cert: f('formDomainCert'),
    domain_dns_provider: f('formDomainDnsProvider'),

    // SSL证书
    cert_domain: f('formCertDomain'),
    cert_type: f('formCertType'),
    cert_brand: f('formCertBrand'),
    cert_issue_date: f('formCertIssueDate'),
    cert_expire_date: f('formCertExpireDate'),
    cert_renew_status: f('formCertRenewStatus'),
    cert_file: f('formCertFile'),
    cert_key_file: f('formCertKeyFile'),
    cert_chain_file: f('formCertChainFile'),
    cert_domains: f('formCertDomains'),
    cert_service: f('formCertService'),

    // 数据库
    db_type: f('formDbType'),
    db_version: f('formDbVersion'),
    db_name: f('formDbName'),
    db_host: f('formDbHost'),
    db_port: n('formDbPort'),
    db_charset: f('formDbCharset'),
    db_max_connections: n('formDbMaxConnections'),
    db_data_size: n('formDbDataSize'),
    db_backup: f('formDbBackup'),
    db_ha: f('formDbHa'),

    // 中间件
    middleware_type: f('formMiddlewareType'),
    middleware_version: f('formMiddlewareVersion'),
    middleware_name: f('formMiddlewareName'),
    middleware_host: f('formMiddlewareHost'),
    middleware_port: n('formMiddlewarePort'),
    middleware_nodes: n('formMiddlewareNodes'),
    middleware_deploy: f('formMiddlewareDeploy'),

    // 软件资产
    software_type: f('formSoftwareType'),
    software_name: f('formSoftwareName'),
    software_version: f('formSoftwareVersion'),
    license_type: f('formLicenseType'),
    license_count: n('formLicenseCount'),
    expiry_date: f('formExpiryDate'),
  };
  
  try {
    const res = await fetchWithCsrf(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    
    if (res.status === 401) {
      alert('登录已过期，请重新登录', true);
      return;
    }
    if (res.status === 403) {
      alert('您没有权限进行此操作');
      return;
    }
    if (res.status >= 500) {
      alert('服务器异常，请稍后重试');
      return;
    }
    
    const data = await res.json();
    if (data.success) {
      closeModal();
      loadAssets(assetCurrentPage);
      loadStats();
    } else {
      alert(data.error || '保存失败');
    }
  } catch (err) {
    alert('网络异常，请检查网络连接');
  }
}

async function deleteAsset(id, code) {
  if (!confirm(`确定删除资产 ${code} 吗？此操作不可恢复。`)) return;
  try {
    const res = await fetchWithCsrf(`${API_BASE}/assets/${id}`, { method: 'DELETE' });
    
    if (res.status === 401) {
      alert('登录已过期，请重新登录', true);
      return;
    }
    if (res.status === 403) {
      alert('您没有权限进行此操作');
      return;
    }
    if (res.status >= 500) {
      alert('服务器异常，请稍后重试');
      return;
    }
    
    const data = await res.json();
    if (data.success) {
      loadAssets(assetCurrentPage);
      loadStats();
    } else {
      alert(data.error || '删除失败');
    }
  } catch (err) {
    alert('网络异常，请检查网络连接');
  }
}

async function exportAssets() {
  try {
    const res = await fetch(`${API_BASE}/assets/export/all`);
    
    if (res.status === 401) {
      alert('登录已过期，请重新登录', true);
      return;
    }
    if (res.status === 403) {
      alert('您没有权限进行此操作');
      return;
    }
    if (res.status >= 500) {
      alert('服务器异常，请稍后重试');
      return;
    }
    
    const data = await res.json();
    if (data.success) {
      const blob = new Blob([JSON.stringify(data.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `assets-export-${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      alert(data.error || '导出失败');
    }
  } catch (err) {
    alert('网络异常，请检查网络连接');
  }
}
