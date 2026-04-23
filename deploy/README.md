# ComfyRemote 生产部署说明

这份文档描述当前项目的 VPS 部署方式。目标不是追求花哨的自动化，而是保证下面这条链路稳定、可重复、可回滚：

**本地验收 -> VPS 预检 -> 远端备份 -> 部署 -> 健康检查 -> 手机端更新验证**

## 1. 当前生产拓扑

- API：NestJS
- Web：Next.js
- 数据库：PostgreSQL
- 队列 / 缓存：Redis
- 对象存储：MinIO
- 反向代理：Caddy
- 进程编排：Docker Compose

生产 Compose 文件：

- [docker-compose.prod.yml](./docker-compose.prod.yml)

核心脚本：

- [scripts/deploy.sh](./scripts/deploy.sh)
- [scripts/backup-stack.sh](./scripts/backup-stack.sh)
- [scripts/backup-postgres.sh](./scripts/backup-postgres.sh)
- [scripts/backup-minio.sh](./scripts/backup-minio.sh)
- [scripts/deploy-vps-safe.ps1](./scripts/deploy-vps-safe.ps1)
- [../scripts/vps-preflight.ps1](../scripts/vps-preflight.ps1)
- [../scripts/verify-release.ps1](../scripts/verify-release.ps1)

## 2. 一次性准备

### 2.1 VPS

- Ubuntu VPS
- 已安装 Docker Engine 与 Docker Compose Plugin
- 已创建部署目录，例如 `/opt/comfyremote`
- 已开放部署所需端口
- DNS 已正确指向当前 VPS

首次初始化可参考：

```bash
bash /opt/comfyremote/deploy/scripts/bootstrap-vps.sh
```

### 2.2 生产环境变量

在 VPS 仓库根目录准备：

```bash
cp deploy/.env.prod.example deploy/.env.prod
```

然后填入真实生产值。不要把 `deploy/.env.prod` 提交到 Git。

至少确认这些字段正确：

- PostgreSQL 用户名、密码、库名
- JWT secrets
- `PUBLIC_API_BASE_URL`
- MinIO / S3 配置
- ComfyUI 地址
- LLM 配置
- CORS / 域名 / 证书相关配置

## 3. 本地发版前固定动作

### 3.1 统一验收

```powershell
pnpm run verify:release
```

### 3.2 VPS 预检

```powershell
pnpm run preflight:vps -- -Target root@your-vps-host
```

如需携带 APK 一起检查：

```powershell
pnpm run preflight:vps -- -Target root@your-vps-host -ApkPath D:\path\ComfyRemote-release.apk
```

## 4. 远端备份

在 VPS 上执行：

```bash
cd /opt/comfyremote
bash deploy/scripts/backup-stack.sh
```

默认输出目录：

- `deploy/backups/postgres/`
- `deploy/backups/minio/`
- `deploy/backups/manifests/`

`backup-stack.sh` 会写入 manifest，记录：

- 时间戳
- 当前版本号
- 当前 Git 提交信息（若可用）
- PostgreSQL 备份文件路径
- MinIO 备份目录
- 当前 Compose 镜像与状态

## 5. 正式部署

### 5.1 推荐：从本地走统一脚本

```powershell
pnpm run deploy:vps:safe -- -Target root@your-vps-host
```

它会自动执行：

1. 本地统一验收
2. VPS 预检
3. 同步仓库到 VPS
4. 远端备份
5. 远端部署
6. API 健康检查

### 5.2 仅在 VPS 上执行部署

如果代码已经同步到 VPS，可直接在服务器运行：

```bash
cd /opt/comfyremote
bash deploy/scripts/deploy.sh
```

`deploy.sh` 会：

- `docker compose up -d --build --remove-orphans`
- 等待容器稳定
- 轮询 API 健康检查
- 输出 Compose 状态

## 6. 部署后验收

至少检查：

```bash
curl -fsS https://api.jellybook.xyz/api/v1/health
```

并确认：

- Web 管理后台可登录
- 公开 release 页面可访问
- 手机端可检查更新
- APK 下载链接有效
- 关键 AI 功能仍可正常返回，或在 LLM 不可用时正常降级

## 7. 常见日常操作

### 查看状态

```bash
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod ps
```

### 查看日志

```bash
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod logs --tail=100 api web caddy
```

### 重新部署

```bash
cd /opt/comfyremote
bash deploy/scripts/backup-stack.sh
bash deploy/scripts/deploy.sh
```

## 8. 回滚

回滚说明单独放在：

[ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md)

## 9. 注意事项

- 不要把生产密码、token、VPN 配置、keystore、压缩包备份提交进仓库
- 不要跳过备份直接部署涉及数据库风险的变更
- 不要用旧的 `deploy-v3.x.sh` 作为主部署入口；这些脚本只保留做历史参考
- LLM 故障不得阻断登录、上传工作流、生图、查看任务和更新检查主链路
