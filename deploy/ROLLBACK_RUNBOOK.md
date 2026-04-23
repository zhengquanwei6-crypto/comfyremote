# ComfyRemote 回滚 Runbook

这份文档用于生产部署失败或发布后出现高风险问题时的最小回滚步骤。

目标不是提供“万能一键回滚”，而是保证在真实事故下有一条清晰、可执行、不会误删数据的路径。

## 1. 什么时候应该回滚

出现以下任一情况时，应优先考虑回滚：

- API 健康检查持续失败
- 登录、刷新 token、任务提交、输出查看主链路不可用
- 管理员发布、更新检查、APK 下载链路异常
- 数据库迁移导致核心数据读写异常
- 生产问题无法在短时间内热修复

## 2. 回滚前先做的事

1. 先保留当前现场
2. 导出最新日志
3. 记录当前版本号、时间、现象、受影响范围
4. 确认最近一次成功部署对应的备份 manifest

备份 manifest 目录：

- `deploy/backups/manifests/`

## 3. 应用层回滚

如果问题只在应用代码或前端构建，不涉及数据迁移，优先做应用层回滚：

1. 在本地检出最近一个已验证通过的版本
2. 重新同步到 VPS
3. 在 VPS 执行：

```bash
cd /opt/comfyremote
bash deploy/scripts/backup-stack.sh
bash deploy/scripts/deploy.sh
```

4. 检查：

```bash
curl -fsS https://api.jellybook.xyz/api/v1/health
```

5. 再做一次最小业务验证：

- 管理后台登录
- 手机端检查更新
- 创建一个最小任务并确认状态流转

## 4. PostgreSQL 恢复

仅当数据库确实被迁移或破坏，且应用层回滚无法恢复时，再进行数据库恢复。

假设你要恢复的 dump 为：

```bash
deploy/backups/postgres/postgres-YYYYMMDD-HHMMSS.dump
```

恢复前先停止写入侧流量，至少确保当前不会继续执行高风险数据写入。

执行示例：

```bash
cd /opt/comfyremote
set -a
source deploy/.env.prod
set +a

docker exec -i comfyremote_postgres dropdb --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB"
docker exec -i comfyremote_postgres createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
cat deploy/backups/postgres/postgres-YYYYMMDD-HHMMSS.dump | docker exec -i comfyremote_postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists
```

恢复后重新部署应用：

```bash
bash deploy/scripts/deploy.sh
```

## 5. MinIO 恢复

假设你要恢复的对象备份目录为：

```bash
deploy/backups/minio/YYYYMMDD-HHMMSS
```

执行示例：

```bash
cd /opt/comfyremote
set -a
source deploy/.env.prod
set +a

docker run --rm \
  --network comfyremote_backend \
  --entrypoint /bin/sh \
  -e S3_ACCESS_KEY \
  -e S3_SECRET_KEY \
  -e S3_BUCKET \
  -v "$PWD/deploy/backups/minio/YYYYMMDD-HHMMSS:/restore" \
  minio/mc:latest \
  -lc 'mc alias set target http://minio:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null && mc mirror --overwrite /restore "target/$S3_BUCKET"'
```

## 6. 回滚后验收

回滚完成后至少确认：

- `https://api.jellybook.xyz/api/v1/health` 返回 200
- 登录正常
- 工作流列表可访问
- 任务提交与状态流转正常
- 输出图可访问
- 更新检查与 APK 下载可用

## 7. 事故记录

每次回滚都要记录：

- 事故时间
- 回滚原因
- 受影响版本
- 恢复到的版本
- 用到的备份 manifest
- 是否涉及 PostgreSQL / MinIO 恢复
- 后续待修问题
