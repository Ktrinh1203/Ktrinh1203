# Phase 5D-DEP-2C — Regression Test Report

> **Document Scope:** Consolidated TypeScript typecheck/build, Python syntax compilation, No-PG Vitest regression and protocol suites (`DEP-1`, `DEP-2B`, `DEP-2C`), live `node-red@5.0.12` integration runs, contract fixes, and non-executed scope for **Phase 5D-DEP-2C**.
> **Final Gate Status:** **`APPROVED WITH RESTRICTIONS`**
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `statusShortCount=126` pre-docs)
> **Live Validation Artifact:** [phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json)

---

## 1. Verified Facts

- **Static Compilation & Syntax Checks (Freshly Executed):**
  - `npm run typecheck` (`server`): **Passed**, exit `0`.
  - `npm run build` (`server`): **Passed**, exit `0`.
  - `python -m py_compile hardware/src/neurolink_bridge.py`: **Passed**, exit `0`.
- **No-PG Vitest Unit & Contract Suites (Freshly Executed):**
  - [vitest.dep1.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep1.config.ts): **`16/16` passed**, exit `0` ([dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts)).
  - [vitest.dep2b.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2b.config.ts): **`32/32` passed**, exit `0` ([dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts)).
  - [vitest.dep2c.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2c.config.ts): **`30/30` passed**, exit `0` ([dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts)).
- **Live `node-red@5.0.12` Runtime Verification:**
  - **Boot Run 1 (`NODERED_INGEST_SECRET` configured):** Startup clean (`missingNodeLines: 0`, `flowErrorLinesBoot: 0`, `bindHost: "127.0.0.1:1880"`, `getRootStatus: 404`, `gatewayStatusValid: 200`), **Scenarios S1–S12 ALL PASS**, `logAudit` clean (`secretLeakCount: 0`, `csvLeakCount: 0`, `tailStderr: []`).
  - **Boot Run 2 (`NODERED_INGEST_SECRET` unset):** Fail-closed verified (`getRootStatus: 404`, `gatewayStatus: 503`, `deviceCommandStatus: 503`, `wsMsgsReceived: 0`).
- **Node-RED Flow Structural Audit ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323)):**
  - `69` total nodes across `4` tabs, `12` `http request` nodes (all `senderr: false`), `0` occurrences of `NL-HOLTER-01`, `0` dangling wires.

---

## 2. Two Real Contract Bugs Caught & Fixed (28/30 -> 30/30)

During Wave 4A execution of `dep2c_device_protocol.unit.test.ts`, two cross-boundary contract mismatches failed (`28/30`) and were fixed before re-running to `30/30`:

1. **`verify-auth` Response Envelope & Case-Insensitive `deviceCode` Alignment:**
   - **Defect Found:** Express `POST /api/devices/gateway/verify-auth` returned `{ verified: true, deviceId, deviceCode }` without `ok: true`, while Node-RED `fn-handle-auth-result` required `body.ok === true && body.verified === true` and strict case-sensitive `deviceCode` equality.
   - **Fix Applied:** Added `ok: result.verified` in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L148-L155) and normalized `deviceCode` case-insensitively in `fn-handle-auth-result` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1196-L1215)) and `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L184)).
   - **Regression Guard:** Locked by [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L510-L539).
2. **`OFFLINE` Heartbeat Status Stripping:**
   - **Defect Found:** `ingestHeartbeatSchema` / `handleIngestHeartbeat` did not accept and apply `status: 'OFFLINE'` emitted by Node-RED `fn-ttl-sweep`, causing gateway-evicted devices to remain `ONLINE` in Express.
   - **Fix Applied:** Added `status: z.enum(['ONLINE', 'STREAMING', 'OFFLINE']).optional()` in [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L173-L187) and explicit `input.status === 'OFFLINE'` handling (with active-WS-session protection and `commandTracker.failByDeviceDisconnect`) in [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1060-L1102).
   - **Regression Guard:** Locked by [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L982-L1020).

---

## 3. Transparent Regression Test Updates (`DEP-1` & `DEP-2B`)

Because DEP-2C eliminated anonymous/unauthenticated WS sessions and plaintext/default-device commands in `fn-build-cmd`, two pre-existing mock fixtures were updated strictly to supply valid authenticated session state and validate the new structured `cmd` envelope without weakening any security or reliability assertions:

1. **DEP-1 `fn-build-cmd` Test ([dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L322-L392)):**
   - Updated to inject `gwSessionByDevice` and `gwSessionsById` (`authenticated: true`, `sessionSeq: 1`, `lastSeenAt`) and assert `resValid[0]._session` matches `wsSession` alongside `{ type: 'cmd', deviceCode: 'NL-HOLTER-01', command: 'STATUS' }` + non-empty `commandId`. All `503`/`401` fail-closed checks remain identical.
2. **DEP-2B Mock Session Helper & `fn-build-cmd` Test ([dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L125-L175), [L1271-L1335](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1271-L1335)):**
   - Updated `createNodeContext` to populate authenticated session state (`gwSessionsById`, `gwSessionByDevice`, `sessionSeq: 1`) when `defaultDeviceCode` is provided, and updated the `fn-build-cmd` valid-secret assertion to check targeted `_session` and structured `{ type: 'cmd', commandId, deviceCode, command }` payload. All `DEFECT-1`..`DEFECT-5` and `DEP-1` regression checks remain intact.

---

## 4. Tests Actually Executed

### 4.1 Unit & Static Suite Summary

| Suite / Command | Config / Target | Result | Coverage Highlights |
|---|---|---|---|
| `npm run typecheck` | `server` (`tsc --noEmit`) | **PASS** (exit `0`) | Full strict TypeScript check across `src/` & `tests/` |
| `npm run build` | `server` (`tsc -p tsconfig.build.json`) | **PASS** (exit `0`) | Clean JS compilation to `server/dist/` |
| `python -m py_compile` | [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py) | **PASS** (exit `0`) | Syntax & bytecode verification of updated Python WS client/server |
| `npx vitest run --config vitest.dep1.config.ts` | [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts) | **`16/16` PASS** (exit `0`) | Node-RED `settings.js`/`flows.json` gating, `/ws/hardware` Origin & header auth, CSP, `wifiSetCommand`, `qeeg` internal token proxy |
| `npx vitest run --config vitest.dep2b.config.ts` | [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts) | **`32/32` PASS** (exit `0`) | `DEFECT-1` single-WS fan-out & alerts, `DEFECT-2` decimation rates, `DEFECT-3` HTTP guards, `DEFECT-4` battery boundaries, `DEFECT-5` 197B framing, `DEP-1` checks |
| `npx vitest run --config vitest.dep2c.config.ts` | [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts) | **`30/30` PASS** (exit `0`) | Pillar 1 Auth (`7`), Pillar 2 Command ACK (`7`), Pillar 3 Heartbeat/TTL/Epoch (`6`), Pillar 4 Session Targeting/Isolation (`2`), Pillar 5 Identity & Zero-Fallback (`8` incl. `6` parameterized) |

### 4.2 Live `node-red@5.0.12` Verification Matrix ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json))

| Run / Scenario | What Was Tested | Observed Result |
|---|---|---|
| **Boot 1 Startup** | Isolated `node-red@5.0.12` on `127.0.0.1:1880` | **PASS** — `0` missing nodes, `0` flow errors, `GET /` `404`, `/gateway/status` `401`/`401`/`200` |
| **S1 Unauthenticated Block** | Unauthenticated telemetry/samples over WS | **PASS** — `auth_result ok:false error:"UNAUTHENTICATED"`, `telemetryDelta: 0`, `samplesDelta: 0` |
| **S2 Invalid Key & Impersonation** | Bad key and cross-device key in `auth` frame | **PASS** — `error:"UNAUTHORIZED"` for both, `telemetryDelta: 0` |
| **S3 Valid Dual Auth** | Concurrent `SIM-DEV-A` & `SIM-DEV-B` auth | **PASS** — `sessionSeq: 1` & `2`, `heartbeatTtlMs: 4000` |
| **S4 Post-Auth Identity Mismatch** | Authenticated session claiming wrong `deviceCode` | **PASS** — `telemetryDelta: 0`, `heartbeatDelta: 0`, `ackDelta: 0` |
| **S5 Session Targeting** | Invalid/unknown commands & `SIM-DEV-A` vs `SIM-DEV-B` | **PASS** — `400`/`400`/`404` (`wsAfterInvalid: 0`); `200` on `A`/`B` with `bLeakCount: 0`, `aLeakCount: 0` |
| **S6 Command ACK Relay** | Valid ACK + spoofed ACK from `SIM-DEV-B` | **PASS** — `ACKNOWLEDGED` (`hasSecretMatch: true`, `sessionSeq: 1`), `spoofAckDelta: 0` |
| **S7 DEFECT-1 Alert Regression** | `LOW_BATTERY` (`3300 mV` -> `CRITICAL`) | **PASS** — `telemetryCount: 2`, `alertCount: 1` |
| **S8 DEFECT-5 Interleaved Binary** | Split/interleaved 197B frames across `A` and `B` | **PASS** — `6` samples each (`100..` vs `200..`), zero cross-session bleed |
| **S9 DEFECT-2 Epoch Rate** | 4s epoch accumulation at `500 Hz` | **PASS** — `csvLineCount: 2001`, `epochSampleCount: 2000`, `epochSampleRateSps: 500` |
| **S10 DEFECT-3 Error & Timeout** | HTTP `500` & timeout on `/api/qeeg/analyze-csv` | **PASS** — `epochsPersisted: 0`, `nodeRedAlive: true`, `secretLeakCount: 0`, `csvLeakCount: 0` |
| **S11 Session Replacement** | Second WS auth for `SIM-DEV-A` (`a2SessionSeq: 3`) | **PASS** — `session_replaced` sent to old socket; `a1CmdCount: 0`, `staleHbDelta: 0`, `staleTelDelta: 0` |
| **S12 Heartbeat & TTL Sweep** | Silence `SIM-DEV-B` beyond TTL while `SIM-DEV-A` stays active | **PASS** — `SIM-DEV-B` evicted (`OFFLINE` at `7054 ms`, post-TTL cmd `404`), `SIM-DEV-A` cmd `200`, `connectedDevicesAfterTtl: 1` |
| **Boot 2 Fail-Closed** | Start with unset `NODERED_INGEST_SECRET` | **PASS** — `/gateway/status` `503`, `/device/command` `503`, `wsMsgsReceived: 0` |

---

## 5. Minor Observations & Architecture Scope

- **Static `inj-ttl-sweep` Interval:** `inj-ttl-sweep` in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1303) uses `"repeat": "5"` (`5000 ms`) rather than dynamically reading `NODERED_TTL_SWEEP_MS`; verified in S12 that `SIM-DEV-B` was evicted at `7054 ms` (`> 5500 ms`) as expected.
- **In-Memory Protocol State:** `CommandTracker` and `SessionEpochGuard` in [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L510) operate strictly in-memory with zero Prisma schema or migration edits.

---

## 6. Tests Not Executed

- **PHYSICAL HARDWARE HIL: NOT PERFORMED** (`0` physical ESP32-ADS1299 adapters attached; only 6 Bluetooth virtual COM ports present).
- **FIRMWARE COMPILATION: NOT PERFORMED** (no `pio`, `arduino-cli`, `g++`, `clang`, or `gcc` toolchain on host).
- **PostgreSQL-Backed Backend Suites (`npm test -w server` / `vitest.isolated.config.ts`):** Not executed (`PG_PROC=0`, `TCP_5432=False`, `STATE_STORE_BACKEND` unset).
- **Docker Container Build (`node_red/Dockerfile`):** Not executed (`dockerAvailable: false`).
