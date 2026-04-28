    // ============================================
    // DATA MOCK
    // ============================================
    const servers = [
      { name: 'web-prod-01', ip: '192.168.1.10', status: 'online', cpu: 45, mem: 62, disk: 38, os: 'CentOS 7.9', region: '华北' },
      { name: 'web-prod-02', ip: '192.168.1.11', status: 'online', cpu: 38, mem: 55, disk: 42, os: 'CentOS 7.9', region: '华北' },
      { name: 'web-prod-03', ip: '192.168.1.12', status: 'warning', cpu: 78, mem: 85, disk: 67, os: 'Ubuntu 22.04', region: '华北' },
      { name: 'api-prod-01', ip: '192.168.1.20', status: 'online', cpu: 32, mem: 48, disk: 29, os: 'Ubuntu 22.04', region: '华东' },
      { name: 'api-prod-02', ip: '192.168.1.21', status: 'online', cpu: 41, mem: 52, disk: 35, os: 'Ubuntu 22.04', region: '华东' },
      { name: 'db-master-01', ip: '192.168.1.30', status: 'online', cpu: 55, mem: 72, disk: 81, os: 'Debian 11', region: '华南' },
      { name: 'db-slave-01', ip: '192.168.1.31', status: 'online', cpu: 28, mem: 45, disk: 62, os: 'Debian 11', region: '华南' },
      { name: 'cache-prod-01', ip: '192.168.1.40', status: 'online', cpu: 22, mem: 88, disk: 15, os: 'CentOS 7.9', region: '华南' },
      { name: 'cache-prod-02', ip: '192.168.1.41', status: 'offline', cpu: 0, mem: 0, disk: 0, os: 'CentOS 7.9', region: '华南' },
      { name: 'job-prod-01', ip: '192.168.1.50', status: 'online', cpu: 18, mem: 35, disk: 22, os: 'Ubuntu 22.04', region: '华北' },
    ];
    
    const alerts = [
      { time: '11:38:42', level: 'critical', title: 'CPU使用率超过90%', host: 'web-prod-03', status: '触发中' },
      { time: '11:35:18', level: 'warning', title: '内存使用率超过80%', host: 'cache-prod-01', status: '触发中' },
      { time: '11:30:05', level: 'warning', title: '磁盘空间不足', host: 'db-master-01', status: '已确认' },
      { time: '11:25:33', level: 'info', title: '系统重启完成', host: 'api-prod-01', status: '已恢复' },
      { time: '11:20:11', level: 'critical', title: '服务不可用', host: 'cache-prod-02', status: '触发中' },
    ];
    
    const jobs = [
      { name: '批量重启服务', type: 'shell', execCount: 156, lastExec: '2026-04-03 10:30', icon: 'terminal' },
      { name: '日志清理剧本', type: 'ansible', execCount: 89, lastExec: '2026-04-03 09:15', icon: 'file' },
      { name: '证书更新任务', type: 'shell', execCount: 34, lastExec: '2026-04-02 23:00', icon: 'shield' },
      { name: '配置同步剧本', type: 'ansible', execCount: 267, lastExec: '2026-04-03 11:00', icon: 'sync' },
    ];
    
    const logs = [
      { time: '11:40:15', level: 'error', content: 'Connection timeout to database at 192.168.1.30:3306', source: 'order-service' },
      { time: '11:39:58', level: 'warn', content: 'Memory usage exceeded threshold: 85% on cache-prod-01', source: 'monitor-agent' },
      { time: '11:38:22', level: 'info', content: 'User login successful: user_id=admin, ip=10.0.0.1', source: 'auth-service' },
      { time: '11:37:45', level: 'debug', content: 'Cache hit rate: 94.5%, miss count: 1,247', source: 'cache-prod-01' },
      { time: '11:36:30', level: 'error', content: 'SSL handshake failed with client 192.168.1.100', source: 'gateway-service' },
      { time: '11:35:12', level: 'warn', content: 'Slow query detected: SELECT * FROM orders WHERE... (2.3s)', source: 'db-master-01' },
      { time: '11:34:08', level: 'info', content: 'Deployment completed: user-service v2.3.1', source: 'cicd-runner' },
      { time: '11:32:55', level: 'debug', content: 'GC completed: reclaimed 256MB, pause=45ms', source: 'jvm-monitor' },
    ];
    
    const assets = [
      { id: 'AST-2024-001', name: 'Dell PowerEdge R740', model: '2xXeon Gold 6248/256GB', region: '华北(北京)', status: '在线', date: '2024-03-15' },
      { id: 'AST-2024-002', name: 'Dell PowerEdge R740', model: '2xXeon Gold 6248/256GB', region: '华北(北京)', status: '在线', date: '2024-03-15' },
      { id: 'AST-2024-003', name: 'Huawei FusionServer 2288H', model: '2xXeon Silver 4214/128GB', region: '华东(上海)', status: '在线', date: '2024-05-20' },
      { id: 'AST-2023-015', name: 'Inspur NF5280M5', model: '2xXeon Gold 6230/256GB', region: '华南(广州)', status: '维护中', date: '2023-11-08' },
      { id: 'AST-2024-007', name: 'HP ProLiant DL380 Gen10', model: '2xXeon Platinum 8280/512GB', region: '华北(北京)', status: '在线', date: '2024-06-30' },
    ];
    
    // ============================================
    // CHART DRAWING
    // ============================================
    function drawLineChart(svgId, data, color, fillColor) {
      const svg = document.getElementById(svgId);
      if (!svg) return;
      const width = svg.viewBox.baseVal.width;
      const height = svg.viewBox.baseVal.height;
      const padding = 2;
      const max = Math.max(...data, 100);
      const points = data.map((v, i) => {
        const x = padding + (i / (data.length - 1)) * (width - padding * 2);
        const y = height - padding - (v / max) * (height - padding * 2);
        return `${x},${y}`;
      }).join(' ');
      
      const areaPoints = `${padding},${height - padding} ${points} ${width - padding},${height - padding}`;
      
      svg.innerHTML = `
        <defs>
          <linearGradient id="grad-${svgId}" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" style="stop-color:${fillColor};stop-opacity:0.4"/>
            <stop offset="100%" style="stop-color:${fillColor};stop-opacity:0"/>
          </linearGradient>
        </defs>
        <polygon points="${areaPoints}" fill="url(#grad-${svgId})"/>
        <polyline points="${points}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        ${data.map((v, i) => {
          const x = padding + (i / (data.length - 1)) * (width - padding * 2);
          const y = height - padding - (v / max) * (height - padding * 2);
          return `<circle cx="${x}" cy="${y}" r="3" fill="${color}"/>`;
        }).join('')}
      `;
    }
    
    function generateChartData(base, variance, len = 20) {
      const data = [];
      let current = base;
      for (let i = 0; i < len; i++) {
        current = Math.max(10, Math.min(95, current + (Math.random() - 0.5) * variance));
        data.push(Math.round(current));
      }
      return data;
    }
    
    // ============================================
    // RENDER FUNCTIONS
    // ============================================
    function renderServerTable() {
      const container = document.getElementById('serverTable');
      container.innerHTML = servers.map(s => {
        const cpuClass = s.cpu > 80 ? 'high' : s.cpu > 60 ? 'mid' : 'low';
        const memClass = s.mem > 80 ? 'high' : s.mem > 60 ? 'mid' : 'low';
        const diskClass = s.disk > 80 ? 'high' : s.disk > 60 ? 'mid' : 'low';
        return `
          <div class="table-row">
            <span>${XSS.escape(s.name || '')}</span>
            <span style="font-family:var(--font-mono);color:var(--text-secondary)">${XSS.escape(s.ip || '')}</span>
            <span><span class="status-badge ${s.status}"><span class="dot"></span>${s.status === 'online' ? '在线' : s.status === 'offline' ? '离线' : '告警'}</span></span>
            <span><div class="progress-bar"><div class="fill ${cpuClass}" style="width:${s.cpu}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.cpu}%</span></span>
            <span><div class="progress-bar"><div class="fill ${memClass}" style="width:${s.mem}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.mem}%</span></span>
            <span><div class="progress-bar"><div class="fill ${diskClass}" style="width:${s.disk}%"></div></div><span style="font-size:11px;margin-top:2px;display:block">${s.disk}%</span></span>
            <span class="action-btns">
              <button class="action-btn" title="详情"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button>
              <button class="action-btn" title="终端"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg></button>
            </span>
          </div>
        `;
      }).join('');
    }
    
    function renderAlertList() {
      const container = document.getElementById('alertList');
      container.innerHTML = alerts.map(a => `
        <div class="alert-item">
          <span class="alert-level ${a.level}"></span>
          <div class="alert-content">
            <div class="alert-title">${XSS.escape(a.title || '')}</div>
            <div class="alert-meta">${XSS.escape(a.host || '')}</div>
          </div>
          <span class="alert-time">${a.time}</span>
        </div>
      `).join('');
    }
    
    function renderAlertTable() {
      const container = document.getElementById('alertTable');
      container.innerHTML = alerts.map(a => `
        <div class="table-row">
          <span style="font-family:var(--font-mono);color:var(--text-muted)">${a.time}</span>
          <span><span class="log-level-tag ${a.level}">${a.level.toUpperCase()}</span></span>
          <span>${XSS.escape(a.title || '')}</span>
          <span style="color:var(--text-secondary)">${XSS.escape(a.host || '')}</span>
          <span><span class="status-badge ${a.status === '触发中' ? 'warning' : a.status === '已恢复' ? 'online' : ''}">${a.status}</span></span>
        </div>
      `).join('');
    }
    
    function renderJobList() {
      const container = document.getElementById('jobList');
      container.innerHTML = jobs.map(j => `
        <div class="job-card">
          <div class="job-icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>
          </div>
          <div class="job-info">
            <div class="job-name">${XSS.escape(j.name || '')}</div>
            <div class="job-meta">
              <span>类型: ${XSS.escape(j.type || '')}</span>
              <span>执行 ${j.execCount} 次</span>
              <span>最后: ${j.lastExec}</span>
            </div>
          </div>
          <div class="job-actions">
            <button class="btn btn-secondary">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
              立即执行
            </button>
            <button class="btn btn-secondary">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              定时
            </button>
          </div>
        </div>
      `).join('');
    }
    
    function renderLogList() {
      const container = document.getElementById('logList');
      container.innerHTML = logs.map(l => `
        <div class="log-item">
          <span class="log-time">${XSS.escape(l.time || '')}</span>
          <span class="log-level-tag ${l.level}">${l.level.toUpperCase()}</span>
          <span class="log-content">${XSS.escape(l.content || '')}</span>
          <span class="log-source">${XSS.escape(l.source || '')}</span>
        </div>
      `).join('');
    }
    
    // ============================================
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
          document.getElementById('statExpiring').textContent = s.expiringWarranty;
          document.getElementById('statWithIp').textContent = s.withIp + '/' + s.total;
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
          assetCurrentPage = data.pagination.page;
          assetTotalPages = data.pagination.totalPages;
          updateAssetTableHeader(data.data);
          renderAssetTable(data.data);
          renderPagination(data.pagination);
        } else {
          container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">加载失败: ${data.error}</div>`;
        }
      } catch (err) {
        container.innerHTML = `<div style="padding:40px;text-align:center;color:var(--danger)">请求失败: ${err.message}<br><span style="font-size:12px">请确保后端服务运行在 http://localhost:3000</span></div>`;
      }
    }
    
    function updateAssetTableHeader(assets) {
      const header = document.getElementById('assetTableHeader');
      const hasCloud = assets && assets.some(a => a.cloud_provider);
      if (hasCloud) {
        header.style.gridTemplateColumns = '160px 1.5fr 100px 80px 80px 1fr 1fr 100px 100px 100px';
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
        header.style.gridTemplateColumns = '160px 1.5fr 1.5fr 1fr 1fr 100px 100px 120px 100px';
        header.innerHTML = `
          <span>资产编号</span>
          <span>资产名称</span>
          <span>规格型号</span>
          <span>分类</span>
          <span>状态</span>
          <span>购入日期</span>
          <span>价格</span>
          <span>供应商</span>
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
        const envStyle = envColors[a.environment] || { bg: 'rgba(100,116,139,0.15)', color: '#64748b' };
        const roleStyle = roleColors[a.server_role] || { bg: 'rgba(100,116,139,0.15)', color: '#64748b' };
        const ipColor = a.cloud_provider ? 'var(--cyan)' : 'var(--success)';
        
        return `
        <div class="table-row" style="display:grid;grid-template-columns:140px 120px 1fr 100px 80px 1fr 1fr 100px 100px 80px;align-items:center">
          <span style="font-family:var(--font-mono);color:${a.cloud_provider ? 'var(--cyan)' : 'var(--primary)'};font-size:12px">${a.asset_code}</span>
          <span style="font-family:var(--font-mono);color:var(--text-secondary);font-size:11px" title="${a.hostname || ''}">${a.hostname || '-'}</span>
          <span style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${a.name}">${a.name}</span>
          <span style="font-size:11px"><span style="padding:2px 6px;border-radius:4px;background:${roleStyle.bg};color:${roleStyle.color}">${a.server_role || '-'}</span></span>
          <span style="font-size:11px"><span style="padding:2px 6px;border-radius:4px;background:${envStyle.bg};color:${envStyle.color}">${a.environment === 'production' ? '生产' : a.environment === 'staging' ? '预发' : a.environment === 'development' ? '开发' : a.environment === 'office' ? '办公' : '-'}</span></span>
          <span style="font-family:var(--font-mono);font-size:12px;color:${ipColor}">${a.primary_ip || '-'}</span>
          <span style="font-size:12px;color:var(--text-secondary)" title="${a.os_name || ''}">${a.os_name ? (a.os_name.length > 15 ? a.os_name.substring(0,15)+'...' : a.os_name) : '-'}</span>
          <span style="font-size:12px">${a.category_name || '-'}</span>
          <span><span class="status-badge ${a.status_name === '在线' || a.status_name === '运行中' ? 'online' : a.status_name === '维护中' ? 'warning' : a.status_name === '离线' || a.status_name === '已停止' ? 'offline' : ''}" style="background:${a.status_color ? a.status_color + '20' : ''};color:${a.status_color || ''}">${a.status_name || '-'}</span></span>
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
    
    function toggleFormSections(categoryId) {
      // Hide all form sections first
      const sections = [
        'sec-physical', 'sec-virtual', 'sec-network', 'sec-lb',
        'sec-cloud', 'sec-storage', 'sec-security', 'sec-facility',
        'sec-terminal', 'sec-software'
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
        6: 'sec-cloud',       // CDN (reuse cloud form)
        7: 'sec-cloud',       // DNS (reuse cloud form)
        8: 'sec-storage',     // 存储设备
        9: 'sec-cloud',       // 对象存储 (reuse cloud form)
        10: 'sec-software',   // 操作系统
        11: 'sec-software',   // 数据库
        12: 'sec-software',   // 中间件
        15: 'sec-security',   // 安全设备
        16: 'sec-facility',    // 机房设施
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
      document.getElementById('assetModal').style.display = 'flex';
      
      // Show physical section by default (category 1)
      toggleFormSections(1);
      
      // Make asset_code editable for new assets
      document.getElementById('formAssetCode').readOnly = false;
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
          
          // Physical server fields (category 1, 4, 8, 15, 16, 17)
          document.getElementById('formModel').value = a.model || '';
          document.getElementById('formManufacturer').value = a.manufacturer || '';
          document.getElementById('formSerialNumber').value = a.serial_number || '';
          document.getElementById('formCpuModel').value = a.cpu_model || '';
          document.getElementById('formCpu').value = a.cpu || '';
          document.getElementById('formMemory').value = a.memory || '';
          document.getElementById('formDiskInfo').value = a.disk_info || '';
          document.getElementById('formGpuInfo').value = a.gpu_info || '';
          document.getElementById('formPowerSupply').value = a.power_supply || '';
          document.getElementById('formCabinetLocation').value = a.cabinet_location || '';
          document.getElementById('formIdcLocation').value = a.idc_location || '';
          document.getElementById('formManagementIp').value = a.management_ip || '';
          document.getElementById('formManagementInterface').value = a.management_interface || '';
          document.getElementById('formManagementUrl').value = a.management_url || '';
          
          // Cloud server fields (category 2, 5, 6, 7, 9)
          document.getElementById('formCloudProvider').value = a.cloud_provider || 'Aliyun';
          document.getElementById('formRegionId').value = a.region_id || '';
          document.getElementById('formZoneId').value = a.zone_id || '';
          document.getElementById('formInstanceId').value = a.instance_id || '';
          document.getElementById('formInstanceType').value = a.instance_type || '';
          if (a.cpu) document.getElementById('formCpu').value = a.cpu;
          if (a.memory) document.getElementById('formMemory').value = a.memory;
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
          document.getElementById('formNetworkType').value = a.network_device_type || '';
          document.getElementById('formPortCount').value = a.port_count || '';
          document.getElementById('formFirmwareVersion').value = a.firmware_version || '';
          document.getElementById('formManagementVlan').value = a.management_vlan || '';
          document.getElementById('formPowerInfo').value = a.power_info || '';
          
          // Load balancer fields (category 5)
          document.getElementById('formLbType').value = a.lb_type || '';
          document.getElementById('formLbSpec').value = a.lb_spec || '';
          document.getElementById('formLbProtocol').value = a.lb_protocol || '';
          document.getElementById('formPort').value = a.port || '';
          document.getElementById('formBackendPort').value = a.backend_port || '';
          document.getElementById('formBackendServers').value = a.backend_servers || '';
          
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
      document.getElementById('formAssetCode').readOnly = false;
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
        internet_charge_type: f('formInternetChargeType'),
        instance_charge_type: f('formInstanceChargeType'),
        network_type: f('formNetworkType'),
        security_groups: f('formSecurityGroups'),
        creation_time: f('formCreationTime') ? f('formCreationTime') + ':00Z' : null,
        expired_time: f('formExpiredTime') ? f('formExpiredTime') + ':00Z' : null,
        
        // Virtual machine fields
        host_server: f('formHostServer'),
        virtual_platform: f('formVirtualPlatform'),
        vm_spec: f('formVmSpec'),
        system_disk: n('formSystemDisk'),
        data_disk: n('formDataDisk'),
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
        mac_address: f('formMacAddress'),
        department: f('formDepartment'),
        location: f('formLocation'),
        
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
    
    function drawTopology() {
      const svg = document.getElementById('topologySvg');
      if (!svg) return;
      
      const services = [
        { id: 'gateway', name: 'API网关', x: 400, y: 40, color: '#3b82f6' },
        { id: 'user', name: '用户服务', x: 180, y: 120, color: '#22c55e' },
        { id: 'order', name: '订单服务', x: 400, y: 120, color: '#22c55e' },
        { id: 'pay', name: '支付服务', x: 620, y: 120, color: '#22c55e' },
        { id: 'db', name: 'MySQL', x: 180, y: 220, color: '#a855f7' },
        { id: 'cache', name: 'Redis', x: 400, y: 220, color: '#a855f7' },
        { id: 'mq', name: 'Kafka', x: 620, y: 220, color: '#a855f7' },
      ];
      
      const connections = [
        ['gateway', 'user'], ['gateway', 'order'], ['gateway', 'pay'],
        ['user', 'db'], ['order', 'db'], ['order', 'cache'],
        ['pay', 'mq'], ['order', 'mq']
      ];
      
      const getNode = id => services.find(s => s.id === id);
      
      svg.innerHTML = `
        <defs>
          <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
            <polygon points="0 0, 10 3.5, 0 7" fill="rgba(255,255,255,0.2)"/>
          </marker>
        </defs>
        ${connections.map(([from, to]) => {
          const f = getNode(from), t = getNode(to);
          return `<line x1="${f.x}" y1="${f.y}" x2="${t.x}" y2="${t.y}" stroke="rgba(255,255,255,0.15)" stroke-width="2" marker-end="url(#arrowhead)"/>`;
        }).join('')}
        ${services.map(s => `
          <g transform="translate(${s.x},${s.y})">
            <circle r="32" fill="${s.color}" opacity="0.15"/>
            <circle r="28" fill="${s.color}" opacity="0.3"/>
            <circle r="24" fill="${s.color}"/>
            <text y="5" text-anchor="middle" fill="white" font-size="11" font-weight="600">${XSS.escape(s.name || '')}</text>
          </g>
        `).join('')}
      `;
    }
    
    // ============================================
    // NAVIGATION
    // ============================================
    function navigateTo(page) {
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      
      document.getElementById(`page-${page}`).classList.add('active');
      document.querySelector(`[data-page="${page}"]`).classList.add('active');
      
      // Re-render charts when page becomes visible
      if (page === 'dashboard') {
        renderAlertList();
      } else if (page === 'server') {
        renderServerTable();
      } else if (page === 'app') {
        drawTopology();
        drawLineChart('qpsChart', generateChartData(60, 20), '#3b82f6', '#3b82f6');
        drawLineChart('latencyChart', generateChartData(45, 15), '#f59e0b', '#f59e0b');
        drawLineChart('errorChart', generateChartData(12, 8), '#ef4444', '#ef4444');
      } else if (page === 'alert') {
        renderAlertTable();
      } else if (page === 'job') {
        renderJobList();
      } else if (page === 'log') {
        renderLogList();
      } else if (page === 'asset') {
        loadAssets(1);
        loadStats();
      } else if (page === 'config') {
        // Config page - inject Trello button after DOM ready
        setTimeout(injectTrelloConfigButton, 50);
      }
    }
    
    // Sidebar nav click
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => navigateTo(item.dataset.page));
    });
    
    // Asset tabs
    document.querySelectorAll('.asset-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.asset-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
      });
    });
    
    // Tree items
    document.querySelectorAll('.tree-item').forEach(item => {
      item.addEventListener('click', () => {
        document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
      });
    });
    
    // ============================================
    // INIT & LIVE UPDATE
    // ============================================
    function updateTime() {
      const now = new Date();
      document.getElementById('lastUpdateTime').textContent = 
        now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    
    function init() {
      renderServerTable();
      renderAlertList();
      renderJobList();
      renderLogList();
      renderAlertTable();
      drawTopology();
      loadMeta();
      
      // Initial charts
      drawLineChart('mainChart', generateChartData(50, 25, 30), '#3b82f6', '#3b82f6');
      drawLineChart('qpsChart', generateChartData(60, 20), '#3b82f6', '#3b82f6');
      drawLineChart('latencyChart', generateChartData(45, 15), '#f59e0b', '#f59e0b');
      drawLineChart('errorChart', generateChartData(12, 8), '#ef4444', '#ef4444');
      
      updateTime();
      setInterval(updateTime, 1000);
      
      // Live chart update
      setInterval(() => {
        const cpuData = generateChartData(50, 25, 30);
        const memData = generateChartData(40, 20, 30);
        const netData = generateChartData(30, 25, 30);
        
        // For dashboard we just regenerate
        if (document.getElementById('page-dashboard').classList.contains('active')) {
          drawLineChart('mainChart', cpuData, '#3b82f6', '#3b82f6');
        }
      }, 5000);
    }
    
    init();
