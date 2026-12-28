# Phase 5D-DEP-5A — Security & Container Hardening Review

**Phase:** `5D-DEP-5A` (Docker & Staging Preflight — Read-Only Audit)  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | `git diff --cached` empty | `statusShortCount = 149`  
**F-001 Guardrail Status:** INTACT ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88))

> [!IMPORTANT]
> Zero secret values, tokens, passwords, raw database connection strings, or PII are recorded in this document. Only environment variable **names** and validation rules are referenced.

---

## 1. Secrets & Fail-Closed Production Guards

All three backend runtimes implement fail-closed startup or request guards when `NODE_ENV=production`.

| Service | Required Secret Env Vars (Names Only) | Enforcement Rule & Failure Mode | Source Citation |
| :--- | :--- | :--- | :--- |
| `server` | `DATABASE_URL`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN` | Startup aborts in `NODE_ENV=production` if any default dev secret is unchanged or `QEEG_INTERNAL_TOKEN.trim().length < 16`. | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L96-L115) |
| `qeeg_service` | `QEEG_INTERNAL_TOKEN` | `require_internal_token` returns `503 QEEG_INTERNAL_TOKEN_UNCONFIGURED` if unset, or `401` via `hmac.compare_digest` on mismatch. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L257) |
| `node_red` | `NODERED_CREDENTIAL_SECRET`, `NODERED_INGEST_SECRET` (+ `NODERED_ADMIN_USER`, `NODERED_ADMIN_PASS_HASH` if `NODERED_ENABLE_ADMIN=true`) | Startup throws in `NODE_ENV=production` if secrets missing; `httpNodeMiddleware` enforces `x-nodered-secret` via `crypto.timingSafeEqual`. | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L20-L38), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L125-L146) |

### 1.1 `F-001` State-Store Guardrail (Must Remain Untouched)

- [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) explicitly rejects `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production` with `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`, and requires `STATE_STORE_POSTGRES_OPT_IN=true` + `DATABASE_URL` in non-production.
- **Staging/Container Impact:** `F-001` must **NOT** be altered or bypassed in `DEP-5B`–`DEP-5E`. Production-mode containers must leave `STATE_STORE_BACKEND` unset (defaulting to `json`) or use `shadow_verify`, backed by a persistent writable volume for `server/storage/state`.

---

## 2. CORS, CSRF, `trust proxy` & Cookie Security Matrix

| Dimension | `NODE_ENV=development` | `NODE_ENV=production` (Plain HTTP) | `NODE_ENV=production` (TLS Reverse Proxy) | Source Citation |
| :--- | :--- | :--- | :--- | :--- |
| `trust proxy` | `false` (`req.ip` sees proxy IP; rate limiter collapses all users to one IP) | `1` (trusts 1st hop `X-Forwarded-For`) | `1` (trusts reverse proxy hop) | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L73), [rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L11-L44) |
| Session Cookie `secure` | `false` | `true` (**BROWSERS DROP COOKIE OVER HTTP**) | `true` (valid over HTTPS; `httpOnly=true`, `sameSite='lax'`) | [auth.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L16) |
| `isAllowedOrigin` | Allows `localhost`, `127.0.0.1`, and tunnel domains (`trycloudflare.com`, `ngrok*`, `loca.lt`, `pinggy*`) | Exact `CORS_ORIGINS` or same-origin `Host` / allowlisted `X-Forwarded-Host` | Exact `CORS_ORIGINS` or same-origin `Host` / allowlisted `X-Forwarded-Host` | [csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L36-L85) |
| CSRF Enforcement | `x-csrf-token` `timingSafeEqual` on authenticated mutations (except `/auth/login`, `/auth/register`) | Same synchronizer token + strict `Origin` check | Same synchronizer token + strict `Origin` check | [csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L94-L113) |
| Verdict for Staging | **UNSAFE** (tunnel wildcards + broken `req.ip`) | **BROKEN** (login cookie rejected) | **REQUIRED BASELINE** | — |

---

## 3. Upload Limits, Proxy Alignment & Cross-Service Endpoints

### 3.1 Request Body & Upload Limits

| Surface | Application Limit | Validation Controls | Reverse Proxy Alignment | Source Citation |
| :--- | :--- | :--- | :--- | :--- |
| JSON API Bodies | `2mb` (`express.json`) | Captures `rawBody` for HMAC webhook verification | Proxy body limit `>= 15m` overall, or per-route | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L106-L113) |
| Media Uploads (`/uploads`) | `MAX_UPLOAD_MB` (default `5` MB, max `20` MB), max `4` files | JPEG/PNG/WebP + magic-byte inspection | Proxy `client_max_body_size` / `request_body` `>= 25m` | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L46), [upload.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L35-L59) |
| Verification Docs | `10` MB per file, max `3` files (`multer.memoryStorage()`) | JPEG/PNG/WebP/PDF + magic-byte check; saved to `storage/verification_docs` | Proxy `>= 35m` if 3x10MB uploaded together | [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L120) |
| qEEG CSV Upload | `QEEG_MAX_UPLOAD_BYTES` (default `5` MB) | Streamed chunked read returning `413 UPLOAD_TOO_LARGE` | Proxied behind Express `/api/qeeg` | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2693-L2707) |

### 3.2 `devices.service.ts#L1203` Echoing `env.NODERED_URL`

- **Finding:** [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1201-L1205) returns `gateway: { wsPath: '/ws/hardware', nodeRedUrl: env.NODERED_URL, ingestPath: '/api/devices/ingest' }` to authenticated API callers.
- **Risk:** In Docker Compose, `env.NODERED_URL` must be `http://nodered:1880` for server-to-Node-RED dispatch, which leaks internal service topology/DNS to frontend clients or prompts browsers to attempt direct connection to an unexposed internal hostname.
- **Mitigation (for `DEP-5B` or `DEP-5E`):** Either mask/omit `nodeRedUrl` from public API responses (`null` or public gateway descriptor) or separate internal dispatch URL from any UI-facing label while keeping Node-RED strictly on the internal network.

### 3.3 Cross-Service Static HTML `/clinical-workstation` & Standalone `qeeg_service`

- **Cross-Service Read:** [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43) resolves `../../qeeg_service/static/index.html` and serves it at `GET /clinical-workstation` ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L119-L126)). In an isolated `server` container, this file is missing unless explicitly copied at build time, causing `404`.
- **CSP Caveat:** `buildWorkstationCsp` ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L44-L59)) sets `connect-src 'self'` in production, but retains `'unsafe-inline'` for `script-src`/`style-src` plus third-party CDNs (`https://cdnjs.cloudflare.com`, `https://fonts.googleapis.com`, `https://fonts.gstatic.com`). Ensure CSP headers are not stripped or overwritten by the reverse proxy.
- **Standalone Surface:** [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2655-L2658) exposes `GET /api/auth/me` returning `{"user": null, "csrfToken": null, "standalone": true}` and serves `GET /` HTML. Keeping `qeeg_service` off external networks ensures external users only access it via authenticated Express endpoints (`/api/qeeg/*`).

### 3.4 `WS_REQUIRE_ORIGIN` Caveat on `/ws/hardware`

- [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L543-L581) evaluates WebSocket upgrades:
  - If `Origin` is present, it must satisfy `isAllowedOrigin`.
  - If `Origin` is **absent** (standard for ESP32 firmware and Python/CLI hardware simulators), upgrade is rejected (`403 WS_ORIGIN_REQUIRED`) if `WS_REQUIRE_ORIGIN=true`, OR if `Cookie`/`Sec-Fetch-Site` headers are present, OR in `NODE_ENV=production` when neither `x-device-key` nor `Authorization: Bearer` is supplied.
- **Operational Rule:** Keep `WS_REQUIRE_ORIGIN=false` in staging/prod so physical devices can connect over `wss://.../ws/hardware` using `x-device-key` or `Authorization: Bearer`, while browser-originated upgrades without allowed `Origin` and unauthenticated `NODE_ENV=production` probes remain blocked.

---

## 4. Container Hardening, TLS & Volume Permissions

| Control | Requirement | Implementation Target |
| :--- | :--- | :--- |
| **Non-Root Containers** | All containers must drop root privileges (`USER`). `node_red` already runs as `nodered` (`0444` on `settings.js`, `flows.json`). | `server` (`node` user UID `1000`), `qeeg_service` (dedicated `qeeg` UID), `node_red` (`nodered`) |
| **Volume Permissions** | Named Docker volumes mount as `root:root` by default on creation. | Pre-create mount paths with matching non-root `chown` in Dockerfile layers (`uploads`, `storage/verification_docs`, `storage/state`). |
| **Network Isolation** | `postgres`, `qeeg_service`, and `node_red` must attach only to an `internal: true` Docker network (plus `server` bridging `edge_public` and `app_internal`). | Zero `ports:` mappings for `5432`, `8001`, `1880`, or `4000` in Compose; only `80`/`443` on reverse proxy. |
| **TLS Termination** | Edge proxy terminates TLS (`443`), redirects HTTP (`80`) to HTTPS, and injects `X-Forwarded-Proto: https` and `X-Forwarded-For`. | Local/LAN staging can use Caddy `tls internal` or mkcert CA; public staging uses ACME/Let's Encrypt. |
| **Node-RED Admin UI** | Disabled by default (`NODERED_ENABLE_ADMIN=false`, `httpAdminRoot: false`). | Keep disabled in staging/production unless emergency maintenance with `NODERED_ADMIN_USER` + bcrypt `NODERED_ADMIN_PASS_HASH`. |
