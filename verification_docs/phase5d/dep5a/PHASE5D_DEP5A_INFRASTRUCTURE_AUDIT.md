# Phase 5D-DEP-5A — Infrastructure Audit

**Phase:** `5D-DEP-5A` (Docker & Staging Preflight — Read-Only Audit)  
**Repository:** `D:/Antigravity/Neurolink_V1.1`  
**Git Baseline:** Branch `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | `git diff --cached` empty | `statusShortCount = 149`  
**F-001 Guardrail Status:** INTACT ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88))  
**Host Runtime Safety:** `PG_PROC = 0` | `LISTEN_COUNT = 0` (`:5432`) | `postmaster.pid = False` | `STATE_STORE_BACKEND` unset

---

## 1. Host Container & Runtime Readiness

The current Windows workstation has Node.js, npm, a Python `.venv`, and WSL2 configured, but lacks any container engine or compose orchestrator.

| Component | Observed Host State | Target Container / CI Baseline | Audit Status |
| :--- | :--- | :--- | :--- |
| Docker CLI / Engine | `NOT_FOUND` | Docker Engine / Docker Desktop | **BLOCKER (`DEP5A-B1`)** |
| Docker Compose | `NOT_FOUND` | Docker Compose v2 (`docker compose`) | **BLOCKER (`DEP5A-B1`)** |
| WSL2 Subsystem | Default Distro: `Ubuntu`; Default Version: `2`; WSL1 unsupported | WSL2 backend required for Docker Desktop | READY (WSL2 present) |
| Node.js Runtime | `v24.22.1` (host) | Node `22` ([ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L26-L29); [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L2)) | DRIFT (Host v24 vs CI/Container v22) |
| npm CLI | `11.19.1` | Bundled with `node:22-slim` / `node:22-alpine` | COMPATIBLE (`package-lock.json` present) |
| Python Runtime | `3.15.2` (host `.venv`) | `3.12` ([qeeg_service/.python-version](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.python-version#L1)) | DRIFT (`DEP5A-B8`) |
| `scikit-learn` (qEEG) | `1.9.1` (host `.venv`) | `1.8.0` ([requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L14)) | DRIFT (`InconsistentVersionWarning` on `.joblib`) |

---

## 2. Existing vs. Missing Infrastructure Inventory

### 2.1 Existing Infrastructure Artifacts

| Artifact | Purpose / Observed Configuration | Source Reference |
| :--- | :--- | :--- |
| Node-RED Containerfile | `node:22-alpine`, non-root `nodered`, Node-RED `5.0.12`, no `EXPOSE`, healthcheck on `/gateway/status` | [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) |
| CI Quality Gates | Node 22, `npm ci`, Prisma validate/generate, server & client `typecheck` and `build`, Postgres service tests | [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L1-L60) |
| Pages & Android Workflows | Static GitHub Pages deploy & Android APK build workflows | [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml), [build-android-apk.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/build-android-apk.yml) |
| Server Env Manifests | Local env and documented template variables (23 keys documented in `.env.example`, 10 in `.env`) | [server/.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example) |
| PostgreSQL Local Configs | Local `pg_hba.conf`, `pg_ident.conf`, `postgresql.auto.conf`, `postgresql.conf` under `server/data/db/` | [pg_hba.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/pg_hba.conf), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf) |
| Root Lockfile | Workspace `package-lock.json` for deterministic `npm ci` | [package-lock.json](file:///D:/Antigravity/Neurolink_V1.1/package-lock.json) |

### 2.2 Missing Infrastructure Artifacts (Explicitly `MISSING`)

| Artifact / File | Status | Required For |
| :--- | :--- | :--- |
| Root `Dockerfile` | `MISSING` | Not needed if per-service Dockerfiles are used (prefer per-service) |
| `server/Dockerfile` | `MISSING` | Containerizing Express + Prisma API (`DEP-5B`) |
| `client/Dockerfile` | `MISSING` | Building Vite React SPA & serving static assets (`DEP-5B`) |
| `qeeg_service/Dockerfile` | `MISSING` | Containerizing FastAPI + Python 3.12 + `libgomp1` (`DEP-5B`) |
| `docker-compose.yml` / `compose.yml` | `MISSING` | Multi-service orchestration, private networks, volumes (`DEP-5C`) |
| `.dockerignore` | `MISSING` | Excluding `node_modules`, `.venv`, `.git`, `server/data/db`, `.env` (`DEP-5B`) |
| `Caddyfile` / `nginx.conf` | `MISSING` | Sole external TLS/HTTP/SSE/WSS reverse proxy (`DEP-5C`) |
| `.nvmrc` / `.node-version` / `engines` | `MISSING` | Enforcing Node 22 parity across host & CI (`DEP-5B`) |
| PaaS manifests (`Procfile`, `render.yaml`, `fly.toml`, `vercel.json`, `railway.*`) | `MISSING` | Out of scope for self-hosted Docker Compose staging |

---

## 3. Service Inventory & Dependency Matrix

| Service | Manifest / Entrypoint | Runtime & Key Versions | Default Bind | Target Container Base |
| :--- | :--- | :--- | :--- | :--- |
| `server` (API + WS) | [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L1-L46) | ESM (`"type": "module"`), Express `^5.3.0`, Prisma `^6.19.3` (9 migrations, default `prisma-client-js` generator) | `127.0.0.1:4000` ([env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29-L30)) | `node:22-slim` (glibc + `openssl` for Prisma) |
| `client` (Web SPA) | [client/package.json](file:///D:/Antigravity/Neurolink_V1.1/client/package.json#L1-L31) | React `^19.3.1`, Vite `^8.3.5`, `react-router` `^7.18.4` (`BrowserRouter`) | Build-time `VITE_API_BASE_URL='/api'`, `VITE_BASE_PATH='/'` | Multi-stage `node:22-slim` -> static assets in proxy |
| `qeeg_service` (ML/DSP) | [requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L1-L16) | Python `3.12`, FastAPI `0.115.12`, Uvicorn `0.34.0`, NumPy `2.2.4`, Pandas `2.2.3`, SciPy `1.15.2`, `scikit-learn==1.8.0`, Joblib `1.4.2`, ReportLab `4.3.1` | `127.0.0.1:8001` ([app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2747-L2748)) | `python:3.12-slim` + `libgomp1` (avoid Alpine musl) |
| `node_red` (IoT Gateway) | [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L1-L155) | Node-RED `5.0.12` on `node:22-alpine`, non-root `nodered`, zero contrib nodes | `127.0.0.1:1880` ([settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L84-L87)) | `node:22-alpine` (existing Dockerfile) |
| `postgres` (Database) | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L5-L12) | PostgreSQL 16 (`embedded-postgres` `^16.14.0-beta.17` in devDependencies) | `:5432` | `postgres:16-alpine` (dedicated named volume) |

### 3.1 Prisma & ML Artifact Pinning Notes

- **Prisma Engine Compatibility (`DEP5A-B7`):** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L5-L7) specifies `provider = "prisma-client-js"` with no `binaryTargets`. Running `server` on `node:22-slim` (Debian glibc) with `openssl` installed avoids Alpine `musl` binary mismatches, or `binaryTargets` must be declared explicitly if Alpine is ever chosen.
- **qEEG Joblib Artifact (`DEP5A-B8`):** `stroke_3class_production_model.joblib` (`7591` bytes) was trained on `scikit-learn==1.8.0`. The host `.venv` runs Python `3.15.2` with `scikit-learn==1.9.1`, `numpy==2.5.5`, `pandas==3.1.1`, `scipy==1.18.1`, `joblib==1.6.0`, which causes version-mismatch warnings on load. Containerizing with `python:3.12-slim` and [requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L7-L16) restores exact parity.
- **qEEG PDF Font Path (`DEP5A-B8`):** [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L68-L77) probes `C:/Windows/Fonts/arial.ttf` and `arialbd.ttf`, falling back to `Helvetica` / `Helvetica-Bold` on Linux unless a Unicode TTF font is bundled or registered.

---

## 4. Storage, Volumes, Logging, Lifecycle & Health Endpoints

### 4.1 Persistent Storage & Cross-Service Paths

| Path / Env | Consumer | Behavior & Container Requirement | Source Citation |
| :--- | :--- | :--- | :--- |
| `UPLOAD_DIR` (default `uploads`) | `server` | Public media uploads served at `/uploads`; requires writable named volume | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L117), [upload.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L12-L15) |
| `storage/verification_docs` | `server` | Hardcoded relative to `process.cwd()` (`path.resolve('storage/verification_docs')`); stores private KYC/credential uploads; requires private writable volume | [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L10) |
| `server/storage/state` or `storage/state` | `server` | JSON state-store repository files (`eeg_datasets.json`, `communities.json`); required when `STATE_STORE_BACKEND` is `json` or `shadow_verify` | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L18-L23), [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L29-L34) |
| `../../qeeg_service/static/index.html` | `server` | Cross-service relative path read by `GET /clinical-workstation`; absent in standalone `server` container unless copied into image or proxied | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43) |
| `/var/lib/postgresql/data` | `postgres` | Must use a fresh Docker named volume; never mount host `server/data/db/` into container | [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf) |

### 4.2 Logging, Graceful Shutdown & Health Endpoints

| Service | Health / Readiness Endpoint | Auth Requirement | Logging & Shutdown Behavior | Source Citation |
| :--- | :--- | :--- | :--- | :--- |
| `server` | `GET /api/health/live` | Unauthenticated | Returns `200 { status: 'ok', liveness: true }`; `console.log` with query redaction (`key`, `token`, `secret`, `password`, `sig`, `apiKey`); `SIGINT`/`SIGTERM` 5s drain closing WS, HTTP, Prisma | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L61-L90), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L135), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L74-L123) |
| `server` | `GET /api/health/ready`, `GET /api/health` | Unauthenticated | Probes DB (`2000ms` timeout); returns `503 DB_UNAVAILABLE` when DB unreachable | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L137-L164) |
| `qeeg_service` | `GET /api/health` | Unauthenticated | Minimal `{"status": "ok"}` container liveness without state disclosure; internal APIs require `X-Qeeg-Internal-Token` | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L257), [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2649-L2652) |
| `node_red` | `GET /gateway/status` | `x-nodered-secret` header | `timingSafeEqual` check on `NODERED_INGEST_SECRET`; `HEALTHCHECK` configured in existing Dockerfile | [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L30-L31), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L125-L146) |
