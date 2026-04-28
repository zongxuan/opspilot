/**
 * 任务队列模块
 * P1-10: 轻量级队列系统（基于 SQLite）
 */

class TaskQueue {
  constructor() {
    this.handlers = new Map();
    this.processing = false;
    this.pollInterval = 1000; // 1秒轮询
  }

  /**
   * 注册任务处理器
   * @param {string} type - 任务类型
   * @param {Function} handler - 处理函数
   */
  register(type, handler) {
    this.handlers.set(type, handler);
    console.log(`[Queue] Registered handler for: ${type}`);
  }

  /**
   * 添加任务到队列
   * @param {string} type - 任务类型
   * @param {object} data - 任务数据
   * @param {object} options - 选项 { priority, delay, maxRetries }
   */
  enqueue(type, data, options = {}) {
    const { priority = 0, delay = 0, maxRetries = 3 } = options;
    const runAt = delay > 0 ? new Date(Date.now() + delay).toISOString() : null;
    
    const result = global.db.exec(`
      INSERT INTO task_queue (type, data, priority, run_at, max_retries, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?)
    `, [type, JSON.stringify(data), priority, runAt, maxRetries, new Date().toISOString()]);

    const taskId = result.insertId || global.db.exec('SELECT last_insert_rowid() as id')[0]?.values?.[0]?.[0];
    
    console.log(`[Queue] Enqueued task #${taskId}: ${type}`);
    return taskId;
  }

  /**
   * 获取下一个待处理任务
   */
  getNextTask() {
    const now = new Date().toISOString();
    
    const result = global.db.exec(`
      SELECT * FROM task_queue 
      WHERE status = 'pending' 
        AND (run_at IS NULL OR run_at <= ?)
      ORDER BY priority DESC, created_at ASC 
      LIMIT 1
    `, [now]);

    if (result[0]?.values?.length) {
      const columns = result[0].columns;
      const row = result[0].values[0];
      const task = {};
      columns.forEach((col, i) => {
        task[col] = row[i];
      });
      return task;
    }
    
    return null;
  }

  /**
   * 处理单个任务
   */
  async processTask(task) {
    const handler = this.handlers.get(task.type);
    
    if (!handler) {
      console.error(`[Queue] No handler for task type: ${task.type}`);
      this.failTask(task.id, 'No handler registered');
      return;
    }

    try {
      // 标记为处理中
      global.db.run(`
        UPDATE task_queue SET status = 'processing', started_at = ? WHERE id = ?
      `, [new Date().toISOString(), task.id]);

      // 执行处理器
      const data = JSON.parse(task.data || '{}');
      await handler(data, task);

      // 成功完成
      global.db.run(`
        UPDATE task_queue SET status = 'completed', completed_at = ? WHERE id = ?
      `, [new Date().toISOString(), task.id]);

      console.log(`[Queue] Task #${task.id} completed`);
    } catch (err) {
      console.error(`[Queue] Task #${task.id} failed:`, err.message);
      
      // 重试或标记失败
      const retries = (task.retries || 0) + 1;
      
      if (retries < task.max_retries) {
        global.db.run(`
          UPDATE task_queue SET status = 'pending', retries = ?, error = ? WHERE id = ?
        `, [retries, err.message, task.id]);
        console.log(`[Queue] Task #${task.id} will retry (${retries}/${task.max_retries})`);
      } else {
        this.failTask(task.id, err.message);
      }
    }
  }

  /**
   * 标记任务失败
   */
  failTask(taskId, error) {
    global.db.run(`
      UPDATE task_queue SET status = 'failed', error = ?, completed_at = ? WHERE id = ?
    `, [error, new Date().toISOString(), taskId]);
  }

  /**
   * 开始处理队列
   */
  start() {
    if (this.processing) return;
    this.processing = true;
    
    console.log('[Queue] Started processing');
    
    this.loop();
  }

  /**
   * 处理循环
   */
  async loop() {
    if (!this.processing) return;

    try {
      const task = this.getNextTask();
      if (task) {
        await this.processTask(task);
      }
    } catch (err) {
      console.error('[Queue] Loop error:', err.message);
    }

    // 继续下一轮
    setTimeout(() => this.loop(), this.pollInterval);
  }

  /**
   * 停止处理
   */
  stop() {
    this.processing = false;
    console.log('[Queue] Stopped processing');
  }

  /**
   * 获取队列统计
   */
  getStats() {
    const stats = {};
    
    const result = global.db.exec(`
      SELECT status, COUNT(*) as count 
      FROM task_queue 
      GROUP BY status
    `);

    if (result[0]?.values) {
      result[0].values.forEach(([status, count]) => {
        stats[status] = count;
      });
    }

    return stats;
  }

  /**
   * 清理已完成的任务
   */
  cleanup(maxAge = 7 * 24 * 60 * 60 * 1000) { // 默认 7 天
    const cutoff = new Date(Date.now() - maxAge).toISOString();
    
    global.db.run(`
      DELETE FROM task_queue 
      WHERE status IN ('completed', 'failed') 
        AND completed_at < ?
    `, [cutoff]);

    console.log(`[Queue] Cleaned up tasks older than ${cutoff}`);
  }
}

// 创建任务队列表
function initTaskQueueTable() {
  global.db.run(`
    CREATE TABLE IF NOT EXISTS task_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      data TEXT,
      priority INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      retries INTEGER DEFAULT 0,
      max_retries INTEGER DEFAULT 3,
      run_at TEXT,
      started_at TEXT,
      completed_at TEXT,
      error TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 创建索引
  global.db.run(`CREATE INDEX IF NOT EXISTS idx_task_queue_status ON task_queue(status)`);
  global.db.run(`CREATE INDEX IF NOT EXISTS idx_task_queue_type ON task_queue(type)`);
  global.db.run(`CREATE INDEX IF NOT EXISTS idx_task_queue_priority ON task_queue(priority)`);

  console.log('[Queue] Table initialized');
}

// 导出单例
const queue = new TaskQueue();

module.exports = {
  queue,
  TaskQueue,
  initTaskQueueTable
};
