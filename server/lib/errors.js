/**
 * 统一错误码体系
 * P2-10: 错误码定义与处理
 */

/**
 * 错误码定义
 * 格式: [模块][类型][序号]
 * - 模块: A=认证, U=用户, S=服务器, W=工单, L=日志, R=资源, G=通用
 * - 类型: 1=参数错误, 2=权限错误, 3=业务错误, 4=系统错误, 5=外部服务错误
 */
const ErrorCodes = {
  // ========== 通用错误 G ==========
  G10001: { message: '参数缺失', httpCode: 400 },
  G10002: { message: '参数格式错误', httpCode: 400 },
  G10003: { message: '参数值超出范围', httpCode: 400 },
  G20001: { message: '未授权访问', httpCode: 401 },
  G20002: { message: '权限不足', httpCode: 403 },
  G30001: { message: '资源不存在', httpCode: 404 },
  G30002: { message: '资源已存在', httpCode: 409 },
  G30003: { message: '操作冲突', httpCode: 409 },
  G40001: { message: '服务器内部错误', httpCode: 500 },
  G40002: { message: '服务暂时不可用', httpCode: 503 },
  G40003: { message: '请求超时', httpCode: 408 },
  G40004: { message: '请求过于频繁', httpCode: 429 },

  // ========== 认证错误 A ==========
  A10001: { message: '用户名不能为空', httpCode: 400 },
  A10002: { message: '密码不能为空', httpCode: 400 },
  A10003: { message: '邮箱格式不正确', httpCode: 400 },
  A20001: { message: '用户名或密码错误', httpCode: 401 },
  A20002: { message: '登录已过期', httpCode: 401 },
  A20003: { message: 'Token 无效', httpCode: 401 },
  A20004: { message: '账号已被禁用', httpCode: 403 },
  A20005: { message: '账号已被锁定', httpCode: 403 },
  A30001: { message: '用户名已存在', httpCode: 409 },
  A30002: { message: '邮箱已被注册', httpCode: 409 },
  A40001: { message: '密码加密失败', httpCode: 500 },

  // ========== 用户错误 U ==========
  U10001: { message: '用户ID格式错误', httpCode: 400 },
  U20001: { message: '无权访问该用户信息', httpCode: 403 },
  U20002: { message: '无法修改管理员角色', httpCode: 403 },
  U30001: { message: '用户不存在', httpCode: 404 },
  U30002: { message: '无法删除自己', httpCode: 409 },

  // ========== 资产错误 R ==========
  R10001: { message: '资产编号格式错误', httpCode: 400 },
  R10002: { message: '资产类型无效', httpCode: 400 },
  R20001: { message: '无权访问该资产', httpCode: 403 },
  R20002: { message: '无权修改该资产', httpCode: 403 },
  R30001: { message: '资产不存在', httpCode: 404 },
  R30002: { message: '资产编号已存在', httpCode: 409 },
  R30003: { message: '资产正在使用中，无法删除', httpCode: 409 },

  // ========== 工单错误 W ==========
  W10001: { message: '工单标题不能为空', httpCode: 400 },
  W10002: { message: '工单类型无效', httpCode: 400 },
  W10003: { message: '优先级无效', httpCode: 400 },
  W20001: { message: '无权访问该工单', httpCode: 403 },
  W20002: { message: '无权修改该工单', httpCode: 403 },
  W20003: { message: '只有创建人可以关闭工单', httpCode: 403 },
  W30001: { message: '工单不存在', httpCode: 404 },
  W30002: { message: '工单状态不允许此操作', httpCode: 409 },

  // ========== 告警错误 L ==========
  L10001: { message: '告警级别无效', httpCode: 400 },
  L20001: { message: '无权处理该告警', httpCode: 403 },
  L30001: { message: '告警不存在', httpCode: 404 },
  L30002: { message: '告警已被确认', httpCode: 409 },
  L30003: { message: '告警已恢复', httpCode: 409 },

  // ========== 服务错误 S ==========
  S10001: { message: '服务名称不能为空', httpCode: 400 },
  S20001: { message: '无权访问该服务', httpCode: 403 },
  S30001: { message: '服务不存在', httpCode: 404 },
  S30002: { message: '服务名称已存在', httpCode: 409 },
  S40001: { message: '健康检查失败', httpCode: 500 },

  // ========== 外部服务错误 E ==========
  E50001: { message: '数据库操作失败', httpCode: 500 },
  E50002: { message: '缓存服务异常', httpCode: 500 },
  E50003: { message: '消息队列异常', httpCode: 500 },
  E50004: { message: '文件上传失败', httpCode: 500 },
  E50005: { message: '第三方API调用失败', httpCode: 502 }
};

/**
 * 业务错误类
 */
class BusinessError extends Error {
  constructor(code, detail = null) {
    const errorDef = ErrorCodes[code] || ErrorCodes.G40001;
    super(errorDef.message);
    
    this.code = code;
    this.httpCode = errorDef.httpCode;
    this.detail = detail;
    this.timestamp = new Date().toISOString();
    
    Error.captureStackTrace(this, BusinessError);
  }

  toJSON() {
    return {
      success: false,
      error: {
        code: this.code,
        message: this.message,
        detail: this.detail,
        timestamp: this.timestamp
      }
    };
  }
}

/**
 * 创建业务错误
 */
function createError(code, detail = null) {
  return new BusinessError(code, detail);
}

/**
 * 快捷错误创建函数
 */
const Errors = {
  // 通用
  badRequest: (detail) => createError('G10001', detail),
  unauthorized: (detail) => createError('G20001', detail),
  forbidden: (detail) => createError('G20002', detail),
  notFound: (resource) => createError('G30001', `${resource}不存在`),
  conflict: (detail) => createError('G30003', detail),
  internal: (detail) => createError('G40001', detail),
  rateLimited: () => createError('G40004', '请求过于频繁，请稍后重试'),

  // 认证
  invalidCredentials: () => createError('A20001'),
  tokenExpired: () => createError('A20002'),
  tokenInvalid: () => createError('A20003'),
  accountDisabled: () => createError('A20004'),
  accountLocked: () => createError('A20005'),

  // 资源
  assetNotFound: () => createError('R30001'),
  assetExists: () => createError('R30002'),

  // 工单
  workorderNotFound: () => createError('W30001'),
  workorderStatusConflict: () => createError('W30002'),

  // 告警
  alertNotFound: () => createError('L30001')
};

/**
 * 错误处理中间件
 */
function errorHandler(err, req, res, next) {
  // 已经是业务错误
  if (err instanceof BusinessError) {
    return res.status(err.httpCode).json(err.toJSON());
  }

  // JWT 错误
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json(Errors.tokenInvalid().toJSON());
  }
  if (err.name === 'TokenExpiredError') {
    return res.status(401).json(Errors.tokenExpired().toJSON());
  }

  // 验证错误
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'G10002',
        message: '数据验证失败',
        detail: err.details || err.message
      }
    });
  }

  // 其他错误
  console.error('[ErrorHandler]', err);
  
  const isProduction = process.env.NODE_ENV === 'production';
  
  res.status(500).json({
    success: false,
    error: {
      code: 'G40001',
      message: isProduction ? '服务器内部错误' : err.message,
      timestamp: new Date().toISOString()
    }
  });
}

/**
 * 异步路由包装器
 */
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = {
  ErrorCodes,
  BusinessError,
  createError,
  Errors,
  errorHandler,
  asyncHandler
};
