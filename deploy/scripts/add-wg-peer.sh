#!/usr/bin/env bash
# Add a new WireGuard peer to /etc/wireguard/wg0.conf on the VPS.
# Generates a fresh keypair, appends [Peer] block, hot-reloads wg0
# with `wg syncconf` (no tunnel downtime for existing peers).
#
# Usage (on VPS):
#   PEER_NAME=winpc PEER_IP=10.0.0.4 bash add-wg-peer.sh
#
# Writes the client-side config to /etc/wireguard/peers/${PEER_NAME}.conf
# (printed to stdout at the end for convenience).

set -euo pipefail

PEER_NAME="${PEER_NAME:?PEER_NAME required}"
PEER_IP="${PEER_IP:?PEER_IP required (e.g. 10.0.0.4)}"
WG_IF="${WG_IF:-wg0}"
WG_DIR="/etc/wireguard"
PEERS_DIR="${WG_DIR}/peers"
SERVER_PORT="${SERVER_PORT:-51820}"
SERVER_CONF="${WG_DIR}/${WG_IF}.conf"

mkdir -p "$PEERS_DIR"
chmod 700 "$PEERS_DIR"

if grep -q "AllowedIPs = ${PEER_IP}/32" "$SERVER_CONF" 2>/dev/null; then
    echo "!! peer with IP ${PEER_IP} already exists in ${SERVER_CONF}" >&2
    exit 1
fi

# ---- endpoint (public IP:port for the client) --------------------------
SERVER_ENDPOINT_IP="${SERVER_ENDPOINT_IP:-$(curl -s https://api.ipify.org)}"
SERVER_PUBKEY=$(cat "${WG_DIR}/server_public.key")

# ---- generate peer keypair ---------------------------------------------
PRIV=$(wg genkey)
PUB=$(echo "$PRIV" | wg pubkey)
PSK=$(wg genpsk)  # optional preshared key for extra defense in depth

echo "$PRIV" > "${PEERS_DIR}/${PEER_NAME}_private.key"
echo "$PUB"  > "${PEERS_DIR}/${PEER_NAME}_public.key"
echo "$PSK"  > "${PEERS_DIR}/${PEER_NAME}_psk.key"
chmod 600 "${PEERS_DIR}/${PEER_NAME}"_*.key

# ---- append [Peer] to server conf --------------------------------------
# Backup first
cp "$SERVER_CONF" "${SERVER_CONF}.bak-$(date +%Y%m%d-%H%M%S)"

cat >> "$SERVER_CONF" <<EOF

# added by add-wg-peer.sh @ $(date -u +%Y-%m-%dT%H:%M:%SZ) — ${PEER_NAME}
[Peer]
PublicKey = ${PUB}
PresharedKey = ${PSK}
AllowedIPs = ${PEER_IP}/32
EOF

# ---- hot-reload (no downtime for others) -------------------------------
wg syncconf "$WG_IF" <(wg-quick strip "$WG_IF")
echo "=== server ${WG_IF} reloaded. current peers:"
wg show "$WG_IF" | grep -E "peer:|allowed ips:"

# ---- client config (imports straight into WireGuard Win/macOS/iOS) -----
CLIENT_CONF="${PEERS_DIR}/${PEER_NAME}.conf"
cat > "$CLIENT_CONF" <<EOF
# WireGuard client config for ${PEER_NAME}
# Import into WireGuard Windows app, or copy to /etc/wireguard/${PEER_NAME}.conf on linux.
[Interface]
PrivateKey = ${PRIV}
Address = ${PEER_IP}/24
# Leave DNS unset — we only want the WG overlay, not DNS hijacking.

[Peer]
PublicKey = ${SERVER_PUBKEY}
PresharedKey = ${PSK}
Endpoint = ${SERVER_ENDPOINT_IP}:${SERVER_PORT}
# Only route the WG overlay subnet through the tunnel — don't steal default route.
AllowedIPs = 10.0.0.0/24
PersistentKeepalive = 25
EOF
chmod 600 "$CLIENT_CONF"

echo
echo "=== CLIENT CONFIG (save to ${PEER_NAME}.conf, import in WireGuard client) ==="
echo
cat "$CLIENT_CONF"
echo
echo "=== done ==="
echo "Peer IP on WG overlay: ${PEER_IP}"
echo "Server sees peer as:  ${PUB}"
