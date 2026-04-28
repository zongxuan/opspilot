/**
 * 数据库事务工具
 * P2-20: 事务处理支持
 */

/**
 * 事务隔离级别
 */
const IsolationLevel = {
  READ_UNCOMMITTED: 'READ UNCOMMITTED',
  READ_COMMITTED: 'READ COMMITTED',
  REPEATABLE_READ: 'REPEATABLE READ',
  SERIALIZABLE: 'SERIALIZABLE'
};

/**
 * 事务管理器
 */
class TransactionManager {
  constructor(db) {
    this.db = db;
    this.inTransaction = false;
    this.savepointCounter = 0;
  }

  /**
   * 开始事务
   */
  begin() {
    if (this.inTransaction) {
      throw new Error('Transaction already in progress');
    }
    this.db.run('BEGIN TRANSACTION');
    this.inTransaction = true;
    return this;
  }

  /**
   * 提交事务
   */
  commit() {
    if (!this.inTransaction) {
      throw new Error('No transaction in progress');
    }
    this.db.run('COMMIT');
    this.inTransaction = false;
    return this;
  }

  /**
   * 回滚事务
   */
  rollback() {
    if (!this.inTransaction) {
      throw new Error('No transaction in progress');
    }
    this.db.run('ROLLBACK');
    this.inTransaction = false;
    return this;
  }

  /**
   * 创建保存点
   */
  savepoint(name) {
    const savepointName = name || `sp_${++this.savepointCounter}`;
    this.db.run(`SAVEPOINT ${savepointName}`);
    return savepointName;
  }

  /**
   * 释放保存点
   */
  releaseSavepoint(name) {
    this.db.run(`RELEASE SAVEPOINT ${name}`);
  }

  /**
   * 回滚到保存点
   */
  rollbackToSavepoint(name) {
    this.db.run(`ROLLBACK TO SAVEPOINT ${name}`);
  }

  /**
   * 执行事务（自动提交/回滚）
   * @param {Function} fn - 事务函数
   */
  async run(fn) {
    this.begin();
    try {
      const result = await fn(this.db);
      this.commit();
      return result;
    } catch (error) {
      this.rollback();
      throw error;
    }
  }

  /**
   * 执行事务（同步版本）
   */
  runSync(fn) {
    this.begin();
    try {
      const result = fn(this.db);
      this.commit();
      return result;
    } catch (error) {
      this.rollback();
      throw error;
    }
  }
}

/**
 * 包装数据库操作为事务
 */
function withTransaction(db, fn) {
  const tx = new TransactionManager(db);
  return tx.run(fn);
}

/**
 * 批量操作事务
 */
function batchOperations(db, operations) {
  const tx = new TransactionManager(db);
  return tx.runSync(() => {
    const results = [];
    for (const op of operations) {
      const { sql, params = [] } = op;
      results.push(db.run(sql, params));
    }
    return results;
  });
}

/**
 * 批量插入
 */
function batchInsert(db, table, columns, rows) {
  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
  
  return batchOperations(db, rows.map(row => ({
    sql,
    params: columns.map(col => row[col])
  })));
}

/**
 * 批量更新
 */
function batchUpdate(db, table, updates, idColumn = 'id') {
  return batchOperations(db, updates.map(update => {
    const { id, ...data } = update;
    const setClauses = Object.keys(data).map(key => `${key} = ?`).join(', ');
    const sql = `UPDATE ${table} SET ${setClauses} WHERE ${idColumn} = ?`;
    const params = [...Object.values(data), id];
    return { sql, params };
  }));
}

/**
 * 批量删除
 */
function batchDelete(db, table, ids, idColumn = 'id') {
  const placeholders = ids.map(() => '?').join(', ');
  const sql = `DELETE FROM ${table} WHERE ${idColumn} IN (${placeholders})`;
  return db.run(sql, ids);
}

/**
 * 批量软删除
 */
function batchSoftDelete(db, table, ids, idColumn = 'id') {
  const placeholders = ids.map(() => '?').join(', ');
  const sql = `UPDATE ${table} SET deleted_at = ? WHERE ${idColumn} IN (?)`;
  const now = new Date().toISOString();
  return db.run(sql, [now, ...ids]);
}

/**
 * 乐观锁更新
 */
function optimisticUpdate(db, table, id, data, version, idColumn = 'id') {
  const setClauses = Object.keys(data).map(key => `${key} = ?`).join(', ');
  const sql = `UPDATE ${table} SET ${setClauses}, version = version + 1 WHERE ${idColumn} = ? AND version = ?`;
  const params = [...Object.values(data), id, version];
  const result = db.run(sql, params);
  
  if (result.changes === 0) {
    throw new Error('Optimistic lock conflict: record was modified by another transaction');
  }
  
  return result;
}

/**
 * 级联删除事务
 */
function cascadeDelete(db, table, id, relations) {
  const tx = new TransactionManager(db);
  return tx.runSync(() => {
    // 先删除关联数据
    for (const relation of relations) {
      const { table: relTable, foreignKey } = relation;
      db.run(`DELETE FROM ${relTable} WHERE ${foreignKey} = ?`, [id]);
    }
    // 再删除主记录
    return db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
  });
}

/**
 * 级联软删除事务
 */
function cascadeSoftDelete(db, table, id, relations) {
  const tx = new TransactionManager(db);
  const now = new Date().toISOString();
  
  return tx.runSync(() => {
    // 先软删除关联数据
    for (const relation of relations) {
      const { table: relTable, foreignKey } = relation;
      db.run(`UPDATE ${relTable} SET deleted_at = ? WHERE ${foreignKey} = ?`, [now, id]);
    }
    // 再软删除主记录
    return db.run(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`, [now, id]);
  });
}

/**
 * 复制记录事务
 */
function copyRecord(db, table, id, overrides = {}, relations = []) {
  const tx = new TransactionManager(db);
  
  return tx.runSync(() => {
    // 获取原记录
    const original = db.exec(`SELECT * FROM ${table} WHERE id = ?`, [id])[0];
    if (!original || !original.values.length) {
      throw new Error('Record not found');
    }
    
    // 创建新记录
    const data = { ...original.values[0], ...overrides };
    delete data.id;
    delete data.created_at;
    data.updated_at = new Date().toISOString();
    
    const columns = Object.keys(data);
    const placeholders = columns.map(() => '?').join(', ');
    const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
    
    const result = db.run(insertSql, Object.values(data));
    const newId = result.lastInsertRowid;
    
    // 复制关联数据
    for (const relation of relations) {
      const { table: relTable, foreignKey } = relation;
      const related = db.exec(`SELECT * FROM ${relTable} WHERE ${foreignKey} = ?`, [id])[0];
      
      if (related && related.values.length) {
        for (const row of related.values) {
          const relData = { ...row };
          delete relData.id;
          relData[foreignKey] = newId;
          
          const relColumns = Object.keys(relData);
          const relPlaceholders = relColumns.map(() => '?').join(', ');
          db.run(`INSERT INTO ${relTable} (${relColumns.join(', ')}) VALUES (${relPlaceholders})`, Object.values(relData));
        }
      }
    }
    
    return newId;
  });
}

module.exports = {
  TransactionManager,
  withTransaction,
  batchOperations,
  batchInsert,
  batchUpdate,
  batchDelete,
  batchSoftDelete,
  optimisticUpdate,
  cascadeDelete,
  cascadeSoftDelete,
  copyRecord,
  IsolationLevel
};
