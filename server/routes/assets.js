const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { opsMiddleware } = require('../middleware/auth');
const { maskObject } = require('../lib/sensitive');

function queryAll(sql, params = []) {
  try {
    const stmt = global.db.prepare(sql);
    if (params.length > 0) stmt.bind(params);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  } catch (err) {
    throw err;
  }
}

function queryOne(sql, params = []) {
  const results = queryAll(sql, params);
  return results.length > 0 ? results[0] : null;
}

function runSql(sql, params = []) {
  global.db.run(sql, params);
  return { lastId: global.db.exec("SELECT last_insert_rowid()")[0].values[0][0] };
}

function saveDatabase() {
  const data = global.db.export();
  fs.writeFileSync(path.join(__dirname, '..', 'ops.db'), Buffer.from(data));
}

// ============ 资产列表（支持筛选） ============
router.get('/', (req, res) => {
  try {
    const { 
      category, status, keyword, 
      page = 1, pageSize = 20,
      sortField = 'created_at', sortOrder = 'DESC'
    } = req.query;
    // V-16: cap pageSize at 200
    const cappedPageSize = Math.min(parseInt(pageSize) || 20, 200);

    let where = [];
    let params = [];

    if (category) {
      where.push('a.category_id = ?');
      params.push(parseInt(category));
    }
    if (status) {
      where.push('a.status_id = ?');
      params.push(parseInt(status));
    }
    if (keyword) {
      where.push('(a.name LIKE ? OR a.asset_code LIKE ? OR a.serial_number LIKE ? OR a.hostname LIKE ? OR a.primary_ip LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }

    // 默认过滤已软删除的资产
    where.push('a.deleted_at IS NULL');

    // viewer角色只能看到自己创建的数据
    const role = req.user?.role;
    const username = req.user?.username;
    if (role === 'viewer') {
      where.push("(a.created_by = ? OR a.created_by IS NULL OR a.created_by = '')");
      params.push(username);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const validSortFields = ['created_at', 'asset_code', 'name', 'purchase_date', 'purchase_price', 'primary_ip', 'hostname'];
    const sort = validSortFields.includes(sortField) ? sortField : 'created_at';
    const order = sortOrder === 'ASC' ? 'ASC' : 'DESC';
    const offset = (parseInt(page) - 1) * cappedPageSize;

    const totalResult = queryOne(`SELECT COUNT(*) as total FROM assets a ${whereClause}`, params);
    const total = totalResult ? totalResult.total : 0;
    const totalPages = Math.ceil(total / cappedPageSize);

    const sql = `
      SELECT a.*, 
             c.name as category_name,
             c.type as category_type,
             s.name as status_name,
             s.color as status_color
      FROM assets a
      LEFT JOIN asset_category c ON a.category_id = c.id
      LEFT JOIN asset_status s ON a.status_id = s.id
      ${whereClause}
      ORDER BY a.${sort} ${order}
      LIMIT ${cappedPageSize} OFFSET ${offset}
    `;
    
    const rows = queryAll(sql, params);

    res.json({
      success: true,
      data: rows,
      pagination: {
        page: parseInt(page),
        pageSize: cappedPageSize,
        total,
        totalPages
      }
    });
  } catch (err) {
    console.error('Error fetching assets:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 获取单个资产 ============
router.get('/:id', (req, res) => {
  try {
    const sql = `
      SELECT a.*, 
             c.name as category_name,
             c.type as category_type,
             s.name as status_name,
             s.color as status_color
      FROM assets a
      LEFT JOIN asset_category c ON a.category_id = c.id
      LEFT JOIN asset_status s ON a.status_id = s.id
      WHERE a.id = ?
    `;
    const asset = queryOne(sql, [parseInt(req.params.id)]);
    
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Asset not found' });
    }
    
    res.json({ success: true, data: asset });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 创建资产 ============
router.post('/', opsMiddleware, (req, res) => {
  try {
    const now = new Date().toISOString();
    const d = req.body;

    if (!d.asset_code || !d.name) {
      return res.status(400).json({ success: false, error: 'asset_code and name are required' });
    }

    // Build dynamic INSERT based on provided fields
    const fields = [];
    const placeholders = [];
    const values = [];

    // Get valid columns from assets table to avoid inserting non-existent columns
    const tableInfo = global.db.exec('PRAGMA table_info(assets)');
    const validColumns = new Set((tableInfo[0]?.values || []).map(v => v[1]));

    const addField = (name, value, defaultVal = '') => {
      // Only add if column exists in table schema
      if (!validColumns.has(name)) return;
      fields.push(name);
      placeholders.push('?');
      values.push(value !== undefined ? value : defaultVal);
    };

    // Basic
    addField('asset_code', d.asset_code);
    addField('name', d.name);
    addField('category_id', d.category_id || 1);
    addField('status_id', d.status_id || 1);
    
    // Common
    addField('hostname', d.hostname);
    addField('server_role', d.server_role);
    addField('environment', d.environment);
    addField('business_line', d.business_line);
    addField('primary_ip', d.primary_ip);
    addField('os_name', d.os_name);
    addField('os_type', d.os_type);
    addField('os_version', d.os_version);
    
    // Hardware
    addField('cpu', d.cpu);
    addField('cpu_model', d.cpu_model);
    addField('memory', d.memory);
    addField('disk_info', d.disk_info);
    addField('disk_total', d.disk_total);
    addField('gpu_info', d.gpu_info);
    
    // Physical
    addField('manufacturer', d.manufacturer);
    addField('model', d.model);
    addField('specification', d.specification);
    addField('serial_number', d.serial_number);
    addField('cabinet_location', d.cabinet_location);
    addField('idc_location', d.idc_location);
    addField('management_interface', d.management_interface);
    addField('management_ip', d.management_ip);
    addField('management_url', d.management_url);
    addField('power_supply', d.power_supply);
    addField('pdu_port', d.pdu_port);
    
    // Cloud
    // Only save cloud_provider for actual cloud categories (云服务器/负载均衡/CDN/DNS/OSS)
    if ([2, 5, 6, 7, 9].includes(d.category_id)) {
      addField('cloud_provider', d.cloud_provider);
    } else {
      addField('cloud_provider', null);
    }
    addField('region_id', d.region_id);
    addField('zone_id', d.zone_id);
    addField('instance_id', d.instance_id);
    addField('instance_type', d.instance_type);
    addField('image_id', d.image_id);
    addField('vpc_id', d.vpc_id);
    addField('vswitch_id', d.vswitch_id);
    addField('security_groups', d.security_groups);
    addField('spot_strategy', d.spot_strategy);
    addField('system_disk', d.system_disk);
    addField('data_disks', d.data_disks);
    addField('private_ip', d.private_ip);
    addField('public_ip', d.public_ip);
    addField('bandwidth', d.bandwidth);
    addField('network_type', d.network_type);
    addField('dns_servers', d.dns_servers);
    addField('eip_id', d.eip_id);
    addField('eip_address', d.eip_address);
    addField('creation_time', d.creation_time);
    addField('expired_time', d.expired_time);
    addField('internet_charge_type', d.internet_charge_type);
    addField('instance_charge_type', d.instance_charge_type);

    // Financial
    addField('purchase_date', d.purchase_date);
    addField('warranty_expiry', d.warranty_expiry);
    addField('purchase_price', d.purchase_price);
    addField('supplier', d.supplier);
    addField('supplier_contact', d.supplier_contact);
    addField('contract_no', d.contract_no);
    addField('assignee', d.assignee);
    addField('assignee_contact', d.assignee_contact);
    addField('team', d.team);
    
    // Relations
    addField('domains', d.domains);
    addField('tags', d.tags);
    addField('remarks', d.remarks);
    
    // Network device
    addField('network_device_type', d.network_device_type);
    addField('port_count', d.port_count);
    addField('firmware_version', d.firmware_version);
    addField('management_vlan', d.management_vlan);
    addField('power_info', d.power_info);
    
    // Load balancer
    addField('lb_type', d.lb_type);
    addField('lb_spec', d.lb_spec);
    addField('lb_protocol', d.lb_protocol);
    addField('port', d.port);
    addField('backend_port', d.backend_port);
    addField('backend_servers', d.backend_servers);
    
    // CDN
    addField('cdn_provider', d.cdn_provider);
    addField('cdn_domain', d.cdn_domain);
    addField('cdn_type', d.cdn_type);
    addField('origin_host', d.origin_host);
    addField('origin_type', d.origin_type);
    addField('origin_protocol', d.origin_protocol);
    addField('cdn_port', d.cdn_port);
    addField('cdn_bandwidth', d.cdn_bandwidth);
    addField('cdn_charge_type', d.cdn_charge_type);
    addField('cdn_cert', d.cdn_cert);
    addField('cdn_cache_rule', d.cdn_cache_rule);
    
    // DNS
    addField('dns_provider', d.dns_provider);
    addField('domain', d.domain);
    addField('dns_type', d.dns_type);
    addField('dns_value', d.dns_value);
    addField('dns_host', d.dns_host);
    addField('dns_ttl', d.dns_ttl);
    addField('dns_priority', d.dns_priority);
    addField('dns_line', d.dns_line);
    addField('dns_status', d.dns_status);
    
    // OSS
    addField('oss_provider', d.oss_provider);
    addField('bucket_name', d.bucket_name);
    addField('oss_region', d.oss_region);
    addField('oss_endpoint', d.oss_endpoint);
    addField('oss_storage_type', d.oss_storage_type);
    addField('oss_acl', d.oss_acl);
    addField('oss_capacity', d.oss_capacity);
    addField('oss_used', d.oss_used);
    addField('oss_traffic', d.oss_traffic);
    addField('oss_cdn_enabled', d.oss_cdn_enabled);
    addField('oss_static_website', d.oss_static_website);
    addField('oss_cors', d.oss_cors);
    addField('oss_access_key', d.oss_access_key);
    
    // Storage
    addField('storage_type', d.storage_type);
    addField('total_capacity', d.total_capacity);
    addField('used_capacity', d.used_capacity);
    addField('raid_config', d.raid_config);
    addField('disk_type', d.disk_type);
    
    // Security
    addField('security_type', d.security_type);
    addField('throughput', d.throughput);
    
    // Facility
    addField('facility_type', d.facility_type);
    addField('power_capacity', d.power_capacity);
    addField('install_location', d.install_location);
    
    // Terminal
    addField('terminal_type', d.terminal_type);
    addField('mac_address', d.mac_address);
    addField('terminal_assignee', d.terminal_assignee);
    addField('terminal_department', d.terminal_department);
    addField('terminal_location', d.terminal_location);
    
    // Software
    addField('software_type', d.software_type);
    addField('software_name', d.software_name);
    addField('software_version', d.software_version);
    addField('license_type', d.license_type);
    addField('license_count', d.license_count);
    addField('used_count', d.used_count);
    addField('expiry_date', d.expiry_date);
    
    // Database
    addField('db_type', d.db_type);
    addField('db_version', d.db_version);
    addField('db_name', d.db_name);
    addField('db_host', d.db_host);
    addField('db_port', d.db_port);
    addField('db_charset', d.db_charset);
    addField('db_max_connections', d.db_max_connections);
    addField('db_data_size', d.db_data_size);
    addField('db_backup', d.db_backup);
    addField('db_ha', d.db_ha);
    addField('db_deploy', d.db_deploy);
    
    // Middleware
    addField('middleware_type', d.middleware_type);
    addField('middleware_version', d.middleware_version);
    addField('middleware_name', d.middleware_name);
    addField('middleware_host', d.middleware_host);
    addField('middleware_port', d.middleware_port);
    addField('middleware_nodes', d.middleware_nodes);
    addField('middleware_deploy', d.middleware_deploy);
    
    // Domain
    addField('domain_name', d.domain_name);
    addField('domain_type', d.domain_type);
    addField('domain_registrar', d.domain_registrar);
    addField('domain_reg_date', d.domain_reg_date);
    addField('domain_expiry_date', d.domain_expiry_date);
    addField('domain_renew_status', d.domain_renew_status);
    addField('domain_records', d.domain_records);
    addField('domain_icp', d.domain_icp);
    addField('domain_cert', d.domain_cert);
    
    // SSL Cert
    addField('cert_domain', d.cert_domain);
    addField('cert_type', d.cert_type);
    addField('cert_brand', d.cert_brand);
    addField('cert_format', d.cert_format);
    addField('cert_issue_date', d.cert_issue_date);
    addField('cert_expire_date', d.cert_expire_date);
    addField('cert_renew_status', d.cert_renew_status);
    addField('cert_file', d.cert_file);
    addField('cert_key_file', d.cert_key_file);
    addField('cert_chain_file', d.cert_chain_file);
    addField('cert_domains', d.cert_domains);
    addField('cert_service', d.cert_service);
    
    // Virtual machine
    addField('host_server', d.host_server);
    addField('virtual_platform', d.virtual_platform);
    addField('vm_spec', d.vm_spec);
    addField('host_ip', d.host_ip);
    addField('resource_pool', d.resource_pool);
    
    // Add timestamps
    fields.push('created_at', 'updated_at');
    placeholders.push('datetime("now")', 'datetime("now")');

    const sql = `INSERT INTO assets (${fields.join(', ')}) VALUES (${placeholders.join(', ')})`;
    runSql(sql, values);

    const lastId = global.db.exec("SELECT last_insert_rowid()")[0].values[0][0];
    
    runSql(`
      INSERT INTO operation_logs (asset_id, asset_code, operation, operator, detail, created_at)
      VALUES (?, ?, '创建', '系统', ?, datetime('now'))
    `, [lastId, d.asset_code, `创建资产 ${d.asset_code}`]);

    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'create', 'asset', lastId, JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const newAsset = queryOne('SELECT * FROM assets WHERE id = ?', [lastId]);
    res.json({ success: true, data: newAsset });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ success: false, error: '资产编号已存在' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 更新资产 ============
router.put('/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // 非云分类强制清除 cloud_provider，防止前端表单默认填充导致数据污染
    const catId = parseInt(updates.category_id);
    if (catId && ![2, 5, 6, 7, 9].includes(catId)) {
      updates.cloud_provider = null;
    } else if (!catId) {
      // category_id 未更新，检查现有分类是否为非云
      const existingCat = queryOne('SELECT category_id FROM assets WHERE id = ?', [parseInt(id)]);
      if (existingCat && ![2, 5, 6, 7, 9].includes(existingCat.category_id)) {
        updates.cloud_provider = null;
      }
    }

    const existing = queryOne('SELECT * FROM assets WHERE id = ?', [parseInt(id)]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Asset not found' });
    }

    // 获取表中实际存在的列（用于过滤前端传来的无效字段）
    const tableInfo = global.db.exec('PRAGMA table_info(assets)');
    const validColumns = new Set((tableInfo[0]?.values || []).map(v => v[1]));

    const setClause = [];
    const values = [];
    const changes = [];

    for (const [key, value] of Object.entries(updates)) {
      // 只更新表中实际存在的列，忽略未知字段（如 disk_info→disk_total 等前端拼写错误）
      if (key !== 'id' && key !== 'asset_code' && validColumns.has(key)) {
        setClause.push(`${key} = ?`);
        values.push(value);
        if (existing[key] !== value) {
          changes.push(`${key}: ${existing[key] || '(空)'} → ${value}`);
        }
      }
    }

    if (setClause.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid fields to update' });
    }

    setClause.push('updated_at = datetime("now")');
    values.push(parseInt(id));

    const sql = `UPDATE assets SET ${setClause.join(', ')} WHERE id = ?`;
    runSql(sql, values);

    const changeDetail = changes.length > 0 ? changes.join(', ') : '无变更';
    runSql(`
      INSERT INTO operation_logs (asset_id, asset_code, operation, operator, detail, before_value, after_value, created_at)
      VALUES (?, ?, '更新', '系统', ?, ?, ?, datetime('now'))
    `, [parseInt(id), existing.asset_code, `更新资产 ${existing.asset_code}`, JSON.stringify(existing), JSON.stringify(updates)]);

    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'update', 'asset', parseInt(id), JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const updated = queryOne(`
      SELECT a.*, c.name as category_name, s.name as status_name, s.color as status_color
      FROM assets a
      LEFT JOIN asset_category c ON a.category_id = c.id
      LEFT JOIN asset_status s ON a.status_id = s.id
      WHERE a.id = ?
    `, [parseInt(id)]);

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 删除资产 ============
router.delete('/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const existing = queryOne('SELECT * FROM assets WHERE id = ?', [parseInt(id)]);
    
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Asset not found' });
    }

    runSql('UPDATE assets SET deleted_at = datetime(\'now\') WHERE id = ?', [parseInt(id)]);

    // 关联工单的 asset_id 置空（不断历史）
    runSql('UPDATE work_orders SET asset_id = NULL WHERE asset_id = ?', [parseInt(id)]);

    runSql(`
      INSERT INTO operation_logs (asset_id, asset_code, operation, operator, detail, created_at)
      VALUES (?, ?, '删除', '系统', ?, datetime('now'))
    `, [parseInt(id), existing.asset_code, `软删除资产 ${existing.asset_code}`]);

    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'delete', 'asset', parseInt(id), JSON.stringify(existing), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    res.json({ success: true, message: 'Asset deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 辅助接口 ============

router.get('/meta/categories', opsMiddleware, (req, res) => {
  try {
    const categories = queryAll('SELECT * FROM asset_category ORDER BY sort_order, name');
    res.json({ success: true, data: categories });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/meta/statuses', opsMiddleware, (req, res) => {
  try {
    const statuses = queryAll('SELECT * FROM asset_status ORDER BY id');
    res.json({ success: true, data: statuses });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/meta/stats', opsMiddleware, (req, res) => {
  try {
    const totalResult = queryOne('SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL');
    const total = totalResult ? totalResult.count : 0;
    
    const byStatus = queryAll(`
      SELECT s.name, s.color, COUNT(*) as count 
      FROM assets a JOIN asset_status s ON a.status_id = s.id WHERE a.deleted_at IS NULL GROUP BY s.id
    `);
    
    const byCategory = queryAll(`
      SELECT c.name, c.type, c.icon, COUNT(*) as count 
      FROM assets a JOIN asset_category c ON a.category_id = c.id WHERE a.deleted_at IS NULL GROUP BY c.id
    `);
    
    const byRole = queryAll(`
      SELECT server_role, COUNT(*) as count 
      FROM assets WHERE deleted_at IS NULL AND server_role IS NOT NULL AND server_role != ""
      GROUP BY server_role
    `);
    
    const byEnvironment = queryAll(`
      SELECT environment, COUNT(*) as count 
      FROM assets WHERE deleted_at IS NULL AND environment IS NOT NULL AND environment != ""
      GROUP BY environment
    `);
    
    const byCloudProvider = queryAll(`
      SELECT cloud_provider, COUNT(*) as count 
      FROM assets WHERE deleted_at IS NULL AND cloud_provider IS NOT NULL AND cloud_provider != ""
      GROUP BY cloud_provider
    `);
    
    const totalValueResult = queryOne('SELECT SUM(purchase_price) as total FROM assets WHERE purchase_price > 0');
    const totalValue = totalValueResult ? totalValueResult.total : 0;
    
    const onlineResult = queryOne("SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL AND (status_id = 1 OR status_id = 7)");
    const online = onlineResult ? onlineResult.count : 0;

    // Calculate expiring warranty (within 90 days)
    const thirtyDaysLater = new Date();
    thirtyDaysLater.setDate(thirtyDaysLater.getDate() + 90);
    const expiringResult = queryAll(`
      SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL AND warranty_expiry IS NOT NULL AND warranty_expiry != ''
      AND date(warranty_expiry) <= date('now', '+90 days')
      AND date(warranty_expiry) >= date('now')
    `);
    const expiringWarranty = expiringResult ? expiringResult[0].count : 0;

    // Calculate total cloud bandwidth (for cloud servers with bandwidth > 0)
    // Cloud server categories: 2=云服务器, 5=负载均衡, 6=CDN, 7=DNS, 9=对象存储
    const bandwidthResult = queryOne(`
      SELECT COALESCE(SUM(bandwidth), 0) as total
      FROM assets WHERE deleted_at IS NULL AND category_id IN (2, 5, 6, 7, 9)
      AND bandwidth > 0
    `);
    const cloudBandwidth = bandwidthResult ? bandwidthResult.total : 0;

    res.json({
      success: true,
      data: {
        total,
        totalValue,
        withIp: 0,
        online,
        expiringWarranty,
        cloudBandwidth,
        byStatus,
        byCategory,
        byRole,
        byEnvironment,
        byCloudProvider
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get assets with expiring warranty
// Get assets with expiring warranty
router.get('/meta/expiring-warranty', opsMiddleware, (req, res) => {
  try {
    const days = parseInt(req.query.days) || 90;
    const assets = queryAll(`
      SELECT id, asset_code, name, warranty_expiry
      FROM assets WHERE deleted_at IS NULL AND warranty_expiry IS NOT NULL AND warranty_expiry != ""
      AND date(warranty_expiry) <= date('now', '+${days} days')
      AND date(warranty_expiry) >= date('now')
      ORDER BY warranty_expiry ASC
      LIMIT 10
    `);
    res.json({ success: true, data: assets });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/export/all', (req, res) => {
  try {
    const assets = queryAll(`
      SELECT a.*, c.name as category_name, s.name as status_name
      FROM assets a
      LEFT JOIN asset_category c ON a.category_id = c.id
      LEFT JOIN asset_status s ON a.status_id = s.id
      ORDER BY a.created_at DESC
    `);
    
    res.json({ success: true, data: assets, total: assets.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/logs/:id', (req, res) => {
  try {
    const logs = queryAll(`
      SELECT * FROM operation_logs 
      WHERE asset_id = ?
      ORDER BY created_at DESC
      LIMIT 50
    `, [parseInt(req.params.id)]);
    
    res.json({ success: true, data: logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 批量导入（V-17）============
router.post('/import', opsMiddleware, async (req, res) => {
  try {
    const { assets } = req.body;
    if (!Array.isArray(assets)) return res.status(400).json({ error: 'assets must be array' });
    let imported = 0, errors = [];
    for (const asset of assets) {
      try {
        if (!asset.name || !asset.category) {
          errors.push({ asset: asset.name || 'unknown', error: 'missing name/category' });
          continue;
        }
        global.db.run(`INSERT INTO assets (name, category_id, status_id, primary_ip, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
          [asset.name, asset.category || 1, asset.status || 1, asset.primary_ip || '', req.user.username, new Date().toISOString()]);
        imported++;
      } catch (e) { errors.push({ asset: asset.name, error: e.message }); }
    }
    saveDatabase();
    res.json({ success: true, imported, errors: errors.slice(0, 20) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============ 导出（V-17）============
router.get('/export', opsMiddleware, (req, res) => {
  try {
    const { format } = req.query;
    const rows = global.db.exec(`SELECT * FROM assets WHERE deleted_at IS NULL LIMIT 10000`);
    const cols = rows[0]?.columns || [];
    const data = (rows[0]?.values || []).map(r => {
      const o = {};
      cols.forEach((c, i) => o[c] = r[i]);
      return o;
    });
    if (format === 'csv') {
      const header = cols.join(',');
      const lines = data.map(r => cols.map(c => `"${(r[c] || '').toString().replace(/"/g, '""')}"`).join(','));
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=assets.csv');
      res.send([header, ...lines].join('\n'));
    } else {
      res.json({ success: true, data, columns: cols });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
