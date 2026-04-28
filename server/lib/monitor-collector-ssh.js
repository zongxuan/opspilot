/**
 * SSH 监控采集器 (基于 ssh2)
 * - 通过 SSH 连接 Linux/Unix 服务器
 * - 采集 CPU、内存、磁盘、网络等指标
 * - 采集进程、服务状态
 * - 支持错误处理和重试机制
 */

const { Client } = require('ssh2');

// SSH 连接缓存
const connectionCache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5分钟

/**
 * 获取 SSH 连接配置
 */
function getConnectionConfig(host) {
  const config = host.connection_config ? 
    (typeof host.connection_config === 'string' ? JSON.parse(host.connection_config) : host.connection_config) 
    : {};

  return {
    host: config.host || host.primary_ip,
    port: config.port || 22,
    username: config.username || 'root',
    password: config.password,
    privateKey: config.privateKey || config.private_key,
    passphrase: config.passphrase,
    readyTimeout: (host.timeout || 10) * 1000
  };
}

/**
 * 建立 SSH 连接（带缓存）
 */
async function getConnection(host) {
  const cacheKey = `${host.id || host.asset_id}`;
  const cached = connectionCache.get(cacheKey);

  if (cached && Date.now() - cached.time < CACHE_TTL) {
    return cached.connection;
  }

  return new Promise((resolve, reject) => {
    const conn = new Client();
    const config = getConnectionConfig(host);

    conn.on('ready', () => {
      connectionCache.set(cacheKey, {
        connection: conn,
        time: Date.now()
      });
      resolve(conn);
    });

    conn.on('error', (err) => {
      reject(new Error(`SSH 连接失败: ${err.message}`));
    });

    conn.connect(config);
  });
}

/**
 * 关闭 SSH 连接
 */
async function closeConnection(hostId) {
  const cacheKey = `${hostId}`;
  const cached = connectionCache.get(cacheKey);

  if (cached) {
    try {
      cached.connection.end();
    } catch (e) {}
    connectionCache.delete(cacheKey);
  }
}

/**
 * 执行远程命令
 */
function execCommand(conn, command, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('命令执行超时'));
    }, timeout);

    conn.exec(command, (err, stream) => {
      if (err) {
        clearTimeout(timer);
        return reject(err);
      }

      let stdout = '';
      let stderr = '';

      stream.on('close', (code, signal) => {
        clearTimeout(timer);
        resolve({ stdout, stderr, code, signal });
      });

      stream.on('data', (data) => {
        stdout += data.toString();
      });

      stream.stderr.on('data', (data) => {
        stderr += data.toString();
      });
    });
  });
}

/**
 * 测试 SSH 连接
 */
async function testConnection(host) {
  const startTime = Date.now();
  const config = getConnectionConfig(host);

  return new Promise((resolve) => {
    const conn = new Client();

    const timer = setTimeout(() => {
      conn.end();
      resolve({
        success: false,
        message: '连接超时',
        latency: Date.now() - startTime,
        details: { host: config.host, port: config.port }
      });
    }, 15000);

    conn.on('ready', async () => {
      clearTimeout(timer);

      try {
        const result = await execCommand(conn, 'echo "connection_ok" && uname -a');
        conn.end();

        const latency = Date.now() - startTime;
        const uname = result.stdout || '';
        const parts = uname.split(' ');

        resolve({
          success: true,
          message: 'SSH 连接成功',
          latency,
          details: {
            host: config.host,
            port: config.port,
            username: config.username,
            os: parts[0] || 'unknown',
            kernel: parts[2] || 'unknown',
            arch: parts[parts.length - 1] || 'unknown'
          }
        });
      } catch (execErr) {
        conn.end();
        resolve({
          success: false,
          message: execErr.message,
          latency: Date.now() - startTime,
          details: { host: config.host, port: config.port }
        });
      }
    });

    conn.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        success: false,
        message: err.message,
        latency: Date.now() - startTime,
        details: {
          host: config.host,
          port: config.port,
          error: err.code || 'unknown'
        }
      });
    });

    conn.connect(config);
  });
}

/**
 * 采集 CPU 使用率
 */
async function collectCPU(conn) {
  const metrics = {};

  try {
    // CPU 使用率（通过 /proc/stat 计算）
    const cpuStatResult = await execCommand(conn, "cat /proc/stat | grep '^cpu '");
    const cpuLine = cpuStatResult.stdout.trim();
    const cpuParts = cpuLine.split(/\s+/);

    if (cpuParts.length >= 5) {
      const user = parseInt(cpuParts[1]) || 0;
      const nice = parseInt(cpuParts[2]) || 0;
      const system = parseInt(cpuParts[3]) || 0;
      const idle = parseInt(cpuParts[4]) || 0;
      const iowait = parseInt(cpuParts[5]) || 0;

      const total = user + nice + system + idle + iowait;
      const used = user + nice + system;

      metrics.cpu_usage = total > 0 ? parseFloat(((used / total) * 100).toFixed(2)) : 0;
    }

    // 负载
    const loadResult = await execCommand(conn, 'cat /proc/loadavg');
    const loadParts = loadResult.stdout.trim().split(/\s+/);

    if (loadParts.length >= 3) {
      metrics.cpu_load_1m = parseFloat(loadParts[0]);
      metrics.cpu_load_5m = parseFloat(loadParts[1]);
      metrics.cpu_load_15m = parseFloat(loadParts[2]);
    }

    // CPU 核心数
    const coresResult = await execCommand(conn, 'nproc');
    metrics.cpu_cores = parseInt(coresResult.stdout.trim()) || 1;

  } catch (err) {
    console.error('Collect CPU error:', err.message);
  }

  return metrics;
}

/**
 * 采集内存使用率
 */
async function collectMemory(conn) {
  const metrics = {};

  try {
    const memResult = await execCommand(conn, 'cat /proc/meminfo');
    const lines = memResult.stdout.split('\n');
    const memInfo = {};

    for (const line of lines) {
      const match = line.match(/^(\w+):\s+(\d+)\s+kB$/);
      if (match) {
        memInfo[match[1]] = parseInt(match[2]);
      }
    }

    const total = memInfo['MemTotal'] || 0;
    const free = memInfo['MemFree'] || 0;
    const available = memInfo['MemAvailable'] || (free + (memInfo['Buffers'] || 0) + (memInfo['Cached'] || 0));
    const used = total - available;

    metrics.memory_total = total;
    metrics.memory_used = used;
    metrics.memory_available = available;
    metrics.memory_usage = total > 0 ? parseFloat(((used / total) * 100).toFixed(2)) : 0;

    // Swap
    const swapTotal = memInfo['SwapTotal'] || 0;
    const swapFree = memInfo['SwapFree'] || 0;
    const swapUsed = swapTotal - swapFree;

    metrics.swap_total = swapTotal;
    metrics.swap_used = swapUsed;
    metrics.swap_usage = swapTotal > 0 ? parseFloat(((swapUsed / swapTotal) * 100).toFixed(2)) : 0;

  } catch (err) {
    console.error('Collect memory error:', err.message);
  }

  return metrics;
}

/**
 * 采集磁盘使用率
 */
async function collectDisk(conn) {
  const metrics = {};
  const disks = [];

  try {
    // 磁盘使用率
    const dfResult = await execCommand(conn, "df -B1 | grep -v tmpfs | grep -v devtmpfs | awk 'NR>1 {print $1,$2,$3,$4,$5,$6}'");

    const lines = dfResult.stdout.trim().split('\n');
    let totalAll = 0, usedAll = 0;

    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 6) {
        const fs = parts[0];
        const total = parseInt(parts[1]) || 0;
        const used = parseInt(parts[2]) || 0;
        const available = parseInt(parts[3]) || 0;
        const usagePercent = parts[4].replace('%', '');
        const mount = parts[5];

        totalAll += total;
        usedAll += used;

        disks.push({
          filesystem: fs,
          total_gb: parseFloat((total / 1024 / 1024 / 1024).toFixed(2)),
          used_gb: parseFloat((used / 1024 / 1024 / 1024).toFixed(2)),
          available_gb: parseFloat((available / 1024 / 1024 / 1024).toFixed(2)),
          usage_percent: parseFloat(usagePercent),
          mount
        });
      }
    }

    metrics.disk_total = totalAll;
    metrics.disk_used = usedAll;
    metrics.disk_usage = totalAll > 0 ? parseFloat(((usedAll / totalAll) * 100).toFixed(2)) : 0;
    metrics.disks = disks;

  } catch (err) {
    console.error('Collect disk error:', err.message);
  }

  return metrics;
}

/**
 * 采集网络流量
 */
async function collectNetwork(conn) {
  const metrics = {};

  try {
    const netResult = await execCommand(conn, "cat /proc/net/dev | awk 'NR>2 {print $1,$2,$10}'");
    const lines = netResult.stdout.trim().split('\n');

    let totalIn = 0, totalOut = 0;

    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 3) {
        const iface = parts[0].replace(':', '');
        if (iface === 'lo') continue; // 跳过回环

        totalIn += parseInt(parts[1]) || 0;
        totalOut += parseInt(parts[2]) || 0;
      }
    }

    metrics.network_in_bytes = totalIn;
    metrics.network_out_bytes = totalOut;

    // TCP 连接数
    const tcpResult = await execCommand(conn, "ss -s | head -1");
    const tcpMatch = tcpResult.stdout.match(/estab\s+(\d+)/);
    metrics.network_tcp_connections = tcpMatch ? parseInt(tcpMatch[1]) : 0;

  } catch (err) {
    console.error('Collect network error:', err.message);
  }

  return metrics;
}

/**
 * 采集进程信息
 */
async function collectProcesses(conn) {
  const metrics = {};

  try {
    // 进程总数
    const procResult = await execCommand(conn, 'ps aux | wc -l');
    metrics.process_count = parseInt(procResult.stdout.trim()) - 1 || 0;

    // 僵尸进程
    const zombieResult = await execCommand(conn, "ps aux | awk '$8 ~ /Z/ {print}' | wc -l");
    metrics.zombie_processes = parseInt(zombieResult.stdout.trim()) || 0;

  } catch (err) {
    console.error('Collect processes error:', err.message);
  }

  return metrics;
}

/**
 * 采集系统信息
 */
async function collectSystem(conn) {
  const metrics = {};

  try {
    // 运行时间
    const uptimeResult = await execCommand(conn, 'cat /proc/uptime');
    const uptimeParts = uptimeResult.stdout.trim().split(/\s+/);
    metrics.uptime = parseFloat(uptimeParts[0]) || 0;

    // 主机名
    const hostnameResult = await execCommand(conn, 'hostname');
    metrics.hostname = hostnameResult.stdout.trim();

    // 内核版本
    const kernelResult = await execCommand(conn, 'uname -r');
    metrics.kernel_version = kernelResult.stdout.trim();

  } catch (err) {
    console.error('Collect system error:', err.message);
  }

  return metrics;
}

/**
 * 采集服务状态
 */
async function collectServices(conn, serviceNames = []) {
  const services = [];

  try {
    // 尝试 systemctl
    const hasSystemctl = await execCommand(conn, 'which systemctl');

    if (hasSystemctl.stdout.trim()) {
      for (const name of serviceNames) {
        try {
          const statusResult = await execCommand(conn, `systemctl is-active ${name} 2>/dev/null || echo "unknown"`);
          const isActive = statusResult.stdout.trim() === 'active';

          services.push({
            name,
            status: isActive ? 'running' : 'stopped',
            is_active: isActive
          });
        } catch (e) {
          services.push({ name, status: 'unknown', is_active: false });
        }
      }
    }
  } catch (err) {
    console.error('Collect services error:', err.message);
  }

  return services;
}

/**
 * 采集指定进程的资源使用
 */
async function collectProcessMetrics(conn, processNames = []) {
  const processes = [];

  try {
    for (const name of processNames) {
      try {
        const result = await execCommand(conn, 
          `ps -C ${name} -o %cpu,%mem,rss --no-headers 2>/dev/null | awk '{sum1+=$1; sum2+=$2; sum3+=$3} END {print sum1,sum2,sum3}'`
        );

        const parts = result.stdout.trim().split(/\s+/);
        if (parts.length >= 3 && parts[0]) {
          processes.push({
            name,
            cpu_percent: parseFloat(parts[0]) || 0,
            mem_percent: parseFloat(parts[1]) || 0,
            rss_mb: Math.round((parseInt(parts[2]) || 0) / 1024)
          });
        }
      } catch (e) {}
    }
  } catch (err) {
    console.error('Collect process metrics error:', err.message);
  }

  return processes;
}

/**
 * 完整采集（带重试）
 */
async function collect(host, options = {}) {
  const {
    retries = host.retry_count || 3,
    retryInterval = (host.retry_interval || 5) * 1000,
    timeout = (host.timeout || 10) * 1000,
    collectServices: serviceNames = [],
    collectProcesses: processNames = []
  } = options;

  let lastError = null;

  for (let attempt = 1; attempt <= retries; attempt++) {
    let conn = null;

    try {
      conn = await getConnection(host);

      const metrics = {
        host_id: host.id,
        timestamp: new Date().toISOString()
      };

      // 并行采集各类指标
      const [cpu, memory, disk, network, processes, system] = await Promise.all([
        collectCPU(conn),
        collectMemory(conn),
        collectDisk(conn),
        collectNetwork(conn),
        collectProcesses(conn),
        collectSystem(conn)
      ]);

      Object.assign(metrics, cpu, memory, disk, network, processes, system);

      // 可选：采集服务状态
      if (serviceNames.length > 0) {
        metrics.services = await collectServices(conn, serviceNames);
      }

      // 可选：采集特定进程
      if (processNames.length > 0) {
        metrics.process_details = await collectProcessMetrics(conn, processNames);
      }

      // 不关闭连接，保持缓存
      return { success: true, metrics };

    } catch (err) {
      lastError = err;
      console.error(`Collect attempt ${attempt}/${retries} failed for host ${host.id}:`, err.message);

      // 关闭失败的连接
      if (host.id) {
        await closeConnection(host.id);
      }

      if (attempt < retries) {
        await new Promise(resolve => setTimeout(resolve, retryInterval));
      }
    }
  }

  return {
    success: false,
    error: lastError?.message || 'Unknown error',
    host_id: host.id
  };
}

/**
 * 批量采集
 */
async function collectBatch(hosts, options = {}) {
  const results = [];

  // 并行采集（限制并发）
  const concurrency = options.concurrency || 5;
  const batches = [];

  for (let i = 0; i < hosts.length; i += concurrency) {
    batches.push(hosts.slice(i, i + concurrency));
  }

  for (const batch of batches) {
    const batchResults = await Promise.all(
      batch.map(host => collect(host, options).catch(err => ({
        success: false,
        error: err.message,
        host_id: host.id
      })))
    );
    results.push(...batchResults);
  }

  return results;
}

/**
 * 清理所有缓存连接
 */
function clearAllConnections() {
  for (const [key, cached] of connectionCache) {
    try {
      cached.connection.end();
    } catch (e) {}
  }
  connectionCache.clear();
}

// 定期清理过期连接
setInterval(() => {
  const now = Date.now();
  for (const [key, cached] of connectionCache) {
    if (now - cached.time > CACHE_TTL) {
      try {
        cached.connection.end();
      } catch (e) {}
      connectionCache.delete(key);
    }
  }
}, CACHE_TTL);

module.exports = {
  testConnection,
  collect,
  collectBatch,
  collectCPU,
  collectMemory,
  collectDisk,
  collectNetwork,
  collectProcesses,
  collectServices,
  collectSystem,
  closeConnection,
  clearAllConnections
};
