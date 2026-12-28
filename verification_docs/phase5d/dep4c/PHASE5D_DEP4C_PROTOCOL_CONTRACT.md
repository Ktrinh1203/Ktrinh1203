# Phase 5D-DEP-4C Protocol Contract

> **Final Gate:** `APPROVED WITH RESTRICTIONS`
> **Mandatory Flags:** `PHYSICAL_HIL = NOT PERFORMED` | `FIRMWARE_BUILD = DEFERRED` | `PRODUCTION_READINESS = NOT APPROVED`

## 1. Contract Authority & Baseline

The machine-readable single source of truth for Phase 5D-DEP-4C is [protocol_contract.json](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/protocol_contract.json#L1-L319) (contract version `5d-dep-4c-1.0.0`, `effectivePhase: "PHASE 5D-DEP-4C"`).

| Invariant | Verified Value |
| :--- | :--- |
| **Git Baseline** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits/pushes) |
| **Firmware & DB Isolation** | `0` firmware source edits, `0` Arduino library installs, `0` Prisma migrations |
| **F-001 Data Integrity** | Intact (`eeg_datasets.json` SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`; `communities.json` SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) |
| **External Backup** | `D:\Antigravity\Neurolink_V1.1_backups_dep4c_20261227T155631Z` (`icacls` exit `0`, `14/14` matched, `.env` excluded) |

---

## 2. End-to-End Wire Protocol Flow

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
  Dev["Device / Simulator"]
  Upgrade["WS Upgrade (x-device-code + x-device-key)"]
  AuthFrame["First-Frame JSON auth -> auth_result"]
  Stream["Telemetry JSON + 197B Binary + Heartbeat"]
  Cmd["Server cmd -> Device ack -> ack_result"]
  Close["Close 4000 (TIMEOUT) / 4001 (SESSION_REPLACED) / 4003 (AUTH)"]

  Dev --> Upgrade
  Upgrade --> AuthFrame
  AuthFrame -->|"ok: true"| Stream
  AuthFrame -->|"ok: true"| Cmd
  AuthFrame -->|"ok: false"| Close
  Stream -->|"TTL / Duplicate Session"| Close
```

---

## 3. Device Identity (`deviceCode`)

| Property | Contract Rule | Source Anchor |
| :--- | :--- | :--- |
| **Regex** | `^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$` | [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4) |
| **Length & Characters** | `2` to `40` characters; leading `[A-Za-z0-9]`; body `[A-Za-z0-9._-]` | [protocol_contract.json](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/protocol_contract.json#L4-L15) |
| **Normalization** | `trim().toUpperCase()` before regex validation & map lookups (`LOW-04` parity) | [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L183-L190), [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L9-L21) |

---

## 4. WebSocket Authentication & TLS Policy (`/ws/hardware`)

1. **Upgrade Headers:** Devices supply `x-device-code` and `x-device-key` (or `Authorization: Bearer <apiKey>`).
2. **Query-String Ban (`LOW-02`):** URLs containing `?key=`, `?apiKey=`, or `?token=` (case-insensitive) are rejected at HTTP upgrade with `401 Unauthorized` and code `QUERY_KEY_AUTH_DISABLED` in [`extractWsDeviceApiKey`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L583-L597).
3. **Origin Evaluation:** [`evaluateWsUpgradeOrigin`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L543-L581) enforces `WS_ORIGIN_FORBIDDEN` (`403`) on disallowed origins and `WS_ORIGIN_REQUIRED` (`403`) when `WS_REQUIRE_ORIGIN=true`, cookies/`sec-fetch-site` headers are present, or in production without device auth headers.
4. **First-Frame Handshake:** After upgrade, the client sends JSON `{ "type": "auth", "deviceCode": "<DEVICE_CODE>", "deviceKey": "<DEVICE_KEY>" }` (`apiKey` accepted as alias). Server replies with:
   - Success: `{ "type": "auth_result", "ok": true, "deviceCode": "<DEVICE_CODE>", "sessionId": "<SESSION_ID>" }` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1175-L1182)).
   - Failure: `{ "type": "auth_result", "ok": false, "error": "DEVICE_IDENTITY_MISMATCH | DEVICE_AUTH_FAILED" }` followed by WS close code `4003` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1128-L1173)).
5. **TLS Policy (`CRIT-01` Class B Firmware Handoff):** Production deployments require `wss://`; local benchtop/simulator staging uses `ws://`.

---

## 5. Provisioning CLI Format (`WIFI_SET`, `CRIT-02`)

Aligned across Express, React client, and ESP32 firmware:

- **Canonical 7-field command:** `WIFI_SET <SSID>|<PASS>|<GATEWAY_HOST>|<GATEWAY_PORT>|/ws/hardware|<DEVICE_CODE>|<DEVICE_KEY_FROM_ABOVE>`
- **Full 9-field firmware syntax** ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1168-L1226)): `WIFI_SET <ssid>|<pass>|<host>|<port>|<path>[|<device_code>[|<device_key>[|<heartbeat_ms>[|<idle_timeout_ms>]]]]` (max ASCII line length `384` bytes).
- **Software Alignment:** [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1239) and [`buildWifiSetCli`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L553-L581) emit pipe-delimited `/ws/hardware|<DEVICE_CODE>|<PLACEHOLDER>` and strip legacy `?deviceCode=` query suffixes.

---

## 6. 197-Byte Binary ADS1299 Frame Contract (`HIGH-04`, `HIGH-05`)

| Byte Offset | Size (Bytes) | Field / Encoding | Value / Semantics |
| :--- | :--- | :--- | :--- |
| `0..3` | `4` | Sync Header | `[0xA5, 0xC2, 0x11, 0xD3]` |
| `4..195` | `192` | EEG Sample Matrix | `6` samples x `8` channels = `48` little-endian IEEE 754 `float32` values in uV |
| `196` | `1` | Frame Trailer | `0x5A` |
| **Total** | **`197`** | **Channel Order** | `F3, F4, C3, C4, O1, O2, T3, T4` |

### Stream Resynchronization & Non-Finite Rejection (`HIGH-05`)

- [`decodeEsp32BinaryStream`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L399-L487) maintains a per-socket `rxRemainder` buffer capped at `MAX_BINARY_REMAINDER_BYTES = 3940` (`20` frames) in [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L32), reassembling frames split across WebSocket message boundaries and resyncing byte-by-byte on corrupt prefixes while recording `resyncCount` / `resyncSkippedBytes`.
- Any frame containing `NaN` or `Infinity` is **rejected in full** (`nonFiniteFrames += 1`, recorded as `NON_FINITE_FLOAT32`), replacing prior zero-coercion ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L449-L462), [`#L1100-L1104`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1100-L1104)).
- **Documented Class B Firmware Handoff Gaps (`HIGH-04`):** The current 197-byte wire format lacks a payload CRC checksum, monotonic frame sequence number, and sample timestamp; it relies on the 4-byte header, `0x5A` trailer, and TCP/RFC 6455 framing.

---

## 7. Sampling Rate Separation & Decimation (`CRIT-03`)

| Parameter | Domain & Bounds | Authoritative Storage / Usage |
| :--- | :--- | :--- |
| **Nominal ADC Rate (`sampleRateSps`)** | `[125, 4000]` SPS (ADS1299: `250, 500, 1000, 2000, 4000`; default `500`) | `HardwareDevice.sampleRateSps`; **preserved** on `ingestTelemetry` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L671)) |
| **Firmware WS Decimation** | `decim = r > 500 ? Math.floor(r / 500) : 1` (max `500` SPS over WS) | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L355-L360), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) |
| **Observed Stream Rate (`actualSps`)** | `[0, 16000]` SPS (`ingestSamples`: `[1, 16000]`) | `DeviceTelemetryLog.actualSps` & `observedActualSpsByDevice`; drives client 50 Hz notch filter (`effectiveNotchSampleRateSps`, [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1310-L1318), [`#L2167-L2170`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2167-L2170)) |

---

## 8. Telemetry Schema & Boundary Rules (`HIGH-10`, `HIGH-11`)

Defined in [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L58-L95) and [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L99-L108):

| Wire Key (`snake_case`) | API Alias (`camelCase`) | Type & Bounds | Notes |
| :--- | :--- | :--- | :--- |
| `fw` | `firmwareVersion` | `string` (max 30) | Firmware version tag |
| `mode` | `mode` | `string` (max 20) | `EEG`, `SHORT`, `TEST`, `EMG` |
| `rate_sps` | `rateSps` | `int` `[1, 16000]` | Nominal ADC rate reported by device |
| `pga` | `pgaGain` | `int` `[1, 24]` | ADS1299 values: `1, 2, 4, 6, 8, 12, 24` |
| `sps` | `actualSps` | `number` finite `[0, 16000]` | Client upper bound aligned to `16000` (`HIGH-11`) |
| `vbat_mv` / `bat_pct` | `vbatMv` / `batPct` | `int` `[0, 6000]` / `[0, 100]` | Low battery threshold `< 3450` mV in service (`< 3350` mV `CRITICAL`) |
| `loff_p` (`loff_n`) | `loffMask` | `int` `[0, 255]` | 8-bit lead-off electrode bitmask (`loff_n` diagnostic negative mask) |
| `ai_state` | `aiState` | `string` (max 40) | `NORMAL`, `BORDERLINE`, `STROKE_ALERT` |
| `ai_rf_prob` / `ai_lr_prob` | `aiRfProb` / `aiLrProb` | `number` `[0, 1]` | Edge AI probabilities |
| `ai_bsi` | `aiBsi` | `number` `[0, 10]` | Brain Symmetry Index |
| `ai_dar` | `aiDar` | `number` finite `[0, 1e12]` | Accepts flat-alpha spikes `> 100` (`HIGH-10`); UI clamps display at `>99.9` (`MAX_DISPLAY_AI_DAR`, [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L534-L551)) |
| `ai_usable_ch` | `aiUsableCh` | `int` `[0, 16]` | Usable channel count |
| `sd_rec` / `usb_only` | `sdRec` / `usbOnly` | `boolean` | SD recording & USB power flags |
| `simulated` / `source` | `simulated` / `source` | `boolean` / `string` (max 30) | Simulator/replay MUST set `simulated: true`, `source: "SIMULATOR"` or `"REPLAY_FIXTURE"` |

---

## 9. Heartbeat, TTL, Epoch Guard & Session Replacement (`CRIT-04`, `HIGH-12`)

- **Timings ([`getDeviceProtocolConfig`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L244-L259)):**
  - `heartbeatIntervalMs`: default `10000` (`[1000, 60000]`)
  - `offlineTtlMs`: default `30000` (`[3000, 300000]`, enforced floor `offlineTtlMs >= 2 * heartbeatIntervalMs`)
  - `ttlSweepIntervalMs`: bounded `[500, 60000]`
  - `commandTimeoutMs`: bounded `[500, 60000]`
  - `idempotentMaxRetries`: bounded `[0, 2]`
- **Gateway Epoch Protection (`HIGH-12`, [`GatewayEpochTracker`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L664-L787)):**
  - Enforced on `ingestTelemetry` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L581-L598)), `ingestSamples` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L817-L835)), and `handleIngestHeartbeat` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1582-L1620)).
  - Superseded `gatewayBootId` returns `{ ok: true, ignored: true, reason: "STALE_SESSION", detail: "STALE_GENERATION" }`; regressed `sessionSeq` returns `detail: "STALE_SESSION_SEQ"`.
- **WebSocket Close Codes:**
  - `4000` `HEARTBEAT_TIMEOUT`: TTL sweeper expired idle WS session ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L323)).
  - `4001` `SESSION_REPLACED`: New authenticated WS session replaced prior session ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L757-L769)). Clients MUST stop auto-reconnect loops immediately (`CRIT-04`).
  - `4003` `DEVICE_IDENTITY_MISMATCH` / `DEVICE_AUTH_FAILED`: First-frame auth failure ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1146), [`#L1170`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1170)).

---

## 10. Command Lifecycle & Firmware Compatibility (`HIGH-13`, `MED-09`)

- **Lifecycle States:** `PENDING` -> `SENT` -> `ACKNOWLEDGED | FAILED | TIMEOUT` ([`CommandTracker`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L269-L594)).
- **Command ID Format:** `cmd-<8hexBootTag>-<uuid>` (`#L301`). Prior-boot IDs return `UNKNOWN_OR_LOST_AFTER_RESTART` (`#L193-L197`, `#L386-L388`).
- **Firmware-Confirmed Commands (`FIRMWARE_CONFIRMED_COMMANDS`, [`device-protocol.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L34-L86)):**
  - Parameterless (`.ino` + `pc_bridge.h`): `R`, `I`, `O`, `M0`, `M1`, `M2`, `M3`, `MKR`, `SD_INIT`, `REC_START`, `REC_STOP`, `SD_LIST`, `B460800`, `B921600`, `AI`, `PWR`, `RECOVER`, `CFG_SAVE`, `CFG_LOAD`, `CFG_RESET`, `WIFI_ON`, `WIFI_OFF`, `WIFI_STATUS`, `BLE_ON`, `BLE_OFF`, `BLE_STATUS`, `BLE_MODE_AUTO`, `BLE_MODE_REALTIME`, `BLE_BURST`, `POWER_SLEEP`, `POWER_WAKE`, `POWER_STATUS` (with `R`, `I`, `O`, `AI`, `PWR` case-insensitive).
  - Parameterized: `RATE <250|500|1000|2000|4000>`, `GAIN <1|2|4|6|8|12|24>`, `LOFF <0|1>`, `BIAS <0|1>`, `CH_MASK <hex>`, `WIFI_SET <...>`.
- **Legacy Gateway-Only Commands (`IDEMPOTENT_COMMANDS`, [`device-protocol.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L8-L15)):** `STATUS`, `PING`, `HEARTBEAT`, `LED_ON`, `LED_OFF`, `INFO`. Marked `firmwareSupported: false, category: "legacy_gateway"` by [`getCommandFirmwareSupport`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L208-L241) because ESP32 firmware replies `UNKNOWN_COMMAND` if forwarded directly.
- **Dedup & Buffer Limits (`MED-09`):** Firmware dedup ring holds `8` entries for non-idempotent commands (`MKR`, `REC_START`, `REC_STOP`, `BLE_BURST`, `CFG_RESET`, `RECOVER`); firmware buffers truncate `commandId > 64` B, `command > 47` B, and `detail > 63` B (Class B handoff).
- **Terminal Error & ACK Reject Codes:** `COMMAND_TIMEOUT`, `DEVICE_OFFLINE`, `DEVICE_DISCONNECTED`, `SESSION_REPLACED`, `DEVICE_NACK`, `COMMAND_LOST_AFTER_RESTART`, `GATEWAY_OFFLINE`, `UNKNOWN_COMMAND`, `AUTH_REQUIRED`, `DEVICE_IDENTITY_MISMATCH`, `EMPTY_COMMAND`, `FRAME_TOO_LARGE`, `PAYLOAD_TOO_LARGE`; ACK rejections: `UNKNOWN_COMMAND_ID`, `UNKNOWN_OR_LOST_AFTER_RESTART`, `DEVICE_IDENTITY_MISMATCH`, `LATE_ACK`, `DUPLICATE_ACK`.

---

## 11. qEEG Provenance Contract

| `provenance` | `engineSource` | `degraded` | Rule |
| :--- | :--- | :--- | :--- |
| `PYTHON_QEEG` | `python_qeeg_service` | `false` | Valid Python qEEG upstream output only |
| `TS_DSP_FALLBACK` | `ts_dsp_fallback` | `true` | TypeScript DSP fallback when `QEEG_ALLOW_TS_FALLBACK=true` or local session capture |
| `DEGRADED` | `none` | `true` | Degraded result without full engine output |
| `ERROR` | `none` | `true` | Upstream unavailable (`502`/`503`) or invalid payload; never relabeled `PYTHON_QEEG` |
