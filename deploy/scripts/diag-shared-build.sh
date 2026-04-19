#!/usr/bin/env bash
# Reproduce the shared build inside a node:20-alpine container, verbosely.
set -euo pipefail

WORK=/tmp/diag-shared
rm -rf "$WORK"
mkdir -p "$WORK"
cp -r /opt/comfyremote/. "$WORK"
rm -rf "$WORK/node_modules" "$WORK"/**/node_modules "$WORK"/**/dist 2>/dev/null || true

docker run --rm -v "$WORK":/app -w /app node:20-alpine sh -s <<'INNER'
set -euo pipefail
apk add --no-cache openssl libc6-compat >/dev/null
corepack enable >/dev/null 2>&1
corepack prepare pnpm@9.15.0 --activate >/dev/null 2>&1

echo "===== node / pnpm version ====="
node --version
pnpm --version

echo "===== pnpm install ====="
pnpm install --frozen-lockfile 2>&1 | tail -10

echo "===== tsc version ====="
cd packages/shared
../../node_modules/.bin/tsc --version || ./node_modules/.bin/tsc --version || true

echo "===== tsc --listFiles (emit) ====="
../../node_modules/.bin/tsc -p tsconfig.json --listEmittedFiles 2>&1 | tail -40

echo "===== final dist listing ====="
ls -la dist || true
echo "===== dist recursive ====="
find dist -type f | sort
INNER
