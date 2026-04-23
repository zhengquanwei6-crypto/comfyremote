# ComfyRemote

ComfyRemote 是一个**移动优先的 ComfyUI 智能远程控制台**。

它当前的目标不是公开商业化发布，而是把一条适合持续内测的产品主链路打磨稳定：

- 手机端作为普通用户主入口
- Web 端优先承担管理后台、发布管理和运营辅助
- LLM 作为增强层接入，但任何 LLM 故障都不得影响登录、上传工作流、生图、任务查看、结果下载和版本更新

## 当前能力概览

### 用户侧

- 登录、注册、刷新 token
- 工作流列表、详情、上传与智能分析
- 动态工作流表单
- 单任务批量生成
- 任务详情、失败诊断、重新生成、取消任务
- 输出图库、收藏、筛选、分享
- 参数预设保存、重命名、删除
- Android 客户端更新检查与 APK 下载

### 管理侧

- 管理后台登录
- 用户管理
- 全站任务筛选与取消
- 工作流上下架与共享
- 发布管理、APK artifact 上传、版本发布
- 审计日志与基础统计

### AI 增强

- 提示词优化
- 风格改写
- 负向提示词生成
- 工作流智能分析
- 任务失败诊断

## 技术栈

- Monorepo：pnpm workspace
- API：NestJS、Prisma、PostgreSQL、Redis、BullMQ、MinIO、WebSocket
- Web：Next.js 15、React、Tailwind、TanStack Query、Zustand
- Mobile：Expo、React Native、React Navigation、TanStack Query、Zustand
- Shared：`@comfyremote/shared` 作为 DTO、schema、常量和协议的单一来源

## 仓库结构

```text
D:\webcomfyui
├─ apps
│  ├─ api
│  ├─ mobile
│  └─ web
├─ deploy
├─ packages
│  └─ shared
├─ scripts
├─ FEATURE_ROADMAP_PLAN.md
├─ PROJECT_HANDOFF_PLAN.md
├─ EXECUTION_BACKLOG.md
└─ RELEASE_QA_CHECKLIST.md
```

## 快速开始

### 1. 安装依赖

```powershell
pnpm install
```

### 2. 准备环境变量

```powershell
Copy-Item .env.example .env
```

然后根据本地环境填写：

- PostgreSQL / Redis / MinIO
- JWT secrets
- ComfyUI 地址
- LLM 配置

### 3. 启动基础依赖

```powershell
pnpm db:up
```

### 4. 生成 Prisma Client 与数据库

```powershell
pnpm prisma:generate
pnpm prisma:migrate
pnpm prisma:seed
```

### 5. 启动开发环境

```powershell
pnpm build:shared
pnpm dev
```

常用单独启动命令：

```powershell
pnpm dev:api
pnpm dev:web
pnpm dev:shared
```

## 常用命令

### 统一发布验收

```powershell
pnpm run verify:release
```

### VPS 预检

```powershell
pnpm run preflight:vps -- -Target root@your-vps-host
```

### 安全部署到 VPS

```powershell
pnpm run deploy:vps:safe -- -Target root@your-vps-host
```

### 本地数据库辅助

```powershell
pnpm db:up
pnpm db:down
pnpm db:reset
```

## 文档入口

### 产品与路线

- [FEATURE_ROADMAP_PLAN.md](./FEATURE_ROADMAP_PLAN.md)
- [EXECUTION_BACKLOG.md](./EXECUTION_BACKLOG.md)

### 项目交接与执行规范

- [PROJECT_HANDOFF_PLAN.md](./PROJECT_HANDOFF_PLAN.md)

### 发布与部署

- [RELEASE_QA_CHECKLIST.md](./RELEASE_QA_CHECKLIST.md)
- [deploy/README.md](./deploy/README.md)
- [deploy/ROLLBACK_RUNBOOK.md](./deploy/ROLLBACK_RUNBOOK.md)

## 当前执行原则

- 手机端优先，但复杂管理能力放在 Web 端
- 先保证内测稳定性，再做大规模商业化能力
- 所有跨端接口变化先改 `packages/shared`
- 不把 APK、token、env、VPN 配置、keystore、日志、压缩包提交进仓库
- LLM 只做增强，不接管生图主链路

## 说明

旧的 `deploy-v3.x.sh` 脚本和部分历史产物保留在仓库里，仅作参考；当前推荐入口以本文档和 `deploy/README.md` 中列出的脚本为准。
