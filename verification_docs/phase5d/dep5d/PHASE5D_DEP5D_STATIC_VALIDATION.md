# NeuroLink V1.1 — Phase 5D-DEP-5D Static Validation & Regression Results

**Document ID**: `PHASE5D-DEP5D-STATIC-VALIDATION`  
**Phase**: `5D-DEP-5D` (Reverse Proxy, TLS Termination & Edge Security Hardening)  
**Validation Scope**: Offline static checks, TypeScript typechecks, Vitest unit/integration suites, baseline SHA-256 integrity, and host safety checks.

---

## 1. Executed Checks & Observed Results

All checks listed below were executed directly against disk artifacts after Wave 2 edits (`Caddyfile`, `docker-compose.yml`, `.env.staging.example`):

| # | Check / Command | Scope | Result | Exact Observed Metrics |
| :---: | :--- | :--- | :---: | :--- |
| **1** | **Caddyfile Structural Validator** (`validate_dep5d.py` -> `dep5d_validation.json`) | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile) (`6,598` bytes, `198` lines) | **PASS** | `brace_balance=0`, `min_brace_depth=0`, `unclosed_quote=false`, `unknown_directives=[]`, `sites=["http://:2020", "{$STAGING_SITE_ADDRESS:localhost}"]`, `admin_off=true`, `active_hardcoded_email=false`, `bind_loopback=true`, `healthz_200=true`, `route_ordering_ok=true`, `sse.flush_interval="-1"`, `ws.flush_interval="-1"`, `api_max_body="35MB"`, `spa_max_body="1MB"`, `hsts_has_preload=false`, `csp_spa_only=true`, `redacted_log_fields_count=13`, `has_query_token_rewrite=false`, `has_secret_literal=false`. |
| **2** | **Compose & Staging Env Offline Validator** (`validate_dep5d.py` -> `dep5d_validation.json`) | [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) (`11,630` bytes, `329` lines) & [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example) (`6,891` bytes, `136` lines) | **PASS** | `yaml_errors=[]`, `services=6` (`postgres`, `qeeg_service`, `server`, `node_red`, `client`, `proxy`), `dag_cycles=0`, `only_proxy_has_ports=true`, `network_isolation_ok=true`, `only_caddyfile_ro_bind_mount=true`, `f001_intact=true`, `ws_require_origin_env="false"`, `cors_origins_env="https://localhost"`, `53/53` env parity (`missing_from_env=[]`, `unknown_env_keys_count=0`, `env_duplicate_keys=[]`), `compose_has_dev_secrets=false`, `env_has_dev_secrets=false`. |
| **3** | `npm run typecheck -w server` | Express backend TypeScript | **PASS** | Exit code `0` (`tsc --noEmit`). |
| **4** | `npm run typecheck -w client` | React frontend TypeScript | **PASS** | Exit code `0` (`tsc -b`). |
| **5** | `npx --workspace=server vitest run -c vitest.dep1.config.ts` | [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts) | **PASS** | `1` test file passed, **`16/16` tests passed** (`237ms` tests, `1.32s` total), exit code `0`. |
| **6** | `npx --workspace=client vitest run src/features/eeg/hardwareIntegration.test.ts` | [hardwareIntegration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareIntegration.test.ts) | **PASS** | `1` test file passed, **`12/12` tests passed** (`386ms` tests, `616ms` total), exit code `0`. |
| **7** | **Protected Baseline SHA-256 Verification** | `6` DEP-5B files + `5` protected baseline files | **PASS** | **`11/11` exact matches** (`mismatches=[]`), including `state-store.config.ts` (`F-001`), `schema.prisma`, `eeg_datasets.json`, `communities.json`, and `package-lock.json`. |
| **8** | **Backup Manifest & Non-Modified File Integrity** | [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep5d_20261227T190529Z/backup_manifest.json) | **PASS** | `12/12` pre-edit snapshot verified (`icacls_exit=0`, `excludes_env_and_dumps=true`); the **`10/10` non-edited files** in the manifest remain byte-for-byte identical after DEP-5D edits (`docker-compose.yml` and `.env.staging.example` are the only 2 modified manifest files). |
| **9** | **Host Runtime & Git Index Safety** | Host OS & Git index | **PASS** | `PG_PROC=0` (no `postgres` process running), `LISTEN_5432=0` (port `5432` not listening), `git diff --cached --stat` = `empty`. |

---

## 2. Explicit `NOT EXECUTED` Verification Matrix

The following checks could **not** run on this workstation because `docker`, `caddy`, `yamllint`, and `hadolint` binaries are absent (`MISSING` in preflight and `dep5d_validation.json`). **No runtime or CLI pass is claimed for any item below:**

| Check / Tool | Status | Blocking Reason | Required Target Environment |
| :--- | :---: | :--- | :--- |
| `caddy validate --config Caddyfile` | **NOT EXECUTED** | `caddy` binary `MISSING` | Authorized host / CI with Caddy v2.9+ or `docker run caddy:2.9-alpine` |
| `caddy adapt --config Caddyfile` | **NOT EXECUTED** | `caddy` binary `MISSING` | Authorized host / CI with Caddy v2.9+ |
| `docker compose --env-file .env.staging config` | **NOT EXECUTED** | `docker` binary `MISSING` | Docker-enabled staging host / CI |
| `yamllint docker-compose.yml` | **NOT EXECUTED** | `yamllint` binary `MISSING` | CI / Linux runner with `yamllint` |
| `hadolint */Dockerfile` | **NOT EXECUTED** | `hadolint` binary `MISSING` | CI / Docker-enabled host |
| `docker compose --env-file .env.staging build` | **NOT EXECUTED** | `docker` binary `MISSING` | Docker-enabled staging host / CI |
| Live Container Runtime / TLS / SSE `/api/realtime/stream` / WS `/ws/hardware` E2E | **NOT EXECUTED** | Docker Engine unavailable | Docker-enabled staging host (post-build smoke test) |
| Trivy Container & Filesystem CVE Scan | **NOT EXECUTED** | Docker / Trivy unavailable | CI / Security scanning host |
