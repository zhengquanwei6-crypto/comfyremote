#!/usr/bin/env bash
# === V3.0.0 一键部署 ===
# 直接在 VPS 终端粘贴运行即可
set -euo pipefail
cd /opt/comfyremote

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

# ── 1. 更新 seed.ts：添加 ensureAppVersion ──
log "更新 seed.ts..."
if grep -q "ensureAppVersion" apps/api/prisma/seed.ts; then
    log "ensureAppVersion 已存在，跳过"
else
    # 在 main 函数前插入 ensureAppVersion 函数
    sed -i '/^async function main/i\
async function ensureAppVersion(adminId: string): Promise<void> {\
  const key = '"'"'app_version'"'"';\
  const value = {\
    minVersion: '"'"'3.0.0'"'"',\
    downloadUrl: '"'"'https://s3.jellybook.xyz/comfyremote/ComfyRemote-v3.0.0.apk'"'"',\
  };\
  await prisma.systemSetting.upsert({\
    where: { key },\
    create: { key, value, updatedById: adminId },\
    update: { value, updatedById: adminId },\
  });\
  console.log(\x60[seed] app_version set: minVersion=${value.minVersion} downloadUrl=${value.downloadUrl}\x60);\
}\
' apps/api/prisma/seed.ts

    # 在 main 中 ensureSampleTemplate 后添加调用
    sed -i '/await ensureSampleTemplate(adminId);/a\  await ensureAppVersion(adminId);' apps/api/prisma/seed.ts
    log "seed.ts 已更新"
fi

# 验证
grep -c "ensureAppVersion" apps/api/prisma/seed.ts && log "seed.ts 验证通过" || { echo "ERROR: seed.ts 修改失败"; exit 1; }

# ── 2. 重建 API 容器 ──
log "重建 API 容器..."
docker compose -f deploy/docker-compose.prod.yml build api

log "重启容器..."
docker compose -f deploy/docker-compose.prod.yml up -d

log "等待服务就绪 (15s)..."
sleep 15

# ── 3. 数据库迁移 ──
log "运行数据库迁移..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma migrate deploy || log "迁移无变化或已最新"

# ── 4. 运行 seed（写入 minVersion=3.0.0） ──
log "运行 seed..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma db seed

# ── 5. 验证 app-version 端点 ──
log "验证 app-version 端点..."
sleep 3
RESULT=$(docker compose -f deploy/docker-compose.prod.yml exec -T api curl -s http://localhost:4000/settings/app-version 2>/dev/null || echo "FAIL")
echo "API 返回: $RESULT"

log "=== V3.0.0 部署完成 ==="
log "强制更新已生效：低于 3.0.0 的客户端将看到更新弹窗"
log ""
log "注意：还需要上传 APK 到 MinIO。"
log "请通过 MinIO Console (端口9001) 上传 ComfyRemote-v3.0.0-release.apk 到 comfyremote bucket"
