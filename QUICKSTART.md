# 快速开始指南

本指南将帮助您在 5 分钟内启动 OpsPilot 运维管理平台。

## 前提条件

- Node.js >= 18.0.0
- npm 或 yarn

## 快速启动

### 1. 下载项目

```bash
# 克隆项目
git clone https://github.com/yourusername/opspilot.git
cd opspilot

# 或者下载压缩包并解压
tar -xzf opspilot.tar.gz
cd opspilot
```

### 2. 安装依赖

```bash
npm install
```

### 3. 配置环境变量

```bash
# 复制环境变量模板
cp .env.example .env

# 编辑 .env 文件，设置必要的环境变量
# JWT_SECRET=your-secret-key-here
# ENCRYPTION_KEY=your-64-char-hex-encryption-key
```

### 4. 启动服务

```bash
# 开发环境
JWT_SECRET=your-secret-key node server/index.js

# 或者使用 npm 脚本
npm run dev
```

### 5. 访问应用

- 前端页面: http://localhost:3000/index.html
- API 文档: http://localhost:3000/api-docs
- 健康检查: http://localhost:3000/api/health

### 6. 登录系统

```
用户名: admin
密码: admin123
```

> ⚠️ **重要**: 生产环境请立即修改默认密码！

## 使用 Docker 快速启动

### 1. 创建 .env 文件

```bash
cp .env.example .env
# 编辑 .env 文件，设置 JWT_SECRET 和 ENCRYPTION_KEY
```

### 2. 启动服务

```bash
docker-compose up -d
```

### 3. 查看日志

```bash
docker-compose logs -f opspilot
```

### 4. 停止服务

```bash
docker-compose down
```

## 使用 PM2 生产部署

### 1. 安装 PM2

```bash
npm install -g pm2
```

### 2. 配置环境变量

```bash
export JWT_SECRET=your-production-secret
export ENCRYPTION_KEY=your-production-encryption-key
export NODE_ENV=production
```

### 3. 启动服务

```bash
pm2 start ecosystem.config.js
```

### 4. 保存 PM2 配置

```bash
pm2 save
pm2 startup
```

### 5. 查看状态

```bash
pm2 status
pm2 logs opspilot
```

## 常见问题

### Q: 端口被占用

**A:** 修改端口或停止占用进程

```bash
# 查看占用端口的进程
lsof -i :3000

# 停止进程
kill -9 <PID>

# 或使用其他端口
PORT=8080 JWT_SECRET=your-secret-key node server/index.js
```

### Q: 数据库连接失败

**A:** 检查数据库文件权限

```bash
chmod 644 server/ops.db
```

### Q: JWT 认证失败

**A:** 确保设置了正确的 JWT_SECRET 环境变量

```bash
export JWT_SECRET=your-secret-key
```

## 下一步

- 阅读 [README.md](README.md) 了解详细功能
- 查看 [API 文档](https://yourusername.github.io/opspilot/api-docs)
- 加入社区讨论
- 贡献代码或报告问题

## 获取帮助

- 查看 [FAQ](README.md#常见问题)
- 提交 [Issue](https://github.com/yourusername/opspilot/issues)
- 加入社区讨论

---

**祝您使用愉快！🚀**
