# Phase 5D-DEP-5A — Minimal Actionable Implementation Plan (`DEP-5B` to `DEP-6`)

**Phase:** `5D-DEP-5A` (Docker & Staging Preflight — Plan Only)  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | `git diff --cached` empty | `statusShortCount = 149`  
**F-001 Guardrail Status:** INTACT ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88))

> [!WARNING]
> This plan is **documentation only**. Do **NOT** execute `DEP-5B` or create Dockerfiles/Compose files until explicit user approval is granted.

---

## Phase Overview

| Sub-Phase | Objective | Primary Prerequisite |
| :--- | :--- | :--- |
| **`DEP-5B`** | Author container build manifests (`server`, `client`, `qeeg_service`, `.dockerignore`) & fix Linux container incompatibilities | Explicit user approval after `DEP-5A` |
| **`DEP-5C`** | Author Compose orchestration, private networks, named volumes, env templates, and `Caddy`/`Nginx` reverse proxy config | `DEP-5B` manifests completed |
| **`DEP-5D`** | Install/verify Docker Engine on host (or CI runner) and execute full container build + staging smoke/integration verification | Docker Engine + Docker Compose v2 available |
| **`DEP-5E`** | Staging hardening: non-root volume ownership, DB backup/restore drill, log limits, `devices.service.ts#L1203` redaction, qEEG font fix | `DEP-5D` smoke suite green |
| **`DEP-6`** | Production cutover gate: real domain TLS, secret manager injection, `F-001` Phase 5C resolution/sign-off, final adversarial audit | `DEP-5E` verified & explicit production go-live sign-off |

---

## 1. `DEP-5B` — Container Build Manifests & Runtime Fixes

### 1.1 Exact Files to Create / Modify
- `CREATE (currently MISSING)`: `.dockerignore` (exclude `.git`, `node_modules`, `**/node_modules`, `**/.venv`, `server/data/db`, `server/.env`, `storage/`, `verification_docs/`).
- `CREATE (currently MISSING)`: `server/Dockerfile` (`node:22-slim` + `openssl`, workspace `npm ci`, `prisma generate`, `tsc` build, copy `qeeg_service/static/index.html` for `/clinical-workstation` or update static packaging, pre-create writable `uploads`, `storage/verification_docs`, `storage/state` owned by `node:node`, `USER node`).
- `CREATE (currently MISSING)`: `client/Dockerfile` (multi-stage `node:22-slim` build with `VITE_BASE_PATH=/`, `VITE_API_BASE_URL=/api`, omitting `VITE_STATIC_HOST`, producing `client/dist`).
- `CREATE (currently MISSING)`: `qeeg_service/Dockerfile` (`python:3.12-slim` + `libgomp1`, install pinned [requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L1-L16), non-root `qeeg` user, bind `0.0.0.0:8001`).
- `CREATE (currently MISSING)`: `.nvmrc` (`22`) and optional `engines` field in root `package.json`.
- `MODIFY (optional if Alpine ever targeted)`: [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L5-L7) (`binaryTargets` — not required if `server/Dockerfile` uses `node:22-slim` + `openssl`).

### 1.2 Dependencies, Prerequisites & Risks
- **Dependencies:** `DEP-5A` approved.
- **Prerequisites:** Keep `F-001` untouched ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88)); keep [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) intact (override `NODERED_HOST=0.0.0.0` at Compose runtime).
- **Risks:** Workspace hoisting in `npm ci` at repo root vs. `server/`; `qeeg_service/static/index.html` drift if copied into `server` image; Prisma `prisma generate` failing without dummy `DATABASE_URL` during build.

### 1.3 Validation Commands & Acceptance Criteria
- **Commands (once Docker is available):**
  - `docker build -f server/Dockerfile -t neurolink-server:dep5b .`
  - `docker build -f client/Dockerfile -t neurolink-client:dep5b .`
  - `docker build -f qeeg_service/Dockerfile -t neurolink-qeeg:dep5b ./qeeg_service`
  - `docker build -f node_red/Dockerfile -t neurolink-nodered:dep5b ./node_red`
- **Acceptance Criteria:** All 4 images build with exit code `0`, run as non-root (`id -u != 0`), and `python -c "import joblib, sklearn; print(sklearn.__version__)"` inside `neurolink-qeeg:dep5b` reports `1.8.0` loading `stroke_3class_production_model.joblib` with zero version warnings.
- **Rollback Approach:** Remove added Dockerfiles/`.dockerignore` via `git checkout` / delete untracked files; zero application logic changed.

---

## 2. `DEP-5C` — Compose Orchestration & Reverse Proxy Configuration

### 2.1 Exact Files to Create / Modify
- `CREATE (currently MISSING)`: `compose.yml` defining:
  - Services: `proxy` (`caddy:2-alpine` or `nginx:1.27-alpine`), `server`, `qeeg`, `nodered`, `postgres` (`postgres:16-alpine`).
  - Networks: `edge_public` (`proxy`, `server`) and `app_internal` (`internal: true` for `server`, `qeeg`, `nodered`, `postgres`).
  - Volumes: `pgdata`, `uploads_data`, `verification_docs_data`, `state_store_data`.
  - Healthchecks & `depends_on: condition: service_healthy` (`postgres` -> `server` migrate/start; `qeeg` `/api/health`; `nodered` `/gateway/status`; `server` `/api/health/ready`).
- `CREATE (currently MISSING)`: `deploy/Caddyfile` (or `deploy/nginx.conf`) serving `client/dist` with SPA fallback, proxying `/api/*`, `/uploads/*`, `/clinical-workstation`, `/api/realtime/stream` (`flush_interval -1` / `proxy_buffering off`), and `/ws/hardware` (WebSocket upgrade) to `server:4000`, with TLS termination.
- `CREATE (currently MISSING)`: `deploy/.env.staging.example` (names only: `HOST=0.0.0.0`, `QEEG_BIND_HOST=0.0.0.0`, `NODERED_HOST=0.0.0.0`, `QEEG_SERVICE_URL=http://qeeg:8001`, `NODERED_URL=http://nodered:1880`, `NEUROLINK_API_URL=http://server:4000`, `WS_REQUIRE_ORIGIN=false`, placeholder secret keys, `STATE_STORE_BACKEND` unset or `json`).

### 2.2 Dependencies, Prerequisites & Risks
- **Dependencies:** `DEP-5B` images defined.
- **Prerequisites:** Ensure zero host ports are mapped for `5432`, `8001`, `1880`, `4000`. Ensure `STATE_STORE_BACKEND` is NOT set to `postgres` in `NODE_ENV=production` (`DEP5A-B2`).
- **Risks:** Browser rejecting `secure` cookies if TLS is not terminated at `proxy` (`DEP5A-B6`); SSE buffering breaking real-time alerts if `proxy_buffering` is left on; `Caddyfile` / `nginx.conf` body limit rejecting 30MB multi-file verification uploads.

### 2.3 Validation Commands & Acceptance Criteria
- **Commands:** `docker compose --env-file deploy/.env.staging config --quiet` and `caddy validate --config deploy/Caddyfile` (or `nginx -t`).
- **Acceptance Criteria:** Compose configuration parses cleanly with zero port exposures for internal services, explicit `internal: true` network isolation, and valid TLS/SSE/WS proxy syntax.
- **Rollback Approach:** `docker compose down` (preserving named volumes unless explicitly purged) and remove `compose.yml` / `deploy/`.

---

## 3. `DEP-5D` — Isolated Staging Build & Runtime Verification

### 3.1 Exact Files to Create / Modify
- `CREATE (currently MISSING)`: `scripts/staging-smoke.ps1` (or `.sh`) to exercise staging endpoints without mutating production data.
- *(No source code changes unless runtime testing exposes a defect.)*

### 3.2 Dependencies, Prerequisites & Risks
- **Dependencies:** `DEP-5B` + `DEP-5C`.
- **Prerequisites:** Docker Desktop / Docker Engine + Compose v2 installed on Windows WSL2 host (resolving `DEP5A-B1`). Isolated staging `.env.staging` populated with generated >=32-byte staging secrets.
- **Risks:** Non-root UID mismatch on mounted volumes causing `EACCES` on `storage/verification_docs` or `uploads`; Prisma `migrate deploy` race if `server` starts before `postgres` readiness; `F-001` crash if `.env.staging` accidentally sets `STATE_STORE_BACKEND=postgres`.

### 3.3 Validation Commands & Acceptance Criteria
- **Commands:**
  - `docker compose --env-file deploy/.env.staging up -d --build`
  - `docker compose exec server npx prisma migrate deploy --schema=prisma/schema.prisma`
  - `docker compose ps` (all 5 services `healthy`)
  - Verify `curl -k https://localhost/api/health/ready` returns `200 {"status":"ok","db":"ok"}`
  - Verify `http://localhost:5432`, `:8001`, `:1880`, `:4000` are **unreachable** from host.
  - Smoke test: register/login -> verify `Set-Cookie` has `HttpOnly; Secure; SameSite=Lax` -> CSRF mutation -> verification upload -> `/api/realtime/stream` SSE event -> `/api/qeeg` inference -> `/ws/hardware` upgrade with `x-device-key`.
- **Acceptance Criteria:** 100% healthy services, zero `InconsistentVersionWarning` in `qeeg` logs, zero `EACCES` volume errors, passing end-to-end smoke checks.
- **Rollback Approach:** `docker compose --env-file deploy/.env.staging down -v` for clean teardown; host database remains untouched (`PG_PROC=0`).

---

## 4. `DEP-5E` — Staging Hardening, Backup Drill & App-Level Fixes

### 4.1 Exact Files to Create / Modify
- `MODIFY`: [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L68-L77) (bundle/install a Unicode font such as `fonts-dejavu-core` or `NotoSans` in `qeeg_service/Dockerfile` and register it on Linux so Vietnamese PDF export does not degrade to `Helvetica`).
- `MODIFY`: [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1201-L1205) (stop echoing internal `env.NODERED_URL` in public `/api/devices` gateway metadata).
- `MODIFY`: [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43) (support env-configurable `WORKSTATION_HTML_PATH` or cleanly decouple `/clinical-workstation` static serving).
- `CREATE (currently MISSING)`: `docs/STAGING_RUNBOOK.md` and `scripts/backup-staging.sh` (pg_dump + `storage/` volume archive + restore verification).

### 4.2 Dependencies, Prerequisites & Risks
- **Dependencies:** `DEP-5D` green staging stack.
- **Prerequisites:** Unit/integration test suite (`npm test -w server`, `npm test -w client`) must stay green after modifying `devices.service.ts` or `app.ts`.
- **Risks:** Changing `gateway.nodeRedUrl` response shape could break a client UI expectation if any frontend component reads it (verify via grep before editing).

### 4.3 Validation Commands & Acceptance Criteria
- **Commands:** `npm test -w server`, `npm test -w client`, `docker compose exec postgres pg_dump ...` + restore into scratch DB, Vietnamese PDF export check (`pdffonts` or text extraction).
- **Acceptance Criteria:** Zero internal hostnames leaked in API responses, Vietnamese glyphs render cleanly in Linux PDF export, backup/restore verified end-to-end, log rotation (`max-size`/`max-file`) configured in Compose.
- **Rollback Approach:** Revert targeted diffs via `git checkout -- <file>` and rebuild affected container image.

---

## 5. `DEP-6` — Production Cutover Gate & Go-Live Prerequisites

### 5.1 Exact Files to Create / Modify
- `CREATE (currently MISSING)`: `compose.prod.yml` (override removing local dev mounts, enforcing resource limits, log drivers, `restart: unless-stopped`, immutable image digests).
- `MODIFY (separate Phase 5C/6 decision — OUT OF SCOPE for DEP-5A)`: [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) **only** if Phase 5C Postgres state-store parity sign-off is completed separately; otherwise production runs on `json` state-store with backed-up persistent volume.

### 5.2 Dependencies, Prerequisites & Risks
- **Dependencies:** `DEP-5E` complete and signed off.
- **Prerequisites:**
  - Verified domain DNS + valid public TLS certificate (ACME / CA).
  - External secret management (no plaintext `.env` committed; rotated `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `NODERED_CREDENTIAL_SECRET`, `QEEG_INTERNAL_TOKEN`).
  - Automated off-host PostgreSQL + `storage/` encrypted backups and tested restore SLA.
  - Explicit resolution or acceptance of `F-001` (`json` vs. Postgres state-store) and Redis-backed rate-limiter/SSE strategy if horizontal scaling (`>1` `server` replica) is required.
- **Risks:** Single-instance in-memory `rateLimit` ([rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L11-L44)) and `InMemoryRealtimeBus` ([realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L33)) cannot scale horizontally across multiple `server` replicas without Redis.

### 5.3 Validation Commands & Acceptance Criteria
- **Commands:** Full CI quality gates (`typecheck`, `build`, `test`), production config dry-run, external TLS/SSL Labs or `curl -I` header audit, and mandatory `adversarial-review-gate` pass.
- **Acceptance Criteria:** Zero `CRITICAL`/`HIGH` open findings, verified DR restore, single `server` replica constraint documented (or Redis adapter added), and formal user go-live approval.
- **Rollback Approach:** Keep blue/green or previous tagged immutable image digests + pre-cutover `pg_dump` snapshot for immediate image rollback (`docker compose up -d` on prior digest).
