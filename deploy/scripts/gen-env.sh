#!/usr/bin/env bash
# Generate deploy/.env.prod on the VPS with strong random secrets.
# Idempotent: refuses to overwrite an existing file.
set -euo pipefail
cd /opt/comfyremote/deploy

if [ -f .env.prod ]; then
  echo ".env.prod already exists at $(pwd)/.env.prod — not overwriting."
  echo "Delete it first if you want to regenerate."
  exit 0
fi

PG_PW=$(openssl rand -hex 16)
JWT_A=$(openssl rand -hex 32)
JWT_R=$(openssl rand -hex 32)
S3_SEC=$(openssl rand -hex 32)

cat > .env.prod <<EOF
ACME_EMAIL=admin@jellybook.xyz
POSTGRES_DB=comfyremote
POSTGRES_USER=comfyremote
POSTGRES_PASSWORD=${PG_PW}
JWT_ACCESS_SECRET=${JWT_A}
JWT_REFRESH_SECRET=${JWT_R}
S3_ACCESS_KEY=comfyremote
S3_SECRET_KEY=${S3_SEC}
S3_BUCKET=comfyremote
COMFYUI_BASE_URL=http://127.0.0.1:8188
COMFYUI_WS_URL=ws://127.0.0.1:8188/ws
CORS_ORIGIN=https://app.jellybook.xyz
EOF

chmod 600 .env.prod
echo "=== .env.prod generated ==="
grep -E '^(ACME_EMAIL|POSTGRES_DB|POSTGRES_USER|S3_ACCESS_KEY|S3_BUCKET|COMFYUI_BASE_URL|COMFYUI_WS_URL|CORS_ORIGIN)=' .env.prod
echo "(JWT/PG/S3 secrets written, not shown)"
