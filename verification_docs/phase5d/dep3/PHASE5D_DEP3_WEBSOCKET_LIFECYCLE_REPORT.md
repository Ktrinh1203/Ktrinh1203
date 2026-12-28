# Phase 5D-DEP-3 WebSocket & SSE Realtime Lifecycle Report

**Project:** NeuroLink (`D:\Antigravity\Neurolink_V1.1`)  
**Phase:** `5D-DEP-3` (Realtime Transport Boundary & Lifecycle Hardening)  
**Final Gate:** `APPROVED WITH RESTRICTIONS`  

---

## 1. Transport Boundary: SSE (Browser) vs. `/ws/hardware` (Device-Only)

NeuroLink enforces strict transport separation between browser clients and physical/gateway EEG hardware:

| Channel | Endpoint | Participants | Authentication & Origin Policy | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **SSE Stream (Retained)** | `GET /api/realtime/stream` | Browser UI ↔ Express Server | HTTP-only session cookie (`requireAuth`), `EventSource(url, { withCredentials: true })` | Pushes `connected`, user events, and 7 `device:*` events to authenticated owners. **Zero** browser `WebSocket` connections (`new WebSocket` in `client/dist/` = `0`). |
| **Hardware WebSocket (Device-Only)** | `WS /ws/hardware` | ESP32 / Bridge ↔ Express Server | `x-device-key` or `Authorization: Bearer <apiKey>` header (`?key=` / `?apiKey=` rejected with `401 QUERY_KEY_AUTH_DISABLED`); Origin checked by `evaluateWsUpgradeOrigin`. | Ingests 197-byte ADS1299 binary frames (`0x02`), JSON `auth`/`heartbeat`/`ack`/`telemetry` (`0x01`), Ping/Pong (`0x09`/`0x0A`), and dispatches structured `cmd` envelopes. |

Verified sources: [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L56), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L454-L521), [L782-L882](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L782-L882).

---

## 2. Six-State Browser SSE Lifecycle (`realtimeLifecycle.ts`)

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
stateDiagram-v2
    [*] --> DISCONNECTED
    DISCONNECTED --> CONNECTING : connect() [gen += 1]
    CONNECTING --> AUTHENTICATING : probeAuth() /api/auth/me
    AUTHENTICATING --> ERROR : status == 401 [authExpired=true, stop retries]
    AUTHENTICATING --> RECONNECTING : !ok or network error [attempts <= 10]
    AUTHENTICATING --> CONNECTED : EventSource event 'connected' [attempts = 0]
    CONNECTED --> RECONNECTING : onerror & probe != 401 [backoff + jitter]
    CONNECTED --> ERROR : onerror & probe == 401 [authExpired=true]
    RECONNECTING --> CONNECTING : retryTimer fires [gen matches]
    RECONNECTING --> ERROR : attempts > maxReconnectAttempts (10)
    CONNECTED --> DISCONNECTED : disconnect() / dispose()
    RECONNECTING --> DISCONNECTED : disconnect() / dispose()
    ERROR --> CONNECTING : manual reconnectNow()
```

---

## 3. Resilience Controls & Stale-Session Rejection

### 3.1 Bounded Exponential Backoff with Symmetric Jitter
Implemented in [`calculateReconnectDelayMs`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L64-L82) using `DEFAULT_RECONNECT_BACKOFF`:
- `baseMs`: `1000`
- `factor`: `2`
- `maxMs`: `30000`
- `jitterRatio`: `0.25` (clamped `[0, 0.5]`)
- `maxReconnectAttempts`: `10` (default in [`createRealtimeController`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L165))
- **Clamped range:** `[Math.round(baseMs * 0.75), maxMs]` = `[750 ms, 30000 ms]` (verified at `attempt=0` with `rng=0 -> 750ms`, `rng=1 -> 1250ms`, `attempt=2, rng=0.5 -> 4000ms`, `attempt=10, rng=1 -> 30000ms`).

### 3.2 `401` Auth Probe & Infinite-Loop Prevention
- Before instantiating `EventSource` and inside [`handleStreamFailure`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L262-L282), `probeAuth()` calls `GET /api/auth/me` with `credentials: 'include'`.
- When `status === 401`, the controller transitions immediately to `state: 'ERROR'` with `authExpired: true`, skips `scheduleReconnect()`, and hides the auto-retry button.
- **Stage E Scenario `s9_authExpired401` Verification:** Expired session triggered `401` once, stopped retries cleanly (`noInfinite401Loop: true`, `negative401HitsDuringWait: 0`).

### 3.3 Generation Counters & Epoch Guards
1. **Client Generation Counter (`connectionGeneration`):** Every `connect()` or `disconnect()` increments `connectionGeneration` ([realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L299-L305), [L403-L410](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L403-L410)). Event listeners and error handlers verify `isCurrentGeneration(gen) && activeEs === es`, dropping any stale or disposed `EventSource` emissions ([L358](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L358), [L385](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L385)).
2. **Server WS Session Guard (`SessionEpochGuard`):** [`registerClient`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L650-L663) registers a monotonic `sessionId` per `deviceCode` and closes superseded connections (`4001 SESSION_REPLACED`). [`unregisterClient`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L665-L716) checks `sessionEpochGuard.isCurrent` before marking the device `OFFLINE`.
3. **Gateway Epoch Guard (`GatewayEpochTracker`):** Rejects stale Node-RED boot packets (`STALE_GENERATION`) and out-of-order `sessionSeq` (`STALE_SESSION_SEQ`) in [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L554-L659).

---

## 4. Event Routing & Strict Waveform Binding

### 4.1 Server-to-Client Device SSE Events
`DEVICE_SSE_EVENTS` ([realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L28-L36)) dispatches 7 device events through [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L99-L110):
- `device:command` — Emitted on command creation/sent/timeout/failed transitions ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1290-L1297)) and on accepted `ACK` ([L1318](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1318)).
- `device:heartbeat` — Emitted on WS connect, WS Pong (debounced `1000 ms`), JSON `heartbeat`, WS disconnect, TTL sweep timeout, and Node-RED HTTP heartbeat ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L326-L334), [L692-L700](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L692-L700), [L884-L892](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L884-L892), [L950-L964](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L950-L964), [L1060-L1070](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1060-L1070)).
- `device:status` — Emitted via [`emitDeviceStatus`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L164-L179) on state transitions (`WS_CONNECTED`, `WS_DISCONNECTED`, `HEARTBEAT_TIMEOUT`, `SAMPLES_STREAMING`, `STROKE_ALERT`, `LOW_BATTERY`, `TELEMETRY`, `HEARTBEAT`, and `GAP-02` `ingestAlert` `CRITICAL` transitions).
- `device:waveform`, `device:telemetry`, `device:alert`, `device:session` — Routed to `HardwareDevicePanel` via `neurolink:device-event`.

### 4.2 High-Frequency Churn Guard & Strict Waveform Binding
- `realtimeLifecycle.ts` updates `lastEventAt` with `notify = false` for non-`connected` events ([L372-L374](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L372-L374)), preventing React store re-renders on `50 ms` (`WAVEFORM_SSE_THROTTLE_MS`) waveform bursts.
- `useRealtimeEvents.ts` skips `queryClient.invalidateQueries({ queryKey: ['devices'] })` for `device:waveform` ([L107-L109](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L107-L109)).
- [`doesWaveformEventMatchDevice`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L174-L202) enforces **strict waveform binding**:
  1. Untargeted frames missing both `deviceId` and `deviceCode` are **always rejected** (`return false`).
  2. When present, `deviceId` must match `selectedDevice.id` exactly, and `deviceCode` must match `normalizeDeviceCode(selectedDevice.deviceCode)`.
  3. While `isSimulating === true`, incoming `device:waveform` frames do not overwrite simulator buffers ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L916-L922)).
