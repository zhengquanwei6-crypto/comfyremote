#!/usr/bin/env bash
# deploy-v3.sh — Deploy V3.0.0 update to the VPS.
#
# This script:
#   1. Copies the V3 APK to the VPS
#   2. Rsyncs the updated code
#   3. Rebuilds & restarts containers (includes new app-version endpoint)
#   4. Uploads the APK to MinIO (S3)
#   5. Runs the seed to set minVersion=3.0.0 with download URL
#
# Usage (from local machine, Git Bash / WSL):
#   bash deploy/scripts/deploy-v3.sh root@202.182.102.54 [ssh_port]
set -euo pipefail

TARGET="${1:?usage: deploy-v3.sh user@host [ssh_port]}"
PORT="${2:-22}"
REMOTE_DIR="${REMOTE_DIR:-/opt/comfyremote}"
APK_NAME="ComfyRemote-v3.0.0-release.apk"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

cd "$(dirname "$0")/../.."

# ── 1. Check APK exists ──────────────────────────────────────────────
if [[ ! -f "$APK_NAME" ]]; then
    echo "ERROR: $APK_NAME not found in project root. Build it first."
    exit 1
fi
log "APK found: $APK_NAME ($(du -h "$APK_NAME" | cut -f1))"

# ── 2. Upload APK to VPS ─────────────────────────────────────────────
log "uploading APK to VPS..."
scp -P "$PORT" "$APK_NAME" "${TARGET}:${REMOTE_DIR}/${APK_NAME}"

# ── 3. Rsync updated code ────────────────────────────────────────────
log "syncing code to VPS..."
bash deploy/scripts/rsync-to-vps.sh "$TARGET" "$PORT"

# ── 4. Remote: rebuild, upload APK to MinIO, seed ────────────────────
log "running remote deploy steps..."
ssh -p "$PORT" "$TARGET" bash -s "$REMOTE_DIR" "$APK_NAME" <<'REMOTE_SCRIPT'
set -euo pipefail
REMOTE_DIR="$1"
APK_NAME="$2"
cd "$REMOTE_DIR"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

# Load production env
set -a; source deploy/.env.prod; set +a

# Rebuild and restart containers
log "rebuilding containers..."
docker compose -f deploy/docker-compose.prod.yml build
docker compose -f deploy/docker-compose.prod.yml up -d

# Wait for services to be ready
log "waiting for services..."
sleep 10

# Run database migrations
log "running migrations..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma migrate deploy

# Run seed (sets minVersion=3.0.0 + downloadUrl)
log "running seed..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma db seed

# Upload APK to MinIO
log "uploading APK to MinIO..."
docker compose -f deploy/docker-compose.prod.yml exec -T minio \
    mc alias set local http://localhost:9000 "${S3_ACCESS_KEY:-minioadmin}" "${S3_SECRET_KEY:-minioadmin}" 2>/dev/null || true

# Use curl to PUT the APK to MinIO via S3 API
# MinIO is accessible from the host via the mapped port
BUCKET="${S3_BUCKET:-comfyremote}"
MINIO_PORT="${MINIO_API_PORT:-9000}"
ACCESS_KEY="${S3_ACCESS_KEY:-minioadmin}"
SECRET_KEY="${S3_SECRET_KEY:-minioadmin}"

# Install mc (MinIO client) if not present
if ! command -v mc >/dev/null 2>&1; then
    log "installing MinIO client..."
    curl -fsSL https://dl.min.io/client/mc/release/linux-amd64/mc -o /usr/local/bin/mc
    chmod +x /usr/local/bin/mc
fi

mc alias set vps "http://localhost:${MINIO_PORT}" "$ACCESS_KEY" "$SECRET_KEY" --api S3v4
mc mb --ignore-existing "vps/${BUCKET}"
mc anonymous set download "vps/${BUCKET}/${APK_NAME}"
mc cp "${REMOTE_DIR}/${APK_NAME}" "vps/${BUCKET}/${APK_NAME}"

log "APK uploaded to S3: https://s3.jellybook.xyz/${BUCKET}/${APK_NAME}"
log "V3.0.0 deploy complete!"
log "Forced update is now active — clients below 3.0.0 will see the update modal."
REMOTE_SCRIPT

log "=== V3.0.0 DEPLOYMENT COMPLETE ==="
log "APK download URL: https://s3.jellybook.xyz/comfyremote/$APK_NAME"
log "Min version enforced: 3.0.0"
