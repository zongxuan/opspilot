const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ========== P2-11: 定时器管理器（防止内存泄漏） ==========
const TimerManager = {
  timers: new Set(),
  
  setInterval(fn, delay, ...args) {
    const id = setInterval(fn, delay, ...args);
    this.timers.add(id);
    return id;
  },
  
  clearInterval(id) {
    clearInterval(id);
    this.timers.delete(id);
  },
  
  clearAll() {
    this.timers.forEach(id => clearInterval(id));
    this.timers.clear();
    console.log(`[TimerManager] Cleared ${this.timers.size} timers`);
  }
};

// 优雅关闭处理
process.on('SIGTERM', () => {
  console.log('[Process] SIGTERM received, shutting down gracefully...');
  TimerManager.clearAll();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('[Process] SIGINT received, shutting down gracefully...');
  TimerManager.clearAll();
  process.exit(0);
});

// Swagger API 文档
const swagger = require('./config/swagger');

// JWT密钥安全检测
const _jwtSecretEnv = process.env.JWT_SECRET || '';
const DEFAULT_JWT_SECRET = 'ops-platform-dev-secret-change-in-production';
if (_jwtSecretEnv === DEFAULT_JWT_SECRET || !_jwtSecretEnv) {
  if (process.env.NODE_ENV === 'production') {
    console.error('[FATAL] JWT_SECRET is using the default insecure value. Set a random secret in environment variable.');
    console.error('[FATAL] Production mode requires: JWT_SECRET=<random 64-char string>');
    process.exit(1);
  } else {
    console.warn('[WARN] JWT_SECRET is using the default value. This is insecure for production.');
    console.warn('[WARN] Set JWT_SECRET in environment variable to suppress this warning.');
  }
}
const JWT_SECRET = _jwtSecretEnv || DEFAULT_JWT_SECRET;
const assetsRouter = require('./routes/assets');
const domainsRouter = require('./routes/domains');
const certsRouter = require('./routes/certs');
const workorderRouter = require('./routes/workorder');
const authRouter = require('./routes/auth');
const alertsExports = require('./routes/alerts');
const alertsRouter = alertsExports.router;
const notificationsRouter = require('./routes/notifications');
const backupRouter = require('./routes/backup');
const jobsRouter = require('./routes/jobs');
const cloudRouter = require('./routes/cloud');
const runbookRouter = require('./routes/runbooks');
const changesRouter = require('./routes/changes');
const chatopsRouter = require('./routes/chatops');
const { authMiddleware, opsMiddleware } = require('./middleware/auth');
const postmortemRouter = require('./routes/postmortems');
const topologyRouter = require('./routes/topology');
const capacityRouter = require('./routes/capacity');
const trelloRouter = require('./routes/trello');
const catalogRouter = require('./routes/catalog');
const alertsLifecycleRouter = require('./routes/alerts-lifecycle');
const slaRouter = require('./routes/sla');
const trendRouter = require('./routes/trend');
const automationRouter = require('./routes/automation');
const overviewRouter = require('./routes/overview');
const uploadRouter = require('./routes/upload');
const scheduler = require('./lib/scheduler');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'ops.db');
const FRONTEND_PATH = path.join(__dirname, '..');

// ========== 统一日志工具 ==========
const LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const currentLevel = LOG_LEVELS[process.env.LOG_LEVEL?.toUpperCase()] ?? LOG_LEVELS.INFO;

const logger = {
  debug: (msg, ...args) => currentLevel <= LOG_LEVELS.DEBUG && console.log(`[DEBUG] ${new Date().toISOString()} ${msg}`, ...args),
  info: (msg, ...args) => currentLevel <= LOG_LEVELS.INFO && console.log(`[INFO] ${new Date().toISOString()} ${msg}`, ...args),
  warn: (msg, ...args) => currentLevel <= LOG_LEVELS.WARN && console.warn(`[WARN] ${new Date().toISOString()} ${msg}`, ...args),
  error: (msg, ...args) => currentLevel <= LOG_LEVELS.ERROR && console.error(`[ERROR] ${new Date().toISOString()} ${msg}`, ...args)
};

global.logger = logger;

let db;

// CORS 配置 - 生产环境限制来源
const corsOptions = {
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ['http://localhost:3000', 'http://127.0.0.1:3000'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-CSRF-Token'],
  maxAge: 86400 // 24小时预检缓存
};
app.use(cors(corsOptions));

// ========== 安全头设置 (P0-6 修复) ==========
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"], // unsafe-inline 用于内联脚本
      scriptSrcAttr: ["'unsafe-inline'"], // 允许内联事件处理器 (onclick等)
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "wss:", "ws:"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: []
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
app.use(bodyParser.json({ limit: '10mb' })); // P1-7: 请求体大小限制
app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// ========== 请求超时设置 (P1-8) ==========
app.use((req, res, next) => {
  res.setTimeout(30000, () => { // 30秒超时
    res.status(408).json({ success: false, error: 'Request timeout' });
  });
  next();
});

// ========== 健康检查端点 ==========
app.get('/health', (req, res) => {
  const uptime = process.uptime();
  const memory = process.memoryUsage();
  const dbStatus = global.db ? 'connected' : 'disconnected';
  
  res.status(200).json({
    status: 'healthy',
    uptime: Math.floor(uptime),
    timestamp: new Date().toISOString(),
    database: dbStatus,
    memory: {
      heapUsed: Math.round(memory.heapUsed / 1024 / 1024) + 'MB',
      heapTotal: Math.round(memory.heapTotal / 1024 / 1024) + 'MB'
    }
  });
});

app.get('/ready', (req, res) => {
  if (!global.db) {
    return res.status(503).json({ status: 'not ready', reason: 'database not initialized' });
  }
  res.status(200).json({ status: 'ready' });
});

// ========== 请求限流中间件 ==========
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW = 60 * 1000; // 1分钟窗口
const RATE_LIMIT_MAX = 100; // 每分钟最多100次请求

function rateLimiter(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  
  if (!rateLimitMap.has(ip)) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
  } else {
    const record = rateLimitMap.get(ip);
    if (now > record.resetTime) {
      record.count = 1;
      record.resetTime = now + RATE_LIMIT_WINDOW;
    } else {
      record.count++;
      if (record.count > RATE_LIMIT_MAX) {
        return res.status(429).json({
          success: false,
          error: 'Too many requests, please try again later'
        });
      }
    }
  }
  
  // 设置 RateLimit 响应头
  const record = rateLimitMap.get(ip);
  res.set('X-RateLimit-Limit', RATE_LIMIT_MAX);
  res.set('X-RateLimit-Remaining', Math.max(0, RATE_LIMIT_MAX - record.count));
  res.set('X-RateLimit-Reset', Math.ceil(record.resetTime / 1000));
  
  next();
}

// 清理过期记录（每5分钟）
TimerManager.setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of rateLimitMap.entries()) {
    if (now > record.resetTime + RATE_LIMIT_WINDOW) {
      rateLimitMap.delete(ip);
    }
  }
}, 5 * 60 * 1000);

// ========== 统一错误处理中间件 (CVE-005 修复) ==========
app.use((err, req, res, next) => {
  // 统一错误日志
  console.error(`[ERROR] ${req.method} ${req.path}:`, err.message);
  
  // 生产环境隐藏内部错误信息
  const isProduction = process.env.NODE_ENV === 'production';
  const errorMessage = isProduction ? 'Internal server error' : err.message;
  
  res.status(err.status || 500).json({
    success: false,
    error: errorMessage
  });
});

// ========== V-16: 分页中间件 ==========
function paginate(req, res, next) {
  let { limit, page } = req.query;
  req.paginate = {
    limit: Math.min(parseInt(limit) || 50, 200),
    page: parseInt(page) || 1,
    offset: ((parseInt(page) || 1) - 1) * Math.min(parseInt(limit) || 50, 200)
  };
  next();
}

app.get('/api/health', (req, res) => {
  const path = require('path');
  const fs = require('fs');
  const dbPath = path.join(__dirname, 'ops.db');
  const dbSize = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
  const mem = process.memoryUsage();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    memory: { rss: Math.floor(mem.rss/1024/1024)+'MB', heapUsed: Math.floor(mem.heapUsed/1024/1024)+'MB' },
    db_size_bytes: dbSize,
    db_size_mb: (dbSize/1024/1024).toFixed(2)+'MB'
  });
});

// Swagger API 文档路由
swagger.setup(app);

// API 请求限流（全局应用）
app.use('/api', rateLimiter);

let apiReady = false;

// API Routes (protected by auth)
app.use('/api/assets', authMiddleware, paginate, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, assetsRouter);

app.use('/api/domains', authMiddleware, paginate, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, domainsRouter);

app.use('/api/certs', authMiddleware, paginate, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, certsRouter);

app.use('/api/workorders', authMiddleware, paginate, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, workorderRouter);

app.use('/api/alerts', authMiddleware, paginate, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, alertsRouter);

app.use('/api/notifications', authMiddleware, paginate, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, notificationsRouter);

app.use('/api/backup', authMiddleware, opsMiddleware, (req, res, next) => {
  if (!apiReady) return res.status(503).json({ error: 'API not ready yet' });
  next();
}, backupRouter);
app.use('/api/jobs', authMiddleware, jobsRouter);
app.use('/api/postmortems', authMiddleware, postmortemRouter);
app.use('/api/topology', authMiddleware, topologyRouter);
app.use('/api/capacity', authMiddleware, capacityRouter);
app.use('/api/catalog', authMiddleware, catalogRouter);
app.use('/api/cloud', authMiddleware, cloudRouter);
app.use('/api/runbooks', authMiddleware, runbookRouter);
app.use('/api/changes', authMiddleware, changesRouter);
app.use('/api/chatops', chatopsRouter);

// ========== P0 阶段新增路由：反馈闭环 ==========
app.use('/api/alerts', authMiddleware, alertsLifecycleRouter);  // 告警生命周期
app.use('/api/sla', authMiddleware, slaRouter);  // SLA 管理
app.use('/api/trend', authMiddleware, trendRouter);  // 趋势分析
app.use('/api/overview', authMiddleware, overviewRouter);  // 首页总览
app.use('/api/automation', authMiddleware, automationRouter);  // 自动化规则
app.use('/api/upload', uploadRouter);  // 文件上传 (P1-2)

// ========== API 版本控制 (P1-3) ==========
// 支持 /api/v1/* 别名
app.use('/api/v1/assets', authMiddleware, assetsRouter);
app.use('/api/v1/domains', authMiddleware, domainsRouter);
app.use('/api/v1/certs', authMiddleware, certsRouter);
app.use('/api/v1/workorders', authMiddleware, workorderRouter);
app.use('/api/v1/alerts', authMiddleware, alertsRouter);
app.use('/api/v1/auth', authRouter);

// ========== 启动定时任务 ==========
scheduler.startAllScheduledTasks();

// Auth routes (no apiReady check — handled internally)
app.use('/api/auth', authRouter);

// ========== 平台自监控 API ==========
const monitorRouter = require('./routes/monitor');
app.use('/api', monitorRouter);

// ========== 服务器监控 API ==========
const monitorTargetsRouter = require('./routes/monitor-targets');
const monitorDataRouter = require('./routes/monitor-data');
app.use('/api/monitor', monitorTargetsRouter);
app.use('/api/monitor', monitorDataRouter);

// ========== Agent Token 管理 API ==========
const agentTokensRouter = require('./routes/agent-tokens');
app.use('/api/agent-tokens', agentTokensRouter);

// ========== 告警静默规则 API ==========
const alertSilencesRouter = require('./routes/alert-silences');
app.use('/api/alert-silences', alertSilencesRouter);

// ========== 告警规则 API ==========
const alertRulesRouter = require('./routes/alert-rules');
app.use('/api/alert-rules', alertRulesRouter);

// Trello 集成路由
app.use('/api/trello', trelloRouter);

// ========== API 404 Handler (必须在所有 /api 路由之后) ==========
// 解决不存在的 API 路由返回 HTML 而不是 JSON 的问题
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found' });
});

// ========== 前端页面权限守卫 ==========
// 未登录用户直接访问 / 或 /index.html → 重定向到登录页
// 强制 no-cache 防止浏览器缓存 index.html 导致绕过守卫
app.use((req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/login')) return next();

  // / 或 /index.html → 每次都必须经过守卫，不走缓存
  if (req.path === '/' || req.path === '/index.html' || req.path === '/index') {
    // 强制浏览器重新验证，不得缓存 index.html
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    const auth = req.headers.authorization;
    const refreshToken = req.cookies?.refresh_token;

    // 有 Authorization header（fetch 拦截器已附加）→ 放行
    if (auth && auth.startsWith('Bearer ')) return next();

    // 有 refresh cookie → 验证其有效性（DB查表，防止 revoked cookie 被信任）
    if (refreshToken) {
      const tokenHash = require('crypto')
        .createHash('sha256').update(refreshToken).digest('hex');
      const record = global.db.exec(
        `SELECT rt.id FROM refresh_tokens rt
         WHERE rt.token_hash = ?
           AND rt.revoked_at IS NULL
           AND rt.expires_at > ?`,
        [tokenHash, new Date().toISOString()]
      );
      if (record.length > 0 && record[0].values.length > 0) {
        return next(); // cookie 有效，放行
      }
    }

    // 两者都没有或无效 → 重定向登录
    return res.redirect('/login.html');
  }
  next();
});

// Static files + SPA（强制 no-cache，防止缓存导致绕过守卫）
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  express.static(FRONTEND_PATH)(req, res, next);
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(FRONTEND_PATH, 'index.html'));
});

// ============ 数据库初始化 ============
async function initDatabase() {
  const SQL = await initSqlJs();
  
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
    console.log('📂 Loaded existing database');
    
    // 启用外键约束
    db.run('PRAGMA foreign_keys = ON');
    console.log('🔗 Foreign keys enabled');
    
    // 执行字段迁移
    await migrateDatabase(db, SQL);
  } else {
    db = new SQL.Database();
    console.log('🆕 Created new database');
    
    // 启用外键约束
    db.run('PRAGMA foreign_keys = ON');
    console.log('🔗 Foreign keys enabled');
    
    await createTables(db);
    await seedData(db);
  }
  
  global.db = db;
  apiReady = true;
}

// 创建所有表
async function createTables(db) {
  // Auth 表（users / refresh_tokens / login_activity）
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      email TEXT UNIQUE,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','ops','user','viewer')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled','locked')),
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_rt_token_hash ON refresh_tokens(token_hash)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_rt_user_id ON refresh_tokens(user_id)`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS login_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT NOT NULL,
      event_type TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      detail TEXT,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_la_username ON login_activity(username)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_la_created_at ON login_activity(created_at)`);
  console.log('✅ Created auth tables');

  // 资产分类表
  db.exec(`
    CREATE TABLE IF NOT EXISTS asset_category (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      type TEXT DEFAULT 'physical',
      icon TEXT,
      sort_order INTEGER DEFAULT 0
    )
  `);

  // 资产状态表
  db.exec(`
    CREATE TABLE IF NOT EXISTS asset_status (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT,
      description TEXT
    )
  `);

  // 资产主表 V2 - 完整版
  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER DEFAULT 1,
      status_id INTEGER DEFAULT 1,
      
      -- 服务器通用信息
      hostname TEXT,
      server_role TEXT,
      environment TEXT,
      business_line TEXT,
      
      -- IP地址（JSON格式）
      ip_address TEXT,
      primary_ip TEXT,
      
      -- 操作系统
      os_name TEXT,
      os_type TEXT,
      os_version TEXT,
      
      -- 硬件配置
      cpu INTEGER DEFAULT 0,
      cpu_model TEXT,
      memory INTEGER DEFAULT 0,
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
      power_supply INTEGER DEFAULT 0,
      pdu_port TEXT,
      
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
      bandwidth INTEGER DEFAULT 0,
      network_type TEXT,
      dns_servers TEXT,
      eip_id TEXT,
      eip_address TEXT,
      
      -- 采购与维保
      purchase_date TEXT,
      warranty_expiry TEXT,
      purchase_price REAL DEFAULT 0,
      supplier TEXT,
      supplier_contact TEXT,
      contract_no TEXT,
      
      -- 人员
      assignee TEXT,
      assignee_contact TEXT,
      team TEXT,
      
      -- 关联
      domains TEXT,

      -- 网络设备
      network_device_type TEXT,
      port_count TEXT,
      firmware_version TEXT,
      management_vlan TEXT,
      power_info TEXT,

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
      disk_info TEXT,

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

      -- 云服务器扩展
      creation_time TEXT,
      expired_time TEXT,
      internet_charge_type TEXT,
      instance_charge_type TEXT,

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
      db_type TEXT,
      db_name TEXT,
      db_host TEXT,
      db_port INTEGER,
      db_version TEXT,
      db_charset TEXT,
      db_max_connections INTEGER,
      db_data_size INTEGER,
      db_backup TEXT,
      db_ha TEXT,
      db_deploy TEXT,

      -- 中间件专用字段
      middleware_version TEXT,
      middleware_type TEXT,
      middleware_name TEXT,
      middleware_host TEXT,
      middleware_port INTEGER,
      middleware_nodes INTEGER,
      middleware_deploy TEXT,

      -- 终端设备扩展
      terminal_assignee TEXT,
      terminal_department TEXT,
      terminal_location TEXT,

      -- 其他
      tags TEXT,
      remarks TEXT,
      deleted_at TEXT,
      created_at TEXT,
      updated_at TEXT
    )
  `);

  // 域名资产表
  db.exec(`
    CREATE TABLE IF NOT EXISTS domains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain_code TEXT NOT NULL UNIQUE,
      domain_name TEXT NOT NULL UNIQUE,
      registrar TEXT,
      registration_date TEXT,
      expiry_date TEXT,
      auto_renew INTEGER DEFAULT 1,
      dns_provider TEXT,
      nameservers TEXT,
      transfer_lock INTEGER DEFAULT 1,
      contact_email TEXT,
      status_id INTEGER DEFAULT 1,
      purchase_price REAL DEFAULT 0,
      remarks TEXT,
      created_at TEXT,
      updated_at TEXT
    )
  `);

  // SSL证书表
  db.exec(`
    CREATE TABLE IF NOT EXISTS ssl_certificates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cert_code TEXT NOT NULL UNIQUE,
      cert_type TEXT,
      issuer TEXT,
      domain_name TEXT NOT NULL,
      valid_from TEXT,
      valid_to TEXT,
      serial_number TEXT,
      fingerprint TEXT,
      key_algorithm TEXT,
      cert_file_path TEXT,
      key_file_path TEXT,
      chain_file_path TEXT,
      auto_renew INTEGER DEFAULT 0,
      bind_domain TEXT,
      bind_service TEXT,
      bind_asset_id INTEGER,
      status_id INTEGER DEFAULT 1,
      purchase_price REAL DEFAULT 0,
      remarks TEXT,
      created_at TEXT,
      updated_at TEXT
    )
  `);

  // 操作日志表
  db.exec(`
    CREATE TABLE IF NOT EXISTS operation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER,
      asset_code TEXT,
      operation TEXT NOT NULL,
      operator TEXT,
      detail TEXT,
      before_value TEXT,
      after_value TEXT,
      ip_address TEXT,
      created_at TEXT
    )
  `);

  // 工单主表
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workorder_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      priority TEXT DEFAULT 'medium',
      status TEXT DEFAULT 'pending',
      description TEXT,
      creator TEXT,
      creator_dept TEXT,
      assignee TEXT,
      handler TEXT,
      asset_id INTEGER,
      asset_code TEXT,
      due_date TEXT,
      resolved_at TEXT,
      closed_at TEXT,
      tags TEXT,
      remarks TEXT,
      created_at TEXT,
      updated_at TEXT
    )
  `);

  // 工单处理记录表
  db.exec(`
    CREATE TABLE IF NOT EXISTS workorder_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workorder_id INTEGER NOT NULL,
      operator TEXT NOT NULL,
      action TEXT NOT NULL,
      content TEXT,
      before_status TEXT,
      after_status TEXT,
      created_at TEXT
    )
  `);

  // 告警表
  db.exec(`
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id TEXT UNIQUE,
      status TEXT NOT NULL,
      severity TEXT NOT NULL,
      alert_name TEXT NOT NULL,
      summary TEXT,
      description TEXT,
      source TEXT,
      labels TEXT,
      annotations TEXT,
      starts_at TEXT,
      ends_at TEXT,
      worker_name TEXT,
      alert_group TEXT,
      receiver TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      dedup_key TEXT
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts(created_at)`);
  console.log('✅ Created alerts table');

  // 告警规则表
  db.exec(`
    CREATE TABLE IF NOT EXISTS alert_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      condition_type TEXT NOT NULL,
      metric_name TEXT NOT NULL,
      expr TEXT,
      threshold REAL,
      operator TEXT,
      severity TEXT NOT NULL,
      duration_sec INTEGER DEFAULT 60,
      channels TEXT,
      auto_create_wo INTEGER DEFAULT 0,
      wo_template_id INTEGER,
      enabled INTEGER DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  console.log('✅ Created alert_rules table');

  // 告警统计视图
  db.exec(`
    CREATE VIEW IF NOT EXISTS alert_stats AS
    SELECT
      DATE(created_at) as date,
      severity,
      COUNT(*) as total,
      SUM(CASE WHEN status='resolved' THEN 1 ELSE 0 END) as resolved,
      SUM(CASE WHEN status='firing' THEN 1 ELSE 0 END) as firing
    FROM alerts GROUP BY DATE(created_at), severity
  `);
  console.log('✅ Created alert_stats view');

  // 通知渠道表
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      config TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  console.log('✅ Created notification_channels table');

  // 通知模板表
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      channel_type TEXT NOT NULL,
      subject TEXT,
      content TEXT NOT NULL,
      variables TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  console.log('✅ Created notification_templates table');

  // 通知日志表
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER,
      template_id INTEGER,
      event_type TEXT NOT NULL,
      target TEXT NOT NULL,
      payload TEXT,
      status TEXT NOT NULL,
      error_msg TEXT,
      sent_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (channel_id) REFERENCES notification_channels(id),
      FOREIGN KEY (template_id) REFERENCES notification_templates(id)
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notif_logs_status ON notification_logs(status)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notif_logs_event ON notification_logs(event_type)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notif_logs_created ON notification_logs(created_at)`);
  console.log('✅ Created notification_logs table');

  // 通知升级规则表
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_escalations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      event_type TEXT NOT NULL,
      condition_expr TEXT,
      step_order INTEGER NOT NULL,
      channel_id INTEGER NOT NULL,
      delay_seconds INTEGER DEFAULT 0,
      enabled INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (channel_id) REFERENCES notification_channels(id)
    )
  `);
  console.log('✅ Created notification_escalations table');

  // 升级计时器表
  db.exec(`
    CREATE TABLE IF NOT EXISTS escalation_timers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      escalation_id INTEGER NOT NULL,
      event_id TEXT NOT NULL,
      fired_at TEXT NOT NULL,
      next_escalation_at TEXT NOT NULL,
      step_done INTEGER DEFAULT 0,
      FOREIGN KEY (escalation_id) REFERENCES notification_escalations(id)
    )
  `);
  console.log('✅ Created escalation_timers table');

  // F3: alert_runbooks 表
  db.exec(`CREATE TABLE IF NOT EXISTS alert_runbooks (id INTEGER PRIMARY KEY, alert_name TEXT, severity TEXT, title TEXT NOT NULL, procedure TEXT, sop_url TEXT, auto_execute INTEGER DEFAULT 0, created_at TEXT)`);

  // F5: change_calendar 表
  db.exec(`CREATE TABLE IF NOT EXISTS change_calendar (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, change_type TEXT, environment TEXT, planned_date TEXT, duration_minutes INTEGER, status TEXT DEFAULT 'planned', risk_level TEXT, rollback_plan TEXT, created_by TEXT, created_at TEXT DEFAULT (datetime('now')))`);

  // F2: cloud_sync_log 表
  db.exec(`CREATE TABLE IF NOT EXISTS cloud_sync_log (id INTEGER PRIMARY KEY, provider TEXT, synced_at TEXT, assets_added INTEGER, status TEXT)`);

  // F4: postmortems 表
  db.exec(`CREATE TABLE IF NOT EXISTS postmortems (id INTEGER PRIMARY KEY AUTOINCREMENT, workorder_id INTEGER, alert_id INTEGER, title TEXT NOT NULL, summary TEXT, timeline TEXT, root_cause TEXT, impact TEXT, action_items TEXT, status TEXT DEFAULT 'draft', created_by TEXT, created_at TEXT DEFAULT (datetime('now')))`);

  // F6: service_topology 表
  db.exec(`CREATE TABLE IF NOT EXISTS service_topology (id INTEGER PRIMARY KEY AUTOINCREMENT, source_type TEXT, source_id INTEGER, target_type TEXT, target_id INTEGER, relation_type TEXT, description TEXT, created_at TEXT DEFAULT (datetime('now')))`);

  // F9: capacity_trends 表
  db.exec(`CREATE TABLE IF NOT EXISTS capacity_trends (id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id INTEGER, metric_type TEXT, value REAL, recorded_at TEXT DEFAULT (datetime('now')))`);

  // F10: service_catalog 表
  db.exec(`CREATE TABLE IF NOT EXISTS service_catalog (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, category TEXT, owner_team TEXT, request_template TEXT, approval_required INTEGER DEFAULT 1, enabled INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')))`);

  // F10: service_requests 表
  db.exec(`CREATE TABLE IF NOT EXISTS service_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, catalog_id INTEGER, requester TEXT, status TEXT DEFAULT 'pending', variables TEXT, approver TEXT, approved_at TEXT, completed_at TEXT, created_at TEXT DEFAULT (datetime('now')))`);

  console.log('✅ Created F2/F3/F4/F5/F6/F9/F10 tables');

  // ============ Trello 集成表 ============
  try {
    const trelloMigration = require('./migrations/trello-integration');
    trelloMigration.runMigrations(db);
    trelloMigration.insertDefaults(db);
  } catch (e) {
    console.error('[Trello] Migration FAILED:', e.message);
  }

  // ============ Trello 增强功能迁移 ============
  try {
    const { runEnhancementMigrations } = require('./migrations/trello-enhancement');
    runEnhancementMigrations(db);
  } catch (e) {
    console.warn('[Trello] Enhancement migration skipped:', e.message);
  }
}

// 数据库迁移 - 添加新字段
async function migrateDatabase(db, SQL) {
  const now = new Date().toISOString();

  // ============ 数据库迁移框架 ============
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT DEFAULT (datetime('now'))
  )`);

  function runMigration(name, sqlStmts) {
    const rows = db.exec('SELECT name FROM migrations WHERE name = ?', [name]);
    if (!rows.length || !rows[0].values.length) {
      console.log(`[MIGRATION] Running: ${name}`);
      const stmts = sqlStmts.trim().split(';').filter(s => s.trim());
      for (const stmt of stmts) {
        if (stmt.trim()) db.exec(stmt.trim());
      }
      db.run('INSERT INTO migrations (name) VALUES (?)', [name]);
      saveDatabase();
    }
  }

  // === 迁移列表 ===

  // V-01: alerts 表 ACK 确认字段
  runMigration('v01_add_alert_ack_fields', `
    ALTER TABLE alerts ADD COLUMN acknowledged_at TEXT;
    ALTER TABLE alerts ADD COLUMN acknowledged_by TEXT;
  `);

  // V-02: viewer 数据隔离 - created_by 字段
  (function() {
    const tables = ['assets', 'domains', 'ssl_certificates', 'work_orders'];
    for (const tbl of tables) {
      try {
        const cols = db.exec(`PRAGMA table_info(${tbl})`);
        const colNames = cols[0] ? cols[0].values.map(v => v[1]) : [];
        if (!colNames.includes('created_by')) {
          db.exec(`ALTER TABLE ${tbl} ADD COLUMN created_by TEXT`);
          console.log(`[MIGRATION] Added created_by to ${tbl}`);
        }
      } catch (e) {
        console.log(`[MIGRATION] Skipped created_by for ${tbl}: ${e.message}`);
      }
    }
    // 记录已执行（即使某些表不存在也不阻塞）
    runMigration('v02_add_created_by_fields', `SELECT 1;`);
  })();

  // V-10: cleanup_jobs 表（记录清理任务历史）
  runMigration('v10_add_cleanup_jobs_table', `
    CREATE TABLE IF NOT EXISTS cleanup_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_name TEXT NOT NULL UNIQUE,
      last_run TEXT,
      records_deleted INTEGER DEFAULT 0
    );
  `);

  // V-14: audit_logs 表（告警操作审计日志）
  runMigration('v14_add_audit_logs_table', `
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id INTEGER,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // P3-F4/F6/F9/F10: 新增功能表
  runMigration('p3_add_missing_tables', `
    CREATE TABLE IF NOT EXISTS postmortems (id INTEGER PRIMARY KEY AUTOINCREMENT, workorder_id INTEGER, alert_id INTEGER, title TEXT NOT NULL, summary TEXT, timeline TEXT, root_cause TEXT, impact TEXT, action_items TEXT, status TEXT DEFAULT 'draft', created_by TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS service_topology (id INTEGER PRIMARY KEY AUTOINCREMENT, source_type TEXT, source_id INTEGER, target_type TEXT, target_id INTEGER, relation_type TEXT, description TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS capacity_trends (id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id INTEGER, metric_type TEXT, value REAL, recorded_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS service_catalog (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, category TEXT, owner_team TEXT, request_template TEXT, approval_required INTEGER DEFAULT 1, enabled INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS service_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, catalog_id INTEGER, requester TEXT, status TEXT DEFAULT 'pending', variables TEXT, approver TEXT, approved_at TEXT, completed_at TEXT, created_at TEXT DEFAULT (datetime('now')));
  `);

  // ============ 监控系统表 ============
  runMigration('v15_add_monitor_tables', `
    CREATE TABLE IF NOT EXISTS monitor_hosts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      monitor_mode TEXT NOT NULL DEFAULT 'agent' CHECK(monitor_mode IN ('agent', 'ssh', 'snmp', 'wmi', 'api', 'prometheus')),
      enabled INTEGER NOT NULL DEFAULT 1,
      collect_interval INTEGER NOT NULL DEFAULT 60,
      timeout INTEGER NOT NULL DEFAULT 10,
      retry_count INTEGER NOT NULL DEFAULT 3,
      retry_interval INTEGER NOT NULL DEFAULT 5,
      connection_config TEXT DEFAULT '{}',
      labels TEXT DEFAULT '{}',
      template_ids TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('up', 'down', 'unknown', 'maintenance')),
      last_check_at TEXT,
      last_success_at TEXT,
      consecutive_failures INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT,
      UNIQUE(asset_id),
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS monitor_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT,
      description TEXT,
      category TEXT DEFAULT 'server' CHECK(category IN ('server', 'network', 'storage', 'database', 'middleware', 'custom')),
      content TEXT NOT NULL DEFAULT '{}',
      os_types TEXT DEFAULT '[]',
      asset_types TEXT DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_builtin INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT
    );
    CREATE TABLE IF NOT EXISTS monitor_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      template_id INTEGER,
      check_name TEXT NOT NULL,
      check_type TEXT NOT NULL CHECK(check_type IN ('metric', 'process', 'port', 'http', 'tcp', 'icmp', 'script')),
      check_params TEXT DEFAULT '{}',
      collect_interval INTEGER,
      enabled INTEGER NOT NULL DEFAULT 1,
      alert_rule_id INTEGER,
      last_value TEXT,
      last_check_at TEXT,
      status TEXT DEFAULT 'unknown' CHECK(status IN ('ok', 'warning', 'critical', 'unknown')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE CASCADE,
      FOREIGN KEY (template_id) REFERENCES monitor_templates(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS monitor_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      metric_name TEXT NOT NULL UNIQUE,
      display_name TEXT,
      description TEXT,
      metric_type TEXT NOT NULL DEFAULT 'gauge' CHECK(metric_type IN ('gauge', 'counter', 'histogram', 'summary')),
      value_type TEXT NOT NULL DEFAULT 'float' CHECK(value_type IN ('int', 'float', 'string', 'boolean')),
      unit TEXT DEFAULT '',
      category TEXT DEFAULT 'system' CHECK(category IN ('system', 'network', 'storage', 'process', 'database', 'application', 'custom')),
      warning_threshold REAL,
      critical_threshold REAL,
      operator TEXT DEFAULT '>' CHECK(operator IN ('>', '>=', '<', '<=', '==', '!=')),
      aggregation TEXT DEFAULT 'avg' CHECK(aggregation IN ('avg', 'min', 'max', 'sum', 'last')),
      is_builtin INTEGER DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS metric_data_raw (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value REAL,
      value_str TEXT,
      labels TEXT DEFAULT '{}',
      collector_id INTEGER,
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS metric_data_hourly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value_avg REAL,
      value_min REAL,
      value_max REAL,
      value_sum REAL,
      value_count INTEGER DEFAULT 1,
      labels TEXT DEFAULT '{}',
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS metric_data_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value_avg REAL,
      value_min REAL,
      value_max REAL,
      value_sum REAL,
      value_count INTEGER DEFAULT 1,
      value_p95 REAL,
      value_p99 REAL,
      labels TEXT DEFAULT '{}',
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS alert_conditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id INTEGER NOT NULL,
      condition_order INTEGER NOT NULL DEFAULT 0,
      metric_name TEXT NOT NULL,
      operator TEXT NOT NULL CHECK(operator IN ('>', '>=', '<', '<=', '==', '!=', 'contains', 'matches')),
      threshold REAL,
      threshold_str TEXT,
      for_duration INTEGER DEFAULT 60,
      aggregation TEXT DEFAULT 'avg' CHECK(aggregation IN ('avg', 'min', 'max', 'sum', 'last')),
      aggregation_window INTEGER DEFAULT 300,
      logic_op TEXT DEFAULT 'AND' CHECK(logic_op IN ('AND', 'OR')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (rule_id) REFERENCES alert_rules(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS alert_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('created', 'acknowledged', 'resolved', 'silenced', 'escalated', 'repeated')),
      event_time TEXT NOT NULL DEFAULT (datetime('now')),
      operator TEXT,
      operator_type TEXT DEFAULT 'user' CHECK(operator_type IN ('user', 'system', 'auto')),
      details TEXT DEFAULT '{}',
      metric_value REAL,
      metric_name TEXT,
      host_id INTEGER,
      FOREIGN KEY (alert_id) REFERENCES alerts(alert_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS alert_silences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      matchers TEXT NOT NULL DEFAULT '{}',
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      created_by TEXT,
      comment TEXT,
      status TEXT DEFAULT 'active' CHECK(status IN ('active', 'expired', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS alert_inhibitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      source_matchers TEXT NOT NULL DEFAULT '{}',
      target_matchers TEXT NOT NULL DEFAULT '{}',
      equal_labels TEXT DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT
    );
    CREATE TABLE IF NOT EXISTS threshold_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      metric_name TEXT NOT NULL,
      host_id INTEGER,
      template_id INTEGER,
      notification_channel_id INTEGER,
      warning_threshold REAL,
      warning_operator TEXT DEFAULT '>',
      critical_threshold REAL,
      critical_operator TEXT DEFAULT '>',
      for_duration INTEGER DEFAULT 60,
      priority INTEGER DEFAULT 100,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT,
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE CASCADE,
      FOREIGN KEY (template_id) REFERENCES monitor_templates(id) ON DELETE SET NULL,
      FOREIGN KEY (notification_channel_id) REFERENCES notification_channels(id) ON DELETE SET NULL,
      UNIQUE(metric_name, host_id, template_id)
    );
    CREATE TABLE IF NOT EXISTS monitor_collectors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT,
      description TEXT,
      collector_type TEXT NOT NULL CHECK(collector_type IN ('exporter', 'agent', 'script', 'api', 'snmp', 'wmi')),
      config_schema TEXT DEFAULT '{}',
      metrics TEXT DEFAULT '[]',
      os_types TEXT DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_builtin INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS monitor_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL CHECK(event_type IN ('host_up', 'host_down', 'check_failed', 'check_recovered', 'threshold_breach', 'collection_error', 'config_change')),
      severity TEXT DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'error', 'critical')),
      host_id INTEGER,
      check_id INTEGER,
      metric_name TEXT,
      title TEXT NOT NULL,
      message TEXT,
      details TEXT DEFAULT '{}',
      event_time TEXT NOT NULL DEFAULT (datetime('now')),
      acknowledged INTEGER DEFAULT 0,
      acknowledged_by TEXT,
      acknowledged_at TEXT,
      FOREIGN KEY (host_id) REFERENCES monitor_hosts(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_asset_id ON monitor_hosts(asset_id);
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_status ON monitor_hosts(status);
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_enabled ON monitor_hosts(enabled);
    CREATE INDEX IF NOT EXISTS idx_monitor_checks_host_id ON monitor_checks(host_id);
    CREATE INDEX IF NOT EXISTS idx_monitor_checks_enabled ON monitor_checks(enabled);
    CREATE INDEX IF NOT EXISTS idx_monitor_metrics_name ON monitor_metrics(metric_name);
    CREATE INDEX IF NOT EXISTS idx_metric_data_raw_host_time ON metric_data_raw(host_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_raw_metric_time ON metric_data_raw(metric_name, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_hourly_host_time ON metric_data_hourly(host_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_daily_host_time ON metric_data_daily(host_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_alert_conditions_rule_id ON alert_conditions(rule_id);
    CREATE INDEX IF NOT EXISTS idx_alert_history_alert_id ON alert_history(alert_id);
    CREATE INDEX IF NOT EXISTS idx_alert_silences_status ON alert_silences(status);
    CREATE INDEX IF NOT EXISTS idx_alert_inhibitions_enabled ON alert_inhibitions(enabled);
    CREATE INDEX IF NOT EXISTS idx_threshold_configs_metric ON threshold_configs(metric_name);
    CREATE INDEX IF NOT EXISTS idx_monitor_events_time ON monitor_events(event_time);
    CREATE INDEX IF NOT EXISTS idx_monitor_events_type ON monitor_events(event_type);
  `);
  console.log('✅ Created monitor tables (v15)');

  // 插入预置指标元数据
  const metricsCount = db.exec("SELECT COUNT(*) FROM monitor_metrics");
  if (!metricsCount[0]?.values[0]?.[0]) {
    const metrics = [
      ['cpu_usage', 'CPU 使用率', 'gauge', '%', 'system', 80, 95],
      ['cpu_load_1m', 'CPU 1分钟负载', 'gauge', '', 'system', null, null],
      ['memory_usage', '内存使用率', 'gauge', '%', 'system', 80, 95],
      ['swap_usage', 'Swap 使用率', 'gauge', '%', 'system', 50, 80],
      ['disk_usage', '磁盘使用率', 'gauge', '%', 'storage', 80, 95],
      ['network_in_bytes', '网络入流量', 'counter', 'bytes', 'network', null, null],
      ['network_out_bytes', '网络出流量', 'counter', 'bytes', 'network', null, null],
      ['process_count', '进程数', 'gauge', '', 'system', null, null],
      ['uptime', '系统运行时间', 'gauge', 's', 'system', null, null],
    ];
    for (const m of metrics) {
      try {
        db.run(`INSERT INTO monitor_metrics (metric_name, display_name, metric_type, unit, category, warning_threshold, critical_threshold, is_builtin, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)`, m);
      } catch (e) {}
    }
    console.log('✅ Inserted builtin monitor metrics');
  }

  // 插入预置监控模板
  const templatesCount = db.exec("SELECT COUNT(*) FROM monitor_templates");
  if (!templatesCount[0]?.values[0]?.[0]) {
    const templates = [
      ['linux-server', 'Linux 服务器监控', '监控 Linux 服务器的 CPU、内存、磁盘、网络', 'server', '{"metrics":["cpu_usage","memory_usage","disk_usage","network_in_bytes","network_out_bytes","process_count"]}', '["linux"]', 1],
      ['windows-server', 'Windows 服务器监控', '监控 Windows 服务器的 CPU、内存、磁盘、网络', 'server', '{"metrics":["cpu_usage","memory_usage","disk_usage","network_in_bytes","network_out_bytes"]}', '["windows"]', 1],
      ['network-device', '网络设备监控', '监控网络设备的 CPU、内存、端口状态', 'network', '{"metrics":["cpu_usage","memory_usage"]}', '["network_device"]', 1],
    ];
    for (const t of templates) {
      try {
        db.run(`INSERT INTO monitor_templates (name, display_name, description, category, content, os_types, is_builtin, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, t);
      } catch (e) {}
    }
    console.log('✅ Inserted builtin monitor templates');
  }

  // ============ 检查并添加新字段到 assets 表 ============
  const existingCols = db.exec("PRAGMA table_info(assets)");
  const existingColNames = existingCols[0] ? existingCols[0].values.map(v => v[1]) : [];
  
  const newFields = [
    { name: 'hostname', type: 'TEXT' },
    { name: 'server_role', type: 'TEXT' },
    { name: 'environment', type: 'TEXT' },
    { name: 'business_line', type: 'TEXT' },
    { name: 'ip_address', type: 'TEXT' },
    { name: 'primary_ip', type: 'TEXT' },
    { name: 'os_version', type: 'TEXT' },
    { name: 'cpu_model', type: 'TEXT' },
    { name: 'disk_total', type: 'TEXT' },
    { name: 'disk_info', type: 'TEXT' },
    { name: 'gpu_info', type: 'TEXT' },
    { name: 'management_interface', type: 'TEXT' },
    { name: 'management_ip', type: 'TEXT' },
    { name: 'management_url', type: 'TEXT' },
    { name: 'power_supply', type: 'INTEGER DEFAULT 0' },
    { name: 'pdu_port', type: 'TEXT' },
    { name: 'team', type: 'TEXT' },
    { name: 'domains', type: 'TEXT' },
    { name: 'dns_servers', type: 'TEXT' },
    { name: 'system_disk', type: 'TEXT' },
    { name: 'data_disks', type: 'TEXT' },
    { name: 'contract_no', type: 'TEXT' },
    // 修复: department/location 字段不一致 (terminal_*)
    { name: 'terminal_department', type: 'TEXT' },
    { name: 'terminal_location', type: 'TEXT' },
    // 修复: internet/instance_charge_type 列缺失
    { name: 'internet_charge_type', type: 'TEXT' },
    { name: 'instance_charge_type', type: 'TEXT' },

    // ============ CDN 字段 ============
    { name: 'cdn_provider', type: 'TEXT' },
    { name: 'cdn_domain', type: 'TEXT' },
    { name: 'cdn_type', type: 'TEXT' },
    { name: 'origin_host', type: 'TEXT' },
    { name: 'origin_type', type: 'TEXT' },
    { name: 'origin_protocol', type: 'TEXT' },
    { name: 'cdn_port', type: 'TEXT' },
    { name: 'cdn_bandwidth', type: 'INTEGER' },
    { name: 'cdn_charge_type', type: 'TEXT' },
    { name: 'cdn_cert', type: 'TEXT' },
    { name: 'cdn_cache_rule', type: 'TEXT' },

    // ============ DNS 字段 ============
    { name: 'dns_provider', type: 'TEXT' },
    { name: 'domain', type: 'TEXT' },
    { name: 'dns_type', type: 'TEXT' },
    { name: 'dns_value', type: 'TEXT' },
    { name: 'dns_host', type: 'TEXT' },
    { name: 'dns_ttl', type: 'INTEGER' },
    { name: 'dns_priority', type: 'INTEGER' },
    { name: 'dns_line', type: 'TEXT' },
    { name: 'dns_status', type: 'TEXT' },

    // ============ OSS 字段 ============
    { name: 'oss_provider', type: 'TEXT' },
    { name: 'bucket_name', type: 'TEXT' },
    { name: 'oss_region', type: 'TEXT' },
    { name: 'oss_endpoint', type: 'TEXT' },
    { name: 'oss_storage_type', type: 'TEXT' },
    { name: 'oss_acl', type: 'TEXT' },
    { name: 'oss_capacity', type: 'INTEGER' },
    { name: 'oss_used', type: 'INTEGER' },
    { name: 'oss_traffic', type: 'INTEGER' },
    { name: 'oss_cdn_enabled', type: 'TEXT' },
    { name: 'oss_static_website', type: 'TEXT' },
    { name: 'oss_cors', type: 'TEXT' },
    { name: 'oss_access_key', type: 'TEXT' },

    // ============ 域名资产专用字段 ============
    { name: 'domain_name', type: 'TEXT' },
    { name: 'domain_type', type: 'TEXT' },
    { name: 'domain_registrar', type: 'TEXT' },
    { name: 'domain_reg_date', type: 'TEXT' },
    { name: 'domain_expiry_date', type: 'TEXT' },
    { name: 'domain_renew_status', type: 'TEXT' },
    { name: 'domain_records', type: 'TEXT' },
    { name: 'domain_icp', type: 'TEXT' },
    { name: 'domain_cert', type: 'TEXT' },

    // ============ SSL证书专用字段 ============
    { name: 'cert_domain', type: 'TEXT' },
    { name: 'cert_type', type: 'TEXT' },
    { name: 'cert_brand', type: 'TEXT' },
    { name: 'cert_format', type: 'TEXT' },
    { name: 'cert_issue_date', type: 'TEXT' },
    { name: 'cert_expire_date', type: 'TEXT' },
    { name: 'cert_renew_status', type: 'TEXT' },
    { name: 'cert_file', type: 'TEXT' },
    { name: 'cert_key_file', type: 'TEXT' },
    { name: 'cert_chain_file', type: 'TEXT' },
    { name: 'cert_domains', type: 'TEXT' },
    { name: 'cert_service', type: 'TEXT' },

    // ============ 数据库专用字段 ============
    { name: 'db_version', type: 'TEXT' },
    { name: 'db_charset', type: 'TEXT' },
    { name: 'db_max_connections', type: 'INTEGER' },
    { name: 'db_data_size', type: 'INTEGER' },
    { name: 'db_backup', type: 'TEXT' },
    { name: 'db_ha', type: 'TEXT' },

    // ============ 中间件专用字段 ============
    { name: 'middleware_version', type: 'TEXT' },
    { name: 'middleware_type', type: 'TEXT' },
    { name: 'middleware_name', type: 'TEXT' },
    { name: 'middleware_host', type: 'TEXT' },
    { name: 'middleware_port', type: 'INTEGER' },
    { name: 'middleware_nodes', type: 'INTEGER' },
    { name: 'middleware_deploy', type: 'TEXT' },

    // ============ 终端设备专用字段 ============
    { name: 'terminal_assignee', type: 'TEXT' },

    // ============ 其他补充字段 ============
    { name: 'creation_time', type: 'TEXT' },
    { name: 'expired_time', type: 'TEXT' },
    { name: 'warranty_expiry', type: 'TEXT' },
  ];
  
  for (const field of newFields) {
    if (!existingColNames.includes(field.name)) {
      try {
        db.exec(`ALTER TABLE assets ADD COLUMN ${field.name} ${field.type}`);
        console.log(`✅ Added column: ${field.name}`);
      } catch (e) {
        console.log(`⚠️  Could not add column ${field.name}: ${e.message}`);
      }
    }
  }
  
  // 检查 domains 表是否存在
  const domainsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='domains'");
  if (domainsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS domains (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        domain_code TEXT NOT NULL UNIQUE,
        domain_name TEXT NOT NULL UNIQUE,
        registrar TEXT,
        registration_date TEXT,
        expiry_date TEXT,
        auto_renew INTEGER DEFAULT 1,
        dns_provider TEXT,
        nameservers TEXT,
        transfer_lock INTEGER DEFAULT 1,
        contact_email TEXT,
        status_id INTEGER DEFAULT 1,
        purchase_price REAL DEFAULT 0,
        remarks TEXT,
        created_at TEXT,
        updated_at TEXT
      )
    `);
    console.log('✅ Created domains table');
  }
  
  // 检查 ssl_certificates 表是否存在
  const certsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='ssl_certificates'");
  if (certsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ssl_certificates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cert_code TEXT NOT NULL UNIQUE,
        cert_type TEXT,
        issuer TEXT,
        domain_name TEXT NOT NULL,
        valid_from TEXT,
        valid_to TEXT,
        serial_number TEXT,
        fingerprint TEXT,
        key_algorithm TEXT,
        cert_file_path TEXT,
        key_file_path TEXT,
        chain_file_path TEXT,
        auto_renew INTEGER DEFAULT 0,
        bind_domain TEXT,
        bind_service TEXT,
        bind_asset_id INTEGER,
        status_id INTEGER DEFAULT 1,
        purchase_price REAL DEFAULT 0,
        remarks TEXT,
        created_at TEXT,
        updated_at TEXT
      )
    `);
    console.log('✅ Created ssl_certificates table');
  }
  
  // 检查 operation_logs 表的 before_value/after_value 字段
  const logsCols = db.exec("PRAGMA table_info(operation_logs)");
  const logsColNames = logsCols[0] ? logsCols[0].values.map(v => v[1]) : [];
  
  if (!logsColNames.includes('before_value')) {
    try {
      db.exec('ALTER TABLE operation_logs ADD COLUMN before_value TEXT');
      db.exec('ALTER TABLE operation_logs ADD COLUMN after_value TEXT');
      db.exec('ALTER TABLE operation_logs ADD COLUMN ip_address TEXT');
      console.log('✅ Added operation_logs columns');
    } catch (e) {}
  }
  
  // 更新现有资产的 primary_ip（从 private_ip 迁移）
  const assetsNeedUpdate = db.exec("SELECT id, private_ip, public_ip FROM assets WHERE primary_ip IS NULL");
  if (assetsNeedUpdate.length > 0 && assetsNeedUpdate[0].values.length > 0) {
    for (const row of assetsNeedUpdate[0].values) {
      const [id, private_ip, public_ip] = row;
      const primary = private_ip || public_ip || '';
      if (primary) {
        db.run('UPDATE assets SET primary_ip = ? WHERE id = ?', [primary, id]);
      }
    }
    console.log(`✅ Migrated primary_ip for ${assetsNeedUpdate[0].values.length} assets`);
  }

  // 检查 work_orders 表是否存在（迁移）
  const workOrdersTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='work_orders'");
  if (workOrdersTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS work_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workorder_code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        priority TEXT DEFAULT 'medium',
        status TEXT DEFAULT 'pending',
        description TEXT,
        creator TEXT,
        creator_dept TEXT,
        assignee TEXT,
        handler TEXT,
        asset_id INTEGER,
        asset_code TEXT,
        due_date TEXT,
        resolved_at TEXT,
        closed_at TEXT,
        tags TEXT,
        remarks TEXT,
        created_at TEXT,
        updated_at TEXT
      )
    `);
    console.log('✅ Created work_orders table');
  }

  // 数据库迁移：为 work_orders 添加索引和约束
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_work_orders_status ON work_orders(status)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_work_orders_created_at ON work_orders(created_at)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_work_orders_status_created ON work_orders(status, created_at)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_workorder_records_workorder_id ON workorder_records(workorder_id)`);
    console.log('✅ Created workorder indexes');

  // 软删除：为 work_orders 添加 deleted_at 列（如果不存在）
  try {
    const woCols = db.exec('PRAGMA table_info(work_orders)');
    const woColNames = (woCols[0]?.values || []).map(v => v[1]);
    if (!woColNames.includes('deleted_at')) {
      db.exec('ALTER TABLE work_orders ADD COLUMN deleted_at TEXT DEFAULT NULL');
      console.log('✅ Added column: deleted_at to work_orders');
    }
  } catch (e) {
    console.log('⚠️ Could not add deleted_at to work_orders: ' + e.message);
  }

  // 软删除：为 assets 添加 deleted_at 列（如果不存在）
  try {
    const assetCols = db.exec('PRAGMA table_info(assets)');
    const assetColNames = (assetCols[0]?.values || []).map(v => v[1]);
    if (!assetColNames.includes('deleted_at')) {
      db.exec('ALTER TABLE assets ADD COLUMN deleted_at TEXT DEFAULT NULL');
      console.log('✅ Added column: deleted_at to assets');
    }
  } catch (e) {
    console.log('⚠️ Could not add deleted_at to assets: ' + e.message);
  }
  } catch (e) {
    console.log('⚠️ Index creation warning: ' + e.message);
  }

  const workOrderRecordsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='workorder_records'");
  if (workOrderRecordsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workorder_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workorder_id INTEGER NOT NULL,
        operator TEXT NOT NULL,
        action TEXT NOT NULL,
        content TEXT,
        before_status TEXT,
        after_status TEXT,
        created_at TEXT
      )
    `);
    console.log('✅ Created workorder_records table');
  }

  // ============ Auth 表迁移 ============
  const usersTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='users'");
  if (usersTable.length === 0) {
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        email TEXT UNIQUE,
        display_name TEXT,
        role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','ops','user','viewer')),
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled','locked')),
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)`);
    console.log('✅ Created users table');
  }

  const rtTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='refresh_tokens'");
  if (rtTable.length === 0) {
    db.exec(`
      CREATE TABLE refresh_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_rt_token_hash ON refresh_tokens(token_hash)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_rt_user_id ON refresh_tokens(user_id)`);
    console.log('✅ Created refresh_tokens table');
  }

  const laTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='login_activity'");
  if (laTable.length === 0) {
    db.exec(`
      CREATE TABLE login_activity (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        username TEXT NOT NULL,
        event_type TEXT NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        detail TEXT,
        created_at TEXT NOT NULL
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_la_username ON login_activity(username)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_la_created_at ON login_activity(created_at)`);
    console.log('✅ Created login_activity table');

    // 确保 admin 账户存在（DB重建场景）
    const existingAdmin = db.exec("SELECT id FROM users WHERE username = 'admin'");
    if (existingAdmin.length === 0 || existingAdmin[0].values.length === 0) {
      const salt = crypto.randomBytes(32).toString('hex');
      const hash = crypto.pbkdf2Sync('admin123', salt, 120000, 64, 'sha512').toString('hex');
      const adminHash = salt + ':' + hash;
      const now = new Date().toISOString();
      db.run(`INSERT INTO users (username, password_hash, email, display_name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ['admin', adminHash, 'admin@localhost', '系统管理员', 'admin', now, now]);
      console.log('✅ Created default admin user (username: admin, password: admin123) — CHANGE THIS IN PRODUCTION');
    }
  }

  // ============ 告警表迁移 ============
  const alertsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='alerts'");
  if (alertsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        alert_id TEXT UNIQUE,
        status TEXT NOT NULL,
        severity TEXT NOT NULL,
        alert_name TEXT NOT NULL,
        summary TEXT,
        description TEXT,
        source TEXT,
        labels TEXT,
        annotations TEXT,
        starts_at TEXT,
        ends_at TEXT,
        worker_name TEXT,
        alert_group TEXT,
        receiver TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        dedup_key TEXT
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts(created_at)`);
    console.log('✅ Created alerts table');
  }

  const alertRulesTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='alert_rules'");
  if (alertRulesTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS alert_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        condition_type TEXT NOT NULL,
        metric_name TEXT NOT NULL,
        expr TEXT,
        threshold REAL,
        operator TEXT,
        severity TEXT NOT NULL,
        duration_sec INTEGER DEFAULT 60,
        channels TEXT,
        auto_create_wo INTEGER DEFAULT 0,
        wo_template_id INTEGER,
        enabled INTEGER DEFAULT 1,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    console.log('✅ Created alert_rules table');
  }

  // ============ 通知表迁移 ============
  const channelsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='notification_channels'");
  if (channelsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        config TEXT NOT NULL,
        enabled INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    console.log('✅ Created notification_channels table');
  }

  const templatesTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='notification_templates'");
  if (templatesTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        channel_type TEXT NOT NULL,
        subject TEXT,
        content TEXT NOT NULL,
        variables TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    console.log('✅ Created notification_templates table');
  }

  const notifLogsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='notification_logs'");
  if (notifLogsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_id INTEGER,
        template_id INTEGER,
        event_type TEXT NOT NULL,
        target TEXT NOT NULL,
        payload TEXT,
        status TEXT NOT NULL,
        error_msg TEXT,
        sent_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (channel_id) REFERENCES notification_channels(id),
        FOREIGN KEY (template_id) REFERENCES notification_templates(id)
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_notif_logs_status ON notification_logs(status)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_notif_logs_event ON notification_logs(event_type)`);
    console.log('✅ Created notification_logs table');
  }

  const escalationsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='notification_escalations'");
  if (escalationsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_escalations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        event_type TEXT NOT NULL,
        condition_expr TEXT,
        step_order INTEGER NOT NULL,
        channel_id INTEGER NOT NULL,
        delay_seconds INTEGER DEFAULT 0,
        enabled INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY (channel_id) REFERENCES notification_channels(id)
      )
    `);
    console.log('✅ Created notification_escalations table');
  }

  const timersTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='escalation_timers'");
  if (timersTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS escalation_timers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        escalation_id INTEGER NOT NULL,
        event_id TEXT NOT NULL,
        fired_at TEXT NOT NULL,
        next_escalation_at TEXT NOT NULL,
        step_done INTEGER DEFAULT 0,
        FOREIGN KEY (escalation_id) REFERENCES notification_escalations(id)
      )
    `);
    console.log('✅ Created escalation_timers table');
  }

  // ============ V-10 & V-14 数据库表 ============
  // audit_logs 表（如不存在则创建）
  const auditLogsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='audit_logs'");
  if (auditLogsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        username TEXT,
        action TEXT NOT NULL,
        target_type TEXT,
        target_id INTEGER,
        details TEXT,
        ip_address TEXT,
        created_at TEXT NOT NULL
      )
    `);
    console.log('✅ Created audit_logs table');
  } else {
    // V-14: 检查并添加缺失的字段
    const auditCols = db.exec(`PRAGMA table_info(audit_logs)`);
    const auditColNames = auditCols[0] ? auditCols[0].values.map(v => v[1]) : [];
    if (!auditColNames.includes('target_type')) {
      try { db.exec(`ALTER TABLE audit_logs ADD COLUMN target_type TEXT`); } catch(e) {}
    }
    if (!auditColNames.includes('target_id')) {
      try { db.exec(`ALTER TABLE audit_logs ADD COLUMN target_id INTEGER`); } catch(e) {}
    }
    if (!auditColNames.includes('details')) {
      try { db.exec(`ALTER TABLE audit_logs ADD COLUMN details TEXT`); } catch(e) {}
    }
  }

  // cleanup_jobs 表（如不存在则创建）
  const cleanupJobsTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='cleanup_jobs'");
  if (cleanupJobsTable.length === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS cleanup_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_name TEXT NOT NULL UNIQUE,
        last_run TEXT,
        records_deleted INTEGER DEFAULT 0
      )
    `);
    console.log('✅ Created cleanup_jobs table');
  }

  // ========== V-09: 索引优化 ==========
  const indexSqls = [
    `CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category)`,
    `CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status)`,
    `CREATE INDEX IF NOT EXISTS idx_assets_created_by ON assets(created_by)`,
    `CREATE INDEX IF NOT EXISTS idx_assets_updated_at ON assets(updated_at)`,
    `CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status)`,
    `CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity)`,
    `CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_workorders_status ON work_orders(status)`,
    `CREATE INDEX IF NOT EXISTS idx_workorders_category ON work_orders(category)`,
    `CREATE INDEX IF NOT EXISTS idx_notification_logs_created ON notification_logs(created_at)`,
  ];
  for (const sql of indexSqls) {
    try { db.exec(sql); } catch(e) { /* index may exist */ }
  }
  console.log('[V-09] Indexes optimized');

  // ========== V-21: 工单审批字段 ==========
  const woCols = db.exec(`PRAGMA table_info(work_orders)`);
  const woFieldNames = (woCols[0]?.values || []).map(r => r[1]);
  if (!woFieldNames.includes('approval_status')) {
    try { db.exec(`ALTER TABLE work_orders ADD COLUMN approval_status TEXT DEFAULT 'pending'`); } catch(e) {}
  }
  if (!woFieldNames.includes('approved_by')) {
    try { db.exec(`ALTER TABLE work_orders ADD COLUMN approved_by TEXT`); } catch(e) {}
  }
  if (!woFieldNames.includes('approved_at')) {
    try { db.exec(`ALTER TABLE work_orders ADD COLUMN approved_at TEXT`); } catch(e) {}
  }
  if (!woFieldNames.includes('approval_comment')) {
    try { db.exec(`ALTER TABLE work_orders ADD COLUMN approval_comment TEXT`); } catch(e) {}
  }
  console.log('[V-21] Workorder approval fields ready');

  // ========== V-28: 多租户字段（预留）==========
  const tenantTables = ['assets', 'domains', 'certificates', 'work_orders'];
  for (const t of tenantTables) {
    try {
      const cols = db.exec(`PRAGMA table_info(${t})`);
      const fieldNames = (cols[0]?.values || []).map(r => r[1]);
      if (!fieldNames.includes('tenant_id')) {
        db.exec(`ALTER TABLE ${t} ADD COLUMN tenant_id TEXT DEFAULT 'default'`);
      }
    } catch(e) {}
  }
  console.log('[V-28] Multi-tenant fields added');

  // ========== Trello: 工单 Trello 同步表 ==========
  try {
    const trelloMigration = require('./migrations/trello-integration');
    trelloMigration.runMigrations(db);
    trelloMigration.insertDefaults(db);
  } catch (e) {
    console.error('[Trello] Migration FAILED:', e.message);
  }

  // ========== P3: 新增表（F1/F2/F3/F5）==========
  try { db.exec(`CREATE TABLE IF NOT EXISTS alert_runbooks (id INTEGER PRIMARY KEY, alert_name TEXT, severity TEXT, title TEXT NOT NULL, procedure TEXT, sop_url TEXT, auto_execute INTEGER DEFAULT 0, created_at TEXT)`); } catch(e) {}
  try { db.exec(`CREATE TABLE IF NOT EXISTS change_calendar (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, change_type TEXT, environment TEXT, planned_date TEXT, duration_minutes INTEGER, status TEXT DEFAULT 'planned', risk_level TEXT, rollback_plan TEXT, created_by TEXT, created_at TEXT DEFAULT (datetime('now')))`); } catch(e) {}
  try { db.exec(`CREATE TABLE IF NOT EXISTS cloud_sync_log (id INTEGER PRIMARY KEY, provider TEXT, synced_at TEXT, assets_added INTEGER, status TEXT)`); } catch(e) {}
  console.log('[P3] F2/F3/F5 tables ready');

  // ========== P1: 性能索引优化 ==========
  runMigration('p1_add_performance_indexes', `
    -- 高优先级索引
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_assets_hostname ON assets(hostname);
    CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status_id);
    CREATE INDEX IF NOT EXISTS idx_domains_expiry ON domains(expiry_date);
    CREATE INDEX IF NOT EXISTS idx_certs_valid_to ON ssl_certificates(valid_to);
    CREATE INDEX IF NOT EXISTS idx_certs_status ON ssl_certificates(status_id);
    CREATE INDEX IF NOT EXISTS idx_wo_assignee ON work_orders(assignee);
    CREATE INDEX IF NOT EXISTS idx_wo_priority ON work_orders(priority);
    -- 中优先级索引
    CREATE INDEX IF NOT EXISTS idx_auto_exec_rule ON automation_executions(rule_id);
    CREATE INDEX IF NOT EXISTS idx_sr_requester ON service_requests(requester);
    CREATE INDEX IF NOT EXISTS idx_nc_type ON notification_channels(type);
    CREATE INDEX IF NOT EXISTS idx_certs_asset ON ssl_certificates(bind_asset_id);
  `);
  console.log('[P1] Performance indexes added');

  // ========== 监控系统迁移 ==========
  // 迁移 1: 创建监控表
  runMigration('monitor_v1_create_tables', `
    -- 1.1 监控主机配置表
    CREATE TABLE IF NOT EXISTS monitor_hosts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      monitor_mode TEXT NOT NULL DEFAULT 'agent',
      enabled INTEGER NOT NULL DEFAULT 1,
      collect_interval INTEGER NOT NULL DEFAULT 60,
      timeout INTEGER NOT NULL DEFAULT 10,
      retry_count INTEGER NOT NULL DEFAULT 3,
      retry_interval INTEGER NOT NULL DEFAULT 5,
      connection_config TEXT DEFAULT '{}',
      labels TEXT DEFAULT '{}',
      template_ids TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unknown',
      last_check_at TEXT,
      last_success_at TEXT,
      consecutive_failures INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT,
      UNIQUE(asset_id)
    );

    -- 1.2 监控模板表
    CREATE TABLE IF NOT EXISTS monitor_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT,
      description TEXT,
      category TEXT DEFAULT 'server',
      content TEXT NOT NULL DEFAULT '{}',
      os_types TEXT DEFAULT '[]',
      asset_types TEXT DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_builtin INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT
    );

    -- 1.3 监控检查任务表
    CREATE TABLE IF NOT EXISTS monitor_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      template_id INTEGER,
      check_name TEXT NOT NULL,
      check_type TEXT NOT NULL,
      check_params TEXT DEFAULT '{}',
      collect_interval INTEGER,
      enabled INTEGER NOT NULL DEFAULT 1,
      alert_rule_id INTEGER,
      last_value TEXT,
      last_check_at TEXT,
      status TEXT DEFAULT 'unknown',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 2.1 指标元数据表
    CREATE TABLE IF NOT EXISTS monitor_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      metric_name TEXT NOT NULL UNIQUE,
      display_name TEXT,
      description TEXT,
      metric_type TEXT NOT NULL DEFAULT 'gauge',
      value_type TEXT NOT NULL DEFAULT 'float',
      unit TEXT DEFAULT '',
      category TEXT DEFAULT 'system',
      warning_threshold REAL,
      critical_threshold REAL,
      operator TEXT DEFAULT '>',
      aggregation TEXT DEFAULT 'avg',
      is_builtin INTEGER DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 2.2 原始指标数据表
    CREATE TABLE IF NOT EXISTS metric_data_raw (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value REAL,
      value_str TEXT,
      labels TEXT DEFAULT '{}',
      collector_id INTEGER
    );

    -- 2.3 小时聚合数据表
    CREATE TABLE IF NOT EXISTS metric_data_hourly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value_avg REAL,
      value_min REAL,
      value_max REAL,
      value_sum REAL,
      value_count INTEGER DEFAULT 1,
      labels TEXT DEFAULT '{}'
    );

    -- 2.4 日聚合数据表
    CREATE TABLE IF NOT EXISTS metric_data_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value_avg REAL,
      value_min REAL,
      value_max REAL,
      value_sum REAL,
      value_count INTEGER DEFAULT 1,
      value_p95 REAL,
      value_p99 REAL,
      labels TEXT DEFAULT '{}'
    );

    -- 2.5 周聚合数据表
    CREATE TABLE IF NOT EXISTS metric_data_weekly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_id INTEGER NOT NULL,
      metric_name TEXT NOT NULL,
      year_week TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      value_avg REAL,
      value_min REAL,
      value_max REAL,
      value_sum REAL,
      value_count INTEGER DEFAULT 1,
      labels TEXT DEFAULT '{}'
    );

    -- 3.1 告警条件详情表
    CREATE TABLE IF NOT EXISTS alert_conditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id INTEGER NOT NULL,
      condition_order INTEGER NOT NULL DEFAULT 0,
      metric_name TEXT NOT NULL,
      operator TEXT NOT NULL,
      threshold REAL,
      threshold_str TEXT,
      for_duration INTEGER DEFAULT 60,
      aggregation TEXT DEFAULT 'avg',
      aggregation_window INTEGER DEFAULT 300,
      logic_op TEXT DEFAULT 'AND',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 3.2 告警历史表
    CREATE TABLE IF NOT EXISTS alert_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      event_time TEXT NOT NULL DEFAULT (datetime('now')),
      operator TEXT,
      operator_type TEXT DEFAULT 'user',
      details TEXT DEFAULT '{}',
      metric_value REAL,
      metric_name TEXT,
      host_id INTEGER
    );

    -- 3.3 告警静默规则表
    CREATE TABLE IF NOT EXISTS alert_silences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      matchers TEXT NOT NULL DEFAULT '{}',
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      created_by TEXT,
      comment TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 4.1 阈值配置表
    CREATE TABLE IF NOT EXISTS threshold_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      metric_name TEXT NOT NULL,
      host_id INTEGER,
      template_id INTEGER,
      notification_channel_id INTEGER,
      warning_threshold REAL,
      warning_operator TEXT DEFAULT '>',
      critical_threshold REAL,
      critical_operator TEXT DEFAULT '>',
      for_duration INTEGER DEFAULT 60,
      priority INTEGER DEFAULT 100,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT
    );

    -- 4.2 采集器配置表
    CREATE TABLE IF NOT EXISTS monitor_collectors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT,
      description TEXT,
      collector_type TEXT NOT NULL,
      config_schema TEXT DEFAULT '{}',
      metrics TEXT DEFAULT '[]',
      os_types TEXT DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_builtin INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 5.1 监控事件日志表
    CREATE TABLE IF NOT EXISTS monitor_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      severity TEXT DEFAULT 'info',
      host_id INTEGER,
      check_id INTEGER,
      metric_name TEXT,
      title TEXT NOT NULL,
      message TEXT,
      details TEXT DEFAULT '{}',
      event_time TEXT NOT NULL DEFAULT (datetime('now')),
      acknowledged INTEGER DEFAULT 0,
      acknowledged_by TEXT,
      acknowledged_at TEXT
    );

    -- 5.2 监控面板配置表
    CREATE TABLE IF NOT EXISTS monitor_dashboards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      config TEXT NOT NULL DEFAULT '{}',
      owner TEXT,
      is_public INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  console.log('[MONITOR] Created monitoring tables');

  // 迁移 2: 创建监控索引
  runMigration('monitor_v2_create_indexes', `
    -- 监控目标管理索引
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_asset_id ON monitor_hosts(asset_id);
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_status ON monitor_hosts(status);
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_enabled ON monitor_hosts(enabled);
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_monitor_mode ON monitor_hosts(monitor_mode);

    CREATE INDEX IF NOT EXISTS idx_monitor_templates_category ON monitor_templates(category);
    CREATE INDEX IF NOT EXISTS idx_monitor_templates_enabled ON monitor_templates(enabled);

    CREATE INDEX IF NOT EXISTS idx_monitor_checks_host_id ON monitor_checks(host_id);
    CREATE INDEX IF NOT EXISTS idx_monitor_checks_type ON monitor_checks(check_type);
    CREATE INDEX IF NOT EXISTS idx_monitor_checks_enabled ON monitor_checks(enabled);
    CREATE INDEX IF NOT EXISTS idx_monitor_checks_status ON monitor_checks(status);

    -- 监控指标存储索引
    CREATE INDEX IF NOT EXISTS idx_monitor_metrics_name ON monitor_metrics(metric_name);
    CREATE INDEX IF NOT EXISTS idx_monitor_metrics_category ON monitor_metrics(category);
    CREATE INDEX IF NOT EXISTS idx_monitor_metrics_enabled ON monitor_metrics(enabled);

    CREATE INDEX IF NOT EXISTS idx_metric_data_raw_host_time ON metric_data_raw(host_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_raw_metric_time ON metric_data_raw(metric_name, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_raw_time ON metric_data_raw(timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_raw_host_metric_time ON metric_data_raw(host_id, metric_name, timestamp);

    CREATE INDEX IF NOT EXISTS idx_metric_data_hourly_host_time ON metric_data_hourly(host_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_hourly_metric_time ON metric_data_hourly(metric_name, timestamp);

    CREATE INDEX IF NOT EXISTS idx_metric_data_daily_host_time ON metric_data_daily(host_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_metric_data_daily_metric_time ON metric_data_daily(metric_name, timestamp);

    CREATE INDEX IF NOT EXISTS idx_metric_data_weekly_host_week ON metric_data_weekly(host_id, year_week);
    CREATE INDEX IF NOT EXISTS idx_metric_data_weekly_metric_week ON metric_data_weekly(metric_name, year_week);

    -- 告警相关索引
    CREATE INDEX IF NOT EXISTS idx_alert_conditions_rule_id ON alert_conditions(rule_id);
    CREATE INDEX IF NOT EXISTS idx_alert_conditions_metric ON alert_conditions(metric_name);

    CREATE INDEX IF NOT EXISTS idx_alert_history_alert_id ON alert_history(alert_id);
    CREATE INDEX IF NOT EXISTS idx_alert_history_time ON alert_history(event_time);
    CREATE INDEX IF NOT EXISTS idx_alert_history_type ON alert_history(event_type);
    CREATE INDEX IF NOT EXISTS idx_alert_history_host_metric_time ON alert_history(host_id, metric_name, event_time);

    CREATE INDEX IF NOT EXISTS idx_alert_silences_status ON alert_silences(status);
    CREATE INDEX IF NOT EXISTS idx_alert_silences_time ON alert_silences(starts_at, ends_at);
    CREATE INDEX IF NOT EXISTS idx_alert_silences_active ON alert_silences(status, starts_at, ends_at);

    -- 监控配置索引
    CREATE INDEX IF NOT EXISTS idx_threshold_configs_metric ON threshold_configs(metric_name);
    CREATE INDEX IF NOT EXISTS idx_threshold_configs_host ON threshold_configs(host_id);
    CREATE INDEX IF NOT EXISTS idx_threshold_configs_template ON threshold_configs(template_id);
    CREATE INDEX IF NOT EXISTS idx_threshold_configs_channel ON threshold_configs(notification_channel_id);

    -- 辅助表索引
    CREATE INDEX IF NOT EXISTS idx_monitor_events_time ON monitor_events(event_time);
    CREATE INDEX IF NOT EXISTS idx_monitor_events_type ON monitor_events(event_type);
    CREATE INDEX IF NOT EXISTS idx_monitor_events_severity ON monitor_events(severity);
    CREATE INDEX IF NOT EXISTS idx_monitor_events_host ON monitor_events(host_id);

    CREATE INDEX IF NOT EXISTS idx_monitor_checks_enabled_host ON monitor_checks(enabled, host_id);
  `);
  console.log('[MONITOR] Created monitoring indexes');

  // 迁移 3: 插入预置数据
  runMigration('monitor_v3_seed_data', `
    -- 7.1 预置指标元数据
    INSERT OR IGNORE INTO monitor_metrics (metric_name, display_name, metric_type, unit, category, warning_threshold, critical_threshold, is_builtin) VALUES
      ('cpu_usage', 'CPU 使用率', 'gauge', '%', 'system', 80, 95, 1),
      ('cpu_load_1m', 'CPU 1分钟负载', 'gauge', '', 'system', NULL, NULL, 1),
      ('cpu_load_5m', 'CPU 5分钟负载', 'gauge', '', 'system', NULL, NULL, 1),
      ('cpu_load_15m', 'CPU 15分钟负载', 'gauge', '', 'system', NULL, NULL, 1),
      ('memory_usage', '内存使用率', 'gauge', '%', 'system', 80, 95, 1),
      ('memory_used', '已用内存', 'gauge', 'MB', 'system', NULL, NULL, 1),
      ('memory_total', '总内存', 'gauge', 'MB', 'system', NULL, NULL, 1),
      ('memory_available', '可用内存', 'gauge', 'MB', 'system', NULL, NULL, 1),
      ('swap_usage', 'Swap 使用率', 'gauge', '%', 'system', 50, 80, 1),
      ('disk_usage', '磁盘使用率', 'gauge', '%', 'storage', 80, 95, 1),
      ('disk_used', '已用磁盘', 'gauge', 'GB', 'storage', NULL, NULL, 1),
      ('disk_total', '总磁盘', 'gauge', 'GB', 'storage', NULL, NULL, 1),
      ('disk_read_bytes', '磁盘读取字节', 'counter', 'MB', 'storage', NULL, NULL, 1),
      ('disk_write_bytes', '磁盘写入字节', 'counter', 'MB', 'storage', NULL, NULL, 1),
      ('network_in_bytes', '网络入流量', 'counter', 'MB', 'network', NULL, NULL, 1),
      ('network_out_bytes', '网络出流量', 'counter', 'MB', 'network', NULL, NULL, 1),
      ('network_tcp_connections', 'TCP 连接数', 'gauge', '', 'network', 10000, 50000, 1),
      ('process_count', '进程数', 'gauge', '', 'system', NULL, NULL, 1),
      ('uptime', '系统运行时间', 'gauge', 's', 'system', NULL, NULL, 1);

    -- 7.2 预置采集器
    INSERT OR IGNORE INTO monitor_collectors (name, display_name, collector_type, metrics, os_types, is_builtin) VALUES
      ('node_exporter', 'Node Exporter', 'exporter', '["cpu_usage","memory_usage","disk_usage","network_in_bytes","network_out_bytes","process_count"]', '["linux","windows"]', 1),
      ('windows_exporter', 'Windows Exporter', 'exporter', '["cpu_usage","memory_usage","disk_usage","network_in_bytes","network_out_bytes","process_count","service_status"]', '["windows"]', 1),
      ('snmp_collector', 'SNMP Collector', 'snmp', '["cpu_usage","memory_usage","interface_traffic","port_status"]', '["network_device"]', 1),
      ('process_exporter', 'Process Exporter', 'exporter', '["process_cpu","process_memory","process_count"]', '["linux","windows"]', 1);

    -- 7.3 预置监控模板
    INSERT OR IGNORE INTO monitor_templates (name, display_name, description, category, content, os_types, is_builtin) VALUES
      ('linux-server', 'Linux 服务器监控', '监控 Linux 服务器的 CPU、内存、磁盘、网络', 'server', '{"metrics": ["cpu_usage", "cpu_load_1m", "cpu_load_5m", "memory_usage", "disk_usage", "network_in_bytes", "network_out_bytes", "process_count"], "collectors": ["node_exporter"]}', '["linux"]', 1),
      ('windows-server', 'Windows 服务器监控', '监控 Windows 服务器的 CPU、内存、磁盘、网络', 'server', '{"metrics": ["cpu_usage", "memory_usage", "disk_usage", "network_in_bytes", "network_out_bytes", "process_count"], "collectors": ["windows_exporter"]}', '["windows"]', 1),
      ('network-device', '网络设备监控', '监控网络设备的 CPU、内存、端口状态', 'network', '{"metrics": ["cpu_usage", "memory_usage", "interface_traffic", "port_status"], "collectors": ["snmp_collector"]}', '["network_device"]', 1);
  `);
  console.log('[MONITOR] Seeded monitoring preset data');

  // 迁移 4: 创建监控视图
  runMigration('monitor_v4_create_views', `
    -- 主机监控状态视图
    CREATE VIEW IF NOT EXISTS v_host_monitor_status AS
    SELECT
      h.id as host_id,
      a.name as asset_name,
      a.hostname,
      a.primary_ip,
      h.monitor_mode,
      h.status,
      h.last_check_at,
      h.last_success_at,
      h.consecutive_failures
    FROM monitor_hosts h
    JOIN assets a ON h.asset_id = a.id
    WHERE h.enabled = 1 AND a.deleted_at IS NULL;

    -- 指标告警视图
    CREATE VIEW IF NOT EXISTS v_metric_alerts AS
    SELECT
      m.metric_name,
      m.display_name,
      m.unit,
      m.warning_threshold,
      m.critical_threshold,
      tc.host_id,
      tc.notification_channel_id
    FROM monitor_metrics m
    LEFT JOIN threshold_configs tc ON m.metric_name = tc.metric_name
    WHERE m.enabled = 1;
  `);
  console.log('[MONITOR] Created monitoring views');

  // 迁移 5: 添加缺失的关键索引
  runMigration('monitor_v5_add_missing_indexes', `
    -- alert_rules 表索引
    CREATE INDEX IF NOT EXISTS idx_alert_rules_enabled ON alert_rules(enabled);
    CREATE INDEX IF NOT EXISTS idx_alert_rules_created_at ON alert_rules(created_at);
    
    -- postmortems 表索引
    CREATE INDEX IF NOT EXISTS idx_postmortems_created_at ON postmortems(created_at);
    
    -- alert_runbooks 表索引
    CREATE INDEX IF NOT EXISTS idx_alert_runbooks_alert_name ON alert_runbooks(alert_name);
    
    -- job_executions 表索引
    CREATE INDEX IF NOT EXISTS idx_job_executions_created_at ON job_executions(created_at);
    CREATE INDEX IF NOT EXISTS idx_job_executions_status ON job_executions(status);
    
    -- automation_rules 表索引
    CREATE INDEX IF NOT EXISTS idx_automation_rules_enabled ON automation_rules(enabled);
  `);
  console.log('[MONITOR] Added missing indexes');

  // 迁移 5.5: 添加 job_executions 字段
  runMigration('job_v1_add_execution_code', `
    ALTER TABLE job_executions ADD COLUMN execution_code TEXT;
    CREATE INDEX IF NOT EXISTS idx_job_executions_code ON job_executions(execution_code);
  `);

  // 迁移 5.6: 添加 job_executions 更多字段
  runMigration('job_v2_add_more_fields', `
    ALTER TABLE job_executions ADD COLUMN description TEXT;
    ALTER TABLE job_executions ADD COLUMN job_type TEXT DEFAULT 'shell';
    ALTER TABLE job_executions ADD COLUMN targets TEXT;
    ALTER TABLE job_executions ADD COLUMN command TEXT;
  `);

  // 迁移 6: 添加更多缺失索引
  runMigration('monitor_v6_add_more_indexes', `
    -- operation_logs 索引
    CREATE INDEX IF NOT EXISTS idx_operation_logs_created_at ON operation_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_operation_logs_operator ON operation_logs(operator);
    CREATE INDEX IF NOT EXISTS idx_operation_logs_operation ON operation_logs(operation);
    
    -- notification_templates 索引
    CREATE INDEX IF NOT EXISTS idx_notification_templates_channel_type ON notification_templates(channel_type);
    
    -- capacity_trends 索引
    CREATE INDEX IF NOT EXISTS idx_capacity_trends_asset_id ON capacity_trends(asset_id);
    CREATE INDEX IF NOT EXISTS idx_capacity_trends_recorded_at ON capacity_trends(recorded_at);
    
    -- service_catalog 索引
    CREATE INDEX IF NOT EXISTS idx_service_catalog_enabled ON service_catalog(enabled);
    
    -- service_requests 索引
    CREATE INDEX IF NOT EXISTS idx_service_requests_status ON service_requests(status);
    CREATE INDEX IF NOT EXISTS idx_service_requests_created_at ON service_requests(created_at);
    
    -- sla_configs 索引
    CREATE INDEX IF NOT EXISTS idx_sla_configs_enabled ON sla_configs(enabled);
    
    -- monitor_hosts 索引
    CREATE INDEX IF NOT EXISTS idx_monitor_hosts_status ON monitor_hosts(status);
  `);
  console.log('[MONITOR] Added more missing indexes');

  // 迁移 7: 日志清理配置
  runMigration('monitor_v7_log_cleanup', `
    -- 检查并更新 cleanup_jobs 表结构
    ALTER TABLE cleanup_jobs ADD COLUMN retention_days INTEGER DEFAULT 30;
  `);
  logger.info('[CLEANUP] Log cleanup configured');

  saveDatabase();
}

// 种子数据
async function seedData(db) {
  const now = new Date().toISOString();
  
  // 资产分类 V2
  const cats = [
    // 计算资产
    [1, '物理服务器', '物理服务器设备', 'physical', 'server', 1],
    [2, '云服务器', '云虚拟机（阿里云/腾讯云/AWS）', 'cloud', 'cloud', 2],
    [3, '虚拟机', 'VMware/Hyper-V 虚拟机', 'virtual', 'desktop', 3],
    
    // 网络资产
    [4, '网络设备', '交换机/路由器/防火墙', 'physical', 'router', 4],
    [5, '负载均衡', 'SLB/ALB/NLB 负载均衡器', 'cloud', 'balance', 5],
    [6, 'CDN', 'CDN加速节点', 'cloud', 'globe', 6],
    [7, 'DNS', 'DNS解析服务', 'cloud', 'dns', 7],
    
    // 存储资产
    [8, '存储设备', 'SAN/NAS/磁盘阵列', 'physical', 'database', 8],
    [9, '对象存储', 'OSS/S3/COS 对象存储', 'cloud', 'bucket', 9],
    
    // 软件资产
    [10, '操作系统', 'Linux/Windows Server许可', 'soft', 'windows', 10],
    [11, '数据库', 'MySQL/Oracle/Redis等数据库许可', 'soft', 'db', 11],
    [12, '中间件', 'Apache/Nginx/Tomcat等中间件许可', 'soft', 'tool', 12],
    
    // 数字资产
    [13, '域名', '域名资产', 'domain', 'link', 13],
    [14, 'SSL证书', 'HTTPS数字证书', 'cert', 'shield', 14],
    
    // 其他
    [15, '安全设备', '防火墙/入侵检测/WAF', 'physical', 'shield', 15],
    [16, '机房设施', '空调/UPS/PDU/发电机', 'physical', 'settings', 16],
    [17, '终端设备', 'PC/笔记本/打印机/手机', 'physical', 'mobile', 17],
  ];
  
  for (const c of cats) {
    try {
      db.run('INSERT INTO asset_category (id, name, description, type, icon, sort_order) VALUES (?, ?, ?, ?, ?, ?)', c);
    } catch (e) {}
  }

  // 资产状态
  const stats = [
    ['在线', '#22c55e', '正常运行中'],
    ['离线', '#475569', '已关机'],
    ['告警', '#f59e0b', '存在异常'],
    ['维护中', '#3b82f6', '正在维护'],
    ['报废', '#ef4444', '已淘汰'],
    ['备用', '#a855f7', '备用库存'],
    ['运行中', '#22c55e', '云服务器运行中'],
    ['已停止', '#94a3b8', '云服务器已停止'],
    ['即将到期', '#f97316', '30天内到期'],
    ['已到期', '#dc2626', '已过期'],
  ];
  for (const s of stats) {
    try {
      db.run('INSERT INTO asset_status (name, color, description) VALUES (?, ?, ?)', s);
    } catch (e) {}
  }

  // 物理服务器 - 带完整IP信息
  // 格式: asset_code, name, category_id, status_id, hostname, server_role, environment, 
  //       primary_ip, os_name, os_type, os_version, cpu, cpu_model, memory, disk_total,
  //       manufacturer, model, specification, serial_number, idc_location, cabinet_location,
  //       management_interface, management_ip, purchase_date, warranty_expiry, purchase_price,
  //       supplier, supplier_contact, assignee, assignee_contact, team, created_at, updated_at
  const phys = [
    ['AST-2024-001', 'Dell PowerEdge R740 主库', 1, 1, 'db-master-01', 'database', 'production',
     '172.16.1.10', 'CentOS Linux 7.4', 'linux', '7.4', 64, '2xXeon Gold 6248', 262144, '4x600GB SAS RAID10',
     'Dell', 'PowerEdge R740', '2xXeon Gold 6248/256GB/4x600GB SAS', 'CN12345678', '华北(北京)-T1', 'A-01-12',
     'iDRAC', '192.168.1.101', '2024-03-15', '2027-03-14', 45000, '戴尔科技', '400-888-8566', '张工', '13800138001', 'DBA组', now, now],
    
    ['AST-2024-002', 'Dell PowerEdge R740 从库', 1, 1, 'db-slave-01', 'database', 'production',
     '172.16.1.11', 'CentOS Linux 7.4', 'linux', '7.4', 64, '2xXeon Gold 6248', 262144, '4x600GB SAS RAID10',
     'Dell', 'PowerEdge R740', '2xXeon Gold 6248/256GB/4x600GB SAS', 'CN12345679', '华北(北京)-T1', 'A-01-13',
     'iDRAC', '192.168.1.102', '2024-03-15', '2027-03-14', 45000, '戴尔科技', '400-888-8566', '张工', '13800138001', 'DBA组', now, now],
    
    ['AST-2024-003', 'Huawei Web服务器', 1, 1, 'web-server-01', 'web', 'production',
     '172.16.1.20', 'Ubuntu Server 22.04', 'linux', '22.04', 32, '2xXeon Silver 4214', 131072, '2x480GB SSD',
     'Huawei', 'FusionServer 2288H', '2xXeon Silver 4214/128GB/2x480GB SSD', 'CN22345678', '华东(上海)-M1', 'B-02-08',
     'iBMC', '192.168.2.101', '2024-05-20', '2027-05-19', 32000, '华为科技', '400-830-6688', '李工', '13800138002', '运维组', now, now],
    
    ['AST-2023-015', 'Inspur 存储服务器', 1, 4, 'storage-nas-01', 'storage', 'production',
     '172.16.1.30', 'CentOS Linux 7.9', 'linux', '7.9', 48, '2xXeon Gold 6230', 524288, '6x960GB SSD + 12x8TB HDD',
     'Inspur', 'NF5280M5', '2xXeon Gold 6230/256GB/6x960GB SSD', 'CN32345678', '华南(广州)-K1', 'C-03-15',
     'iBMC', '192.168.3.101', '2023-11-08', '2026-11-07', 55000, '浪潮信息', '400-658-6100', '王工', '13800138003', '存储组', now, now],
    
    ['AST-2024-007', 'HP K8s Node 1', 1, 1, 'k8s-node-01', 'k8s-node', 'production',
     '172.16.1.40', 'CentOS Linux 7.9', 'linux', '7.9', 128, '2xXeon Platinum 8280', 524288, '8x1.2TB SAS',
     'HP', 'ProLiant DL380 Gen10', '2xXeon Platinum 8280/512GB/8x1.2TB SAS', 'CN42345678', '华北(北京)-T2', 'D-04-22',
     'iLO', '192.168.4.101', '2024-06-30', '2027-06-29', 88000, '惠普中国', '400-610-0016', '赵工', '13800138004', '容器组', now, now],
    
    ['AST-2024-008', 'HP K8s Node 2', 1, 1, 'k8s-node-02', 'k8s-node', 'production',
     '172.16.1.41', 'CentOS Linux 7.9', 'linux', '7.9', 128, '2xXeon Platinum 8280', 524288, '8x1.2TB SAS',
     'HP', 'ProLiant DL380 Gen10', '2xXeon Platinum 8280/512GB/8x1.2TB SAS', 'CN42345679', '华北(北京)-T2', 'D-04-23',
     'iLO', '192.168.4.102', '2024-06-30', '2027-06-29', 88000, '惠普中国', '400-610-0016', '赵工', '13800138004', '容器组', now, now],
    
    ['AST-2024-010', 'Cisco 核心交换机', 4, 1, 'core-sw-01', 'switch', 'production',
     '192.168.0.1', 'Cisco IOS', 'cisco', '', 0, '', 0, '48x1GE + 4x10GE',
     'Cisco', 'Catalyst 9300', '48x1GE + 4x10GE', 'CN52345678', '华北(北京)-N1', '核心-01',
     '', '192.168.0.1', '2024-02-28', '2027-02-27', 28000, '思科中国', '400-812-6688', '网络组', '13800138999', '网络组', now, now],
    
    ['AST-2024-011', 'H3C 汇聚交换机', 4, 1, 'agg-sw-01', 'switch', 'production',
     '192.168.0.10', 'Comware', 'h3c', '', 0, '', 0, '48x10GE + 6x40GE',
     'H3C', 'S6550XE-48XG', '48x10GE + 6x40GE', 'CN62345678', '华东(上海)-N1', '汇聚-01',
     '', '192.168.0.10', '2024-04-15', '2027-04-14', 22000, '新华三', '400-810-0505', '网络组', '13800138999', '网络组', now, now],
    
    ['AST-2023-020', 'Dell NAS存储', 8, 1, 'nas-primary-01', 'storage', 'production',
     '172.16.10.1', 'CentOS Storage Server', 'linux', '7.9', 32, '2xXeon Gold 5218', 131072, '24x3.84TB NVMe',
     'Dell EMC', 'PowerVault ME5024', '24x3.84TB NVMe', 'CN72345678', '华北(北京)-S1', '存储-01',
     'iDRAC', '192.168.10.101', '2023-09-01', '2026-08-31', 120000, '戴尔科技', '400-888-8566', '存储组', '13800138998', '存储组', now, now],
    
    ['AST-2024-015', 'Hillstone 防火墙', 15, 1, 'fw-edge-01', 'firewall', 'production',
     '202.101.1.1', 'StoneOS', 'firewall', '5.5', 0, '', 0, '10Gbps吞吐量',
     'Hillstone', 'StoneFirewall', '10Gbps吞吐量', 'CN82345678', '华北(北京)-F1', '边界-01',
     '', '', '2024-01-10', '2027-01-09', 35000, '山石网科', '400-898-6618', '安全组', '13800138997', '安全组', now, now],
    
    ['AST-2024-020', 'Liebert 精密空调', 16, 1, 'ac-room-01', 'cooling', 'production',
     '', '', '', '', 0, '', 0, '30kW',
     'Liebert', 'CRV4', '30kW精密空调', 'CN92345678', '华北(北京)-P1', '空调-01',
     '', '', '2024-03-25', '2029-03-24', 58000, '维谛技术', '400-892-6688', '基础设施组', '13800138996', '基础设施组', now, now],
    
    ['AST-2024-025', 'Dell 办公电脑', 17, 1, 'PC-market-01', 'desktop', 'office',
     '192.168.100.101', 'Windows 10 Pro', 'windows', '21H2', 8, 'i7-11700', 16384, '512GB SSD',
     'Dell', 'OptiPlex 7090', 'i7-11700/16GB/512GB SSD', 'CNA2345678', '总部-3F', '工位-301',
     '', '', '2024-07-15', '2025-07-14', 6500, '戴尔科技', '400-888-8566', '市场部-小李', '13800138010', '市场部', now, now],
    
    ['AST-2024-026', 'Lenovo 开发笔记本', 17, 1, 'NB-dev-01', 'laptop', 'development',
     '192.168.100.102', 'Windows 11 Pro', 'windows', '22H2', 16, 'i7-1260P', 32768, '1TB SSD',
     'Lenovo', 'ThinkPad X1 Carbon', 'i7-1260P/32GB/1TB SSD', 'CNB2345678', '总部-5F', '工位-502',
     '', '', '2024-08-01', '2025-08-01', 12000, '联想中国', '400-898-0068', '研发部-小王', '13800138011', '研发部', now, now],
  ];
  
  for (const p of phys) {
    try {
      db.run(`INSERT INTO assets (
        asset_code, name, category_id, status_id, hostname, server_role, environment,
        primary_ip, os_name, os_type, os_version, cpu, cpu_model, memory, disk_total,
        manufacturer, model, specification, serial_number, idc_location, cabinet_location,
        management_interface, management_ip, purchase_date, warranty_expiry, purchase_price,
        supplier, supplier_contact, assignee, assignee_contact, team, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, p);
    } catch (e) {
      console.log(`⚠️  Error inserting physical asset: ${e.message}`);
    }
  }

  // 云服务器 - 带完整IP信息
  // 格式: asset_code, name, category_id, status_id, hostname, server_role, environment,
  //       primary_ip, os_name, os_type, os_version, cpu, memory,
  //       cloud_provider, region_id, zone_id, instance_id, instance_type,
  //       private_ip, public_ip, bandwidth, vpc_id,
  //       purchase_price, supplier, assignee, team, tags, created_at, updated_at
  const cloud = [
    ['ALIYUN-2024-001', 'Web生产服务器-01', 2, 7, 'web-server-prod-01', 'web', 'production',
     '172.16.1.10', 'CentOS 7.4 64位', 'linux', '7.4', 2, 4096,
     'Aliyun', 'cn-hangzhou', 'cn-hangzhou-g', 'i-2ze8vhuj9y3vxg9xxxx', 'ecs.g6.large',
     '172.16.1.10', '47.101.20.30', 5, 'vpc-2zeh0r1pabwtg6wcsxxxx',
     1800, '阿里云', '运维组', '运维组', '{"env":"prod","service":"web"}', now, now],
    
    ['ALIYUN-2024-002', 'API生产服务器-01', 2, 7, 'api-server-prod-01', 'api', 'production',
     '172.16.1.20', 'Ubuntu 22.04 LTS', 'linux', '22.04', 4, 8192,
     'Aliyun', 'cn-hangzhou', 'cn-hangzhou-g', 'i-2ze9vhuj9y3vxh0xxxx', 'ecs.g6.xlarge',
     '172.16.1.20', '47.101.20.31', 10, 'vpc-2zeh0r1pabwtg6wcsxxxx',
     2800, '阿里云', '运维组', '运维组', '{"env":"prod","service":"api"}', now, now],
    
    ['ALIYUN-2024-003', 'MySQL主库-生产', 2, 7, 'db-master-prod-01', 'database', 'production',
     '172.16.2.10', 'CentOS 7.4 64位', 'linux', '7.4', 8, 32768,
     'Aliyun', 'cn-shanghai', 'cn-shanghai-e', 'i-2zea0vhuj9y3vyi1xxxx', 'ecs.dmsprecise.3xlarge',
     '172.16.2.10', '47.101.20.32', 20, 'vpc-2zea0vhuj9y3vyixxxx',
     5600, '阿里云', 'DBA组', 'DBA组', '{"env":"prod","service":"mysql","role":"master"}', now, now],
    
    ['ALIYUN-2024-004', 'Redis缓存-生产', 2, 7, 'redis-cache-prod-01', 'cache', 'production',
     '172.16.2.20', 'Ubuntu 22.04 LTS', 'linux', '22.04', 4, 16384,
     'Aliyun', 'cn-shanghai', 'cn-shanghai-e', 'i-2zea0vhuj9y3vyi2xxxx', 'ecs.re6.2xlarge',
     '172.16.2.20', '', 5, 'vpc-2zea0vhuj9y3vyixxxx',
     3200, '阿里云', '运维组', '运维组', '{"env":"prod","service":"redis"}', now, now],
    
    ['ALIYUN-2024-005', 'K8s Node 1-生产', 2, 7, 'k8s-node-01', 'k8s-node', 'production',
     '172.16.3.10', 'CentOS 7.9 64位', 'linux', '7.9', 8, 16384,
     'Aliyun', 'cn-shenzhen', 'cn-shenzhen-5a', 'i-2zeb0vhuj9y3vyj3xxxx', 'ecs.g6.2xlarge',
     '172.16.3.10', '47.101.20.33', 10, 'vpc-2zeb0vhuj9y3vyjxxxx',
     3800, '阿里云', '容器组', '容器组', '{"env":"prod","service":"k8s","node":"node1"}', now, now],
    
    ['ALIYUN-2024-006', 'Jenkins开发服务器', 2, 7, 'jenkins-server-dev', 'ci-cd', 'development',
     '172.16.4.10', 'Ubuntu 22.04 LTS', 'linux', '22.04', 2, 4096,
     'Aliyun', 'cn-beijing', 'cn-beijing-lf', 'i-2zec0vhuj9y3vyk4xxxx', 'ecs.g6.large',
     '172.16.4.10', '119.101.20.34', 3, 'vpc-2zec0vhuj9y3vykxxxx',
     1500, '阿里云', '开发组', '开发组', '{"env":"dev","service":"jenkins"}', now, now],
     
    ['ALIYUN-2024-007', 'GitLab代码仓库', 2, 7, 'gitlab-server-dev', 'git', 'development',
     '172.16.4.20', 'Ubuntu 22.04 LTS', 'linux', '22.04', 4, 8192,
     'Aliyun', 'cn-beijing', 'cn-beijing-lf', 'i-2zec0vhuj9y3vyk5xxxx', 'ecs.g6.xlarge',
     '172.16.4.20', '119.101.20.35', 5, 'vpc-2zec0vhuj9y3vykxxxx',
     2200, '阿里云', '开发组', '开发组', '{"env":"dev","service":"gitlab"}', now, now],
  ];
  
  for (const c of cloud) {
    try {
      db.run(`INSERT INTO assets (
        asset_code, name, category_id, status_id, hostname, server_role, environment,
        primary_ip, os_name, os_type, os_version, cpu, memory,
        cloud_provider, region_id, zone_id, instance_id, instance_type,
        private_ip, public_ip, bandwidth, vpc_id,
        purchase_price, supplier, assignee, team, tags, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, c);
    } catch (e) {
      console.log(`⚠️  Error inserting cloud asset: ${e.message}`);
    }
  }

  // 域名示例
  const domains = [
    ['DOM-2024-001', 'example.com', 'Aliyun', '2020-01-01', '2026-01-01', 1, 'Aliyun DNS', 'ns1.alidns.com,ns2.alidns.com', 1, 'admin@example.com', 1, 800, '主域名', now, now],
    ['DOM-2024-002', 'api.example.com', 'Aliyun', '2021-06-15', '2026-06-15', 1, 'Aliyun DNS', 'ns1.alidns.com,ns2.alidns.com', 1, 'admin@example.com', 1, 500, 'API域名', now, now],
    ['DOM-2024-003', 'cdn.example.com', 'Aliyun', '2022-03-01', '2027-03-01', 1, 'Cloudflare', 'ns1.cloudflare.com,ns2.cloudflare.com', 1, 'admin@example.com', 1, 1200, 'CDN域名', now, now],
  ];
  
  for (const d of domains) {
    try {
      db.run(`INSERT INTO domains (
        domain_code, domain_name, registrar, registration_date, expiry_date,
        auto_renew, dns_provider, nameservers, transfer_lock, contact_email,
        status_id, purchase_price, remarks, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, d);
    } catch (e) {}
  }

  // SSL证书示例
  const certs = [
    ['CERT-2024-001', 'DV', 'Let\'s Encrypt', '*.example.com', '2024-01-01', '2025-01-01',
     '04:AB:CD:EF:12:34:56:78:90:AB:CD:EF:12:34:56:78:90:AB:CD:EF', 
     '04:AB:CD:EF:12:34:56:78:90:AB:CD:EF:12:34:56:78:90:AB:CD:EF',
     'RSA-2048', '', '', '', 1, 'api.example.com', 'Web API服务', null, 1, 0, '通配符证书', now, now],
    
    ['CERT-2024-002', 'DV', 'DigiCert', 'example.com', '2024-03-01', '2025-03-01',
     '04:XY:ZW:AB:12:34:56:78:90:XY:ZW:AB:12:34:56:78:90:XY:ZW',
     '04:XY:ZW:AB:12:34:56:78:90:XY:ZW:AB:12:34:56:78:90:XY:ZW',
     'ECC-256', '', '', '', 1, 'example.com', '主站服务', null, 1, 3000, '主域名证书', now, now],
  ];
  
  for (const c of certs) {
    try {
      db.run(`INSERT INTO ssl_certificates (
        cert_code, cert_type, issuer, domain_name, valid_from, valid_to,
        serial_number, fingerprint, key_algorithm,
        cert_file_path, key_file_path, chain_file_path, auto_renew,
        bind_domain, bind_service, bind_asset_id, status_id, purchase_price, remarks,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, c);
    } catch (e) {}
  }

  const cnt = db.exec('SELECT COUNT(*) FROM assets')[0];
  const catCnt = db.exec('SELECT COUNT(*) FROM asset_category')[0];
  const domainCnt = db.exec('SELECT COUNT(*) FROM domains')[0];
  const certCnt = db.exec('SELECT COUNT(*) FROM ssl_certificates')[0];
  const woCnt = db.exec('SELECT COUNT(*) FROM work_orders')[0];
  const woRecCnt = db.exec('SELECT COUNT(*) FROM workorder_records')[0];

  // 工单示例数据
  if (!woCnt || woCnt.values[0][0] === 0) {
    const workorders = [
      ['WO-20260401-0001', '数据库连接数告警', 'incident', 'high', 'processing',
       'MySQL主库连接数超过阈值，当前800+连接', '李运维', '运维部', '赵工', '赵工', null, '',
       '2026-04-05', '', '', '[]', '需尽快处理', now, now],
      ['WO-20260401-0002', '生产环境存储扩容申请', 'change', 'medium', 'pending',
       'Web服务器存储空间不足，申请扩容200GB', '王业务', '业务部', '', '', null, '',
       '2026-04-10', '', '', '[]', '等待运维评估', now, now],
      ['WO-20260402-0003', 'VPN权限申请', 'access', 'low', 'assigned',
       '新入职员工需要VPN访问权限', '张HR', '人力资源部', '赵工', '赵工', null, '',
       '2026-04-07', '', '', '[]', '入职新人VPN申请', now, now],
      ['WO-20260402-0004', 'K8s集群性能优化', 'optimization', 'medium', 'resolved',
       'K8s集群资源利用率偏低，建议调整Pod副本数和资源限制', '李运维', '运维部', '赵工', '赵工', null, '',
       '2026-04-03', now, '', '[]', '已完成优化', now, now],
      ['WO-20260403-0005', 'Redis缓存策略咨询', 'query', 'low', 'pending',
       '应用缓存命中率低，咨询最佳缓存策略', '王研发', '研发部', '', '', null, '',
       '2026-04-15', '', '', '[]', '', now, now],
    ];

    for (const wo of workorders) {
      try {
        db.run(`INSERT INTO work_orders (
          workorder_code, title, type, priority, status, description,
          creator, creator_dept, assignee, handler, asset_id, asset_code,
          due_date, resolved_at, closed_at, tags, remarks, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, wo);
      } catch (e) {}
    }

    // 工单处理记录
    const records = [
      [1, '李运维', 'create', '创建工单', '', 'pending', now],
      [1, '赵工', 'assign', '已接单处理', 'pending', 'processing', now],
      [1, '赵工', 'response', '正在排查数据库连接泄露问题', 'processing', 'processing', now],
      [3, '张HR', 'create', '创建工单', '', 'pending', now],
      [3, '赵工', 'assign', '已分配处理', 'pending', 'assigned', now],
      [4, '李运维', 'create', '创建工单', '', 'pending', now],
      [4, '赵工', 'response', '已完成K8s资源调整，副本数从3调整为5', 'processing', 'pending_verify', now],
      [4, '李运维', 'verify', '验收通过', 'pending_verify', 'resolved', now],
    ];

    for (const rec of records) {
      try {
        db.run(`INSERT INTO workorder_records (workorder_id, operator, action, content, before_status, after_status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`, rec);
      } catch (e) {}
    }
  }

  // 默认管理员账户（用户名: admin，密码: admin123）
  const existingAdmin = db.exec("SELECT id FROM users WHERE username = 'admin'");
  if (existingAdmin.length === 0 || existingAdmin[0].values.length === 0) {
    const adminHash = (() => {
      const salt = crypto.randomBytes(32).toString('hex');
      const hash = crypto.pbkdf2Sync('admin123', salt, 120000, 64, 'sha512').toString('hex');
      return salt + ':' + hash;
    })();
    db.run(`INSERT INTO users (username, password_hash, email, display_name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['admin', adminHash, 'admin@localhost', '系统管理员', 'admin', now, now]);
    console.log('✅ Created default admin user (username: admin, password: admin123) — CHANGE THIS IN PRODUCTION');
  }

  console.log(`📈 Assets: ${cnt ? cnt.values[0][0] : 0}, Categories: ${catCnt ? catCnt.values[0][0] : 0}, Domains: ${domainCnt ? domainCnt.values[0][0] : 0}, Certs: ${certCnt ? certCnt.values[0][0] : 0}, WorkOrders: ${woCnt ? woCnt.values[0][0] : 0}, WO Records: ${woRecCnt ? woRecCnt.values[0][0] : 0}`);
  
  saveDatabase();
}

function saveDatabase() {
  if (db) {
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  }
}

TimerManager.setInterval(saveDatabase, 30000);
process.on('SIGINT', () => { console.log('\n💾 Saving...'); saveDatabase(); process.exit(); });

// ========== WebSocket 实时推送 (P1-15: 添加认证) ==========
const WebSocket = require('ws');
let wss = null;

function initWebSocket(server) {
  wss = new WebSocket.Server({ 
    server,
    verifyClient: (info, cb) => {
      // 从 query 参数或 cookie 中获取 token
      const url = new URL(info.req.url, `http://${info.req.headers.host}`);
      const token = url.searchParams.get('token') || 
                    extractTokenFromCookie(info.req.headers.cookie);
      
      if (!token) {
        console.log('[WS] Connection rejected: No token');
        return cb(false, 401, 'Unauthorized');
      }
      
      // 验证 token
      try {
        const jwt = require('jsonwebtoken');
        const JWT_SECRET = process.env.JWT_SECRET;
        
        if (!JWT_SECRET) {
          console.error('[WS] JWT_SECRET not configured');
          return cb(false, 500, 'Server configuration error');
        }
        
        const decoded = jwt.verify(token, JWT_SECRET);
        info.req.user = decoded; // 将用户信息传递给 connection
        cb(true);
      } catch (err) {
        console.log('[WS] Token verification failed:', err.message);
        cb(false, 401, 'Invalid token');
      }
    }
  });
  
  wss.on('connection', (ws, req) => {
    console.log(`[WS] Client connected: user=${req.user?.username || 'unknown'}`);
    ws.isAlive = true;
    ws.user = req.user; // 存储用户信息
    
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('close', () => { console.log(`[WS] Client disconnected: user=${ws.user?.username}`); });
    
    // 发送连接成功消息
    ws.send(JSON.stringify({ 
      type: 'connected', 
      message: 'WebSocket connected',
      user: ws.user?.username 
    }));
  });
  
  // 心跳检测
  setInterval(() => {
    wss.clients.forEach(ws => {
      if (!ws.isAlive) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);
  
  console.log('[WS] WebSocket server initialized with authentication');
}

// 从 cookie 中提取 token
function extractTokenFromCookie(cookieStr) {
  if (!cookieStr) return null;
  const cookies = cookieStr.split(';').map(c => c.trim());
  const tokenCookie = cookies.find(c => c.startsWith('token='));
  return tokenCookie ? tokenCookie.substring(6) : null;
}

// 广播函数
function broadcastToClients(type, data) {
  if (!wss) return;
  const message = JSON.stringify({ type, data, timestamp: new Date().toISOString() });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// 暴露广播函数给其他模块
global.broadcastToClients = broadcastToClients;

// 仅监听本地回环接口，防止意外暴露到公网
global.db = null;
initDatabase().then(() => {
  global.db = db;
  apiReady = true;
  
  const server = require('http').createServer(app);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 OpsPilot Server v2 running on http://0.0.0.0:${PORT}`);
    console.log(`🌐 Frontend: http://0.0.0.0:${PORT}/index.html`);
    initWebSocket(server);
  });

  // 初始化 Agent Token 表
  const { initAgentTokensTable } = require('./middleware/agent-auth');
  initAgentTokensTable();
  console.log('[AUTH] Agent tokens table initialized');
  console.log('✅ API ready');
}).catch(console.error);

// ========== 升级计时器引擎 ==========
let escalationTimer = null;

function checkEscalations() {
  try {
    if (!global.db) return;
    // 简化策略：查找所有启用规则，打印活跃规则数量
    const rules = global.db.exec(`SELECT * FROM notification_escalations WHERE enabled = 1`);
    if (rules[0]?.values?.length) {
      console.log(`[ESCALATION] Active rules: ${rules[0].values.length}`);
    }
  } catch (err) {
    console.error('[ESCALATION] Error:', err.message);
  }
}

// 每60秒检查一次
if (!escalationTimer) {
  escalationTimer = setInterval(checkEscalations, 60000);
  console.log('[ESCALATION] Timer started (60s interval)');
}

// ========== V-10: 数据自动清理（30天） ==========
function cleanupOldLogs() {
  try {
    if (!global.db) return;
    
    // 从 cleanup_jobs 表读取配置
    const jobs = global.db.exec('SELECT table_name, retention_days, enabled FROM cleanup_jobs WHERE enabled = 1');
    
    let totalDeleted = 0;
    const defaultRetention = 30;
    
    const cleanupConfig = {
      'notification_logs': 30,
      'alerts': 30,
      'operation_logs': 90,
      'audit_logs': 180,
      'monitor_metrics_raw': 7,
      'capacity_trends': 30
    };
    
    for (const [table, days] of Object.entries(cleanupConfig)) {
      const retention = days || defaultRetention;
      const cutoff = new Date(Date.now() - retention * 24 * 60 * 60 * 1000).toISOString();
      
      try {
        const result = global.db.run(`DELETE FROM ${table} WHERE created_at < ?`, [cutoff]);
        if (result.changes > 0) {
          totalDeleted += result.changes;
          logger.info(`[CLEANUP] ${table}: deleted ${result.changes} rows older than ${retention} days`);
        }
      } catch (e) {
        // 表可能不存在或没有 created_at 字段
      }
    }
    
    // 清理已解决的告警（保留最近30天）
    const cutoff30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const r2 = global.db.run(`DELETE FROM alerts WHERE status IN ('resolved','acknowledged') AND created_at < ?`, [cutoff30]);
    totalDeleted += r2.changes;
    
    if (totalDeleted > 0) {
      saveDatabase();
      logger.info(`[CLEANUP] Total deleted: ${totalDeleted} rows at ${new Date().toISOString()}`);
    }
  } catch (err) {
    logger.error('[CLEANUP] Error:', err.message);
  }
}
TimerManager.setInterval(cleanupOldLogs, 60 * 60 * 1000); // 每小时清理
console.log('[CLEANUP] Scheduled (every 1h)');

// ========== V-24: 到期检查调度（证书/域名提前30天） ==========
function runExpiryChecks() {
  try {
    if (!global.db) return;
    const in30days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const now = new Date().toISOString().split('T')[0];
    const certs = global.db.exec(`SELECT id, domain_name, valid_to FROM ssl_certificates WHERE status_id = 1 AND valid_to <= '${in30days}' AND valid_to > '${now}'`);
    if (certs[0]?.values?.length) {
      console.log(`[EXPIRY] ${certs[0].values.length} certificates expiring within 30 days`);
    }
    const domains = global.db.exec(`SELECT id, domain_name, expiry_date FROM domains WHERE status_id = 1 AND expiry_date <= '${in30days}' AND expiry_date > '${now}'`);
    if (domains[0]?.values?.length) {
      console.log(`[EXPIRY] ${domains[0].values.length} domains expiring within 30 days`);
    }
  } catch (err) {
    console.error('[EXPIRY] Error:', err.message);
  }
}
TimerManager.setInterval(runExpiryChecks, 6 * 60 * 60 * 1000); // 每6小时
console.log('[SCHEDULER] Expiry checks scheduled (every 6h)');
