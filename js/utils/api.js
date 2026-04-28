/**
 * API 请求封装
 * P2-18: 统一 API 调用
 */

/**
 * API 配置
 */
const API_CONFIG = {
  baseURL: '/api',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
};

/**
 * 请求拦截器
 */
const requestInterceptors = [];
const responseInterceptors = [];

/**
 * 添加请求拦截器
 */
function addRequestInterceptor(fn) {
  requestInterceptors.push(fn);
}

/**
 * 添加响应拦截器
 */
function addResponseInterceptor(fn) {
  responseInterceptors.push(fn);
}

/**
 * 核心请求函数
 */
async function request(url, options = {}) {
  // 合并配置
  const config = {
    ...API_CONFIG,
    ...options,
    headers: {
      ...API_CONFIG.headers,
      ...options.headers
    }
  };

  // 处理 URL
  const fullURL = url.startsWith('http') ? url : `${config.baseURL}${url}`;

  // 添加 Token
  const token = localStorage.getItem('token');
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }

  // 执行请求拦截器
  let requestConfig = { url: fullURL, ...config };
  for (const interceptor of requestInterceptors) {
    requestConfig = await interceptor(requestConfig);
  }

  // 创建超时控制
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.timeout);
  config.signal = controller.signal;

  try {
    const response = await fetch(requestConfig.url, {
      method: config.method || 'GET',
      headers: config.headers,
      body: config.body,
      signal: config.signal
    });

    clearTimeout(timeoutId);

    // 解析响应
    let data;
    const contentType = response.headers.get('content-type');
    if (contentType?.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    // 执行响应拦截器
    let result = { response, data };
    for (const interceptor of responseInterceptors) {
      result = await interceptor(result);
    }

    // 检查响应状态
    if (!response.ok) {
      throw new APIError(data.error || 'Request failed', response.status, data);
    }

    return result.data;
  } catch (error) {
    clearTimeout(timeoutId);

    if (error.name === 'AbortError') {
      throw new APIError('Request timeout', 408);
    }

    throw error;
  }
}

/**
 * API 错误类
 */
class APIError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'APIError';
    this.status = status;
    this.data = data;
  }
}

/**
 * 便捷方法
 */
const api = {
  get(url, params, options) {
    if (params) {
      const searchParams = new URLSearchParams(params);
      url = `${url}?${searchParams.toString()}`;
    }
    return request(url, { ...options, method: 'GET' });
  },

  post(url, data, options) {
    return request(url, {
      ...options,
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  put(url, data, options) {
    return request(url, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(data)
    });
  },

  patch(url, data, options) {
    return request(url, {
      ...options,
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  },

  delete(url, options) {
    return request(url, { ...options, method: 'DELETE' });
  },

  upload(url, file, options = {}) {
    const formData = new FormData();
    formData.append('file', file);
    
    if (options.data) {
      Object.entries(options.data).forEach(([key, value]) => {
        formData.append(key, value);
      });
    }

    return request(url, {
      ...options,
      method: 'POST',
      body: formData,
      headers: {} // 让浏览器自动设置 Content-Type
    });
  }
};

/**
 * 资源 API
 */
const AssetAPI = {
  list: (params) => api.get('/assets', params),
  get: (id) => api.get(`/assets/${id}`),
  create: (data) => api.post('/assets', data),
  update: (id, data) => api.put(`/assets/${id}`, data),
  delete: (id) => api.delete(`/assets/${id}`)
};

/**
 * 工单 API
 */
const WorkorderAPI = {
  list: (params) => api.get('/workorders', params),
  get: (id) => api.get(`/workorders/${id}`),
  create: (data) => api.post('/workorders', data),
  update: (id, data) => api.put(`/workorders/${id}`, data),
  handle: (id, data) => api.post(`/workorders/${id}/handle`, data)
};

/**
 * 告警 API
 */
const AlertAPI = {
  list: (params) => api.get('/alerts', params),
  get: (id) => api.get(`/alerts/${id}`),
  acknowledge: (id) => api.post(`/alerts/${id}/acknowledge`),
  resolve: (id) => api.post(`/alerts/${id}/resolve`),
  silence: (id, data) => api.post(`/alerts/${id}/silence`, data)
};

/**
 * 用户 API
 */
const UserAPI = {
  list: (params) => api.get('/users', params),
  get: (id) => api.get(`/users/${id}`),
  create: (data) => api.post('/users', data),
  update: (id, data) => api.put(`/users/${id}`, data),
  delete: (id) => api.delete(`/users/${id}`)
};

/**
 * 认证 API
 */
const AuthAPI = {
  login: (credentials) => api.post('/auth/login', credentials),
  logout: () => api.post('/auth/logout'),
  refresh: () => api.post('/auth/refresh'),
  me: () => api.get('/auth/me')
};

/**
 * 初始化默认拦截器
 */
function initInterceptors() {
  // 请求日志
  addRequestInterceptor(config => {
    console.log(`[API] ${config.method || 'GET'} ${config.url}`);
    return config;
  });

  // 响应错误处理
  addResponseInterceptor(({ response, data }) => {
    if (response.status === 401) {
      // Token 过期，跳转登录
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login.html';
    }
    return { response, data };
  });
}

// 自动初始化
initInterceptors();

// 导出
window.api = api;
window.API = api;
window.AssetAPI = AssetAPI;
window.WorkorderAPI = WorkorderAPI;
window.AlertAPI = AlertAPI;
window.UserAPI = UserAPI;
window.AuthAPI = AuthAPI;
window.APIError = APIError;
