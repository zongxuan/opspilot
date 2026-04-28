// ============================================
// ASSET API & UI
// ============================================

const API_BASE = '/api';

let assetCurrentPage = 1;

async function loadMeta() {
  try {
    const res = await fetch(`${API_BASE}/assets/meta`);
    const data = await res.json();
    if (data.success) {
      const { categories, statuses } = data.data;
      
      const categorySelect = document.getElementById('formCategory');
      categorySelect.innerHTML = categories.map(c => 
        `<option value="${c.id}">${c.name}</option>`
      ).join('');
      
      const filterCategory = document.getElementById('filterCategory');
      filterCategory.innerHTML = '<option value="">全部分类</option>' + 
        categories.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
      
      const filterStatus = document.getElementById('filterStatus');
      filterStatus.innerHTML = '<option value="">全部状态</option>' + 
        statuses.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
    }
  } catch (err) {
    console.error('Failed to load meta:', err);
  }
}

async function loadStats() {
  try {
    const res = await fetch(`${API_BASE}/assets/meta/stats`);
    const data = await res.json();
    if (data.success) {
      document.getElementById('statOnline').textContent = data.data.online || 0;
      document.getElementById('statOffline').textContent = data.data.offline || 0;
      document.getElementById('statMaintenance').textContent = data.data.maintenance || 0;
      document.getElementById('statTotal').textContent = data.data.total || 0;
    }
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

async function loadAssets(page = 1) {
  const container = document.getElementById('assetTable');
  container.innerHTML = '<div style="padding:60px;text-align:center;color:var(--text-muted)">加载中...</div>';
  
  try {
    const keyword = document.getElementById('assetSearchInput').value;
    const category = document.getElementById('filterCategory').value;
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
      assetCurrentPage = page;
      renderAssetTable(data.data.assets);
      renderPagination(data.data.pagination);
    }
  } catch (err) {
    container.innerHTML = `<div style="padding:60px;text-align:center;color:var(--danger)">加载失败: ${err.message}</div>`;
  }
}

function renderAssetTable(assets) {
  const container = document.getElementById('assetTable');

  if (!assets || assets.length === 0) {
    container.innerHTML = '<div style="padding:60px;text-align:center;color:var(--text-muted)">暂无数据</div>';
    return;
  }

  const rows = assets.map(a => {
    const cat = parseInt(a.category_id);
    // 服务器类: 物理服务器/云服务器/虚拟机/终端设备
    const isServer = [1, 2, 3, 17].includes(cat);
    const isNetwork = [4, 5].includes(cat);
    const isCdn = cat === 6;
    const isSecurity = cat === 15;
    const isOs = cat === 10;
    const isDb = cat === 11;
    const isMiddleware = cat === 12;
    const isDomain = cat === 13;
    const isCert = cat === 14;

    return `
    <tr onclick="openEditModal(${a.id})">
      <td style="font-family:var(--font-mono);color:var(--cyan)">${a.asset_code || '-'}</td>
      <td>${a.name || '-'}</td>
      <td><span class="tag tag-category">${a.category_name || '-'}</span></td>
      <td><span class="tag tag-status" style="--tag-color:${a.status_color || '#666'}">${a.status_name || '-'}</span></td>
      <td style="font-family:var(--font-mono)">${a.primary_ip || '-'}</td>
      <td>${isServer ? (a.cpu || '-') : '-'}</td>
      <td>${isServer ? (a.memory ? a.memory + ' GB' : '-') : '-'}</td>
      <td>${isNetwork ? (a.bandwidth ? a.bandwidth + ' Mbps' : '-') : '-'}</td>
      <td>${isCdn ? (a.cdn_bandwidth ? a.cdn_bandwidth + ' Mbps' : '-') : '-'}</td>
      <td>${isSecurity ? (a.throughput ? a.throughput + ' Gbps' : '-') : '-'}</td>
      <td>${isOs ? ([a.os_name, a.os_version].filter(Boolean).join(' ') || '-') : '-'}</td>
      <td>${isDb ? (a.db_type || '-') : '-'}</td>
      <td>${isDb ? (a.db_version || '-') : '-'}</td>
      <td>${isMiddleware ? (a.middleware_type || '-') : '-'}</td>
      <td>${isMiddleware ? (a.middleware_version || '-') : '-'}</td>
      <td>${isDomain ? (a.domain_expr ? new Date(a.domain_expr).toLocaleDateString('zh-CN') : '-') : '-'}</td>
      <td>${isDomain ? (a.dns_provider || '-') : '-'}</td>
      <td>${isCert ? (a.cert_type || '-') : '-'}</td>
      <td>${isCert ? (a.cert_expr ? new Date(a.cert_expr).toLocaleDateString('zh-CN') : '-') : '-'}</td>
      <td>${a.idc_location || '-'}</td>
      <td>${a.assignee || '-'}</td>
      <td style="color:var(--text-muted)">${a.created_at ? new Date(a.created_at).toLocaleDateString('zh-CN') : '-'}</td>
    </tr>`;
  }).join('');

  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>资产编码</th>
          <th>资产名称</th>
          <th>分类</th>
          <th>状态</th>
          <th>主IP</th>
          <th>CPU</th>
          <th>内存</th>
          <th>带宽</th>
          <th>CDN带宽</th>
          <th>吞吐量</th>
          <th>操作系统</th>
          <th>数据库类型</th>
          <th>版本</th>
          <th>中间件类型</th>
          <th>版本</th>
          <th>域名到期</th>
          <th>DNS服务商</th>
          <th>证书类型</th>
          <th>证书到期</th>
          <th>机房</th>
          <th>负责人</th>
          <th>创建时间</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderPagination(pagination) {
  const container = document.getElementById('assetPagination');
  if (!pagination || pagination.total <= pagination.pageSize) {
    container.innerHTML = '';
    return;
  }
  
  const { page, totalPages } = pagination;
  let html = '';
  
  if (page > 1) {
    html += `<button class="btn btn-sm" onclick="changePage(-1)">上一页</button>`;
  }
  
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 2 && i <= page + 2)) {
      html += `<button class="btn btn-sm ${i === page ? 'btn-primary' : ''}" onclick="loadAssets(${i})">${i}</button>`;
    } else if (i === page - 3 || i === page + 3) {
      html += `<span style="padding:0 8px">...</span>`;
    }
  }
  
  if (page < totalPages) {
    html += `<button class="btn btn-sm" onclick="changePage(1)">下一页</button>`;
  }
  
  container.innerHTML = html;
}

function changePage(delta) {
  loadAssets(assetCurrentPage + delta);
}

function handleAssetSearch(event) {
  if (event.key === 'Enter') {
    loadAssets(1);
  }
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
    11: 'sec-database',   // 数据库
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
  }
}

function openCreateModal() {
  document.getElementById('modalTitle').textContent = '新增资产';
  document.getElementById('assetForm').reset();
  document.getElementById('formId').value = '';
  toggleFormSections(1);
  document.getElementById('formAssetCode').readOnly = false;
  document.getElementById('assetModal').style.display = 'flex';
}

async function openEditModal(id) {
  try {
    const res = await fetch(`${API_BASE}/assets/${id}`);
    const data = await res.json();
    if (data.success) {
      const a = data.data;
      document.getElementById('modalTitle').textContent = '编辑资产';
      document.getElementById('formId').value = a.id;
      document.getElementById('formAssetCode').value = a.asset_code || '';
      document.getElementById('formAssetCode').readOnly = true;
      document.getElementById('formName').value = a.name || '';
      document.getElementById('formCategory').value = a.category_id || 1;
      document.getElementById('formStatus').value = a.status_id || 1;
      
      // Switch to the appropriate form section
      toggleFormSections(a.category_id);
      
      // Common fields
      document.getElementById('formHostname').value = a.hostname || '';
      document.getElementById('formPrimaryIp').value = a.primary_ip || '';
      document.getElementById('formServerRole').value = a.server_role || '';
      document.getElementById('formEnvironment').value = a.environment || '';
      
      // Physical server fields (category 1)
      document.getElementById('formPhysicalModel').value = a.model || '';
      document.getElementById('formPhysicalManufacturer').value = a.manufacturer || '';
      document.getElementById('formPhysicalSerialNumber').value = a.serial_number || '';
      document.getElementById('formCpuModel').value = a.cpu_model || '';
      document.getElementById('formCpu').value = a.cpu || '';
      document.getElementById('formMemory').value = a.memory || '';
      document.getElementById('formDiskInfo').value = a.disk_info || '';
      document.getElementById('formGpuInfo').value = a.gpu_info || '';
      document.getElementById('formPowerSupply').value = a.power_supply || '';
      document.getElementById('formPhysicalCabinetLocation').value = a.cabinet_location || '';
      document.getElementById('formPhysicalIdcLocation').value = a.idc_location || '';
      document.getElementById('formPhysicalManagementIp').value = a.management_ip || '';
      document.getElementById('formPhysicalManagementInterface').value = a.management_interface || '';
      document.getElementById('formPhysicalManagementUrl').value = a.management_url || '';
      
      // Cloud server fields (category 2, 5, 6, 7, 9)
      document.getElementById('formCloudProvider').value = a.cloud_provider || 'Aliyun';
      document.getElementById('formRegionId').value = a.region_id || '';
      document.getElementById('formZoneId').value = a.zone_id || '';
      document.getElementById('formInstanceId').value = a.instance_id || '';
      document.getElementById('formInstanceType').value = a.instance_type || '';
      document.getElementById('formOsName').value = a.os_name || '';
      document.getElementById('formImageId').value = a.image_id || '';
      document.getElementById('formVpcId').value = a.vpc_id || '';
      document.getElementById('formVswitchId').value = a.vswitch_id || '';
      document.getElementById('formPrivateIp').value = a.private_ip || '';
      document.getElementById('formPublicIp').value = a.public_ip || '';
      document.getElementById('formBandwidth').value = a.bandwidth || '';
      document.getElementById('formInternetChargeType').value = a.internet_charge_type || 'PayByTraffic';
      document.getElementById('formInstanceChargeType').value = a.instance_charge_type || 'PostPaid';
      document.getElementById('formNetworkType').value = a.network_type || 'vpc';
      document.getElementById('formSecurityGroups').value = a.security_groups || '';
      if (a.creation_time) document.getElementById('formCreationTime').value = a.creation_time.replace('Z', '').slice(0, 16);
      if (a.expired_time) document.getElementById('formExpiredTime').value = a.expired_time.replace('Z', '').slice(0, 16);
      
      // Virtual machine fields (category 3)
      document.getElementById('formHostServer').value = a.host_server || '';
      document.getElementById('formVirtualPlatform').value = a.virtual_platform || '';
      document.getElementById('formVmSpec').value = a.vm_spec || '';
      document.getElementById('formSystemDisk').value = a.system_disk || '';
      document.getElementById('formDataDisk').value = a.data_disk || '';
      document.getElementById('formHostIp').value = a.host_ip || '';
      document.getElementById('formResourcePool').value = a.resource_pool || '';
      
      // Network device fields (category 4)
      document.getElementById('formNetworkDeviceType').value = a.network_device_type || '';
      document.getElementById('formNetworkModel').value = a.model || '';
      document.getElementById('formNetworkManufacturer').value = a.manufacturer || '';
      document.getElementById('formNetworkSerialNumber').value = a.serial_number || '';
      document.getElementById('formNetworkPortCount').value = a.port_count || '';
      document.getElementById('formNetworkBandwidth').value = a.bandwidth || '';
      document.getElementById('formNetworkFirmwareVersion').value = a.firmware_version || '';
      document.getElementById('formNetworkManagementVlan').value = a.management_vlan || '';
      document.getElementById('formNetworkManagementIp').value = a.management_ip || '';
      document.getElementById('formNetworkManagementUrl').value = a.management_url || '';
      document.getElementById('formNetworkIdcLocation').value = a.idc_location || '';
      document.getElementById('formNetworkCabinetLocation').value = a.cabinet_location || '';
      document.getElementById('formNetworkPowerInfo').value = a.power_info || '';
      
      // Load balancer fields (category 5)
      document.getElementById('formLbType').value = a.lb_type || '';
      document.getElementById('formLbSpec').value = a.lb_spec || '';
      document.getElementById('formLbProtocol').value = a.lb_protocol || '';
      document.getElementById('formPort').value = a.port || '';
      document.getElementById('formBackendPort').value = a.backend_port || '';
      document.getElementById('formBackendServers').value = a.backend_servers || '';
      
      // Storage device fields (category 8)
      document.getElementById('formStorageDeviceType').value = a.storage_type || '';
      document.getElementById('formStorageModel').value = a.model || '';
      document.getElementById('formStorageManufacturer').value = a.manufacturer || '';
      document.getElementById('formStorageSerialNumber').value = a.serial_number || '';
      document.getElementById('formStorageTotalCapacity').value = a.total_capacity || '';
      document.getElementById('formStorageUsedCapacity').value = a.used_capacity || '';
      document.getElementById('formStorageRaidConfig').value = a.raid_config || '';
      document.getElementById('formStorageDiskType').value = a.disk_type || '';
      document.getElementById('formStorageManagementIp').value = a.management_ip || '';
      document.getElementById('formStorageManagementUrl').value = a.management_url || '';
      document.getElementById('formStorageIdcLocation').value = a.idc_location || '';
      document.getElementById('formStorageCabinetLocation').value = a.cabinet_location || '';
      
      // Security device fields (category 15)
      document.getElementById('formSecurityDeviceType').value = a.security_type || '';
      document.getElementById('formSecurityModel').value = a.model || '';
      document.getElementById('formSecurityManufacturer').value = a.manufacturer || '';
      document.getElementById('formSecuritySerialNumber').value = a.serial_number || '';
      document.getElementById('formSecurityThroughput').value = a.throughput || '';
      document.getElementById('formSecurityManagementIp').value = a.management_ip || '';
      document.getElementById('formSecurityManagementUrl').value = a.management_url || '';
      document.getElementById('formSecurityIdcLocation').value = a.idc_location || '';
      document.getElementById('formSecurityCabinetLocation').value = a.cabinet_location || '';
      
      // Facility fields (category 16)
      document.getElementById('formFacilityTypeSelect').value = a.facility_type || '';
      document.getElementById('formFacilityModel').value = a.model || '';
      document.getElementById('formFacilityManufacturer').value = a.manufacturer || '';
      document.getElementById('formFacilitySerialNumber').value = a.serial_number || '';
      document.getElementById('formFacilityPowerCapacity').value = a.power_capacity || '';
      document.getElementById('formFacilityManagementIp').value = a.management_ip || '';
      document.getElementById('formFacilityIdcLocation').value = a.idc_location || '';
      document.getElementById('formFacilityInstallLocation').value = a.install_location || '';
      
      // Terminal fields (category 17)
      document.getElementById('formTerminalDeviceType').value = a.terminal_type || '';
      document.getElementById('formTerminalModel').value = a.model || '';
      document.getElementById('formTerminalManufacturer').value = a.manufacturer || '';
      document.getElementById('formTerminalSerialNumber').value = a.serial_number || '';
      document.getElementById('formTerminalCpuModel').value = a.cpu_model || '';
      document.getElementById('formTerminalMemory').value = a.memory || '';
      document.getElementById('formTerminalDiskInfo').value = a.disk_info || '';
      document.getElementById('formTerminalMacAddress').value = a.mac_address || '';
      document.getElementById('formTerminalAssignee').value = a.assignee || '';
      document.getElementById('formTerminalDepartment').value = a.department || '';
      document.getElementById('formTerminalLocation').value = a.location || '';
      
      // Software fields (category 10, 11, 12)
      document.getElementById('formSoftwareType').value = a.software_type || '';
      document.getElementById('formSoftwareName').value = a.software_name || '';
      document.getElementById('formSoftwareVersion').value = a.software_version || '';
      document.getElementById('formLicenseType').value = a.license_type || '';
      document.getElementById('formLicenseCount').value = a.license_count || '';
      document.getElementById('formUsedCount').value = a.used_count || '';
      document.getElementById('formExpiryDate').value = a.expiry_date || '';
      
      // Database fields (category 11)
      document.getElementById('formDbType').value = a.db_type || '';
      document.getElementById('formDbName').value = a.db_name || '';
      document.getElementById('formDbHost').value = a.db_host || '';
      document.getElementById('formDbPort').value = a.db_port || '';
      document.getElementById('formDbCharset').value = a.db_charset || '';
      document.getElementById('formDbMaxConnections').value = a.db_max_connections || '';
      document.getElementById('formDbDataSize').value = a.db_data_size || '';
      document.getElementById('formDbBackup').value = a.db_backup || '';
      document.getElementById('formDbHa').value = a.db_ha || '';
      document.getElementById('formDbDeploy').value = a.db_deploy || '';
      
      // Middleware fields (category 12)
      document.getElementById('formMiddlewareType').value = a.middleware_type || '';
      document.getElementById('formMiddlewareName').value = a.middleware_name || '';
      document.getElementById('formMiddlewareHost').value = a.middleware_host || '';
      document.getElementById('formMiddlewarePort').value = a.middleware_port || '';
      document.getElementById('formMiddlewareNodes').value = a.middleware_nodes || '';
      document.getElementById('formMiddlewareDeploy').value = a.middleware_deploy || '';
      
      // Domain fields (category 13)
      document.getElementById('formDomainName').value = a.domain_name || '';
      document.getElementById('formDomainType').value = a.domain_type || '';
      document.getElementById('formDomainRegistrar').value = a.domain_registrar || '';
      document.getElementById('formDomainRegDate').value = a.domain_reg_date || '';
      document.getElementById('formDomainExpiryDate').value = a.domain_expiry_date || '';
      document.getElementById('formDomainRenewStatus').value = a.domain_renew_status || '';
      document.getElementById('formDnsProvider').value = a.dns_provider || '';
      document.getElementById('formDomainRecords').value = a.domain_records || '';
      document.getElementById('formDomainIcp').value = a.domain_icp || '';
      document.getElementById('formDomainCert').value = a.domain_cert || '';
      
      // SSL Cert fields (category 14)
      document.getElementById('formCertDomain').value = a.cert_domain || '';
      document.getElementById('formCertType').value = a.cert_type || '';
      document.getElementById('formCertBrand').value = a.cert_brand || '';
      document.getElementById('formCertFormat').value = a.cert_format || '';
      document.getElementById('formCertIssueDate').value = a.cert_issue_date || '';
      document.getElementById('formCertExpireDate').value = a.cert_expire_date || '';
      document.getElementById('formCertRenewStatus').value = a.cert_renew_status || '';
      document.getElementById('formCertFile').value = a.cert_file || '';
      document.getElementById('formCertKeyFile').value = a.cert_key_file || '';
      document.getElementById('formCertChainFile').value = a.cert_chain_file || '';
      document.getElementById('formCertDomains').value = a.cert_domains || '';
      document.getElementById('formCertService').value = a.cert_service || '';
      
      // CDN fields (category 6)
      document.getElementById('formCdnProvider').value = a.cdn_provider || '';
      document.getElementById('formCdnDomain').value = a.cdn_domain || '';
      document.getElementById('formCdnType').value = a.cdn_type || '';
      document.getElementById('formOriginHost').value = a.origin_host || '';
      document.getElementById('formOriginType').value = a.origin_type || '';
      document.getElementById('formOriginProtocol').value = a.origin_protocol || '';
      document.getElementById('formCdnPort').value = a.cdn_port || '';
      document.getElementById('formCdnBandwidth').value = a.cdn_bandwidth || '';
      document.getElementById('formCdnChargeType').value = a.cdn_charge_type || '';
      document.getElementById('formCdnCert').value = a.cdn_cert || '';
      document.getElementById('formCdnCacheRule').value = a.cdn_cache_rule || '';
      
      // DNS fields (category 7)
      document.getElementById('formDnsProvider').value = a.dns_provider || '';
      document.getElementById('formDomain').value = a.domain || '';
      document.getElementById('formDnsType').value = a.dns_type || '';
      document.getElementById('formDnsValue').value = a.dns_value || '';
      document.getElementById('formDnsHost').value = a.dns_host || '';
      document.getElementById('formDnsTtl').value = a.dns_ttl || '';
      document.getElementById('formDnsPriority').value = a.dns_priority || '';
      document.getElementById('formDnsLine').value = a.dns_line || '';
      document.getElementById('formDnsStatus').value = a.dns_status || '';
      
      // OSS fields (category 9)
      document.getElementById('formOssProvider').value = a.oss_provider || '';
      document.getElementById('formBucketName').value = a.bucket_name || '';
      document.getElementById('formOssRegion').value = a.oss_region || '';
      document.getElementById('formOssEndpoint').value = a.oss_endpoint || '';
      document.getElementById('formOssStorageType').value = a.oss_storage_type || '';
      document.getElementById('formOssAcl').value = a.oss_acl || '';
      document.getElementById('formOssCapacity').value = a.oss_capacity || '';
      document.getElementById('formOssUsed').value = a.oss_used || '';
      document.getElementById('formOssTraffic').value = a.oss_traffic || '';
      document.getElementById('formOssCdnEnabled').value = a.oss_cdn_enabled || '';
      document.getElementById('formOssStaticWebsite').value = a.oss_static_website || '';
      document.getElementById('formOssCors').value = a.oss_cors || '';
      document.getElementById('formOssAccessKey').value = a.oss_access_key || '';
      
      // Financial fields
      document.getElementById('formPurchaseDate').value = a.purchase_date || '';
      document.getElementById('formWarrantyExpiry').value = a.warranty_expiry || '';
      document.getElementById('formPurchasePrice').value = a.purchase_price || '';
      document.getElementById('formSupplier').value = a.supplier || '';
      document.getElementById('formSupplierContact').value = a.supplier_contact || '';
      document.getElementById('formAssignee').value = a.assignee || '';
      document.getElementById('formAssigneeContact').value = a.assignee_contact || '';
      document.getElementById('formRemarks').value = a.remarks || '';
      
      document.getElementById('assetModal').style.display = 'flex';
    }
  } catch (err) {
    alert('加载失败: ' + err.message);
  }
}

function closeModal() {
  document.getElementById('assetModal').style.display = 'none';
}

async function handleAssetSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('formId').value;
  const method = id ? 'PUT' : 'POST';
  const url = id ? `${API_BASE}/assets/${id}` : `${API_BASE}/assets`;
  const categoryId = parseInt(document.getElementById('formCategory').value) || 1;
  
  // Helper to get field value or null
  const f = (id) => {
    const el = document.getElementById(id);
    return el ? (el.value || null) : null;
  };
  const n = (id) => {
    const el = document.getElementById(id);
    return el ? (parseFloat(el.value) || 0) : 0;
  };
  
  // Build body with all fields based on category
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
    
    // Financial & Personnel
    purchase_date: f('formPurchaseDate') || null,
    warranty_expiry: f('formWarrantyExpiry') || null,
    purchase_price: n('formPurchasePrice'),
    supplier: f('formSupplier'),
    supplier_contact: f('formSupplierContact'),
    assignee: f('formAssignee'),
    assignee_contact: f('formAssigneeContact'),
    remarks: f('formRemarks'),
    
    // Physical server (category 1)
    model: f('formPhysicalModel'),
    manufacturer: f('formPhysicalManufacturer'),
    serial_number: f('formPhysicalSerialNumber'),
    cpu_model: f('formCpuModel'),
    cpu: n('formCpu'),
    memory: n('formMemory'),
    disk_info: f('formDiskInfo'),
    gpu_info: f('formGpuInfo'),
    power_supply: n('formPowerSupply'),
    cabinet_location: f('formPhysicalCabinetLocation'),
    idc_location: f('formPhysicalIdcLocation'),
    management_ip: f('formPhysicalManagementIp'),
    management_interface: f('formPhysicalManagementInterface'),
    management_url: f('formPhysicalManagementUrl'),
    
    // Cloud server (category 2)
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
    internet_charge_type: f('formInternetChargeType'),
    instance_charge_type: f('formInstanceChargeType'),
    network_type: f('formNetworkType'),
    security_groups: f('formSecurityGroups'),
    creation_time: f('formCreationTime') ? f('formCreationTime') + ':00Z' : null,
    expired_time: f('formExpiredTime') ? f('formExpiredTime') + ':00Z' : null,
    
    // Virtual machine (category 3)
    host_server: f('formHostServer'),
    virtual_platform: f('formVirtualPlatform'),
    vm_spec: f('formVmSpec'),
    system_disk: n('formSystemDisk'),
    data_disk: n('formDataDisk'),
    host_ip: f('formHostIp'),
    resource_pool: f('formResourcePool'),
    
    // Network device (category 4)
    model: f('formNetworkModel'),
    manufacturer: f('formNetworkManufacturer'),
    serial_number: f('formNetworkSerialNumber'),
    network_device_type: f('formNetworkDeviceType'),
    port_count: f('formNetworkPortCount'),
    bandwidth: n('formNetworkBandwidth'),
    firmware_version: f('formNetworkFirmwareVersion'),
    management_vlan: f('formNetworkManagementVlan'),
    management_ip: f('formNetworkManagementIp'),
    management_url: f('formNetworkManagementUrl'),
    idc_location: f('formNetworkIdcLocation'),
    cabinet_location: f('formNetworkCabinetLocation'),
    power_info: f('formNetworkPowerInfo'),
    
    // Load balancer (category 5)
    lb_type: f('formLbType'),
    lb_spec: f('formLbSpec'),
    lb_protocol: f('formLbProtocol'),
    port: n('formPort'),
    backend_port: n('formBackendPort'),
    backend_servers: f('formBackendServers'),
    
    // CDN (category 6)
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
    
    // DNS (category 7)
    dns_provider: f('formDnsProvider'),
    domain: f('formDomain'),
    dns_type: f('formDnsType'),
    dns_value: f('formDnsValue'),
    dns_host: f('formDnsHost'),
    dns_ttl: f('formDnsTtl'),
    dns_priority: f('formDnsPriority'),
    dns_line: f('formDnsLine'),
    dns_status: f('formDnsStatus'),
    
    // Object Storage (category 9)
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
    oss_access_key: f('formOssAccessKey'),
    
    // Storage device (category 8)
    model: f('formStorageModel'),
    manufacturer: f('formStorageManufacturer'),
    serial_number: f('formStorageSerialNumber'),
    storage_type: f('formStorageDeviceType'),
    total_capacity: n('formStorageTotalCapacity'),
    used_capacity: n('formStorageUsedCapacity'),
    raid_config: f('formStorageRaidConfig'),
    disk_type: f('formStorageDiskType'),
    management_ip: f('formStorageManagementIp'),
    management_url: f('formStorageManagementUrl'),
    idc_location: f('formStorageIdcLocation'),
    cabinet_location: f('formStorageCabinetLocation'),
    
    // Security device (category 15)
    model: f('formSecurityModel'),
    manufacturer: f('formSecurityManufacturer'),
    serial_number: f('formSecuritySerialNumber'),
    security_type: f('formSecurityDeviceType'),
    throughput: n('formSecurityThroughput'),
    management_ip: f('formSecurityManagementIp'),
    management_url: f('formSecurityManagementUrl'),
    idc_location: f('formSecurityIdcLocation'),
    cabinet_location: f('formSecurityCabinetLocation'),
    
    // Facility (category 16)
    model: f('formFacilityModel'),
    manufacturer: f('formFacilityManufacturer'),
    serial_number: f('formFacilitySerialNumber'),
    facility_type: f('formFacilityTypeSelect'),
    power_capacity: n('formFacilityPowerCapacity'),
    management_ip: f('formFacilityManagementIp'),
    idc_location: f('formFacilityIdcLocation'),
    install_location: f('formFacilityInstallLocation'),
    
    // Terminal (category 17)
    model: f('formTerminalModel'),
    manufacturer: f('formTerminalManufacturer'),
    serial_number: f('formTerminalSerialNumber'),
    terminal_type: f('formTerminalDeviceType'),
    cpu_model: f('formTerminalCpuModel'),
    memory: n('formTerminalMemory'),
    disk_info: f('formTerminalDiskInfo'),
    mac_address: f('formTerminalMacAddress'),
    assignee: f('formTerminalAssignee'),
    department: f('formTerminalDepartment'),
    location: f('formTerminalLocation'),
    
    // Software (category 10, 11, 12)
    software_type: f('formSoftwareType'),
    software_name: f('formSoftwareName'),
    software_version: f('formSoftwareVersion'),
    license_type: f('formLicenseType'),
    license_count: n('formLicenseCount'),
    used_count: n('formUsedCount'),
    expiry_date: f('formExpiryDate'),
    
    // Database (category 11)
    db_type: f('formDbType'),
    db_name: f('formDbName'),
    db_host: f('formDbHost'),
    db_port: f('formDbPort'),
    db_charset: f('formDbCharset'),
    db_max_connections: f('formDbMaxConnections'),
    db_data_size: f('formDbDataSize'),
    db_backup: f('formDbBackup'),
    db_ha: f('formDbHa'),
    db_deploy: f('formDbDeploy'),
    
    // Middleware (category 12)
    middleware_type: f('formMiddlewareType'),
    middleware_name: f('formMiddlewareName'),
    middleware_host: f('formMiddlewareHost'),
    middleware_port: f('formMiddlewarePort'),
    middleware_nodes: f('formMiddlewareNodes'),
    middleware_deploy: f('formMiddlewareDeploy'),
    
    // Domain (category 13)
    domain_name: f('formDomainName'),
    domain_type: f('formDomainType'),
    domain_registrar: f('formDomainRegistrar'),
    domain_reg_date: f('formDomainRegDate'),
    domain_expiry_date: f('formDomainExpiryDate'),
    domain_renew_status: f('formDomainRenewStatus'),
    dns_provider: f('formDnsProvider'),
    domain_records: f('formDomainRecords'),
    domain_icp: f('formDomainIcp'),
    domain_cert: f('formDomainCert'),
    
    // SSL Cert (category 14)
    cert_domain: f('formCertDomain'),
    cert_type: f('formCertType'),
    cert_brand: f('formCertBrand'),
    cert_format: f('formCertFormat'),
    cert_issue_date: f('formCertIssueDate'),
    cert_expire_date: f('formCertExpireDate'),
    cert_renew_status: f('formCertRenewStatus'),
    cert_file: f('formCertFile'),
    cert_key_file: f('formCertKeyFile'),
    cert_chain_file: f('formCertChainFile'),
    cert_domains: f('formCertDomains'),
    cert_service: f('formCertService'),
  };
  
  try {
    const res = await fetchWithCsrf(url, {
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
  if (!confirm(`确认删除资产 ${code}?`)) return;
  try {
    const res = await fetchWithCsrf(`${API_BASE}/assets/${id}`, { method: 'DELETE' });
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
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_BASE}/assets/export?format=csv`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error('导出失败');
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `assets-${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    alert('导出失败: ' + err.message);
  }
}

function showImportDialog() {
  const html = `<div style="position:fixed;top:0;left:0;right:0;bottom:0;z-index:300;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center">
    <div style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:16px;width:560px;padding:24px">
      <h3 style="font-size:16px;font-weight:600;margin-bottom:16px">批量导入资产</h3>
      <textarea id="import-json" rows="10" placeholder='[{"name":"服务器1","category":"physical","status":"active","primary_ip":"192.168.1.1"}]'
        style="width:100%;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:8px;padding:10px;color:var(--text-primary);font-size:13px;resize:vertical;font-family:monospace"></textarea>
      <div style="margin-top:8px;font-size:12px;color:var(--text-muted)">支持JSON数组格式，每条包含 name, category, status 等字段</div>
      <div style="display:flex;gap:12px;justify-content:flex-end;margin-top:16px">
        <button class="btn btn-secondary" onclick="document.getElementById('import-modal-wrap').remove()">取消</button>
        <button class="btn btn-primary" onclick="doImport()">导入</button>
      </div>
    </div>
  </div>`;
  const wrap = document.createElement('div');
  wrap.id = 'import-modal-wrap';
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
}

async function doImport() {
  const json = document.getElementById('import-json').value.trim();
  if (!json) { alert('请输入导入数据'); return; }
  let assets;
  try { assets = JSON.parse(json); } catch(e) { alert('JSON格式错误: ' + e.message); return; }
  if (!Array.isArray(assets)) { alert('数据必须是JSON数组'); return; }
  const token = localStorage.getItem('token');
  const btn = document.querySelector('#import-modal-wrap .btn-primary');
  btn.disabled = true; btn.textContent = '导入中...';
  try {
    const res = await fetch(`${API_BASE}/assets/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ assets })
    });
    const data = await res.json();
    const errMsg = data.errors && data.errors.length ? `，失败 ${data.errors.length} 条` : '';
    alert(`导入完成: ${data.imported || 0} 条成功${errMsg}`);
    if (data.imported > 0) loadAssets(1);
    document.getElementById('import-modal-wrap').remove();
  } catch (e) {
    alert('导入失败: ' + e.message);
    btn.disabled = false; btn.textContent = '导入';
  }
}
