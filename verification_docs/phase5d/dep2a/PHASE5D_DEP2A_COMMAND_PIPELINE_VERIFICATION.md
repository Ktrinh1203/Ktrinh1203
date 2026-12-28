# Phase 5D-DEP-2A — Command Pipeline Verification

> **FINAL GATE:** `APPROVED WITH RESTRICTIONS`
> *(Audit and isolated verification only — does NOT authorize new IoT implementation, `DEP-2B`, or `DEP-3`.)*

## 1. Executive Summary

This report traces and verifies the end-to-end device command pipeline across the frontend ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx)), Express backend ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts)), Node-RED v5 gateway ([settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json)), and ESP32 firmware ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h)).

- **Verified Facts:** Node-RED's `POST /device/command` and `GET /gateway/status` endpoints enforce `DEP-1` fail-closed authentication (`503` when `NODERED_INGEST_SECRET` is empty, `401` on missing/invalid `x-nodered-secret`), validate command length (`1..128` -> `400`), isolate rejected requests via `[null, msg]` (`0` WebSocket frames leaked across all 4 negative test cases in live `node-red@5.0.12`), and deliver valid text commands (e.g., `"MKR"`) to connected `/ws/hardware` clients.
- **Verified Architectural Gaps:** Neither Express `WS_DIRECT` nor Node-RED `NODERED_HTTP` receives WebSocket command acknowledgements (`ACK`) from the ESP32 firmware (`pc_bridge.h` emits ACKs only over UART `Serial`), Node-RED performs a blind broadcast without `_session` device targeting or connected-client verification, and `deviceCommandSchema` (`max(120)` + newline guard) differs slightly from `fn-build-cmd` (`1..128`, no newline check).

---

## 2. End-to-End Command Flow Architecture

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    UI["HardwareDevicePanel UI (MKR / REC_START / REC_STOP)"] --> API["Express POST /api/devices/:id/command (requireAuth + Zod)"]
    API --> SVC["devices.service.ts sendDeviceCommand"]
    SVC -->|"Primary: WS client in liveClientsByCode"| WSD["hardware.ws.ts sendCommandToWsDevice (0x01 Text)"]
    SVC -->|"Fallback: POST /device/command + x-nodered-secret"| NRMW["Node-RED httpNodeMiddleware (503 / 401)"]
    NRMW --> FN["fn-build-cmd (1..128 check)"]
    FN -->|"Out 1 (valid only): wsMsg"| WSOUT["ws-out-cmd (/ws/hardware blind broadcast)"]
    FN -->|"Out 2: HTTP JSON (503/401/400/200)"| HTTPRESP["http-resp-cmd"]
    WSD --> ESP["ESP32 WifiWsLink pollIncomingWsFrames (0x01)"]
    WSOUT --> ESP
    ESP --> BRIDGE["PcBridge processExternalCommand (Zero WS ACK)"]
```

---

## 3. Component-by-Component Verification

### 3.1 Frontend & Express API Entry ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx), [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts))

- **Verified Facts:**
  - The UI triggers `devicesApi.sendCommand(id, command)` ([endpoints.ts:840-844](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L840-L844)) via three professional-mode buttons (`MKR`, `REC_START`, `REC_STOP`) at [HardwareDevicePanel.tsx:1599-1643](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1599-L1643).
  - UI feedback at [HardwareDevicePanel.tsx:792-804](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L792-L804) inspects only `res.dispatched` (`true` -> success banner; `false` -> offline info banner), without verifying `res.via` or awaiting any hardware ACK.
  - `devicesRouter.post('/:id/command')` ([devices.routes.ts:148-159](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L148-L159)) runs behind `requireAuth` ([devices.routes.ts:109](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L109)) and CSRF middleware (`app.ts`), parses `:id` with `uuidParamSchema`, and validates `req.body` with `deviceCommandSchema` ([devices.schemas.ts:32-39](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L32-L39)): `command` trimmed, `min(1)`, `max(120)`, and `.refine((cmd) => !/[\r\n\0]/.test(cmd))`.

### 3.2 Backend Dispatch & Fallback ([devices.service.ts:860-926](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L860-L926))

- **Verified Facts:**
  - `sendDeviceCommand` enforces ownership via `assertDeviceOwnership(userId, role, deviceId)` (`L866`) and trims `command` (`L867`).
  - **Primary Path (`WS_DIRECT`, `L869-883`):** Calls `sendCommandToWsDevice(device.deviceCode, cleanCmd)`. If `true`, opportunistically updates `prisma.hardwareDevice.sdRecording` on `REC_START`/`REC_STOP` (`L870-877`) and returns `{ dispatched: true, via: 'WS_DIRECT', command: cleanCmd }`.
  - **Fallback Path (`NODERED_HTTP`, `L886-919`):** If no direct WS client is registered for `device.deviceCode`, sends `POST ${env.NODERED_URL}/device/command` with headers `Content-Type: application/json` and `x-nodered-secret: env.NODERED_INGEST_SECRET`, JSON body `{ deviceId, deviceCode, command: cleanCmd }`, and `AbortSignal.timeout(1500)` (`L899`). If `res.ok`, updates `sdRecording` for `REC_START`/`REC_STOP` and returns `{ dispatched: true, via: 'NODERED_HTTP', command: cleanCmd }`.
  - **Offline Result (`L921-925`):** If the Node-RED `fetch` fails, times out (`1500 ms`), or returns non-2xx, returns `{ dispatched: false, via: 'OFFLINE', command: cleanCmd }`.

### 3.3 Direct Express WebSocket Sender ([hardware.ws.ts:108-130](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L108-L130))

- **Verified Facts:**
  - `sendCommandToWsDevice(deviceCode, command)` looks up `liveClientsByCode.get(normalizeCodeKey(deviceCode))` (`L109`), encodes a single RFC 6455 unmasked server text frame (`opcode = 0x01`) via `encodeWsServerFrame` (`L82-106`), iterates over active `LiveWsClient` sockets, prunes destroyed/non-writable sockets, and returns `true` if `client.socket.write(frame)` succeeds for at least one socket (`L120-121`).
  - **Limitation:** `client.socket.write(frame)` confirms only local kernel TCP buffer acceptance, not remote ESP32 receipt or command execution.

### 3.4 Node-RED Command & Status Chains ([flows.json:201-309](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L201-L309), [settings.js:95-116](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L95-L116))

- **Verified Facts:**
  - **Middleware Gate (`settings.js:95-116`):** `httpNodeMiddleware` executes before all `http in` nodes (`/device/command` and `/gateway/status`). It checks `(process.env.NODERED_INGEST_SECRET || '').trim()` (returning `503 { error: "NODERED_INGEST_SECRET_UNCONFIGURED" }` if empty) and verifies `req.headers['x-nodered-secret']` via `crypto.timingSafeEqual` (returning `401 { error: "UNAUTHORIZED_NODERED_REQUEST" }` on mismatch or non-string).
  - **Command Chain (`http-in-cmd` -> `fn-build-cmd` -> `[ws-out-cmd, http-resp-cmd]`):**
    - `http-in-cmd` (`flows.json:201-216`) accepts `POST /device/command`.
    - `fn-build-cmd` (`flows.json:218-239`, `outputs: 2`) performs defense-in-depth secret checks (`503` / `401`), trims `body.command`, resolves `deviceCode` (defaulting to `global.get("defaultDeviceCode") || "NL-HOLTER-01"`), and validates `!command || command.length > 128` (`400 { ok: false, forwarded: false, error: "Invalid or missing command" }`).
    - On any rejection (`503`, `401`, `400`), `fn-build-cmd` returns `[null, msg]`, isolating Output 1 (`ws-out-cmd`) from receiving any frame.
    - On valid input (`1..128` chars), `fn-build-cmd` returns `[wsMsg, msg]` where `wsMsg = { payload: command }` (deliberately omitting `_session`) and HTTP response is `200 { ok: true, forwarded: true, command, deviceCode }`.
  - **Status Chain (`http-in-status` -> `fn-gateway-status` -> `http-resp-status`):**
    - `http-in-status` (`flows.json:263-278`) accepts `GET /gateway/status`.
    - `fn-gateway-status` (`flows.json:280-298`) repeats the `503` / `401` secret check and returns `200 { status: "online", runtime: "Node-RED", targetApi, wsPath: "/ws/hardware", defaultDeviceCode, uptimeSec }`.

| Validation / Auth Case | Middleware (`settings.js`) | `fn-build-cmd` Output | Live Runtime Status (`node-red@5.0.12`) | Live WS Frames Emitted |
| :--- | :--- | :--- | :--- | :--- |
| Empty `NODERED_INGEST_SECRET` | `503 NODERED_INGEST_SECRET_UNCONFIGURED` | `[null, msg]` (`503`, if reached) | `503` (Boot Run 2) | Not connected in Run 2 |
| Missing `x-nodered-secret` | `401 UNAUTHORIZED_NODERED_REQUEST` | `[null, msg]` (`401`, if reached) | `401` (Boot Run 1) | `0` |
| Wrong `x-nodered-secret` | `401 UNAUTHORIZED_NODERED_REQUEST` | `[null, msg]` (`401`, if reached) | `401` (Boot Run 1) | `0` |
| Valid secret + `{"command":""}` | `next()` | `[null, msg]` (`400`) | `400` (Boot Run 1) | `0` |
| Valid secret + `129 x 'A'` | `next()` | `[null, msg]` (`400`) | `400` (Boot Run 1) | `0` |
| Valid secret + `{"command":"MKR"}` | `next()` | `[wsMsg, msg]` (`200`) | `200` (`forwarded: true`) | `1` (`"MKR"`) |

### 3.5 ESP32 Firmware Execution & ACK Gap ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h))

- **Verified Facts:**
  - `WifiWsLink::pollIncomingWsFrames()` ([wifi_ws_link.h:283-339](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L283-L339)) reads RFC 6455 frames up to `256` bytes (`L304`), responds to Ping (`0x09`) with Pong (`0x0A`, `L331-332`), and on text frame (`0x01`, `L333-337`) trims the payload and invokes `on_cmd_(cmd)` -> `onWifiRemoteCommand` ([esp32_ads1299_bringup.ino:1236-1238](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1236-L1238)) -> `g_bridge.processExternalCommand(cmdLine, g_ads.settings())` ([pc_bridge.h:78-84](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L78-L84)) -> `handleAsciiCommand` ([pc_bridge.h:214-251](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L214-L251)).
  - `PcBridge` has **zero references to `WifiWsLink` or WebSocket transmission**. `sendAckBytes` (`pc_bridge.h:58-70`) and `sendAckString` (`pc_bridge.h:72-76`) write only to hardware UART `Serial.write(...)`. Similarly, `B460800`/`B921600` (`L240-247`) and `onExtendedCommand` diagnostic outputs (`esp32_ads1299_bringup.ino:1088-1234`) write only to `Serial`.
  - **Zero WS ACK:** Commands dispatched over WebSocket (`MKR`, `REC_START`, `REC_STOP`, `RATE`, `GAIN`, etc.) produce **no WebSocket ACK frame** back to Node-RED or Express. State changes (`sd_rec`, `markers`, `rate_sps`, `pga`) only surface indirectly up to `2000 ms` later in the next `sendWifiHeartbeat()` JSON telemetry frame ([esp32_ads1299_bringup.ino:562-593,1417-1421](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L562-L593)).

---

## 4. Limitations, Security Posture & DEP-1 Preservation

### 4.1 Verified Facts (Limitations)

1. **Blind WS Broadcast (`flows.json:222,241-250`):** `fn-build-cmd` emits `{ payload: command }` without `_session` targeting, so `ws-out-cmd` broadcasts the command to every WebSocket client connected to `/ws/hardware`, ignoring `body.deviceCode`.
2. **No Connected-Client Check (`flows.json:222`):** `fn-build-cmd` returns `200 { ok: true, forwarded: true }` even if zero ESP32 clients are connected to `ws-listener-hw`. Consequently, `devices.service.ts:902-915` reports `{ dispatched: true, via: 'NODERED_HTTP' }` and mutates `sdRecording` in PostgreSQL even when no device received the command.
3. **Validation Discrepancy (`devices.schemas.ts:37-38` vs `flows.json:222`):** Express enforces `1..120` chars and rejects `[\r\n\0]`, whereas `fn-build-cmd` enforces `1..128` chars and does not strip/reject `\r`, `\n`, or `\0` for direct callers.
4. **Launcher Polling Mismatch (`start_unified_server.py`):** The unified launcher polls `GET http://127.0.0.1:1880/gateway/status` without `x-nodered-secret`, triggering `401` under DEP-1 middleware (falling back to raw TCP `:1880` readiness).
5. **No End-to-End Hardware ACK:** `0` nodes in `flows.json` and `0` handlers in `hardware.ws.ts` track command execution ACKs or timeouts.

### 4.2 DEP-1 Security Controls Preserved

- **Verified Facts:**
  - `node_red/settings.js` preserves `uiHost: '127.0.0.1'` (`L57`), deny-by-default `httpAdminRoot` (`false` unless explicit credentials, `L63`), `credentialSecret: credentialSecret || false` (`L86`), production fail-closed startup checks (`L20-38`), and timing-safe `httpNodeMiddleware` (`L95-116`).
  - `node_red/flows.json` contains `0` hardcoded secret fallbacks and uses `[null, msg]` in `fn-build-cmd` to guarantee zero WS frame leakage on unauthenticated or invalid requests.
  - Note: Inside `fn-build-cmd` and `fn-gateway-status`, the secondary `providedSecret !== expectedSecret` check uses `!==` (non-timing-safe), which is mitigated in normal execution because `httpNodeMiddleware` runs first with `crypto.timingSafeEqual`.

---

## 5. Assumptions / Hypotheses vs Recommendations

- **Assumptions / Hypotheses:**
  - *Hypothesis:* When multiple ESP32 devices connect to a single Node-RED `/ws/hardware` listener in future multi-device deployments, blind broadcasting from `ws-out-cmd` will cause cross-device command interference unless `_session` is tracked per `deviceCode`.
- **Recommendations (Deferred to `DEP-2B` / `DEP-2C`, NOT authorized now):**
  1. Track active WebSocket `_session` IDs by `deviceCode` in Node-RED flow/global context (`ws-in-gateway` -> `ws-out-cmd`) and return `409`/`503` (or `forwarded: false`) when `0` matching clients are connected.
  2. Align `fn-build-cmd` validation with `deviceCommandSchema` (`max 120`, reject `/[\r\n\0]/`) and remove redundant `!==` secret comparison or switch to `timingSafeEqual`.
  3. Add structured JSON WS ACK replies (e.g., `{"type":"cmd_ack","command":"...","ok":true}`) in ESP32 `WifiWsLink` / `PcBridge` and propagate ACK status to Express/UI in `DEP-2C`/`DEP-3`.
