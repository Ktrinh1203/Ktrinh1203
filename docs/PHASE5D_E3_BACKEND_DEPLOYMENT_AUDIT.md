# Phase 5D-E3 Backend Deployment Audit (Workstream B)

> **Phase:** `5D-E3` (Deployment Readiness & Hosting Architecture Audit — Read-Only)  
> **Scope:** Workstream B — Express API Build, Boot/Shutdown, Environment Matrix, Middleware, Reverse Proxy Readiness, & Operational Gaps  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1`  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(readiness to begin deployment implementation planning ONLY — does NOT authorize deployment, PG cutover, prod data migration, public EEG/qEEG exposure, or prod release!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

The Express 5 TypeScript backend (`server/`) includes strong core security primitives (`helmet`, DB-backed `Session` table, `Origin` + `timingSafeEqual` CSRF protection, production secret fail-closed checks, and `trust proxy = 1` in production), **but is not packaged or hardened for multi-service production deployment**:

- **Zero Container/Proxy Infrastructure (`E3-006`):** No `Dockerfile`, `docker-compose`, reverse proxy (`Nginx`/`Caddy`), or PaaS manifest exists. `app.ts:42` also couples `server/dist` to a relative path `../../qeeg_service/static/index.html`.
- **Single-Instance In-Memory Coupling (`E3-015`):** `express-rate-limit`, SSE `streamsByUser`, and `/ws/hardware` `sampleRingBuffers`/`liveClientsByCode` live in process RAM, and `writeLimiter` is missing on 10 mutating route modules.
- **Health, Shutdown & Observability Gaps (`E3-014`):** `/api/health` is a static `{ status: 'ok' }` stub with no DB connectivity check, `SIGINT`/`SIGTERM` calls `server.close()` without awaiting in-flight drain, `P2003`/`PrismaClientInitializationError` map to generic `500 INTERNAL_ERROR`, and `x-request-id` is not returned in response headers.
- **CSP & WebSocket Boundary Weaknesses (`E3-013`):** `WORKSTATION_CSP` permits `'unsafe-eval'`, `'unsafe-inline'`, external CDNs, and `localhost:*`/`127.0.0.1:*`; `/ws/hardware` performs no `Origin` header validation and embeds raw `apiKey` in WS query strings during `wifiSetCommand`.

---

## 2. Build Artifacts, Boot Sequence, & Shutdown Analysis

| Lifecycle Stage | Evidence (`file:line`) | Observed Behavior | Production Readiness Assessment |
| :--- | :--- | :--- | :--- |
| **Package Dependencies** | [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L10-L42) | Production `dependencies`: `@prisma/client`, `bcryptjs`, `cookie-parser`, `cors`, `express` (`^5.3.0`), `express-rate-limit`, `helmet`, `multer`, `zod`. `tsx` and `embedded-postgres` are properly isolated in `devDependencies` (`L39,42`) and unused by `start: node dist/index.js` (`L10`). | Clean runtime dependency split; however, `@prisma/client` requires `prisma generate` in image build and `server/prisma/` for `prisma migrate deploy`. |
| **TypeScript Build Scope** | [tsconfig.build.json](file:///D:/Antigravity/Neurolink_V1.1/server/tsconfig.build.json#L3-L7) | `rootDir: "src"`, `outDir: "dist"`, `include: ["src"]` (excludes `tests/`, `scripts/`, `prisma/seed.ts`). `server/dist/index.js` is present (`0.59 MB`). | Production image needs explicit copy of `server/prisma/`, `qeeg_service/static/index.html` (`app.ts:42`), and `server/storage/state/*.json` if JSON fallback is ever read. |
| **Startup Sequence** | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L12-L37) | 1) `validateStateStoreStartup(prisma, getStateStoreConfig())` (`L12`); 2) `createApp()` (`L19`); 3) `app.listen(env.PORT)` (`L21`); 4) `attachHardwareWebSocketServer(server)` (`L26`); 5) hourly `prisma.session.deleteMany` cleanup interval (`.unref()`, `L29-37`). | Startup fails closed if `STATE_STORE_BACKEND=postgres` in `production` (`F-001`), but `validateStateStoreStartup` only checks 6 table names (`E3-008`). |
| **Graceful Shutdown** | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L39-L47) | `SIGINT`/`SIGTERM` invokes `closeAllHardwareWsConnections()`, `server.close()`, `await prisma.$disconnect()`, and `process.exit(0)` immediately. | `server.close()` is **not awaited** before `prisma.$disconnect()` and `process.exit(0)`, risking aborted in-flight HTTP/DB transactions during rolling restarts. |

---

## 3. Express Middleware Pipeline & Reverse Proxy Readiness

| Pipeline Step | Evidence (`file:line`) | Current Configuration | Reverse Proxy / Production Impact |
| :--- | :--- | :--- | :--- |
| **Proxy & Fingerprint** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L63-L65) | Disables `x-powered-by` (`L63`); sets `trust proxy` to `1` when `isProduction` (`false` otherwise, `L65`). | Assumes exactly **1** trusted reverse proxy hop in front of Express; multi-hop CDNs (e.g., Cloudflare -> Nginx -> Express) require adjusting hop count or trusted subnet. |
| **Request Logging & ID** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L53-L82) | Reads/generates `x-request-id` and logs plain-text lines to `console.log` (non-test), redacting sensitive query params (`L53-58`). | `x-request-id` is not echoed on HTTP responses, and plain-text logs lack JSON structure for log aggregation. |
| **Security Headers & CSP** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43-L51), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L84-L118) | `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` (`L84`). `GET /clinical-workstation` overrides CSP with `WORKSTATION_CSP` (`L43-51,111-118`) allowing `'unsafe-inline'`, `'unsafe-eval'`, external CDNs, and `http://127.0.0.1:* http://localhost:*`. | `WORKSTATION_CSP` weakens XSS isolation and permits plaintext localhost connections in production (`E3-013`). |
| **CORS & Body Parsing** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L85-L106) | Allows `!origin || isAllowedOrigin(origin, req)`, `credentials: true`; `express.json({ limit: '2mb' })` with `rawBody` capture + `cookieParser()`. | Allows requests without `Origin` (for server/device APIs); browser CSRF relies on `Origin` + `X-CSRF-Token`. |
| **Static `/uploads`** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L109) | `app.use('/uploads', staticLimiter, express.static(...))` without authentication. | Uploaded post images/media are world-readable by URL (`E3-010`). |
| **Bypassed Pre-CSRF Routes** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L121-L130) | `/api/devices/ingest` (`ingestLimiter`) and `/api/payments/webhook` (`webhookLimiter`) mount before `globalLimiter` (`L123`), `loadSession`, and `csrfProtection` (`L132`). | Intentional for IoT/webhook machine traffic, protected by `X-NodeRed-Secret`/`X-Device-Key` and `X-Payment-Signature` HMAC (`env.ts` prod-guarded). |
| **Health Probes** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L125-L127), [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L235-L262) | `GET /api/health` returns `{ status: 'ok' }` statically without checking DB connectivity. `GET /api/qeeg/health` probes `QEEG_SERVICE_URL` (`1200ms` timeout, `60s` circuit breaker) and reports `python_qeeg_service` or `ts_dsp_fallback`. | Load balancer readiness probes hitting `/api/health` will report healthy even if PostgreSQL is unreachable (`E3-014`). |
| **Error Handler** | [errorHandler.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L36-L45) | Maps Prisma `P2002` -> `409`, `P2025` -> `404`. | `P2003` (foreign-key violation) and `PrismaClientInitializationError` fall through to `500 INTERNAL_ERROR`. |

---

## 4. Environment Variable Matrix (Key Names Only — Zero Secrets)

Loaded via Node built-in `process.loadEnvFile` in [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L10-L12).

| Env Key | Requirement | Default / Guard Behavior (`env.ts` & `state-store.config.ts`) | `.env.example` Status |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | **Required** | Must be set (`env.ts:21`) | Present |
| `TEST_DATABASE_URL` | Optional (tests) | Used by isolated test harnesses | Present |
| `NODE_ENV` | Defaulted | `'development'` (enables strict `isProduction` guards when `'production'`) | Present |
| `PORT` | Defaulted | `4000` | Present |
| `CORS_ORIGINS` | Defaulted | Localhost dev origins by default; must list exact production `https://` origin(s) | Present |
| `SESSION_TTL_DAYS` | Defaulted | `7` | Present |
| `BCRYPT_ROUNDS` | Defaulted | `10` / configurable | Present |
| `UPLOAD_DIR` | Defaulted | Local uploads folder | Present |
| `MAX_UPLOAD_MB` | Defaulted | `5` | Present |
| `QEEG_SERVICE_URL` | Defaulted | `http://127.0.0.1:8001` (`env.ts:37`) | **Missing** (`E3-020`) |
| `NODERED_URL` | Defaulted | `http://127.0.0.1:1880` (`env.ts:38`) | **Missing** (`E3-020`) |
| `NODERED_INGEST_SECRET` | Prod-guarded | Dev default rejected when `NODE_ENV=production` (`env.ts:86-93`) | **Missing** (`E3-020`) |
| `LEDGER_HMAC_SECRET` | Prod-guarded | Dev default rejected when `NODE_ENV=production` (`env.ts:80`) | **Missing** (`E3-020`) |
| `PAYMENT_WEBHOOK_SECRET` | Prod-guarded | Dev default rejected when `NODE_ENV=production` (`env.ts:83`) | **Missing** (`E3-020`) |
| `ENABLE_SANDBOX_PAYMENTS` | Defaulted | Sandbox payment toggle | **Missing** (`E3-020`) |
| `VIETQR_BANK_BIN`, `VIETQR_BANK_NAME`, `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME`, `VND_PER_CREDIT` | Defaulted | VietQR / credit conversion parameters | **Missing** (`E3-020`) |
| `STATE_STORE_BACKEND` | Optional | Default `'json'`; `'postgres'` throws `F-001` in `production` (`state-store.config.ts:78-82`) | **Missing** (`E3-020`) |
| `STATE_STORE_POSTGRES_OPT_IN` | Optional | Explicit non-prod/staging opt-in (`state-store.config.ts:73-77`) | **Missing** (`E3-020`) |
| `STATE_STORE_SHADOW_LOG_LIMIT` | Optional | Caps shadow-verifier diff log output (`50`/min) | **Missing** (`E3-020`) |

---

## 5. Detailed Findings (Workstream B)

### Finding E3-006

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-006` *(tracks Phase 5D `F-011`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L42), [tsconfig.build.json](file:///D:/Antigravity/Neurolink_V1.1/server/tsconfig.build.json#L3-L7), repo root (0 container/proxy/IaC files) |
| **Current behavior** | The repository contains zero `Dockerfile*`, `docker-compose*`, `nginx*`, `Caddyfile`, `render.yaml`, `fly.toml`, `railway.json`, `vercel.json`, or `Procfile` definitions. Additionally, `app.ts:42` resolves `qeeg_service/static/index.html` using a relative `../../qeeg_service/static/index.html` path from `server/dist`, and JSON state adapters resolve CWD-relative `server/storage/state` paths. |
| **Production impact** | Deployment cannot be reproduced deterministically across hosts. Packaging `server/` alone in a container breaks `/clinical-workstation` (`ENOENT` on `qeeg_service/static/index.html`) unless the static bundle is relocated or served via proxy/client build. |
| **Recommended remediation** | Create multi-stage container definitions (`server`, `client` static/proxy, `qeeg_service`, isolated `node_red`), a production reverse-proxy configuration (TLS + `/api` + `/ws/hardware` + `/api/realtime/stream` `X-Accel-Buffering: no`), and eliminate cross-service filesystem coupling in `app.ts:42` (either package workstation assets inside `server` or remove legacy standalone HTML route in favor of React `/eeg-hub?view=workspace`). |
| **Dependencies** | Hosting model selection (`Workstream G`), Python service packaging (`E3-007`), Node-RED isolation (`E3-002`). |
| **Acceptance criteria** | Clean container build + compose/orchestrator smoke boot succeeds without host workspace paths; `/clinical-workstation` and `/api/qeeg/health` resolve without `ENOENT`; reverse proxy passes HTTP, SSE, and `/ws/hardware` upgrades end-to-end. |

### Finding E3-013

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-013` |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43-L51), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L111-L118), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L199-L257), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L794) |
| **Current behavior** | `WORKSTATION_CSP` on `/clinical-workstation` permits `'unsafe-inline'`, `'unsafe-eval'`, third-party CDNs (`cdn.tailwindcss.com`, `unpkg.com`, `cdnjs.cloudflare.com`), and `connect-src 'self' http://127.0.0.1:* http://localhost:*`. `/ws/hardware` accepts WebSocket upgrades with no `Origin` header verification, and `wifiSetCommand` (`devices.service.ts:794`) passes the raw device `apiKey` in the WS query string. |
| **Production impact** | Weakens XSS defenses on clinical workstation pages, allows cross-site WebSocket hijacking from arbitrary browser origins if an attacker guesses/probes device endpoints, and exposes raw device credentials in proxy/load-balancer URL logs or browser/device telemetry traces. |
| **Recommended remediation** | Self-host or retire legacy `/clinical-workstation` static HTML in favor of bundled React UI so `'unsafe-eval'` and external script CDNs are eliminated, and strip `http://127.0.0.1:* http://localhost:*` from production CSP. Enforce strict `Origin` validation (or device-header-only non-browser upgrade rules) on `/ws/hardware`, and migrate device WS auth from `?key=` query params to `X-Device-Key` / `Authorization` headers on hardware firmware. |
| **Dependencies** | `E3-006` (workstation decoupling), ESP32/Node-RED WS header compatibility (`Workstream E`). |
| **Acceptance criteria** | Zero `'unsafe-eval'` or `localhost:*` in production CSP headers; browser WS upgrade from unlisted `Origin` fails with HTTP `403`; production device provisioning avoids raw `apiKey` in query strings. |

### Finding E3-014

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-014` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L72-L82), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L125-L127), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L39-L47), [errorHandler.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L36-L45), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L462) |
| **Current behavior** | `GET /api/health` returns `{ status: 'ok' }` statically without probing PostgreSQL; `SIGINT`/`SIGTERM` calls `server.close()` without awaiting completion before `prisma.$disconnect()` and `process.exit(0)`; `P2003` and `PrismaClientInitializationError` fall through to `500 INTERNAL_ERROR`; `x-request-id` is logged to stdout (`console.log`) but omitted from response headers; `#logging_collector = off` in PG; zero Prometheus/APM/Sentry integration exists. |
| **Production impact** | Orchestrators cannot distinguish a live process with a dead DB from a healthy replica; zero-downtime deployments can drop active requests; foreign-key errors look like unexpected 500 crashes; incident triage lacks correlated client request IDs and structured error telemetry. |
| **Recommended remediation** | Split `/api/health` (liveness) and `/api/ready` (runs `SELECT 1` against PG + checks state-store readiness, returning `503` on failure); promisify/await `server.close()` with bounded drain timeout on shutdown; map `P2003` (`400`/`409`) and `PrismaClientInitializationError` (`503`); echo `x-request-id` on responses and emit structured JSON logs + error tracking (e.g., Pino + Sentry/metrics endpoint). |
| **Dependencies** | Reverse proxy health check config (`E3-006`); PostgreSQL logging config (`E3-009`). |
| **Acceptance criteria** | `/api/ready` returns `503` when PG is stopped and `200` when healthy; shutdown waits for active HTTP connections to drain before closing Prisma; response headers include `x-request-id`; `P2003` returns `409`/`400` instead of `500`. |

### Finding E3-015

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-015` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L11-L44), [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L3-L65), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L29-L33), `server/src/modules/` (route audit: `messages`, `posts`, `users` vs 10 other route modules) |
| **Current behavior** | All 8 `express-rate-limit` limiters (`globalLimiter`, `ingestLimiter`, `staticLimiter`, `authLimiter`, `writeLimiter`, `financialLimiter`, `qeegComputeLimiter`, `webhookLimiter`), SSE `streamsByUser`, and `/ws/hardware` `liveClientsByCode`/`sampleRingBuffers` are stored in process memory. Furthermore, `writeLimiter` (60/min) is wired only on `messages`, `posts`, and `users` routes—absent on mutating endpoints in `communities`, `contributions`, `devices`, `eeg-access`, `moderation`, `neural-db`, `notifications`, `admin-rewards`, `self-service`, and `verification`. |
| **Production impact** | Rate-limit counters reset on container restart and split across horizontally scaled instances; SSE and hardware WS subscribers cannot fan out across multiple Express replicas; unthrottled mutating modules rely solely on the coarse `globalLimiter` (`600/min`), permitting spam or resource-intensive write bursts. |
| **Recommended remediation** | Attach `writeLimiter` (or dedicated endpoint limiters) to mutating endpoints across the 10 uncovered route modules. Document single-instance + sticky-session requirement for Stage 1 deployment, and add a Redis-backed `rate-limit-redis` + pub/sub adapter plan prior to multi-replica horizontal scaling. |
| **Dependencies** | Hosting topology (`Workstream G` single-instance vs multi-replica); Redis provisioning if scaling >1 Express instance. |
| **Acceptance criteria** | All mutating REST modules enforce `writeLimiter` (or stricter specialized limiter) verified by automated route-middleware test; architecture doc specifies sticky-session/single-instance constraint until Redis backing is deployed. |

### Finding E3-020

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-020` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [server/.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L37-L94), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L30-L53), [payments.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.service.ts#L155-L616) |
| **Current behavior** | `server/.env.example` documents only 9 keys and omits `QEEG_SERVICE_URL`, `NODERED_URL`, the 3 prod-guarded secrets (`NODERED_INGEST_SECRET`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`), `ENABLE_SANDBOX_PAYMENTS`, VietQR keys, and `STATE_STORE_*` flags. Separately, `sampleRingBuffers` in `hardware.ws.ts` caps samples per key (`2000`) but never evicts stale device keys from the Map (evicted only on `deleteDevice`), and `PaymentOrder` expiry executes lazily inside transaction reads rather than via a scheduled sweep. |
| **Production impact** | Operators deploying from `.env.example` miss required production secret keys and state-store switches, causing failed boots or silent misconfiguration. Unbounded device keys in `sampleRingBuffers` accumulate memory over long uptimes if many ephemeral device codes connect, and abandoned `PaymentOrder` rows remain `PENDING` until queried. |
| **Recommended remediation** | Update `server/.env.example` with all `env.ts` + `state-store.config.ts` keys (using safe placeholder examples only). Add an LRU/max-size cap (matching `devices.service.ts` 500-key limit) on `sampleRingBuffers`, and add a periodic `PaymentOrder` expiration sweep alongside the hourly session cleanup in `index.ts`. |
| **Dependencies** | `E3-001` (`F-001` boot gate env keys), `E3-014` (background worker lifecycle). |
| **Acceptance criteria** | `server/.env.example` achieves 100% key parity with `env.ts` and `state-store.config.ts`; `sampleRingBuffers` enforces bounded key count in unit tests; expired `PaymentOrder` rows transition on schedule without user read triggers. |
