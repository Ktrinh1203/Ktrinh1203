# Phase 5D-DEP-2D — Final Gate Determination (Doc 13)

> **FINAL GATE: `NOT READY`**
>
> **STOP — Do NOT proceed to DEP-3. No Git commit/push performed. Awaiting explicit user review and authorization (e.g., DEP-2D.1 defect remediation).**

---

## 1. Gate Verdict & Decision Basis

Per the Phase 5D-DEP-2D evaluation criteria (*"Dùng khi phát hiện lỗi tích hợp đáng kể hoặc recovery behavior chưa an toàn"*), the integrated backend + gateway + qEEG + PostgreSQL stack is **`NOT READY`** to advance to **DEP-3**.

While happy-path framing, alert evaluation, qEEG 4-second epoch analysis, session targeting, cleanup, and unit regression (`78/78` Vitest + `typecheck` + `build` + `py_compile`, `SECRET_LEAKS_IN_LOGS=0`) succeeded, live multi-service integration and restart-recovery testing uncovered **2 HIGH**, **1 MEDIUM/HIGH**, **6 MEDIUM**, and **1 LOW** defects that make production failure recovery, fail-closed security boundaries, and process restarts unsafe without remediation.

Zero repository source files were modified in DEP-2D (`0` source edits, `0` staged files, `0` commits, `0` pushes).

---

## 2. Stage-by-Stage Scorecard (Stages A–K)

| Stage | Scope | Outcome | Key Observed Evidence & Findings |
|---|---|---|---|
| **A** | Preflight, Toolchain & DEP-2C Baseline | **PASS WITH GAPS** | `17/17` DEP-2C SHA-256 match, `9` migrations; Docker & firmware compilers absent; `0` ESP32 boards attached |
| **B** | Isolated Stack Bring-Up (`15432`, `18001`, `14000`, `11880`) | **PASS (WITH FLAGS)** | All 4 loopback services booted cleanly (`43` PG tables); flagged **`DEFECT-BIND`** & **`DEFECT-STATE-BOOT`** |
| **C** | WS Auth, Telemetry & 197B Binary Framing (`C1–C12`) | **PASS WITH OBS** | `12/12` passed (fail-closed auth, split 80B+117B reassembly, 0 cross-device leak); **`OBS-C12`** (no binary frame seq dedup) |
| **D** | Alerts, Debounce, Disconnect & ACK Isolation (`D1–D8`) | **PASS WITH DEFECT** | `8/8` passed in sequential `task-104` (`STROKE_ALERT`, `LOW_BATTERY` thresholds, 30s debounce, unacked alert preserved); **`DEFECT-D1`** (intermittent TOCTOU race in `task-90`: `2` `STROKE_ALERT` rows from `1` frame) |
| **E** | qEEG 4s Epoch Pipeline, Profiles & Auth (`E_PATH1/2`, `E_NEG1–7`) | **FAIL-CLOSED GAP** | All 5 clinical profiles & 4s epoch DB persistence passed on Python (`80`-dim vector); **`DEFECT-E2`** (`401/403` token mismatch silently returns `200 ts_dsp_fallback`) |
| **F** | Command ACK, Session Targeting & Heartbeat/TTL (`F_CMD_01–11`, `F_SESS_01–06`, `F_HB_01–08`) | **PASS WITH 2 DEFECTS** | Core command/session/TTL checks passed; **`DEFECT-F-SWEEP`** (`7,764–9,991 ms` > `8,000 ms`, hardcoded `repeat: "5"`), **`DEFECT-F-CLOSE`** (no Node-RED WS-close hook) |
| **G** | Component Restart & Recovery (`Scenarios 1–4`) | **FAIL** | **`DEFECT-G1`** (Node-RED restart resets `gwSessionSeq` to `1` < Express `13`, causing `STALE_SESSION` heartbeat rejection); **`DEFECT-G2`** (Express restart wipes `CommandTracker` & `sampleRingBuffers`, `404`/`UNKNOWN_COMMAND_ID`, PG false-online) |
| **H** | PostgreSQL Persistence, Constraints, Audit Trigger & Recovery (`H1–H8`) | **FAIL** | `H1–H6, H8` passed (`EegAccessAuditLog` trigger & `ON DELETE RESTRICT` enforced); **`DEFECT-H7` FAILED** (`40/40` `HTTP 500` `P1017` after PG restart until Express restarts) |
| **I** | Packaging Audit (`Dockerfile` & `run-isolated-nodered.mjs`) | **NOT BUILT (DOCKER)** | **`DOCKER BUILD: NOT PERFORMED`**; `run-isolated-nodered.mjs` verified live (`node-red@5.0.12`) |
| **J** | Regression & Security Verification | **PASS TESTS / FLAGS** | `typecheck`, `build` (`790ms`), `py_compile`, `78/78` Vitest pass; `SECRET_LEAKS_IN_LOGS=0`; `F-001` intact; flagged `DEFECT-BIND`, `DEFECT-E2`, `DEFECT-STATE-BOOT` |
| **K** | Post-Test Cleanup & State Preservation | **PASS** | `TEMP_DIR_EXISTS=False`, `OPEN_PORTS_COUNT=0`, `0` leftover procs, JSON hashes verified identical, `0` git commits/pushes |

---

## 3. Prioritized Remediation Roadmap — Proposed `DEP-2D.1` Remediation Phase

### Priority 1 — High-Severity Reliability Blockers

1. **`DEFECT-G1` (HIGH) — Node-RED `gwSessionSeq` Reset Causes `STALE_SESSION` Heartbeat Rejection**
   - **Location:** [flows.json#L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200) (`fn-handle-auth-result`) & [devices.service.ts#L60](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L60), [#L1043-L1058](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1043-L1058) (`handleIngestHeartbeat`).
   - **Impact:** After Node-RED restarts, `gwSessionSeq` resets to `0` (first auth assigns `1`), while Express retains the pre-restart counter (e.g., `13`) in `lastHeartbeatSessionSeqByDevice`. Express rejects all resumed heartbeats as `STALE_SESSION`, leaving devices stuck `OFFLINE` until `gwSessionSeq` exceeds `13` or telemetry arrives.
   - **Proposed Fix:** Replace the 1-based volatile `gwSessionSeq` counter in Node-RED with a monotonically increasing epoch-millisecond timestamp (`Date.now()`) or track `(gatewayBootId, sessionSeq)` / `gatewaySessionId` in Express instead of bare scalar comparison across restarts.
   - **Rollback:** Revert `fn-handle-auth-result` in `node_red/flows.json` and `handleIngestHeartbeat` in `devices.service.ts`.
   - **Retest Criteria:** Re-run Stage G Scenario 1 (`kill Node-RED -> restart Node-RED -> device reconnects -> send WS heartbeat only -> assert PG status transitions to ONLINE on first heartbeat with 0 STALE_SESSION drops`).

2. **`DEFECT-H7` (HIGH) — Express Singleton `PrismaClient` Fails Permanently (`P1017`) After PostgreSQL Restart**
   - **Location:** [server/src/lib/prisma.ts#L1-L6](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L1-L6) & [server/src/app.ts#L132-L134](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L132-L134) (`/api/health`).
   - **Impact:** After PostgreSQL restarts, Prisma `6.19.3` library engine keeps closed pooled connections and fails `40/40` consecutive HTTP requests with `HTTP 500` (`P1017: Server has closed the connection`) until Express itself is restarted, while `/api/health` keeps returning `200`.
   - **Proposed Fix:** Add Prisma `$on` / connection-error middleware or bounded retry-with-`$disconnect()`/`$connect()` recovery on `P1017`/`P1001` transient errors (idempotent reads + safe pool recycle), and add a readiness check (`SELECT 1`) returning `503` when DB is down (keeping liveness separate or explicit).
   - **Rollback:** Revert [prisma.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L1-L6) and health handler edits.
   - **Retest Criteria:** Re-run Stage H `H7` (`stop PG -> verify clean 503/500 without crash -> start PG -> verify consecutive API queries succeed with HTTP 200 within bounded recovery window without restarting Express`).

### Priority 2 — Medium/High & Medium Integration, Security & Contract Defects

3. **`DEFECT-G2` (MEDIUM/HIGH) — Volatile In-Memory `CommandTracker` & `sampleRingBuffers` Lost on Express Restart**
   - **Location:** [device-protocol.ts#L142-L193](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L193) (`CommandTracker`), [hardware.ws.ts#L59](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L59) (`sampleRingBuffers`), [devices.service.ts#L1150-L1265](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1150-L1265).
   - **Impact:** Express restart wipes all pending/completed commands (`404` on poll, `UNKNOWN_COMMAND_ID` on ACK, risking duplicate `REC_START` retries) and leaves `HardwareDevice.status` falsely `ONLINE`/`STREAMING` in PG until heartbeat/TTL catches up.
   - **Proposed Fix:** Persist `HardwareCommand` lifecycle records (`PENDING`, `SENT`, `ACKNOWLEDGED`, `FAILED`, `TIMEOUT`) in PostgreSQL (or reconcile active device status on Express startup).
   - **Rollback:** Restore in-memory `CommandTracker` path and drop/revert additive command persistence if needed.
   - **Retest Criteria:** Re-run Stage G Scenario 2 (`dispatch command -> restart Express -> poll GET /commands/:commandId returns valid record -> deliver ACK transitions status & sdRecording`).

4. **`DEFECT-E2` (MEDIUM) — Silent `ts_dsp_fallback` on FastAPI `401`/`403` Auth Rejection**
   - **Location:** [qeeg.routes.ts#L163-L170](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L163-L170), [#L338-L356](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L338-L356).
   - **Impact:** Misconfigured `QEEG_INTERNAL_TOKEN` (`401`/`403`) or upstream `400` validation rejections cause `proxyJson()` to return `null` and Express to silently return `HTTP 200` using `ts_dsp_fallback` (`E_NEG5`), masking authentication failure and creating clinical schema divergence (`py_v1_6ch10_asym6_wpli6_glob8` vs `ts_v1_6ch11_glob14`).
   - **Proposed Fix:** Differentiate upstream `401`/`403` (fail closed with `502`/`503` `QEEG_INTERNAL_AUTH_FAILED`) and upstream `400`/`422` (propagate `400` validation error) from genuine network/timeout/`503` unavailability that triggers `ts_dsp_fallback`.
   - **Rollback:** Revert `proxyJson()` error discrimination in `qeeg.routes.ts`.
   - **Retest Criteria:** Re-run Stage E `E_NEG1` (16–31 line CSV must return `400`, not silent TS `200`) and `E_NEG5` (mismatched `QEEG_INTERNAL_TOKEN` must fail closed `502`/`503`, while `E_NEG6` Python-down still triggers `ts_dsp_fallback`).

5. **`DEFECT-F-CLOSE` (MEDIUM) — Node-RED `/ws/hardware` Lacks WS-Close Disconnect Forwarding**
   - **Location:** [flows.json#L35-L58](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L58), [#L1275-L1322](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1322) vs Express [hardware.ws.ts#L620-L641](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L620-L641).
   - **Impact:** On device socket close, Node-RED leaves the stale session alive for `6–11 s` until TTL sweep (`F_CMD_05` returns `200 forwarded=true` on a dead socket), and in-flight commands hit `COMMAND_TIMEOUT` instead of immediate `DEVICE_DISCONNECTED` (`F_CMD_11`).
   - **Proposed Fix:** Wire a Node-RED `status` / WS-close listener (or handle TCP/WS close metadata if exposed by Node-RED `websocket-listener`, or switch gateway WS error/close tracking) to immediately evict `gwSessionsById`/`gwSessionByDevice` and post `OFFLINE` to `/api/devices/ingest/heartbeat`.
   - **Rollback:** Remove disconnect hook wiring in `node_red/flows.json`.
   - **Retest Criteria:** Re-run `F_CMD_05` and `F_CMD_11` (`close WS -> immediate POST /device/command fails with 404/409, and in-flight command fails with DEVICE_DISCONNECTED/DEVICE_OFFLINE before timeout`).

6. **`DEFECT-F-SWEEP` (MEDIUM) — `inj-ttl-sweep` Hardcodes `repeat: "5"`, Ignoring `NODERED_TTL_SWEEP_MS`**
   - **Location:** [flows.json#L1275-L1302](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1302) vs [settings.js#L75](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75), [#L180](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L180).
   - **Impact:** Overriding `NODERED_TTL_SWEEP_MS` (e.g., `2000 ms`) has no effect; actual eviction took `7,764–9,991 ms` instead of `<= 8,000 ms`.
   - **Proposed Fix:** Replace static `inject` cadence with a `1s` or dynamic interval timer inside an `initialize` function node reading `global.get("ttlSweepMs")` (or enforce sub-second `fn-ttl-sweep` gating using `global.get("ttlSweepMs")`).
   - **Rollback:** Restore `"repeat": "5"` on `inj-ttl-sweep` in `node_red/flows.json`.
   - **Retest Criteria:** Re-run `F_HB_03` with `NODERED_HEARTBEAT_TTL_MS=6000` & `NODERED_TTL_SWEEP_MS=2000` and verify eviction completes strictly `<= 8,000 ms`.

7. **`DEFECT-D1` (MEDIUM) — Stage D Intermittent TOCTOU Alert Duplication Race**
   - **Location:** [flows.json#L821-L824](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824) (`sw-gateway-route` concurrent fan-out), [flows.json#L288-L337](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L288-L337) (`fn-eval-alerts`), and [devices.service.ts#L284-L325](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L284-L325) (`createDebouncedAlert()`).
   - **Impact:** A single telemetry frame triggers `POST /api/devices/ingest/telemetry` and `fn-fanout-alerts` -> `fn-eval-alerts` -> `POST /api/devices/ingest/alert` in parallel; both execute unlocked `prisma.deviceAlert.findFirst()` before `create()`, intermittently creating `2` `STROKE_ALERT` rows from `1` frame (`task-90`, whereas sequential `task-104` created `1` row).
   - **Proposed Fix:** Serialize `createDebouncedAlert()` per `(deviceId, code)` using a PostgreSQL transaction advisory lock (`pg_advisory_xact_lock`) or active-alert uniqueness guard, and remove redundant alert generation in Node-RED `fn-eval-alerts` when `/ingest/telemetry` already evaluates identical thresholds ([devices.service.ts#L489-L522](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L489-L522)).
   - **Rollback:** Revert transaction locking in `createDebouncedAlert()` (`devices.service.ts`) and restore `fn-eval-alerts` wiring in `node_red/flows.json`.
   - **Retest Criteria:** Send concurrent burst `STROKE_ALERT` frames through `sw-gateway-route` (and parallel `/ingest/telemetry` + `/ingest/alert` requests) and assert strictly `1` `DeviceAlert` row is persisted within the 30s debounce window across repeated runs.

8. **`DEFECT-BIND` (MEDIUM) — Express Production `app.listen(env.PORT)` Binds All Interfaces**
   - **Location:** [server/src/index.ts#L21](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) & [server/src/config/env.ts#L27-L69](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L27-L69).
   - **Impact:** Unlike Node-RED (`127.0.0.1`) and FastAPI (`127.0.0.1`), Express binds `0.0.0.0` / `::` with no `HOST` env override.
   - **Proposed Fix:** Add `HOST` (`z.string().trim().default('127.0.0.1')` or explicit `0.0.0.0` opt-in for container/LAN deployments) to `env.ts` and pass `app.listen(env.PORT, env.HOST, ...)`.
   - **Rollback:** Remove `HOST` from `env.ts` and `index.ts#L21`.
   - **Retest Criteria:** Boot Express without `HOST` and verify listener binds `127.0.0.1:PORT` only; verify `HOST=0.0.0.0` override when intentionally enabled.

9. **`DEFECT-STATE-BOOT` (MEDIUM) — Unconditional JSON Repository Instantiation & Seed Disk Write in Postgres Mode**
   - **Location:** [state-store.registry.ts#L40-L41](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41), [json-eeg-dataset.repository.ts#L235-L314](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L235-L314), [json-community.repository.ts#L316-L339](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L316-L339).
   - **Impact:** Even when `STATE_STORE_BACKEND=postgres`, `createStateStoreBundle()` constructs both JSON repositories unconditionally; if JSON files do not exist and `NODE_ENV !== 'test'`, seed JSON files are written to disk at boot.
   - **Proposed Fix:** Instantiate `JsonEegDatasetRepository` / `JsonCommunityRepository` lazily only when `config.backend === 'json' || config.backend === 'shadow_verify'`.
   - **Rollback:** Restore eager instantiation in `createStateStoreBundle()`.
   - **Retest Criteria:** Boot Express with `STATE_STORE_BACKEND=postgres`, `STATE_STORE_POSTGRES_OPT_IN=true` in an empty state dir and verify `0` JSON files are created.

### Priority 3 — Low-Severity Contract Drift & Informational Observations

10. **`DEFECT-CM08` (LOW) — `deviceCode` Regex & Max-Length Drift Across Express, Node-RED & Prisma**
    - **Location:** [devices.schemas.ts#L4-L20](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L20), [#L104-L128](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L104-L128), [#L151-L187](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L151-L187); [settings.js#L78](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78); [schema.prisma (`HardwareDevice.deviceCode` `VarChar(40)`)](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma).
    - **Impact:** `createDeviceSchema` forbids dots and caps at `40` chars (`3–40`), `ingestTelemetry/Samples/Alert/Epoch` cap at `40`, while `gatewayVerifyAuthSchema`/`ingestHeartbeatSchema`/`ingestCommandAckSchema` and Node-RED permit dots and `2–64` chars (`41–64` char codes fail DB/ingest after passing gateway auth).
    - **Proposed Fix:** Align all Express schemas and Node-RED `deviceCodeRegex` to a single canonical regex matching the Prisma column constraint (`^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$` if keeping `VarChar(40)`, or migrate `VarChar(64)` consistently).
    - **Rollback:** Revert regex constants in `devices.schemas.ts` and `node_red/settings.js`.
    - **Retest Criteria:** Unit test all device create, WS auth, ingest, heartbeat, and command-ack schemas with identical boundary strings (2, 3, 40, 41, 64 chars, dots, invalid chars) + re-run `vitest.dep2c`.

- **`OBS-C12` (INFO):** [flows.json#L70](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70) & [hardware.ws.ts#L334](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L334) — 197B ADS1299 binary frame has no frame sequence field; duplicate frames append duplicate samples (`C12`). Consider a protocol v2 framed header or rolling hash window if duplicate link retransmission occurs over Wi-Fi.
- **`OBS-SCHEMA` (INFO/LOW):** [schema.prisma#L844-L846](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L844-L846), [#L1129-L1134](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1134) — `NeuralTrainingSample.datasetId` and deferred `EegDataset` back-relations remain unlinked until Stage 7/8 orphan backfill verification; additionally `ingestEpoch` ([devices.service.ts#L669](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L669)), `captureRecordingSession` ([L1473](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1473)), and `fn-buffer-epoch` ([flows.json#L464](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L464)) hardcode `clinicalCategory: 'HARDWARE_BCI'`.

---

## 4. Non-Executed Verification Gates

The following gates could not be executed in the local workstation environment and remain open requirements:

1. **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** — `0` ESP32-ADS1299 boards attached (`COM3/4/7/8/9/10` are Bluetooth virtual serial ports only).
2. **`FIRMWARE COMPILATION: NOT PERFORMED`** — No `pio`, `arduino-cli`, `g++`, or `gcc` compiler installed on workstation.
3. **`DOCKER BUILD: NOT PERFORMED`** — Docker unavailable locally; [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) not built or container-tested.

---

> **STOP — Do NOT proceed to DEP-3. No Git commit/push performed. Awaiting explicit user review and authorization (e.g., DEP-2D.1 defect remediation).**
