# Cloud Studio Controller

A minimal FastAPI control plane for Tencent **Cloud Studio** workspaces.
Handles TC3-HMAC-SHA256 signing against `cloudstudio.tencentcloudapi.com`
(API Version `2023-05-08`) and exposes a small HTTP surface for:

- listing workspaces
- starting / stopping a workspace by `SpaceKey`
- installing a PostStart lifecycle hook that auto-launches ComfyUI

## Quick start

```bash
cd cloudstudio-controller
python -m venv .venv
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# or Linux / macOS
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env          # then edit with real credentials

# Option A: run with uvicorn
uvicorn main:app --reload --host 0.0.0.0 --port 8000

# Option B: run via the module (reads PORT / HOST / RELOAD from env)
python main.py
```

OpenAPI docs are auto-generated at <http://localhost:8000/docs>.

## Environment variables

| Name | Required | Default | Description |
|---|---|---|---|
| `TENCENT_SECRET_ID` | yes | — | Tencent Cloud API `SecretId` |
| `TENCENT_SECRET_KEY` | yes | — | Tencent Cloud API `SecretKey` |
| `TENCENT_REGION` | no | *(none)* | Region for `X-TC-Region` header (e.g. `ap-shanghai`) |
| `HOST` | no | `0.0.0.0` | uvicorn bind host |
| `PORT` | no | `8000` | uvicorn bind port |
| `LOG_LEVEL` | no | `INFO` | stdlib logging level |
| `RELOAD` | no | *(off)* | set to any truthy value to enable uvicorn `--reload` |

## Endpoints

### `GET /healthz`
Liveness probe. Never touches the upstream API.

```bash
curl http://localhost:8000/healthz
# {"status":"ok"}
```

### `GET /workspaces?offset=0&limit=20`
Lists Cloud Studio workspaces (calls `DescribeWorkspaces`). Returns the
raw `Response` block so callers receive the full upstream shape
(`TotalCount`, `Workspaces`, etc.).

```bash
curl "http://localhost:8000/workspaces?offset=0&limit=50"
```

### `POST /workspace/start`
Starts a workspace (calls `StartWorkspace`). Body accepts either
`SpaceKey` (upstream style) or `space_key` (snake_case).

```bash
curl -X POST http://localhost:8000/workspace/start \
     -H 'Content-Type: application/json' \
     -d '{"SpaceKey":"abc123"}'
```

### `POST /workspace/stop`
Stops a workspace (calls `StopWorkspace`).

```bash
curl -X POST http://localhost:8000/workspace/stop \
     -H 'Content-Type: application/json' \
     -d '{"SpaceKey":"abc123"}'
```

### `POST /workspace/configure-comfyui-start-hook`
Installs a PostStart lifecycle hook via `ModifyWorkspace`. On the next
workspace boot the configured command runs, defaulting to a standard
ComfyUI bootstrap:

```bash
cd /workspace/ComfyUI && \
  nohup python main.py --listen 0.0.0.0 --port 8188 \
    > /tmp/comfyui.log 2>&1 &
```

Fields:

| Field | Default | Description |
|---|---|---|
| `SpaceKey` / `space_key` | *(required)* | target workspace |
| `workdir` | `/workspace/ComfyUI` | directory containing `main.py` |
| `port` | `8188` | ComfyUI listen port |
| `command` | *(derived)* | full override; takes precedence over `workdir`/`port` |

```bash
# Minimal (uses default command):
curl -X POST http://localhost:8000/workspace/configure-comfyui-start-hook \
     -H 'Content-Type: application/json' \
     -d '{"SpaceKey":"abc123"}'

# Custom install path + port:
curl -X POST http://localhost:8000/workspace/configure-comfyui-start-hook \
     -H 'Content-Type: application/json' \
     -d '{"SpaceKey":"abc123","workdir":"/home/user/ComfyUI","port":8189}'

# Fully custom command:
curl -X POST http://localhost:8000/workspace/configure-comfyui-start-hook \
     -H 'Content-Type: application/json' \
     -d '{"SpaceKey":"abc123","command":"bash /opt/start-all.sh"}'
```

## Error model

All upstream failures surface as structured HTTP errors. Body shape:

```json
{
  "detail": {
    "code": "AuthFailure.SignatureFailure",
    "message": "The provided credentials could not be validated ...",
    "requestId": "5c4d1f66-…"
  }
}
```

Status code mapping:

- **401** — auth / credential problems (`AuthFailure.*`, `MissingCredential`)
- **400** — `InvalidParameter*`, `InvalidAction`
- **404** — `ResourceNotFound*`
- **502** — everything else (upstream 5xx, unknown codes, transport errors)

## Signing algorithm

Implemented from scratch in `tencent_client.py` — follows the official
[TC3-HMAC-SHA256](https://cloud.tencent.com/document/api/213/30654)
specification:

1. Build canonical request (method, URI, query, headers, signed-headers,
   hashed body).
2. Build string-to-sign (algorithm, timestamp, credential scope, hashed
   canonical request).
3. Derive signing key: `HMAC(HMAC(HMAC("TC3"+SecretKey, date), "cloudstudio"), "tc3_request")`.
4. Compute signature and assemble the `Authorization` header.

The body bytes are hashed before being sent, so JSON encoding uses
`separators=(",", ":")` and `ensure_ascii=False` to guarantee the wire
bytes match the signed bytes.

## Files

- `main.py` — FastAPI app + routes
- `tencent_client.py` — signer + async HTTP client
- `requirements.txt` — pinned Python deps
- `.env.example` — environment template
