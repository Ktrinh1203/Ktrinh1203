# Phase 5D-DEP-5B — Build & Static Validation Evidence

**Phase:** `5D-DEP-5B` (Containerfile & Ignore-Rule Authoring)  
**Evidence Source:** `dep5b_validation.json` & live disk verification  
**Static Validation Status:** `PASS` (all executed local static checks returned exit `0`)  
**Docker / Runtime Status:** `NOT EXECUTED` (Docker CLI / Engine unavailable on workstation)

---

## 1. Executed Local Static Validations

| Check / Command | Working Directory | Exit Code | Scope & Measured Output | Caveats / Conditions |
| :--- | :--- | :--- | :--- | :--- |
| `npm.cmd ci --dry-run --no-audit --no-fund` | `D:\Antigravity\Neurolink_V1.1` | `0` | Verified [`package-lock.json`](file:///D:/Antigravity/Neurolink_V1.1/package-lock.json) (`214008` bytes) consistency (`up to date in 5s`). | Dry-run against host workspace; does not execute inside Linux container. |
| `npx.cmd prisma validate` | `D:\Antigravity\Neurolink_V1.1\server` | `0` | Validated [`server/prisma/schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1-L1279) (`9` migrations present). | Emitted Prisma deprecation warning on `package.json#prisma` (Prisma 7 notice) and loaded local `.env` on host. |
| `npm.cmd run typecheck -w server` | `D:\Antigravity\Neurolink_V1.1` | `0` | Ran `tsc --noEmit` across server workspace without errors. | Host Node/TypeScript check prior to container build. |
| `npm.cmd run build -w server` | `D:\Antigravity\Neurolink_V1.1` | `0` | Ran `tsc -p tsconfig.build.json` producing `server/dist`. | Host build check; `prisma generate` + build inside Linux container not yet run. |
| `npm.cmd run build -w client` | `D:\Antigravity\Neurolink_V1.1` | `0` | Ran `tsc -b && vite build` (`built in 1.91s`), emitting `31` files in `client/dist/`. | Host Vite build; container `ARG` build inside Linux container not yet run. |
| `.venv\Scripts\python.exe -m py_compile app.py` | `D:\Antigravity\Neurolink_V1.1\qeeg_service` | `0` | Bytecode syntax validation of [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1-L2749). | Host `.venv` uses Python `3.15.2`, whereas container targets `python:3.12-slim-bookworm`. |

---

## 2. Artifact, Context, & Static Security Scans

| Verification Suite | Target Scope | Measured Result | Details & Findings |
| :--- | :--- | :--- | :--- |
| `client/dist/` Bundle Leak Scan | `31` built files in `client/dist/` | `0` hits (`total_hits: 0`) | Scanned across 7 patterns (`hardcoded_4000`, `hardcoded_1880`, `device_id_nl_holter`, `new_websocket`, `secret_dev_nodered`, `secret_dev_ledger`, `secret_dev_webhook`) — `0` matches in all categories. |
| `.joblib` Model Compatibility Check | [`stroke_3class_production_model.joblib`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/models/stroke_3class_production_model.joblib) (`7591` bytes) | `loaded: true`, `pin_matches_joblib: true` | Internal pickled estimators (`RobustScaler`, `LogisticRegression`) record `_sklearn_version = ["1.8.0"]`, matching `scikit-learn==1.8.0` in [`requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L14). Local `.venv` (`1.9.1`) raised `InconsistentVersionWarning` when inspecting, confirming the `1.8.0` pin necessity. |
| Root `.dockerignore` Safety & Recursive Context Audit | `199` required build inputs + full repo tree (`server/storage/*`, `server/uploads*`, `server/data`, `verification_docs`, nested `backups`/`*.dump`/`*.sqlite*`) | `199 / 199` required included; `0` leaked files (`leaked_count: 0`) | Verified `22 / 22` baseline items plus all `199` files across `package.json`, `package-lock.json`, `server/prisma/**` (`9` migrations), `server/src/**`, `client/src/**`, `client/public/**` (including `landing/story/*.jpg` and `*.png`), and `qeeg_service/static/index.html` remain unignored (`ignored: false`). Recursive Docker `patternmatcher` simulation confirmed `0` remaining files from `server/storage/backups` (`59` files), `server/storage/state` (`2` files), `server/storage/verification_docs` (`401` files), `server/uploads-test` (`130` files), `server/uploads` (`60` files), `server/data` (`2207` files), `verification_docs` (`92` files), and nested `**/*.dump`, `**/*.sqlite*`, `**/backups`, `**/.env*`. |
| qEEG `.dockerignore` Safety Audit | `11` required runtime paths | `11 / 11` present & unignored (`all_present_and_unignored: true`) | Verified `app.py`, `requirements.txt`, `src/*.py` (5 files), `models/stroke_3class_production_model.joblib`, `results/hospital_grade_n1_benchmark_results.json`, `sample_data/ads1299_500hz_sample.csv`, and `static/index.html` all have `exists: true`, `ignored: false`. |
| Dockerfile Static Instruction Check | 3 owned Dockerfiles + read-only [`node_red/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) | `4 / 4` `ok: true` | `server/Dockerfile` (`16` `COPY` checks), `client/Dockerfile` (`6` `COPY` checks), `qeeg_service/Dockerfile` (`7` `COPY` checks), `node_red/Dockerfile` (`2` `COPY` checks): all `exists: true`, `ignored: false`, `is_non_root: true`, `has_workstation_header: true`, `0` secret/reload/migrate violations. |
| Nginx Config Structural Validation | [`client/nginx.default.conf`](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L1-L29) | `ok: true` | `brace_balance: 0`, `min_depth: 0`, `hardcoded_urls: []`, `has_listen_8080: true`, `has_spa_fallback: true`, `has_healthz: true`, `has_server_tokens_off: true`. |
| Git Hygiene & Host Isolation | Repo working tree & host processes | Clean | `git_diff_cached_empty: true`, `f001_untouched: true`, `schema_prisma_untouched: true`, `PG_PROC: 0`, `LISTEN_COUNT: 0`. |

---

## 3. Explicitly NOT EXECUTED Checks (Pending Docker-Enabled Host / CI)

| Check / Tool | Execution Status | Reason & Impact | Required Follow-Up Phase |
| :--- | :--- | :--- | :--- |
| `docker build` (`server`, `client`, `qeeg_service`, `node_red`) | `NOT EXECUTED` | Docker CLI and Docker Engine are unavailable on this Windows workstation. | Run in Docker-enabled CI/staging runner prior to `DEP-5C` cutover. |
| `hadolint` | `NOT EXECUTED` | Containerfile linter not available/executed locally. | Run `hadolint` against all 4 Dockerfiles in CI. |
| `nginx -t` | `NOT EXECUTED` | Native Nginx binary unavailable on host; only structural brace/directive checks ran. | Run `nginx -t` inside `nginxinc/nginx-unprivileged:1.27-alpine` container. |
| `trivy` / Container CVE Scan | `NOT EXECUTED` | No built OCI images exist to scan; base tags are not digest-pinned yet. | Pin base image digests and execute Trivy vulnerability scan in CI. |
| Container Startup & `HEALTHCHECK` Runtime Tests | `NOT EXECUTED` | No containers started (`PG_PROC=0`, `LISTEN_COUNT=0`). Verify `/api/health/live`, `/healthz`, `/api/health`, `/clinical-workstation`, `scikit-learn==1.8.0` load, and Linux PDF fonts. | Execute in isolated staging rehearsal after image builds succeed. |
| `docker-compose` / `docker compose config` | `NOT EXECUTED` | No `docker-compose.yml` or Compose manifest was created in `DEP-5B` (explicitly gated). | Deferred to `DEP-5C` after user approval. |
