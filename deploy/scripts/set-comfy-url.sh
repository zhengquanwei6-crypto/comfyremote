#!/usr/bin/env bash
# Update ComfyUI URL in /opt/comfyremote/deploy/.env.prod and restart API.
# Args: $1 = base URL (https://...), $2 = ws URL (wss://.../ws)
set -euo pipefail

BASE="${1:?usage: set-comfy-url.sh BASE WS}"
WS="${2:?usage: set-comfy-url.sh BASE WS}"

ENV=/opt/comfyremote/deploy/.env.prod
BASE_ESC=$(printf '%s\n' "$BASE" | sed 's/[\/&]/\\&/g')
WS_ESC=$(printf '%s\n' "$WS"   | sed 's/[\/&]/\\&/g')

sed -i "s|^COMFYUI_BASE_URL=.*|COMFYUI_BASE_URL=${BASE_ESC}|" "$ENV"
sed -i "s|^COMFYUI_WS_URL=.*|COMFYUI_WS_URL=${WS_ESC}|"       "$ENV"

echo "=== new COMFYUI lines ==="
grep '^COMFYUI' "$ENV"

cd /opt/comfyremote
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d api
sleep 5

echo "=== api log tail ==="
docker logs comfyremote_api --tail 8

echo "=== probe ComfyUI from inside api container ==="
docker exec comfyremote_api curl -s -o /dev/null \
    -w "status=%{http_code} time=%{time_total}s\n" \
    --max-time 15 "${BASE}/system_stats"
