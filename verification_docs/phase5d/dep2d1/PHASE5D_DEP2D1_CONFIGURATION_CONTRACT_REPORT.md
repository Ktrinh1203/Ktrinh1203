# Phase 5D-DEP-2D.1 — Configuration, Bind, State-Store & `deviceCode` Contract Report (`STATE-BOOT`, `BIND`, `CM08`)

> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**  
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty; `0` commits/pushes)  
> **Verdict (`STATE-BOOT`, `BIND`, `CM08`):** **`PASS`** (live compiled `server/dist/index.js` bind check, 5-layer `CM08` cross-stack parity, and unit-verified `STATE-BOOT` isolation)  
> **Live Run Window:** `2026-12-27T08:18:49.435Z` – `2026-12-27T08:20:11.311Z` (`Node v24.22.1`, `PG 16.14` @ `127.0.0.1:15432`, `Express` @ `127.0.0.1:14000`, `qEEG` @ `127.0.0.1:18001`, `Node-RED` @ `127.0.0.1:11880`)

---

## 1. Execution Status & Scope Disclaimers

| Verification Domain | Status | Scope & Notes |
| :--- | :---: | :--- |
| `STATE-BOOT` (`postgres` mode zero JSON repos + `F-001` guard intact) | **PASS** | `createStateStoreBundle()` verified via source & unit tests; live stack ran with `STATE_STORE_BACKEND` unset (default `'json'` mode, `F-001` guard untouched). |
| `BIND` (`HOST` default `127.0.0.1` live on `server/dist/index.js` + all services) | **PASS** | Live `server/dist/index.js` (`14000`), Node-RED (`11880`), PG (`15432`), and qEEG (`18001`) all bound strictly to `127.0.0.1`. |
| `CM08` (Unified `2..40` `deviceCode` regex + `trim().toUpperCase()` across 5 layers) | **PASS** | Verified in live HTTP/WS tests (`SIM-DEP2D1.A`, 1-char/41-char rejection) and source inspection across Express, Schemas, WS, Node-RED, Python Bridge, and ESP32 Firmware. |
| Physical Hardware HIL | **NOT EXECUTED** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` (ESP32 C++ header verified by source inspection only). |
| Firmware Compilation | **NOT EXECUTED** | `FIRMWARE COMPILATION: NOT PERFORMED` |
| Docker Image Build | **NOT EXECUTED** | `DOCKER BUILD: NOT PERFORMED` |

---

## 2. `STATE-BOOT`: State-Store Isolation & `F-001` Integrity

In Phase 5D-DEP-2D, `createStateStoreBundle()` unconditionally instantiated `JsonEegDatasetRepository` and `JsonCommunityRepository` even when `backend === 'postgres'` (`DEFECT-STATE-BOOT`).

In **DEP-2D.1**, [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L87) routes via an exhaustive `switch (opts.config.backend)`:

| `STATE_STORE_BACKEND` | Instantiated Repositories | JSON Repo Instantiation | Code Anchor |
| :--- | :--- | :---: | :--- |
| `'json'` (default when unset) | `JsonEegDatasetRepository`, `JsonCommunityRepository` | Yes (`json` mode only) | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L41-L50) |
| `'postgres'` | `PrismaEegDatasetRepository`, `PrismaCommunityRepository` | **`0` (Zero JSON repos)** | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L52-L62) |
| `'shadow_verify'` | `ShadowVerifyingEegDatasetRepository`, `ShadowVerifyingCommunityRepository` | Yes (shadow comparison) | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L64-L79) |
| Unsupported value | Throws `INVALID_STATE_STORE_BACKEND` | N/A | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L81-L86) |

- **`F-001` Guard Intact:** [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) continues to enforce `POSTGRES_BACKEND_OPT_IN_REQUIRED` (`STATE_STORE_POSTGRES_OPT_IN=true`), `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`, and `POSTGRES_DATABASE_URL_REQUIRED`.
- **Live & Unit Evidence:** Live run recorded `environment.stateStoreBackend: "unset"` ([dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L9)); unit test [dep2d1_remediation.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L1152-L1230) verified `postgres` mode instantiates zero JSON repositories.

---

## 3. `BIND`: Default Loopback Binding Across All Services

In Phase 5D-DEP-2D, `server/src/index.ts` called `app.listen(env.PORT, ...)` without a host argument, binding all interfaces (`0.0.0.0`/`::`) by default (`DEFECT-BIND`).

### 3.1 Code & Build Verification
- **Express Config & Entrypoint:** [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29) defines `HOST: z.string().trim().min(1).default('127.0.0.1')`; [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L47-L54) binds `app.listen(env.PORT, env.HOST, ...)`. Both compiled artifacts [server/dist/config/env.js](file:///D:/Antigravity/Neurolink_V1.1/server/dist/config/env.js#L24) and [server/dist/index.js](file:///D:/Antigravity/Neurolink_V1.1/server/dist/index.js#L31-L34) match the TypeScript source.
- **Node-RED & Python FastAPI Defaults:** [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L84) defaults `uiHost` to `'127.0.0.1'`; [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2748) defaults `QEEG_BIND_HOST` to `'127.0.0.1'`.

### 3.2 Live Socket Verification (`dep2d1_live_results.json`)

Recorded in [dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L12-L40) (`BIND.pass: true`, running compiled `server/dist/index.js` directly without a test wrapper):

| Service | Port | Verified `localAddress` | Live PID | Status |
| :--- | :---: | :---: | :---: | :---: |
| Node-RED Gateway | `11880` | `127.0.0.1` | `4560` | **PASS** |
| Express API (`server/dist/index.js`) | `14000` | `127.0.0.1` | `27464` | **PASS** |
| PostgreSQL `16.14` | `15432` | `127.0.0.1` | `17128` | **PASS** |
| qEEG FastAPI Service | `18001` | `127.0.0.1` | `27620` | **PASS** |

---

## 4. `CM08`: Unified `deviceCode` Validation & Normalization Across All 5 Layers

All 5 architectural layers now enforce the identical `2..40` character syntax `/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/` (alphanumeric start, body `[A-Za-z0-9._-]`) combined with `trim` + uppercase normalization:

| Layer | Implementation Files & Anchors | Exact Contract |
| :--- | :--- | :--- |
| **1. Express Protocol & Service** | [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4), [#L112-L119](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L112-L119); [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L258-L271), [#L896](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L896) | `DEVICE_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/`; `isValidDeviceCode()` + `normalizeDeviceCode()` (`raw.trim().toUpperCase()`). |
| **2. Express Zod Schemas** | [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L10), [#L14-L189](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L14-L189) | `deviceCodeSchema` (`z.string().trim().regex(DEVICE_CODE_REGEX, ...)`) applied across device creation, telemetry, samples, alert, epoch, verify-auth, command-ack, and heartbeat schemas. |
| **3. Express Direct WebSocket** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L516-L556), [#L867-L1006](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L867-L1006) | Enforces `isValidDeviceCode()` and `normalizeDeviceCode()` on HTTP upgrade headers/query and `auth`/`heartbeat`/`ack`/`telemetry` WS frames. |
| **4. Node-RED Gateway** | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78-L79), [#L185](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L185); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [#L189](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L189), [#L292](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L292), [#L464](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L464), [#L508](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L508), [#L666](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L666), [#L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200) | Exports `deviceCodeRegex = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/` in `functionGlobalContext`; all gateway, alert, epoch, simulator, and auth nodes apply `.trim().toUpperCase()` + `DEVICE_CODE_RE`. |
| **5a. Python Bridge** | [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L62), [#L80-L105](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L80-L105), [#L843-L845](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L843-L845) | `DEVICE_CODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$")`; `strip().upper()` + `fullmatch()` in credential validation and `HardwareWsServer`. |
| **5b. ESP32 Firmware Header** | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L49-L63), [#L115-L116](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L115-L116), [#L158-L165](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L158-L165) | `WifiWsLink::isValidDeviceCode()` checks `2 <= n <= 40`, alphanumeric start, `[A-Za-z0-9._-]` body; `begin()` & `configureAuthAndTiming()` apply `trim()` + `toUpperCase()`. |

### 4.1 Live `CM08` Parity Verification ([dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L41-L51))

| Check | Outcome | Observed Result |
| :--- | :---: | :--- |
| Lowercase + dotted code creation (`sim-dep2d1.a`) | **PASS** | `normalizedCreateCode: "SIM-DEP2D1.A"` |
| WS auth & heartbeat round-trip with normalized code | **PASS** | `wsAuthCode: "SIM-DEP2D1.A"`, `wsHeartbeatCode: "SIM-DEP2D1.A"`, `ackCommandStatus: "ACKNOWLEDGED"` |
| Boundary rejection (`1` char and `41` chars) via HTTP | **PASS** | `reject1CharHttp: 400`, `reject41CharHttp: 400` |
| Boundary rejection (`1` char and `41` chars) via WS | **PASS** | `reject1CharWsOk: false`, `reject41CharWsOk: false` |

---

## 5. Verdict & Restrictions

- **`STATE-BOOT`, `BIND`, `CM08` Verdict:** **`PASS`** — all three configuration/contract remediations are verified across source, unit tests, and live isolated loopback execution (`server/dist/index.js`).
- **Overall Phase 5D-DEP-2D.1 Gate:** **`APPROVED WITH RESTRICTIONS`** (`PHYSICAL HARDWARE HIL: NOT PERFORMED`, `FIRMWARE COMPILATION: NOT PERFORMED`, `DOCKER BUILD: NOT PERFORMED`).
