# 贡献指南

感谢您对 OpsPilot 项目的关注！我们欢迎所有形式的贡献，包括但不限于：

- 🐛 报告 Bug
- 💡 提出新功能建议
- 📝 改进文档
- 🔧 修复代码
- 🧪 添加测试

## 如何贡献

### 1. 报告 Bug 或提出建议

如果您发现了 Bug 或有新功能建议，请：

1. 检查 [Issues](https://github.com/yourusername/opspilot/issues) 是否已有相关讨论
2. 如果没有，请创建一个新的 Issue
3. 请提供详细的描述，包括：
   - 问题复现步骤
   - 预期行为
   - 实际行为
   - 环境信息（Node.js 版本、操作系统等）

### 2. 提交代码贡献

#### Fork 项目

1. Fork 本仓库到您的 GitHub 账户
2. 克隆您的 Fork 到本地
   ```bash
   git clone https://github.com/yourusername/opspilot.git
   cd opspilot
   ```

#### 创建特性分支

```bash
git checkout -b feature/your-feature-name
```

#### 提交更改

1. 编写代码
2. 运行测试
3. 提交代码，遵循提交规范

```bash
git add .
git commit -m "feat: add your feature"
```

#### 推送到远程

```bash
git push origin feature/your-feature-name
```

#### 创建 Pull Request

1. 访问您的 Fork 仓库
2. 点击 "Compare & pull request"
3. 填写 PR 描述
4. 等待代码审查

### 3. 代码规范

#### 提交规范

提交信息格式：`类型: 简短描述`

可用类型：
- `feat:` - 新功能
- `fix:` - 修复 bug
- `docs:` - 文档更新
- `style:` - 代码格式调整（不影响功能）
- `refactor:` - 重构代码
- `test:` - 添加或修改测试
- `chore:` - 构建/工具相关更改

示例：
```
feat: 添加作业编排功能
fix: 修复工单状态流转问题
docs: 更新 API 文档
```

#### 代码风格

- 遵循 JavaScript Standard Style
- 使用 2 空格缩进
- 文件末尾保留换行符
- 使用单引号

#### 分支规范

- `main` - 主分支（生产环境）
- `develop` - 开发分支
- `feature/*` - 功能分支
- `hotfix/*` - 紧急修复分支

### 4. 开发环境设置

```bash
# 1. 克隆项目
git clone https://github.com/yourusername/opspilot.git
cd opspilot

# 2. 安装依赖
npm install

# 3. 配置环境变量
cp .env.example .env
# 编辑 .env 文件，设置 JWT_SECRET 和 ENCRYPTION_KEY

# 4. 启动服务
JWT_SECRET=your-secret-key node server/index.js
```

### 5. 测试

```bash
# 运行所有测试
npm test

# 运行特定测试
npm test -- --testPathPattern=assets

# 生成测试覆盖率报告
npm run test:coverage
```

### 6. 文档贡献

如果您发现文档有误或不完整，请：

1. 在 docs/ 目录中找到相关文档
2. 提交修改
3. 如果是 API 文档，请确保与代码保持一致

### 7. 代码审查流程

1. 提交 PR 后，会自动触发 CI 检查
2. 维护者会审查代码
3. 可能会有修改建议
4. 通过审查后合并到主分支

### 8. 行为准则

我们采用 [Contributor Covenant](https://www.contributor-covenant.org/) 行为准则：

- 使用友好和包容的语言
- 尊重不同的观点和经历
- 优雅地接受建设性批评
- 关注对社区最有利的事情

### 9. 问题反馈

如果您在贡献过程中遇到问题，请：

1. 查看 [FAQ](#常见问题)
2. 搜索 [Issues](https://github.com/yourusername/opspilot/issues)
3. 创建新的 Issue 或在现有 Issue 中讨论

### 10. 感谢

感谢所有为 OpsPilot 项目做出贡献的人！您的每一份贡献都让这个项目变得更好。

---

**Happy Coding! 🚀**
