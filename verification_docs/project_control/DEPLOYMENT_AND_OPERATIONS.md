# NeuroLink V1.1 — Deployment & Operations Status

**Target Repository**: `D:\Antigravity\Neurolink_V1.1`  
**Git Baseline**: `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`  
**Notice**: **DEP-6, Azure preparation, and VPS deployment have NOT been started.**

---

## Mandatory Program Status Block

- `CURRENT_PC_DOCKER_INSTALLATION = NOT REQUIRED`
- `VPS_DOCKER_INSTALLATION = DEFERRED`
- `VPS_DEPLOYMENT = NOT PERFORMED`
- `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`
- `PHYSICAL_HIL = NOT PERFORMED`
- `FIRMWARE_BUILD = DEFERRED`
- `PRODUCTION_READINESS = NOT APPROVED`

---

## 1. Current Deployment Reality

| Deployment Target | Status | Scope & Verified Ground Truth |
| :--- | :--- | :--- |
| **GitHub Pages** ([`deploy-pages.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml)) | **`DEPLOYED` (Landing Showcase ONLY)** | Builds `client/` with `VITE_STATIC_HOST=true` and `VITE_BASE_PATH=/Ktrinh1203/`. Only the public [`LandingPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx) works; login, registration, backend APIs, DB, qEEG, and IoT are disabled/unavailable. |
| **Full-Stack Web + API + DB + qEEG + Node-RED** | **`NOT DEPLOYED`** | Zero Docker images built, zero containers started, no VPS provisioned, no public domain/DNS/ACME TLS configured. Latest live run was isolated `127.0.0.1` loopback in `DEP-4D` (`2026-12-27`) using synthetic simulators. |
| **Android Mobile APK** ([`build-android-apk.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/build-android-apk.yml)) | **Preserved / Deferred** | Excluded from web Docker builds via [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L34); outside web demo scope. |

> [!WARNING]
> **Uncommitted Working Tree (`159` Items)**: `git status --short` has **`33` modified** and **`126` untracked** items on local Windows disk (`git diff --cached` is empty). `Caddyfile`, `docker-compose.yml`, all `Dockerfile`s, `.env.staging.example`, and `DEP-1`..`DEP-5E` fixes are **NOT** in Git `HEAD` (`9ae97f7`). They must be reviewed, secret-scanned, and committed before any VPS `git clone`.

---

## 2. Target VPS Docker Stack Summary (Static Blueprints Only)

All container definitions exist on disk and passed offline Python static validation (`DEP-5B`..`DEP-5E`), but **have never been built or executed by Docker Engine or Caddy**:

| Artifact | Path | Purpose & Key Configuration |
| :--- | :--- | :--- |
| **Edge Reverse Proxy** | [`Caddyfile`](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile) (`198` lines, `6,598` B) | TLS termination, baseline security headers, route-scoped SPA CSP, `35MB` `/api/*` & `1MB` SPA body limits, `flush_interval -1` for SSE/WS, `403` block on `/api/devices/ingest*`, `:2020/healthz`. |
| **Compose Stack** | [`docker-compose.yml`](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) (`329` lines, `11,630` B) | `6` services (`postgres`, `qeeg_service`, `server`, `node_red`, `client`, `proxy`), `3` networks (`proxy_net`, `backend_net internal`, `data_net internal`), `6` named volumes, host ports `80`/`443` on `proxy` only. |
| **Staging Env Template** | [`.env.staging.example`](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example) (`136` lines, `6,891` B) | `53`-variable contract template; `.gitignore` updated (`!.env.staging.example` at [`.gitignore:10`](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L10)) while keeping `.env.staging` & `.env` ignored. |
| **Containerfiles (`DEP-5B` + `DEP-2B`)** | [`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile), [`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile), [`client/nginx.default.conf`](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf), [`qeeg_service/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile), [`node_red/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile), [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore), [`qeeg_service/.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.dockerignore) | Non-root runtime users, `read_only: true` on `client`/`server`/`qeeg_service`/`proxy` (with `tmpfs`), stateless baked `flows.json`/`settings.js` on `node_red`, explicit `VITE_STATIC_HOST=""` in `client/Dockerfile`. |

---

## 3. Environment & Secrets Summary (`53/53` Variables)

**Zero secrets, passwords, private keys, or dev fallback secret literals are stored in this document.**

- **Contract Parity (`53/53`)**: `53` variables declared in [`.env.staging.example`](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example), `53` interpolated in [`docker-compose.yml`](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml), and `2` (`STAGING_SITE_ADDRESS`, `PROXY_HSTS_MAX_AGE`) interpolated in [`Caddyfile`](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L48-L67).
  - **Fail-Closed Required (`${VAR:?...}`)**: `10` variables (`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `CORS_ORIGINS`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN`, `NODERED_CREDENTIAL_SECRET`).
  - **Optional with Defaults**: `43` variables.
  - **Secret (`8`) vs Non-Secret (`45`)**: `8` secret slots (`POSTGRES_PASSWORD`, `DATABASE_URL`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN`, `NODERED_CREDENTIAL_SECRET`, `NODERED_ADMIN_PASS_HASH`); `45` non-secret configuration keys.
  - **Build-Time (`2`) vs Runtime (`51`)**: `VITE_BASE_PATH` and `VITE_API_BASE_URL` are build args in [`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L13-L14); `51` are runtime variables (`3` DNS-dependent, `12` VPS-specific).
- **Application Fail-Closed Guards**:
  - [`env.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L96-L115) refuses startup in `NODE_ENV=production` if `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, or `NODERED_INGEST_SECRET` equals a development default, or if `QEEG_INTERNAL_TOKEN.trim().length < 16`.
  - [`node_red/settings.js`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L20-L38) refuses startup in `NODE_ENV=production` if `NODERED_CREDENTIAL_SECRET` or `NODERED_INGEST_SECRET` is empty.
  - [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L256) fails closed with `503 QEEG_INTERNAL_TOKEN_UNCONFIGURED` if `QEEG_INTERNAL_TOKEN` is missing.
- **`F-001` Production Constraint**: [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) **blocks `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production`**. Staging/production must keep `STATE_STORE_BACKEND=json` and `STATE_STORE_POSTGRES_OPT_IN=false` until an authorized Phase 5D cutover.
- **HTTPS Requirement for Cookies**: [`auth.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L16) sets `secure: isProduction` on the `pbl4_sid` session cookie (`app.ts:73` sets `trust proxy = 1`). Browser logins in `NODE_ENV=production` **require** HTTPS termination (either public ACME TLS or trusted local CA via Caddy) and matching `CORS_ORIGINS`.

---

## 4. Operational Status Matrix

| Operational Domain | Current Status | Gap / Action Required |
| :--- | :--- | :--- |
| **Domain & DNS** | `NOT PROVISIONED` | No staging/production domain, `A`/`AAAA` records, or ACME `email` configured. |
| **TLS Certificate** | `NOT PROVISIONED` | Public ACME TLS untested; default `STAGING_SITE_ADDRESS=localhost` uses Caddy internal CA (untrusted by browsers without local CA trust). |
| **Hosting VPS** | `NOT PROVISIONED` | No Linux VPS allocated; `VPS_DOCKER_INSTALLATION = DEFERRED`, `VPS_DEPLOYMENT = NOT PERFORMED`. |
| **Docker Validation** | `NOT PERFORMED` | `docker compose config`, `docker build`, `caddy validate`, `nginx -t`, `hadolint`, `Trivy`, and `@sha256` digest pinning not yet executed. |
| **Backups / Off-Host / PITR** | `NOT CONFIGURED` *(Production Blocker)* | Local `DEP-5E` runbook defines manual `pg_dump -Fc` & `tar.gz` commands only; **automated off-host encrypted backup, WAL archiving / PITR, and restore drills do not exist**. |
| **Monitoring & Alerting** | `MINIMAL / NO ALERTING` | Structured JSON logs to stdout + `/api/health/live` & `/api/health/ready` exist; zero external uptime monitoring, metrics stack, or alert routing. |
| **CI / CD** | `PARTIAL (Remote CI Not Executed)` | [`deploy-pages.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml) deploys landing page only; [`ci-quality-gates.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) is untracked locally (`REMOTE CI RUN = NOT EXECUTED`). |
| **Secret Rotation & `GAP-01`** | `PARTIAL / OPEN` | Dual-step rotation documented in `DEP-5E`; `LEDGER_HMAC_SECRET` rotation requires key-versioning design; **`GAP-01` (`POST /api/devices/:id/rotate-key`) is unimplemented**. |

---

## 5. Phase 5 / `DEP-5A..5E` Operational Readiness Links

Instead of duplicating the full VPS runbooks here, refer directly to the canonical `DEP-5` artifacts:

- **Deployment Runbook (VPS Hardening, Docker Install, Explicit `prisma migrate deploy`, Rollback)**: [`PHASE5D_DEP5E_DEPLOYMENT_RUNBOOK.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_DEPLOYMENT_RUNBOOK.md)
- **Backup & Restore Architecture (`pg_dump -Fc`, Volume Archival, Encryption, PITR Blocker)**: [`PHASE5D_DEP5E_BACKUP_AND_RESTORE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_BACKUP_AND_RESTORE.md)
- **VPS Architecture & Linux Portability Audit (including `qeeg_service/app.py:70-75` font defect)**: [`PHASE5D_DEP5E_VPS_ARCHITECTURE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_VPS_ARCHITECTURE.md)
- **Host Requirements (CPU/RAM/Disk, UFW `22/80/443`)**: [`PHASE5D_DEP5E_HOST_REQUIREMENTS.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_HOST_REQUIREMENTS.md)
- **53-Variable Environment & Secret Rotation Policy**: [`PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md)
- **Security Blockers Register (`14` Controls)**: [`PHASE5D_DEP5E_SECURITY_BLOCKERS.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_SECURITY_BLOCKERS.md)
- **Upstream `DEP-5` Gates**: [`DEP-5A`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5a/PHASE5D_DEP5A_FINAL_GATE.md) | [`DEP-5B`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5b/PHASE5D_DEP5B_FINAL_GATE.md) | [`DEP-5C`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5c/PHASE5D_DEP5C_FINAL_GATE.md) | [`DEP-5D`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_FINAL_GATE.md) | [`DEP-5E`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_FINAL_GATE.md)
