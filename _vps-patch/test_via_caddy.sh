#!/bin/bash
COOKIE="110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"

echo "=== Direct to container ==="
curl -s -X POST \
  -H "Content-Type: application/json" \
  -H "X-CS-Session: $COOKIE" \
  -d '{"SpaceKey":"8ab12a80ba1e4800baf3395590892db1"}' \
  http://cloudstudio:8000/apps/run
echo

echo "=== Via Caddy (localhost) ==="
curl -s -X POST \
  -H "Content-Type: application/json" \
  -H "X-CS-Session: $COOKIE" \
  -H "Host: api.jellybook.xyz" \
  -d '{"SpaceKey":"8ab12a80ba1e4800baf3395590892db1"}' \
  http://127.0.0.1:80/cloudstudio/apps/run
echo

echo "=== Stop via container ==="
curl -s -X POST \
  -H "Content-Type: application/json" \
  -H "X-CS-Session: $COOKIE" \
  -d '{"liteAppId":"34481758693138432"}' \
  http://cloudstudio:8000/apps/stop
echo

echo "=== Logs ==="
docker logs comfyremote_cloudstudio --tail 15 2>&1
