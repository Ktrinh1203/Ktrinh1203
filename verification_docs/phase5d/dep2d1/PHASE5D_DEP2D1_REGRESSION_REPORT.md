# Phase 5D-DEP-2D.1 — Regression, Runtime & Security Verification Report (Doc 10)

> **FINAL GATE:** `APPROVED WITH RESTRICTIONS`
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `stagedFiles=0`, `0` commits, `0` pushes)
> **Live Runtime Artifact:** [dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L1-L228)
> **Skill Applied:** `🛠️ [Sử dụng Kỹ năng: verification-before-completion] — Freshly re-executed static, Python, Vitest, cleanup, and port/process checks before reporting results`

---

## 1. Execution Status Taxonomy

| Status Category | Scope in Phase 5D-DEP-2D.1 |
| :--- | :--- |
| **`PASS`** | Server TypeScript `typecheck` (`0`), `build` (`0`), `py_compile` (`0`), `pytest` (`24/24` with `NODERED_INGEST_SECRET` configured), `vitest.dep1` (`16/16`), `vitest.dep2b` (`32/32`), `vitest.dep2c` (`30/30`), `vitest.dep2d1` (`20/20`), live isolated 4-service matrix (`BIND`, `CM08`, `D1`, `F-SWEEP`, `F-CLOSE`, `G1`, `G2`, `E2`, `H7`), `SECRET_LEAKS_IN_LOGS=0`, `TEMP_DIR_EXISTS=False`, `LISTEN_COUNT=0`, `PG_PROC=0`, and `F-001` baseline preservation. |
| **`FAIL`** | `0` post-remediation unit, build, or live integration failures (see Section 3 for the pre-configured `NODERED_INGEST_SECRET` environment precondition on legacy Python HTTP-forwarding tests). |
| **`NOT EXECUTED`** | `PHYSICAL HARDWARE HIL: NOT PERFORMED`, `FIRMWARE COMPILATION: NOT PERFORMED`, `DOCKER BUILD: NOT PERFORMED`, and full PostgreSQL-backed `npm test -w server` / `vitest.isolated.config.ts` suite. |
| **`BLOCKED`** | `0` software regression blockers; physical ESP32-ADS1299 hardware HIL, C++ firmware compilation, and Docker container verification remain constrained by workstation hardware/toolchain availability. |

---

## 2. Static Compilation, Python & Vitest Suite Results (Freshly Executed)

All static and unit checks below were freshly executed against the final on-disk remediation state:

| Check / Suite | Command / Config | Outcome | Notes & Verified Anchors |
|---|---|---|---|
| **TypeScript Typecheck** | `npm run typecheck` (`tsc --noEmit` in `server/`) | **`PASS`** (exit `0`) | Zero errors across `server/src/` and `server/tests/`. |
| **TypeScript Build** | `npm run build` (`tsc -p tsconfig.build.json` in `server/`) | **`PASS`** (exit `0`) | Clean compilation to `server/dist/`. |
| **Python Bytecode Compile** | `python -m py_compile hardware/src/neurolink_bridge.py` | **`PASS`** (exit `0`) | Syntax verified on updated [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L81-L106). |
| **Python Bridge Unit Suite** | `.venv\Scripts\python.exe -m pytest hardware/tests/test_v3_studio_and_bridge.py -q` *(with `NODERED_INGEST_SECRET` set)* | **`PASS` (`24/24`)** (exit `0`) | All `24` tests in [test_v3_studio_and_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_v3_studio_and_bridge.py#L375-L530) pass when `NODERED_INGEST_SECRET` is set in env. *(Without `NODERED_INGEST_SECRET`, DEP-1 fail-closed guard at [neurolink_bridge.py#L284-L291](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L284-L291) returns `401`, failing the 2 HTTP-epoch tests `22/24`.)* |
| **DEP-1 Security Suite** | `npx vitest run --config vitest.dep1.config.ts` | **`PASS` (`16/16`)** (exit `0`) | [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L717-L780) — includes transparent `L719` / `L740-L754` update documented in Section 3. |
| **DEP-2B Reliability Suite** | `npx vitest run --config vitest.dep2b.config.ts` | **`PASS` (`32/32`)** (exit `0`) | [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts) — unmodified from backup (`48,986` bytes). |
| **DEP-2C Device Protocol Suite** | `npx vitest run --config vitest.dep2c.config.ts` | **`PASS` (`30/30`)** (exit `0`) | [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts) — unmodified from backup (`53,007` bytes). |
| **DEP-2D.1 Remediation Suite** | `npx vitest run --config vitest.dep2d1.config.ts` | **`PASS` (`20/20`)** (exit `0`) | [vitest.dep2d1.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2d1.config.ts#L1-L18) & [dep2d1_remediation.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L254-L1260) — covers all `10` fixes (`G1`, `H7`, `G2`, `D1`, `E2`, `F-SWEEP`, `F-CLOSE`, `STATE-BOOT`, `BIND`, `CM08`). |

---

## 3. Transparent Test Update Note (`dep1_security.unit.test.ts` L719 & L740–754)

To align `vitest.dep1` with the `DEFECT-E2` fail-closed security contract in [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49) and [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L210-L221), one test case in [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L717-L780) was updated transparently (and recorded in [PHASE5D_DEP2D1_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d1/PHASE5D_DEP2D1_CHANGE_MANIFEST.json)):

1. **Old Behavior (Pre-DEP-2D.1 Backup):**
   - `L719` set only `{ QEEG_INTERNAL_TOKEN: testToken }`, relying on `QEEG_ALLOW_TS_FALLBACK` defaulting to `'true'`.
   - `L740-L754` asserted that an upstream FastAPI `401 Unauthorized` response on `POST /api/qeeg/analyze-case` returned `HTTP 200` with `engineSource: 'ts_dsp_fallback'`.
2. **New Behavior (Post-DEP-2D.1 Current):**
   - `L719-L720` explicitly passes `{ QEEG_INTERNAL_TOKEN: testToken, QEEG_ALLOW_TS_FALLBACK: 'true' }` because `QEEG_ALLOW_TS_FALLBACK` now safely defaults to `'false'` ([env.ts#L49](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49)).
   - `L742-L761` asserts that upstream `401` fails closed with `HTTP 502`, `{ error: 'QEEG_UPSTREAM_AUTH_FAILED', provenance: 'ERROR', degraded: true, engineSource: 'none' }` even when `QEEG_ALLOW_TS_FALLBACK='true'`, while still verifying that `x-qeeg-internal-token` was forwarded and preserving `503`/network fallback checks at `L763-L786`.
3. **Unmodified Regression Baselines:**
   - [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts) and [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts) were backed up and left **100% unmodified** (`32/32` and `30/30` passing without fixture edits).

---

## 4. Live Isolated Multi-Service Runtime Matrix (All 10 Fixes)

Isolated loopback stack recorded in [dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L3-L206): PostgreSQL `16.14` (`127.0.0.1:15432`, `43` public tables, `9` applied migrations, `migrateDeployStatus: "OK"`), FastAPI qEEG (`127.0.0.1:18001`), Express (`127.0.0.1:14000`), and Node-RED (`127.0.0.1:11880`).

| Defect ID | Verification Method | Key Observed Metrics | Outcome |
|---|---|---|---|
| **G1** | Live Node-RED restart + `GatewayEpochTracker` ([device-protocol.ts#L554-L625](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L554-L625)) + `dep2d1` unit tests | `bootIdChanged: true`; `preRestartSeqA: 8` -> `postRestartSeqA: 1`, `postRestartSeqB: 2`; `newBootHeartbeatAccepted: true`; replayed old heartbeat rejected (`ignored: true, reason: "STALE_SESSION", detail: "STALE_GENERATION"`); replayed old ACK rejected (`accepted: false, detail: "STALE_GENERATION"`). | **`PASS`** |
| **H7** | Live PG stop/start without Express restart + `prisma.ts` ([prisma.ts#L64-L252](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L64-L252)) + `app.ts` ([app.ts#L133-L164](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L164)) | Before outage: `live=200, ready=200, health=200`. During outage: `live=200, ready=503, health=503, /api/devices=503 DATABASE_UNAVAILABLE`. After PG restart (no Express restart): `5/5` initial + `5/5` post-recovery concurrent `200`, `ready=200, db="ok"`, `recoveryMs=598`. Boot with PG down -> start PG: `bootLive=200, bootReadyWhilePgDown=503 -> recoveredReadyStatus=200`. | **`PASS`** |
| **G2** | Live Express restart + `EXPRESS_BOOT_TAG` ([device-protocol.ts#L5-L126](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L5-L126)) + `reconcileDevicesOnStartup` ([devices.service.ts#L972-L983](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L972-L983)) | Post-restart device reconciled to `status: "OFFLINE"`, `connectionSource: "NONE"`; `unackedAlertsBefore: 1 -> unackedAlertsAfter: 1` (untouched); old command poll `404 COMMAND_LOST_AFTER_RESTART`; old ACK rejected `UNKNOWN_OR_LOST_AFTER_RESTART`; `restoredStatusAfterHb: "ONLINE"`. | **`PASS`** |
| **D1** | Live 10-way concurrency + dual fan-out + `createDebouncedAlert` mutex & advisory lock ([devices.service.ts#L314-L380](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L314-L380)) | `concurrent10CreatedRows: 1` (`concurrent10DedupCount: 9`), `dualFanoutBRows: 1`, `aRowsUnaffectedDuringB: 1`, `aRowsAfterAckAndNewAlert: 2`, `rollbackExtraRows: 0`. | **`PASS`** |
| **E2** | Live Python up/down/mismatched-token + [qeeg.routes.ts#L183-L256](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L183-L256) + [flows.json#L504-L509](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L509) | Python up: `PYTHON_QEEG, degraded: false`. Down + fallback off: `503, provenance: "ERROR"`, `sessionsBefore: 1 -> sessionsAfter: 1`, `nodeRedSaw503: false`. Opt-in fallback: `200 TS_DSP_FALLBACK, degraded: true`. Mismatched token: `502 QEEG_UPSTREAM_AUTH_FAILED, provenance: "ERROR"`. Restored Python: `200 PYTHON_QEEG`. | **`PASS`** |
| **F-SWEEP** | Live Node-RED TTL eviction + [flows.json#L1275-L1342](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1342) + [settings.js#L75](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75) | Trial 1: `elapsedFromLastHbMs: 5476` (`withinBound7500ms: true`, `OFFLINE`). Trial 2: `elapsedFromLastHbMs: 5874` (`withinBound7500ms: true`, `OFFLINE`). Clamp checks: `unset->5000`, `abc->5000`, `-5->500`, `999999->60000`. | **`PASS`** |
| **F-CLOSE** | Live graceful & abrupt WS close + [flows.json#L1344-L1378](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1344-L1378) + [devices.service.ts#L1228-L1238](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1228-L1238) | Graceful close: `SENT -> FAILED (DEVICE_DISCONNECTED)` in `35 ms` (`aStatusUnaffected: "ONLINE"`). Abrupt close: `SENT -> FAILED (DEVICE_DISCONNECTED)` in `70 ms`. | **`PASS`** |
| **STATE-BOOT** | Unit verification in [dep2d1_remediation.unit.test.ts#L1152-L1230](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L1152-L1230) & [state-store.registry.ts#L40-L87](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L87) | `postgres` mode instantiates `0` JSON repositories (`JsonEegDatasetRepository` / `JsonCommunityRepository`); `json` mode instantiates only JSON repos; invalid backend throws `INVALID_STATE_STORE_BACKEND`. *(Live isolated stack ran with `stateStoreBackend: "unset"` / `json` default, so `postgres` mode boot was verified in unit tests rather than live PG boot.)* | **`PASS` (Unit)** |
| **BIND** | Live port binding check + [env.ts#L29](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29) & [index.ts#L47](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L47) | All `4` isolated services bound exclusively to `127.0.0.1` (`11880`, `14000`, `15432`, `18001`); `dep2d1` unit test confirms default `HOST=127.0.0.1` and explicit override. | **`PASS`** |
| **CM08** | Live HTTP/WS/ACK normalization + [device-protocol.ts#L4-L119](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4-L119) + [devices.schemas.ts#L4-L10](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L10) | `sim-dep2d1.a` normalized across create/WS auth/heartbeat/ACK to `SIM-DEP2D1.A` (`ACKNOWLEDGED`); `1`-char and `41`-char deviceCodes rejected with HTTP `400` and WS `ok: false`. | **`PASS`** |

---

## 5. Security, Log Audit & Cleanup Verification

- **Log Secret Scan ([dep2d1_live_results.json#L208-L217](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L208-L217)):** `SECRET_LEAKS_IN_LOGS=0` across `express.log`, `nodered.log`, `postgres.log`, and `qeeg.log` (`leakDetails: []`).
- **Temp & Process Cleanup (Freshly Verified):**
  - `TEMP_DIR_EXISTS=False` (confirmed in [dep2d1_live_results.json#L218-L221](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L218-L221)).
  - `LISTEN_COUNT=0` across ports `11880, 14000, 15432, 18001, 1880, 4000, 5432, 8001` (freshly verified via `Get-NetTCPConnection -State Listen`).
  - `PG_PROC=0` (freshly verified via `Get-Process -Name postgres`).
- **Protected Baseline & `F-001` Guard Integrity:**
  - `F-001` PostgreSQL opt-in and production guard intact at [state-store.config.ts#L72-L88](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) (SHA-256 unchanged).
  - [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma), [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json), and [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) match backup SHA-256 hashes identically (`0` migrations added).

---

## 6. Honest `NOT EXECUTED` Verification Matrix

| Gate / Suite | Status | Reason Not Executed |
|---|---|---|
| **Physical Hardware HIL (ESP32-ADS1299)** | **`NOT EXECUTED`** (`PHYSICAL HARDWARE HIL: NOT PERFORMED`) | `0` physical ESP32-ADS1299 boards attached on workstation. |
| **C++ / Arduino Firmware Compilation** | **`NOT EXECUTED`** (`FIRMWARE COMPILATION: NOT PERFORMED`) | No `pio`, `arduino-cli`, `g++`, `clang`, or `gcc` compiler toolchain installed on workstation; [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L49-L173) verified by static inspection only. |
| **Docker Image Build (`node_red/Dockerfile`)** | **`NOT EXECUTED`** (`DOCKER BUILD: NOT PERFORMED`) | Docker daemon/CLI unavailable on workstation. |
| **Full PostgreSQL-Backed Server Suite (`npm test -w server` / `vitest.isolated.config.ts`)** | **`NOT EXECUTED`** | Not executed against live PostgreSQL post-edit (`PG_PROC=0` in cleaned final state); no-PG suites (`vitest.dep1`, `dep2b`, `dep2c`, `dep2d1`) and live isolated 4-service matrix (`dep2d1_live_results.json`) verified instead. |
| **Live Boot with `STATE_STORE_BACKEND=postgres`** | **`NOT EXECUTED`** | Isolated live stack booted with `stateStoreBackend: "unset"` (`json` default); `postgres` mode repository isolation verified in [dep2d1_remediation.unit.test.ts#L1152-L1230](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L1152-L1230). |
