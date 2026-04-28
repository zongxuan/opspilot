/**
 * 路径安全工具
 * 安全-9: 路径遍历风险防护
 */

const path = require('path');

/**
 * 允许的基础目录
 */
const ALLOWED_BASE_DIRS = [
  process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'),
  process.env.ARCHIVE_DIR || path.join(__dirname, '../../archives'),
  process.env.LOG_DIR || path.join(__dirname, '../../logs')
];

/**
 * 危险文件扩展名
 */
const DANGEROUS_EXTENSIONS = [
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs', '.js', '.jar',
  '.php', '.asp', '.aspx', '.jsp', '.cgi', '.pl'
];

/**
 * 规范化路径
 */
function normalizePath(inputPath) {
  // 移除空字节
  let normalized = inputPath.replace(/\0/g, '');
  
  // 解析为绝对路径
  normalized = path.resolve(normalized);
  
  // 规范化（处理 ../ 和 ./）
  normalized = path.normalize(normalized);
  
  return normalized;
}

/**
 * 验证路径是否在允许的目录内
 */
function isPathAllowed(inputPath, allowedDirs = ALLOWED_BASE_DIRS) {
  try {
    const normalizedPath = normalizePath(inputPath);
    
    return allowedDirs.some(allowedDir => {
      const normalizedAllowed = normalizePath(allowedDir);
      return normalizedPath.startsWith(normalizedAllowed + path.sep) || 
             normalizedPath === normalizedAllowed;
    });
  } catch (error) {
    return false;
  }
}

/**
 * 安全拼接路径
 */
function safeJoin(baseDir, ...segments) {
  // 过滤危险字符
  const safeSegments = segments.map(segment => {
    if (typeof segment !== 'string') {
      throw new Error('Path segment must be a string');
    }
    
    // 移除危险字符
    let safe = segment.replace(/\0/g, '');
    safe = safe.replace(/\.\./g, '');
    safe = safe.replace(/[<>:"|?*]/g, '_');
    
    return safe;
  });
  
  const result = path.join(baseDir, ...safeSegments);
  
  // 验证结果路径
  if (!isPathAllowed(result, [baseDir])) {
    throw new Error('Path traversal detected');
  }
  
  return result;
}

/**
 * 验证文件名
 */
function validateFilename(filename) {
  if (!filename || typeof filename !== 'string') {
    return { valid: false, error: 'Filename is required' };
  }
  
  // 检查长度
  if (filename.length > 255) {
    return { valid: false, error: 'Filename too long' };
  }
  
  // 检查危险字符
  if (/[<>:"|?*\x00-\x1f]/.test(filename)) {
    return { valid: false, error: 'Filename contains invalid characters' };
  }
  
  // 检查路径遍历
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return { valid: false, error: 'Path traversal attempt detected' };
  }
  
  // 检查扩展名
  const ext = path.extname(filename).toLowerCase();
  if (DANGEROUS_EXTENSIONS.includes(ext)) {
    return { valid: false, error: 'File type not allowed' };
  }
  
  return { valid: true };
}

/**
 * 获取安全的文件扩展名
 */
function getSafeExtension(filename) {
  const ext = path.extname(filename).toLowerCase();
  
  // 扩展名白名单
  const allowedExtensions = [
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.ico',
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
    '.txt', '.log', '.csv', '.json', '.xml', '.yaml', '.yml',
    '.zip', '.tar', '.gz', '.rar', '.7z'
  ];
  
  if (allowedExtensions.includes(ext)) {
    return ext;
  }
  
  // 未知扩展名，返回 .bin
  return '.bin';
}

/**
 * 生成安全文件名
 */
function generateSafeFilename(originalName) {
  const validation = validateFilename(originalName);
  if (!validation.valid) {
    // 生成随机文件名
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8);
    return `${timestamp}-${random}.bin`;
  }
  
  // 清理文件名
  let safe = originalName.replace(/\s+/g, '_');
  safe = safe.replace(/[^a-zA-Z0-9._-]/g, '_');
  
  // 添加时间戳避免冲突
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  const timestamp = Date.now();
  
  return `${base}-${timestamp}${ext}`;
}

/**
 * 路径安全中间件
 */
function pathSecurityMiddleware(req, res, next) {
  // 检查请求路径
  const requestPath = decodeURIComponent(req.path);
  
  // 检查路径遍历
  if (requestPath.includes('..') || requestPath.includes('~')) {
    return res.status(400).json({
      success: false,
      error: 'Invalid path'
    });
  }
  
  // 检查查询参数中的路径
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === 'string' && (value.includes('..') || value.includes('~'))) {
      return res.status(400).json({
        success: false,
        error: 'Invalid parameter'
      });
    }
  }
  
  next();
}

/**
 * 安全文件下载
 */
function safeFileDownload(baseDir, filename) {
  // 验证文件名
  const validation = validateFilename(filename);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  
  // 构建安全路径
  const filePath = safeJoin(baseDir, filename);
  
  // 再次验证
  if (!isPathAllowed(filePath, [baseDir])) {
    throw new Error('Access denied');
  }
  
  return filePath;
}

/**
 * 目录遍历保护
 */
function preventDirectoryListing(dirPath) {
  const fs = require('fs');
  const indexPath = path.join(dirPath, 'index.html');
  
  // 创建空 index.html 防止目录列表
  if (!fs.existsSync(indexPath)) {
    fs.writeFileSync(indexPath, '<!DOCTYPE html><html><head><title>403</title></head><body><h1>403 Forbidden</h1></body></html>');
  }
}

module.exports = {
  ALLOWED_BASE_DIRS,
  DANGEROUS_EXTENSIONS,
  normalizePath,
  isPathAllowed,
  safeJoin,
  validateFilename,
  getSafeExtension,
  generateSafeFilename,
  pathSecurityMiddleware,
  safeFileDownload,
  preventDirectoryListing
};
