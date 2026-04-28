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
