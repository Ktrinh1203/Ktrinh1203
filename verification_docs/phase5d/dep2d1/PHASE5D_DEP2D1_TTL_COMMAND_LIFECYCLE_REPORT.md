# Phase 5D-DEP-2D.1 — TTL Sweep & Disconnect Command Lifecycle Report (`F-SWEEP` + `F-CLOSE`)

> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**  
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty; `0` commits/pushes)  
> **Stage F-SWEEP & F-CLOSE Verdict:** **`PASS`** (with documented architectural limitation on abrupt 1-of-N TCP drop without `disconnect` frame)  
> **Live Run Window:** `2026-12-27T08:18:49.435Z` – `2026-12-27T08:20:11.311Z` (`Node v24.22.1`, `PG 16.14` @ `127.0.0.1:15432`, `Express` @ `127.0.0.1:14000`, `Node-RED` @ `127.0.0.1:11880`)

---

## 1. Execution Status & Scope Disclaimers

| Verification Domain | Status | Scope & Notes |
| :--- | :---: | :--- |
| `F-SWEEP` Dynamic TTL Scheduler (`fn-ttl-scheduler` + `settings.js` clamp) | **PASS** | Trial 1 `5,476ms` / Trial 2 `5,874ms` (vs DEP-2D `7,764ms` / `9,991ms`); clamping verified for unset/`abc`/`-5`/`999999`. |
| `F-CLOSE` Graceful `disconnect` & Sole Abrupt TCP Drop | **PASS** | Graceful `disconnect`: `35ms` (`FAILED / DEVICE_DISCONNECTED`, Device A unaffected `ONLINE`); abrupt sole TCP drop: `70ms` (`FAILED / DEVICE_DISCONNECTED`). |
| Abrupt 1-of-N TCP Drop Without `disconnect` Frame | **LIMITATION DOCUMENTED** | Node-RED `ws-in-gateway` `status` node exposes aggregate `clientCount` only; when `clientCount > 0`, eviction relies on `fn-ttl-sweep` rather than `70ms` instant hook. |
| Unit Test Coverage ([dep2d1_remediation.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L978-L1150)) | **PASS** | Covers `inj-ttl-sweep`, `fn-ttl-scheduler` `[500,60000]`, `settings.js` clamping, `fn-ws-status`, and `WS_CLOSED` immediate command failure. |
| Physical Hardware HIL | **NOT EXECUTED** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` |
| Firmware Compilation | **NOT EXECUTED** | `FIRMWARE COMPILATION: NOT PERFORMED` |
| Docker Image Build | **NOT EXECUTED** | `DOCKER BUILD: NOT PERFORMED` |

---

## 2. Remediation Architecture (`DEFECT-F-SWEEP` & `DEFECT-F-CLOSE` Closure)

### 2.1 `F-SWEEP`: Dynamic Single-Timer TTL Scheduler
In Phase 5D-DEP-2D, `inj-ttl-sweep` hardcoded `"repeat": "5"` (`5,000ms`), ignoring `NODERED_TTL_SWEEP_MS` (`global.ttlSweepMs` in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75)) and causing `7,764ms` / `9,991ms` eviction delays under a `2,000ms` sweep config.

In **DEP-2D.1**:
- [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1302) (`inj-ttl-sweep`) runs once at boot (`"repeat": ""`, `"once": true`, `"onceDelay": 0.2`) into `fn-ttl-scheduler`.
- [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1324-L1342) (`fn-ttl-scheduler`) reads `global.get("ttlSweepMs")` (default `5000`), clamps to `[500, 60000]` ms, clears any prior `context.get("sweepTimer")` before creating a single `.unref()`'d `setInterval`, and clears the timer on `finalize`.

### 2.2 `F-CLOSE`: Instant Disconnect Detection & Command Failure
- **Path A — Graceful `disconnect` Frame:** Both ESP32 firmware ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L196-L200), [#L611-L618](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L611-L618)) and the Python bridge ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L518-L541)) send `{"type":"disconnect","deviceCode":...}` before WS close. Node-RED `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) evicts that specific session immediately and posts `{ status: "OFFLINE", disconnectReason: "WS_CLOSED" }`.
- **Path B — Abrupt Sole TCP Drop (`clientCount -> 0`):** `status-ws-gateway` -> `fn-ws-status` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1344-L1378)) detects `clientCount === 0`, clears all session maps, and posts `OFFLINE` with `disconnectReason: "WS_CLOSED"`.
- **Express Command Failure:** `handleIngestHeartbeat()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1215-L1255)) maps `disconnectReason === 'WS_CLOSED'` to `DEVICE_DISCONNECTED` (and TTL sweep to `DEVICE_OFFLINE`), immediately calling `commandTracker.failByDeviceDisconnect(...)` so in-flight `SENT` commands transition to `FAILED` without waiting for `COMMAND_TIMEOUT`.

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
    D1["Graceful disconnect Frame<br/>(fn-decode-esp32)"] -->|"WS_CLOSED (35ms)"| EXP["POST /ingest/heartbeat<br/>status=OFFLINE"]
    D2["Abrupt Sole TCP Drop<br/>fn-ws-status clientCount=0"] -->|"WS_CLOSED (70ms)"| EXP
    D3["Abrupt 1-of-N TCP Drop<br/>(No disconnect Frame)"] -->|"clientCount > 0"| TTL["fn-ttl-scheduler [500,60000]<br/>-> fn-ttl-sweep"]
    TTL -->|"Expired (5,476-5,874ms)"| EXP2["POST /ingest/heartbeat<br/>status=OFFLINE"]
    EXP --> FAIL1["CommandTracker: SENT -> FAILED<br/>errorCode=DEVICE_DISCONNECTED"]
    EXP2 --> FAIL2["CommandTracker: SENT -> FAILED<br/>errorCode=DEVICE_OFFLINE"]
```

---

## 3. Code Anchors Verified

| Component | File & Line Anchor | Verified Behavior |
| :--- | :--- | :--- |
| Node-RED Sweep Config Clamp | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L74-L76), [#L181-L183](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L181-L183) | `clampInt(NODERED_TTL_SWEEP_MS, 5000, 500, 60000)` exported to `global.ttlSweepMs`. |
| Boot Trigger & Dynamic Timer | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1302), [#L1324-L1342](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1324-L1342) | `inj-ttl-sweep` fires once; `fn-ttl-scheduler` clamps `[500, 60000]`, clears old timer, and cleans up in `finalize`. |
| TTL Sweep Evaluator | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1304-L1322) | `fn-ttl-sweep` evicts sessions exceeding `heartbeatTtlMs` and emits `OFFLINE` heartbeats. |
| Graceful `disconnect` & Instant Status Hook | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [#L1344-L1378](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1344-L1378) | `fn-decode-esp32` handles `disconnect` frame; `fn-ws-status` triggers `WS_CLOSED` on `clientCount === 0`. |
| Express `WS_CLOSED` Mapping | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1236-L1238) | Maps `disconnectReason === 'WS_CLOSED'` to `DEVICE_DISCONNECTED` in `commandTracker.failByDeviceDisconnect()`. |
| Firmware & Bridge `disconnect` Senders | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L611-L618), [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L518-L541) | Both send `{"type":"disconnect","deviceCode":...}` before closing the WS socket. |

---

## 4. Live Verification Results (`dep2d1_live_results.json`)

### 4.1 `F-SWEEP` Timing & Clamping ([dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L61-L85))

| Check | Outcome | DEP-2D Baseline | DEP-2D.1 Measured Result |
| :--- | :---: | :---: | :--- |
| `F-SWEEP` Trial 1 (Last HB -> `OFFLINE`) | **PASS** | `7,764ms` | **`5,476ms`** (`withinBound7500ms: true`, `detectedStatus: "OFFLINE"`) |
| `F-SWEEP` Trial 2 (Last HB -> `OFFLINE`) | **PASS** | `9,991ms` | **`5,874ms`** (`withinBound7500ms: true`, `detectedStatus: "OFFLINE"`) |
| `clampChecks` (`defaultUnset`) | **PASS** | N/A | `5000` ms |
| `clampChecks` (`invalidAbc`) | **PASS** | N/A | `5000` ms |
| `clampChecks` (`invalidNeg5`) | **PASS** | N/A | `500` ms (floor clamp) |
| `clampChecks` (`invalid999999`) | **PASS** | N/A | `60000` ms (ceiling clamp) |

### 4.2 `F-CLOSE` Disconnect Lifecycle ([dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L86-L101))

| Scenario | Outcome | Measured Evidence |
| :--- | :---: | :--- |
| Graceful `disconnect` frame (Device B drops while Device A stays live) | **PASS** | `initialStatus: "SENT"` -> `finalStatus: "FAILED"`, `errorCode: "DEVICE_DISCONNECTED"`, `latencyMs: 35`, `aStatusUnaffected: "ONLINE"`. |
| Abrupt sole TCP drop (`clientCount -> 0`) | **PASS** | `initialStatus: "SENT"` -> `finalStatus: "FAILED"`, `errorCode: "DEVICE_DISCONNECTED"`, `latencyMs: 70`. |

---

## 5. Honest Architectural Limitation (`Abrupt 1-of-N TCP Drop`)

- **Scope Boundary:** Node-RED's built-in `websocket in` node (`ws-in-gateway`) emits connection state to `status-ws-gateway` only as an aggregate count string (`clientCount`), without identifying which individual `_session.id` closed.
- **Observed Behavior ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1364)):** When `N >= 2` devices are connected concurrently and one drops its raw TCP socket **abruptly without sending a `{"type":"disconnect","deviceCode":...}` frame**, `fn-ws-status` observes `clientCount > 0`, logs `"WS client count dropped (...); keeping remaining live sessions"`, and does not evict remaining live sessions. The abruptly-dropped session is subsequently evicted by `fn-ttl-sweep` after `heartbeatTtlMs + ttlSweepMs` (`DEVICE_OFFLINE`).
- **Mitigation in Protocol:** Both ESP32 firmware ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L196-L200), [#L336-L338](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L336-L338)) and the Python bridge ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L518-L541)) transmit the `disconnect` frame on clean teardown/idle timeout (`35ms` instant failure), and sole-client abrupt drops (`clientCount === 0`) evict in `70ms`.

---

## 6. Verdict & Restrictions

- **`F-SWEEP` + `F-CLOSE` Remediation Verdict:** **`PASS`** — `DEFECT-F-SWEEP` and `DEFECT-F-CLOSE` are closed within the documented Node-RED `status`-node limitation for abrupt 1-of-N TCP drops without `disconnect` frames.
- **Overall Phase 5D-DEP-2D.1 Gate:** **`APPROVED WITH RESTRICTIONS`** (`PHYSICAL HARDWARE HIL: NOT PERFORMED`, `FIRMWARE COMPILATION: NOT PERFORMED`, `DOCKER BUILD: NOT PERFORMED`).
