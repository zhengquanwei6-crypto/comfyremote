#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/deploy/.env.prod"
COMPOSE_FILE="$ROOT/deploy/docker-compose.prod.yml"
WAIT_SECONDS="${WAIT_SECONDS:-5}"
MAX_ATTEMPTS="${MAX_ATTEMPTS:-30}"
TAIL_LOGS="${TAIL_LOGS:-0}"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "required command not found: $1" >&2
    exit 1
  fi
}

require_command docker
require_command curl

if [ ! -f "$ENV_FILE" ]; then
  echo "missing $ENV_FILE" >&2
  exit 1
fi

COMPOSE=(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE")

cd "$ROOT"

log "building and starting production stack"
"${COMPOSE[@]}" up -d --build --remove-orphans

log "waiting ${WAIT_SECONDS}s for containers to settle"
sleep "$WAIT_SECONDS"

log "waiting for api health"
attempt=1
until "${COMPOSE[@]}" exec -T api curl -fsS http://localhost:4000/api/v1/health >/tmp/comfyremote-health.json 2>/dev/null; do
  if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
    echo "api health check failed after ${MAX_ATTEMPTS} attempts" >&2
    "${COMPOSE[@]}" ps
    "${COMPOSE[@]}" logs --tail=100 api web caddy
    exit 1
  fi
  attempt=$((attempt + 1))
  sleep 2
done

log "api health response"
cat /tmp/comfyremote-health.json
rm -f /tmp/comfyremote-health.json

log "compose status"
"${COMPOSE[@]}" ps

if [ "$TAIL_LOGS" = "1" ]; then
  log "tailing api, web, caddy logs"
  "${COMPOSE[@]}" logs --tail=60 api web caddy
fi

log "deploy complete"
