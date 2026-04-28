const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, 'ops.db');
const db = new Database(dbPath);

console.log('📦 Initializing database...');

// Enable foreign keys
db.pragma('foreign_keys = ON');

// Create tables
db.exec(`
  -- 资产分类表
  CREATE TABLE IF NOT EXISTS asset_category (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    type TEXT,
    icon TEXT,
    description TEXT,
    sort_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- 资产状态表
  CREATE TABLE IF NOT EXISTS asset_status (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT,
    description TEXT
  );

  -- 资产主表
  CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category_id INTEGER,
    status_id INTEGER DEFAULT 1,
    
    -- 基本信息
    hostname TEXT,
    server_role TEXT,
    environment TEXT,
    business_line TEXT,
    primary_ip TEXT,
    
    -- 操作系统
    os_name TEXT,
    os_type TEXT,
    os_version TEXT,
    
    -- 硬件配置
    cpu INTEGER,
    cpu_model TEXT,
    memory INTEGER,
    disk_info TEXT,
    disk_total TEXT,
    gpu_info TEXT,
    
    -- 物理服务器
    manufacturer TEXT,
    model TEXT,
    specification TEXT,
    serial_number TEXT,
    cabinet_location TEXT,
    idc_location TEXT,
    
    -- 远程管理
    management_interface TEXT,
    management_ip TEXT,
    management_url TEXT,
    
    -- 电源
    power_supply INTEGER,
    pdu_port TEXT,
    power_info TEXT,
    
    -- 云服务器
    cloud_provider TEXT,
    region_id TEXT,
    zone_id TEXT,
    instance_id TEXT,
    instance_type TEXT,
    image_id TEXT,
    vpc_id TEXT,
    vswitch_id TEXT,
    security_groups TEXT,
    spot_strategy TEXT,
    system_disk TEXT,
    data_disks TEXT,
    
    -- 网络
    private_ip TEXT,
    public_ip TEXT,
    bandwidth INTEGER,
    network_type TEXT,
    dns_servers TEXT,
    eip_id TEXT,
    eip_address TEXT,
    network_device_type TEXT,
    port_count TEXT,
    firmware_version TEXT,
    management_vlan TEXT,
    
    -- 负载均衡
    lb_type TEXT,
    lb_spec TEXT,
    lb_protocol TEXT,
    port INTEGER,
    backend_port INTEGER,
    backend_servers TEXT,
    
    -- 存储设备
    storage_type TEXT,
    total_capacity INTEGER,
    used_capacity INTEGER,
    raid_config TEXT,
    disk_type TEXT,
    
    -- 安全设备
    security_type TEXT,
    throughput INTEGER,
    
    -- 机房设施
    facility_type TEXT,
    power_capacity INTEGER,
    install_location TEXT,
    
    -- 终端设备
    terminal_type TEXT,
    mac_address TEXT,
    department TEXT,
    location TEXT,
    
    -- 软件资产
    software_type TEXT,
    software_name TEXT,
    software_version TEXT,
    license_type TEXT,
    license_count INTEGER,
    used_count INTEGER DEFAULT 0,
    expiry_date TEXT,
    
    -- 虚拟机
    host_server TEXT,
    virtual_platform TEXT,
    vm_spec TEXT,
    host_ip TEXT,
    resource_pool TEXT,
    
    -- 采购财务
    purchase_date TEXT,
    warranty_expiry TEXT,
    purchase_price REAL,
    supplier TEXT,
    supplier_contact TEXT,
    contract_no TEXT,
    assignee TEXT,
    assignee_contact TEXT,
    team TEXT,
    
    -- 其他
    domains TEXT,
    tags TEXT,
    remarks TEXT,

    -- CDN 字段
    cdn_provider TEXT,
    cdn_domain TEXT,
    cdn_type TEXT,
    origin_host TEXT,
    origin_type TEXT,
    origin_protocol TEXT,
    cdn_port TEXT,
    cdn_bandwidth INTEGER,
    cdn_charge_type TEXT,
    cdn_cert TEXT,
    cdn_cache_rule TEXT,

    -- DNS 字段
    dns_provider TEXT,
    domain TEXT,
    dns_type TEXT,
    dns_value TEXT,
    dns_host TEXT,
    dns_ttl INTEGER,
    dns_priority INTEGER,
    dns_line TEXT,
    dns_status TEXT,

    -- OSS 字段
    oss_provider TEXT,
    bucket_name TEXT,
    oss_region TEXT,
    oss_endpoint TEXT,
    oss_storage_type TEXT,
    oss_acl TEXT,
    oss_capacity INTEGER,
    oss_used INTEGER,
    oss_traffic INTEGER,
    oss_cdn_enabled TEXT,
    oss_static_website TEXT,
    oss_cors TEXT,
    oss_access_key TEXT,

    -- 域名资产专用字段
    domain_name TEXT,
    domain_type TEXT,
    domain_registrar TEXT,
    domain_reg_date TEXT,
    domain_expiry_date TEXT,
    domain_renew_status TEXT,
    domain_records TEXT,
    domain_icp TEXT,
    domain_cert TEXT,

    -- SSL证书专用字段
    cert_domain TEXT,
    cert_type TEXT,
    cert_brand TEXT,
    cert_format TEXT,
    cert_issue_date TEXT,
    cert_expire_date TEXT,
    cert_renew_status TEXT,
    cert_file TEXT,
    cert_key_file TEXT,
    cert_chain_file TEXT,
    cert_domains TEXT,
    cert_service TEXT,

    -- 数据库专用字段
    db_version TEXT,
    db_charset TEXT,
    db_max_connections INTEGER,
    db_data_size INTEGER,
    db_backup TEXT,
    db_ha TEXT,

    -- 中间件专用字段
    middleware_version TEXT,
    middleware_type TEXT,
    middleware_name TEXT,
    middleware_host TEXT,
    middleware_port INTEGER,
    middleware_nodes INTEGER,
    middleware_deploy TEXT,

    -- 终端设备专用字段
    terminal_assignee TEXT,

    -- 其他补充字段
    creation_time TEXT,
    expired_time TEXT,
    warranty_expiry TEXT,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES asset_category(id),
    FOREIGN KEY (status_id) REFERENCES asset_status(id)
  );

  -- 软件资产表
  CREATE TABLE IF NOT EXISTS software_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    software_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    version TEXT,
    license_type TEXT,
    license_count INTEGER,
    used_count INTEGER DEFAULT 0,
    purchase_date DATE,
    expiry_date DATE,
    supplier TEXT,
    cost DECIMAL(12,2),
    status_id INTEGER DEFAULT 1,
    remarks TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (status_id) REFERENCES asset_status(id)
  );

  -- 合同管理表
  CREATE TABLE IF NOT EXISTS contracts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    contract_type TEXT,
    party_a TEXT,
    party_b TEXT,
    sign_date DATE,
    start_date DATE,
    end_date DATE,
    amount DECIMAL(12,2),
    payment_status TEXT,
    status TEXT,
    file_path TEXT,
    remarks TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- 操作日志表
  CREATE TABLE IF NOT EXISTS operation_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER,
    operation TEXT NOT NULL,
    operator TEXT,
    detail TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(id)
  );
`);

// Insert seed data
const insertCategory = db.prepare(`
  INSERT OR IGNORE INTO asset_category (name, description) VALUES (?, ?)
`);
const insertStatus = db.prepare(`
  INSERT OR IGNORE INTO asset_status (name, color, description) VALUES (?, ?, ?)
`);
const insertAsset = db.prepare(`
  INSERT INTO assets (
    asset_code, name, category_id, model, specification, manufacturer,
    serial_number, purchase_date, warranty_expiry, purchase_price, supplier,
    supplier_contact, idc_location, cabinet_location, status_id, assignee, assignee_contact
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

// Seed categories
const categories = [
  ['服务器', '物理服务器设备'],
  ['网络设备', '交换机、路由器、防火墙等'],
  ['存储设备', 'SAN、NAS、磁盘阵列等'],
  ['安全设备', '防火墙、入侵检测、漏洞扫描等'],
  ['机房设施', '空调、UPS、PDU等'],
  ['终端设备', '台式机、笔记本、打印机等'],
];
categories.forEach(c => insertCategory.run(c[0], c[1]));

// Seed statuses
const statuses = [
  ['在线', '#22c55e', '正常运行中'],
  ['离线', '#475569', '已关机或断开连接'],
  ['告警', '#f59e0b', '存在异常告警'],
  ['维护中', '#3b82f6', '正在维护'],
  ['报废', '#ef4444', '已淘汰报废'],
  ['备用', '#a855f7', '备用库存'],
];
statuses.forEach(s => insertStatus.run(s[0], s[1], s[2]));

// Seed assets
const assets = [
  ['AST-2024-001', 'Dell PowerEdge R740', 1, '2xXeon Gold 6248/256GB/4x600GB SAS', 'Dell', 'CN12345678', '2024-03-15', '2027-03-14', 45000, '戴尔科技', '400-888-8566', '华北(北京)-T1', 'A-01-12', 1, '张工', '13800138001'],
  ['AST-2024-002', 'Dell PowerEdge R740', 1, '2xXeon Gold 6248/256GB/4x600GB SAS', 'Dell', 'CN12345679', '2024-03-15', '2027-03-14', 45000, '戴尔科技', '400-888-8566', '华北(北京)-T1', 'A-01-13', 1, '张工', '13800138001'],
  ['AST-2024-003', 'Huawei FusionServer 2288H', 1, '2xXeon Silver 4214/128GB/2x480GB SSD', 'Huawei', 'CN22345678', '2024-05-20', '2027-05-19', 32000, '华为科技', '400-830-6688', '华东(上海)-M1', 'B-02-08', 1, '李工', '13800138002'],
  ['AST-2023-015', 'Inspur NF5280M5', 1, '2xXeon Gold 6230/256GB/6x960GB SSD', 'Inspur', 'CN32345678', '2023-11-08', '2026-11-07', 55000, '浪潮信息', '400-658-6100', '华南(广州)-K1', 'C-03-15', 4, '王工', '13800138003'],
  ['AST-2024-007', 'HP ProLiant DL380 Gen10', 1, '2xXeon Platinum 8280/512GB/8x1.2TB SAS', 'HP', 'CN42345678', '2024-06-30', '2027-06-29', 88000, '惠普中国', '400-610-0016', '华北(北京)-T2', 'D-04-22', 1, '赵工', '13800138004'],
  ['AST-2024-010', 'Cisco Catalyst 9300', 2, '48x1GE + 4x10GE', 'Cisco', 'CN52345678', '2024-02-28', '2027-02-27', 28000, '思科中国', '400-812-6688', '华北(北京)-N1', '核心-01', 1, '网络组', '13800138999'],
  ['AST-2024-011', 'H3C S6550XE-48XG', 2, '48x10GE + 6x40GE', 'H3C', 'CN62345678', '2024-04-15', '2027-04-14', 22000, '新华三', '400-810-0505', '华东(上海)-N1', '汇聚-01', 1, '网络组', '13800138999'],
  ['AST-2023-020', 'Dell EMC PowerVault ME5024', 3, '24x3.84TB NVMe', 'Dell EMC', 'CN72345678', '2023-09-01', '2026-08-31', 120000, '戴尔科技', '400-888-8566', '华北(北京)-S1', '存储-01', 1, '存储组', '13800138998'],
  ['AST-2024-015', 'Hillstone StoneFirewall', 4, '10Gbps吞吐量', 'Hillstone', 'CN82345678', '2024-01-10', '2027-01-09', 35000, '山石网科', '400-898-6618', '华北(北京)-F1', '边界-01', 1, '安全组', '13800138997'],
  ['AST-2024-020', 'Liebert CRV4', 5, '30kW精密空调', 'Liebert', 'CN92345678', '2024-03-25', '2029-03-24', 58000, '维谛技术', '400-892-6688', '华北(北京)-P1', '空调-01', 1, '基础设施组', '13800138996'],
  ['AST-2024-025', 'Dell OptiPlex 7090', 6, 'i7-11700/16GB/512GB SSD', 'Dell', 'CNA2345678', '2024-07-15', '2025-07-14', 6500, '戴尔科技', '400-888-8566', '总部-3F', '工位-301', 1, '市场部-小李', '13800138010'],
  ['AST-2024-026', 'Lenovo ThinkPad X1 Carbon', 6, 'i7-1260P/32GB/1TB SSD', 'Lenovo', 'CNB2345678', '2024-08-01', '2025-08-01', 12000, '联想中国', '400-898-0068', '总部-5F', '工位-502', 1, '研发部-小王', '13800138011'],
];

try {
  assets.forEach(a => insertAsset.run(...a));
} catch (e) {
  // Ignore duplicate errors on re-run
}

console.log('✅ Database initialized successfully');
console.log(`📊 Database path: ${dbPath}`);

// Print stats
const assetCount = db.prepare('SELECT COUNT(*) as count FROM assets').get();
const categoryCount = db.prepare('SELECT COUNT(*) as count FROM asset_category').get();
console.log(`📈 Assets: ${assetCount.count}, Categories: ${categoryCount.count}`);

db.close();
