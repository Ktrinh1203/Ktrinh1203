# Phase 5D-DEP-2D — Command, Session & Heartbeat/TTL Integration Report (Doc 6)

**Audit Run Timestamp:** `2026-12-27T06:57:23.829Z` – `2026-12-27T06:59:44.728Z` (Stage F)  
**Target Stack:** Isolated `127.0.0.1` (`PG:15432` `pbl4_web_dep2d_test`, `qEEG:18001`, `Express:14000`, `Node-RED:11880`)  
**Stage F Configured Protocol Env:** `NODERED_HEARTBEAT_TTL_MS=6000`, `NODERED_TTL_SWEEP_MS=2000`, `DEVICE_COMMAND_TIMEOUT_MS=3000`  
**Stage F Verdict:** **PASS WITH DEFECTS (`DEFECT-F-SWEEP` MEDIUM, `DEFECT-F-CLOSE` MEDIUM)**  
**Overall Phase 5D-DEP-2D Gate:** **`NOT READY`** *(Honest Gate: `DEFECT-G1` HIGH, `DEFECT-H7` HIGH, `DEFECT-D1` MEDIUM, `DEFECT-E2` MEDIUM, `DEFECT-F-SWEEP` MEDIUM, `DEFECT-F-CLOSE` MEDIUM, `DEFECT-G2` MEDIUM/HIGH, `DEFECT-BIND` MEDIUM, `DEFECT-STATE-BOOT` MEDIUM, `DEFECT-CM08` LOW)*

---

## 1. Executive Summary

Stage F evaluated real runtime command dispatch/ACK state transitions, multi-device WebSocket session isolation, and heartbeat TTL expiration across **Node-RED (`127.0.0.1:11880`)**, **Express (`127.0.0.1:14000`)**, and **PostgreSQL (`127.0.0.1:15432`)**:

- **Commands (`F_CMD_01`–`F_CMD_11`):** **11/11 PASS**. Confirmed `sdRecording` remains `false` on `SENT` and flips to `true` only after `ACKNOWLEDGED` (`REC_START`) and back to `false` on `REC_STOP`; validated `3,000ms` timeout (`SENT` -> `TIMEOUT`), `DUPLICATE_ACK`, `UNKNOWN_COMMAND_ID`, `DEVICE_IDENTITY_MISMATCH`, `LATE_ACK`, and `WS_DIRECT` immediate `DEVICE_DISCONNECTED` failure.
- **Sessions (`F_SESS_01`–`F_SESS_06`):** **6/6 PASS**. Concurrent `SIM-DEP2D-A` and `SIM-DEP2D-B` sessions had `0` cross-device command leaks; reconnect sent `session_replaced` to the prior socket and blocked stale session overwrites via WS `UNAUTHENTICATED` and Express `STALE_SESSION`.
- **Heartbeat & TTL (`F_HB_01`–`F_HB_08`):** **8/8 PASS** functionally, while **exposing two real gateway timing/disconnect defects**:
  1. **`DEFECT-F-SWEEP` (MEDIUM):** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1288) (`inj-ttl-sweep`) hardcodes static `"repeat": "5"` (`5,000ms`), completely ignoring `NODERED_TTL_SWEEP_MS=2000` (`global.get("ttlSweepMs")` in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75)). Measured TTL eviction times were **`7,764ms` (`+1,764ms` above 6s TTL)** in Trial 1 and **`9,991ms` (`+3,991ms` above 6s TTL)** in Trial 2, exceeding the `8,000ms` (`6,000 + 2,000`) env-configured bound.
  2. **`DEFECT-F-CLOSE` (MEDIUM):** Node-RED `/ws/hardware` lacks a TCP/WS close disconnect listener. Immediately after Node-RED WS close, `POST /device/command` still returns `200 forwarded=true` (`SENT`) until the delayed TTL sweep evicts the dead session (`6–11s`), and in-flight `NODERED_HTTP` commands expire at `3,000ms` (`TIMEOUT` / `COMMAND_TIMEOUT`) instead of failing immediately with `DEVICE_DISCONNECTED`.

---

## 2. Command & TTL State Flow Diagram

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
    OP["POST /api/devices/:id/command\nCommandTracker.create() -> PENDING"] -->|"Direct WS Connected"| WSD["WS_DIRECT\nsent -> SENT"]
    OP -->|"No Direct WS"| NRH["POST Node-RED /device/command\nfn-build-cmd -> SENT"]
    WSD -->|"WS Close Hook\nunregisterClient()"| FDISC["FAILED\nDEVICE_DISCONNECTED"]
    NRH -->|"WS Close (No Hook)\nDEFECT-F-CLOSE"| STALE["Stale WS in gwSessionsById\nStill returns 200 SENT"]
    STALE -->|"3000ms Command Timeout"| TMO["TIMEOUT\nCOMMAND_TIMEOUT"]
    STALE -->|"5s Static inj-ttl-sweep\nDEFECT-F-SWEEP (7.76s-9.99s)"| EVICT["Evicted -> 404/409 FAILED\nPG status = OFFLINE"]
    NRH -->|"Device ACK < 3000ms"| ACK["ACKNOWLEDGED\nsdRecording updated"]
```

---

## 3. Code & Contract Anchors Verified

| Component | File & Anchor | Behavior Observed |
| :--- | :--- | :--- |
| Express Command Dispatch | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1162-L1265) | `sendDeviceCommand()` creates `CommandRecord`, tries `WS_DIRECT` first, then `POST ${NODERED_URL}/device/command` with `x-nodered-secret` and `Math.min(3000, commandTimeoutMs)` timeout. |
| Express Command Status | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1147-L1160) | `getDeviceCommandStatus()` calls `commandTracker.sweepTimeouts()` before reading `CommandTracker`. |
| Express ACK & SD State | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L928-L936), [#L1000-L1033](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1000-L1033) | `onCommandAckAccepted()` updates `HardwareDevice.sdRecording` in PG only when `status === 'ACKNOWLEDGED'` for `REC_START`/`REC_STOP`. |
| Express Direct WS Close | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L620-L641) | `unregisterClient()` clears active session on socket close, fails pending commands (`DEVICE_DISCONNECTED`), and sets PG `OFFLINE`. |
| Node-RED Command Forwarder | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L168-L189) | `fn-build-cmd` checks `gwSessionByDevice[deviceCode]`; evicts only if `now - lastSeenAt > heartbeatTtlMs` (`409 DEVICE_OFFLINE`), otherwise forwards `200` even if underlying TCP socket already closed. |
| Node-RED TTL Config vs Inject | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75), [#L180](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L180) vs [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1308) | `settings.js` clamps `NODERED_TTL_SWEEP_MS` into `global.ttlSweepMs`, but `inj-ttl-sweep` hardcodes `"repeat": "5"` and `fn-ttl-sweep` only runs when triggered by that 5s inject. |

---

## 4. Test Results Breakdown

### 4.1 Command Lifecycle & ACK Validation (`11/11 PASS`)

| ID | Test Case | Result | Observed Evidence |
| :--- | :--- | :---: | :--- |
| `F_CMD_01` | `REC_START` state gating | **PASS** | `dispatchStatus: "SENT"`, `via: "NODERED_HTTP"`, `sdRecordingWhenSent: false` -> after ACK: `statusAfterAck: "ACKNOWLEDGED"`, `sdRecordingAfterAck: true`. |
| `F_CMD_02` | Missing device identity on ACK | **PASS** | `HTTP 400` (`VALIDATION_ERROR`, `"deviceCode hoặc deviceId là bắt buộc"`). |
| `F_CMD_03` | Invalid device identity | **PASS** | Bad UUID cmd `400`, unknown UUID cmd `404`, bad code ACK `400`, unknown code ACK `404`. |
| `F_CMD_04` | Command timeout (`3000ms`) | **PASS** | `STATUS` (`cmd-d9680652...`): `SENT` at `06:57:25.550Z` -> `TIMEOUT` (`COMMAND_TIMEOUT`) at `06:57:28.552Z` (`expiresAt: 06:57:28.550Z`). |
| `F_CMD_05` | Disconnected device send failure | **PASS** *(w/ `DEFECT-F-CLOSE`)* | Immediately after WS close (pre-TTL): Node-RED returned `SENT` (`NODERED_HTTP`). After TTL eviction: `POST` returned `ok: false, via: "OFFLINE", status: "FAILED"`, poll `errorCode: "DISPATCH_FAILED", detail: "NODERED_HTTP_409"`. |
| `F_CMD_06` | `REC_STOP` ACK success | **PASS** | `status: "ACKNOWLEDGED"`, `detail: "OK"`, `sdRecordingAfterStop: false`. |
| `F_CMD_07` | Duplicate ACK rejection | **PASS** | `ok: false, accepted: false, reason: "DUPLICATE_ACK"` on replay of `cmd-87ffdc76...`. |
| `F_CMD_08` | Unknown `commandId` ACK | **PASS** | `ok: false, accepted: false, reason: "UNKNOWN_COMMAND_ID", record: null`. |
| `F_CMD_09` | Cross-device ACK spoof | **PASS** | `reason: "DEVICE_IDENTITY_MISMATCH"`; `SIM-DEP2D-A` `LED_ON` remained `SENT`. |
| `F_CMD_10` | Late ACK after timeout | **PASS** | `reason: "LATE_ACK"`, `status: "TIMEOUT"`, `timedOutAt: 06:57:38.274Z`, `lateAckAt: 06:57:38.748Z`, `errorCode: "COMMAND_TIMEOUT"`. |
| `F_CMD_11` | Disconnect while command `SENT` | **PASS** *(w/ `DEFECT-F-CLOSE`)* | `WS_DIRECT` transitioned immediately to `FAILED` (`DEVICE_DISCONNECTED`); `NODERED_HTTP` remained `SENT` at `400ms` after WS close and hit `TIMEOUT` (`COMMAND_TIMEOUT`) at `3500ms`. |

### 4.2 Session Targeting & Isolation (`6/6 PASS`)

| ID | Test Case | Result | Observed Evidence |
| :--- | :--- | :---: | :--- |
| `F_SESS_01` | Concurrent `A` & `B` sessions | **PASS** | `authA` (`sessionSeq: 5`, `heartbeatTtlMs: 6000`), `authB` (`sessionSeq: 6`), `activeCodes: ["SIM-DEP2D-A", "SIM-DEP2D-B"]`. |
| `F_SESS_02` | Command targeting `A` only | **PASS** | Delivered to `SIM-DEP2D-A`; `leakedToBCount: 0`. |
| `F_SESS_03` | Command targeting `B` only | **PASS** | Delivered to `SIM-DEP2D-B`; `leakedToACount: 0`. |
| `F_SESS_04` | Reconnect `A` replaces old socket | **PASS** | `sA1Seq: 5` -> `sA2Seq: 7`; `A1` received `{ type: "session_replaced", deviceCode: "SIM-DEP2D-A" }`. |
| `F_SESS_05` | Stale `A1` cannot overwrite `A2` | **PASS** | `A1` WS frame rejected (`UNAUTHENTICATED`); direct HTTP heartbeat with stale seq rejected (`ignored: true, reason: "STALE_SESSION"`), PG `lastBatteryMv: 3944` preserved. |
| `F_SESS_06` | Disconnect `A` leaves `B` healthy | **PASS** | `SIM-DEP2D-B` command completed with `ACKNOWLEDGED`. |

### 4.3 Heartbeat & TTL Sweep Timing (`8/8 PASS` functionally; `DEFECT-F-SWEEP` confirmed)

| ID | Test Case | Result | Observed Evidence |
| :--- | :--- | :---: | :--- |
| `F_HB_01` | Normal heartbeat | **PASS** | `heartbeat_ack` returned; PG `status: "ONLINE"`, `connectionSource: "NODERED_HTTP"`. |
| `F_HB_02` | Missing HB before TTL (`3,014ms < 6,000ms`) | **PASS** | PG remained `ONLINE`. |
| `F_HB_03` | Exact TTL expiration timing | **PASS** *(w/ `DEFECT-F-SWEEP`)* | Configured `heartbeatTtlMs = 6000`, `NODERED_TTL_SWEEP_MS = 2000` (env max bound `8,000ms`). **Trial 1: `7,764ms` (`+1,764ms` over TTL)**; **Trial 2: `9,991ms` (`+3,991ms` over TTL > `8,000ms` bound)**. |
| `F_HB_04` | Offline propagation to PG | **PASS** | PG updated to `status: "OFFLINE"`, `connectionSource: "NONE"`. |
| `F_HB_05` | Reconnect restores `ONLINE` | **PASS** | `authSeq: 10`, PG restored to `status: "ONLINE"`, `connectionSource: "NODERED_HTTP"`. |
| `F_HB_06` | Stale heartbeat (`STALE_SESSION`) | **PASS** | `ignored: true, reason: "STALE_SESSION"`; `ONLINE` & `lastSeenAt` untouched. |
| `F_HB_07` | Duplicate connection replacement | **PASS** | `newSeq: 11` superseded `oldSeq: 10`; old socket received `UNAUTHENTICATED`. |
| `F_HB_08` | Concurrent `A` & `B` heartbeats | **PASS** | Both `SIM-DEP2D-A` and `SIM-DEP2D-B` `ONLINE` in PG (`lastSeenAt` within `1ms`). |

---

## 5. Defect Registry & Remediation Plan

### `DEFECT-F-SWEEP` (MEDIUM) — `inj-ttl-sweep` Hardcodes Static `5s` Cadence, Ignoring `NODERED_TTL_SWEEP_MS`

- **File:** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1288), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L180)
- **Root Cause:** `node_red/settings.js` parses `NODERED_TTL_SWEEP_MS` (clamped `500..60000`) and exports it as `global.ttlSweepMs`, but the Node-RED `inject` node `inj-ttl-sweep` in `flows.json` uses static `"repeat": "5"` (`5,000ms`) and never reads `global.get("ttlSweepMs")`.
- **Impact:** Operators setting `NODERED_TTL_SWEEP_MS=2000` expect max eviction latency of `TTL + 2,000ms` (`8,000ms` for a `6s` TTL), yet real eviction takes up to `TTL + 5,000ms` (`11,000ms`), observed empirically at **`7,764ms` (Trial 1)** and **`9,991ms` (Trial 2)**.
- **Recommended Fix:** Replace the static `inject` interval with a dynamic `setInterval` inside a `function` node's `initialize` hook (or bootstrap node with `once: true`) reading `global.get("ttlSweepMs") || 5000`, clearing the timer in `finalize` (`close`).
- **Rollback Plan:** Revert `flows.json` to static `"repeat": "5"` on `inj-ttl-sweep` if any timer-leak regression occurs in Node-RED runtime.

### `DEFECT-F-CLOSE` (MEDIUM) — Node-RED `/ws/hardware` Has No WS-Close Disconnect Hook

- **File:** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L55-L84), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L168-L189), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1229-L1245)
- **Root Cause:** Unlike Express direct WebSocket [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L620-L641) (`unregisterClient`), Node-RED `ws-listener-hw` has no `status` / disconnect listener wired to evict `gwSessionsById` / `gwSessionByDevice` or post immediate `OFFLINE` status to Express when a device closes its TCP/WebSocket connection cleanly.
- **Impact:**
  1. During the `6–11s` window between WS close and TTL sweep eviction, `POST /device/command` still returns `HTTP 200 forwarded=true`, so Express marks `CommandTracker` as `SENT` to a dead socket (`F_CMD_05`).
  2. In-flight commands expire after `3,000ms` as `TIMEOUT` (`COMMAND_TIMEOUT`) rather than failing immediately with `DEVICE_DISCONNECTED` (`F_CMD_11`), and `HardwareDevice.status` remains falsely `ONLINE` for up to `~10s`.
- **Recommended Fix:** Add a Node-RED `status` node watching `ws-listener-hw` (or `websocket` disconnect event) to immediately delete the closed `msg._session.id` from `gwSessionsById` / `gwSessionByDevice` and emit `POST /api/devices/ingest/heartbeat` with `status: "OFFLINE"`, which triggers `commandTracker.failByDeviceDisconnect()` in [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1085).
- **Rollback Plan:** Disconnect/remove the `status` node wire in `flows.json` to revert cleanly to TTL-only eviction.
