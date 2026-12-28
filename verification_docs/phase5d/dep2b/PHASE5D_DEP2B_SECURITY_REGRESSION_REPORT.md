# Phase 5D-DEP-2B — Security Regression Report

> **Document Scope:** Verification that all **DEP-1** security controls (`E3-003`, `E3-013`, `E3-002`), secret-hygiene rules, fail-closed behaviors, error-log sanitization, and `F-001` state-store guards remain intact after **DEP-2B** reliability and packaging changes.
> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**

---

## 1. Verified Facts

- **DEP-1 Controls Preserved Across Modified Files:**
  - [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js):
    - `uiHost` defaults to `'127.0.0.1'` (`L57`), `httpAdminRoot` defaults to `false` unless explicit admin credentials are set (`L40`, `L66`), `credentialSecret` is sourced solely from `NODERED_CREDENTIAL_SECRET` (`L14`, `L89`), and production mode throws if `NODERED_CREDENTIAL_SECRET` or `NODERED_INGEST_SECRET` is missing (`L20-L38`).
    - `httpNodeCors` uses `isProd ? process.env.NODERED_CORS_ORIGIN || false : '*'` (`L92-L95`, zero production wildcard CORS).
    - `httpNodeMiddleware` fails closed (`503` when `NODERED_INGEST_SECRET` is unset, `401` on missing/wrong `x-nodered-secret`, constant-time comparison via `crypto.timingSafeEqual`, `L98-L119`).
  - [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json):
    - Zero hardcoded secret fallbacks (verified absent in [dep2b_nodered_reliability.unit.test.ts:1279-1284](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1279-L1284) for legacy dev fallback secret strings).
    - `fn-build-cmd` returns `[null, msg]` (`503`/`401`/`400`) on missing/invalid secrets or malformed commands (`""`, missing `command`, `> 128` chars), preventing unauthenticated or invalid frames from reaching `ws-out-cmd`.
    - `fn-gateway-status` enforces `503`/`401`/`200` and does not expose secrets or credentials.
- **Secret, CORS & Log Hygiene Scan (`phase5d_dep2b_validation.json`):**
  - `hardcodedSecretFallbacksInNodeRed`: `0`.
  - `hardcodedPasswordsOrTokens`: `0`.
  - `wildcardCorsInProd`: `false`.
  - Live Boot 1 log audit confirmed `containsSecret=false`, `containsCredSecret=false`, and `containsRawCsvHeader=false` across all catch/HTTP-guard error logs (`fn-catch-*` and `fn-http-status-check-*`).
- **Protected Security & Firmware Baseline Files Verified Unchanged:**
  - Exact SHA-256 verification confirmed zero modifications to [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts) (DEP-1 WS Origin & header-auth hardening), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h), [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json), and [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json).
- **`F-001` State-Store Guard Verified Intact:**
  - [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) preserves `POSTGRES_BACKEND_OPT_IN_REQUIRED` and `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`. `STATE_STORE_BACKEND` remains unset (defaults to `json`).

---

## 2. Implemented Changes

- **Bounded Outbound HTTP Timeout ([settings.js:63](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L63)):**
  - Added `httpRequestTimeout` clamped strictly between `500` ms and `30000` ms (default `5000` ms) to mitigate hung outbound HTTP requests and resource exhaustion across all `9` `http request` nodes.
- **Fail-Closed Launcher & Container Security Controls:**
  - [run-isolated-nodered.mjs](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L43-L66) blocks in-repo execution (`assertOutsideRepo`), refuses startup without `NODERED_INGEST_SECRET` and `NODERED_CREDENTIAL_SECRET`, disables admin UI (`NODERED_ENABLE_ADMIN=false`), binds `127.0.0.1`, and pins zero-contrib `node-red@5.0.12`.
  - [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L14-L35) runs as non-root `nodered`, sets `0444` read-only permissions on `settings.js` and `flows.json`, keeps `EXPOSE` commented out, binds loopback by default, and defines a secret-gated `HEALTHCHECK`.
- **Safe Error Logging & Bounded Buffers ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json)):**
  - All `catch` (`4`) and HTTP status guard nodes log sanitized metadata only (status codes/node IDs), omitting `x-nodered-secret`, authorization headers, and raw EEG CSV payloads.
  - `fn-decode-esp32` caps oversized binary remainder buffers to prevent unbounded memory growth on malformed streams.
- **Automated Security Regression Coverage ([dep2b_nodered_reliability.unit.test.ts:1157-1286](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1157-L1286)):**
  - Added dedicated `DEP-1 Security Regression Check` assertions inside the DEP-2B suite alongside the existing DEP-1 suite.

---

## 3. Tests Actually Executed

- **`DEP-1` Security Unit Suite ([vitest.dep1.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep1.config.ts)):**
  - **`16/16` passed** (exit `0`), covering `settings.js` hardening, `flows.json` secret & auth enforcement, `/ws/hardware` Origin & `x-device-key`/Bearer validation (`403`/`401` pre-DB socket destruction), CSP hardening, `wifiSetCommand` secret hygiene, and `QEEG_INTERNAL_TOKEN` prod guard/proxy fallback.
- **`DEP-2B` Security Regression Block ([dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1157-L1286)):**
  - Included in **`32/32` passed** (exit `0`), verifying `uiHost=127.0.0.1`, `httpAdminRoot=false`, `httpNodeMiddleware` (`503`/`401`/`next`), `fn-build-cmd` `[null, msg]` gating, `fn-gateway-status` (`503`/`401`/`200`), and absence of hardcoded secret fallbacks.
- **Live `node-red@5.0.12` Security & Fail-Closed Probing:**
  - **Boot Run 1:** Confirmed `127.0.0.1:1880` loopback binding, `Admin UI disabled` (`GET /` `404`), `/gateway/status` `401` (missing/wrong secret) & `200` (valid secret, no secret echo), `/device/command` `401`/`401`/`400`/`400` with `0` leaked WS messages, `DEFECT-3` error paths (`400`/`401`/`403`/`500`/HTML/timeout/`ECONNREFUSED`), and zero secrets/CSV headers in runtime logs.
  - **Boot Run 2 (empty `NODERED_INGEST_SECRET`):** Confirmed fail-closed `503` on `/gateway/status` and `/device/command`, `404` on `/`, and `0` WS messages.
- **Launcher Fail-Closed CLI Checks:**
  - Verified `--mode start` and `--mode health` exit `1` when required secrets are missing.

---

## 4. Tests Not Executed

- **Container Security Checks:** Non-root UID enforcement, read-only `0444` config enforcement, and Docker `HEALTHCHECK` execution were **not executed** (Docker unavailable).
- **Live Express WS Auth (`hardware.ws.ts`) Integration with Physical Firmware/Bridge:** Live `/ws/hardware` handshake against Express `:4000` with ESP32 (`wifi_ws_link.h`) or Python bridge was **not executed**; firmware auth alignment (`x-device-key`, `Origin`) is out of scope for DEP-2B.
- **PostgreSQL Production Guard Runtime Test (`F-001`):** Live DB startup with `STATE_STORE_BACKEND=postgres` was **not executed** (PostgreSQL prohibited from running).

---

## 5. Known Limitations

- **Whitespace `deviceCode` Fallback in `fn-build-cmd`:** Sending `deviceCode: "   "` with a valid `command` and valid `x-nodered-secret` falls back to `defaultDeviceCode` (`NL-HOLTER-01`, HTTP `200`), preserving DEP-1 behavior; strict rejection (`400` on explicit invalid `deviceCode`) remains a minor hardening candidate.
- **Node-RED `/ws/hardware` Listener Unauthenticated on Upgrade:** Within Node-RED (`ws-listener-hw`), the core `websocket in` node accepts local WS frames without per-device `x-device-key` validation; upstream hardware auth alignment (`x-device-key`, `Origin`, `DEFECT-6` `_session` targeting) is scoped to **DEP-2C**.
- **Unauthenticated `start_unified_server.py` Health Poll:** As documented in DEP-2A, `start_unified_server.py` still needs `x-nodered-secret` alignment when spawning Node-RED in production flows (unchanged in DEP-2B).
- **Local `httpNodeCors` Development Wildcard:** Non-production (`NODE_ENV !== 'production'`) retains `origin: '*'` in [settings.js:93](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L93); production locks to `NODERED_CORS_ORIGIN || false`.

---

## 6. Remaining Blockers

- **Hardware Auth Alignment (`DEP-2C`):** ESP32 firmware ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h)) and `neurolink_bridge.py` lack `x-device-key`/`Origin` and qEEG proxy authentication required for end-to-end authenticated device ingestion.
- **Container & CI Verification:** Docker image security posture and PostgreSQL-backed CI gates require execution in a Docker + Postgres environment prior to production release.
- **Governance Gate:** Zero Git commits/pushes executed; awaiting explicit user approval before entering **DEP-2C** or **DEP-3**.
