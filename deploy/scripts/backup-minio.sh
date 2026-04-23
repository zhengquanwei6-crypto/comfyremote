#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/deploy/.env.prod"
STAMP="${1:-$(date +%Y%m%d-%H%M%S)}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/deploy/backups/minio/$STAMP}"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

if [ ! -f "$ENV_FILE" ]; then
  echo "missing $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

set -a
. "$ENV_FILE"
set +a

log "mirroring MinIO bucket $S3_BUCKET to $BACKUP_DIR"
docker run --rm \
  --network comfyremote_backend \
  --entrypoint /bin/sh \
  -e S3_ACCESS_KEY \
  -e S3_SECRET_KEY \
  -e S3_BUCKET \
  -v "$BACKUP_DIR:/backup" \
  minio/mc:latest \
  -lc 'mc alias set source http://minio:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null && mc mirror --overwrite "source/$S3_BUCKET" /backup'

log "minio backup complete"
printf '%s\n' "$BACKUP_DIR"
