# ComfyRemote 发布 QA 清单

这份清单用于每次内测发版前后的固定检查。它补充 `PROJECT_HANDOFF_PLAN.md`，重点回答两件事：

- 这次版本是否具备发布条件
- 发布后是否真的可用、可回滚、可追踪

不要把服务器密码、真实 token、生产 `.env`、VPN 配置、keystore 或任何私密凭证写进本文档。

## 1. 发布前确认

- 确认本次目标版本号、变更摘要、回滚方式已经写清楚
- 执行 `git status --short --branch`，确认没有意外改动准备被带上
- 确认 APK、AAB、token、env 备份、VPN 配置、压缩包、日志没有被 Git 跟踪
- 确认数据库变更风险已评估；涉及生产数据时，先做备份，再部署
- 确认 `FEATURE_ROADMAP_PLAN.md`、`PROJECT_HANDOFF_PLAN.md`、`EXECUTION_BACKLOG.md` 中的状态与本次变更一致

## 2. 本地统一验收

优先使用统一脚本：

```powershell
pnpm run verify:release
```

该命令默认会执行：

- `git diff --check`
- Shared / API / Mobile / Web `tsc --noEmit`
- `pnpm --filter @comfyremote/shared run build`
- `pnpm exec prisma validate --schema=apps/api/prisma/schema.prisma`
- `pnpm --filter @comfyremote/web exec next build`
- 已提供管理员账号时，附带管理员权限 smoke test

如需跳过管理员 smoke test，可先不设置以下环境变量：

```powershell
$env:SMOKE_ADMIN_EMAIL = ''
$env:SMOKE_ADMIN_PASSWORD = ''
```

如需单独跑权限检查：

```powershell
$env:API_BASE_URL = 'http://localhost:4000/api/v1'
$env:SMOKE_USER_EMAIL = 'demo@example.com'
$env:SMOKE_USER_PASSWORD = 'demopass123'
$env:SMOKE_ADMIN_EMAIL = 'admin@example.com'
$env:SMOKE_ADMIN_PASSWORD = 'adminpass123'
.\scripts\smoke-admin-permissions.ps1
```

## 3. Android 版本与产物确认

- `package.json` 的 `version` 与 `apps/mobile/app.json` 的 `expo.version` 一致
- `apps/mobile/app.json` 的 `android.versionCode` 递增
- 正式签名 APK 构建成功
- 记录 APK 的文件名、大小、SHA256
- 确认 release changelog 无乱码、无占位文案、无私密信息

## 4. 发布管理检查

- 管理员可以创建 release
- 管理员可以上传 APK artifact
- 管理员可以发布 release
- `check-update` 返回最新 Android 版本和可访问下载链接
- 旧 `/settings/app-version` 仍能兼容返回最新可用版本
- 分享下载页可正常展示，下载入口不暴露对象存储内部路径
- 分享 token 超限、过期、禁用时返回明确错误

如需在本地直接创建 Android release：

```powershell
$env:API_BASE_URL = 'https://api.example.com/api/v1'
$env:ADMIN_ACCESS_TOKEN = '<admin access token>'
$env:APK_PATH = 'D:\path\ComfyRemote-release.apk'
$env:RELEASE_CHANGELOG = "- 修复问题`n- 优化体验"
.\scripts\create-android-release.ps1 -Publish
```

## 5. 核心业务 Smoke Test

- 登录：普通用户与管理员都可正常登录
- 刷新：access token 过期后能通过 refresh token 正常续期
- 工作流：能查看工作流列表和详情
- 上传：能上传并分析 ComfyUI JSON 工作流
- 提交：能填写参数并创建任务
- 任务：状态能在 `QUEUED / RUNNING / SUCCEEDED / FAILED / CANCELLED` 之间正确流转
- 输出：成功任务能看到输出图，下载和分享可用
- 取消：用户能取消自己的任务，管理员能取消全站异常任务
- AI：提示词优化、失败诊断、工作流智能分析在 LLM 可用时能成功返回；LLM 不可用时系统能自动降级

## 6. 发布前 VPS 预检

先运行：

```powershell
pnpm run preflight:vps -- -Target root@your-vps-host -ApkPath D:\path\ComfyRemote-release.apk
```

预检会检查：

- 本地工具链
- 版本号对齐
- Git 中是否仍跟踪敏感文件或构建产物
- APK 文件大小与 SHA256
- 远端 Docker / Compose / 目录 / 配置文件是否齐备

## 7. 生产备份、部署与回滚入口

### 7.1 远端备份

部署前必须先做备份：

```bash
bash deploy/scripts/backup-stack.sh
```

它会生成：

- PostgreSQL dump
- MinIO bucket mirror
- 当前版本、镜像、Compose 状态 manifest

### 7.2 安全部署

优先走统一部署包装脚本：

```powershell
pnpm run deploy:vps:safe -- -Target root@your-vps-host
```

该脚本默认顺序：

1. 本地统一验收
2. VPS 预检
3. 同步仓库到 VPS
4. 远端备份
5. 远端 `docker compose up -d --build`
6. API 健康检查

### 7.3 回滚

查看：

[deploy/ROLLBACK_RUNBOOK.md](./deploy/ROLLBACK_RUNBOOK.md)

## 8. 生产部署后验收

- `https://api.jellybook.xyz/api/v1/health` 返回 200
- `https://app.jellybook.xyz/releases` 可访问
- 管理后台登录正常
- `check-update` 返回新版本和正确下载地址
- 手机端能发现更新、弹出强更提示、下载 APK
- 分享页和公开下载页可访问
- API / Web / Caddy 日志没有持续异常

## 9. 发布记录模板

```markdown
## vX.Y.Z - YYYY-MM-DD

- 发布目标：
- 主要变更：
- 数据库变更：
- APK artifact：
- APK SHA256：
- 本地验收结果：
- VPS 预检结果：
- 生产部署结果：
- 已知问题：
- 回滚方式：
- 发布人与执行者：
```

## 10. 最新发布记录

### v3.35.0 - 2026-04-22

- 发布目标：
  - 收口手机端任务详情、图库、工作流表单/预设与管理后台闭环。
- 主要变更：
  - 任务详情新增复盘概览、批量输出回看、AI 失败诊断展示。
  - 图库支持工作流筛选、收藏与直接重新生成。
  - 工作流表单补齐智能控件、预设保存后直接命名、AI 结果弹窗。
  - 管理后台新增队列状态、ComfyUI 连通性、当前发布版本、工作流使用情况。
- 数据库变更：
  - 无新增迁移。
- APK artifact：
  - `app-release.apk`
  - 下载地址：
    [https://api.jellybook.xyz/api/v1/public/releases/cmo9j62wc0005tr05jol4j2sa/download/cmo9jcorh0009tr05wghvjj29](https://api.jellybook.xyz/api/v1/public/releases/cmo9j62wc0005tr05jol4j2sa/download/cmo9jcorh0009tr05wghvjj29)
- APK SHA256：
  - `a5510c44c82e0603a11c803a6dd16c47fd280c37b57ff90373fc2f915a20e630`
- 本地验收结果：
  - `pnpm run verify:release` 通过。
  - Shared / API / Mobile / Web typecheck 通过。
  - Web `next build` 通过。
- VPS 预检结果：
  - 生产备份成功，备份清单：
    `/opt/comfyremote/deploy/backups/manifests/backup-20260422-040307.txt`
- 生产部署结果：
  - `https://api.jellybook.xyz/api/v1/health` 返回 200。
  - `https://app.jellybook.xyz/releases` 返回 200。
  - `check-update` 返回 `3.35.0` 与稳定下载入口。
  - 旧 `/settings/app-version` 已指向 `3.35.0`。
  - APK 实际 GET 下载返回 `HTTP 200`。
- 已知问题：
  - 用 `HEAD` 探测预签名下载 URL 会因为签名方法不匹配返回 403，验收时必须使用真实 `GET`。
- 回滚方式：
  - 使用最近一次 `/opt/comfyremote/deploy/backups/manifests/` 清单对应备份，按 `deploy/ROLLBACK_RUNBOOK.md` 执行。
- 发布人与执行者：
  - Codex
