# Phase 5D-DEP-2D — Packaging & Isolated Runtime Report (Doc 9)

> **FINAL GATE: `NOT READY`**
>
> **`DOCKER BUILD: NOT PERFORMED`** *(Docker CLI/daemon unavailable on workstation; [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) was NOT built or runtime-tested. Do NOT treat Docker packaging as verified.)*

---

## 1. Executive Summary & Scope

This report audits the packaging, process isolation, startup configuration, and runtime boundaries of the Phase 5D-DEP-2D stack (`PostgreSQL 16.14` + `FastAPI qEEG` + `Express API/WS` + `Node-RED 5.0.12`) in `D:\Antigravity\Neurolink_V1.1`. Zero source code or packaging files were modified during DEP-2D.

- **Verified via Live Isolated Execution:** [run-isolated-nodered.mjs](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L1-L252) running pinned `node-red@5.0.12` (core nodes only, zero contrib palette packages) on `127.0.0.1:11880`, alongside isolated **`PostgreSQL 16.14`** (`@embedded-postgres/windows-x64/native/bin`, `127.0.0.1:15432`; host `C:\Program Files\PostgreSQL\16\bin` client tools are `16.16`, while `share\postgres.bki` was absent so `initdb` ran with embedded `16.14`), `FastAPI qEEG` (`127.0.0.1:18001`), and `Express` (`127.0.0.1:14000`) inside ephemeral temp directory `C:\Users\kissk\AppData\Local\Temp\nl_dep2d_runtime` (removed in Stage K).
- **Explicitly Not Executed:**
  - **`DOCKER BUILD: NOT PERFORMED`** (`dockerAvailable: false`, `dockerVersion: null`).
  - **`FIRMWARE COMPILATION: NOT PERFORMED`** (no `pio`, `arduino-cli`, `g++`, or `gcc` installed).
  - **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** (`0` ESP32-ADS1299 boards connected; only 6 Bluetooth virtual COM ports `COM3, COM4, COM7, COM8, COM9, COM10`).

---

## 2. Container Packaging Audit (`node_red/Dockerfile`)

**Status:** **`DOCKER BUILD: NOT PERFORMED`** (Static inspection only of [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35)).

| Check | Implementation Observed | Line Anchor | Status |
|---|---|---|---|
| Non-built warning header | `# NOT BUILT OR RUNTIME-TESTED ON WORKSTATION (Docker unavailable)` | [Dockerfile#L1](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1) | Verified static |
| Base image & non-root user | `node:22-alpine`; `addgroup -S nodered && adduser -S -G nodered nodered`; `USER nodered` | [Dockerfile#L2-L25](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L2-L25) | Verified static |
| Pinned core-only install | `npm install --prefix /opt/neurolink-nodered --no-audit --no-fund --omit=dev --save-exact node-red@5.0.12` (zero contrib nodes) | [Dockerfile#L16](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L16) | Verified static |
| Read-only config & flows | `COPY --chown=nodered:nodered settings.js /data/node_red/settings.js`, `flows.json`, `chmod 0444` | [Dockerfile#L21-L23](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L21-L23) | Verified static |
| Loopback & admin disabled | `NODERED_HOST=127.0.0.1`, `NODERED_PORT=1880`, `NODERED_ENABLE_ADMIN=false`, `NODERED_HTTP_TIMEOUT_MS=5000`; `# EXPOSE 1880` commented | [Dockerfile#L4-L8](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L4-L8), [#L28](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L28) | Verified static |
| Container healthcheck | `fetch('http://127.0.0.1:'+p+'/gateway/status',{headers:{'x-nodered-secret':s}})` checking `d.status==='online'` | [Dockerfile#L30-L31](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L30-L31) | Verified static |
| Runtime secret hygiene | Zero hardcoded secrets; documents required `NODERED_INGEST_SECRET`, `NODERED_CREDENTIAL_SECRET`, `NEUROLINK_API_URL` | [Dockerfile#L33-L35](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L33-L35) | Verified static |

**Unverified Container Risks (Deferred to Docker Host CI):**
1. Alpine musl libc compatibility and Node-RED `userDir` runtime write expectations when `/data/node_red/settings.js` and `/data/node_red/flows.json` are `0444` (Node-RED startup warnings if flows/settings backup/writes are attempted).
2. Container-to-container networking when `NODERED_HOST=127.0.0.1` is set as default `ENV` (Docker Compose sidecar/bridge topologies require overriding `NODERED_HOST` only behind an authenticated reverse proxy or sharing network namespace).

---

## 3. Isolated Node-RED Launcher Verification (`run-isolated-nodered.mjs`)

Inspected [run-isolated-nodered.mjs](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L1-L252) and executed pinned `node-red@5.0.12` in external runtime directory `C:\Users\kissk\AppData\Local\Temp\nl_dep2d_runtime`:

- **Repo Pollution Guard:** `assertOutsideRepo()` ([run-isolated-nodered.mjs#L43-L50](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L43-L50)) throws if `--dir` or `NODERED_ISOLATED_DIR` resolves inside `D:\Antigravity\Neurolink_V1.1`.
- **Fail-Closed Secrets:** `requireEnvSecret()` ([L52-L58](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L52-L58)) aborts startup if `NODERED_INGEST_SECRET` or `NODERED_CREDENTIAL_SECRET` is missing/blank.
- **Zero-Contrib Install & Canonical Sync:** `ensureIsolatedInstall()` ([L68-L110](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L68-L110)) installs exact `node-red@5.0.12` (`--no-audit --no-fund --omit=dev --save-exact`) and `syncUserDir()` ([L112-L118](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L112-L118)) copies canonical [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L1-L194) and [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323) into `<dir>/userDir`.
- **Operational Modes:** `--mode start` ([L120-L167](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L120-L167)), `--mode health` ([L169-L216](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L169-L216) — authenticated `GET /gateway/status`), and `--mode stop-note` ([L218-L229](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L218-L229)).

**Configuration & Packaging Defects Observed in Node-RED Runtime:**
1. **`DEFECT-F-SWEEP` (MEDIUM):** [settings.js#L75](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75), [#L180](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L180) reads `NODERED_TTL_SWEEP_MS` (`500..60000`, default `5000`) into `global.ttlSweepMs`, but `inj-ttl-sweep` in [flows.json#L1275-L1302](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1302) hardcodes `"repeat": "5"` (`5000 ms`) and never reads `global.get("ttlSweepMs")`. Under `NODERED_HEARTBEAT_TTL_MS=6000` and `NODERED_TTL_SWEEP_MS=2000`, eviction took `7,764 ms` and `9,991 ms` (exceeding the `8,000 ms` bound).
2. **Env Var Name Contract (`CM-03`):** HTTP request timeout env var in [settings.js#L88](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L88) is `NODERED_HTTP_TIMEOUT_MS` (not `NODERED_HTTP_REQUEST_TIMEOUT_MS`).

---

## 4. Workstation Toolchain & Multi-Service Packaging Readiness

| Component | Verified Version / Artifact | Isolated Bind | Packaging / Boot Findings |
|---|---|---|---|
| **Node.js / npm** | Node `v24.22.1`, npm `11.19.1` | — | `npm run typecheck` exit `0`; `npm run build` exit `0` (`vite 790ms`) |
| **PostgreSQL** | **`16.14`** (`@embedded-postgres/windows-x64/native/bin`: `initdb.exe`, `pg_ctl.exe`, `psql.exe`, `postgres.exe`; host `C:\Program Files\PostgreSQL\16\bin` client tools `16.16`, `share\postgres.bki` absent) | `127.0.0.1:15432` | `9` Prisma migrations applied cleanly (`43` tables, `0` drift); repo `server/data/db` untouched |
| **Python qEEG Service** | Python `3.15.2` `.venv` (`fastapi 0.165.0`, `uvicorn 0.54.0`, `numpy 2.5.5`, `scipy 1.18.1`, `scikit-learn 1.9.1`, `joblib 1.6.0`, `pandas 3.1.1`, `pydantic 2.14.4`) | `127.0.0.1:18001` (`QEEG_BIND_HOST`) | `stroke_3class_production_model.joblib` loaded; emits `InconsistentVersionWarning` (`sklearn 1.8.0` pickle vs `1.9.1` runtime); `QEEG_INTERNAL_TOKEN` fail-closed (`401`/`503`) |
| **Express API & WS** | `server/src/index.ts` -> `dist/index.js` | `127.0.0.1:14000` (test override) | **`DEFECT-BIND` (MEDIUM):** [index.ts#L21](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) calls `app.listen(env.PORT)` without `host` or `HOST` env in [env.ts#L27-L69](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L27-L69), binding all interfaces by default. **`DEFECT-STATE-BOOT` (MEDIUM):** [state-store.registry.ts#L40-L41](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41) instantiates JSON repos unconditionally even in `postgres` mode |
| **Node-RED Gateway** | `node-red@5.0.12` (external temp install) | `127.0.0.1:11880` (`NODERED_HOST`) | `69` entries (`4` tabs + `65` nodes), `12` `http request` nodes (`senderr: false`), zero contrib nodes; `DEFECT-F-SWEEP` & `DEFECT-F-CLOSE` observed |
| **Python Bridge** | [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L1-L954) | — | `python -m py_compile` exit `0`; live serial/HIL not exercised |
| **ESP32 Firmware** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1-L1226) | — | `FIRMWARE COMPILATION: NOT PERFORMED`; `PHYSICAL HARDWARE HIL: NOT PERFORMED` |
