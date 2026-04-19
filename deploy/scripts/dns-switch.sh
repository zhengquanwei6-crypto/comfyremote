#!/usr/bin/env bash
# Flip Cloudflare DNS for api.jellybook.xyz + s3.jellybook.xyz → VPS_IP.
# Runs LOCALLY (any POSIX shell with curl + jq).
#
# Env (or pass as args):
#   CF_TOKEN   — Cloudflare API token (Edit zone DNS, zone=jellybook.xyz)
#   CF_ZONE_ID — zone id (default: jellybook.xyz)
#   VPS_IP     — target A-record value (default: 202.182.102.54)
#   PROXIED    — 'true' = orange cloud, 'false' = grey cloud (default: false)
set -euo pipefail

CF_TOKEN="${CF_TOKEN:?CF_TOKEN env required}"
CF_ZONE_ID="${CF_ZONE_ID:-78f5a7519bf38055537c4c16e05b8e9a}"
VPS_IP="${VPS_IP:-202.182.102.34}"
PROXIED="${PROXIED:-false}"

log() { printf '\033[1;32m>>> %s\033[0m\n' "$*"; }

cf() {
    curl -sS -H "Authorization: Bearer ${CF_TOKEN}" \
         -H "Content-Type: application/json" "$@"
}

upsert_a_record() {
    local name="$1"
    local existing
    existing=$(cf "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records?name=${name}&type=A,CNAME" \
        | jq -r '.result[0] // empty')

    local existing_id existing_type existing_content
    existing_id=$(jq -rn --argjson r "${existing:-null}" '$r.id // empty')
    existing_type=$(jq -rn --argjson r "${existing:-null}" '$r.type // empty')
    existing_content=$(jq -rn --argjson r "${existing:-null}" '$r.content // empty')

    local payload
    payload=$(jq -cn --arg n "$name" --arg ip "$VPS_IP" --argjson p "$PROXIED" \
        '{type:"A",name:$n,content:$ip,ttl:120,proxied:$p}')

    if [ -n "$existing_id" ]; then
        log "UPDATE ${name} (was ${existing_type} ${existing_content}) → A ${VPS_IP} proxied=${PROXIED}"
        cf -X PUT \
            "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records/${existing_id}" \
            --data "$payload" \
            | jq -r 'if .success then "  OK" else "  FAIL " + (.errors|tostring) end'
    else
        log "CREATE ${name} → A ${VPS_IP} proxied=${PROXIED}"
        cf -X POST \
            "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records" \
            --data "$payload" \
            | jq -r 'if .success then "  OK" else "  FAIL " + (.errors|tostring) end'
    fi
}

log "switching DNS on zone ${CF_ZONE_ID} → ${VPS_IP} (proxied=${PROXIED})"
upsert_a_record "api.jellybook.xyz"
upsert_a_record "s3.jellybook.xyz"

log "done. Propagation is ~1-2 min with ttl=120. Verify:"
log "  dig +short api.jellybook.xyz"
log "  curl -sI https://api.jellybook.xyz/api/v1"
