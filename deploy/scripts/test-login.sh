#!/usr/bin/env bash
# Smoke-test login against the VPS API (direct + via Caddy).
set -euo pipefail

BODY='{"email":"admin@example.com","password":"adminpass123"}'

echo "=== body ==="
echo "$BODY"
echo "len=$(echo -n "$BODY" | wc -c)"

echo
echo "=== direct: docker exec → http://127.0.0.1:4000 ==="
echo "$BODY" > /tmp/login.json
docker cp /tmp/login.json comfyremote_api:/tmp/login.json
docker exec comfyremote_api curl -sv -X POST \
    http://127.0.0.1:4000/api/v1/auth/login \
    -H 'Content-Type: application/json' \
    --data-binary @/tmp/login.json 2>&1 | tail -40

echo
echo "=== via Caddy: https://api.jellybook.xyz ==="
curl -sv -X POST \
    https://api.jellybook.xyz/api/v1/auth/login \
    -H 'Content-Type: application/json' \
    --data-binary "$BODY" 2>&1 | tail -30
