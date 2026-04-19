#!/usr/bin/env bash
# Run on the VPS from the repo root (/opt/comfyremote).
# Builds the API image and brings the whole stack up.
# Idempotent — re-run to apply code changes.
set -euo pipefail

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

cd "$(dirname "$0")/../.."
ROOT="$(pwd)"

if [ ! -f deploy/.env.prod ]; then
    echo "!! missing deploy/.env.prod — copy from deploy/.env.prod.example and fill it in."
    exit 1
fi

log "building + starting stack"
docker compose \
    -f deploy/docker-compose.prod.yml \
    --env-file deploy/.env.prod \
    up -d --build --remove-orphans

log "waiting 8s for containers to settle"
sleep 8

log "status"
docker compose -f deploy/docker-compose.prod.yml ps

log "tailing api logs (Ctrl-C to detach, stack keeps running)"
docker compose -f deploy/docker-compose.prod.yml logs --tail=30 api caddy
