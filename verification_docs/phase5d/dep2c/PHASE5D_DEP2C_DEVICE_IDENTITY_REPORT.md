# Phase 5D-DEP-2C — Device Identity Hardening & Zero-Fallback Report

> **Document Scope:** End-to-end verification of explicit `deviceCode` identity enforcement, cross-layer anti-spoofing (`DEVICE_IDENTITY_MISMATCH`), credential-to-device binding, and elimination of implicit `NL-HOLTER-01` default fallback across **Phase 5D-DEP-2C**.
> **Final Gate Status:** **`APPROVED WITH RESTRICTIONS`**
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `statusShortCount=126` pre-docs)

---

## 1. Verified Facts

- **Zero `NL-HOLTER-01` Fallback in Protocol & Gateway Production Files:**
  - Verified `0` occurrences of `NL-HOLTER-01` across [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts), [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino), and [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py).
- **Canonical Syntax & Case Normalization:**
  - Canonical `DEVICE_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/` is enforced uniformly across [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L2-L12), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L1323), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L49-L63), and [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L62).
  - Map keying and Express comparisons normalize codes via `normalizeDeviceCode()` (`raw.trim().toUpperCase()` at [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L107-L109)), preventing case-variation bypasses (`dev-a` vs `DEV-A`).
- **Untouched Out-of-Scope `NL-HOLTER-01` References (Verified via `git grep`):**
  - [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L1746) & [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L1938): Demo database seed fixture (`deviceCode: 'NL-HOLTER-01'`).
  - [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L895): Client UI placeholder URL fallback (`selectedDevice?.deviceCode ?? 'NL-HOLTER-01'`), explicitly deferred outside DEP-2C to **DEP-3**.

---

## 2. Identity Enforcement Architecture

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
    'rankSpacing': 55
  }
}}%%
flowchart LR
  FW["ESP32 / Bridge<br/>NVS or Env deviceCode + key<br/>Zero default fallback"] -->|"Upgrade + auth frame<br/>Must match regex"| NR["Node-RED fn-decode-esp32<br/>Binds session.deviceCode<br/>Rejects payload mismatch"]
  FW -->|"Direct WS :4000<br/>x-device-code + x-device-key"| WS["Express hardware.ws.ts<br/>resolveUpgradeDevice<br/>400 / 401 before 101"]
  NR -->|"verify-auth<br/>sha256 + timingSafeEqual"| SVC["Express devices.service.ts<br/>verifyGatewayDeviceAuth<br/>DEVICE_IDENTITY_MISMATCH"]
  WS -->|"Post-auth frame check<br/>auth / heartbeat / ack / cmd"| TRACK["CommandTracker.applyAck<br/>Rejects cross-device ACK"]
  NR -->|"link out: alerts & epoch"| PIPE["fn-eval-alerts & fn-buffer-epoch<br/>Drop null/invalid deviceCode"]
```

---

## 3. Cross-Layer Identity Controls Implemented

| Layer / Component | Control & File Reference | Rejection / Failure Behavior |
|---|---|---|
| **Shared Protocol Validator** | [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4-L109) (`isValidDeviceCode`, `normalizeDeviceCode`) and [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L6-L187) (`deviceCodeSchema`, `gatewayVerifyAuthSchema`, `ingestCommandAckSchema`, `ingestHeartbeatSchema`) | Rejects empty, whitespace, leading punctuation, spaces, path traversal (`../etc`), or out-of-range (`<2` or `>64` chars) device codes before business logic runs. |
| **Express Direct WS Upgrade** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L508-L603) (`resolveUpgradeDevice`) | Rejects conflicting `x-device-code` vs `?deviceCode=` (`400 INVALID_DEVICE_CODE`), missing/malformed code (`400 INVALID_DEVICE_CODE`), missing key (`401 MISSING_DEVICE_KEY`), revoked key (`401 DEVICE_KEY_REVOKED`), and wrong/cross-device key (`401 DEVICE_AUTH_FAILED`, logging `DEVICE_IDENTITY_MISMATCH` internally when key belongs to another device). |
| **Express Direct WS Post-Auth Frames** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L870-L980) | For `auth`, closes socket (`4003 DEVICE_IDENTITY_MISMATCH`) if `parsed.deviceCode` disagrees with upgrade-bound `client.deviceCode`. For `heartbeat` and `ack`, rejects mismatched `deviceCode` with `heartbeat_ack` (`ok: false, error: 'DEVICE_IDENTITY_MISMATCH'`) or `ack_result` (`ok: false, reason: 'DEVICE_IDENTITY_MISMATCH'`). |
| **Express Gateway Auth & Ingestion** | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L172-L244) (`authenticateIngestRequest`, `resolveTargetDevice`) and [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L951-L998) (`verifyGatewayDeviceAuth`) | `verifyGatewayDeviceAuth` returns `{ verified: false, reason: 'DEVICE_IDENTITY_MISMATCH' }` (`HTTP 401` at [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L148-L155)) when a valid key belongs to a different `deviceCode`. `resolveTargetDevice` throws `403` if payload `deviceId` or `deviceCode` tries to override `authenticatedDevice`. |
| **Express Command ACK Binding** | [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L254-L266) (`CommandTracker.applyAck`) | Compares `normalizeDeviceCode(input.deviceCode) !== record.deviceCode`; returns `{ accepted: false, reason: 'DEVICE_IDENTITY_MISMATCH' }` without mutating record state. |
| **Node-RED Gateway & Pipelines** | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L565) (`fn-decode-esp32`, `fn-build-cmd`, `fn-eval-alerts`, `fn-buffer-epoch`, `fn-handle-auth-result`) | `fn-decode-esp32` binds `session.deviceCode` only after `verify-auth` `200` + case-insensitive code match in `fn-handle-auth-result`; drops any subsequent WS frame claiming another `deviceCode` (`Dropped WS frame: DEVICE_IDENTITY_MISMATCH`). `fn-build-cmd` rejects invalid/empty `deviceCode` with `400 INVALID_DEVICE_CODE` (zero `NL-HOLTER-01` fallback). `fn-eval-alerts` and `fn-buffer-epoch` drop payloads lacking valid `deviceCode`. |
| **ESP32 Firmware & Python Bridge** | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L148-L190), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L737-L750), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1168-L1226), and [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L80-L115) | Firmware initializes `device_code_` and `device_key_` empty (`AUTH_NOT_CONFIGURED` until provisioned via `WIFI_SET`), validates inbound `cmd` `deviceCode` against local `device_code_` (replying `FAILED / DEVICE_IDENTITY_MISMATCH` on mismatch), and sends `deviceCode` on `auth`, `heartbeat`, `telemetry`, and `ack`. `neurolink_bridge.py` requires `NEUROLINK_DEVICE_CODE` and `NEUROLINK_DEVICE_KEY` (zero defaults) and rejects `?key=` / `?apiKey=` / `?token=` query strings (`QUERY_KEY_AUTH_DISABLED`). |

---

## 4. Tests Actually Executed

- **Vitest Unit & Contract Suite ([dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L579-L660), [L1256-L1369](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L1256-L1369)):**
  - Included in **`30/30` passed** (`vitest.dep2c.config.ts`, exit `0`).
  - Parameterized rejection of `''`, `'   '`, `'!bad'`, `'DEV A'`, `'x'`, `'../etc'` across `isValidDeviceCode`, `handleUpgrade` (`400 INVALID_DEVICE_CODE`), `ingestTelemetry`/`ingestSamples`/`ingestAlert`/`ingestEpoch` (`400 INVALID_DEVICE_CODE`), `fn-build-cmd` (`400 INVALID_DEVICE_CODE`), `fn-decode-esp32` (`401 UNAUTHORIZED`), `fn-eval-alerts` (`null`), and `fn-buffer-epoch` (`null`).
  - Verified impersonation / cross-device key rejection across `handleUpgrade`, `verifyGatewayDeviceAuth`, WS `auth`/`heartbeat`/`ack` frames, `CommandTracker.applyAck` (`DEVICE_IDENTITY_MISMATCH`), and `authenticatedDevice` override attempt (`403`).
  - Automated source scan confirmed zero `NL-HOLTER-01` fallback in all 7 Express/Node-RED production files (`L1346-L1368`).
- **Live `node-red@5.0.12` Boot Run 1 ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L25-L87)):**
  - **Scenario 2:** Cross-device key impersonation rejected (`{type:"auth_result", ok:false, error:"UNAUTHORIZED"}`, `telemetryDelta: 0`).
  - **Scenario 4:** Post-auth telemetry/heartbeat/ack frames claiming another `deviceCode` dropped with `telemetryDelta: 0`, `heartbeatDelta: 0`, `ackDelta: 0`, and warning logs `Dropped WS frame: DEVICE_IDENTITY_MISMATCH`.
  - **Scenario 5:** `POST /device/command` with empty (`""`) or invalid (`"!bad"`) `deviceCode` returned `400` with `wsAfterInvalid: 0`.
  - **Scenario 6:** Spoofed ACK from `SIM-DEV-B` for `SIM-DEV-A`'s `commandId` yielded `spoofAckDelta: 0`.

---

## 5. Tests Not Executed & Known Limitations

- **PHYSICAL HARDWARE HIL: NOT PERFORMED** — `0` physical ESP32-ADS1299 boards connected on workstation.
- **FIRMWARE COMPILATION: NOT PERFORMED** — No C++/Arduino/PlatformIO compiler toolchain present on host; [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h), and [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino) were verified by static code inspection only.
- **Client UI Fallback Deferred to DEP-3:** [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L895) still falls back to `'NL-HOLTER-01'` for display URLs when no device is selected; left untouched per DEP-2C backend/gateway/hardware scope.
- **Live PostgreSQL Lookup:** Express Prisma `findUnique` / `findFirst` identity lookups ran against mocked Prisma in `dep2c_device_protocol.unit.test.ts` (`PG_PROC=0`, `TCP_5432=False`).
