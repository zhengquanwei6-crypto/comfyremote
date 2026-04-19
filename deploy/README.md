# ComfyRemote — Production Deployment

End-to-end runbook for deploying the NestJS API + Postgres + Redis +
MinIO + Caddy (auto-HTTPS) stack to a **single Ubuntu VPS**.

Target topology:

```
                  ┌─────────────── VPS (202.182.102.34) ────────────────┐
Phone ─────────►  │  Caddy :443 ─┬─► api   (Nest, :4000)                │
                  │              │   ├─► postgres (:5432, internal)     │
                  │              │   ├─► redis    (:6379, internal)     │
                  │              │   └─► minio    (:9000, internal)     │
                  │              └─► minio :9000 (S3 path-style)        │
                  └──────────────────────────────────────────────────────┘
```

- `api.jellybook.xyz` → Caddy → `api:4000`
- `s3.jellybook.xyz`  → Caddy → `minio:9000` (path-style, Host preserved)
- WireGuard VPN continues on its UDP port, untouched

---

## 0. One-time local prep

```bash
# Make scripts executable (needed if Git on Windows stripped +x)
chmod +x deploy/scripts/*.sh
```

Ensure locally available on your Windows dev box:

- **Git Bash** (for running the `.sh` scripts) — ships with Git for Windows
- **OpenSSH client** — built into Windows 10+
- **Docker Desktop running** (for local `pg_dump` / `mc` during migration)
- **jq + curl** — in Git Bash (`pacman -S jq` if missing, or use WSL)

---

## 1. Push code to the VPS

```bash
bash deploy/scripts/rsync-to-vps.sh root@202.182.102.34
# optional custom port:
bash deploy/scripts/rsync-to-vps.sh root@202.182.102.34 2222
```

Uploads repo (sans `node_modules` / `apps/mobile` / `apps/web` / APK / logs)
to `/opt/comfyremote` on the VPS via `tar | ssh`.

---

## 2. Bootstrap the VPS (once)

SSH in and run:

```bash
ssh root@202.182.102.34
bash /opt/comfyremote/deploy/scripts/bootstrap-vps.sh
```

Installs Docker Engine + Compose plugin, adds firewall rules for
22/80/443 (TCP) and 443 (UDP for HTTP/3). WireGuard rules untouched.

---

## 3. Create `deploy/.env.prod`

On the VPS:

```bash
cd /opt/comfyremote
cp deploy/.env.prod.example deploy/.env.prod

# Generate strong secrets
JWT_A=$(openssl rand -hex 32)
JWT_R=$(openssl rand -hex 32)
PG_PW=$(openssl rand -hex 24)
S3_SK=$(openssl rand -hex 32)

sed -i \
  -e "s|__change_me_long_random__|${PG_PW}|" \
  -e "s|__openssl_rand_hex_32__|${JWT_A}|" \
  deploy/.env.prod

# the other two placeholders still read __openssl_rand_hex_32__ — fill manually:
sed -i -e "0,/__openssl_rand_hex_32__/s||${JWT_R}|" deploy/.env.prod
sed -i -e "0,/__openssl_rand_hex_32__/s||${S3_SK}|" deploy/.env.prod

# Edit the rest (ACME_EMAIL, COMFYUI_BASE_URL / WS_URL, CORS_ORIGIN)
nano deploy/.env.prod
```

Must-fill fields:

| Key | Value |
|---|---|
| `ACME_EMAIL` | your real email (for Let's Encrypt expiry notifications) |
| `COMFYUI_BASE_URL` | e.g. `http://1.2.3.4:8188` or `http://100.x.y.z:8188` (Tailscale) |
| `COMFYUI_WS_URL` | same host, `ws://…/ws` |
| `CORS_ORIGIN` | web app origin if deployed; any placeholder for mobile-only |

> **Never commit `deploy/.env.prod`.** Already excluded by `.gitignore` + `.dockerignore`.

---

## 4. Bring the stack up

```bash
bash /opt/comfyremote/deploy/scripts/deploy.sh
```

First run pulls images + builds the API image (~3-5 min on a 2-core VPS).
Caddy starts immediately but Let's Encrypt will **fail** until DNS
points at the VPS (step 5). This is expected — Caddy retries
automatically.

Inspect:

```bash
docker compose -f deploy/docker-compose.prod.yml ps
docker compose -f deploy/docker-compose.prod.yml logs -f api
```

---

## 5. Switch DNS (from LOCAL)

```bash
export CF_TOKEN='REDACTED_CF_TOKEN'
export VPS_IP='202.182.102.34'
bash deploy/scripts/dns-switch.sh
```

Creates/updates A-records:

- `api.jellybook.xyz` → `202.182.102.34`  (grey cloud / DNS only)
- `s3.jellybook.xyz`  → `202.182.102.34`  (grey cloud / DNS only)

TTL = 120s, so propagation is under 2 minutes. Verify:

```bash
dig +short api.jellybook.xyz
curl -sI https://api.jellybook.xyz/api/v1      # expect HTTP/2 404 (no root route)
curl -sI https://s3.jellybook.xyz/             # expect 403 AccessDenied XML
```

> Want orange cloud (Cloudflare proxy on) later? Re-run with
> `PROXIED=true`. Be aware: Cloudflare free tier caps HTTP request
> bodies at **100MB**, so upload size is still fine at our 50MB limit.

---

## 6. Migrate data (from LOCAL)

Ensure local Docker Desktop is running with the existing
`comfyremote_postgres` and `comfyremote_minio` containers up.

```bash
bash deploy/scripts/migrate-from-local.sh root@202.182.102.34
```

What it does:
1. `pg_dump` from local `comfyremote_postgres` (custom format).
2. `scp` dump to VPS, `pg_restore --clean --if-exists` into VPS postgres.
3. `mc mirror` local MinIO bucket → VPS MinIO (via `s3.jellybook.xyz`).

Credentials for the VPS MinIO are read automatically from
`/opt/comfyremote/deploy/.env.prod` over SSH.

---

## 7. Verify from the phone

Open the ComfyRemote APK. The baked-in URL `https://api.jellybook.xyz/api/v1`
now resolves to the VPS. Login with `demo@example.com` / `demopass123`
(or your admin account) — should succeed immediately. Try uploading
an image to confirm the full S3 flow.

---

## Day-2 operations

### Update code
```bash
# Local
bash deploy/scripts/rsync-to-vps.sh root@202.182.102.54
# VPS
bash /opt/comfyremote/deploy/scripts/deploy.sh
```
`--build` in `deploy.sh` rebuilds the image layer-by-layer; unchanged
layers are cached.

### Tail logs
```bash
docker compose -f /opt/comfyremote/deploy/docker-compose.prod.yml logs -f --tail=100 api
```

### Stop / start
```bash
docker compose -f /opt/comfyremote/deploy/docker-compose.prod.yml stop
docker compose -f /opt/comfyremote/deploy/docker-compose.prod.yml start
```

### Backup
```bash
# Postgres
docker exec comfyremote_postgres pg_dump -U comfyremote -Fc comfyremote \
  > ~/backups/pg-$(date +%F).dump

# MinIO bucket (incremental)
docker run --rm --network host minio/mc:latest sh -c "
  mc alias set vps http://localhost:9000 \$S3_ACCESS_KEY \$S3_SECRET_KEY
  mc mirror --overwrite vps/comfyremote ~/backups/minio/
"
```

### Rollback DNS (emergency)
Re-run `dns-switch.sh` with a different `VPS_IP=` pointing at your
local cloudflared tunnel endpoint, or manually change the A records
in the Cloudflare dashboard.

---

## File map

| Path | Purpose |
|---|---|
| `deploy/Dockerfile` | Multi-stage build for the API image |
| `deploy/.dockerignore` | Trim build context |
| `deploy/docker-compose.prod.yml` | Full prod stack |
| `deploy/Caddyfile` | Reverse-proxy + ACME |
| `deploy/.env.prod.example` | Template for `deploy/.env.prod` |
| `deploy/scripts/rsync-to-vps.sh` | LOCAL → VPS code push |
| `deploy/scripts/bootstrap-vps.sh` | Install Docker on VPS (once) |
| `deploy/scripts/deploy.sh` | Build + up on VPS |
| `deploy/scripts/dns-switch.sh` | Flip Cloudflare A records |
| `deploy/scripts/migrate-from-local.sh` | pg_dump + mc mirror → VPS |
