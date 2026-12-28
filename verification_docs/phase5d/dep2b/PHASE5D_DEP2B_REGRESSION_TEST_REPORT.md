# Phase 5D-DEP-2B — Regression Test Report

> **Document Scope:** Consolidated build, TypeScript typecheck, unit test suites (`DEP-1` & `DEP-2B`), live `node-red@5.0.12` functional verification, and CI coverage mapping for **Phase 5D-DEP-2B**.
> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**

---

## 1. Verified Facts

- **Build & Static Typechecks:**
  - `npm run typecheck` across `server` and `client` exited `0`.
  - `npm run build` across `server` and `client` exited `0`.
  - `node --check node_red/scripts/run-isolated-nodered.mjs` exited `0`.
- **No-PG Unit Suites:**
  - [vitest.dep1.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep1.config.ts) (`dep1_security.unit.test.ts`): **`16/16` passed**, exit `0`.
  - [vitest.dep2b.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2b.config.ts) ([dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts)): **`32/32` passed**, exit `0` (includes 6 `DEFECT-4` boundary and alert-status assertions added during remediation).
- **Flow Topology & Structural Integrity ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json)):**
  - Expanded from `45` to `62` nodes across `4` tabs.
  - Exactly `1` `websocket in` node (`ws-in-gateway`) attached to `1` `websocket-listener` (`ws-listener-hw` on `/ws/hardware`, not `/ws/esp32`).
  - `9` `http request` nodes (all `senderr: false`), `2` `link out` / `2` `link in` nodes, `4` `catch` nodes, `0` contrib nodes, `0` disabled nodes, and `0` dangling wires.
- **Backend Alert & Telemetry Alignment ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L398-L613)):**
  - `ingestTelemetry` evaluates `isLowBattery = vbatMv > 0 && vbatMv < 3450` (`L399`) and assigns `'CRITICAL'` when `vbatMv < 3350` else `'WARNING'` (`L485`).
  - `ingestAlert` uses `createDebouncedAlert` (30s per-device, per-code unacknowledged window, `L594-L603`) and updates device status to `'ALERT'` only when `severity === 'CRITICAL'` (`L605-L610`).
- **CI & Package Script Coverage Note:**
  - Inspecting [package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L6-L17) and [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L140-L141) confirms `vitest.dep2b.config.ts` is not directly referenced in `server/package.json` or `.github/workflows/ci-quality-gates.yml`. However, [vitest.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.config.ts#L17-L18) uses `include: ['tests/**/*.test.ts']`, so `npm test -w server` in CI executes `dep2b_nodered_reliability.unit.test.ts` (under the CI PostgreSQL `globalSetup`), whereas `vitest.dep2b.config.ts` provides standalone no-PG execution locally.

---

## 2. Implemented Changes

- **Reliability & Pipeline Fixes in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json):**
  - **DEFECT-1 (Single WS Listener & Fan-Out):** Consolidated `3` `websocket in` listeners into `1` (`ws-in-gateway` -> `fn-decode-esp32`), routed non-mutating decoded clones via `sw-gateway-route`, `fn-fanout-alerts` (`link-out-alerts` -> `link-in-alerts` -> `fn-eval-alerts`), and `fn-fanout-epoch` (`link-out-epoch` -> `link-in-epoch` -> `fn-buffer-epoch`).
  - **DEFECT-2 (Epoch Rate Alignment):** `fn-decode-esp32` computes effective post-decimation WS sample rate and `fn-buffer-epoch` validates effective rates (`125..4000` SPS), resets the buffer on mid-stream rate changes, and formats 4s 8-channel CSV epochs.
  - **DEFECT-3 (HTTP Status Guards & Catch Isolation):** Added `fn-http-status-check-gw`, `fn-http-status-check-alerts`, `fn-http-status-check`, `fn-http-status-check-epoch`, `fn-http-status-check-sim`, updated `fn-wrap-epoch`, and wired `4` `catch` nodes (`catch-gateway`, `catch-alerts`, `catch-epoch`, `catch-sim`) to safe error loggers (`fn-catch-*`) with all `9` `http request` nodes set to `senderr: false`.
  - **DEFECT-5 (197B Binary Parser Robustness):** Hardened `fn-decode-esp32` byte-level frame resynchronization (`0xA5 0xC2 0x11 0xD3 ... 0x5A`), split-packet reconstruction, concatenated frame handling, non-finite Float32 rejection (`NaN`/`Infinity`), and remainder buffer capping.
- **Backend & Unit Test Suite Additions:**
  - Updated [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L399-L485) so `LOW_BATTERY` thresholds (`< 3350` mV `CRITICAL`, `3350..3449` mV `WARNING`, `>= 3450` mV none) match `fn-eval-alerts`.
  - Created [vitest.dep2b.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2b.config.ts#L1-L17) (standalone no-PG config) and [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1-L1287) (`32` unit assertions covering `DEFECT-1`..`DEFECT-5` and `DEP-1` security checks).

---

## 3. Tests Actually Executed

- **TypeScript & Bundle Builds:**
  - `npm run typecheck` (`server` + `client`): **Passed** (exit `0`).
  - `npm run build` (`server` + `client`): **Passed** (exit `0`).
- **Vitest Unit Suites (No-PG):**
  - `vitest.dep1.config.ts`: **`16/16` passed** (exit `0`).
  - `vitest.dep2b.config.ts`: **`32/32` passed** (exit `0`), broken down across:
    - `DEFECT-1` (`3` tests: single WS listener reachability, non-mutation of `msg.payload`/Buffer, alert rule & 30s debounce evaluation).
    - `DEFECT-2` (`13` tests: `6` parameterized valid rate/decimation cases `250..4000` SPS, `5` parameterized invalid rate rejections `-1, 0, 99999, NaN, 'bad'`, incomplete flush rejection, mid-buffer rate-change reset).
    - `DEFECT-3` (`2` tests: bounded `httpRequestTimeout` in `settings.js`, `fn-http-status-check` & `fn-wrap-epoch` 200 JSON vs HTTP/HTML/error-envelope rejection).
    - `DEFECT-4` (`4` tests covering `6+` boundary assertions with mocked Prisma: 30s debounce & expiry, `3300`/`3400` alignment, explicit `3349 CRITICAL`/`3350 WARNING`/`3449 WARNING`/`3450 none` boundaries, distinct alert code within 30s & `WARNING` not setting `status='ALERT'`).
    - `DEFECT-5` (`7` tests: valid 197B `6x8`, invalid/truncated drop, 2x concatenated 197B, split across 2 WS messages, corrupted prefix `offset += 1` resync, `NaN`/`Infinity` rejection, oversized remainder cap & recovery).
    - `DEP-1` (`3` tests: `settings.js` loopback/admin/middleware `503`/`401`/`next`, `fn-build-cmd` `[null, msg]` gating, `fn-gateway-status` `503`/`401`/`200` + zero hardcoded secret fallbacks).
- **Launcher CLI Checks:**
  - `node --check node_red/scripts/run-isolated-nodered.mjs`: exit `0`; `--help`: `0`; `--mode invalid`: `1`; missing secret `start`: `1`; missing secret `health`: `1`; `stop-note`: `0`.
- **Live `node-red@5.0.12` Runtime Verification (Boot 1 & Boot 2 vs Ephemeral Mock Express Server):**
  - Boot 1 verified startup (`0` missing nodes, `0` flow errors, `Admin UI disabled`, `GET /` `404`, TCP `127.0.0.1:1880`), `/gateway/status` (`401`/`401`/`200`), `/device/command` (`401`/`401`/`400`/`400`/`200` `"MKR"`, `0` leaked WS frames on rejected calls, `200` fallback on whitespace `deviceCode`), `DEFECT-1` (`5` telemetry posts with secret match, `3300` CRITICAL, 30s duplicate suppression, `3400` WARNING, `STROKE_ALERT` CRITICAL, `LEAD_OFF` WARNING), `DEFECT-5` (`197B`, stray `0xA5` prefix resync, `2x197B`, `80B+117B` split, `NaN` Float32 rejection), `DEFECT-2` (`1000`/`2000` -> `500` SPS `2000` samples = `4s`, invalid rates `0`/`-1`/`99999` rejected), `DEFECT-3` (`400`/`401`/`403`/`500`/malformed HTML/error JSON/`6500ms` `ETIMEDOUT`/`ECONNREFUSED` all dropped with runtime alive), and clean log audit.
  - Boot 2 (empty `NODERED_INGEST_SECRET`) verified `GET /` (`404`), `/gateway/status` (`503`), `/device/command` (`503`), and `0` WS messages emitted.

---

## 4. Tests Not Executed

- **PostgreSQL-Backed Backend Unit & Integration Suites (`npm test -w server` / `vitest.isolated.config.ts`):** **Not executed** because PostgreSQL is prohibited from running during this phase (`PG_PROC=0`, `TCP_5432=False`). `DEFECT-4` backend tests ran against mocked Prisma (`vi.spyOn`) rather than live PostgreSQL.
- **Docker Container Build & Healthcheck:** **Not executed** (Docker unavailable on workstation).
- **Live End-to-End Integration (`Express :4000` + `FastAPI qEEG :8001` + Physical ESP32-ADS1299 + React `HardwareDevicePanel.tsx`):** **Not executed** (out of DEP-2B scope).
- **Tab 4 Simulator (`tab-esp32-simulator`) Live Inject Execution:** Only static flow/HTTP-guard inspection was verified; manual inject button triggering in live Node-RED was not exercised against Express `:4000`.

---

## 5. Known Limitations

- **Mocked Prisma in `DEFECT-4` Unit Tests:** [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L716-L1038) validates `ingestTelemetry` and `ingestAlert` logic via `vi.spyOn(prisma.*)` and `vi.useFakeTimers()`, so real PostgreSQL constraint/transaction behavior is deferred until CI or an isolated PG run.
- **`vm` Execution vs Live Runtime for Node-RED Functions:** Unit tests execute extracted Node-RED `function` node code in Node `vm` sandboxes, which was complemented—but not replaced for all edge cases like Tab 4 inject triggers—by live `node-red@5.0.12` Boot 1 & Boot 2 tests against a mock Express HTTP server.
- **Standalone Config Not Wired in `server/package.json`:** Developers wanting to run the no-PG DEP-2B suite locally must invoke `npx vitest run --config vitest.dep2b.config.ts` directly, while CI `npm test -w server` runs the same test file under `vitest.config.ts`.
- **Minor Behavior Note (`fn-build-cmd`):** Preserves DEP-1 fallback to `NL-HOLTER-01` (`200`) on empty/whitespace `deviceCode`.

---

## 6. Remaining Blockers

- **PostgreSQL CI Execution Required for Full Backend Verification:** `npm test -w server` and `vitest.isolated.config.ts` must run in a PostgreSQL-enabled CI environment (`.github/workflows/ci-quality-gates.yml`) before claiming live DB integration coverage.
- **Downstream Phase Dependencies:** `DEFECT-6` (WS command ACK, ping/TTL offline detection, targeted `_session`) and firmware/UI alignment remain deferred to **DEP-2C** and **DEP-3**, gated on explicit user authorization.
