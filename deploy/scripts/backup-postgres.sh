#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/deploy/.env.prod"
STAMP="${1:-$(date +%Y%m%d-%H%M%S)}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/deploy/backups/postgres}"
OUTPUT_FILE="$BACKUP_DIR/postgres-${STAMP}.dump"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

if [ ! -f "$ENV_FILE" ]; then
  echo "missing $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

set -a
. "$ENV_FILE"
set +a

log "creating PostgreSQL backup at $OUTPUT_FILE"
docker exec comfyremote_postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$OUTPUT_FILE"

if [ ! -s "$OUTPUT_FILE" ]; then
  echo "backup file is empty: $OUTPUT_FILE" >&2
  exit 1
fi

log "postgres backup complete"
printf '%s\n' "$OUTPUT_FILE"
