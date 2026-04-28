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

// ============ 域名列表 ============
router.get('/', (req, res) => {
  try {
    const { 
      keyword, 
      registrar,
      status,
      expiringDays,
      page = 1, 
      pageSize = 20,
      sortField = 'expiry_date', 
      sortOrder = 'ASC'
    } = req.query;
    const cappedPageSize = Math.min(parseInt(pageSize) || 20, 200);

    let where = [];
    let params = [];

    // viewer角色只能看到自己创建的数据
    const role = req.user?.role;
    const username = req.user?.username;
    if (role === 'viewer') {
      where.push("(d.created_by = ? OR d.created_by IS NULL OR d.created_by = '')");
      params.push(username);
    }

    if (keyword) {
      where.push('(domain_name LIKE ? OR domain_code LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`);
    }
    if (registrar) {
      where.push('registrar = ?');
      params.push(registrar);
    }
    if (status) {
      where.push('status_id = ?');
      params.push(parseInt(status));
    }
    
    // 即将到期筛选
    if (expiringDays) {
      const days = parseInt(expiringDays) || 30;
      where.push(`expiry_date BETWEEN date('now') AND date('now', ?)`);
      params.push(`+${days} days`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const validSortFields = ['domain_name', 'expiry_date', 'registration_date', 'purchase_price'];
    const sort = validSortFields.includes(sortField) ? sortField : 'expiry_date';
    const order = sortOrder === 'DESC' ? 'DESC' : 'ASC';
    const offset = (parseInt(page) - 1) * cappedPageSize;

    const totalResult = queryOne(`SELECT COUNT(*) as total FROM domains ${whereClause}`, params);
    const total = totalResult ? totalResult.total : 0;
    const totalPages = Math.ceil(total / cappedPageSize);

    const sql = `
      SELECT d.*, s.name as status_name, s.color as status_color
      FROM domains d
      LEFT JOIN asset_status s ON d.status_id = s.id
      ${whereClause}
      ORDER BY d.${sort} ${order}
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
    console.error('Error fetching domains:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 获取单个域名 ============
router.get('/:id', (req, res) => {
  try {
    const domain = queryOne(`
      SELECT d.*, s.name as status_name, s.color as status_color
      FROM domains d
      LEFT JOIN asset_status s ON d.status_id = s.id
      WHERE d.id = ?
    `, [parseInt(req.params.id)]);
    
    if (!domain) {
      return res.status(404).json({ success: false, error: 'Domain not found' });
    }
    
    res.json({ success: true, data: domain });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 创建域名 ============
router.post('/', opsMiddleware, (req, res) => {
  try {
    const {
      domain_code, domain_name, registrar, registration_date, expiry_date,
      auto_renew, dns_provider, nameservers, transfer_lock, contact_email,
      status_id, purchase_price, remarks
    } = req.body;

    if (!domain_code || !domain_name) {
      return res.status(400).json({ success: false, error: 'domain_code and domain_name are required' });
    }

    runSql(`
      INSERT INTO domains (
        domain_code, domain_name, registrar, registration_date, expiry_date,
        auto_renew, dns_provider, nameservers, transfer_lock, contact_email,
        status_id, purchase_price, remarks, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [
      domain_code, domain_name, registrar || '', registration_date || null, expiry_date || null,
      auto_renew !== undefined ? auto_renew : 1, dns_provider || '', nameservers || '', 
      transfer_lock !== undefined ? transfer_lock : 1, contact_email || '',
      status_id || 1, purchase_price || 0, remarks || ''
    ]);

    const lastId = global.db.exec("SELECT last_insert_rowid()")[0].values[0][0];
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'create', 'domain', lastId, JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const newDomain = queryOne('SELECT * FROM domains WHERE id = ?', [lastId]);
    res.json({ success: true, data: newDomain });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ success: false, error: '域名编号或域名已存在' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 更新域名 ============
router.put('/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    const existing = queryOne('SELECT * FROM domains WHERE id = ?', [parseInt(id)]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Domain not found' });
    }

    const allowedFields = [
      'domain_name', 'registrar', 'registration_date', 'expiry_date',
      'auto_renew', 'dns_provider', 'nameservers', 'transfer_lock', 
      'contact_email', 'status_id', 'purchase_price', 'remarks'
    ];

    const setClause = [];
    const values = [];

    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        setClause.push(`${field} = ?`);
        values.push(updates[field]);
      }
    }

    if (setClause.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid fields to update' });
    }

    setClause.push('updated_at = datetime("now")');
    values.push(parseInt(id));

    const sql = `UPDATE domains SET ${setClause.join(', ')} WHERE id = ?`;
    runSql(sql, values);
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'update', 'domain', parseInt(id), JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const updated = queryOne(`
      SELECT d.*, s.name as status_name, s.color as status_color
      FROM domains d
      LEFT JOIN asset_status s ON d.status_id = s.id
      WHERE d.id = ?
    `, [parseInt(id)]);

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 删除域名 ============
router.delete('/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const existing = queryOne('SELECT * FROM domains WHERE id = ?', [parseInt(id)]);
    
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Domain not found' });
    }

    runSql('DELETE FROM domains WHERE id = ?', [parseInt(id)]);
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'delete', 'domain', parseInt(id), JSON.stringify(existing), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    res.json({ success: true, message: 'Domain deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 域名统计 ============
router.get('/meta/stats', (req, res) => {
  try {
    const totalResult = queryOne('SELECT COUNT(*) as count FROM domains');
    const total = totalResult ? totalResult.count : 0;
    
    const expiringResult = queryOne(`
      SELECT COUNT(*) as count FROM domains 
      WHERE expiry_date BETWEEN date('now') AND date('now', '+30 days')
    `);
    const expiring30 = expiringResult ? expiringResult.count : 0;
    
    const expiredResult = queryOne(`
      SELECT COUNT(*) as count FROM domains 
      WHERE expiry_date < date('now')
    `);
    const expired = expiredResult ? expiredResult.count : 0;
    
    const byRegistrar = queryAll(`
      SELECT registrar, COUNT(*) as count 
      FROM domains 
      GROUP BY registrar
    `);
    
    const totalValueResult = queryOne('SELECT SUM(purchase_price) as total FROM domains');
    const totalValue = totalValueResult ? totalValueResult.total : 0;

    res.json({
      success: true,
      data: {
        total,
        expiring30Days: expiring30,
        expired,
        byRegistrar,
        totalValue
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ DNS服务商列表 ============
router.get('/meta/registrars', (req, res) => {
  try {
    const registrars = queryAll('SELECT DISTINCT registrar FROM domains WHERE registrar IS NOT NULL AND registrar != ""');
    res.json({ success: true, data: registrars.map(r => r.registrar) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
