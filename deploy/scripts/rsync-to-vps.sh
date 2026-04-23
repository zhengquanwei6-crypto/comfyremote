#!/usr/bin/env bash
# Push local repo → /opt/comfyremote on the VPS.
# Runs LOCALLY (Git Bash, WSL, or any POSIX shell with ssh + tar).
# Excludes node_modules / dist / mobile / web / .git to keep transfer small.
#
# Usage:
#   bash deploy/scripts/rsync-to-vps.sh root@202.182.102.34
#   bash deploy/scripts/rsync-to-vps.sh root@202.182.102.34 2222   # custom ssh port
set -euo pipefail

TARGET="${1:?usage: rsync-to-vps.sh user@host [ssh_port]}"
PORT="${2:-22}"
REMOTE_DIR="${REMOTE_DIR:-/opt/comfyremote}"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

cd "$(dirname "$0")/../.."

log "transferring repo to ${TARGET}:${REMOTE_DIR} via tar+ssh (port ${PORT})"
tar \
    --exclude='./node_modules' \
    --exclude='./**/node_modules' \
    --exclude='./**/dist' \
    --exclude='./**/.next' \
    --exclude='./**/.turbo' \
    --exclude='./.git' \
    --exclude='./.gradle' \
    --exclude='./apps/mobile/android/build' \
    --exclude='./apps/mobile/ios' \
    --exclude='./apps/mobile/android/app/build' \
    --exclude='./apps/mobile' \
    --exclude='./*.apk' \
    --exclude='./*.aab' \
    --exclude='./*.keystore' \
    --exclude='./*.jks' \
    --exclude='./*.log' \
    --exclude='./.env' \
    --exclude='./.env.bak' \
    --exclude='./deploy/.env.prod' \
    --exclude='./deploy/backups' \
    --exclude='./token.txt' \
    --exclude='./assetid.txt' \
    --exclude='./*.dump' \
    -czf - . \
    | ssh -p "${PORT}" "${TARGET}" \
        "mkdir -p '${REMOTE_DIR}' && tar -xzf - -C '${REMOTE_DIR}' && chmod +x '${REMOTE_DIR}/deploy/scripts/'*.sh"

log "done. SSH in and run:"
log "  ssh -p ${PORT} ${TARGET}"
log "  bash ${REMOTE_DIR}/deploy/scripts/bootstrap-vps.sh   # first time only"
log "  # then create ${REMOTE_DIR}/deploy/.env.prod, then"
log "  bash ${REMOTE_DIR}/deploy/scripts/deploy.sh"
