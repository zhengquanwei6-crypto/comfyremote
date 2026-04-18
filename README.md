# ComfyRemote

A mobile-first remote control console for ComfyUI workflows. Users select a
pre-authored `WorkflowTemplate`, fill in a small set of parameters (with
optional image/mask inputs), and submit a job. The backend queues the job via
BullMQ, submits the resulting prompt to a ComfyUI instance, polls for
completion, and pushes progress/status updates to the browser over WebSocket.

**V1 explicitly does not** include a node editor. Workflow graphs live
server-side; the phone is a remote control, not an editor. ComfyUI is never
exposed publicly — every external request flows through the business API.

---

## Tech stack

- **Frontend** — Next.js 15 (App Router) · TypeScript · Tailwind CSS · shadcn/ui primitives · TanStack Query · Zustand · PWA manifest
- **Backend** — NestJS 10 · Prisma 5 · PostgreSQL 16 · Redis 7 · BullMQ 5 · WebSocket (ws) · `@nestjs/jwt` · `@node-rs/argon2`
- **Storage** — MinIO (S3-compatible) with presigned PUT / GET
- **Monorepo** — pnpm workspace (`packages/*`, `apps/*`), Docker Compose for infra

---

## Repository layout

```
comfyremote/
├── apps/
│   ├── api/                       # NestJS backend (HTTP + WS + BullMQ worker)
│   │   ├── prisma/
│   │   │   ├── schema.prisma      # Single source of truth for DB schema
│   │   │   └── seed.ts            # Creates admin / demo users + sample template
│   │   └── src/
│   │       ├── assets/            # Asset upload: presigned PUT + complete
│   │       ├── audit/             # AuditLog writer (non-throwing)
│   │       ├── auth/              # register / login / me, JwtGuard, RolesGuard
│   │       ├── comfy/             # HTTP client for ComfyUI (prompt / history / view / upload)
│   │       ├── common/            # request-id middleware, filter, interceptor, zod pipe
│   │       ├── config/            # zod-validated env
│   │       ├── health/            # /health (public)
│   │       ├── jobs/              # Job CRUD + BullMQ Queue + Worker/Processor
│   │       ├── prisma/            # PrismaService module
│   │       ├── redis/             # ioredis service
│   │       ├── storage/           # AWS SDK v3 S3 client
│   │       ├── user/              # UserService
│   │       ├── workflows/         # WorkflowTemplate CRUD (admin-gated writes)
│   │       └── ws/                # EventsGateway (subscribe / unsubscribe only)
│   └── web/                       # Next.js 15 App Router mobile-first client
│       └── src/
│           ├── app/
│           │   ├── (auth)/        # login / register (no bottom nav)
│           │   └── (app)/         # workflows / jobs / profile (with bottom nav)
│           ├── components/
│           │   ├── ui/            # shadcn-style primitives (Button/Input/Card/Badge/Label)
│           │   ├── bottom-nav.tsx
│           │   ├── providers.tsx  # QueryClient provider
│           │   └── workflow-form.tsx  # Dynamic form from paramSchema
│           └── lib/
│               ├── api-client.ts  # fetch wrapper with ApiResponse envelope
│               ├── stores/auth-store.ts  # zustand (accessToken + me persisted)
│               ├── utils.ts
│               └── ws-client.ts   # WebSocket subscription helper
├── packages/
│   └── shared/                    # @comfyremote/shared — frozen cross-layer contracts
│       └── src/
│           ├── constants.ts       # ROLES / JOB_STATUSES / ASSET_TYPES / ERROR_CODES / WS_TOPICS
│           ├── contracts/
│           │   ├── api.ts         # ApiResponse envelope
│           │   └── ws.ts          # ClientEvent (subscribe/unsubscribe) / ServerEvent
│           └── schemas/           # zod DTOs + response TypeScript types
│               ├── auth.ts
│               ├── asset.ts
│               ├── job.ts
│               └── workflow.ts
├── docker-compose.yml             # postgres / redis / minio + minio-init
├── .env.example                   # Canonical env names; copy to .env before first run
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

---

## Prerequisites

- Node.js ≥ 20.11
- pnpm ≥ 9
- Docker + Docker Compose
- A reachable ComfyUI instance (default `http://localhost:8188`) — required
  for jobs to actually run; the rest of the system boots and works without it.

---

## First-time setup

```powershell
# 1. Clone, install
pnpm install

# 2. Prepare env
Copy-Item .env.example .env
# (On macOS/Linux: cp .env.example .env)
# Rotate JWT_*_SECRET before any non-local deployment (must be ≥ 32 chars).

# 3. Start infra (postgres + redis + minio + auto-create bucket)
pnpm db:up

# 4. Build the shared package (API and Web both depend on its compiled output)
pnpm build:shared

# 5. Generate Prisma client + run migrations
pnpm prisma:generate
pnpm prisma:migrate    # applies schema, creates tables

# 6. Seed demo data (admin + demo user + sample workflow template)
pnpm prisma:seed
```

Seed creates:

- `admin@example.com / adminpass123` (role `ADMIN`)
- `demo@example.com / demopass123` (role `USER`)
- One sample `WorkflowTemplate` named **Hello SDXL (demo)**

---

## Run in development

Open two terminals:

```powershell
# Terminal 1: API + BullMQ worker (same process)
pnpm dev:api

# Terminal 2: Next.js web
pnpm dev:web
```

- API: <http://localhost:4000/api/v1>
- Web: <http://localhost:3000>
- MinIO Console: <http://localhost:9001> (`minioadmin` / `minioadmin`)
- Prisma Studio: `pnpm prisma:studio`

---

## End-to-end smoke test

```powershell
# Health check (public)
curl.exe http://localhost:4000/api/v1/health

# Login (demo user)
curl.exe -sS -X POST http://localhost:4000/api/v1/auth/login `
  -H "Content-Type: application/json" `
  -d '{\"email\":\"demo@example.com\",\"password\":\"demopass123\"}'

# In the browser:
# 1. Open http://localhost:3000
# 2. Sign in with demo@example.com / demopass123
# 3. Tap "Hello SDXL (demo)" on the Workflows tab
# 4. Fill Prompt / Steps / Seed → Submit job
# 5. You land on the Job detail page; watch status QUEUED → RUNNING
# 6. If ComfyUI is reachable and the sample checkpoint is loaded, the job
#    completes, outputs appear in the "Outputs" card, and status flips to
#    SUCCEEDED.
```

> The sample `Hello SDXL (demo)` template references
> `sd_xl_base_1.0.safetensors` and `SaveImage`. Swap the ckpt name or the
> graph via an admin-only `PATCH /workflows/:id` call if your ComfyUI has
> different models installed.

---

## Import your own ComfyUI workflow

Any ComfyUI workflow can be imported as a `WorkflowTemplate` in two steps:
**(1)** export the workflow from ComfyUI as **API format** JSON, **(2)**
describe which node inputs become user-facing form fields, then run the
importer.

### 1. Export the graph (ComfyUI API format)

In ComfyUI:

1. **Settings → Enable Dev mode Options** (checkbox)
2. The menu now shows **Save (API Format)** — click it
3. You'll get a JSON keyed by node id (e.g. `"3": { "inputs": ..., "class_type": "KSampler" }`)

> This is **not** the default "Save" output (which includes UI layout). It
> must be the API-format export; the importer rejects anything else.

### 2. Write a param spec

Create a small JSON file that lists, for each **user-editable** field, its
form metadata and which node input it writes into. The importer converts
this into the frozen `paramSchema + paramBindings` pair the API expects.

Every entry supports the standard `ParamField` keys (`type`, `label`,
`required`, `default`, `min`, `max`, `step`, `multiline`, `placeholder`,
`description`, `options`, `assetKind`) plus a `bind: { node, input }`.

A full txt2img example lives at
[`examples/qwapi.spec.json`](./examples/qwapi.spec.json). Abridged:

```json
{
  "params": [
    { "key": "prompt",   "label": "Prompt",    "type": "string", "required": true, "multiline": true, "bind": { "node": "6", "input": "text" } },
    { "key": "negative", "label": "Negative",  "type": "string", "multiline": true, "default": "text, watermark", "bind": { "node": "7", "input": "text" } },
    { "key": "steps",    "label": "Steps",     "type": "number", "min": 1, "max": 80,   "step": 1,    "default": 20,  "bind": { "node": "3", "input": "steps" } },
    { "key": "cfg",      "label": "CFG scale", "type": "number", "min": 1, "max": 30,   "step": 0.5,  "default": 8,   "bind": { "node": "3", "input": "cfg"   } },
    { "key": "seed",     "label": "Seed",      "type": "number",                       "step": 1,    "default": 42,  "bind": { "node": "3", "input": "seed"  } },
    { "key": "width",    "label": "Width",     "type": "number", "min": 256, "max": 1536, "step": 64, "default": 512, "bind": { "node": "5", "input": "width"  } },
    { "key": "height",   "label": "Height",    "type": "number", "min": 256, "max": 1536, "step": 64, "default": 512, "bind": { "node": "5", "input": "height" } }
  ]
}
```

For an **img2img** graph, add an `asset` field that binds to the load-image
node:

```json
{ "key": "input_image", "label": "Input image", "type": "asset",
  "assetKind": "INPUT", "required": true,
  "bind": { "node": "10", "input": "image" } }
```

The job processor will (a) fetch the asset's bytes from MinIO, (b) upload
them to ComfyUI via `/upload/image`, and (c) substitute the returned
filename into the bound input before the prompt is submitted — all handled
by the existing `JobProcessor`; nothing in the graph needs special shape.

### 3. Run the importer

```powershell
pnpm --filter @comfyremote/api run import-workflow -- `
  --graph ./QWAPI.json `
  --spec  ./examples/qwapi.spec.json `
  --name  "QWAPI txt2img" `
  --description "Qwen-Rapid-AIO NSFW text-to-image"
```

The importer:

- Validates the graph against `workflowGraphSchema`
- Translates spec → `paramSchema` + `paramBindings` and runs the same
  cross-validation the HTTP `POST /workflows` does
- Upserts under the admin user matched by `--admin-email` (default
  `admin@example.com`), keyed by `name`
- Bumps `version` on update only when `graph / paramSchema / paramBindings`
  actually changes — identical rule to the HTTP service

After a successful import the template shows up immediately in `GET
/workflows` and on the Workflows tab in the web UI.

---

## Frozen contracts (do not drift)

- **IDs** — all business PKs are Prisma `cuid()`
- **AssetType** — `INPUT / MASK / OUTPUT / THUMBNAIL`
- **JobStatus** — `QUEUED / RUNNING / SUCCEEDED / FAILED / CANCELLED`
- **WorkflowTemplate.version** — `Int @default(1)`; bumped when
  `graph / paramSchema / paramBindings` changes
- **User.isActive** — the single source of truth for account enable/disable.
  JwtAuthGuard rejects inactive users with `ACCOUNT_DISABLED`.
- **ClientEvent** — `subscribe` | `unsubscribe` only. Everything else is
  server-initiated.
- **AuditLog fields** — `action / userId / targetType / targetId / requestId / ip / userAgent / payload`
- **requestId** — written by `RequestIdMiddleware` onto `req.requestId` before
  guards, interceptors, and filters. All three read the same value.
- **`@comfyremote/shared`** is the single source of truth for types,
  schemas, constants, and WS message contracts. Consumers (API, Web) import
  from it; nothing else re-declares these shapes.

---

## API surface (`/api/v1`)

| Method | Path                   | Auth         | Purpose |
|--------|------------------------|--------------|---------|
| GET    | `/health`              | public       | Liveness |
| POST   | `/auth/register`       | public       | Create account (+ access token) |
| POST   | `/auth/login`          | public       | Sign in (+ access token) |
| GET    | `/auth/me`             | Bearer       | Current user info |
| GET    | `/workflows`           | Bearer       | List active templates (cursor paginated) |
| GET    | `/workflows/:id`       | Bearer       | Template detail (graph + paramSchema + bindings) |
| POST   | `/workflows`           | Bearer+ADMIN | Create template |
| PATCH  | `/workflows/:id`       | Bearer+ADMIN | Update template (auto-bumps version) |
| DELETE | `/workflows/:id`       | Bearer+ADMIN | Soft delete (`isActive = false`) |
| POST   | `/assets`              | Bearer       | Request presigned PUT |
| POST   | `/assets/:id/complete` | Bearer       | Mark asset READY after upload |
| GET    | `/assets/:id`          | Bearer       | Asset detail (+ presigned GET URL) |
| POST   | `/jobs`                | Bearer       | Submit a job (validates params against template) |
| GET    | `/jobs`                | Bearer       | List jobs |
| GET    | `/jobs/:id`            | Bearer       | Job detail (status, progress, outputs) |

WebSocket endpoint: `ws://localhost:4000/ws?token=<JWT>`. Client sends
`{ type: 'subscribe', topic: 'job:<jobId>' }`. Server pushes `job.status`,
`job.progress`, `job.output` events.

All responses are wrapped as `ApiResponse<T>` with `success`, `data`, `error`,
`requestId`.

---

## Architecture notes

- **Single-process worker** — the BullMQ worker (`JobProcessor`) runs in the
  same Nest process as the HTTP server for simplicity. To scale, extract it
  into a dedicated bootstrap target later; `JobQueue` and `JobProcessor`
  already use separate ioredis connections.
- **ComfyUI integration** — `ComfyGateway` talks to `/prompt`, `/upload/image`,
  `/history/:id`, and `/view`. Progress is a polling heuristic (every 2s)
  rather than a ComfyUI WS subscription, to keep the MVP narrow. A future
  iteration can subscribe to ComfyUI's own `/ws` with a per-job `client_id`
  and forward real per-node progress.
- **Asset upload** — browser → presigned PUT to MinIO directly; server only
  issues the ticket and later verifies via `HeadObject`. Output assets go
  through the server (`StorageService.putObject`) since the worker has the
  bytes in-memory already.
- **Rate limiting** — per-endpoint `@Throttle(...)` with buckets `login`,
  `submit`, `upload`; limits driven by env.
- **Audit trail** — every write path (`auth.*`, `workflow.*`, `asset.*`,
  `job.submit`) records an `AuditLog` row with `requestId` / `ip` /
  `userAgent` / structured `payload`.

---

## Troubleshooting

- **`prisma:migrate` fails** — postgres container probably isn't ready.
  Wait for `pnpm db:up` to report healthy, or check `docker ps`.
- **Web cannot reach API** — `NEXT_PUBLIC_API_BASE_URL` and `CORS_ORIGIN`
  must agree.
- **MinIO upload returns 403** — `S3_PUBLIC_ENDPOINT` must be reachable from
  the browser. On plain localhost dev, default `http://localhost:9000`
  works.
- **Job stuck in `RUNNING` forever** — ComfyUI not reachable or returned an
  error. Check API logs (worker logs line `processing job=...` then
  detailed error on failure). Worker marks `FAILED` with the error message
  on any exception.
- **`pnpm dev:api` fails with `Cannot find module '@comfyremote/shared'`** —
  run `pnpm build:shared` first; the API imports the compiled `dist/`.

---

## Known limitations (intentional, for MVP)

- No refresh tokens — access tokens live 15 minutes (`JWT_ACCESS_TTL_SEC`).
  When they expire the web client drops to the login page.
- No cancel button on jobs yet; `JobStatus.CANCELLED` is reserved in the
  contract but not exposed through an endpoint.
- Real-time progress is coarse (time-based 0.1→0.9 curve) rather than
  per-node. `ComfyGateway` already has the HTTP client hooks needed to
  upgrade this to the upstream ComfyUI WebSocket protocol.
- Admin management of users (disable / change role) happens in Prisma
  Studio or psql — no dedicated UI.
- Outputs are presented as a plain 2-column grid of presigned thumbnails,
  without an explicit gallery view.

These are follow-up tasks, not blockers for running the MVP.
