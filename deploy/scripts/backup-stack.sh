#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STAMP="${1:-$(date +%Y%m%d-%H%M%S)}"
BACKUP_ROOT="${BACKUP_ROOT:-$ROOT/deploy/backups}"
MANIFEST_DIR="$BACKUP_ROOT/manifests"
MANIFEST_FILE="$MANIFEST_DIR/backup-${STAMP}.txt"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

mkdir -p "$MANIFEST_DIR"

POSTGRES_FILE="$(bash "$ROOT/deploy/scripts/backup-postgres.sh" "$STAMP" | tail -n 1)"
MINIO_DIR="$(bash "$ROOT/deploy/scripts/backup-minio.sh" "$STAMP" | tail -n 1)"

VERSION="unknown"
if [ -f "$ROOT/package.json" ]; then
  VERSION="$(sed -n 's/.*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/package.json" | head -n 1)"
fi

{
  printf 'timestamp=%s\n' "$STAMP"
  printf 'version=%s\n' "$VERSION"
  if git -C "$ROOT" rev-parse --short HEAD >/dev/null 2>&1; then
    printf 'git_commit=%s\n' "$(git -C "$ROOT" rev-parse --short HEAD)"
    printf 'git_branch=%s\n' "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
  else
    printf 'git_commit=unknown\n'
    printf 'git_branch=unknown\n'
  fi
  printf 'postgres_backup=%s\n' "$POSTGRES_FILE"
  printf 'minio_backup=%s\n' "$MINIO_DIR"
  printf 'docker_images:\n'
  docker compose -f "$ROOT/deploy/docker-compose.prod.yml" --env-file "$ROOT/deploy/.env.prod" images
  printf '\ncompose_ps:\n'
  docker compose -f "$ROOT/deploy/docker-compose.prod.yml" --env-file "$ROOT/deploy/.env.prod" ps
} > "$MANIFEST_FILE"

log "backup manifest written to $MANIFEST_FILE"
printf '%s\n' "$MANIFEST_FILE"
