# Phase 5D-DEP-2D — Regression & Security Verification Report (Doc 10)

> **FINAL GATE: `NOT READY`**
>
> **Summary:** All Stage J static/unit regression checks passed (`typecheck`, `build`, `py_compile`, `78/78` Vitest cases) and `SECRET_LEAKS_IN_LOGS=0` across all `7` isolated runtime logs, with `F-001` intact. However, live multi-service testing flagged security/hardening, reliability, and contract defects (**`DEFECT-BIND`**, **`DEFECT-E2`**, **`DEFECT-STATE-BOOT`**, **`DEFECT-G1`**, **`DEFECT-H7`**, **`DEFECT-G2`**, **`DEFECT-D1`**, **`DEFECT-F-SWEEP`**, **`DEFECT-F-CLOSE`**, **`DEFECT-CM08`**) requiring remediation before DEP-3.

---

## 1. Stage J Regression Verification Matrix

All checks executed against the unmodified working tree (`0` DEP-2D source modifications):

| Check / Suite | Command / Config | Result | Evidence Source |
|---|---|---|---|
| TypeScript typecheck | `npm run typecheck` (`server`) | **PASS** (exit `0`) | `dep2d_wave3_fghjk.json` (`stageJ.typecheck`) |
| Production build | `npm run build` | **PASS** (exit `0`, `vite 790ms`) | `dep2d_wave3_fghjk.json` (`stageJ.build`) |
| Python bridge syntax | `python -m py_compile hardware/src/neurolink_bridge.py` | **PASS** (exit `0`) | `dep2d_wave3_fghjk.json` (`stageJ.pyCompileNeurolinkBridge`) |
| DEP-1 Security Suite | `vitest.dep1.config.ts` | **`16/16` PASS** | `dep2d_wave3_fghjk.json` (`stageJ.vitestDep1`) |
| DEP-2B Node-RED Reliability | `vitest.dep2b.config.ts` | **`32/32` PASS** | `dep2d_wave3_fghjk.json` (`stageJ.vitestDep2b`) |
| DEP-2C Device Protocol | `vitest.dep2c.config.ts` | **`30/30` PASS** | `dep2d_wave3_fghjk.json` (`stageJ.vitestDep2c`) |

Total unit assertions verified: **`78/78` PASS** (`16 + 32 + 30`).

---

## 2. Runtime Log Secret-Leak Scan (`SECRET_LEAKS_IN_LOGS=0`)

All `7` isolated runtime process logs generated during Stages B–H were scanned in memory against every ephemeral credential used in the DEP-2D test run (`NODERED_INGEST_SECRET`, `NODERED_CREDENTIAL_SECRET`, `QEEG_INTERNAL_TOKEN`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `DATABASE_URL` password, device API keys, and user session tokens):

- **Scanned files (`7`):** `logs/express.err.log`, `logs/express.out.log`, `logs/nodered.err.log`, `logs/nodered.out.log`, `logs/pg.log`, `logs/qeeg.err.log`, `logs/qeeg.out.log`.
- **Result:** **`SECRET_LEAKS_IN_LOGS=0`** (`hits: []`).
- **URL Query Redaction:** Express HTTP access logger redacts `key`, `token`, `secret`, `password`, `sig`, `signature`, `apiKey`, and `api_key` query parameters via `redactUrlForLog()` ([app.ts#L60-L65](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L60-L65), [#L84](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L84)).

---

## 3. Security Controls & Boundary Verification

### 3.1 Authentication & Fail-Closed Behavior

| Boundary | Control Verified | Evidence & Code Anchor | Outcome |
|---|---|---|---|
| **Node-RED HTTP Endpoints** | `httpNodeMiddleware` checks `x-nodered-secret` using `crypto.timingSafeEqual`; returns `503` if unconfigured, `401` if missing/mismatched | [settings.js#L123-L144](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L123-L144) | **PASS** |
| **Node-RED WS First-Frame Auth** | Rejects missing credential (`C3`: `UNAUTHORIZED`, `0` DB rows), wrong credential (`C4`: `UNAUTHORIZED`, `0` DB rows), and device identity mismatch (`C5`: `UNAUTHORIZED`, `0` spoofed rows) | [flows.json#L70](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [#L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200) | **PASS** |
| **Express Direct WS Auth** | Validates `x-device-code`/`deviceCode`, rejects header/query conflict, verifies SHA-256 `apiKeyHash` via `timingSafeHexEqual` | [hardware.ws.ts#L520-L603](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L520-L603) | **PASS** |
| **FastAPI Internal Token** | Enforces `X-Qeeg-Internal-Token` via `hmac.compare_digest`; returns `401` on missing/wrong token (`E_NEG4`: `401/401/401`) and `503` if empty | [app.py#L247-L258](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L247-L258) | **PASS** |
| **Express -> FastAPI Auth Propagation (`DEFECT-E2`)** | When FastAPI rejects Express with `401`/`403` on mismatched `QEEG_INTERNAL_TOKEN` (`E_NEG5`), `proxyJson()` returns `null` and `/analyze-csv` silently returns `200` via `ts_dsp_fallback` instead of failing closed (`502`/`503`) | [qeeg.routes.ts#L163-L170](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L163-L170), [#L338-L356](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L338-L356) | **FLAGGED (`DEFECT-E2`)** |

### 3.2 Network Bind & Exposure Audit

- **Isolated DEP-2D Stack:** Bound strictly to `127.0.0.1` (`PG :15432`, `qEEG :18001`, `Express :14000`, `Node-RED :11880`).
- **Node-RED:** `uiHost` defaults to `127.0.0.1`; `httpAdminRoot` is `false` unless explicit admin credentials are set ([settings.js#L82-L91](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L82-L91)).
- **FastAPI qEEG:** `QEEG_BIND_HOST` defaults to `127.0.0.1` ([app.py#L2748](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2748)).
- **Express Production Bind (`DEFECT-BIND`):** [server/src/index.ts#L21](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) calls `app.listen(env.PORT, ...)` without a `host` argument, and [server/src/config/env.ts#L27-L69](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L27-L69) does not define `HOST`. By default Node binds all interfaces (`0.0.0.0` / `::`), creating unintended LAN/public interface exposure if deployed without host-level binding or firewalling.

### 3.3 Endpoint Authorization & Command Isolation

- **No Unauthenticated Command Endpoint:** All user-facing device endpoints (`POST /api/devices/:id/command`, `GET /api/devices/:id/commands/:commandId`, `POST /api/devices/:id/alerts/:alertId/ack`) are mounted after `loadSession` and `csrfProtection` ([app.ts#L139](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L139)), protected by `requireAuth` (`pbl4_sid` cookie + `X-CSRF-Token`) and `assertDeviceOwnership` ([devices.routes.ts#L157-L209](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L157-L209)).
- **Ingest & Gateway Endpoints:** Mounted at `/api/devices/ingest` (`ingestLimiter`) and `/api/devices/gateway/verify-auth`, gated by `authenticateIngestRequest` or `requireNodeRedSecret` ([devices.routes.ts#L34](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L34), [#L127-L148](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L127-L148)).
- **Zero Cross-Device Contamination Verified Live:**
  - `C10`: Interleaved split 197B binary chunks for `SIM-DEP2D-A` (`18` samples) and `SIM-DEP2D-B` (`6` samples) decoded cleanly with `0` cross-contamination.
  - `D7`: Concurrent `STROKE_ALERT` telemetry isolated strictly by `deviceId`.
  - `F_CMD_09`: Cross-device command ACK from `SIM-DEP2D-B` for `SIM-DEP2D-A`'s `commandId` rejected (`DEVICE_IDENTITY_MISMATCH`), leaving `A`'s command `SENT`.
  - `F_SESS_02` / `F_SESS_03`: Commands to `A` and `B` routed strictly via target `_session` (`0` leaked frames).

### 3.4 State Preservation, `F-001` Guard & Database Isolation

- **`F-001` Guard Intact:** Verified at [state-store.config.ts#L72-L88](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88):
  - `POSTGRES_BACKEND_OPT_IN_REQUIRED` blocks `STATE_STORE_BACKEND=postgres` unless `STATE_STORE_POSTGRES_OPT_IN=true`.
  - `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` blocks `postgres` backend when `NODE_ENV=production`.
- **No Prod DB Connection:** Isolated **PostgreSQL `16.14`** cluster (`@embedded-postgres/windows-x64/native/bin`; host `C:\Program Files\PostgreSQL\16\bin` client tools are `16.16`, while `share\postgres.bki` was absent so `initdb` ran with embedded `16.14`) on `127.0.0.1:15432` (`pbl4_web_dep2d_test`, `9` migrations, `43` tables). Repo `server/data/db/postmaster.pid` remained `False` before and after testing.
- **No Unintended JSON State Mutation:** `eeg_datasets.json` (`4,976` B, SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`) and `communities.json` (`4,064` B, SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) remained byte-identical.
- **State-Store Boot Write Risk (`DEFECT-STATE-BOOT`):** `createStateStoreBundle()` ([state-store.registry.ts#L40-L41](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41)) unconditionally instantiates `JsonEegDatasetRepository` and `JsonCommunityRepository` even in `postgres` mode; when `NODE_ENV !== 'test'` and JSON state files are missing, their constructors ([json-eeg-dataset.repository.ts#L235-L314](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L235-L314), [json-community.repository.ts#L316-L339](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L316-L339)) write seed JSON snapshots to disk at boot.

---

## 4. Defect & Security Finding Register Summary

| ID | Severity | Area | Root Cause Anchor |
|---|---|---|---|
| `DEFECT-G1` | **HIGH** | Recovery / Auth | [flows.json#L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200) resets `gwSessionSeq` to `0` (`1`) vs [devices.service.ts#L60](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L60), [#L1043-L1058](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1043-L1058) |
| `DEFECT-H7` | **HIGH** | DB Recovery | [prisma.ts#L1-L6](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L1-L6) singleton fails `40/40` (`P1017`) after PG restart |
| `DEFECT-G2` | **MEDIUM/HIGH** | State Volatility | [device-protocol.ts#L142-L193](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L193) `CommandTracker` & [hardware.ws.ts#L59](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L59) `sampleRingBuffers` lost on Express restart |
| `DEFECT-E2` | **MEDIUM** | Security / qEEG | [qeeg.routes.ts#L163-L170](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L163-L170), [#L338-L356](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L338-L356) silent fallback on `401`/`403` |
| `DEFECT-BIND` | **MEDIUM** | Security / Bind | [index.ts#L21](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) & [env.ts#L27-L69](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L27-L69) omit `HOST` bind |
| `DEFECT-STATE-BOOT` | **MEDIUM** | State Store | [state-store.registry.ts#L40-L41](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41) unconditionally creates JSON repos |
| `DEFECT-D1` | **MEDIUM** | Alert Race (TOCTOU) | [flows.json#L821-L824](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824) concurrent fan-out + non-atomic `createDebouncedAlert()` ([devices.service.ts#L284-L325](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L284-L325)); `2` `STROKE_ALERT` rows from `1` frame (`task-90`) |
| `DEFECT-F-SWEEP` | **MEDIUM** | TTL Cadence | [flows.json#L1288](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1288) hardcodes `repeat: "5"` ignoring `NODERED_TTL_SWEEP_MS` |
| `DEFECT-F-CLOSE` | **MEDIUM** | WS Disconnect | [flows.json#L35-L58](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L58) lacks WS-close hook vs [hardware.ws.ts#L620-L641](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L620-L641) |
| `DEFECT-CM08` | **LOW** | Schema Drift | [devices.schemas.ts#L4-L20](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L20) (3–40, no dots) vs [#L151-L187](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L151-L187) & [settings.js#L78](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78) (2–64, dots) |
| `OBS-C12` | **INFO** | Binary Framing | [flows.json#L70](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70) & [hardware.ws.ts#L334](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L334) 197B frame lacks seq dedup |
| `OBS-SCHEMA` | **INFO/LOW** | Prisma / Clinical | [schema.prisma#L844-L846](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L844-L846), [#L1129-L1134](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1134) deferred FK; `HARDWARE_BCI` default in [devices.service.ts#L669](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L669) |
