/**
 * RBAC 权限检查中间件
 * P1-1: 权限管理模块
 */

/**
 * 检查用户是否拥有指定权限
 * @param {string} permission - 权限名称，如 'assets:write'
 */
function checkPermission(permission) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }

      // admin 角色拥有所有权限
      if (req.user.role === 'admin') {
        return next();
      }

      // 查询用户角色
      const userRoles = global.db.exec(`
        SELECT r.name, r.id 
        FROM user_roles ur 
        JOIN roles r ON ur.role_id = r.id 
        WHERE ur.user_id = ?
      `, [req.user.id]);

      if (!userRoles[0]?.values?.length) {
        // 如果没有分配角色，使用默认角色
        const defaultRole = global.db.exec(`
          SELECT id FROM roles WHERE name = ?
        `, [req.user.role === 'user' ? 'viewer' : req.user.role]);
        
        if (!defaultRole[0]?.values?.length) {
          return res.status(403).json({ success: false, error: 'Forbidden: No role assigned' });
        }
      }

      // 查询权限
      const permResult = global.db.exec(`
        SELECT p.name 
        FROM role_permissions rp
        JOIN permissions p ON rp.permission_id = p.id
        JOIN user_roles ur ON ur.role_id = rp.role_id
        WHERE ur.user_id = ? AND p.name = ?
      `, [req.user.id, permission]);

      if (!permResult[0]?.values?.length) {
        // 检查角色名是否匹配权限
        const rolePerms = global.db.exec(`
          SELECT p.name 
          FROM role_permissions rp
          JOIN permissions p ON rp.permission_id = p.id
          JOIN roles r ON r.id = rp.role_id
          WHERE r.name = ? AND p.name = ?
        `, [req.user.role, permission]);

        if (!rolePerms[0]?.values?.length) {
          return res.status(403).json({ 
            success: false, 
            error: `Forbidden: Missing permission '${permission}'` 
          });
        }
      }

      next();
    } catch (err) {
      console.error('[RBAC] Permission check error:', err.message);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  };
}

/**
 * 检查用户是否拥有任一权限
 * @param {string[]} permissions - 权限名称数组
 */
function checkAnyPermission(permissions) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }

      if (req.user.role === 'admin') {
        return next();
      }

      const placeholders = permissions.map(() => '?').join(',');
      const permResult = global.db.exec(`
        SELECT DISTINCT p.name 
        FROM role_permissions rp
        JOIN permissions p ON rp.permission_id = p.id
        JOIN roles r ON r.id = rp.role_id
        WHERE r.name = ? AND p.name IN (${placeholders})
      `, [req.user.role, ...permissions]);

      if (permResult[0]?.values?.length) {
        return next();
      }

      return res.status(403).json({ 
        success: false, 
        error: `Forbidden: Missing one of permissions: ${permissions.join(', ')}` 
      });
    } catch (err) {
      console.error('[RBAC] Permission check error:', err.message);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  };
}

/**
 * 获取用户所有权限
 * @param {number} userId - 用户ID
 * @returns {string[]} 权限名称数组
 */
function getUserPermissions(userId) {
  try {
    const result = global.db.exec(`
      SELECT DISTINCT p.name 
      FROM role_permissions rp
      JOIN permissions p ON rp.permission_id = p.id
      JOIN user_roles ur ON ur.role_id = rp.role_id
      WHERE ur.user_id = ?
    `, [userId]);

    return (result[0]?.values || []).map(v => v[0]);
  } catch (err) {
    console.error('[RBAC] Get user permissions error:', err.message);
    return [];
  }
}

/**
 * 为用户分配角色
 * @param {number} userId - 用户ID
 * @param {string} roleName - 角色名称
 * @param {number} assignedBy - 分配者ID
 */
function assignRole(userId, roleName, assignedBy) {
  try {
    const roleResult = global.db.exec('SELECT id FROM roles WHERE name = ?', [roleName]);
    if (!roleResult[0]?.values?.length) {
      throw new Error(`Role '${roleName}' not found`);
    }
    const roleId = roleResult[0].values[0][0];
    
    global.db.run(`
      INSERT OR REPLACE INTO user_roles (user_id, role_id, assigned_at, assigned_by)
      VALUES (?, ?, ?, ?)
    `, [userId, roleId, new Date().toISOString(), assignedBy]);
    
    return true;
  } catch (err) {
    console.error('[RBAC] Assign role error:', err.message);
    return false;
  }
}

module.exports = {
  checkPermission,
  checkAnyPermission,
  getUserPermissions,
  assignRole
};
