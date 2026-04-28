# 更新日志

所有本项目的重大变更都会记录在此文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，
并遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

---

## [2.0.0] - 2026-04-29

### ✨ 新增功能

#### 作业编排 (Task-A)
- 批量主机选择执行功能
- Shell 命令/脚本执行
- SSH 远程执行
- 脚本库管理
- 执行历史记录

#### 监控告警对接 (Task-B)
- Alertmanager Webhook 接收器
- 告警规则配置页面
- 告警收敛与去重
- 告警→工单自动创建
- 告警历史与统计分析

#### 通知渠道集成 (Task-C)
- 飞书 WebHook 机器人通知
- 邮件 SMTP 发送
- Slack Incoming Webhook
- 通知模板配置
- 升级策略（超时未处理→升级）

### 🔧 改进

- 优化资产管理界面
- 优化工单管理流程
- 改进仪表盘统计图表
- 增强安全性（XSS 防护、权限校验）

### 🐛 修复

- 修复 JWT 认证问题
- 修复数据库迁移问题
- 修复前端页面加载问题

---

## [1.0.0] - 2026-04-10

### ✨ 新增功能

#### 资产管理
- 物理服务器管理
- 云服务器管理
- 域名管理
- SSL 证书管理
- 资产分类与状态管理

#### 工单管理
- 工单创建与流转
- 工单审批流程
- 工单状态跟踪
- 工单统计分析

#### 仪表盘
- 资产统计图表
- 证书到期预警
- 工单状态分布

### 🔧 技术栈

- Node.js 18+
- Express.js 4.x
- sql.js (WebAssembly SQLite)
- ssh2 (SSH 客户端)

---

## 开发计划

### 未来版本

- [ ] 多租户支持
- [ ] 审计日志
- [ ] API 文档自动生成
- [ ] WebSocket 实时通知
- [ ] 移动端适配
- [ ] 国际化支持

---

## 版本号说明

本项目遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)：

- **主版本号 (MAJOR)**: 不兼容的 API 修改
- **次版本号 (MINOR)**: 向后兼容的功能新增
- **修订号 (PATCH)**: 向后兼容的问题修正

---

## 贡献者

感谢所有为 OpsPilot 项目做出贡献的人！

- [Your Name](https://github.com/yourusername) - 项目发起人
- [Contributor Name](https://github.com/contributor) - 贡献者

---

**查看完整变更记录请访问：** https://github.com/yourusername/opspilot/releases
