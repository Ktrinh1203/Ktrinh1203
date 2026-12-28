# Phase 5D-DEP-2B — Runtime & Container Packaging Report

> **Document Scope:** Verification of isolated Node-RED v5 (`5.0.12`) runtime launcher, pinned dependency/userDir hygiene, container packaging definition, and workstation cleanup safety for **Phase 5D-DEP-2B**.
> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**

---

## 1. Verified Facts

- **Git Baseline & Backup Integrity:**
  - Repository: `D:\Antigravity\Neurolink_V1.1` on branch `main` at commit `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`, with empty staged index (`git diff --cached` empty) and `117` pre-docs entries in `git status --short` (before adding untracked documentation files under `verification_docs/phase5d/dep2b/`). Zero commits or pushes were executed.
  - Protected pre-change backup snapshot exists at `D:\Antigravity\Neurolink_V1.1_backups_dep2b_20261227T045011Z` (`icacls` restricted) with baseline manifest [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/backup_manifest.json).
- **Zero-Contrib Core Node-RED Package Baseline:**
  - [package.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/package.json#L1-L6) remains unchanged (`sha256: e86727f6965372f0514c9b2d006241644aac49e42349fec5659daa443cc70127`) and declares zero third-party `node-red-contrib-*` palette dependencies.
  - [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) contains `62` nodes across `4` tabs (`0` contrib nodes, `0` disabled nodes, `0` dangling wires), `9` `http request` nodes (all `senderr: false`), `1` `websocket in` (`ws-in-gateway`), `1` `websocket-listener` (`ws-listener-hw` on `/ws/hardware`), `2` `link out` / `2` `link in`, and `4` `catch` nodes.
- **Workstation Runtime Environment:**
  - Node.js executes the isolated launcher (`node --check` exit `0`) and installs `node-red@5.0.12` on demand outside the repository (`<os.tmpdir>/nl-nodered-5.0.12`).
  - Docker CLI/daemon is unavailable on the current workstation (`dockerAvailable: false`), preventing local container builds.
  - PostgreSQL and `STATE_STORE_BACKEND` remain inactive/unset (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`, `STATE_STORE_BACKEND` unset defaulting to `json`), with the `F-001` production guard intact in [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88).

---

## 2. Implemented Changes

- **Isolated Runtime Launcher ([run-isolated-nodered.mjs](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L1-L252)):**
  - Created ESM CLI supporting `--mode <start|health|stop-note>` and optional `--dir <external-temp-dir>` (`L21-L41`, `L231-L247`).
  - Enforces repository boundary isolation via `assertOutsideRepo` (`L43-L50`), rejecting any target directory inside `D:\Antigravity\Neurolink_V1.1`.
  - Enforces fail-closed secrets via `requireEnvSecret` (`L52-L58`), requiring non-empty `NODERED_INGEST_SECRET` (`start` and `health`) and `NODERED_CREDENTIAL_SECRET` (`start`) with zero fallback values.
  - Installs pinned `node-red@5.0.12` (`--no-audit --no-fund --omit=dev --save-exact`) outside the repo (`L68-L110`) and copies [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) and [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) into `<installDir>/userDir` (`L112-L118`).
  - Spawns Node-RED with `--no-telemetry`, loopback defaults (`NODERED_HOST=127.0.0.1`, `NODERED_PORT=1880`, `NODERED_ENABLE_ADMIN=false`), and `SIGINT`/`SIGTERM` signal forwarding (`L60-L66`, `L120-L167`).
  - Implements `--mode health` against `GET http://<host>:<port>/gateway/status` with `x-nodered-secret` and 5s `AbortController` timeout (`L169-L216`), and `--mode stop-note` for deterministic temp directory removal instructions (`L218-L229`).
- **Node-RED Runtime Settings Hardening ([settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L55-L64)):**
  - Added bounded global HTTP request timeout (`L62-L63`): `httpRequestTimeout: Math.min(Math.max(Number(process.env.NODERED_HTTP_TIMEOUT_MS || 5000) || 5000, 500), 30000)`.
  - Preserved DEP-1 loopback binding (`uiHost: '127.0.0.1'`), `httpAdminRoot: false` default, `NODERED_CREDENTIAL_SECRET` fail-closed production check, and timing-safe `httpNodeMiddleware` (`L13-L119`).
- **Container Packaging Definition ([Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35)):**
  - Created non-root container specification based on `node:22-alpine` (`nodered` user/group, `L2-L18`).
  - Pins `node-red@5.0.12` (`--omit=dev --save-exact`, zero contrib nodes, `L16-L17`), copies `settings.js` and `flows.json` read-only (`chmod 0444`, `L21-L23`), sets loopback defaults (`NODERED_HOST=127.0.0.1`, `NODERED_ENABLE_ADMIN=false`, `NODERED_HTTP_TIMEOUT_MS=5000`, `L4-L9`), omits public `EXPOSE` (`L28`), defines a 30s `HEALTHCHECK` probing `/gateway/status` with `NODERED_INGEST_SECRET` (`L30-L31`), and runs with `--no-telemetry` (`L35`).
  - Explicitly annotated at line 1 as `# NOT BUILT OR RUNTIME-TESTED ON WORKSTATION (Docker unavailable)`.
- **Operator Documentation ([README.md](file:///D:/Antigravity/Neurolink_V1.1/node_red/README.md#L1-L79)):**
  - Updated to document the 4-tab flow architecture (`ws-in-gateway` on `/ws/hardware`, `link out`/`link in` fan-out, HTTP status guards, `catch` nodes), Option A isolated launcher commands, `--mode health`, `--mode stop-note`, backup recovery, container packaging caveat, and `NODERED_HTTP_TIMEOUT_MS` environment variable.

---

## 3. Tests Actually Executed

- **Launcher Syntax & CLI Validation (Executed, Passed):**
  - `node --check node_red/scripts/run-isolated-nodered.mjs`: exit `0`.
  - `--help`: exit `0`.
  - `--mode invalid`: exit `1` (unsupported mode rejected).
  - `--mode start` with missing `NODERED_INGEST_SECRET` / `NODERED_CREDENTIAL_SECRET`: exit `1` (fail closed).
  - `--mode health` with missing `NODERED_INGEST_SECRET`: exit `1` (fail closed).
  - `--mode stop-note`: exit `0` (prints cleanup commands for external temp directory).
- **Live Isolated `node-red@5.0.12` Boot 1 & Boot 2 Verification (Executed, Passed):**
  - **Boot Run 1 (valid ephemeral test secrets):** `Started flows`, `0` missing nodes, `0` flow errors, `Admin UI disabled`, `GET /` returned `404`, strictly bound to `127.0.0.1:1880`. Verified `/gateway/status` (`401`/`401`/`200`, zero secret leakage), `POST /device/command`, all 5 defect pipelines (`DEFECT-1` alerts, `DEFECT-5` binary resync/concat/split/NaN rejection, `DEFECT-2` epoch decimation & rate validation, `DEFECT-3` HTTP 400/401/403/500/malformed HTML/error JSON/6500ms `ETIMEDOUT`/`ECONNREFUSED`), and clean log audit (zero secrets or raw CSV headers logged).
  - **Boot Run 2 (empty `NODERED_INGEST_SECRET`):** `GET /` returned `404`, `GET /gateway/status` returned `503`, `POST /device/command` returned `503`, and `wsMsgsCount` remained `0`.
- **Post-Test Workstation Cleanup Audit (Executed, Verified Clean):**
  - Verified against [phase5d_dep2b_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2b_validation.json#L237-L248): `TEMP_DIR_EXISTS=False`, `TEMP_SCRIPT_EXISTS=False`, `TCP_1880_LISTEN=False`, `leftover_nodered_proc=0`, `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`.

---

## 4. Tests Not Executed

- **Container Build & Container Runtime Verification:** `docker build`, container startup, `HEALTHCHECK` execution inside `node:22-alpine`, and read-only `chmod 0444` runtime behavior of [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile) were **not executed** because Docker is unavailable on the workstation.
- **Unified Launcher End-to-End Boot (`start_unified_server.py`):** Live orchestration together with Express `:4000`, FastAPI qEEG `:8001`, PostgreSQL `:5432`, and React client was **not executed** in DEP-2B.
- **PostgreSQL-Backed Suites:** All suites requiring a live PostgreSQL instance were **not executed** per Phase 5D safety constraints (`PG_PROC=0`).

---

## 5. Known Limitations

- **Docker Build Unverified Locally:** [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1) is a static packaging artifact pending validation in a Docker-enabled CI runner or staging host.
- **Isolated Launcher Requires Network Access on First Run:** `--mode start` invokes `npm install node-red@5.0.12` when `<installDir>/node_modules/node-red/red.js` is absent, requiring npm registry access or a pre-populated cache on air-gapped hosts.
- **Container Startup Without `NODERED_CREDENTIAL_SECRET` in Prod:** Because `Dockerfile` sets `ENV NODE_ENV=production` ([Dockerfile:4](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L4)), [settings.js:20-38](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L20-L38) throws at boot unless both `NODERED_INGEST_SECRET` and `NODERED_CREDENTIAL_SECRET` are injected at container run time.
- **Minor Hardening Candidate (`fn-build-cmd`):** Preserves DEP-1 fallback to `defaultDeviceCode` (`NL-HOLTER-01`, HTTP `200`) when `deviceCode` is empty or whitespace.

---

## 6. Remaining Blockers

- **Container Packaging Gate:** A Docker-capable host or CI workflow must execute `docker build` and verify container `HEALTHCHECK` before containerized deployment of `node_red/` is cleared for production.
- **Cross-Phase Scope Boundary:** Hardware authentication (`DEFECT-6`, `x-device-key`, `Origin` in `hardware/`) and UI panel wiring (`HardwareDevicePanel.tsx`) remain deferred to **DEP-2C** and **DEP-3**; explicit user approval is required before proceeding.
