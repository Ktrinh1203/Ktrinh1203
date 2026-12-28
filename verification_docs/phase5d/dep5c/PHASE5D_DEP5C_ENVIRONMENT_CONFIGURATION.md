# NeuroLink V1.1 — Phase 5D-DEP-5C Environment Configuration

**Document ID**: `PHASE5D-DEP5C-ENV-CONFIG`  
**Phase**: `5D-DEP-5C` (Environment Variables, F-001 Guard & Secret Hygiene)  
**Primary Artifacts**: [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml)

---

## 1. Complete Environment Variable Inventory (By Service)

All secrets in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) use strict required interpolation (`${VAR:?...}`) so Compose fails closed if any secret or mandatory origin is missing. **Zero real secrets and zero hardcoded development fallback literals are present in `docker-compose.yml` or `.env.staging.example` (`SECRET_HITS=0`).**

### 1.1 `postgres`
| Variable | Compose Interpolation / Value | Requirement | Source Citation |
| :--- | :--- | :--- | :--- |
| `POSTGRES_DB` | `${POSTGRES_DB:?POSTGRES_DB is required}` | Required | [docker-compose.yml#L26](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L26) |
| `POSTGRES_USER` | `${POSTGRES_USER:?POSTGRES_USER is required}` | Required | [docker-compose.yml#L27](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L27) |
| `POSTGRES_PASSWORD` | `${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}` | Required Secret | [docker-compose.yml#L28](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L28) |
| `POSTGRES_INITDB_ARGS` | `"--encoding=UTF8 --locale=C"` | Fixed literal | [docker-compose.yml#L29](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L29) |

### 1.2 `server`
| Variable | Compose Interpolation / Value | Requirement | Source Citation |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `${NODE_ENV:-production}` | Default (`production`) | [server/src/config/env.ts#L28](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L28) |
| `HOST` | `"0.0.0.0"` | Fixed internal bind | [server/src/config/env.ts#L29](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29), [server/Dockerfile#L56](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L56) |
| `PORT` | `"4000"` | Fixed internal port | [server/src/config/env.ts#L30](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L30) |
| `DATABASE_URL` | `${DATABASE_URL:?DATABASE_URL is required}` | Required (`postgres:5432`) | [server/src/config/env.ts#L31](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L31) |
| `STATE_STORE_BACKEND` | `${STATE_STORE_BACKEND:-json}` | Default (`json`, F-001) | [state-store.config.ts#L27-L36](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L27-L36) |
| `STATE_STORE_POSTGRES_OPT_IN` | `${STATE_STORE_POSTGRES_OPT_IN:-false}` | Default (`false`, F-001) | [state-store.config.ts#L38-L50](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L38-L50) |
| `STATE_STORE_SHADOW_LOG_LIMIT` | `${STATE_STORE_SHADOW_LOG_LIMIT:-50}` | Default (`50`) | [state-store.config.ts#L52-L67](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L52-L67) |
| `CORS_ORIGINS` | `${CORS_ORIGINS:?CORS_ORIGINS is required}` | Required | [server/src/config/env.ts#L32-L42](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L32-L42) |
| `WS_REQUIRE_ORIGIN` | `${WS_REQUIRE_ORIGIN:-true}` | Default (`true`) | [server/src/config/env.ts#L50](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L50) |
| `SESSION_TTL_DAYS` | `${SESSION_TTL_DAYS:-7}` | Default (`7`) | [server/src/config/env.ts#L43](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L43) |
| `BCRYPT_ROUNDS` | `${BCRYPT_ROUNDS:-12}` | Default (`12`) | [server/src/config/env.ts#L44](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L44) |
| `UPLOAD_DIR` | `"uploads"` | Fixed relative path | [server/src/config/env.ts#L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L45) |
| `MAX_UPLOAD_MB` | `${MAX_UPLOAD_MB:-5}` | Default (`5`) | [server/src/config/env.ts#L46](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L46) |
| `QEEG_SERVICE_URL` | `"http://qeeg_service:8001"` | Fixed internal DNS | [server/src/config/env.ts#L47](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L47) |
| `QEEG_INTERNAL_TOKEN` | `${QEEG_INTERNAL_TOKEN:?QEEG_INTERNAL_TOKEN is required}` | Required Secret (`>=16` chars in prod) | [server/src/config/env.ts#L48](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L48), [env.ts#L107-L109](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L107-L109) |
| `QEEG_ALLOW_TS_FALLBACK` | `${QEEG_ALLOW_TS_FALLBACK:-false}` | Default (`false`) | [server/src/config/env.ts#L49](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49) |
| `NODERED_URL` | `"http://node_red:1880"` | Fixed internal DNS | [server/src/config/env.ts#L51](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L51) |
| `NODERED_INGEST_SECRET` | `${NODERED_INGEST_SECRET:?NODERED_INGEST_SECRET is required}` | Required Secret (non-default in prod) | [server/src/config/env.ts#L52](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L52), [env.ts#L104-L106](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L104-L106) |
| `LEDGER_HMAC_SECRET` | `${LEDGER_HMAC_SECRET:?LEDGER_HMAC_SECRET is required}` | Required Secret (non-default in prod) | [server/src/config/env.ts#L53](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L53), [env.ts#L98-L100](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L98-L100) |
| `PAYMENT_WEBHOOK_SECRET` | `${PAYMENT_WEBHOOK_SECRET:?PAYMENT_WEBHOOK_SECRET is required}` | Required Secret (non-default in prod) | [server/src/config/env.ts#L54](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L54), [env.ts#L101-L103](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L101-L103) |
| `ENABLE_SANDBOX_PAYMENTS` | `${ENABLE_SANDBOX_PAYMENTS:-false}` | Default (`false`) | [server/src/config/env.ts#L55-L57](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L55-L57) |
| `PAYMENT_ORDER_TTL_SECONDS` | `${PAYMENT_ORDER_TTL_SECONDS:-180}` | Default (`180`) | `payments.service.ts` (outside `env.ts`) |
| `VIETQR_BANK_BIN` / `NAME` / `ACCOUNT_NO` / `ACCOUNT_NAME` / `VND_PER_CREDIT` | `${VIETQR_*:-...}` / `${VND_PER_CREDIT:-1000}` | Non-secret defaults | [server/src/config/env.ts#L58-L62](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L58-L62) |
| `DEVICE_*` (5 timeout/retry vars) | `${DEVICE_*:-...}` | Non-secret defaults | [server/src/config/env.ts#L66-L70](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L66-L70) |

### 1.3 `qeeg_service`
| Variable | Compose Interpolation / Value | Requirement | Source Citation |
| :--- | :--- | :--- | :--- |
| `QEEG_ENV` / `NODE_ENV` | `${QEEG_ENV:-production}` / `${NODE_ENV:-production}` | Default (`production`) | [qeeg_service/app.py#L233-L234](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L233-L234) |
| `QEEG_BIND_HOST` / `QEEG_PORT` | `"0.0.0.0"` / `"8001"` | Fixed internal bind/port | [qeeg_service/Dockerfile#L30-L31](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L30-L31), [app.py#L2747-L2748](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2747-L2748) |
| `QEEG_INTERNAL_TOKEN` | `${QEEG_INTERNAL_TOKEN:?QEEG_INTERNAL_TOKEN is required}` | Required Secret | [qeeg_service/app.py#L250](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L250) |
| `QEEG_ALLOWED_ORIGINS` | `${QEEG_ALLOWED_ORIGINS:-}` | Optional (empty in prod; NOT `QEEG_CORS_ORIGINS`) | [qeeg_service/app.py#L236-L243](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L236-L243) |
| `QEEG_DISABLE_N1_BG` / `QEEG_N1_BUNDLE_PATH` | `${QEEG_DISABLE_N1_BG:-0}` / `${QEEG_N1_BUNDLE_PATH:-}` | Optional | [qeeg_service/app.py#L84](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L84) |
| `QEEG_MAX_UPLOAD_BYTES` / `QEEG_MAX_BODY_BYTES` | `${QEEG_MAX_UPLOAD_BYTES:-5242880}` / `${QEEG_MAX_BODY_BYTES:-2097152}` | Defaults (`5 MiB` / `2 MiB`) | [qeeg_service/app.py#L279-L281](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L279-L281) |
| `PYTHONDONTWRITEBYTECODE` / `PYTHONUNBUFFERED` | `"1"` / `"1"` | Fixed runtime flags | [qeeg_service/Dockerfile#L10-L11](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L10-L11) |

### 1.4 `node_red`
| Variable | Compose Interpolation / Value | Requirement | Source Citation |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `${NODE_ENV:-production}` | Default (`production`) | [node_red/settings.js#L13](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L13) |
| `NODERED_HOST` / `NODERED_PORT` | `"0.0.0.0"` / `"1880"` | Fixed internal override | [node_red/settings.js#L84-L87](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L84-L87) |
| `NEUROLINK_API_URL` / `NEUROLINK_QEEG_URL` | `"http://server:4000"` / `"http://server:4000"` | Fixed internal DNS | [node_red/settings.js#L66-L73](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L66-L73), [flows.json#L464](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L464) |
| `NODERED_INGEST_SECRET` | `${NODERED_INGEST_SECRET:?NODERED_INGEST_SECRET is required}` | Required Secret | [node_red/settings.js#L15](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L15), [settings.js#L25-L31](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L25-L31) |
| `NODERED_CREDENTIAL_SECRET` | `${NODERED_CREDENTIAL_SECRET:?NODERED_CREDENTIAL_SECRET is required}` | Required Secret | [node_red/settings.js#L14](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L14), [settings.js#L22-L31](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L22-L31) |
| `NODERED_ENABLE_ADMIN` / `ADMIN_*` | `${NODERED_ENABLE_ADMIN:-false}` / optional empty | Disabled by default | [node_red/settings.js#L16-L40](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L16-L40) |
| `NODERED_CORS_ORIGIN` / `HTTP_TIMEOUT_MS` / `LOG_LEVEL` / `HEARTBEAT_TTL_MS` / `TTL_SWEEP_MS` / `COMMAND_TIMEOUT_MS` | `${NODERED_*:-...}` | Non-secret defaults | [node_red/settings.js#L74-L193](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L74-L193) |
| `NODERED_DEVICE_AUTH_REQUIRED` | `"true"` | Pinned `true` | [node_red/settings.js#L77](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L77) |

### 1.5 `client` (Build Args)
| Build Arg | Compose Interpolation / Value | Requirement | Source Citation |
| :--- | :--- | :--- | :--- |
| `VITE_BASE_PATH` | `${VITE_BASE_PATH:-/}` | Default (`/`) | [client/Dockerfile#L13](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L13) |
| `VITE_API_BASE_URL` | `${VITE_API_BASE_URL:-/api}` | Default (`/api`) | [client/Dockerfile#L14](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L14) |
| `VITE_STATIC_HOST` | `""` | Fixed empty (benign unused build-arg warning; `ENV` in Dockerfile forces `""`) | [client/Dockerfile#L17](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L17) |

---

## 2. Explicit `F-001` State-Store Guard Analysis

[server/src/modules/state-store/state-store.config.ts#L72-L94](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L94) enforces the Phase 5C guard (`F-001`) unmodified:

| `NODE_ENV` | `STATE_STORE_BACKEND` | `STATE_STORE_POSTGRES_OPT_IN` | Outcome in `resolveStateStoreConfig()` | Exact Error / Requirement |
| :--- | :--- | :--- | :--- | :--- |
| `production` | unset or `json` | `false` (or `true`) | **ALLOWED** | Defaults to JSON file repositories (`server_state`); zero Phase 5A table check. |
| `production` | `shadow_verify` | `false` / `true` | **ALLOWED** (if DB schema ready) | Requires non-empty `DATABASE_URL` and all 6 `REQUIRED_PHASE5A_TABLES` ([L15-L22](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L15-L22)). |
| `production` | `postgres` | `false` | **BLOCKED** | Throws `POSTGRES_BACKEND_OPT_IN_REQUIRED` ([L74-L76](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L74-L76)). |
| `production` | `postgres` | `true` | **BLOCKED (F-001)** | Throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` ([L79-L81](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L79-L81)). |
| `development` / `test` | `postgres` | `true` | **ALLOWED** (if DB schema ready) | Requires non-empty `DATABASE_URL` and all 6 `REQUIRED_PHASE5A_TABLES`. |

Because staging sets `NODE_ENV=production`, [.env.staging.example#L30-L31](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L30-L31) and [docker-compose.yml#L118-L121](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L118-L121) enforce `STATE_STORE_BACKEND=json` and `STATE_STORE_POSTGRES_OPT_IN=false`. Zero bypass is introduced.

---

## 3. `DATABASE_URL` URI-Safety & Secret Generation Workflow

1. **`DATABASE_URL` Required Separately**: Rather than interpolating `${POSTGRES_PASSWORD}` directly inside `DATABASE_URL` (which breaks URI parsing if passwords contain `@`, `:`, `/`, `?`, `#`, or `%`), Compose requires `${DATABASE_URL:?DATABASE_URL is required}` ([docker-compose.yml#L117](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L117)). Operators MUST match `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`, target internal Docker DNS `postgres:5432`, and percent-encode special characters in `DATABASE_URL`.
2. **Independent Secret Generation**: Every secret (`POSTGRES_PASSWORD`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN`, `NODERED_CREDENTIAL_SECRET`) must be generated distinctly using `openssl rand -hex 32` ([.env.staging.example#L6-L10](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L6-L10)). Never reuse hardcoded development fallback strings (`server/src/config/env.ts#L14-L16`, which throws in production at [env.ts#L96-L115](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L96-L115)) or production secrets across environments.
3. **`.gitignore` & `.dockerignore` Findings**:
   - `git check-ignore` confirms `.env.staging` is properly ignored by [.gitignore#L8](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L8) (`.env.*`).
   - **Important Finding**: [.gitignore#L8-L9](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L8-L9) only exempts `!.env.example`, so `.env.staging.example` currently also matches `.env.*`. Committing `.env.staging.example` in a future authorized commit phase requires either `git add -f .env.staging.example` or adding `!.env.staging.example` to `.gitignore`.
   - [.dockerignore#L13-L15](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L13-L15) excludes `**/.env` and `**/.env.*`, ensuring neither `.env.staging` nor `.env.staging.example` enters Docker build contexts.
4. **TLS & CORS Alignment**:
   - [server/src/modules/auth/auth.routes.ts#L10-L16](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L16) sets `secure: isProduction`; browser authentication requires HTTPS termination in front of `client`/`server`.
   - `qeeg_service` inspects `QEEG_ALLOWED_ORIGINS` ([qeeg_service/app.py#L236](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L236)), not `QEEG_CORS_ORIGINS`, defaulting to `[]` in production when unset.
