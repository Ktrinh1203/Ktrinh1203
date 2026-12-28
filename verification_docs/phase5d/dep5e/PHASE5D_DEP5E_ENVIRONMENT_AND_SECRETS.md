# NeuroLink V1.1 — Phase 5D-DEP-5E Environment & Secrets Contract

**Document ID**: `PHASE5D-DEP5E-ENVIRONMENT-AND-SECRETS`  
**Phase**: `5D-DEP-5E` (VPS Deployment Readiness, Runbooks & Security Gate)  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`)

> [!NOTE]
> **Evidence Tier Legend**: **Verified Fact** | **Static Assumption** | **Recommendation** | **Unverified Runtime Behavior** | **Owner Decision**.  
> **Zero Secret Literal Policy**: This document contains **zero** real credentials and **zero** development fallback secret strings.

---

## 1. Contract Summary & Fail-Closed Protections (Verified Fact)

- **53/53 Environment Parity**: Verified `53` variables declared in [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L28-L136), `53` interpolated in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml), and `2` (`STAGING_SITE_ADDRESS`, `PROXY_HSTS_MAX_AGE`) interpolated in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L48-L67).
- **Classification Counts**:
  - **Required (`${VAR:?...}` fail-closed in Compose)**: `10` variables (`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `CORS_ORIGINS`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN`, `NODERED_CREDENTIAL_SECRET`).
  - **Optional with defaults**: `43` variables (`53 - 10`).
  - **Secret**: `8` variables (`POSTGRES_PASSWORD`, `DATABASE_URL`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN`, `NODERED_CREDENTIAL_SECRET`, `NODERED_ADMIN_PASS_HASH`).
  - **Non-secret**: `45` variables.
  - **Build-time (`client/Dockerfile` `ARG`)**: `2` variables (`VITE_BASE_PATH`, `VITE_API_BASE_URL`). **Runtime**: `51` variables.
  - **DNS-dependent**: `3` variables (`STAGING_SITE_ADDRESS`, `CORS_ORIGINS`, `PROXY_HSTS_MAX_AGE`).
  - **VPS / Environment-specific**: `12` variables.
- **Application Fail-Closed Guards**:
  1. [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L96-L115): When `NODE_ENV=production`, startup throws immediately if `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, or `NODERED_INGEST_SECRET` equals a development default, or if `QEEG_INTERNAL_TOKEN.trim().length < 16`.
  2. [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L20-L38): When `NODE_ENV=production`, startup throws immediately if `NODERED_CREDENTIAL_SECRET` or `NODERED_INGEST_SECRET` is empty, or if `NODERED_ENABLE_ADMIN=true` without both `NODERED_ADMIN_USER` and `NODERED_ADMIN_PASS_HASH`.
  3. [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L256): Rejects requests with `503 QEEG_INTERNAL_TOKEN_UNCONFIGURED` if `QEEG_INTERNAL_TOKEN` is unset, or `401`/`403` on `hmac.compare_digest` mismatch.
  4. **F-001 Untouched**: [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) remains unmodified (SHA-256 `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`), blocking `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production`.
  5. **`.gitignore` Fixed**: [`.gitignore`](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L7-L10) now includes `!.env.staging.example` so the template is trackable in Git while `.env`, `.env.*`, `.env.staging`, and `server/.env` remain ignored (verified via `git check-ignore`).

---

## 2. Complete 53-Variable Contract Table

### 2.1 Required Secrets (`7` Required Secret Variables — All Fail-Closed `${VAR:?...}`)

| Variable | Phase | Scope / Services | Placeholder / Format | Rotation / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POSTGRES_PASSWORD` | Runtime | `postgres` | `<CHANGE_ME_32B_HEX>` | Must match `DATABASE_URL` password; URL-safe hex recommended (`openssl rand -hex 32`). |
| `DATABASE_URL` | Runtime | `server` | `postgresql://USER:PASS@postgres:5432/DB?schema=public` | Must use Docker service DNS `postgres:5432` and match `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`. |
| `LEDGER_HMAC_SECRET` | Runtime | `server` | `<CHANGE_ME_32B_HEX>` | Signs ledger hash chain; see Section 3 rotation warning. |
| `PAYMENT_WEBHOOK_SECRET` | Runtime | `server` | `<CHANGE_ME_32B_HEX>` | Verifies `X-Payment-Signature` HMAC webhooks. |
| `NODERED_INGEST_SECRET` | Runtime | `server`, `node_red` | `<CHANGE_ME_32B_HEX>` | Shared `x-nodered-secret` between `server` and `node_red`. |
| `QEEG_INTERNAL_TOKEN` | Runtime | `server`, `qeeg_service` | `<CHANGE_ME_32B_HEX>` | Shared `X-Qeeg-Internal-Token` (`>= 16` chars enforced by `env.ts:107`). |
| `NODERED_CREDENTIAL_SECRET` | Runtime | `node_red` | `<CHANGE_ME_32B_HEX>` | Node-RED runtime credential encryption key (`settings.js:22-24`). |

### 2.2 Required Non-Secrets (`3` Variables — Fail-Closed `${VAR:?...}`)

| Variable | Phase | DNS / VPS Specific | Staging Template Default | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `POSTGRES_DB` | Runtime | No | `neurolink_staging` | PostgreSQL database name. |
| `POSTGRES_USER` | Runtime | No | `neurolink_staging` | PostgreSQL role name. |
| `CORS_ORIGINS` | Runtime | **DNS-dep, VPS-specific** | `https://localhost` | Comma-separated browser origins allowed by Express CORS and WS Origin checks; must match `STAGING_SITE_ADDRESS`. |

### 2.3 Optional Secret (`1` Variable) & DNS / Proxy / Build / Runtime Configuration (`12` Variables — `13` Total)

| Variable | Req | Secret | Phase | DNS / VPS | Template Default | Notes |
| :--- | :---: | :---: | :--- | :---: | :--- | :--- |
| `NODERED_ADMIN_PASS_HASH` | Opt | **Yes** | Runtime | VPS | `""` | Empty while `NODERED_ENABLE_ADMIN=false`; bcrypt hash required if admin UI enabled (`settings.js:33-37`). |
| `NODE_ENV` | Opt | No | Runtime | No | `production` | Triggers `env.ts:96`, `auth.routes.ts:12` (`secure: true`), `F-001` guard, `settings.js:20`. |
| `QEEG_ENV` | Opt | No | Runtime | No | `production` | qEEG FastAPI environment label. |
| `STATE_STORE_BACKEND` | Opt | No | Runtime | No | `json` | **F-001**: Must stay `json` (`shadow_verify` optional; `postgres` blocked in prod). |
| `STATE_STORE_POSTGRES_OPT_IN` | Opt | No | Runtime | No | `false` | **F-001**: Keep `false` until Phase 5D cutover approval. |
| `STATE_STORE_SHADOW_LOG_LIMIT` | Opt | No | Runtime | No | `50` | Max shadow mismatch logs/min (`1..1000`). |
| `STAGING_SITE_ADDRESS` | Opt | No | Runtime | **DNS, VPS** | `localhost` | Caddy site address (`Caddyfile:48`); domain triggers public ACME TLS. |
| `PROXY_HTTP_PORT` | Opt | No | Runtime | VPS | `80` | Host port mapped to Caddy `:80`. |
| `PROXY_HTTPS_PORT` | Opt | No | Runtime | VPS | `443` | Host port mapped to Caddy `:443`. |
| `PROXY_HSTS_MAX_AGE` | Opt | No | Runtime | **DNS, VPS** | `300` | Raise to `31536000` only after public DNS & HTTPS cert verification (**Owner Decision**). |
| `WS_REQUIRE_ORIGIN` | Opt | No | Runtime | No | `false` | Allows headless ESP32/bridge WS w/ device auth headers; browser Cookie/unauth upgrades still blocked ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L566-L578)). |
| `VITE_BASE_PATH` | Opt | No | **Build** | No | `/` | Build arg in [client/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L13). |
| `VITE_API_BASE_URL` | Opt | No | **Build** | No | `/api` | Build arg in [client/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L14). |

### 2.4 Remaining Optional Non-Secret Runtime Variables (`30` Variables)

| Group | Variables & Template Defaults |
| :--- | :--- |
| **Auth / Upload / Payments (`10`)** | `SESSION_TTL_DAYS=7`, `BCRYPT_ROUNDS=12`, `MAX_UPLOAD_MB=5` (*max `20`; keep `<= 8` unless Caddy `35MB` raised*), `ENABLE_SANDBOX_PAYMENTS=false`, `PAYMENT_ORDER_TTL_SECONDS=180`, `VIETQR_BANK_BIN=970422`, `VIETQR_BANK_NAME=MB Bank`, `VIETQR_ACCOUNT_NO=0888999777`, `VIETQR_ACCOUNT_NAME=CONG TY NEUROLINK VIET NAM`, `VND_PER_CREDIT=1000` |
| **Device Telemetry (`5`)** | `DEVICE_HEARTBEAT_INTERVAL_MS=10000`, `DEVICE_OFFLINE_TTL_MS=30000`, `DEVICE_COMMAND_TIMEOUT_MS=5000`, `DEVICE_TTL_SWEEP_INTERVAL_MS=5000`, `DEVICE_IDEMPOTENT_MAX_RETRIES=0` |
| **qEEG Service (`6`)** | `QEEG_ALLOW_TS_FALLBACK=false`, `QEEG_ALLOWED_ORIGINS=` *(VPS)*, `QEEG_DISABLE_N1_BG=0`, `QEEG_N1_BUNDLE_PATH=` *(VPS)*, `QEEG_MAX_UPLOAD_BYTES=5242880`, `QEEG_MAX_BODY_BYTES=2097152` |
| **Node-RED Gateway (`9` here + `1` in Sec 2.3)** | `NODERED_ENABLE_ADMIN=false` *(VPS)*, `NODERED_ADMIN_USER=` *(VPS)*, `NODERED_ADMIN_ROOT=` *(VPS)*, `NODERED_CORS_ORIGIN=` *(VPS)*, `NODERED_HTTP_TIMEOUT_MS=5000`, `NODERED_LOG_LEVEL=info`, `NODERED_HEARTBEAT_TTL_MS=30000`, `NODERED_TTL_SWEEP_MS=5000`, `NODERED_COMMAND_TIMEOUT_MS=5000` *(+ `NODERED_ADMIN_PASS_HASH` in Section 2.3)* |

*(Note: Compose also sets fixed non-interpolated service constants such as `HOST="0.0.0.0"`, `PORT="4000"`, `UPLOAD_DIR="uploads"`, `QEEG_SERVICE_URL="http://qeeg_service:8001"`, `NODERED_URL="http://node_red:1880"`, `NODERED_DEVICE_AUTH_REQUIRED="true"`, `VITE_STATIC_HOST=""` inside [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml).)*

---

## 3. Secret Generation & Rotation Procedures

- **Generation (**Recommendation**)**: Generate 5 distinct 64-hex-character secrets (plus `POSTGRES_PASSWORD`) directly on the VPS:
  ```bash
  for k in POSTGRES_PASSWORD LEDGER_HMAC_SECRET PAYMENT_WEBHOOK_SECRET NODERED_INGEST_SECRET QEEG_INTERNAL_TOKEN NODERED_CREDENTIAL_SECRET; do
    printf '%s=%s\n' "$k" "$(openssl rand -hex 32)"
  done
  ```
- **Rotation Procedures (**Recommendation / Owner Decision**)**:
  1. **`POSTGRES_PASSWORD` & `DATABASE_URL` (Dual-Step)**: First execute `ALTER USER neurolink_staging WITH PASSWORD '<new_hex>';` inside the running `postgres` container; second update both `POSTGRES_PASSWORD` and `DATABASE_URL` in `.env.staging`, then run `docker compose --env-file .env.staging up -d server`.
  2. **`QEEG_INTERNAL_TOKEN`**: Update `.env.staging`, then recreate both consumers simultaneously (`docker compose --env-file .env.staging up -d qeeg_service server`) to minimize `401`/`403` window.
  3. **`NODERED_INGEST_SECRET` & `NODERED_CREDENTIAL_SECRET`**: Update `.env.staging`, then recreate `server` and `node_red` together (`docker compose --env-file .env.staging up -d server node_red`). Note: `node_red` uses a stateless baked `flows.json` (`0444`), so no persisted `flows_cred.json` is re-encrypted; if persistent Node-RED credentials are ever added later, re-encryption migration is required before changing `NODERED_CREDENTIAL_SECRET`.
  4. **`LEDGER_HMAC_SECRET` (**CRITICAL WARNING**)**: Rotating `LEDGER_HMAC_SECRET` without key-versioning or ledger re-signing will cause historical HMAC chain verification checks against prior `LEDGER_HMAC_SECRET` entries to fail. Requires **Owner Decision** and an explicit key-versioning/re-signing migration before rotating in production.
  5. **`PAYMENT_WEBHOOK_SECRET`**: Coordinate cutover window with the external payment webhook sender (or support dual-secret transition in code before promotion), then update `.env.staging` and recreate `server`.
  6. **Device API Key Rotation (`GAP-01`)**: **OPEN / DEFERRED**. No `POST /api/devices/:id/rotate-key` endpoint exists in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L152-L278); operators cannot currently rotate individual ESP32 `x-device-key` credentials without re-registering or manual DB intervention.
