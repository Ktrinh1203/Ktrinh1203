# Phase 5D-DEP-2C Authentication Hardening Report

**Final Gate Status:** `APPROVED WITH RESTRICTIONS`
**Focus Area:** Fail-Closed Device WebSocket & Gateway Authentication, Query-String Key Rejection, Identity Spoofing Prevention & Zero Default Device Fallback
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `statusShortCount=126` pre-docs)

---

## 1. End-to-End Authentication Handshake

Both the Express Direct WebSocket endpoint (`/ws/hardware` in [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L508-L603)) and the Node-RED Visual Gateway (`/ws/hardware` in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L85)) enforce fail-closed authentication with zero default device fallback (`0` `NL-HOLTER-01` references).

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
sequenceDiagram
  autonumber
  participant D as ESP32 / HardwareWsClient
  participant GW as Node-RED Gateway (fn-decode-esp32)
  participant EX as Express POST /api/devices/gateway/verify-auth
  participant DB as Prisma HardwareDevice

  D->>GW: HTTP Upgrade GET /ws/hardware (x-device-code, x-device-key)
  GW-->>D: HTTP 101 Switching Protocols
  D->>GW: First WS Frame {type:"auth", deviceCode, deviceKey}
  alt Missing/Invalid deviceCode or deviceKey
    GW-->>D: {type:"auth_result", ok:false, error:"UNAUTHORIZED"}
  else Syntactically Valid
    GW->>EX: POST verify-auth (header: x-nodered-secret)
    EX->>DB: Lookup deviceCode (exact or normalized uppercase)
    EX->>EX: sha256(deviceKey) + timingSafeStringEqual(apiKeyHash)
    alt Revoked / Mismatch / Unknown
      EX-->>GW: HTTP 401 {ok:false, verified:false, reason}
      GW-->>D: {type:"auth_result", ok:false, error:"UNAUTHORIZED"}
    else Verified
      EX-->>GW: HTTP 200 {ok:true, verified:true, deviceId, deviceCode}
      GW-->>D: {type:"auth_result", ok:true, deviceCode, heartbeatTtlMs, sessionSeq}
    end
  end
```

---

## 2. Verified Facts

- **Zero Query-String Secret Leakage:**
  - Express `extractWsDeviceApiKey()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L449-L476)) rejects `?key=` and `?apiKey=` with `401 QUERY_KEY_AUTH_DISABLED`.
  - Firmware `WifiWsLink::sanitizeWsPath()` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L87-L103)) strips query parameters containing `key=`, `apikey=`, or `token=`.
  - Python bridge `sanitize_ws_url_or_path()` ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L107-L115)) raises `ValueError("QUERY_KEY_AUTH_DISABLED")` on `?key=`, `?apiKey=`, or `?token=`.
- **Fail-Closed Node-RED Config & Auth Defaults ([settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L77-L144)):**
  - `deviceAuthRequired = isProd ? true : process.env.NODERED_DEVICE_AUTH_REQUIRED !== 'false'` (always `true` in production).
  - `httpNodeMiddleware` returns `503 NODERED_INGEST_SECRET_UNCONFIGURED` when `NODERED_INGEST_SECRET` is unset, and `401 UNAUTHORIZED_NODERED_REQUEST` (via `crypto.timingSafeEqual`) when `x-nodered-secret` is missing/wrong.
- **Wave 4A Contract Bug #1 Caught & Fixed:**
  - `POST /api/devices/gateway/verify-auth` in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L148-L155) originally returned `{ verified, ... }` without `ok: result.verified`, causing `fn-handle-auth-result` (`body.ok === true && body.verified === true`) to reject valid devices. Fixed to return `{ ok: result.verified, ...result }` plus case-insensitive `deviceCode` comparison (`toUpperCase()`) in `fn-handle-auth-result` and `fn-decode-esp32`.
- **Zero Device Keys Stored in Node-RED:** Node-RED delegates credential verification exclusively to Express `/api/devices/gateway/verify-auth` via `http-post-verify-auth` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1172-L1195)).

---

## 3. Implemented Changes

- **Express Device Auth & Anti-Impersonation:**
  - `verifyGatewayDeviceAuth()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L951-L998)) validates `deviceCode` via `isValidDeviceCode()`, enforces `key.length >= 8`, checks `device.apiKeyHash` (returning `DEVICE_KEY_REVOKED` if null), compares SHA-256 digests with `timingSafeStringEqual()`, and detects cross-device key reuse (`DEVICE_IDENTITY_MISMATCH` vs `DEVICE_AUTH_FAILED`).
  - `resolveUpgradeDevice()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L508-L603)) and `handleCompleteMessage()` (`auth` frame handler at [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L870-L909)) reject mismatched query/header/frame `deviceCode` values and mismatched `apiKey`/`deviceKey` frames (`4003 DEVICE_IDENTITY_MISMATCH` / `DEVICE_AUTH_FAILED`).
  - `resolveTargetDevice()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L202-L244)) locks authenticated `x-device-key` requests to `authenticatedDevice` and throws `403 forbidden` if payload `deviceId` or `deviceCode` attempts to target another device.
- **Node-RED Gateway Auth State Machine (`fn-decode-esp32` & `fn-handle-auth-result`):**
  - Unauthenticated non-`auth` JSON/binary frames are dropped immediately and rate-limited to one `{type:"auth_result", ok:false, error:"UNAUTHENTICATED"}` notice per 2000 ms (`maybeUnauthReply()`).
  - Authenticated sessions check `gwSessionByDevice[session.deviceCode] === sessionId`, TTL freshness, and reject frames whose `deviceCode` / `device_code` disagrees with `session.deviceCode` (`DEVICE_IDENTITY_MISMATCH`).
  - Pending unauthenticated sessions older than `commandTimeoutMs` (default 5000 ms) are purged (`purgePendingSessions()` / `fn-ttl-sweep`).
- **ESP32 Firmware & Python Bridge Parity:**
  - [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L148-L221) stores `device_code` and `device_key` in NVS namespace `holter_net`, blocks WS connect with `AUTH_NOT_CONFIGURED` if invalid, sends `x-device-code` + `x-device-key` upgrade headers ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L671-L672)), sends first-frame `{"type":"auth",...}` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L601-L605)), and enters `WLINK_BACKOFF` (10 s) on `auth_result.ok === false` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L711-L728)).
  - [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L80-L115) & `HardwareWsClient.connect()` ([neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L442-L515)) implement identical validation and dual header + first-frame auth with zero hardcoded secret defaults.

---

## 4. Tests Executed (with Evidence)

- **`vitest.dep2c` Section 1 & 5 ([dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L376-L660), [#L1256-L1359](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L1256-L1359)):**
  - Part of **`30/30` PASS** (exit `0`): verifies `401 MISSING_DEVICE_KEY`, `401 DEVICE_AUTH_FAILED`, `DEVICE_KEY_REVOKED`, `401 QUERY_KEY_AUTH_DISABLED`, `POST /api/devices/gateway/verify-auth` contract (`ok: true, verified: true`), `DEVICE_IDENTITY_MISMATCH` cross-key impersonation, `authenticatedDevice` override blocking, and zero `NL-HOLTER-01` fallback across production files.
- **Live `node-red@5.0.12` Validation ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L8-L61)):**
  - **Boot Run 1 Startup:** `gatewayStatusNoHdr: 401`, `gatewayStatusWrong: 401`, `gatewayStatusValid: 200`, `bindHost: "127.0.0.1:1880"`.
  - **Scenario 1 (`scenario1_unauthBlocked`):** PASS — unauthenticated frame returns `{type:"auth_result", ok:false, error:"UNAUTHENTICATED"}`, `telemetryDelta: 0`, `samplesDelta: 0`.
  - **Scenario 2 (`scenario2_invalidKeyAndImpersonation`):** PASS — bad key and cross-device key both return `{type:"auth_result", ok:false, error:"UNAUTHORIZED"}`, `telemetryDelta: 0`.
  - **Scenario 3 (`scenario3_validDualAuth`):** PASS — `SIM-DEV-A` (`sessionSeq: 1`) and `SIM-DEV-B` (`sessionSeq: 2`) authenticated with `heartbeatTtlMs: 4000`.
  - **Scenario 4 (`scenario4_identityMismatchPostAuth`):** PASS — post-auth spoofed `deviceCode` dropped (`telemetryDelta: 0`, `heartbeatDelta: 0`, `ackDelta: 0`).
  - **Log Audit:** `secretLeakCount: 0` across stdout/stderr.
  - **Boot Run 2:** Unconfigured `NODERED_INGEST_SECRET` returned `503` on `/gateway/status` and `/device/command` with `wsMsgsReceived: 0`.

---

## 5. Tests Not Executed

- **PHYSICAL HARDWARE HIL: NOT PERFORMED** (0 USB-UART/ESP32 adapters; 6 Bluetooth COM ports).
- **FIRMWARE COMPILATION: NOT PERFORMED** (no `pio`/`arduino-cli`/`g++`/`clang`/`gcc`).
- Live Express-to-PostgreSQL DB auth against an active Postgres instance (`PG_PROC=0`, `TCP_5432=False`).

---

## 6. Known Limitations, Remaining Blockers & Compatibility Impact

- **Known Limitations:** `gwSessionsById` and `gwSessionByDevice` in Node-RED reside in memory (`contextStorage.default = memory`), so authenticated WS sessions do not survive a Node-RED restart; devices automatically reconnect and re-authenticate.
- **Remaining Blockers:** Physical ESP32 HIL validation of NVS credential storage (`WIFI_SET` / `WIFI_ON` / `WIFI_STATUS`) and live `verify-auth` handshake against a flashed device.
- **Compatibility Impact:** Unauthenticated WS clients or clients relying on `?key=` query strings or omitted `deviceCode` (legacy `NL-HOLTER-01` fallback) are strictly rejected. Both Direct Express WS (`:4000`) and Node-RED WS (`:1880`) require explicit `deviceCode` and `deviceKey`.
