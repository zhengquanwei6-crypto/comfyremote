#!/usr/bin/env bash
# Migrate local dev data (Postgres + MinIO) to the VPS.
# Runs LOCALLY (Git Bash / WSL with docker + ssh + scp available).
#
# Prerequisites:
#   1. VPS stack is already UP (`deploy.sh` ran, containers healthy).
#   2. DNS already points at the VPS (`dns-switch.sh` ran, cert issued).
#      OR set SRC_AND_DST_VIA_SSH_TUNNEL=1 to use an ssh port-forward.
#
# Usage:
#   CF_TOKEN=... VPS_IP=... bash deploy/scripts/migrate-from-local.sh root@202.182.102.54
#
#   Optional env:
#     SSH_PORT             default 22
#     LOCAL_PG_CONTAINER   default comfyremote_postgres
#     LOCAL_MINIO_URL      default http://localhost:9000
#     LOCAL_MINIO_ACCESS   default minioadmin
#     LOCAL_MINIO_SECRET   default minioadmin
#     LOCAL_BUCKET         default comfyremote
set -euo pipefail

TARGET="${1:?usage: migrate-from-local.sh user@host}"
SSH_PORT="${SSH_PORT:-22}"
LOCAL_PG_CONTAINER="${LOCAL_PG_CONTAINER:-comfyremote_postgres}"
LOCAL_MINIO_URL="${LOCAL_MINIO_URL:-http://host.docker.internal:9000}"
LOCAL_MINIO_ACCESS="${LOCAL_MINIO_ACCESS:-minioadmin}"
LOCAL_MINIO_SECRET="${LOCAL_MINIO_SECRET:-minioadmin}"
LOCAL_BUCKET="${LOCAL_BUCKET:-comfyremote}"
REMOTE_DIR="${REMOTE_DIR:-/opt/comfyremote}"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

# -------------------------------------------------------------------------
# 1. Postgres: pg_dump from local container → scp → pg_restore on VPS
# -------------------------------------------------------------------------
DUMP_FILE="$(mktemp -u /tmp/comfyremote-XXXX).dump"

log "pg_dump local Postgres"
docker exec "$LOCAL_PG_CONTAINER" pg_dump \
    -U comfyremote -d comfyremote -Fc --no-owner --no-privileges \
    > "$DUMP_FILE"

DUMP_SIZE=$(stat -c%s "$DUMP_FILE" 2>/dev/null || stat -f%z "$DUMP_FILE" 2>/dev/null || wc -c <"$DUMP_FILE")
log "dump size: ${DUMP_SIZE} bytes"

log "scp dump → VPS"
scp -P "$SSH_PORT" "$DUMP_FILE" "${TARGET}:/tmp/comfyremote.dump"
rm -f "$DUMP_FILE"

log "pg_restore into VPS container (DROP existing, then restore)"
ssh -p "$SSH_PORT" "$TARGET" bash -s <<EOF
set -euo pipefail
cd "${REMOTE_DIR}"
# Wait for VPS postgres to be ready.
for i in \$(seq 1 30); do
    if docker compose -f deploy/docker-compose.prod.yml exec -T postgres \
       pg_isready -U comfyremote -d comfyremote >/dev/null 2>&1; then
        break
    fi
    sleep 2
done

# Copy dump into container and restore.
docker cp /tmp/comfyremote.dump comfyremote_postgres:/tmp/comfyremote.dump
docker exec comfyremote_postgres pg_restore \
    -U comfyremote -d comfyremote --clean --if-exists --no-owner --no-privileges \
    /tmp/comfyremote.dump || true
docker exec comfyremote_postgres rm -f /tmp/comfyremote.dump
rm -f /tmp/comfyremote.dump
echo "pg_restore complete"
EOF

# -------------------------------------------------------------------------
# 2. MinIO: mc mirror src → dst (via public s3.jellybook.xyz endpoint)
# -------------------------------------------------------------------------
# Read destination creds from the VPS's .env.prod so we don't duplicate here.
log "fetching VPS S3 credentials from ${REMOTE_DIR}/deploy/.env.prod"
DST_ACCESS=$(ssh -p "$SSH_PORT" "$TARGET" "grep '^S3_ACCESS_KEY=' ${REMOTE_DIR}/deploy/.env.prod | cut -d= -f2-")
DST_SECRET=$(ssh -p "$SSH_PORT" "$TARGET" "grep '^S3_SECRET_KEY=' ${REMOTE_DIR}/deploy/.env.prod | cut -d= -f2-")
DST_BUCKET=$(ssh -p "$SSH_PORT" "$TARGET" "grep '^S3_BUCKET=' ${REMOTE_DIR}/deploy/.env.prod | cut -d= -f2-")
DST_URL="https://s3.jellybook.xyz"

if [ -z "$DST_ACCESS" ] || [ -z "$DST_SECRET" ]; then
    echo "!! could not read S3 creds from VPS .env.prod" >&2
    exit 1
fi

log "mc mirror ${LOCAL_MINIO_URL}/${LOCAL_BUCKET} → ${DST_URL}/${DST_BUCKET}"
docker run --rm \
    --network host \
    minio/mc:latest sh -c "
        mc alias set src '${LOCAL_MINIO_URL}' '${LOCAL_MINIO_ACCESS}' '${LOCAL_MINIO_SECRET}' --api S3v4 >/dev/null
        mc alias set dst '${DST_URL}' '${DST_ACCESS}' '${DST_SECRET}' --api S3v4 >/dev/null
        mc mirror --overwrite --preserve src/${LOCAL_BUCKET} dst/${DST_BUCKET}
    "

log "migration complete. Verify:"
log "  ssh -p ${SSH_PORT} ${TARGET} 'docker exec comfyremote_postgres psql -U comfyremote -d comfyremote -c \"select count(*) from \\\"User\\\";\"'"
log "  curl -sI https://api.jellybook.xyz/api/v1/auth/login -X POST  # expect 400 (empty body), not 502"
