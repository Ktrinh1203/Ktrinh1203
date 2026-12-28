# Phase 5D-DEP-1 Security Remediation Report: WebSocket & Workstation CSP Hardening (`E3-013`)

> **Phase:** `5D-DEP-1` — Internal Service Isolation & Python Runtime  
> **Finding ID:** `E3-013` *(High — `/ws/hardware` Missing Origin Check, Query-String Device Key Leakage & Permissive Workstation CSP)*  
> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Verification Mode:** `npm run typecheck`, `npm run build`, Vitest DEP-1 unit suite (no PostgreSQL)  
> **Final Gate Verdict:** **`APPROVED WITH RESTRICTIONS`** *(Does **not** represent unconditional `APPROVED` and does **not** authorize `DEP-2` deployment.)*

---

## 1. Executive Summary

Prior to `DEP-1`, `/ws/hardware` WebSocket upgrades in [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts) accepted connections without verifying the HTTP `Origin` header (enabling Cross-Site WebSocket Hijacking), accepted `?key=` / `?apiKey=` query parameters, and `registerDevice()` in [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts) emitted `wifiSetCommand` strings containing `&key=${apiKey}`. Meanwhile, `/clinical-workstation` in [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts) served a static CSP containing `'unsafe-eval'`, `script-src-attr 'unsafe-inline'`, `cdn.tailwindcss.com`, `unpkg.com`, and `localhost:*` / `127.0.0.1:*` in production.

`DEP-1` enforces pre-DB WebSocket `Origin` and header-based credential checks (`403` / `401` with `timingSafeEqual`), removes raw API keys from `wifiSetCommand`, and hardens `buildWorkstationCsp(isProd)`.

---

## 2. Exact Remediations Applied

### 2.1 `/ws/hardware` Origin & Header-Based Auth (`hardware.ws.ts` & `env.ts`)

| Function / Config | Security Behavior | Source Reference |
| :--- | :--- | :--- |
| **`WS_REQUIRE_ORIGIN`** | Added `WS_REQUIRE_ORIGIN: z.enum(['true', 'false']).default('false')` to `envSchema` and documented in [server/.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example#L41). | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L39) |
| **`evaluateWsUpgradeOrigin(req)`** | **When `Origin` is present:** rejects non-string or disallowed origins (via `isAllowedOrigin`) with HTTP `403 Forbidden` (`WS_ORIGIN_FORBIDDEN`). **When `Origin` is missing:** rejects with HTTP `403 Forbidden` (`WS_ORIGIN_REQUIRED`) if `WS_REQUIRE_ORIGIN === 'true'`, OR if browser headers (`Cookie` or `Sec-Fetch-Site`) are present, OR if `env.NODE_ENV === 'production'` and `!hasDeviceAuthHeader(req)`. Allows non-browser authenticated devices (`x-device-key` or `Authorization: Bearer <token>`) without `Origin`. | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L216-L266) |
| **`extractWsDeviceApiKey(req, parsedUrl)`** | Rejects `?key=` or `?apiKey=` query parameters immediately with HTTP `401 Unauthorized` (`QUERY_KEY_AUTH_DISABLED`). Reads API key strictly from `x-device-key` or `Authorization: Bearer <token>`. | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L268-L295) |
| **`handleUpgrade` & `resolveUpgradeDevice`** | Runs `evaluateWsUpgradeOrigin` and `extractWsDeviceApiKey` **before** any Prisma DB lookup, writing structured HTTP `403`/`401` JSON and calling `socket.destroy()`. Validates `sha256(apiKey)` against `device.apiKeyHash` using `timingSafeEqual` (`timingSafeHexEqual`); in production, missing `apiKey` is rejected with `401 Unauthorized`. | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L297-L470) |

### 2.2 `wifiSetCommand` Secret Hygiene (`devices.service.ts`)

- Updated `registerDevice()` in [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L794-L803):
  - `wifiSetCommand` is now ``WIFI_SET <SSID>|<PASS>|<SERVER_IP>|${env.PORT}|/ws/hardware?deviceCode=${created.deviceCode}`` (stripped `&key=${apiKey}`).
  - Response metadata adds `wsAuthHeader: 'x-device-key'` and `wsAuthGuidance` instructing clients to use `x-device-key` or `Authorization: Bearer <apiKey>`.

### 2.3 Workstation CSP Hardening (`app.ts` & `unified_eeg_and_startup_pillars.test.ts`)

- Replaced static `WORKSTATION_CSP` with `buildWorkstationCsp(isProd: boolean)` in [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43-L58) and wired it to `/clinical-workstation` at [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L118-L120):
  - **Removed:** `'unsafe-eval'`, `script-src-attr 'unsafe-inline'`, `https://cdn.tailwindcss.com`, `https://unpkg.com`, and production `http://127.0.0.1:*` / `http://localhost:*` (`connect-src 'self'` when `isProd === true`).
  - **Retained:** `https://cdnjs.cloudflare.com` (needed by `qrcode.min.js` at [index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L11)) and `https://fonts.googleapis.com` / `https://fonts.gstatic.com` (needed by Google Fonts at [index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L8-L10)).
  - **Why `'unsafe-inline'` remains temporarily:** [index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L12) embeds a large inline `<style>` block and [index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L1325) embeds the workstation inline `<script>`. Removing `'unsafe-inline'` requires migrating to per-request CSP nonces or external bundled static assets.
- Updated [unified_eeg_and_startup_pillars.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts#L63-L68) to assert absence of `'unsafe-eval'`, `cdn.tailwindcss.com`, `unpkg.com`, and `script-src-attr` while preserving `fonts.googleapis.com` and `cdnjs.cloudflare.com`.

---

## 3. `/ws/hardware` Upgrade Validation Pipeline

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#111827', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Req["WS Upgrade /ws/hardware"] --> Orig["evaluateWsUpgradeOrigin\nCheck Origin / Cookie / Auth Header"]
    Orig -->|"Bad Origin -> 403 WS_ORIGIN_FORBIDDEN\nBrowser Spoof or Prod Unauth -> 403 WS_ORIGIN_REQUIRED"| Drop["Write 403/401 JSON\nsocket.destroy before DB"]
    Orig -->|"Allowed"| Key["extractWsDeviceApiKey\nReject ?key= / ?apiKey="]
    Key -->|"Query Key Present -> 401\nQUERY_KEY_AUTH_DISABLED"| Drop
    Key -->|"Header Key or Non-Prod Fallback"| DbCheck["resolveUpgradeDevice\nsha256 + timingSafeEqual"]
    DbCheck -->|"Invalid Key / Prod Unauth"| Drop
    DbCheck -->|"Verified Device"| Accept["HTTP 101 Switching Protocols\nLive Telemetry Stream"]
```

---

## 4. Compatibility Notes (Firmware, Python Bridge & Frontend)

- **ESP32 Firmware & Python Bridge (`hardware/`):** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L241-L247) and [test_v3_studio_and_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_v3_studio_and_bridge.py#L425-L435) currently perform `GET /ws/hardware` with `X-Device-Id: esp32-ads1299-holter-v3` and do **not** send `x-device-key` or `Authorization: Bearer`. In `development`, they remain compatible via the non-production fallback; in `production`, `evaluateWsUpgradeOrigin` and `resolveUpgradeDevice` will reject them (`403 WS_ORIGIN_REQUIRED` / `401 Unauthorized`) until firmware/bridge clients add `x-device-key`.
- **Frontend `HardwareDevicePanel.tsx`:** [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L897-L900) and [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1888-L1898) still reference hardcoded `:4000` WS URLs and `http://127.0.0.1:1880` Node-RED links. Updating these references is scoped to `DEP-3`.

---

## 5. Verification Evidence Summary

| Check | Command / Source | Observed Result |
| :--- | :--- | :--- |
| **TypeScript Typecheck & Build** | `npm run typecheck` and `npm run build` | Exit `0` ([phase5d_dep1_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json#L5-L10)) |
| **DEP-1 Vitest Security Unit Suite** | `npx vitest run --config vitest.dep1.config.ts --reporter=verbose` | `16` / `16` passed: WS `403 WS_ORIGIN_FORBIDDEN`, `403 WS_ORIGIN_REQUIRED` (on `WS_REQUIRE_ORIGIN=true`, `Cookie`/`Sec-Fetch-Site`, and unauthenticated prod), `401 QUERY_KEY_AUTH_DISABLED`, pre-DB socket termination, `buildWorkstationCsp(true/false)`, and `wifiSetCommand` key exclusion ([dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L398-L648)) |

---

## 6. Mandatory Four-Bucket Verification Matrix

### 1. Implemented and verified
- `hardware.ws.ts`: `evaluateWsUpgradeOrigin`, `extractWsDeviceApiKey`, `timingSafeHexEqual`, pre-DB `403`/`401` JSON socket rejection, and `WS_REQUIRE_ORIGIN` in `env.ts`.
- `devices.service.ts`: removed `&key=${apiKey}` from `wifiSetCommand` and added `wsAuthHeader`/`wsAuthGuidance`.
- `app.ts`: `buildWorkstationCsp(isProd)` removes `'unsafe-eval'`, `script-src-attr`, `cdn.tailwindcss.com`, `unpkg.com`, and production `localhost:*`/`127.0.0.1:*`.
- Verified via `npm run typecheck`, `npm run build`, and `dep1_security.unit.test.ts` (`16` / `16` passing).

### 2. Implemented but not fully verified
- **PG-backed `unified_eeg_and_startup_pillars.test.ts`:** Updated CSP assertions in [unified_eeg_and_startup_pillars.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts#L63-L68) were typechecked, not executed, because PostgreSQL startup is forbidden in this `DEP-1` validation pass.
- **Live `/ws/hardware` Handshake Against Prisma DB:** `resolveUpgradeDevice` SHA-256 + `timingSafeEqual` against real PostgreSQL `HardwareDevice` records was not executed live without PG.

### 3. Not implemented
- **CSP `'unsafe-inline'` Elimination for `index.html`:** Inline `<style>` and `<script>` blocks in [qeeg_service/static/index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html) still require `'unsafe-inline'`.
- **ESP32 Firmware & Python Bridge Header Auth:** `hardware/` clients do not yet transmit `x-device-key` or `Authorization: Bearer` headers on `/ws/hardware` upgrade.
- **Frontend `wsAuthGuidance` & Same-Origin Cleanup:** `HardwareDevicePanel.tsx` does not yet render `wsAuthHeader`/`wsAuthGuidance` or remove `:4000`/`:1880`.

### 4. Deferred with a concrete reason
- **`DEP-2` (Backend Packaging, Proxy & Observability):** Executing PG-backed `unified_eeg_and_startup_pillars.test.ts` and terminating TLS (`wss://`) at the reverse proxy.
- **`DEP-3` (Frontend Same-Origin Hardening):** Removing hardcoded `:4000`/`:1880` URLs and surfacing `wsAuthHeader` in `HardwareDevicePanel.tsx`.
- **Post-`DEP-1` Hardware / `DEP-4` Stabilization:** Updating ESP32 `wifi_ws_link.h` and Python bridge to send `x-device-key`, and refactoring `qeeg_service/static/index.html` to nonce-based or externally bundled scripts/styles to drop `'unsafe-inline'`.

---

## 7. Final Gate Decision

**Gate Verdict:** **`APPROVED WITH RESTRICTIONS`**

- **Permitted:** Closing `E3-013` backend code-level remediation within `DEP-1` scope.
- **Restricted / Prohibited:** Does **not** authorize `DEP-2` deployment; production ESP32 hardware WebSocket streaming requires updating device clients to supply `x-device-key` (or `Authorization: Bearer`), and `/clinical-workstation` retains `'unsafe-inline'` until `index.html` is externalized or nonce-instrumented.
