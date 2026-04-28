/**
 * 统一响应格式工具
 */

/**
 * 成功响应
 */
function success(res, data, message = '操作成功') {
  return res.json({
    success: true,
    message,
    data,
    timestamp: new Date().toISOString()
  });
}

/**
 * 错误响应
 * @param {Object} res - Express response
 * @param {number} status - HTTP 状态码
 * @param {string} error - 错误信息
 * @param {string} code - 错误代码（可选）
 */
function error(res, status = 500, error = '服务器错误', code = null) {
  const response = {
    success: false,
    error,
    timestamp: new Date().toISOString()
  };
  if (code) response.code = code;
  return res.status(status).json(response);
}

/**
 * 参数错误 (400)
 */
function badRequest(res, message = '参数错误', code = 'BAD_REQUEST') {
  return error(res, 400, message, code);
}

/**
 * 未授权 (401)
 */
function unauthorized(res, message = '未授权访问', code = 'UNAUTHORIZED') {
  return error(res, 401, message, code);
}

/**
 * 禁止访问 (403)
 */
function forbidden(res, message = '禁止访问', code = 'FORBIDDEN') {
  return error(res, 403, message, code);
}

/**
 * 资源不存在 (404)
 */
function notFound(res, message = '资源不存在', code = 'NOT_FOUND') {
  return error(res, 404, message, code);
}

/**
 * 服务器错误 (500)
 */
function serverError(res, message = '服务器内部错误', code = 'INTERNAL_ERROR') {
  return error(res, 500, message, code);
}

module.exports = {
  success,
  error,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  serverError
};
