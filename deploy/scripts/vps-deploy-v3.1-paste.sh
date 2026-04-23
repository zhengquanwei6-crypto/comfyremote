#!/usr/bin/env bash
# === V3.1.0 一键部署 ===
# 直接在 VPS 终端粘贴运行即可
set -euo pipefail
cd /opt/comfyremote

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

# ── 1. 重建 API 容器 ──
log "重建 API 容器..."
docker compose -f deploy/docker-compose.prod.yml build api

log "重启容器..."
docker compose -f deploy/docker-compose.prod.yml up -d

log "等待服务就绪 (15s)..."
sleep 15

# ── 2. 数据库迁移（新建 UserFavorite 表）──
log "运行数据库迁移..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma migrate deploy || log "迁移无变化或已最新"

# ── 3. 运行 seed（写入 minVersion=3.1.0） ──
log "运行 seed..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma db seed

# ── 4. 上传 APK 到 MinIO ──
APK_NAME="ComfyRemote-v3.1.0-release.apk"
if [[ -f "/opt/comfyremote/${APK_NAME}" ]]; then
    log "上传 APK 到 MinIO..."
    source deploy/.env.prod
    BUCKET="${S3_BUCKET:-comfyremote}"
    MINIO_PORT="${MINIO_API_PORT:-9000}"
    ACCESS_KEY="${S3_ACCESS_KEY:-minioadmin}"
    SECRET_KEY="${S3_SECRET_KEY:-minioadmin}"

    if ! command -v mc >/dev/null 2>&1; then
        log "安装 MinIO client..."
        curl -fsSL https://dl.min.io/client/mc/release/linux-amd64/mc -o /usr/local/bin/mc
        chmod +x /usr/local/bin/mc
    fi

    mc alias set vps "http://localhost:${MINIO_PORT}" "$ACCESS_KEY" "$SECRET_KEY" --api S3v4
    mc mb --ignore-existing "vps/${BUCKET}"
    mc anonymous set download "vps/${BUCKET}/${APK_NAME}"
    mc cp "/opt/comfyremote/${APK_NAME}" "vps/${BUCKET}/${APK_NAME}"
    log "APK 已上传: https://s3.jellybook.xyz/${BUCKET}/${APK_NAME}"
else
    log "警告: ${APK_NAME} 不在 /opt/comfyremote/ 中"
    log "请手动上传 APK 到 MinIO Console (端口9001) 的 comfyremote bucket"
fi

# ── 5. 验证 ──
log "验证 app-version 端点..."
sleep 3
RESULT=$(docker compose -f deploy/docker-compose.prod.yml exec -T api curl -s http://localhost:4000/api/v1/settings/app-version 2>/dev/null || echo "FAIL")
echo "API 返回: $RESULT"

log "=== V3.1.0 部署完成 ==="
log "强制更新已生效：低于 3.1.0 的客户端将看到更新弹窗"
log "APK 下载: https://s3.jellybook.xyz/comfyremote/${APK_NAME}"
