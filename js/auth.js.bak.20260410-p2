// ============================================
// AUTH — 用户认证与权限管理
// ============================================

// ============ CSRF Token 工具 ============
function getCsrfToken() {
  const match = document.cookie.match(/csrf_token=([^;]+)/);
  return match ? match[1] : '';
}

// 带 CSRF 的 fetch 封装（用于 POST/PUT/DELETE）
async function fetchWithCsrf(url, options = {}) {
  const token = getCsrfToken();
  const method = (options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };
  if (token && method !== 'GET') headers['X-CSRF-Token'] = token;
  return fetch(url, { ...options, credentials: 'include', headers });
}

// 全局 fetch 拦截器 — 自动附加 Authorization header + CSRF Token
(function initFetchInterceptor() {
  const _fetch = window.fetch.bind(window);

  // 解析 JWT payload（不验证签名，仅读取 exp）
  function parseJWTExp(token) {
    try {
      const payload = token.split('.')[1];
      return JSON.parse(atob(payload)).exp;
    } catch { return null; }
  }

  window.fetch = async function(url, options = {}) {
    const apiUrl = String(url);
    const token = AUTH.getToken();
    if (token && apiUrl.startsWith('/api')) {
      // 检查 token 是否过期，过期则先刷新
      const exp = parseJWTExp(token);
      if (exp && Math.floor(Date.now() / 1000) >= exp) {
        const ok = await AUTH.refresh();
        if (!ok) { AUTH.clearAuth(); window.location.href = '/login.html'; return new Response(JSON.stringify({success:false}), {status:401}); }
      }
      const headers = new Headers(options.headers || {});
      if (!headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${AUTH.getToken()}`);
        options = { ...options, headers };
      }
      // 非 GET 请求自动附加 CSRF Token
      const method = (options.method || 'GET').toUpperCase();
      if (method !== 'GET') {
        const csrfToken = getCsrfToken();
        if (csrfToken && !headers.has('X-CSRF-Token')) {
          headers.set('X-CSRF-Token', csrfToken);
          options = { ...options, headers };
        }
      }
    }
    let res = await _fetch(url, options);
    // 收到 401/403 且非主动刷新的响应，尝试刷新
    if ((res.status === 401 || res.status === 403) && apiUrl.startsWith('/api')) {
      const clone = res.clone();
      const contentType = clone.headers.get('content-type') || '';
      // 非 JSON 响应（HTML 重定向页），清除状态并跳转
      if (!contentType.includes('application/json')) {
        AUTH.clearAuth();
        alert('登录已过期，请重新登录');
        window.location.href = '/login.html';
        return new Response(JSON.stringify({success: false, redirect: true}), {status: res.status});
      }
      let json;
      try { json = await clone.json(); } catch { json = {}; }
      if (json.error === 'Token 已过期' || json.error === 'Token 无效') {
        const refreshed = await AUTH.refresh();
        if (refreshed) {
          const headers = new Headers(options.headers || {});
          headers.set('Authorization', `Bearer ${AUTH.getToken()}`);
          res = await _fetch(url, { ...options, headers });
        } else {
          AUTH.clearAuth();
          alert('登录已过期，请重新登录');
          window.location.href = '/login.html';
        }
      } else if (res.status === 403) {
        alert('您没有权限进行此操作');
      }
    }
    return res;
  };
})();

const AUTH = {
  TOKEN_KEY: 'auth_access_token',
  USER_KEY: 'auth_user',

  // 获取当前用户
  getUser() {
    try {
      const u = localStorage.getItem(this.USER_KEY);
      return u ? JSON.parse(u) : null;
    } catch { return null; }
  },

  // 是否已登录
  isLoggedIn() {
    return !!localStorage.getItem(this.TOKEN_KEY);
  },

  // 获取 Access Token
  getToken() {
    return localStorage.getItem(this.TOKEN_KEY);
  },

  // 登出
  async logout() {
    const token = this.getToken(); // 保存，clearAuth 会清空
    try {
      await fetchWithCsrf('/api/auth/logout', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
      });
    } catch (e) { /* ignore */ }
    this.clearAuth();
    window.location.href = '/login.html';
  },

  clearAuth() {
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
  },

  // 检查是否 admin
  isAdmin() {
    return this.getUser()?.role === 'admin';
  },

  // 检查是否 ops 或 admin
  isOps() {
    const r = this.getUser()?.role;
    return r === 'admin' || r === 'ops';
  },

  // 自动刷新 Token
  async refresh() {
    try {
      const res = await fetchWithCsrf('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include'  // 发送 HttpOnly Cookie
      });
      const json = await res.json();
      if (json.success && json.data.accessToken) {
        localStorage.setItem(this.TOKEN_KEY, json.data.accessToken);
        return true;
      }
    } catch {}
    this.clearAuth();
    return false;
  },

  // 封装带认证的 fetch
  async request(path, options = {}) {
    const token = this.getToken();
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    // 非 GET 请求附加 CSRF Token
    const method = (options.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      const csrfToken = getCsrfToken();
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    }

    let res = await fetch(`/api${path}`, { ...options, headers });

    // Token 过期，尝试刷新
    if (res.status === 401 || res.status === 403) {
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        // 非 JSON 响应（HTML 重定向页），清除状态并跳转
        this.logout();
        return null;
      }
      const json = await res.json().catch(() => ({}));
      if (json.error === 'Token 已过期' || json.error === 'Token 无效') {
        const refreshed = await this.refresh();
        if (refreshed) {
          headers['Authorization'] = `Bearer ${this.getToken()}`;
          res = await fetch(`/api${path}`, { ...options, headers });
        } else {
          this.logout();
          return null;
        }
      }
    }
    return res;
  }
};

// ============ 认证守卫 ============
// 自动守卫：页面加载时自动检查，未登录立即跳转
document.addEventListener('DOMContentLoaded', () => {
  if (!AUTH.isLoggedIn()) {
    window.location.href = '/login.html';
    return;
  }
});

function requireAuth() {
  if (!AUTH.isLoggedIn()) {
    window.location.href = '/login.html';
    return false;
  }
  return true;
}

function requireRole(role) {
  if (!requireAuth()) return false;
  const user = AUTH.getUser();
  if (role === 'admin' && user?.role !== 'admin') {
    alert('需要管理员权限');
    return false;
  }
  if (role === 'ops' && !['admin', 'ops'].includes(user?.role)) {
    alert('需要运维权限');
    return false;
  }
  return true;
}

// 绑定右上角登出按钮
document.getElementById('navbarLogout')?.addEventListener('click', () => AUTH.logout());
