#!/usr/bin/env bash
set -euo pipefail
cd /opt/comfyremote/deploy

# Generate a 32-byte APP_TOKEN if not already present.
if ! grep -q '^CLOUDSTUDIO_APP_TOKEN=' .env.prod; then
  TOKEN=$(openssl rand -hex 32)
  {
    echo ''
    echo '# --- Cloud Studio controller ---'
    echo "CLOUDSTUDIO_APP_TOKEN=$TOKEN"
    echo 'TENCENT_SECRET_ID=REPLACE_ME'
    echo 'TENCENT_SECRET_KEY=REPLACE_ME'
    echo 'TENCENT_REGION='
  } >> .env.prod
  echo "[env] generated APP_TOKEN: $TOKEN"
else
  echo '[env] CLOUDSTUDIO_APP_TOKEN already present, leaving as-is'
fi

echo '===== current cloudstudio vars ====='
grep -E '^(CLOUDSTUDIO_APP_TOKEN|TENCENT_)' .env.prod

echo '===== docker compose build cloudstudio ====='
docker compose --env-file .env.prod -f docker-compose.prod.yml build cloudstudio

echo '===== docker compose up cloudstudio ====='
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d cloudstudio

echo '===== reload caddy ====='
docker exec comfyremote_caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile

echo '===== docker ps ====='
docker ps --format '{{.Names}}: {{.Status}}'
