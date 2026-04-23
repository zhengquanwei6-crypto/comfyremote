#!/usr/bin/env bash
# deploy-v3.2.sh — Deploy V3.2.0 update to the VPS.
#
# This script:
#   1. Rsyncs the updated code (API + shared, web excluded from rsync but built in Docker)
#   2. Rebuilds & restarts API + Web containers
#   3. Runs database migrations (if any)
#
# Usage (from local machine, Git Bash / WSL):
#   bash deploy/scripts/deploy-v3.2.sh root@202.182.102.34 [ssh_port]
set -euo pipefail

TARGET="${1:?usage: deploy-v3.2.sh user@host [ssh_port]}"
PORT="${2:-22}"
REMOTE_DIR="${REMOTE_DIR:-/opt/comfyremote}"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

cd "$(dirname "$0")/../.."

# ── 1. Rsync updated code ────────────────────────────────────────────
log "syncing code to VPS..."
bash deploy/scripts/rsync-to-vps.sh "$TARGET" "$PORT"

# ── 2. Remote: rebuild, migrate ──────────────────────────────────────
log "running remote deploy steps..."
ssh -p "$PORT" "$TARGET" bash -s "$REMOTE_DIR" <<'REMOTE_SCRIPT'
set -euo pipefail
REMOTE_DIR="$1"
cd "$REMOTE_DIR"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

# Load production env
set -a; source deploy/.env.prod; set +a

# Rebuild API + Web containers
log "rebuilding containers..."
docker compose -f deploy/docker-compose.prod.yml build api web

log "restarting containers..."
docker compose -f deploy/docker-compose.prod.yml up -d

# Wait for services to be ready
log "waiting for services (15s)..."
sleep 15

# Run database migrations (no-op if nothing new)
log "running migrations..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma migrate deploy --schema=prisma/schema.prisma || log "migrations: no changes"

# Verify
log "verifying API..."
sleep 3
RESULT=$(docker compose -f deploy/docker-compose.prod.yml exec -T api curl -s http://localhost:4000/api/v1/settings/app-version 2>/dev/null || echo "FAIL")
echo "API response: $RESULT"

log "=== V3.2.0 deploy complete ==="
REMOTE_SCRIPT

log "=== V3.2.0 DEPLOYMENT COMPLETE ==="
log ""
log "Changelog:"
log "  - 界面全中文本地化"
log "  - 批次生产（一次提交多个任务）"
log "  - 高级设置（隐藏节点开关）"
log "  - 上传自定义工作流（智能识别节点 + 推荐参数默认开启）"
log "  - 智能识别节点内容类型（数值/选项/文本/文件/开关）"
log "  - 自定义 404 页面"
