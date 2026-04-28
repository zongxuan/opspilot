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

// ============ 证书列表 ============
router.get('/', (req, res) => {
  try {
    const { 
      keyword, 
      issuer,
      cert_type,
      status,
      expiringDays,
      page = 1, 
      pageSize = 20,
      sortField = 'valid_to', 
      sortOrder = 'ASC'
    } = req.query;
    const cappedPageSize = Math.min(parseInt(pageSize) || 20, 200);

    let where = [];
    let params = [];

    // viewer角色只能看到自己创建的数据
    const role = req.user?.role;
    const username = req.user?.username;
    if (role === 'viewer') {
      where.push("(c.created_by = ? OR c.created_by IS NULL OR c.created_by = '')");
      params.push(username);
    }

    if (keyword) {
      where.push('(domain_name LIKE ? OR cert_code LIKE ? OR bind_domain LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (issuer) {
      where.push('issuer = ?');
      params.push(issuer);
    }
    if (cert_type) {
      where.push('cert_type = ?');
      params.push(cert_type);
    }
    if (status) {
      where.push('status_id = ?');
      params.push(parseInt(status));
    }
    
    // 即将到期筛选
    if (expiringDays) {
      const days = parseInt(expiringDays) || 30;
      where.push(`valid_to BETWEEN date('now') AND date('now', ?)`);
      params.push(`+${days} days`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const validSortFields = ['domain_name', 'valid_from', 'valid_to', 'issuer', 'purchase_price'];
    const sort = validSortFields.includes(sortField) ? sortField : 'valid_to';
    const order = sortOrder === 'DESC' ? 'DESC' : 'ASC';
    const offset = (parseInt(page) - 1) * cappedPageSize;

    const totalResult = queryOne(`SELECT COUNT(*) as total FROM ssl_certificates ${whereClause}`, params);
    const total = totalResult ? totalResult.total : 0;
    const totalPages = Math.ceil(total / cappedPageSize);

    const sql = `
      SELECT c.*, s.name as status_name, s.color as status_color
      FROM ssl_certificates c
      LEFT JOIN asset_status s ON c.status_id = s.id
      ${whereClause}
      ORDER BY c.${sort} ${order}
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
    console.error('Error fetching certificates:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 获取单个证书 ============
router.get('/:id', (req, res) => {
  try {
    const cert = queryOne(`
      SELECT c.*, s.name as status_name, s.color as status_color,
             a.name as bind_asset_name, a.asset_code as bind_asset_code
      FROM ssl_certificates c
      LEFT JOIN asset_status s ON c.status_id = s.id
      LEFT JOIN assets a ON c.bind_asset_id = a.id
      WHERE c.id = ?
    `, [parseInt(req.params.id)]);
    
    if (!cert) {
      return res.status(404).json({ success: false, error: 'Certificate not found' });
    }
    
    res.json({ success: true, data: cert });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 创建证书 ============
router.post('/', opsMiddleware, (req, res) => {
  try {
    const {
      cert_code, cert_type, issuer, domain_name, valid_from, valid_to,
      serial_number, fingerprint, key_algorithm,
      cert_file_path, key_file_path, chain_file_path, auto_renew,
      bind_domain, bind_service, bind_asset_id,
      status_id, purchase_price, remarks
    } = req.body;

    if (!cert_code || !domain_name) {
      return res.status(400).json({ success: false, error: 'cert_code and domain_name are required' });
    }

    runSql(`
      INSERT INTO ssl_certificates (
        cert_code, cert_type, issuer, domain_name, valid_from, valid_to,
        serial_number, fingerprint, key_algorithm,
        cert_file_path, key_file_path, chain_file_path, auto_renew,
        bind_domain, bind_service, bind_asset_id,
        status_id, purchase_price, remarks, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [
      cert_code, cert_type || '', issuer || '', domain_name, valid_from || null, valid_to || null,
      serial_number || '', fingerprint || '', key_algorithm || '',
      cert_file_path || '', key_file_path || '', chain_file_path || '', auto_renew || 0,
      bind_domain || '', bind_service || '', bind_asset_id || null,
      status_id || 1, purchase_price || 0, remarks || ''
    ]);

    const lastId = global.db.exec("SELECT last_insert_rowid()")[0].values[0][0];
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'create', 'certificate', lastId, JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const newCert = queryOne('SELECT * FROM ssl_certificates WHERE id = ?', [lastId]);
    res.json({ success: true, data: newCert });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ success: false, error: '证书编号已存在' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 更新证书 ============
router.put('/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    const existing = queryOne('SELECT * FROM ssl_certificates WHERE id = ?', [parseInt(id)]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Certificate not found' });
    }

    const allowedFields = [
      'cert_type', 'issuer', 'domain_name', 'valid_from', 'valid_to',
      'serial_number', 'fingerprint', 'key_algorithm',
      'cert_file_path', 'key_file_path', 'chain_file_path', 'auto_renew',
      'bind_domain', 'bind_service', 'bind_asset_id',
      'status_id', 'purchase_price', 'remarks'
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

    const sql = `UPDATE ssl_certificates SET ${setClause.join(', ')} WHERE id = ?`;
    runSql(sql, values);
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'update', 'certificate', parseInt(id), JSON.stringify(maskObject(req.body)), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    const updated = queryOne(`
      SELECT c.*, s.name as status_name, s.color as status_color
      FROM ssl_certificates c
      LEFT JOIN asset_status s ON c.status_id = s.id
      WHERE c.id = ?
    `, [parseInt(id)]);

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 删除证书 ============
router.delete('/:id', opsMiddleware, (req, res) => {
  try {
    const { id } = req.params;
    const existing = queryOne('SELECT * FROM ssl_certificates WHERE id = ?', [parseInt(id)]);
    
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Certificate not found' });
    }

    runSql('DELETE FROM ssl_certificates WHERE id = ?', [parseInt(id)]);
    saveDatabase();
    // V-20: 写审计日志
    global.db.run(`INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user?.id || null, req.user?.username || 'system', 'delete', 'certificate', parseInt(id), JSON.stringify(existing), req.ip || '', new Date().toISOString()]);
    saveDatabase();

    res.json({ success: true, message: 'Certificate deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 证书统计 ============
router.get('/meta/stats', (req, res) => {
  try {
    const totalResult = queryOne('SELECT COUNT(*) as count FROM ssl_certificates');
    const total = totalResult ? totalResult.count : 0;
    
    const expiringResult = queryOne(`
      SELECT COUNT(*) as count FROM ssl_certificates 
      WHERE valid_to BETWEEN date('now') AND date('now', '+30 days')
    `);
    const expiring30 = expiringResult ? expiringResult.count : 0;
    
    const expiredResult = queryOne(`
      SELECT COUNT(*) as count FROM ssl_certificates 
      WHERE valid_to < date('now')
    `);
    const expired = expiredResult ? expiredResult.count : 0;
    
    const byIssuer = queryAll(`
      SELECT issuer, COUNT(*) as count 
      FROM ssl_certificates 
      GROUP BY issuer
    `);
    
    const byType = queryAll(`
      SELECT cert_type, COUNT(*) as count 
      FROM ssl_certificates 
      GROUP BY cert_type
    `);
    
    const totalValueResult = queryOne('SELECT SUM(purchase_price) as total FROM ssl_certificates');
    const totalValue = totalValueResult ? totalValueResult.total : 0;

    res.json({
      success: true,
      data: {
        total,
        expiring30Days: expiring30,
        expired,
        byIssuer,
        byType,
        totalValue
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 证书类型列表 ============
router.get('/meta/types', (req, res) => {
  try {
    const types = queryAll('SELECT DISTINCT cert_type FROM ssl_certificates WHERE cert_type IS NOT NULL AND cert_type != ""');
    res.json({ success: true, data: types.map(t => t.cert_type) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============ 颁发机构列表 ============
router.get('/meta/issuers', (req, res) => {
  try {
    const issuers = queryAll('SELECT DISTINCT issuer FROM ssl_certificates WHERE issuer IS NOT NULL AND issuer != ""');
    res.json({ success: true, data: issuers.map(i => i.issuer) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
