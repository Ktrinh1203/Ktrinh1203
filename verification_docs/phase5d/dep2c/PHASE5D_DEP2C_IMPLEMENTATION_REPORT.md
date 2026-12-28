# Phase 5D-DEP-2C Implementation Report

**Final Gate Status:** `APPROVED WITH RESTRICTIONS`
**Phase:** `5D-DEP-2C` (Hardened Device Protocol: Auth, Command ACK, Heartbeat/TTL, Session Targeting & Zero Default Device Fallback)
**Repository:** `D:\Antigravity\Neurolink_V1.1`
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, zero commits/pushes, `statusShortCount=126` pre-docs)
**Backup Snapshot:** `D:\Antigravity\Neurolink_V1.1_backups_dep2c_20261227T052439Z` ([backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2c_20261227T052439Z/backup_manifest.json), `icacls` exit `0`, `13/13` verified SHA-256 match)
**Validation Ground Truth:** [phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json) (`overallPass: true`, `nodeRedVersion: "5.0.12"`)

---

## 1. Executive Summary & End-to-End Architecture

Phase 5D-DEP-2C hardens the device-to-gateway and gateway-to-server protocol across Express (`server/`), Node-RED (`node_red/`), Python hardware bridge (`hardware/src/`), and ESP32-ADS1299 v3 firmware (`hardware/firmware/esp32_ads1299_bringup/`). It eliminates implicit default device identity fallback (`0` occurrences of `NL-HOLTER-01`), enforces fail-closed device authentication, introduces tracked command-ACK lifecycles (`CommandTracker`), protects against stale WebSocket sessions (`SessionEpochGuard`), enforces bounded heartbeat TTL eviction, and targets outbound commands strictly to the active `_session` without broadcast leakage.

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
  ESP["ESP32 Firmware / Bridge<br/>wifi_ws_link.h + neurolink_bridge.py"] -->|"WS /ws/hardware<br/>Headers + First-Frame auth"| GW["Node-RED Gateway (:1880)<br/>ws-in-gateway + fn-decode-esp32"]
  ESP -->|"Direct WS :4000<br/>/ws/hardware"| EXWS["Express WS Server<br/>hardware.ws.ts + SessionEpochGuard"]
  GW -->|"POST /api/devices/gateway/verify-auth<br/>x-nodered-secret"| EXAPI["Express Device APIs<br/>devices.routes.ts + devices.service.ts"]
  GW -->|"POST /api/devices/ingest/*<br/>heartbeat, command-ack, telemetry, samples"| EXAPI
  EXAPI -->|"POST /device/command<br/>x-nodered-secret"| GW
  GW -->|"Strict _session targeted cmd"| ESP
  EXWS -->|"CommandTracker + Prisma"| DB["HardwareDevice / Logs / Alerts<br/>(Zero Prisma Schema Changes)"]
```

---

## 2. Verified Facts

- **Node-RED `flows.json` Topology ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323)):**
  - `69` total nodes across `4` tabs (`tab-esp32-gateway`, `tab-edge-ai-alerts`, `tab-qeeg-epoch`, `tab-esp32-simulator`).
  - `12` `http request` nodes (all configured with `senderr: false` and guarded by status-check + `catch` nodes).
  - `1` `websocket in` (`ws-in-gateway` at [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L51-L65)), `1` `websocket-listener` (`ws-listener-hw` on `/ws/hardware` at [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L40)), and `2` `websocket out` nodes (`ws-out-cmd` at [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L208-L218) and `ws-out-gateway-reply` at [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1264-L1274)).
  - `0` contrib nodes, `0` disabled nodes, `0` dangling wires, `0` occurrences of `NL-HOLTER-01`.
- **Two Real Contract Bugs Caught & Fixed in Wave 4A:**
  1. `POST /api/devices/gateway/verify-auth` previously lacked `ok: true` in its JSON response (added `ok: result.verified` in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L148-L155)), paired with case-insensitive `deviceCode` normalization in `fn-handle-auth-result` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1196-L1215)) and `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L85)).
  2. `ingestHeartbeatSchema` / `handleIngestHeartbeat` previously stripped `status: 'OFFLINE'` sent by `fn-ttl-sweep`; fixed by allowing `status: z.enum(['ONLINE', 'STREAMING', 'OFFLINE']).optional()` in [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L173-L187) and handling `input.status === 'OFFLINE'` in [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1060-L1102).
- **Hygiene & Guardrails Verified:**
  - `TEMP_DIR_EXISTS=False`, `TEMP_SCRIPT_EXISTS=False`, `TCP_1880_LISTEN=False`, `leftover_nodered_proc=0`.
  - `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`, `STATE_STORE_BACKEND=unset (json)`, Docker unavailable.
  - `F-001` PostgreSQL opt-in / production guard intact at [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88).

---

## 3. Implemented Changes (Artifact Inventory & SHA-256)

| Artifact | Bytes | SHA-256 | Role in Phase 5D-DEP-2C |
|---|---:|---|---|
| [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L1-L510) | 14,814 | `7605e08e1b956ca85d2243786dc0153a8c3df0a69a05007b1baa612d9b0f0b95` | `CommandTracker`, `SessionEpochGuard`, `DEVICE_CODE_REGEX`, `IDEMPOTENT_COMMANDS`, `getDeviceProtocolConfig()` |
| [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1-L1110) | 31,614 | `09f2c34c3906a0dae0609089b104cc853bdbd538c5ce50e508767cd936896607` | Direct WS upgrade auth, `auth`/`heartbeat`/`ack` text frames, `SessionEpochGuard`, `runWsTtlSweep`, structured `cmd` dispatch |
| [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1-L1570) | 50,118 | `bc7af66cb7a44a84d48f7e36db13647f1c756fc722e3f83c864fcfeff3d63da1` | `verifyGatewayDeviceAuth`, `handleIngestCommandAck`, `handleIngestHeartbeat`, `sendDeviceCommand`, `getDeviceCommandStatus` |
| [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L1-L267) | 8,871 | `c89bfb84a62dcb12acfe6f77f28c71757369c466ca2ffafbe8fb9de8238cf686` | `POST /gateway/verify-auth`, `POST /ingest/command-ack`, `POST /ingest/heartbeat`, `GET /:id/commands/:commandId` |
| [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L1-L202) | 9,217 | `2bc83ede8220a8dc5a2ea5285327cabe37cdab5a5d291bd9e0f19a76f3cc01aa` | Zod schemas `gatewayVerifyAuthSchema`, `ingestCommandAckSchema`, `ingestHeartbeatSchema`, `deviceCodeSchema` |
| [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L64-L69) | 5,379 | `4207fe6fdd1ce84660c53918f420678ae40d26bfb8c7e491d353e28e41061812` | Bounded protocol timing env vars (`DEVICE_HEARTBEAT_INTERVAL_MS`, `DEVICE_OFFLINE_TTL_MS`, `DEVICE_COMMAND_TIMEOUT_MS`, `DEVICE_TTL_SWEEP_INTERVAL_MS`, `DEVICE_IDEMPOTENT_MAX_RETRIES`) |
| [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L74-L185) | 6,430 | `85e4fb3613f16072edfb7f7dd95098caff48426c9c0275e129889bee6a17a8e0` | `heartbeatTtlMs`, `ttlSweepMs`, `commandTimeoutMs`, `deviceAuthRequired`, `deviceCodeRegex`, `httpNodeMiddleware` |
| [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323) | 89,149 | `4a9225d64bd836eeef9ca550bf0474374dfde79edd1b2d3423ed7e0e26a5c44d` | 69-node gateway implementing auth, heartbeat, ACK relay, TTL sweep, `_session` targeting, per-session binary framing |
| [README.md](file:///D:/Antigravity/Neurolink_V1.1/node_red/README.md#L1-L105) | 8,735 | `c6f48ea8635964ab2890a53849d9a3e7ea08e349cb654bd540e9c0c891640f44` | Updated DEP-2C env var table and `/ws/hardware` protocol spec |
| [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L1-L889) | 29,729 | `4409920bb038ad4ac060bdb460e9eef4d377d05251e397b7b6634c519edd4e7a` | NVS auth config, header + JSON `auth`, `heartbeat`, `ack`, 8-entry `CmdHistoryEntry` dedup ring, `rx_idle_timeout_ms_` |
| [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L82-L95) | 10,265 | `c7ba5720255b84a4000cb2952acc7e893886db224c99f1c5026c8e8f7f4d1164` | `processExternalCommandWithResult()` and `onExtendedCommandResult` ACK detail propagation |
| [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1168-L1335) | 55,250 | `393e24c7f7be0b541b203452dded1c69eedbb665afcac8acf443616ed40b5bd0` | Extended `WIFI_SET` syntax (9 fields), `WIFI_STATUS` auth telemetry, `onWifiRemoteCommandWithAck` |
| [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L402-L954) | 46,697 | `d8fadd1142df3092a08e2d122598f489832050aff973760200924da4f0dab9d7` | `HardwareWsClient` & `HardwareWsServer` DEP-2C auth, heartbeat, command ACK, and dedup parity |
| [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L1-L1360) | 53,007 | `044c75e1775e266655d554d54070d05ce9d8e96a92b9986246256a6aeebeb0c7` | 30 unit & contract tests covering all 5 DEP-2C pillars |
| [vitest.dep2c.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2c.config.ts) | 531 | `cba794e41ca068a8b3e1194737cfbf478841591f3cb00c6b90374cd8bfc1993b` | Isolated Vitest configuration for DEP-2C suite |

---

## 4. Tests Executed (with Evidence)

| Check / Suite | Scope | Result | Evidence |
|---|---|---|---|
| `npm run typecheck` | TypeScript compilation across server | Exit `0` | Verified post-fix |
| `npm run build` | Production JS emit (`server/dist`) | Exit `0` | Verified post-fix |
| `python -m py_compile` | `hardware/src/neurolink_bridge.py` | Exit `0` | Verified post-fix |
| `vitest.dep1` | Security regression suite (`dep1_security.unit.test.ts`) | **`16/16` PASS**, Exit `0` | Zero regression |
| `vitest.dep2b` | Node-RED reliability suite (`dep2b_nodered_reliability.unit.test.ts`) | **`32/32` PASS**, Exit `0` | Zero regression |
| `vitest.dep2c` | DEP-2C protocol & contract suite (`dep2c_device_protocol.unit.test.ts`) | **`30/30` PASS**, Exit `0` | Auth, ACK, Heartbeat/TTL, Targeting, Identity |
| Live `node-red@5.0.12` Boot Run 1 | S1–S12 live WebSocket + Express mock integration | **12/12 PASS** | [phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L4-L183) (`missingNodeLines: 0`, `flowErrorLinesBoot: 0`, `secretLeakCount: 0`) |
| Live `node-red@5.0.12` Boot Run 2 | Unconfigured `NODERED_INGEST_SECRET` fail-closed boot | **PASS (`503`/`503`)** | [phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L184-L190) (`gatewayStatus: 503`, `deviceCommandStatus: 503`, `wsMsgsReceived: 0`) |

---

## 5. Tests Not Executed

1. **PHYSICAL HARDWARE HIL: NOT PERFORMED** — Host has `0` USB-UART/ESP32 adapters attached (only `6` Bluetooth virtual COM ports present: `COM3`, `COM4`, `COM7`, `COM8`, `COM9`, `COM10`).
2. **FIRMWARE COMPILATION: NOT PERFORMED** — Host lacks `pio`, `arduino-cli`, `g++`, `clang`, and `gcc`; C++ headers (`wifi_ws_link.h`, `pc_bridge.h`) and sketch (`esp32_ads1299_bringup.ino`) were verified by source inspection only.
3. **PostgreSQL Live Integration & Docker Build:** PostgreSQL was not running (`PG_PROC=0`, `TCP_5432=False`) and Docker is unavailable on the workstation (`node_red/Dockerfile` not runtime-tested).

---

## 6. Physical ESP32 Hardware-in-the-Loop (HIL) Verification Checklist

Before deploying DEP-2C firmware to clinical or field ESP32-ADS1299 units, execute this checklist on a physical board:

1. **Toolchain Compile & Flash:** Compile [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino) with Arduino ESP32 core / PlatformIO (verify zero warnings/errors in `wifi_ws_link.h` and `pc_bridge.h`) and flash over USB-UART.
2. **Provision Credentials via Serial CLI:** Run `WIFI_SET <ssid>|<pass>|<host>|1880|/ws/hardware|<deviceCode>|<deviceKey>|10000|30000` (and test Direct WS port `4000`); confirm `WIFI_STATUS` reports `"configured":true` without printing `deviceKey`.
3. **Fail-Closed Auth Check:** Provision an invalid `deviceKey`, run `WIFI_ON`, and verify `last_error_` becomes `AUTH_REJECTED` (`state=RETRY_WAIT`, 10 s backoff) with zero binary frames reaching the server.
4. **Live Auth, Binary Stream & Heartbeat:** Restore valid `deviceKey`, run `WIFI_ON`, confirm `auth_confirmed: true`, `197 B` binary stream continuity at `500 SPS`, and `heartbeat` + `heartbeat_ack` roundtrips.
5. **Command Execution & ACK Dedup:** Dispatch `MKR`, `REC_START`, and `REC_STOP` from `/api/devices/:id/command`; verify `status: "ACKNOWLEDGED"` (and `SD_REC_FAILED` -> `FAILED` when MicroSD is absent) and verify duplicate `commandId` non-idempotent replay returns cached ACK without re-executing.
6. **TTL & RX Idle Timeout Recovery:** Drop server/network mid-stream and verify ESP32 triggers `RX_IDLE_TIMEOUT` cleanly after `rx_idle_timeout_ms_` and reconnects cleanly, while Node-RED/Express transitions device to `OFFLINE` on TTL expiry and back to `ONLINE` on reconnect.

---

## 7. Known Limitations & Remaining Blockers

- **Known Limitations:**
  - `inj-ttl-sweep` in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1303) uses static `"repeat": "5"` (5000 ms) rather than dynamically reading `NODERED_TTL_SWEEP_MS` (verified during Boot Run 1 Scenario 12: evicted `SIM-DEV-B` at `7054 ms` > `5500 ms` with `NODERED_HEARTBEAT_TTL_MS=4000`).
  - `CommandTracker` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L462)), `SessionEpochGuard` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L468-L508)), `lastHeartbeatSessionSeqByDevice`, and Node-RED `gwSessionsById` / `gwSessionByDevice` are strictly in-memory (no Prisma schema/migration changes), so in-flight command states and active WS session maps do not survive process restarts.
- **Remaining Blockers (Restrictions on Gate):**
  - Physical ESP32 HIL execution and C++ firmware compilation remain unverified on this workstation (`APPROVED WITH RESTRICTIONS`).

---

## 8. Compatibility Impact

- **Zero Breaking Schema Changes:** Zero Prisma schema or migration edits; existing `HardwareDevice`, `DeviceTelemetryLog`, `DeviceAlert`, and `DeviceRecordingSession` models remain unchanged.
- **Explicit Identity Required:** Legacy implicit fallback to `NL-HOLTER-01` is removed across Node-RED, Express, Python bridge, and ESP32 firmware; clients must supply an explicit `deviceCode` matching `/^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/` and valid `deviceKey`.
- **Direct WS vs. Node-RED Gateway Parity:** Both `ws://<host>:4000/ws/hardware` (`hardware.ws.ts`) and `ws://<host>:1880/ws/hardware` (`node_red/flows.json`) accept header + first-frame JSON `auth`, `heartbeat`, `ack`, JSON telemetry, and 197-byte binary frames.
