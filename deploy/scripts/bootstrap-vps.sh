#!/usr/bin/env bash
# Run ONCE on the VPS as root.
# Installs Docker + Compose plugin, opens firewall, prepares /opt/comfyremote.
# Safe to re-run (idempotent).
set -euo pipefail

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

log "updating apt + base packages"
apt-get update -y
apt-get install -y --no-install-recommends \
    curl ca-certificates git jq ufw rsync openssl

# ---- Docker -------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1; then
    log "installing Docker Engine"
    curl -fsSL https://get.docker.com | sh
    systemctl enable --now docker
else
    log "Docker already installed ($(docker --version))"
fi

# Compose v2 is shipped as a plugin by get.docker.com.
docker compose version >/dev/null

# ---- Firewall -----------------------------------------------------------
# WireGuard stays on its UDP port (unchanged). Add 22/80/443.
log "ensuring UFW allows 22/tcp, 80/tcp, 443/tcp, 443/udp"
ufw allow 22/tcp  >/dev/null
ufw allow 80/tcp  >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null   # for HTTP/3
# Do NOT enable ufw here if it was off — WireGuard may rely on specific
# rules. Just register our allows so they stick once enabled.

# ---- Project dir --------------------------------------------------------
mkdir -p /opt/comfyremote
chown -R root:root /opt/comfyremote
chmod 750 /opt/comfyremote

log "bootstrap done"
cat <<EOF

Next steps (from your LOCAL machine):
  1. rsync repo to /opt/comfyremote on this VPS
  2. create /opt/comfyremote/deploy/.env.prod (copy from .env.prod.example)
  3. ssh back in and run: cd /opt/comfyremote && bash deploy/scripts/deploy.sh
EOF
