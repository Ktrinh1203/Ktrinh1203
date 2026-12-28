# Phase 5D-DEP-2C Session Targeting & Multi-Device Isolation Report

**Final Gate Status:** `APPROVED WITH RESTRICTIONS`
**Focus Area:** Strict `_session` Command Routing, Multi-Device Concurrency Isolation, Per-Session 197-Byte Binary Framing & Zero Broadcast Leakage
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `statusShortCount=126` pre-docs)

---

## 1. Multi-Device Session Routing & Binary Isolation Architecture

Prior to DEP-2C, Node-RED `websocket out` lacked strict `_session` targeting and binary frame reassembly risked cross-client contamination if buffers were shared. DEP-2C isolates both control-plane replies/commands (`_session`) and data-plane binary/sample buffers (`gwRxBySession[sessionId]`, `gwRateByDevice[deviceCode]`, `gwEpochByDevice[deviceCode]`) across concurrent devices.

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f9fafb',
    'tertiaryColor': '#ffffff',
    'mainBkg': '#ffffff',
    'nodeTextColor': '#000000',
    'clusterBkg': '#f8fafc',
    'clusterBorder': '#94a3b8',
    'textColor': '#000000',
    'edgeLabelBackground': '#ffffff'
  },
  'flowchart': {
    'curve': 'basis',
    'nodeSpacing': 50,
    'rankSpacing': 60
  }
}}%%
flowchart LR
  CMD["Express / Client<br/>POST /device/command {deviceCode, command}"] --> BUILD["fn-build-cmd<br/>Lookup gwSessionByDevice[deviceCode] -> target._session"]
  BUILD -->|"Valid & Online"| WSOUT["ws-out-cmd<br/>Targeted _session only (Zero Broadcast)"]
  BUILD -->|"Missing / Offline"| HTTPERR["http-resp-cmd<br/>400 / 404 / 409"]
  WSOUT -->|"cmd envelope"| DEVA["Device A (_session A)"]
  WSOUT -.->|"Zero Leakage"| DEVB["Device B (_session B)"]

  DEVA -->|"Split 197B frames"| RXA["gwRxBySession[sessA]"]
  DEVB -->|"Split 197B frames"| RXB["gwRxBySession[sessB]"]
  RXA -->|"Samples tagged SIM-DEV-A"| EPOCHA["gwEpochByDevice[SIM-DEV-A]"]
  RXB -->|"Samples tagged SIM-DEV-B"| EPOCHB["gwEpochByDevice[SIM-DEV-B]"]
```

---

## 2. Verified Facts

- **Strict `_session` WebSocket Output in Node-RED ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L185-L218), [#L1264-L1274](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1264-L1274)):**
  - `ws-out-cmd` receives `{ payload: JSON.stringify(envelope), _session: target._session }` from `fn-build-cmd` (output 1); `ws-out-gateway-reply` receives `{ payload, _session }` from `fn-decode-esp32` / `fn-handle-auth-result`. Because `_session` is explicitly set on every outbound WebSocket message, Node-RED routes exclusively to the matching socket without broadcasting to other connected devices.
- **Per-Session Binary Reassembly (`gwRxBySession`):**
  - `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L85)) stores partial `197`-byte ADS1299 binary frame remainders keyed strictly by `sessionId` (`gwRxBySession[sessionId]`, bounded at `MAX_REMAINDER = 197 * 20 = 3940` bytes), preventing interleaved TCP/WS chunks from Device A and Device B from corrupting each other.
- **Direct Express WS Session Isolation ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L229-L264)):**
  - `sendStructuredCommandToWsDevice(deviceId, envelope)` resolves the unique `LiveWsClient` in `activeSessionsByCode`, verifies `!target.closed && sessionEpochGuard.isCurrent(target.deviceCode, target.sessionId)`, and writes only to `target.socket`.

---

## 3. Implemented Changes

- **Node-RED `POST /device/command` Validation & Targeting (`fn-build-cmd`):**
  - Enforces `x-nodered-secret` (`503` if unconfigured, `401` on mismatch via constant-time `safeEqual`).
  - Rejects invalid/empty `deviceCode` with `400 INVALID_DEVICE_CODE`, invalid/empty/multiline `command` with `400 INVALID_COMMAND`, unconnected devices with `404 DEVICE_NOT_CONNECTED`, and TTL-expired sessions with `409 DEVICE_OFFLINE` (evicting the expired session atomically).
  - Case-normalizes lookup or requires canonical `deviceCode` match (`target.deviceCode === deviceCode`) and returns `200 { ok: true, forwarded: true, commandId, deviceCode, sessionSeq, command }` while pushing the `cmd` envelope solely to `target._session`.
- **Per-Device Alert & Epoch Pipeline Isolation:**
  - Tab 2 (`fn-eval-alerts`) and Tab 3 (`fn-buffer-epoch` / `fn-wrap-epoch`) require explicit validated `deviceCode` (zero `NL-HOLTER-01` fallback) and key rolling buffers/rate state by `deviceCode` (`gwEpochByDevice`, `gwRateByDevice`).
- **Node-RED `ws-listener-hw` Topology Integrity:**
  - Exactly `1` `websocket-listener` (`ws-listener-hw` on `/ws/hardware`) and `1` `websocket in` (`ws-in-gateway`) exist across all 4 tabs; Tabs 2 and 3 receive cloned telemetry/sample messages via `link out` / `link in` nodes.

---

## 4. Tests Executed (with Evidence)

- **`vitest.dep2c` Section 4 ([dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L1158-L1254)):**
  - Part of **`30/30` PASS** (exit `0`):
    - Commands routed strictly to target `_session` across two concurrent authenticated devices with zero cross-device leakage.
    - Interleaved split 197-byte binary frames across `DEV-A` and `DEV-B` isolated cleanly via `gwRxBySession`.
- **Live `node-red@5.0.12` Validation ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L62-L136)):**
  - **Scenario 5 (`scenario5_sessionTargeting`):** PASS — empty/invalid `deviceCode` -> `400`, unknown device -> `404`, `wsAfterInvalid: 0`; command to `SIM-DEV-A` -> `200` with `bLeakCount: 0`; command to `SIM-DEV-B` -> `200` with `aLeakCount: 0`.
  - **Scenario 8 (`scenario8_defect5InterleavedBinary`):** PASS — interleaved split binary frames produced `samplesACount: 6` (`firstRowA[0]=100`) and `samplesBCount: 6` (`firstRowB[0]=200`) with zero cross-channel bleed.
  - **Scenario 9 (`scenario9_defect2EpochRate`):** PASS — 4 s epoch emitted with `samplingRateHz: 500`, `csvLineCount: 2001`, `epochSampleCount: 2000`, `epochSampleRateSps: 500`.
  - **Scenario 10 (`scenario10_defect3ErrorAndTimeout`):** PASS — downstream `/api/qeeg/analyze-csv` `500` and `ETIMEDOUT` produced `epochsPersisted: 0`, `nodeRedAlive: true`, `gatewayStatus: 200`, `secretLeakCount: 0`, `csvLeakCount: 0`.

---

## 5. Tests Not Executed

- **PHYSICAL HARDWARE HIL: NOT PERFORMED** (0 USB-UART/ESP32 adapters; 6 Bluetooth COM ports).
- **FIRMWARE COMPILATION: NOT PERFORMED** (no `pio`/`arduino-cli`/`g++`/`clang`/`gcc`).

---

## 6. Known Limitations, Remaining Blockers & Compatibility Impact

- **Known Limitations:** `fn-build-cmd` compares `target.deviceCode !== deviceCode` directly after `fn-handle-auth-result` canonicalizes `target.deviceCode` from Express `verify-auth` response; callers passing lowercase variations when `HardwareDevice.deviceCode` is uppercase must pass the canonical `deviceCode` (Express `sendDeviceCommand` automatically passes `device.deviceCode` from DB).
- **Remaining Blockers:** Multi-device concurrent physical ESP32 HIL run on a shared Wi-Fi AP to validate concurrent hardware binary framing and `_session` command isolation under RF sleep/wakeup conditions.
- **Compatibility Impact:** Eliminates accidental command broadcasts to unrelated connected devices and prevents split-frame binary corruption in multi-device deployments; no breaking impact on well-behaved single-device or multi-device clients providing explicit `deviceCode`.
