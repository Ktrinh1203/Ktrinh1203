# Phase 5D-DEP-2A — Final Gate & Readiness Determination

> **FINAL GATE: `APPROVED WITH RESTRICTIONS`**
>
> **Scope Boundary:** This determination concludes **Phase 5D-DEP-2A** (Node-RED Runtime Readiness & IoT Functional Audit) only. It **does NOT authorize** new IoT implementation, **`DEP-2B`**, or **`DEP-3`**. All work stops here awaiting explicit user authorization.

## 1. Gate Architecture & Restriction Summary

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    DEP1["DEP-1 Security Controls (Preserved)"] --> DEP2A["DEP-2A Audit and Isolated Runtime (APPROVED WITH RESTRICTIONS)"]
    DEP2A -->|"Requires explicit user approval"| DEP2B["DEP-2B Node-RED Flow Reliability and Containerization"]
    DEP2B --> DEP2C["DEP-2C Hardware Auth Alignment (x-device-key and Origin)"]
    DEP2C --> DEP3["DEP-3 HardwareDevicePanel.tsx UI Integration"]
```

- **Why `APPROVED WITH RESTRICTIONS` (not `APPROVED`, `NOT READY`, or `BLOCKED`):**
  - **Static & Security Baseline Met:** Exhaustive inventory of all `45` entries in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) (`4` tabs, `0` contrib nodes, `0` disabled nodes) and end-to-end IoT/Backend/UI tracing are complete, with all `DEP-1` controls intact and `0` security regressions introduced.
  - **Runtime & External Restrictions Remain:** Neither `node-red` nor `docker` is installed on the host workstation; isolated runtime verification succeeded for HTTP/auth/command/telemetry/binary-samples but revealed **1 failed live assertion** (`fn-eval-alerts` did not emit `POST /api/devices/ingest/alert` to the mock within `4s` in `node-red@5.0.12`); and physical ESP32, live PostgreSQL (`PG_PROC=0`), Express (`:4000`), FastAPI qEEG (`:8001`), and UI monitoring were not executed at runtime in DEP-2A.

---

## 2. Mandatory 8-Point Readiness Responses

### 1. What Node-RED functionality already exists?

- **Verified Facts:**
  - [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) configures Node-RED v5 with DEP-1 security defaults: `uiHost` = `'127.0.0.1'` (`L57`), `uiPort` = `1880` (`L60`), deny-by-default `httpAdminRoot: false` (`L63`), `credentialSecret: credentialSecret || false` (`L86`), production secret checks (`L20-38`), timing-safe `httpNodeMiddleware` checking `x-nodered-secret` (`L95-116`), and `functionGlobalContext` exposing `neurolinkApiUrl`, `ingestSecret`, and `defaultDeviceCode` (`L146-153`).
  - [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) contains `45` entries across `4` active tabs using **100% built-in core nodes (`0` contrib nodes)**:
    1. `tab-esp32-gateway`: Shared `ws-listener-hw` (`/ws/hardware`), `ws-in-gateway` -> `fn-decode-esp32` (197-byte binary ADS1299 frames + JSON telemetry) -> `sw-gateway-route` -> `POST /api/devices/ingest/{telemetry,samples}`; `POST /device/command` -> `fn-build-cmd` -> `[ws-out-cmd, http-resp-cmd]`; `GET /gateway/status` -> `fn-gateway-status` -> `http-resp-status`.
    2. `tab-edge-ai-alerts`: `ws-in-alerts` -> `fn-eval-alerts` (`STROKE_ALERT`, `LOW_BATTERY` `< 3450 mV`, `LEAD_OFF` `loff_p > 0`, 30s debounce) -> `sw-alert-severity` -> `POST /api/devices/ingest/alert`.
    3. `tab-qeeg-epoch`: `ws-in-epoch` + `inj-flush-epoch` -> `fn-buffer-epoch` (rolling 4s 8-channel CSV) -> `POST /api/qeeg/analyze-csv` -> `fn-wrap-epoch` -> `POST /api/devices/ingest/epoch`.
    4. `tab-esp32-simulator`: `3` manual `inject` buttons (`normal`, `stroke_alert`, `low_battery`) -> `fn-sim-generator` -> `POST /api/devices/ingest/{telemetry,samples,alert}`.
  - [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py) includes launcher hooks (`L36,43,115-122,500-519,535-539,670-743`) to spawn `node-red` if found on `PATH` and fall back to Express `:4000/ws/hardware` if missing.

### 2. What has actually been tested at runtime?

- **Verified Facts:**
  - **Tested in Isolated Temporary Runtime (`node-red@5.0.12` on `127.0.0.1:1880` with `Node v24.22.1`, mock Express HTTP server on `127.0.0.1:54152`, synthetic WebSocket client):**
    - Startup with `settings.js` + `flows.json` (`Started flows`, `0` missing nodes, `0` flow errors, `Admin UI disabled`, listening strictly on `127.0.0.1:1880`).
    - Boot Run 1 (valid random secrets): `GET /` (`404`), `GET /gateway/status` (`401` no secret, `401` wrong secret, `200` valid secret), `POST /device/command` (`401`/`401`/`400`/`400` all with `0` WS frames leaked; `200` `"MKR"` delivered over WS), WS JSON telemetry -> mock `/api/devices/ingest/telemetry` (`hasSecretMatch: true`), WS 197B binary frame -> mock `/api/devices/ingest/samples` (`hasSecretMatch: true`, `6`x`8` samples), and live assertion on `fn-eval-alerts` (`vbat_mv: 3300` -> `/api/devices/ingest/alert`).
    - Boot Run 2 (empty `NODERED_INGEST_SECRET`): `GET /` (`404`), `GET /gateway/status` (`503`), `POST /device/command` (`503`).
    - Isolated Node `vm` evaluation of `fn-eval-alerts` (`exit_code=0`).
  - **NOT Tested at Runtime:** Physical ESP32-ADS1299 hardware; live Express (`:4000`) + PostgreSQL (`:5432`) + FastAPI qEEG (`:8001`) + React UI (`HardwareDevicePanel.tsx`); `tab-qeeg-epoch` (`/api/qeeg/analyze-csv` -> `/api/devices/ingest/epoch`); and `tab-esp32-simulator` manual inject flows.

### 3. What works and what does not?

- **Verified Working:**
  - `node_red/settings.js` + `node_red/flows.json` boot cleanly on `node-red@5.0.12` (`Node v24.22.1`) with `0` contrib dependencies and `0` missing nodes.
  - `DEP-1` fail-closed protections (`127.0.0.1` bind, disabled Admin UI, `503` on unconfigured secret, `401` on invalid secret, `[null, msg]` WS isolation on rejected commands).
  - Command forwarding (`POST /device/command` -> `ws-out-cmd` -> WS text frame `"MKR"`), JSON telemetry decoding/forwarding (`fn-decode-esp32` -> `/api/devices/ingest/telemetry`), and 197B binary ADS1299 frame decoding/forwarding (`fn-decode-esp32` -> `/api/devices/ingest/samples`).
- **Verified Broken, Missing, or Incompatible:**
  - **Live Alert Emission Failure (`fn-eval-alerts`):** In `node-red@5.0.12`, sending `vbat_mv: 3300` over WS did **not** trigger `POST /api/devices/ingest/alert` to the mock within `4s` (`flowErrorsCount=0`), despite passing in an isolated Node `vm` check (root cause hypothesis unconfirmed).
  - **Missing Host Runtime:** Neither `node-red` nor `docker` is installed on the workstation; [package.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/package.json) declares no `node-red` dependency.
  - **Launcher Health Check Mismatch:** `start_unified_server.py` polls `/gateway/status` without `x-nodered-secret` (receives `401` under DEP-1 middleware).
  - **Firmware/Bridge Auth Mismatch:** ESP32 ([wifi_ws_link.h:241-247](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L241-L247)) sends only `X-Device-Id` (no `x-device-key`, `Bearer`, or `Origin`), and `neurolink_bridge.py` sends no auth headers to `/api/qeeg/analyze-csv`.
  - **Operational Flow & Pipeline Bugs:** Zero WS command ACK (`pc_bridge.h` is UART-only); blind WS broadcast in `ws-out-cmd` without `_session` targeting or connected-client check; `0` HTTP `catch`/`status`/error-check handlers in `flows.json`; duplicate alert persistence + severity mismatch (`CRITICAL` vs `WARNING` `< 3350 mV`) between `fn-eval-alerts` and `devices.service.ts:470-502`; and `fn-buffer-epoch` mislabeling decimated `<= 500 SPS` WS streams as `hwLastRateSps` (`1000-4000 Hz`).

### 4. Can ESP32 currently communicate with Node-RED?

- **Verified Facts:**
  - **By default, NO:** Unmodified ESP32 firmware defaults to `192.168.1.100:4000/ws/hardware` ([wifi_ws_link.h:44-46,222-224](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L44-L46))—pointing at Express `:4000`, not Node-RED `:1880`—and Node-RED is not installed on the host.
  - **If Node-RED is installed and ESP32 is reconfigured via `WIFI_SET ...|1880|/ws/hardware`:** Node-RED's `ws-listener-hw` has no WS handshake authentication and binds `127.0.0.1` by default (requiring LAN interface binding `NODERED_HOST` or reverse proxy for an external ESP32 on Wi-Fi). Over `127.0.0.1:1880`, synthetic WS clients successfully exchanged text commands, JSON telemetry, and 197B binary frames with Node-RED.

### 5. Can telemetry reach NeuroLink backend?

- **Verified Facts:**
  - **Via Node-RED -> Mock HTTP Receiver (Verified in DEP-2A):** Synthetic JSON telemetry (`source: "NODERED"`) and 197B binary EEG frames reached the mock `/api/devices/ingest/telemetry` and `/api/devices/ingest/samples` endpoints with valid `x-nodered-secret`.
  - **End-to-End to Express `:4000` + PostgreSQL (Not Runtime-Tested in DEP-2A):** Express and PostgreSQL were stopped (`PG_PROC=0`, `TCP_4000=False`, `TCP_5432=False`), and production PostgreSQL cutover remains blocked by `F-001`.
  - **Via Direct Express `/ws/hardware` (`hardware.ws.ts`):** Under `DEP-1` production rules (`hardware.ws.ts:254-263,363-382`), current ESP32 firmware **cannot** connect directly because it lacks `x-device-key`/`Authorization: Bearer` (rejected `403 WS_ORIGIN_REQUIRED` or `401`). In non-production without auth headers, `hardware.ws.ts:384-392` retains a plug-and-play fallback to `NL-HOLTER-01` or the latest registered device.

### 6. Is monitoring available?

- **Verified Facts:**
  - **Code Exists, Partially Implemented, Not Runtime-Verified in DEP-2A:** Express emits SSE events (`device:waveform`, `device:telemetry`, `device:alert`, `device:session`) via `realtimeBus` ([devices.service.ts:463,564,609,696](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L463)) consumed by [useRealtimeEvents.ts:7-18,63-80](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L7-L18) and [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx) (60fps canvas oscilloscope + 12s/15s polling).
  - **Critical Monitoring Gaps:** No device offline heartbeat timeout/TTL sweep exists in either Node-RED or Express (devices streaming via stateless Node-RED HTTP remain `ONLINE`/`STREAMING` indefinitely if powered off); `fn-eval-alerts` failed live alert emission in `node-red@5.0.12`; `HardwareDevicePanel.tsx:594` hardcodes `http://127.0.0.1:1880` and has no Node-RED health proxy (`DEP-3`); and command UI feedback does not wait for device ACK.

### 7. What remains to build?

- **Verified Facts / Recommendations:**
  1. **Node-RED Runtime Packaging & Containerization:** Pin `node-red` dependency/container image, fix `start_unified_server.py` `/gateway/status` poll header (`x-nodered-secret`), and configure `NODERED_HOST`/proxy rules safely for LAN/container networks.
  2. **Node-RED Flow Reliability Fixes:** Debug and fix `fn-eval-alerts` / shared `ws-listener-hw` fan-out (`single ws-in -> link/fan-out`), add `catch`/`status` nodes and HTTP `statusCode >= 400` checks, deduplicate alerts vs `devices.service.ts`, cap decimated `sampleRateSps <= 500` in `fn-buffer-epoch`, add `_session` targeting and connected-client checks to `fn-build-cmd`, and implement a device offline heartbeat timeout watchdog.
  3. **Hardware & Bridge Auth Alignment:** Update ESP32 `WifiWsLink` (`x-device-key` + configurable auth/ACK) and `neurolink_bridge.py` (`x-device-key` / `x-nodered-secret` headers) to comply with `DEP-1`.
  4. **UI Integration & Monitoring Polish (Deferred to `DEP-3`):** Replace hardcoded `:4000`/`:1880` URLs in `HardwareDevicePanel.tsx`, add backend-proxied gateway status/diagnostics, and surface command ACK/failure state in the UI.

### 8. Recommended next implementation phase and its scope

- **Recommendations:**
  - **Next Phase:** **`DEP-2B` (Node-RED Flow Reliability & Containerization)** followed by **`DEP-2C` / Hardware Auth Alignment** (updating ESP32 firmware `WifiWsLink`/`PcBridge`, `neurolink_bridge.py`, and `start_unified_server.py` to align with `DEP-1` authentication and WS ACKs).
  - **Explicit Scope Boundary:** Keep **`HardwareDevicePanel.tsx` integration deferred to `DEP-3`**, and keep PostgreSQL production cutover (`F-001`) out of scope until its dedicated database phase.

---

## 3. Untouched Source File Invariance (Verified on Disk)

| File | SHA-256 (Verified Directly on Disk) | Status |
| :--- | :--- | :--- |
| [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) | `E5FECE4B1CF3853C09BB4298D1941E979686823D91F9876427A5A29254C2E530` | Untouched |
| [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) | `29013ED89F24A85A9335A6129048E9964A4BEBA45E5EECD6228210335C274E97` | Untouched |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | Untouched |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | Untouched |

---

## 4. Deliverable Index (`verification_docs/phase5d/dep2a/`)

| # | Deliverable | Scope |
| :--- | :--- | :--- |
| 1 | [PHASE5D_DEP2A_NODE_RED_RUNTIME_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_NODE_RED_RUNTIME_READINESS.md) | Host toolchain, Node-RED runtime availability, `settings.js` & launcher readiness *(Part 1)* |
| 2 | [PHASE5D_DEP2A_FLOW_INVENTORY.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_FLOW_INVENTORY.md) | Exhaustive inventory of all 45 entries across 4 tabs in `flows.json` *(Part 1)* |
| 3 | [PHASE5D_DEP2A_IOT_ARCHITECTURE_TRACE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_IOT_ARCHITECTURE_TRACE.md) | End-to-end ESP32 -> Bridge -> Node-RED -> Express -> UI & DEP-1 compatibility trace *(Part 1)* |
| 4 | [PHASE5D_DEP2A_TELEMETRY_MONITORING_GAP_ANALYSIS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_TELEMETRY_MONITORING_GAP_ANALYSIS.md) | 10-capability telemetry, alerting, qEEG epoch, and monitoring gap matrix *(Part 1)* |
| 5 | [PHASE5D_DEP2A_COMMAND_PIPELINE_VERIFICATION.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_COMMAND_PIPELINE_VERIFICATION.md) | Command dispatch, WS isolation, validation, and UART-only ACK trace *(Part 2)* |
| 6 | [PHASE5D_DEP2A_TEST_EVIDENCE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_TEST_EVIDENCE.md) | Isolated `node-red@5.0.12` logs, HTTP/WS matrix, failed `fn-eval-alerts` assertion, cleanup *(Part 2)* |
| 7 | [PHASE5D_DEP2A_FINAL_GATE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_FINAL_GATE.md) | Final `APPROVED WITH RESTRICTIONS` decision, 8-point answers, invariance & index *(Part 2)* |

---

## 5. Strict Prohibition Attestation

- **Verified Facts:**
  - `0` changes made to source code (`server/`, `client/`, `hardware/`, `qeeg_service/`, `node_red/`), firmware, API routes, qEEG service, Prisma schema, or `server/storage/state/*.json`.
  - PostgreSQL was not started (`PG_PROC=0`, `TCP_5432=False`), temporary Node-RED runtime was removed (`temp_removed=True`, `leftover_nodered=0`, `TCP_1880_LISTEN=False`), and `0` git commits or pushes were performed.
  - **Phase 5D-DEP-2A is complete. Execution is stopped awaiting explicit user authorization before any `DEP-2B` or `DEP-3` changes.**
