#!/usr/bin/env bash
# deploy-v3.1.sh — Deploy V3.1.0 update to the VPS.
#
# This script:
#   1. Copies the V3.1 APK to the VPS
#   2. Rsyncs the updated code
#   3. Rebuilds & restarts containers
#   4. Runs database migrations (adds UserFavorite table)
#   5. Uploads the APK to MinIO (S3)
#   6. Runs the seed to set minVersion=3.1.0 with download URL
#
# Usage (from local machine, Git Bash / WSL):
#   bash deploy/scripts/deploy-v3.1.sh root@202.182.102.54 [ssh_port]
set -euo pipefail

TARGET="${1:?usage: deploy-v3.1.sh user@host [ssh_port]}"
PORT="${2:-22}"
REMOTE_DIR="${REMOTE_DIR:-/opt/comfyremote}"
APK_NAME="ComfyRemote-v3.1.0-release.apk"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

cd "$(dirname "$0")/../.."

# ── 1. Check APK exists ──────────────────────────────────────────────
if [[ ! -f "$APK_NAME" ]]; then
    echo "ERROR: $APK_NAME not found in project root. Build it first."
    echo "  eas build -p android --profile production --local"
    echo "  mv build-*.apk $APK_NAME"
    exit 1
fi
log "APK found: $APK_NAME ($(du -h "$APK_NAME" | cut -f1))"

# ── 2. Upload APK to VPS ─────────────────────────────────────────────
log "uploading APK to VPS..."
scp -P "$PORT" "$APK_NAME" "${TARGET}:${REMOTE_DIR}/${APK_NAME}"

# ── 3. Rsync updated code ────────────────────────────────────────────
log "syncing code to VPS..."
bash deploy/scripts/rsync-to-vps.sh "$TARGET" "$PORT"

# ── 4. Remote: rebuild, migrate, upload APK to MinIO, seed ────────────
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

# Run database migrations (adds UserFavorite table)
log "running migrations..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma migrate deploy

# Regenerate Prisma client
log "regenerating Prisma client..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma generate

# Run seed (sets minVersion=3.1.0 + downloadUrl → forces all <3.1.0 clients to update)
log "running seed..."
docker compose -f deploy/docker-compose.prod.yml exec -T api npx prisma db seed

# Upload APK to MinIO
log "uploading APK to MinIO..."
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
log "V3.1.0 deploy complete!"
log "Forced update is now active — clients below 3.1.0 will see the update modal."
REMOTE_SCRIPT

log "=== V3.1.0 DEPLOYMENT COMPLETE ==="
log "APK download URL: https://s3.jellybook.xyz/comfyremote/$APK_NAME"
log "Min version enforced: 3.1.0"
log ""
log "Changelog:"
log "  - Animated splash screen + login page"
log "  - Animated bottom tab bar + Settings tab"
log "  - Workflow search + favorites (star)"
log "  - Job notes"
log "  - Batch image save"
log "  - Toast progress bar"
log "  - Stats API"
log "  - Web: search + favorites + notes sync"
