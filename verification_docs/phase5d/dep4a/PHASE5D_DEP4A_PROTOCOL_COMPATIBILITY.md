# Phase 5D-DEP-4A: Cross-Layer Protocol Compatibility Matrix

> **Audit Mode:** Strictly Read-Only (`ZERO source files modified`, `NO hardware flashed or modified`)  
> **Gate Verdict:** **`NOT READY`** — `DEP-4B` compilation is blocked by 2 missing Arduino libraries (`Adafruit GFX Library`, `NimBLE-Arduino` 2.x); physical HIL & production are blocked by 4 `CRITICAL` and 14 `HIGH` findings.  
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Staged: `0` | `(git status --short).Count = 147` (`32` modified, `115` untracked) | `DEP-3` manifest: **`28/28`** (`HASH_MISMATCHES=0`) | `F-001`: intact ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88)) | `PG_PROC=0` | `LISTEN_COUNT=0` | `postmaster.pid=False` | `STATE_STORE_BACKEND` unset.

---

## 1. Cross-Layer Architecture & Mismatch Topology

🛠️ [Sử dụng Kỹ năng: mermaid-expert] — Tạo sơ đồ luồng ngang (`flowchart LR`) nền trắng chữ đen với đường cong mượt (`curve: 'basis'`) thể hiện các điểm đứt gãy giao thức giữa 5 tầng.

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
    'nodeSpacing': 45,
    'rankSpacing': 65
  }
}}%%
flowchart LR
  FW["ESP32 Firmware v3\n(ws:// only, glasses AI, 384B CLI)"]
  BR["Python Bridge\n(neurolink_bridge.py, no hb_ack)"]
  NR["Node-RED Gateway\n(500 SPS eff, session_replaced JSON)"]
  EX["Express Backend\n(wss/Origin, ai_dar<=100, EpochTracker)"]
  CL["React EEG Client\n(WIFI_SET ?deviceCode, sps<=4000)"]

  FW -->|"197B no CRC/seq + raw rate_sps"| NR
  FW -->|"ws:// plaintext + 1ms RX timeout"| EX
  FW -->|"30s idle drop (no hb_ack)"| BR
  NR -->|"no epoch on telemetry/samples + 500 SPS"| EX
  EX -->|"4001 close / idempotent cmds unknown"| FW
  EX -->|"WIFI_SET omits key/code"| CL
  CL -->|"actualSps>4000 reject + notch mistuned"| EX
```

---

## 2. Layer Inventory & Provenance

| Layer | Primary Artifacts | Key Protocol Role |
| :--- | :--- | :--- |
| **Firmware (`ESP32-WROOM-32` + `ADS1299`)** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h), [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h), [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h), [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h) | Acquires 8ch 24-bit samples (`HSPI`), runs TinyML RF/LR (`250 Hz`), streams `197B` binary frames over UART (`921600 bps`), Wi-Fi WS (`<= 500 SPS`), BLE (`<= 250 SPS`), and handles JSON telemetry/commands. |
| **Python Host Bridge** | [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py), [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py), [pc_eeg_studio.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/pc_eeg_studio.py) | Standalone RFC 6455 WS server (`HardwareWsServer`) & UART bridge forwarding 4s epochs to `/api/qeeg/analyze-csv`. Enforces `COM10` port lock. |
| **Node-RED Gateway** | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) | Terminates ESP32 WS (`/ws/hardware`), re-frames `197B` streams (`gwRxBySession`), tracks `gwSessionSeq` + `gatewayBootId`, relays to Express `/ingest/*`. |
| **Express Backend** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts), [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts) | Validates Zod schemas, enforces `GatewayEpochTracker` & WS `WS_DIRECT` upgrade auth, dispatches idempotent/non-idempotent commands, stores device state. |
| **React EEG Client** | [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx), [types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts) | Renders live oscilloscope & 50 Hz notch / 0.5 Hz HPF, validates telemetry payloads, generates `WIFI_SET` provisioning CLI commands. |

---

## 3. Exhaustive 8-Dimension Compatibility Matrix

### Dimension 1: Authentication, Transport Security (TLS) & Provisioning

| Attribute | Firmware | Python Bridge | Node-RED | Express Backend | React Client |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Transport Scheme** | Plaintext `ws://` only via `WiFiClient` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L4), [L397](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L397)) | Plaintext `ws://` only ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L863-L941)) | Plaintext `ws://` only ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Supports `ws://` and TLS-terminated `wss://` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L454-L648)) | Previews `wss://` when page is HTTPS ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1251-L1256)) |
| **WS Upgrade Headers** | Sends `x-device-code` + `x-device-key`; sends **no** `Origin` header ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L678-L685)) | Sends/checks headers + first-frame `auth` JSON ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L418-L509)) | Ignores WS upgrade headers & `Origin` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L38), [L70](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Requires `x-device-code` + `x-device-key`/`Bearer` **at upgrade**; `WS_REQUIRE_ORIGIN=true` rejects missing `Origin` with `403 WS_ORIGIN_REQUIRED` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L477-L489)) | N/A (UI provisioning preview) |
| **Post-Upgrade Auth** | Sends first-frame `auth` JSON ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L724-L742)) | Checks first-frame `auth` JSON | Accepts first-frame `auth` JSON only ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200)) | Optional post-upgrade `auth` JSON; omits `heartbeatTtlMs`/`sessionSeq` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L782-L827)) | N/A |
| **Query-String Secret Ban** | Strips `?key=`, `apikey=`, `token=` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L87-L103)) | Rejects `?key=`, `apiKey=`, `token=` ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L108-L116)) | Cannot inspect/reject `?key=` on WS upgrade | `extractWsDeviceApiKey` bans `?key=`/`?apiKey=` but omits `?token=` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L498)) | Preview appends `?deviceCode=` to path ([hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L546)) |
| **`WIFI_SET` CLI Format** | Requires `WIFI_SET <ssid>\|<pass>\|<host>\|<port>\|<path>\|<device_code>\|<device_key>` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1169-L1213)) | `build_wifi_set_cmd` matches firmware | N/A | Preview omits `\|<device_code>\|<device_key>` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1160)) | Preview omits `\|<device_code>\|<device_key>` & appends `?deviceCode=` ([hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L534-L547)) |

**Confirmed Mismatches:**
1. **`CRITICAL` — `WIFI_SET` Provisioning Failure:** Client & Express previews omit `|<device_code>|<device_key>` and inject `?deviceCode=`, leaving firmware NVS unprovisioned (`AUTH_NOT_CONFIGURED`) ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L190-L192), [L657](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L657)).
2. **`CRITICAL` — Zero TLS (`wss://`) Support:** `WiFiClient` cannot connect to HTTPS/TLS-terminated `wss://` production endpoints and exposes `x-device-key` + EEG waveforms in plaintext ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L670-L686)).
3. **`MEDIUM` — `WS_REQUIRE_ORIGIN` Blocks Firmware:** Express rejects firmware lacking `Origin` header (`403`) when `WS_REQUIRE_ORIGIN=true`, whereas Node-RED cannot validate upgrade headers or query-string `?key=` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L477-L489)).
4. **`LOW` — Query Secret Ban Gap:** Express `extractWsDeviceApiKey` does not check `?token=` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L498)).

---

### Dimension 2: Binary 197-Byte Packet Framing, Resync & Integrity (CRC)

| Attribute | Firmware | Python Bridge | Node-RED | Express Backend | React Client |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Wire Frame (`197 B`)** | `0xA5` SOF, `0xC2` len(`194`), `0x11` addr, `0xD3` (`0xC2^0x11`), `48 x float32 LE`, `0x5A` EOF ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L367-L375), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L50-L59), [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L198-L206)) | Expects `197 B` (`0xA5 C2 11 D3 ... 0x5A`) ([protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L71-L77)) | Expects `197 B` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Expects `197 B` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L379-L407)) | Receives parsed JSON sample batches ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L840-L855)) |
| **Cross-Frame Resync** | Sends whole `197 B` packet per `sendBinary` | `StreamFrameParser` sliding resync across reads ([protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L124-L172), [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L960-L969)) | `gwRxBySession` per-session buffer up to `3940 B` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | **NO** cross-WS-message remainder buffer in `decodeEsp32BinaryFrames` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L379-L407), [L969-L985](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L969-L985)) | N/A |
| **NaN / Inf Handling** | Emits IEEE-754 `float32` | `decode_eeg_payload` lacks NaN/Inf filter | Rejects entire frame on non-finite `float32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Coerces `NaN`/`Inf` to `0` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L397-L402)) | Coerces non-finite to `0` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L840-L855)) |
| **Payload CRC / Seq / Marker** | **None** (`0xD3` is constant; no seq counter, marker, or `status24`) | **None** | **None** | **None** | **None** |

**Confirmed Mismatches:**
1. **`HIGH` — Express `WS_DIRECT` Split-Frame Loss:** `decodeEsp32BinaryFrames` drops any `197 B` frame split across TCP/WS binary chunks and silently masks `NaN`/`Inf` as `0` instead of rejecting/resyncing ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L379-L407)).
2. **`HIGH` — Zero Payload CRC or Sequence Counter:** Silent payload bit-flips over `921600 bps` UART / BLE / Wi-Fi and dropped packets go completely undetected; live streams also strip event markers and `LOFF` `status24` (present only in `44 B` SD `.BIN` records) ([sd_holter.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/sd_holter.h#L15-L63)).

---

### Dimension 3: Telemetry JSON Schema & Bounds

Firmware emits 23 keys in [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L569-L591): `type`, `fw`, `deviceCode`, `ble_id`, `mode`, `rate_sps`, `pga`, `sps`, `sd_rec`, `markers`, `usb_only`, `vbat_mv`, `bat_pct`, `loff_p`, `ai_state`, `ai_rf_prob`, `ai_lr_prob`, `ai_bsi`, `ai_dar`, `ai_usable_ch`, `ble_mode`, `ble_burst`, `low_power`.

| Field / Rule | Firmware | Node-RED | Express (`devices.schemas.ts`) | React Client |
| :--- | :--- | :--- | :--- | :--- |
| **`ai_dar`** | Unbounded ratio; up to `~1e12` when alpha power approaches `0` ([tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L322)) | Forwards raw value ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Rejects `ai_dar > 100` with **HTTP 400** ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L88)) | Clamps/renders telemetry |
| **`actualSps` / `sps`** | Emits raw DRDY frequency `sps` (e.g. `4001.5` under oscillator jitter) ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L576)) | Passes `sps` | Allows `actualSps <= 16000` ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L63-L68)) | Rejects `actualSps > 4000` as corrupted & drops telemetry UI ([hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L101-L102), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1270-L1275), [L1860](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1860)) |
| **`usb_only`** | Sets `usb_only: true`, `vbat_mv: 0`, `bat_pct: 100` ([power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L76-L80)) | Forwards `usb_only` | Not mapped onto `HardwareDevice` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L233-L265)) | Displays `100% (0mV)` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1713-L1715)) |
| **`loff_n` & BLE fields** | Omits `loff_n` in WS JSON (`loff_p` only); emits `ble_id`, `ble_mode`, `ble_burst`, `low_power` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L570), [L582](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L582)) | `fn-eval-alerts` checks snake_case keys only ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L292)) | Strips `ble_id`, `ble_mode`, `ble_burst`, `low_power` via Zod ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L58-L94)) | `HardwareDeviceItem` TS type omits `actualSps` ([types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L949-L978)); simulator fallback uses `STROKE_RISK` instead of `STROKE_ALERT` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1293)) |

---

### Dimension 4: Heartbeat, Session Sequence & Epoch Guards

| Attribute | Firmware | Python Bridge | Node-RED | Express Backend |
| :--- | :--- | :--- | :--- | :--- |
| **Heartbeat & Idle Timeout** | Sends `heartbeat` every `10s` (`1s–60s` clamp); `rx_idle_timeout` `30s` (`3s–300s` clamp) ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L75-L85), [L335-L350](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L335-L350)) | `HardwareWsServer` sends **no** `heartbeat_ack` or WS `Ping` ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L944-L948)) | Replies `heartbeat_ack` (without `ok`/`seq`); tracks `gwSessionSeq` + `gatewayBootId` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200), [L1308](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1308)) | Sends WS `Ping` every `10s`; enforces `offlineTtlMs >= 2 * heartbeatIntervalMs` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L137), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L718-L757)) |
| **`GatewayEpochTracker`** | N/A | N/A | Attaches `gatewayBootId`/`sessionSeq` to heartbeat/ack only | Enforced on `/ingest/heartbeat` & `/ingest/command-ack`; **NOT** enforced on `/ingest/telemetry` or `/ingest/samples` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L540), [L744](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L744), [L1381](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1381), [L1433](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1433)) |

**Confirmed Mismatches:**
1. **`HIGH` — Stale Telemetry/Samples Zombie Resurrection:** Because `GatewayEpochTracker` is bypassed on `/ingest/telemetry` and `/ingest/samples`, delayed HTTP packets from a dead gateway epoch can flip an `OFFLINE` device back to `STREAMING`/`ONLINE`.
2. **`MEDIUM` — Python Bridge 30s Idle Disconnect Loop:** `HardwareWsServer` never sends `heartbeat_ack` or `Ping`, causing ESP32 `rx_idle_timeout_ms_` (`30s`) to drop and reconnect repeatedly when idle.
3. **`MEDIUM` — HB/TTL Coupling & Multi-Device Status:** Firmware clamps `heartbeat_ms_` and `rx_idle_timeout_ms_` independently; Node-RED `fn-ws-status` only emits offline when `clientCount === 0` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1364)).

---

### Dimension 5: Command Lifecycle, ACK, Idempotency & Field Lengths

| Attribute | Express Backend | Node-RED | Firmware |
| :--- | :--- | :--- | :--- |
| **Idempotent Command Set** | `IDEMPOTENT_COMMANDS = {STATUS, PING, HEARTBEAT, LED_ON, LED_OFF, INFO}` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L8-L15)) | Relays commands verbatim ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L189)) | **ALL 6** return `UNKNOWN_COMMAND`; firmware supports `I`, `AI`, `PWR`, `SD_LIST`, `WIFI_STATUS`, `BLE_STATUS`, `POWER_STATUS` and deduplicates **any** identical `commandId`+`command` in an 8-slot ring ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1089-L1312), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L573-L576), [L769-L777](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L769-L777)) |
| **`commandId` Max Length** | `120` chars ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L40)) | `128` chars ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L189)) | Silently truncated to **`64` chars** (`char[65]`) -> ACK correlation fails (`UNKNOWN_COMMAND_ID`) ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L389-L392), [L592-L595](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L592-L595)) |
| **`command` Max Length** | `120` chars ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L159)) | `128` chars ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L189)) | Silently truncated to **`47` chars** ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L634-L639)) |
| **`detail` Max Length** | `500` chars ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L166)) | Relays firmware string | Silently truncated to **`63` chars** |
| **Graceful Disconnect JSON** | `WS_DIRECT` ignores `type: 'disconnect'` JSON ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L991-L1163)) | Handles `type: 'disconnect'` -> `failByDeviceDisconnect` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Emits `type: 'disconnect'` JSON before socket close ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L611-L618)) |

---

### Dimension 6: Sampling Rate, Decimation & `actualSps`

| Layer | Rate Behavior | Decimation / Reporting |
| :--- | :--- | :--- |
| **Firmware (`ADS1299`)** | Supports `250 / 500 / 1000 / 2000 / 4000` SPS ([ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h#L94-L97)); default `500` SPS, `PGA=12` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L478)) | Telemetry sends raw `rate_sps` & raw DRDY `sps` (e.g. `2000`), while WS binary decimates `> 500 -> <= 500 SPS` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L357)) and BLE decimates `<= 250 SPS` ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L149-L150)). |
| **Node-RED** | Computes effective WS rate via `computeEffectiveWsRate` (`<= 500`) ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Overwrites `sampleRateSps = effectiveRate` (`500`) on `/ingest/samples`, while `/ingest/telemetry` overwrites `sampleRateSps = 2000`. |
| **Express Backend** | `ingestTelemetry` writes `device.sampleRateSps` (`2000`); `ingestSamples` overwrites (`500`) ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L623), [L786](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L786)) | `WS_DIRECT` (`hardware.ws.ts`) omits `sampleRateSps` on `ingestSamples` and lacks decimation awareness ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L974-L979)). |
| **React Client** | `OscilloscopeCanvas` calculates `50 Hz` notch & `0.5 Hz` HPF coefficients from `nominalSpsVal` (`selectedDevice.sampleRateSps`) ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1302), [L2154](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2154)) | **`CRITICAL` Ping-Pong & Filter Mistuning:** When `rate_sps=2000`, `sampleRateSps` ping-pongs `2000 <-> 500`, mistuning the 50 Hz notch to 12.5 Hz. Add Device UI also offers only `250/500/1000` Hz and defaults `PGA=24` vs firmware `PGA=12` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L725), [L1994-L1997](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1994-L1997)). |

---

### Dimension 7: Disconnect, Reconnect & `session_replaced`

| Condition | Node-RED | Express Backend | Firmware Behavior |
| :--- | :--- | :--- | :--- |
| **Duplicate Session (`session_replaced`)** | Sends `type: 'session_replaced'` JSON without closing old socket ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200)) | Closes old socket with WS close code `4001 SESSION_REPLACED` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L657-L662)) | **`CRITICAL`:** Completely ignores both `session_replaced` JSON and WS close `4001`; enters `WLINK_BACKOFF` and reconnects every `3–10s` in an infinite ping-pong loop ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L721-L795), [L878-L883](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L878-L883)). |
| **Auth Rejection (`auth_result ok:false`)** | Emits `auth_result` `ok: false` | Emits HTTP `401`/`403` on upgrade or close | Retries every `10s` indefinitely without halting or surfacing permanent credential fault. |

---

### Dimension 8: Device Identity (CM08) & Channel Montage

| Attribute | Firmware | Python Bridge | Node-RED | Express Backend | React Client |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CM08 Device Code Regex** (`/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/`) | Enforced + trim + uppercase for Wi-Fi `deviceCode` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L49-L63)); BLE uses separate EfuseMAC `NL-XXXXXX` ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L239)) | Matches CM08 + strip + upper ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L62), [L95](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L95)) | Matches CM08 + trim + `toUpperCase` ([settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Matches CM08; `isValidDeviceCode` omits `.trim()` unless caller calls `normalizeDeviceCode` first ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L112-L119)) | Matches CM08 + trim + `toUpperCase` ([hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L15-L21)) |
| **Channel Montage (`CH1..CH8`)** | **Split:** `tinyml_stroke_edge.h` uses `glasses` `[FP1,FP2,F3,F4,F7,F8,T3,T4]` ([tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L10), [L175-L178](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L175-L178)); `.ino` TFT uses `neurolink6` `[F3,F4,C3,C4,O1,O2,T3,T4]` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L970)) | Supports `raw`, `glasses`, `neurolink6` ([protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L20-L24)) | Hardcodes `neurolink6` `[F3,F4,C3,C4,O1,O2,T3,T4]` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) | Hardcodes `neurolink6` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L51)) | Hardcodes `neurolink6` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L840-L855)) |

---

## 4. Read-Only & Safety Attestation

- **ZERO source files modified**; **NO hardware flashed or opened**.
- Toolchain findings reflect empirical verification of the un-PATH'd `arduino-cli.exe` (`1.5.1`) and `esp32:esp32` (`3.3.12`) core (`--preprocess` exit `1`: missing `Adafruit_GFX.h` & `NimBLE-Arduino` 2.x).
