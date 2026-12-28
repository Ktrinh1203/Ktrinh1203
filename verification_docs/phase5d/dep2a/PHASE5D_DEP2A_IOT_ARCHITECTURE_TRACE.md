# Phase 5D-DEP-2A: End-to-End IoT Architecture Trace & DEP-1 Compatibility Matrix

> **FINAL GATE: `APPROVED WITH RESTRICTIONS`**  
> **Scope:** Complete end-to-end data, control, authentication, and protocol trace from `ESP32-ADS1299 v3` hardware and Python tools through `Node-RED v5` and `Express` (`:4000`) to `React UI` (`HardwareDevicePanel.tsx`).

---

## 1. End-to-End Architecture Diagram

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    ESP["ESP32-ADS1299 v3 (wifi_ws_link.h :4000 or :1880)"]
    PY["Python Bridge / Studio (neurolink_bridge.py / pc_eeg_studio.py)"]
    NR["Node-RED v5 (:1880 /ws/hardware, /device/command)"]
    EXP["Express API (:4000 /ws/hardware, /api/devices/ingest/*, /api/qeeg/analyze-csv)"]
    PG[("PostgreSQL + In-Memory Ring (2000 samples)")]
    SSE["SSE RealtimeBus (/api/realtime/stream)"]
    UI["React UI (HardwareDevicePanel.tsx + OscilloscopeCanvas)"]

    ESP -->|"197B Binary + 2s JSON (no Origin, no x-device-key)"| NR
    ESP -->|"Direct WS (works dev; FAILS prod 403/401)"| EXP
    PY -->|"POST /api/qeeg/analyze-csv (no auth -> 401 FAIL)"| EXP
    NR -->|"POST + x-nodered-secret"| EXP
    EXP -->|"POST /device/command + x-nodered-secret"| NR
    NR -->|"WS Text Frame (MKR / REC_START / REC_STOP)"| ESP
    EXP --> PG
    EXP --> SSE
    SSE -->|"device:waveform, telemetry, alert, session"| UI
    UI -->|"POST /api/devices/:id/command (Cookie + CSRF)"| EXP
```

---

## 2. Verified Facts — Layer-by-Layer Trace & Exact Protocol Contracts

### 2.1 Layer 1: ESP32 Firmware (`hardware/firmware/esp32_ads1299_bringup/`)

| Component / File | Verified Behavior & Evidence |
| :--- | :--- |
| Default Target & Reconfigure | [`wifi_ws_link.h:44-46,222-224`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L44-L46) defaults to `host_="192.168.1.100"`, `port_=4000`, `path_="/ws/hardware"`. Reconfigurable via `WIFI_SET <ssid>\|<pass>\|<host>\|<port>\|<path>` ([`esp32_ads1299_bringup.ino:1146-1166`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1146-L1166)). |
| WS Upgrade Headers | [`wifi_ws_link.h:241-247`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L241-L247) sends ONLY `X-Device-Id: esp32-ads1299-holter-v3`. Sends **no** `Origin`, **no** `x-device-key`, **no** `Authorization: Bearer`, **no** `x-nodered-secret`, and **no** `?key=`. |
| **197-Byte Binary EEG Frame** | [`wifi_ws_link.h:181-203`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L181-L203) & [`pc_bridge.h:46-55`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L46-L55): `[0xA5, 0xC2, 0x11, 0xD3]` (4B header) + `48 × float32 LE` (`6 samples × 8 ch` in µV, 192B) + `[0x5A]` (1B tail) = **197 bytes**. On Wi-Fi WS, `pushSample` decimates rates `> 500 SPS` down to `<= 500 SPS` (`decim = sampleRateSps / 500`). |
| **JSON Telemetry Heartbeat** | [`esp32_ads1299_bringup.ino:562-593,1417`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L562-L593) transmits every `2000 ms` over WS text frame (`0x01`) with 22 keys: `type` (`"telemetry"`), `fw` (`"V3.0.0"`), `ble_id`, `mode`, `rate_sps`, `pga`, `sps`, `sd_rec`, `markers`, `usb_only`, `vbat_mv`, `bat_pct`, `loff_p`, `ai_state`, `ai_rf_prob`, `ai_lr_prob`, `ai_bsi`, `ai_dar`, `ai_usable_ch`, `ble_mode`, `ble_burst`, `low_power`. |
| Commands & Zero WS ACK | Incoming WS text frames (`0x01`) invoke `onWifiRemoteCommand` -> `g_bridge.processExternalCommand` -> `handleAsciiCommand` ([`wifi_ws_link.h:333-336`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L333-L336), [`esp32_ads1299_bringup.ino:1236-1238`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1236-L1238), [`pc_bridge.h:214-251`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L214-L251)). **Zero WS ACK is returned** (`sendAckBytes` at [`pc_bridge.h:58-76`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L58-L76) writes only to UART `Serial`). |
| Reconnect & Watchdog | [`wifi_ws_link.h:111-165,235,331-332`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L111-L165): Wi-Fi retry `15000 ms`, TCP timeout `350 ms`, WS handshake timeout `4000 ms`, `WLINK_BACKOFF` `3000 ms`, replies `0x0A` Pong to `0x09` Ping. [`esp32_ads1299_bringup.ino:1394-1415`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1394-L1415): ADS1299 DRDY stall watchdog `1600 ms`, hotplug retry `5000 ms`. |

### 2.2 Layer 2: Python Bridge & Studio (`hardware/src/`)

- [`protocol_codec.py:47-77`](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L47-L77): Implements `build_wifi_set_cmd` (`WIFI_SET ...`, default `192.168.1.100:4000/ws/hardware`) and `build_eeg_stream_frame` (197B `0xA5..0x5A` codec).
- [`neurolink_bridge.py:219-268,325-336,524-540`](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L219-L268): Provides standalone `HardwareWsServer` (`0.0.0.0:4000/ws/hardware` — port collision with Express `:4000` if co-located) and `post_eeg_epoch` which `POST`s CSV epochs to `/api/qeeg/analyze-csv` (up to `max_retries=2`, `0.3*(attempt+1)`s backoff) with **only** `Content-Type` and `Accept` headers (**no** `x-nodered-secret`, `x-device-key`, or session cookie).
- [`pc_eeg_studio.py:276-284,311-313,338`](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/pc_eeg_studio.py#L276-L284): Defaults `--neurolink-url http://localhost:4000` and calls `post_eeg_epoch` with the same unauthenticated headers.

### 2.3 Layer 3: Node-RED Visual Gateway (`node_red/`)

- Listens on `127.0.0.1:1880/ws/hardware` (`ws-listener-hw`, no WS `Origin`/key check).
- Routes `ws-in-gateway` → `fn-decode-esp32` → `sw-gateway-route` → `http-post-telemetry` / `http-post-samples` (`POST http://127.0.0.1:4000/api/devices/ingest/{telemetry,samples}` with `x-nodered-secret`).
- Routes `ws-in-alerts` → `fn-eval-alerts` → `sw-alert-severity` → `http-post-alert-{crit,warn}` (failed to emit in live `node-red@5.0.12` test; see Gap Analysis).
- Routes `ws-in-epoch` + `inj-flush-epoch` → `fn-buffer-epoch` → `http-post-qeeg-csv` → `fn-wrap-epoch` → `http-post-ingest-epoch`.
- Exposes `POST /device/command` and `GET /gateway/status` guarded by DEP-1 `httpNodeMiddleware` (`503`/`401` timing-safe) and `fn-build-cmd` → `ws-out-cmd` (`ws-listener-hw` broadcast).

### 2.4 Layer 4: Express Backend (`server/src/`)

| Subsystem / File | Verified Behavior & Evidence |
| :--- | :--- |
| Middleware Ordering ([`app.ts:127-158`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L127-L158)) | `/api/devices/ingest` (`devicesIngestRouter`) is mounted at `L128` **before** `globalLimiter`, `loadSession`, and `csrfProtection`, gated by `ingestLimiter` (`1200/min`, [`rateLimit.ts:35`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L35)). `/api/devices` (`devicesRouter`) and `/api/qeeg` (`qeegRouter`) sit behind `globalLimiter` (`600/min`), `loadSession`, and `csrfProtection`. |
| Ingestion Auth ([`devices.routes.ts:42-102`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L42-L102), [`devices.service.ts:160-188`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L160-L188)) | `authenticateIngestRequest` accepts timing-safe `x-nodered-secret` or `x-device-key` (`>=8` chars, `sha256` lookup matching `deviceCodeHint`). `qeeg.routes.ts:243-265` (`requireQeegAuthOrIngest`) accepts session auth OR `x-nodered-secret` / `x-device-key`. |
| Direct WS Server ([`hardware.ws.ts:153-425,522-602`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L228-L420)) | `evaluateWsUpgradeOrigin` rejects absent `Origin` in prod when `!hasDeviceAuthHeader` (`403 WS_ORIGIN_REQUIRED`) and rejects disallowed `Origin` (`403 WS_ORIGIN_FORBIDDEN`). `extractWsDeviceApiKey` blocks `?key`/`?apiKey` (`401 QUERY_KEY_AUTH_DISABLED`) and reads `x-device-key` / `Authorization: Bearer`. `decodeEsp32BinaryFrames` performs byte-resync (`offset += 1`). Disconnect (`unregisterClient`) sets `ONLINE`/`STREAMING` -> `OFFLINE` (leaves `ALERT` intact). Server replies `0x0A` Pong to `0x09` Ping but **never sends periodic Pings**. |
| Ingestion & Commands ([`devices.service.ts:332-705,860-926`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L332-L705)) | `ingestTelemetry` updates `HardwareDevice`, logs `DeviceTelemetryLog` (prunes to 500 every 50 writes), emits `device:telemetry`, and generates 30s-debounced `STROKE_ALERT` (`CRITICAL`), `LOW_BATTERY` (`WARNING`), and `LEAD_OFF` (`WARNING`) alerts (`device:alert`). `ingestSamples` writes to 2,000-sample `sampleRingBuffers`, throttles DB touch (`1500 ms`), and emits `device:waveform` (`50 ms` throttle). `sendDeviceCommand` tries `WS_DIRECT`, falls back to `POST ${NODERED_URL}/device/command` (`1500 ms` timeout), else returns `{ dispatched: false, via: 'OFFLINE' }`. |
| Realtime SSE ([`realtime.bus.ts:3-4`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L3-L4), [`realtime.routes.ts:7-30`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30)) | `GET /api/realtime/stream` (`requireAuth`) sends `connected`, `: heartbeat` every `20_000 ms`, max `5` streams/user. Emits **4** device events: `device:waveform`, `device:telemetry`, `device:alert`, `device:session` (no `device:status` event). |

### 2.5 Layer 5: React UI (`client/src/`)

- **Endpoints ([`endpoints.ts:804-870`](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L804-L870)):** `devicesApi` covers `GET /devices`, `POST /devices`, `PATCH /devices/:id`, `DELETE /devices/:id`, `GET /devices/:id/telemetry`, `POST /devices/:id/command`, `POST /devices/:id/simulate`, `POST /devices/:id/alerts/:alertId/ack`, `POST /devices/:id/sessions/capture` (`ble-sync` exists in backend but is unused in UI).
- **SSE + Polling ([`useRealtimeEvents.ts:7-80`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L7-L80), [`HardwareDevicePanel.tsx:582-620,693-717`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L582-L620)):** `useRealtimeEvents` listens to all 4 `device:*` SSE events on `/api/realtime/stream`, dispatches `neurolink:device-event`, and invalidates `['devices']` (except `device:waveform`). `HardwareDevicePanel.tsx` additionally polls `/devices` every `15000 ms` and `/devices/:id/telemetry` every `12000 ms`.
- **Oscilloscope, Telemetry, Alerts, Commands & Hardcoded Ports ([`HardwareDevicePanel.tsx:242-544,786-808,893-900,1548-1938`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L893-L900)):** `OscilloscopeCanvas` renders 8-ch `<canvas>` via `rAF` (`RING_CAPACITY = 1000`, 0.5 Hz HPF + 50 Hz notch, `auto`/50/100/200 µV, `RAIL!` detector). Connection strings hardcode `:4000` (`wsFullUrl`, `wifiSetCli`) and default Node-RED link to `http://127.0.0.1:1880` (**never probes `/gateway/status`**). Command UI (`MKR`, `REC_START`, `REC_STOP`) shows HTTP dispatch toast (`res.dispatched`) with no hardware ACK indicator.

---

## 3. Verified Facts — DEP-1 Compatibility Matrix

| Path / Client | Target Endpoint | Non-Prod (`NODE_ENV != production`) | Production (`NODE_ENV = production`) | Root Cause / Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Untouched ESP32** (`wifi_ws_link.h`) → **Express WS** | `ws(s)://<host>:4000/ws/hardware` | **WORKS** (falls back to `NL-HOLTER-01` or newest device) | **FAIL (`403 WS_ORIGIN_REQUIRED` / `401 Unauthorized`)** | [`hardware.ws.ts:254-262,363-382`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L254-L262): firmware sends neither `Origin` nor `x-device-key`/`Bearer`. |
| **Untouched ESP32** (`wifi_ws_link.h`) → **Node-RED WS** | `ws://<host>:1880/ws/hardware` | **WORKS** (when Node-RED installed; verified in isolated `5.0.12` test) | **WORKS locally** (`127.0.0.1:1880` / LAN if Node-RED installed) | `ws-listener-hw` has no `Origin`/key gate; `fn-decode-esp32` attaches `x-nodered-secret` to Express HTTP calls. **Blocked on current host** (`node-red` CLI absent). |
| **`neurolink_bridge.py` / `pc_eeg_studio.py`** → **Express qEEG** | `POST :4000/api/qeeg/analyze-csv` | **FAIL (`401 UNAUTHORIZED`)** | **FAIL (`401 UNAUTHORIZED`)** | [`qeeg.routes.ts:243-265`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L243-L265) requires session cookie, `x-nodered-secret`, or `x-device-key`; [`neurolink_bridge.py:234-239`](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L234-L239) sends none. |
| **Express Backend** → **Node-RED Command/Status** | `POST :1880/device/command` | **WORKS** (with matching `NODERED_INGEST_SECRET`) | **WORKS** (with matching `NODERED_INGEST_SECRET`) | [`devices.service.ts:887-893`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L887-L893) sends `x-nodered-secret`; verified live (`200`/`401`/`503`). |
| **`start_unified_server.py`** → **Node-RED Status** | `GET :1880/gateway/status` | **FAILS HTTP (`401`), falls back to TCP** | **FAILS HTTP (`401`), falls back to TCP** | [`start_unified_server.py:728-731`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L728-L731) omits `x-nodered-secret`. |

---

## 4. Assumptions / Hypotheses

- **H1 (Production ESP32 Deployment Topology):** Unless `wifi_ws_link.h` is updated to send `x-device-key` (or `Authorization: Bearer`) over `wss://`, physical ESP32 devices in production cannot connect directly to Express `/ws/hardware` and must either target a co-located Node-RED `:1880` gateway or receive a firmware auth-header update.
- **H2 (Python Bridge Intended Usage):** `neurolink_bridge.py` and `pc_eeg_studio.py` were authored before DEP-1 added `requireQeegAuthOrIngest` to `/api/qeeg/analyze-csv` and therefore have never been re-verified against the DEP-1-hardened Express server.

---

## 5. Recommendations

1. **Add `x-device-key` Support to ESP32 Firmware (`wifi_ws_link.h`) & `WIFI_SET`:** Extend `WifiWsLink` to store/send `x-device-key` (and `deviceCode`) during the WS upgrade handshake, and update `devices.service.ts:794` `wifiSetCommand` guidance accordingly.
2. **Add Auth Header Flag to `neurolink_bridge.py` / `pc_eeg_studio.py`:** Add `--device-key` / `NEUROLINK_DEVICE_KEY` (or `--nodered-secret` env var) to `post_eeg_epoch` so Python tools pass `requireQeegAuthOrIngest`.
3. **Dynamic Host/Port & Live Gateway Health in `HardwareDevicePanel.tsx`:** Expose backend gateway readiness (via authenticated Express proxy to `/gateway/status`) instead of static `http://127.0.0.1:1880`, and avoid hardcoding `:4000` when behind a reverse proxy.
