# Phase 5D-DEP-2C Heartbeat, TTL & Stale-Session Protection Report

**Final Gate Status:** `APPROVED WITH RESTRICTIONS`
**Focus Area:** Periodic Device Heartbeat, Bounded TTL Eviction, `SessionEpochGuard` & Stale-Session Isolation
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `statusShortCount=126` pre-docs)

---

## 1. Heartbeat, Session Epoch & TTL Lifecycle

Device liveness is enforced across three coordinated layers: Express Direct WS (`hardware.ws.ts`), Node-RED Visual Gateway (`flows.json`), and device/bridge clients (`wifi_ws_link.h` and `neurolink_bridge.py`). Both Direct WS and Node-RED maintain monotonic per-device session epochs so stale or replaced sockets cannot overwrite a newer active session's `ONLINE` status or `lastSeenAt` timestamp.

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
  S1["Session S1 Active<br/>sessionSeq = 1"] -->|"Periodic heartbeat<br/>(<= heartbeatIntervalMs)"| HB["Refresh lastSeenAt<br/>Emit heartbeat_ack"]
  S1 -->|"New WS auth for same deviceCode<br/>sessionSeq = 2"| REPL["session_replaced sent to S1<br/>S1 evicted; S2 owns deviceCode"]
  S1 -->|"No frames > heartbeatTtlMs"| SWEEP["TTL Sweep (fn-ttl-sweep / runWsTtlSweep)<br/>Evict S1, fail in-flight commands"]
  SWEEP -->|"POST /api/devices/ingest/heartbeat<br/>status: OFFLINE, sessionSeq"| GUARD{"Express Guard<br/>sessionSeq < tracked OR<br/>active Direct WS?"}
  GUARD -->|"Yes"| IGN["Ignored (STALE_SESSION /<br/>ACTIVE_WS_SESSION)"]
  GUARD -->|"No"| OFF["HardwareDevice -> OFFLINE<br/>Preserve unacked DeviceAlert rows"]
```

---

## 2. Verified Facts

- **Bounded Protocol Configuration ([env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L64-L69), [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L116-L132)):**
  - `DEVICE_HEARTBEAT_INTERVAL_MS`: default `10000` (clamped `1000..60000`).
  - `DEVICE_OFFLINE_TTL_MS`: default `30000` (clamped `3000..300000`, enforced floor `offlineTtlMs >= 2 * heartbeatIntervalMs`).
  - `DEVICE_COMMAND_TIMEOUT_MS`: default `5000` (clamped `500..60000`).
  - `DEVICE_TTL_SWEEP_INTERVAL_MS`: default `5000` (clamped `500..60000`).
  - Node-RED mirrors these bounds in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L74-L76) via `NODERED_HEARTBEAT_TTL_MS`, `NODERED_TTL_SWEEP_MS`, and `NODERED_COMMAND_TIMEOUT_MS`.
- **Wave 4A Contract Bug #2 Caught & Fixed:**
  - `ingestHeartbeatSchema` ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L173-L187)) and `handleIngestHeartbeat()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1060-L1102)) originally lacked `status: 'OFFLINE'` support, causing Node-RED's `fn-ttl-sweep` offline events to be stripped and treated as online heartbeats. Fixed to preserve `status: 'OFFLINE'`, guard against stale `sessionSeq` and active direct WS sessions (`ACTIVE_WS_SESSION`), mark `HardwareDevice` `OFFLINE` / `connectionSource: 'NONE'`, and fail pending commands (`DEVICE_OFFLINE`).
- **ALERT Preservation During Offline Eviction:**
  - Both `runWsTtlSweep()` / `unregisterClient()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L299-L304), [#L634-L640](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L634-L640)) and `handleIngestHeartbeat()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1077-L1083)) transition `HardwareDevice.status` to `OFFLINE` even if previously `ALERT`, while leaving unacknowledged `DeviceAlert` rows intact.

---

## 3. Implemented Changes

- **Express Direct WS Heartbeat & Epoch Guard:**
  - `SessionEpochGuard` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L468-L508)) assigns monotonic `sessionId`s (`sess-<n>`). On duplicate connection for the same `deviceCode`, `registerClient()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L605-L618)) replaces the old session, calls `commandTracker.failBySession(previous.sessionId, 'SESSION_REPLACED')`, and closes the prior socket with WebSocket close code `4001 SESSION_REPLACED`.
  - `touchSessionActivity()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L643-L659)) ignores any event if `!sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)`.
  - `runWsTtlSweep()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L273-L308)) sweeps `commandTracker.sweepTimeouts(now)` and closes WS sessions idle beyond `offlineTtlMs` (`4000 HEARTBEAT_TIMEOUT`).
- **Node-RED Gateway Heartbeat & TTL Sweep:**
  - `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L85)) handles `type: "heartbeat"`, updates `session.lastSeenAt`, forwards `{deviceCode, sessionSeq, ts, seq?, uptimeMs?}` to `POST /api/devices/ingest/heartbeat`, and replies `{type:"heartbeat_ack", deviceCode, ts}` strictly to `msg._session`.
  - `fn-handle-auth-result` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1196-L1215)) assigns monotonic `gwSessionSeq`, evicts any prior `oldSessionId`, and emits `{"type":"session_replaced","deviceCode"}` to `oldSession._session`.
  - `inj-ttl-sweep` -> `fn-ttl-sweep` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1323)) evicts expired authenticated sessions (> `heartbeatTtlMs`) and expired pending auth sessions (> `commandTimeoutMs`), emitting `status: "OFFLINE"` heartbeats with `sessionSeq` to Express.
- **Client Heartbeat & RX Idle Watchdogs:**
  - [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L332-L346), [#L607-L617](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L607-L617) sends `{"type":"heartbeat","deviceCode","seq","uptimeMs"}` every `heartbeat_ms_` (default 10 s, clamped 1–60 s) and triggers `RX_IDLE_TIMEOUT` reconnect if no WS frames arrive within `rx_idle_timeout_ms_` (default 30 s, clamped 3–300 s).
  - [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L542-L600) (`HardwareWsClient.send_heartbeat()` & `poll_once()`) implements identical periodic heartbeat and idle timeout closure.

---

## 4. Tests Executed (with Evidence)

- **`vitest.dep2c` Section 3 ([dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L892-L1156)):**
  - Part of **`30/30` PASS** (exit `0`):
    - Normal heartbeat updates `lastSeenAt` and emits `heartbeat_ack`.
    - TTL expiry marks device `OFFLINE` even when `status === 'ALERT'` while preserving unacknowledged `DeviceAlert` rows.
    - Contract test: Node-RED `fn-ttl-sweep` offline heartbeat marks Express `HardwareDevice` `OFFLINE`.
    - Reconnect after `OFFLINE` restores `ONLINE`.
    - Stale session heartbeat/close cannot overwrite newer session `lastSeenAt` or status; `SESSION_REPLACED` (`4001`) verified.
    - Multi-device concurrent heartbeats tracked independently.
- **Live `node-red@5.0.12` Validation ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L137-L165)):**
  - **Scenario 11 (`scenario11_sessionReplacement`):** PASS — re-auth of `SIM-DEV-A` issued `a2SessionSeq: 3`, sent `{type:"session_replaced", deviceCode:"SIM-DEV-A"}` to old socket A1, ignored stale A1 heartbeat/telemetry (`staleHbDelta: 0`, `staleTelDelta: 0`), and routed subsequent commands away from A1 (`a1CmdCount: 0`).
  - **Scenario 12 (`scenario12_heartbeatAndTtlSweep`):** PASS — idle `SIM-DEV-B` evicted by `fn-ttl-sweep` at `elapsedOfflineMs: 7054` (with `NODERED_HEARTBEAT_TTL_MS=4000`), posting `{deviceCode:"SIM-DEV-B", status:"OFFLINE", sessionSeq:2}` to `/api/devices/ingest/heartbeat`; subsequent `/device/command` to `SIM-DEV-B` returned `404` (`bCmdMsgsAfterTtl: 0`), while active `SIM-DEV-A` returned `200` and `/gateway/status` showed `connectedDevicesAfterTtl: 1` (`["SIM-DEV-A"]`).

---

## 5. Tests Not Executed

- **PHYSICAL HARDWARE HIL: NOT PERFORMED** (0 USB-UART/ESP32 adapters; 6 Bluetooth COM ports).
- **FIRMWARE COMPILATION: NOT PERFORMED** (no `pio`/`arduino-cli`/`g++`/`clang`/`gcc`).

---

## 6. Known Limitations, Remaining Blockers & Compatibility Impact

- **Known Limitations (Non-Blocking Observation):**
  - `inj-ttl-sweep` in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1303) has a static `"repeat": "5"` (5000 ms) inject interval rather than dynamically reading `NODERED_TTL_SWEEP_MS` (which defaults to `5000` in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75)). Consequently, setting `NODERED_TTL_SWEEP_MS=1000` does not accelerate the Node-RED inject timer below 5 seconds (observed eviction latency `7054 ms` in Scenario 12 when `NODERED_HEARTBEAT_TTL_MS=4000`).
  - `lastHeartbeatSessionSeqByDevice` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L60)) and `SessionEpochGuard` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L63)) are in-memory maps (bounded at 500 keys for service tracking) and reset upon Express restart.
- **Remaining Blockers:** Physical ESP32 HIL confirmation of firmware `heartbeat_ms_` and `rx_idle_timeout_ms_` recovery over real Wi-Fi AP disconnects.
- **Compatibility Impact:** Additive `sessionSeq` and `status` fields on `/api/devices/ingest/heartbeat` remain optional in `ingestHeartbeatSchema` ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L173-L187)), preserving backward compatibility with legacy heartbeat payloads that omit `status`.
