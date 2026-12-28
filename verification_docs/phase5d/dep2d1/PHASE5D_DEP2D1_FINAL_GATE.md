# Phase 5D-DEP-2D.1 — Final Gate Determination (Doc 13)

> **FINAL GATE: `APPROVED WITH RESTRICTIONS`**
>
> **STOP — Do NOT start DEP-3 automatically. No Git commit/push/merge performed. Awaiting explicit user approval.**

---

## 1. Execution Status Taxonomy

| Status Category | Summary |
| :--- | :--- |
| **`PASS`** | All `10` DEP-2D defects (`G1`, `H7`, `G2`, `D1`, `E2`, `F-SWEEP`, `F-CLOSE`, `STATE-BOOT`, `BIND`, `CM08`) remediated and verified across `typecheck` (`0`), `build` (`0`), `py_compile` (`0`), `pytest` (`24/24` with `NODERED_INGEST_SECRET` set), `vitest.dep1` (`16/16`), `vitest.dep2b` (`32/32`), `vitest.dep2c` (`30/30`), `vitest.dep2d1` (`20/20`), and live isolated 4-service matrix ([dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L1-L228)), with `SECRET_LEAKS_IN_LOGS=0`, `TEMP_DIR_EXISTS=False`, `LISTEN_COUNT=0`, `PG_PROC=0`, zero DDL migrations, and `F-001` intact. |
| **`FAIL`** | `0` post-remediation failures. |
| **`NOT EXECUTED`** | `PHYSICAL HARDWARE HIL: NOT PERFORMED`, `FIRMWARE COMPILATION: NOT PERFORMED`, `DOCKER BUILD: NOT PERFORMED`, full PostgreSQL-backed `npm test -w server` / `vitest.isolated.config.ts`, and live Express boot under `STATE_STORE_BACKEND=postgres`. |
| **`BLOCKED`** | `0` software blockers; hardware-in-the-loop, firmware compilation, and container build remain bounded restrictions outside workstation capability. |

---

## 2. Gate Verdict & Decision Basis (Section 15)

Phase 5D-DEP-2D.1 is awarded **`APPROVED WITH RESTRICTIONS`** because:

1. Every software defect identified in Phase 5D-DEP-2D (`2 HIGH`, `1 MEDIUM/HIGH`, `6 MEDIUM`, `1 LOW`) has a verified fix on disk (`18` modified files, `3` backed-up unmodified files including [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts), and `2` created test files) tracked with fresh SHA-256 hashes in [PHASE5D_DEP2D1_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d1/PHASE5D_DEP2D1_CHANGE_MANIFEST.json).
2. Zero Prisma schema edits or migrations were introduced (`9` migrations, `43` public tables, [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) SHA-256 `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c` unchanged).
3. `F-001` PostgreSQL opt-in and production guard remains intact at [state-store.config.ts#L72-L88](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) (SHA-256 `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019` unchanged).
4. Hardware-in-the-loop, firmware compilation, Docker container packaging, and full PG-backed unit/integration execution remain unexecuted on this workstation, requiring bounded restrictions rather than an unrestricted approval.

---

## 3. Before-vs-After Scorecard Across All 10 Defects (`G1..CM08`)

| ID | Severity | Before (DEP-2D Failure State) | After (DEP-2D.1 Verified State) | Primary Code Anchors |
|---|---|---|---|---|
| **G1** | `HIGH` | Node-RED restart reset `gwSessionSeq` to `1`, causing Express `handleIngestHeartbeat` to reject resumed heartbeats as `STALE_SESSION`. | Per-boot `gatewayBootId` UUID + `GatewayEpochTracker` accepts `sessionSeq=1` on a new boot (`newBootHeartbeatAccepted: true`) and rejects replayed prior-boot packets as `STALE_GENERATION`. | [settings.js#L80](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L80), [device-protocol.ts#L554-L625](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L554-L625), [devices.service.ts#L1128-L1213](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1128-L1213) |
| **H7** | `HIGH` | Singleton `PrismaClient` failed `40/40` queries with `500` (`P1017`) after PG restart while `/api/health` returned `200`. | `isPrismaConnectionError` + single-flight `ensureDbRecovery()` recovers in `598 ms` (`5/5` + `5/5` `200` without Express restart); `/api/health/live` stays `200` while `/api/health` & `/api/health/ready` return `503` when DB is down; `errorHandler` returns `503 DATABASE_UNAVAILABLE`. | [prisma.ts#L64-L252](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L64-L252), [app.ts#L133-L164](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L164), [errorHandler.ts#L37-L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L37-L45) |
| **G2** | `MEDIUM/HIGH` | Express restart wiped `CommandTracker` (`UNKNOWN_COMMAND_ID`) and left PG `HardwareDevice.status` falsely `ONLINE`/`STREAMING`. | `reconcileDevicesOnStartup()` resets stale `ONLINE`/`STREAMING` devices to `OFFLINE`/`NONE` (leaving `DeviceAlert` untouched); `EXPRESS_BOOT_TAG` tags `commandId`s so post-restart polls/ACKs return `404 COMMAND_LOST_AFTER_RESTART` / `UNKNOWN_OR_LOST_AFTER_RESTART`. | [device-protocol.ts#L5-L126](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L5-L126), [devices.service.ts#L972-L983](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L972-L983), [index.ts#L29-L43](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L29-L43) |
| **D1** | `MEDIUM` | Parallel `/ingest/telemetry` + `fn-eval-alerts` race caused intermittent `2` `STROKE_ALERT` rows from `1` frame. | `createDebouncedAlert()` serializes per `(deviceId, code)` via async mutex + `pg_advisory_xact_lock` inside `$transaction` (`concurrent10CreatedRows: 1`, `9` deduped, `dualFanoutBRows: 1`, `2` rows only after ACK). | [devices.service.ts#L314-L380](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L314-L380) |
| **E2** | `MEDIUM` | FastAPI `401`/`403` and `400` triggered silent `200 ts_dsp_fallback`; default fallback was permissive. | `QEEG_ALLOW_TS_FALLBACK` defaults to `'false'`; `proxyJson()` isolates `AUTH_ERROR` (`502 QEEG_UPSTREAM_AUTH_FAILED`) and `CLIENT_ERROR` (`4xx`); `ingestEpoch` rejects `provenance=ERROR` (`422`) and persists `provenance`/`degraded`; `fn-wrap-epoch` enforces provenance/status before persist. | [env.ts#L49](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49), [qeeg.routes.ts#L183-L256](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L183-L256), [devices.service.ts#L716-L793](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L716-L793), [flows.json#L504-L509](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L509) |
| **F-SWEEP** | `MEDIUM` | `inj-ttl-sweep` hardcoded `repeat: "5"` ignoring `NODERED_TTL_SWEEP_MS`; eviction exceeded `8000 ms` bound (`7764–9991 ms`). | `inj-ttl-sweep` fires once at boot into `fn-ttl-scheduler` (`[500, 60000]` ms clamped, single timer, cleared on `finalize`); live eviction measured `5476 ms` and `5874 ms` (`withinBound7500ms: true`). | [flows.json#L1275-L1342](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1342), [settings.js#L75](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75) |
| **F-CLOSE** | `MEDIUM` | Closed WS sessions lingered `6–11 s` in Node-RED until TTL sweep; in-flight commands hit `TIMEOUT`. | Dual-layer `WS_CLOSED`: client `sendDisconnectNotice()` + `status-ws-gateway` -> `fn-ws-status` immediately emits `OFFLINE` (`WS_CLOSED`); in-flight commands fail immediately with `DEVICE_DISCONNECTED` (`35 ms` graceful, `70 ms` abrupt). | [flows.json#L1344-L1378](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1344-L1378), [devices.service.ts#L1228-L1238](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1228-L1238), [wifi_ws_link.h#L611-L618](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L611-L618), [neurolink_bridge.py#L518-L540](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L518-L540) |
| **STATE-BOOT** | `MEDIUM` | `createStateStoreBundle()` eagerly constructed `Json*Repository` even in `postgres` mode. | `createStateStoreBundle()` constructs JSON repositories strictly in `json` and `shadow_verify` modes (`0` JSON repos in `postgres` mode, verified in unit suite). | [state-store.registry.ts#L40-L87](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L87), [dep2d1_remediation.unit.test.ts#L1152-L1230](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L1152-L1230) |
| **BIND** | `MEDIUM` | Express called `app.listen(env.PORT)` without `HOST`, binding `0.0.0.0`/`::`. | `env.HOST` defaults to `'127.0.0.1'` (`env.ts#L29`) and passes to `app.listen(env.PORT, env.HOST, ...)` (`index.ts#L47`); all `4` isolated services verified bound to `127.0.0.1`. | [env.ts#L29](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29), [index.ts#L47](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L47), [.env.example#L8](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example#L8) |
| **CM08** | `LOW` | `deviceCode` regex/length (`40` vs `64`, dots allowed vs forbidden) drifted across Express, Node-RED, and Prisma `VarChar(40)`. | Unified `DEVICE_CODE_REGEX` (`/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/`) + `normalizeDeviceCode()` (`trim().toUpperCase()`) enforced across Express, Node-RED, Python bridge, and ESP32 firmware. | [device-protocol.ts#L4-L119](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4-L119), [devices.schemas.ts#L4-L10](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L10), [settings.js#L78](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78) |

---

## 4. Exact Bounded Restrictions & Known Scope Boundaries

1. **In-Memory Command & Epoch Volatility (`G2` / Zero-Migration Boundary):** Because Phase 5D-DEP-2D.1 maintained strict zero-migration discipline ([schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) unchanged), `CommandTracker` (`maxRecords: 500`) and `GatewayEpochTracker` remain in-memory. Express restarts cleanly reconcile `HardwareDevice.status` (`OFFLINE`/`NONE`) and classify prior-boot `commandId`s (`COMMAND_LOST_AFTER_RESTART` / `UNKNOWN_OR_LOST_AFTER_RESTART`), rather than replaying pre-crash commands from PostgreSQL.
2. **Untouched Out-of-Scope `NL-HOLTER-01` References:** [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L1746) / [L1938](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L1938) (demo seed fixture) and [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L895) (client UI display fallback) remain untouched outside DEP-2D.1 scope and are deferred to **DEP-3**.
3. **Node-RED Multi-Client WS Limitation (`F-CLOSE`):** `status-ws-gateway` (`ws-in-gateway` status node) reports aggregate connected client count; individual client disconnects while other clients stay connected (`count > 0`) rely on either explicit client `disconnect` notice (`sendDisconnectNotice()`) or the dynamic `NODERED_TTL_SWEEP_MS` sweep (`fn-ttl-scheduler`).
4. **Python Bridge Legacy Test Env Requirement:** `test_ws_server_handshake_binary_eeg_telemetry_and_http_post_e2e` and `test_http_forwarder_offline_resilience_and_retry` in [test_v3_studio_and_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_v3_studio_and_bridge.py#L375-L529) require `NODERED_INGEST_SECRET` to be present in the environment due to the DEP-1 fail-closed `401` guard in [post_eeg_epoch](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L284-L291).

---

## 5. `NOT EXECUTED` Checklist (Pre-Production Carry-Forward)

- **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** — No physical ESP32-ADS1299 hardware attached on workstation.
- **`FIRMWARE COMPILATION: NOT PERFORMED`** — No `pio`, `arduino-cli`, `g++`, `clang`, or `gcc` compiler installed on workstation; [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h) inspected statically only.
- **`DOCKER BUILD: NOT PERFORMED`** — Docker CLI/daemon unavailable on workstation (`node_red/Dockerfile` not built or probed).
- **Full PostgreSQL-Backed Server Suite (`npm test -w server` / `vitest.isolated.config.ts`):** Not executed after final DEP-2D.1 edits.
- **Live Express Boot with `STATE_STORE_BACKEND=postgres`:** Verified by unit test ([dep2d1_remediation.unit.test.ts#L1152-L1230](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L1152-L1230)), not live PG process boot.

---

## 6. Database Migration, `F-001` & Git Mutation Attestation

- **Zero Migrations Confirmed:** `appliedMigrations: 9`, `publicTables: 43`, `migrateDeployStatus: "OK"`; [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) unchanged (`51,284` bytes, SHA-256 `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c`).
- **`F-001` Guard Intact:** [state-store.config.ts#L72-L88](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) unchanged (`4,502` bytes, SHA-256 `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`).
- **Git Cleanliness:** `stagedFiles: 0`, `commit: false`, `push: false`, `merge: false`.

> **STOP — Do NOT start DEP-3 automatically. No Git commit/push/merge performed. Awaiting explicit user approval.**
