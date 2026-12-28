# NeuroLink V1.1 — Phase 5D-DEP-5C Static Validation Report

**Document ID**: `PHASE5D-DEP5C-STATIC-VAL`  
**Phase**: `5D-DEP-5C` (Offline Static Verification & Scope Boundaries)  
**Evidence Sources**: `dep5c_preflight.json`, `dep5c_validation.json`, `backup_manifest.json`

---

## 1. Executed Offline Checks (`validate_dep5c.py`)

All counts below are copied verbatim from `dep5c_validation.json` after writing [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) (`26d56239451c9ce12088a751e66f10205379c9636845db19f760b3e3d2c10b67`, `10471` bytes, `288` lines) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example) (`6045dc9d4f82ddbc48df103486c9581f1d6baf8b2fea0461a1a94594e49d58b5`, `5537` bytes, `114` lines).

| Check Category | Exact Metric / Result | Findings |
| :--- | :--- | :--- |
| **YAML Hygiene & Syntax** | `YAML_HYGIENE_ISSUES=0`, `YAML_SYNTAX_ERRORS=0`, `duplicate_keys=[]` | Clean indentation, zero tabs, valid key/sequence structure, no obsolete `version:` key (`has_obsolete_version_key=false`). |
| **Interpolation Syntax** | `INTERPOLATION_ISSUES=0` | All `${VAR:?...}`, `${VAR:-...}`, and `$$` shell escapes in `postgres` healthcheck are syntactically valid. |
| **Compose Spec Structure** | Top-level keys: `name`, `networks`, `services`, `volumes`, `x-logging`; Services: `client`, `node_red`, `postgres`, `qeeg_service`, `server` (`services_missing=[]`) | All 5 target services declared under standard Compose Spec keys. |
| **DAG Topological Sort** | `CYCLES=0`, `DEPENDS_ON_ISSUES=0` | Order: `postgres`, `qeeg_service`, `client`, `server`, `node_red`. |
| **Network Isolation** | `NETWORK_VIOLATIONS=0` | `proxy_net`, `backend_net (internal: true)`, `data_net (internal: true)` verified per membership policy. |
| **Port Exposure** | `PORT_BINDINGS=0`, `EXPOSE_MISMATCHES=0` | Zero host `ports:`; internal `expose:` matches `5432`, `8001`, `4000`, `1880`, `8080`. |
| **Volume & Bind Mount Audit** | `HOST_BIND_MOUNTS=0`, `UNDECLARED_VOLUMES=0`, `NODERED_SHADOWING=false` | 4 named volumes (`postgres_data`, `server_uploads`, `server_state`, `server_verification_docs`); `/data/node_red` unmounted. |
| **Build Context & Dockerfile Ref Audit** | `BUILD_ISSUES=0` | Verified contexts and Dockerfiles exist on disk (`./qeeg_service`, `.` + `server/Dockerfile`, `./node_red`, `.` + `client/Dockerfile`). |
| **Env Key Cross-Check** | `UNKNOWN_ENV_KEYS=0` | Every env var in `docker-compose.yml` cross-checked against `env.ts`, `state-store.config.ts`, `payments.service.ts`, `app.py`, `settings.js`, and `client/Dockerfile`. |
| **Secret & Default Scan** | `SECRET_HITS=0` | Zero hardcoded development fallback secrets or real credentials in `docker-compose.yml` or `.env.staging.example`. |
| **Healthcheck & Migration Audit** | `postgres=true`, `qeeg_service=true`, `server=true`, `node_red=true`, `client=true`, `zero_auto_prisma_migrate=true`, `zero_uvicorn_reload=true` | All 5 services define valid non-leaking healthchecks; zero auto-migrations or dev reload flags. |
| **Security Posture Audit** | `SECURITY_ISSUES=0` | `cap_drop: [ALL]`, `no-new-privileges:true`, non-root users, bounded `json-file` logging verified. |
| **Protected Files Integrity** | `PROTECTED_MISMATCHES=0` | 11/11 protected files unchanged against `dep5c_preflight.json` and external backup (`11/11`). |
| **Workstation Guardrails** | `PG_PROC=0`, `LISTEN_5432=0`, `caddyfile_absent=true`, `git_diff_cached_empty=true`, `dockerignore_excludes_env_dot_star=true` | No local Postgres started, no `Caddyfile` created, nothing staged in Git index. |

---

## 2. Explicit `NOT EXECUTED` Verification Matrix

Because Docker CLI, Docker Engine, `yamllint`, `pyyaml`/`js-yaml`, `hadolint`, and `trivy` are unavailable on this workstation (`dep5c_preflight.json`), the following checks were **NOT EXECUTED** and must run on a Docker-enabled host or CI runner:

| Check / Test | Status | Reason Not Executed | Required Target Phase / Action |
| :--- | :--- | :--- | :--- |
| **`docker compose --env-file .env.staging.example config`** | `NOT EXECUTED` | Docker CLI / Compose v2 unavailable | Run on Docker-enabled host / CI |
| **`yamllint` / `pyyaml` / `js-yaml` standard YAML parser** | `NOT EXECUTED` | Standard parser binaries/packages unavailable | Run standard YAML validation in CI |
| **`hadolint` Dockerfile lint** | `NOT EXECUTED` | `hadolint` binary unavailable | Run against all 4 Dockerfiles in CI |
| **`docker build` (4 service images)** | `NOT EXECUTED` | Docker Engine unavailable | Build `qeeg_service`, `server`, `node_red`, `client` on Docker host |
| **`client` `read_only` + `tmpfs` Nginx runtime smoke test** | `NOT EXECUTED` | Docker Engine unavailable | Verify Nginx starts cleanly as UID `101` with `/tmp`, `/var/cache/nginx`, `/var/run` `tmpfs` |
| **`postgres` `cap_add` runtime boot test** | `NOT EXECUTED` | Docker Engine unavailable | Verify `initdb` & `pg_isready` succeed with 5 minimal caps + `no-new-privileges:true` |
| **`node_red` runtime startup & `/gateway/status` probe** | `NOT EXECUTED` | Docker Engine unavailable | Verify `.config.runtime.json` writes, `NODERED_HOST=0.0.0.0`, and `node -e` healthcheck |
| **Trivy / Container CVE vulnerability scan** | `NOT EXECUTED` | Trivy unavailable / no built images | Scan built images before staging promotion |
| **Reverse proxy TLS termination (`Caddyfile`)** | `NOT EXECUTED` | Intentionally deferred from Phase 5D-DEP-5C | Implement & test in a future authorized phase |

---

## 3. Minor Observations & Non-Blocking Notes

1. **Benign `VITE_STATIC_HOST` Build-Arg Warning (`client/Dockerfile`)**: [docker-compose.yml#L248](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L248) passes `VITE_STATIC_HOST: ""`, whereas [client/Dockerfile#L17](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L17) locks `ENV VITE_STATIC_HOST=""` without a matching `ARG`. Docker BuildKit may emit an unused build-arg notice; static-demo mode remains safely disabled.
2. **`.gitignore` Matches `.env.staging.example`**: Confirmed via `git check-ignore`: both `.env.staging` (`true`) and `.env.staging.example` (`true`) match `.env.*` in [.gitignore#L8](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L8). When committing in a later authorized phase, use `git add -f .env.staging.example` or add `!.env.staging.example` to `.gitignore`.
3. **Unpinned Base Tags**: `postgres:16-bookworm` and DEP-5B Dockerfile base images remain tag-pinned rather than `@sha256` digest-pinned until CI hardening.
