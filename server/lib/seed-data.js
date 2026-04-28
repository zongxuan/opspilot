/**
 * 测试数据生成器
 * P2-5: 为空表填充测试数据
 */

const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

/**
 * 测试数据配置
 */
const TEST_DATA_CONFIG = {
  // 用户表
  users: {
    count: 10,
    data: [
      { username: 'admin', email: 'admin@ops.com', role: 'admin', status: 'active' },
      { username: 'operator1', email: 'op1@ops.com', role: 'operator', status: 'active' },
      { username: 'viewer1', email: 'viewer1@ops.com', role: 'viewer', status: 'active' }
    ]
  },

  // 资产分类
  asset_categories: {
    count: 5,
    data: [
      { name: '物理服务器', code: 'PHY', description: 'Physical servers' },
      { name: '云服务器', code: 'CLOUD', description: 'Cloud instances' },
      { name: '网络设备', code: 'NET', description: 'Network devices' },
      { name: '存储设备', code: 'STORAGE', description: 'Storage devices' },
      { name: '安全设备', code: 'SEC', description: 'Security devices' }
    ]
  },

  // 机房
  data_centers: {
    count: 3,
    data: [
      { name: '北京机房', code: 'BJ', location: '北京市朝阳区', capacity: 1000 },
      { name: '上海机房', code: 'SH', location: '上海市浦东新区', capacity: 800 },
      { name: '广州机房', code: 'GZ', location: '广州市天河区', capacity: 500 }
    ]
  },

  // 服务商
  service_providers: {
    count: 5,
    data: [
      { name: '阿里云', code: 'ALI', type: 'cloud', contact: '400-xxx-xxxx' },
      { name: '腾讯云', code: 'TENCENT', type: 'cloud', contact: '400-xxx-xxxx' },
      { name: '华为云', code: 'HUAWEI', type: 'cloud', contact: '400-xxx-xxxx' },
      { name: 'AWS', code: 'AWS', type: 'cloud', contact: 'support@aws.com' },
      { name: '电信', code: 'CT', type: 'isp', contact: '10000' }
    ]
  },

  // 告警规则
  alert_rules: {
    count: 10,
    data: [
      { name: 'CPU使用率过高', metric: 'cpu_usage', operator: '>', threshold: 80, severity: 'warning' },
      { name: 'CPU使用率严重', metric: 'cpu_usage', operator: '>', threshold: 95, severity: 'critical' },
      { name: '内存使用率过高', metric: 'memory_usage', operator: '>', threshold: 80, severity: 'warning' },
      { name: '磁盘使用率过高', metric: 'disk_usage', operator: '>', threshold: 85, severity: 'warning' },
      { name: '服务不可用', metric: 'service_status', operator: '==', threshold: 0, severity: 'critical' }
    ]
  }
};

/**
 * 生成随机数据
 */
function generateRandomData(type, count) {
  const generators = {
    // IP 地址
    ip: () => `${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`,
    
    // 端口
    port: () => Math.floor(Math.random() * 65535) + 1,
    
    // 主机名
    hostname: () => `host-${Math.random().toString(36).substring(2, 8)}`,
    
    // 资产编号
    assetCode: () => `AST-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
    
    // 日期
    date: (daysAgo = 30) => {
      const d = new Date();
      d.setDate(d.getDate() - Math.floor(Math.random() * daysAgo));
      return d.toISOString();
    },
    
    // 选择
    choice: (items) => items[Math.floor(Math.random() * items.length)],
    
    // 整数
    int: (min = 1, max = 100) => Math.floor(Math.random() * (max - min + 1)) + min,
    
    // 浮点数
    float: (min = 0, max = 100) => Math.random() * (max - min) + min,
    
    // 字符串
    string: (length = 10) => Math.random().toString(36).substring(2, length + 2),
    
    // UUID
    uuid: () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    })
  };

  const data = [];
  for (let i = 0; i < count; i++) {
    const item = type(generators);
    data.push(item);
  }
  return data;
}

/**
 * 生成资产数据
 */
function generateAssets(count, categories, dataCenters) {
  const statuses = ['active', 'inactive', 'maintenance', 'offline'];
  const environments = ['production', 'staging', 'testing', 'development'];
  const osTypes = ['CentOS 7', 'Ubuntu 20.04', 'Debian 11', 'Windows Server 2019', 'RHEL 8'];

  return generateRandomData(g => ({
    asset_code: `SRV-${new Date().getFullYear()}-${String(i + 1).padStart(4, '0')}`,
    name: `server-${g.string(6)}`,
    category_id: g.choice(categories)?.id || 1,
    data_center_id: g.choice(dataCenters)?.id || 1,
    ip_address: g.ip(),
    private_ip: g.ip(),
    status: g.choice(statuses),
    environment: g.choice(environments),
    os_type: g.choice(osTypes),
    cpu_cores: g.int(2, 64),
    memory_gb: g.choice([4, 8, 16, 32, 64, 128]),
    disk_gb: g.choice([100, 200, 500, 1000, 2000]),
    created_at: g.date(90),
    updated_at: g.date(30)
  }), count);
}

/**
 * 生成工单数据
 */
function generateWorkOrders(count, users, assets) {
  const types = ['incident', 'request', 'change', 'problem'];
  const priorities = ['low', 'medium', 'high', 'critical'];
  const statuses = ['pending', 'in_progress', 'resolved', 'closed'];

  return generateRandomData(g => ({
    title: `工单-${g.string(8)}`,
    type: g.choice(types),
    priority: g.choice(priorities),
    status: g.choice(statuses),
    description: `这是一个测试工单，用于验证系统功能。工单编号: ${g.string(6)}`,
    asset_id: g.choice(assets)?.id || null,
    created_by: g.choice(users)?.id || 1,
    assigned_to: g.choice(users)?.id || null,
    created_at: g.date(30),
    updated_at: g.date(7)
  }), count);
}

/**
 * 生成告警数据
 */
function generateAlerts(count, assets, rules) {
  const severities = ['info', 'warning', 'critical'];
  const statuses = ['firing', 'resolved', 'acknowledged'];

  return generateRandomData(g => ({
    rule_id: g.choice(rules)?.id || 1,
    asset_id: g.choice(assets)?.id || 1,
    severity: g.choice(severities),
    status: g.choice(statuses),
    message: `告警: ${g.string(10)} - 指标超过阈值`,
    value: g.float(0, 100),
    fired_at: g.date(7),
    resolved_at: g.choice([null, g.date(3)])
  }), count);
}

/**
 * 填充测试数据
 */
async function seedTestData(dbPath) {
  const SQL = await initSqlJs();
  const dbBuffer = fs.readFileSync(dbPath);
  const db = new SQL.Database(dbBuffer);

  console.log('[Seed] 开始填充测试数据...\n');

  try {
    // 1. 用户
    console.log('[Seed] 填充 users 表...');
    const users = TEST_DATA_CONFIG.users.data;
    users.forEach((user, i) => {
      db.run(`
        INSERT INTO users (username, email, role, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
      `, [user.username, user.email, user.role, user.status]);
    });
    console.log(`  ✓ 插入 ${users.length} 条用户数据`);

    // 2. 资产分类
    console.log('[Seed] 填充 asset_categories 表...');
    TEST_DATA_CONFIG.asset_categories.data.forEach(cat => {
      db.run(`
        INSERT INTO asset_categories (name, code, description, created_at)
        VALUES (?, ?, ?, datetime('now'))
      `, [cat.name, cat.code, cat.description]);
    });

    // 获取分类ID
    const catResult = db.exec('SELECT id FROM asset_categories');
    const categories = catResult[0]?.values.map((row, i) => ({ id: row[0] || i + 1 })) || [];

    // 3. 机房
    console.log('[Seed] 填充 data_centers 表...');
    TEST_DATA_CONFIG.data_centers.data.forEach(dc => {
      db.run(`
        INSERT INTO data_centers (name, code, location, capacity, created_at)
        VALUES (?, ?, ?, ?, datetime('now'))
      `, [dc.name, dc.code, dc.location, dc.capacity]);
    });

    const dcResult = db.exec('SELECT id FROM data_centers');
    const dataCenters = dcResult[0]?.values.map((row, i) => ({ id: row[0] || i + 1 })) || [];

    // 4. 服务商
    console.log('[Seed] 填充 service_providers 表...');
    TEST_DATA_CONFIG.service_providers.data.forEach(sp => {
      db.run(`
        INSERT INTO service_providers (name, code, type, contact, created_at)
        VALUES (?, ?, ?, ?, datetime('now'))
      `, [sp.name, sp.code, sp.type, sp.contact]);
    });

    // 5. 资产
    console.log('[Seed] 填充 assets 表...');
    const assets = generateAssets(50, categories, dataCenters);
    assets.forEach(asset => {
      db.run(`
        INSERT INTO assets (asset_code, name, category_id, data_center_id, ip_address, 
          private_ip, status, environment, os_type, cpu_cores, memory_gb, disk_gb, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [asset.asset_code, asset.name, asset.category_id, asset.data_center_id, 
          asset.ip_address, asset.private_ip, asset.status, asset.environment,
          asset.os_type, asset.cpu_cores, asset.memory_gb, asset.disk_gb,
          asset.created_at, asset.updated_at]);
    });
    console.log(`  ✓ 插入 ${assets.length} 条资产数据`);

    // 获取资产ID
    const assetResult = db.exec('SELECT id FROM assets LIMIT 50');
    const assetIds = assetResult[0]?.values.map((row, i) => ({ id: row[0] || i + 1 })) || [];

    // 获取用户ID
    const userResult = db.exec('SELECT id FROM users');
    const userIds = userResult[0]?.values.map((row, i) => ({ id: row[0] || i + 1 })) || [];

    // 6. 告警规则
    console.log('[Seed] 填充 alert_rules 表...');
    TEST_DATA_CONFIG.alert_rules.data.forEach(rule => {
      db.run(`
        INSERT INTO alert_rules (name, metric, operator, threshold, severity, enabled, created_at)
        VALUES (?, ?, ?, ?, ?, 1, datetime('now'))
      `, [rule.name, rule.metric, rule.operator, rule.threshold, rule.severity]);
    });

    const ruleResult = db.exec('SELECT id FROM alert_rules');
    const rules = ruleResult[0]?.values.map((row, i) => ({ id: row[0] || i + 1 })) || [];

    // 7. 工单
    console.log('[Seed] 填充 workorders 表...');
    const workorders = generateWorkOrders(30, userIds, assetIds);
    workorders.forEach(wo => {
      db.run(`
        INSERT INTO workorders (title, type, priority, status, description, asset_id, 
          created_by, assigned_to, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [wo.title, wo.type, wo.priority, wo.status, wo.description, wo.asset_id,
          wo.created_by, wo.assigned_to, wo.created_at, wo.updated_at]);
    });
    console.log(`  ✓ 插入 ${workorders.length} 条工单数据`);

    // 8. 告警
    console.log('[Seed] 填充 alerts 表...');
    const alerts = generateAlerts(50, assetIds, rules);
    alerts.forEach(alert => {
      db.run(`
        INSERT INTO alerts (rule_id, asset_id, severity, status, message, value, fired_at, resolved_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [alert.rule_id, alert.asset_id, alert.severity, alert.status, alert.message,
          alert.value, alert.fired_at, alert.resolved_at]);
    });
    console.log(`  ✓ 插入 ${alerts.length} 条告警数据`);

    // 9. 操作日志
    console.log('[Seed] 填充 operation_logs 表...');
    const operations = ['创建资产', '更新资产', '删除资产', '创建工单', '处理工单', '登录系统'];
    for (let i = 0; i < 100; i++) {
      const op = operations[Math.floor(Math.random() * operations.length)];
      const userId = userIds[Math.floor(Math.random() * userIds.length)]?.id || 1;
      db.run(`
        INSERT INTO operation_logs (user_id, action, resource_type, details, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, datetime('now', '-${Math.floor(Math.random() * 30)} days'))
      `, [userId, op, 'system', JSON.stringify({ detail: op }), '192.168.1.1']);
    }
    console.log('  ✓ 插入 100 条操作日志');

    // 保存数据库
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);

    console.log('\n[Seed] 测试数据填充完成！');

    // 统计
    const tables = ['users', 'assets', 'workorders', 'alerts', 'asset_categories', 
                   'data_centers', 'service_providers', 'alert_rules', 'operation_logs'];
    
    console.log('\n[Seed] 数据统计:');
    tables.forEach(table => {
      const result = db.exec(`SELECT COUNT(*) FROM ${table}`);
      const count = result[0]?.values[0]?.[0] || 0;
      console.log(`  ${table}: ${count} 条`);
    });

  } catch (error) {
    console.error('[Seed] 错误:', error);
    throw error;
  } finally {
    db.close();
  }
}

/**
 * 检查空表
 */
function checkEmptyTables(dbPath) {
  const SQL = initSqlJs.sync();
  const dbBuffer = fs.readFileSync(dbPath);
  const db = new SQL.Database(dbBuffer);

  const tablesResult = db.exec(`
    SELECT name FROM sqlite_master 
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
  `);

  const emptyTables = [];
  const nonEmptyTables = [];

  tablesResult[0]?.values.forEach(row => {
    const tableName = row[0];
    const countResult = db.exec(`SELECT COUNT(*) FROM ${tableName}`);
    const count = countResult[0]?.values[0]?.[0] || 0;
    
    if (count === 0) {
      emptyTables.push(tableName);
    } else {
      nonEmptyTables.push({ name: tableName, count });
    }
  });

  db.close();

  return { emptyTables, nonEmptyTables };
}

// CLI 执行
if (require.main === module) {
  const dbPath = process.argv[2] || path.join(__dirname, '../../data/ops-platform.db');
  
  console.log('数据库路径:', dbPath);
  
  if (!fs.existsSync(dbPath)) {
    console.error('数据库文件不存在');
    process.exit(1);
  }

  seedTestData(dbPath).catch(console.error);
}

module.exports = { seedTestData, checkEmptyTables, TEST_DATA_CONFIG, generateRandomData };
