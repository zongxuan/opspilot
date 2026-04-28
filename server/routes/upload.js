/**
 * 文件上传 API
 * P1-2: 文件上传功能
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { authMiddleware } = require('../middleware/auth');
const { success, error, badRequest } = require('../lib/response');

const router = express.Router();
router.use(authMiddleware);

// 上传目录配置
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024; // 默认 10MB
const ALLOWED_TYPES = (process.env.ALLOWED_FILE_TYPES || 'jpg,jpeg,png,gif,pdf,doc,docx,xls,xlsx,txt,log,zip').split(',');

// 确保上传目录存在
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// 存储配置
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const subDir = req.body.category || 'general';
    const dir = path.join(UPLOAD_DIR, subDir);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    // 安全文件名：时间戳 + 随机数 + 原始扩展名
    const ext = path.extname(file.originalname).toLowerCase();
    const safeName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}${ext}`;
    cb(null, safeName);
  }
});

// 文件过滤器
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase().slice(1);
  
  if (!ALLOWED_TYPES.includes(ext)) {
    return cb(new Error(`File type .${ext} is not allowed. Allowed types: ${ALLOWED_TYPES.join(', ')}`), false);
  }
  
  cb(null, true);
};

// Multer 实例
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 10 // 最多 10 个文件
  }
});

/**
 * @swagger
 * /api/upload:
 *   post:
 *     summary: 上传单个文件
 *     tags: [Upload]
 */
router.post('/', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return badRequest(res, 'No file uploaded');
    }

    const fileInfo = {
      filename: req.file.filename,
      originalname: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype,
      path: req.file.path,
      uploaded_by: req.user.username,
      uploaded_at: new Date().toISOString()
    };

    // 记录到数据库（如果有 attachments 表）
    try {
      global.db.run(`
        INSERT INTO attachments (filename, originalname, size, mimetype, path, uploaded_by, uploaded_at, entity_type, entity_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [fileInfo.filename, fileInfo.originalname, fileInfo.size, fileInfo.mimetype, 
          fileInfo.path, fileInfo.uploaded_by, fileInfo.uploaded_at,
          req.body.entity_type || null, req.body.entity_id || null]);
    } catch (e) {
      // 如果表不存在，忽略错误
      console.warn('[UPLOAD] Could not save to database:', e.message);
    }

    res.json(success(fileInfo));
  } catch (err) {
    res.status(500).json(error(err.message));
  }
});

/**
 * @swagger
 * /api/upload/multiple:
 *   post:
 *     summary: 上传多个文件
 *     tags: [Upload]
 */
router.post('/multiple', upload.array('files', 10), (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return badRequest(res, 'No files uploaded');
    }

    const files = req.files.map(file => ({
      filename: file.filename,
      originalname: file.originalname,
      size: file.size,
      mimetype: file.mimetype,
      path: file.path,
      uploaded_by: req.user.username,
      uploaded_at: new Date().toISOString()
    }));

    res.json(success({ files, count: files.length }));
  } catch (err) {
    res.status(500).json(error(err.message));
  }
});

/**
 * @swagger
 * /api/upload/:filename:
 *   get:
 *     summary: 下载文件
 *     tags: [Upload]
 */
router.get('/:filename', (req, res) => {
  try {
    const filename = req.params.filename;
    
    // 安全检查：防止路径遍历
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({ error: 'Invalid filename' });
    }

    // 在所有子目录中查找文件
    const findFile = (dir) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
          const found = findFile(fullPath);
          if (found) return found;
        } else if (item.name === filename) {
          return fullPath;
        }
      }
      return null;
    };

    const filePath = findFile(UPLOAD_DIR);
    
    if (!filePath) {
      return res.status(404).json({ error: 'File not found' });
    }

    res.download(filePath);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/upload/:filename:
 *   delete:
 *     summary: 删除文件
 *     tags: [Upload]
 */
router.delete('/:filename', (req, res) => {
  try {
    const filename = req.params.filename;
    
    // 安全检查
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({ error: 'Invalid filename' });
    }

    // 查找并删除文件
    const findAndDelete = (dir) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
          if (findAndDelete(fullPath)) return true;
        } else if (item.name === filename) {
          fs.unlinkSync(fullPath);
          return true;
        }
      }
      return false;
    };

    if (findAndDelete(UPLOAD_DIR)) {
      res.json(success({ message: 'File deleted' }));
    } else {
      res.status(404).json({ error: 'File not found' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 错误处理中间件
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: `File too large. Max size: ${MAX_FILE_SIZE / 1024 / 1024}MB` });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'Too many files. Max: 10' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err.message.includes('not allowed')) {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

module.exports = router;
