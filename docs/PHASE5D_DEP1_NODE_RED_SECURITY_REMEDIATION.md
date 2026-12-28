# Phase 5D-DEP-1 Security Remediation Report: Node-RED IoT Visual Gateway (`E3-002`)

> **Phase:** `5D-DEP-1` — Internal Service Isolation & Python Runtime  
> **Finding ID:** `E3-002` *(Critical — Node-RED Unauthenticated RCE & Hardcoded Fallback Secrets)*  
> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Verification Mode:** Static inspection, `npm run typecheck`, `npm run build`, Node/VM unit tests (no PostgreSQL, no local Node-RED binary)  
> **Final Gate Verdict:** **`APPROVED WITH RESTRICTIONS`** *(Does **not** represent unconditional `APPROVED` and does **not** authorize `DEP-2` deployment.)*

---

## 1. Executive Summary

Prior to `DEP-1`, the Node-RED IoT Visual Gateway (`:1880`) could bind without loopback protection, lacked fail-closed HTTP-in authentication (`httpNodeMiddleware`), left the admin editor open when credentials were unset, and embedded hardcoded fallback secret literals across Function nodes in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json).

`DEP-1` hardens [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json), and [.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example) with deny-by-default admin access (`httpAdminRoot: false`), loopback default binding (`uiHost: '127.0.0.1'`), timing-safe `httpNodeMiddleware` (`503`/`401`), defense-in-depth secret validation inside `fn-build-cmd` (`[null, msg]`) and `fn-gateway-status`, and zero hardcoded fallback secret literals.

---

## 2. Exact Remediations Applied

### 2.1 `node_red/settings.js`

| Control | Implementation Details | Source Reference |
| :--- | :--- | :--- |
| **Preserved Production Fail-Fast Guard** | When `NODE_ENV === 'production'`, startup throws immediately if `NODERED_CREDENTIAL_SECRET` or `NODERED_INGEST_SECRET` is missing/empty; if `NODERED_ENABLE_ADMIN === 'true'`, throws unless both `NODERED_ADMIN_USER` and `NODERED_ADMIN_PASS_HASH` are set. | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L13-L38) |
| **Preserved Production CORS Restriction** | `httpNodeCors.origin` resolves to `process.env.NODERED_CORS_ORIGIN || false` in production and `'*'` only in non-production. | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L89-L92) |
| **Loopback-Only Default Bind** | `uiHost` resolves to `(process.env.NODERED_HOST || '').trim() || '127.0.0.1'`, preventing accidental `0.0.0.0` public exposure. | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L57) |
| **Deny-by-Default Editor (`httpAdminRoot`)** | `adminEnabled = isProd ? enableAdminInProd : Boolean(adminUser && adminPassHash)`. Sets `httpAdminRoot: false` unless explicitly enabled with valid credentials; when enabled, configures `adminAuth` (`type: 'credentials'`, `default: null`). | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L40-L78) |
| **Env-Only Credential Key** | Removed hardcoded fallback string; `credentialSecret` is set to `credentialSecret || false` (blank in dev disables persistence encryption key fallback; mandatory in production). | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L86) |
| **Timing-Safe `httpNodeMiddleware`** | Guards all HTTP-in gateway routes: returns HTTP `503` (`NODERED_INGEST_SECRET_UNCONFIGURED`) if `NODERED_INGEST_SECRET` is unset, HTTP `401` (`UNAUTHORIZED_NODERED_REQUEST`) if `x-nodered-secret` is missing/non-string or fails length + `crypto.timingSafeEqual` comparison, and calls `next()` only on match. | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L95-L116) |
| **Env-Only Global Context Secret** | `functionGlobalContext.ingestSecret` binds directly to `ingestSecret` from environment with zero fallback literal. | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L146-L153) |

### 2.2 `node_red/flows.json`

| Node ID / Name | Security Change | Source Reference |
| :--- | :--- | :--- |
| **`fn-buffer-epoch`** *(Preserved Prior Diff)* | Reads `global.get("ingestSecret")` (`return null` if missing) and injects `"x-nodered-secret": secret` on outbound `POST /api/qeeg/analyze-csv` requests (previously omitted auth header). | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L523-L527) |
| **`fn-build-cmd`** (`POST /device/command`) | Defense-in-depth validation of `global.get("ingestSecret")` (`503 NODERED_INGEST_SECRET_UNCONFIGURED`) and `msg.req.headers["x-nodered-secret"]` (`401 UNAUTHORIZED_NODERED_REQUEST`). On any error (`503`/`401`/`400`), returns `[null, msg]` so output 1 (`ws-out-cmd`) **never** receives unauthorized commands. | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L218-L250) |
| **`fn-gateway-status`** (`GET /gateway/status`) | Defense-in-depth validation of `global.get("ingestSecret")` (`503`) and `msg.req.headers["x-nodered-secret"]` (`401`) before emitting gateway metadata JSON. | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L280-L284) |
| **`fn-decode-esp32`, `fn-eval-alerts`, `fn-wrap-epoch`, `fn-sim-eeg`** | Stripped all hardcoded fallback secret literals; each node reads `String(global.get("ingestSecret") || "").trim()` and fails closed (`return null` + `node.warn(...)`) if empty. | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L70) |

### 2.3 Express Integration & Environment Template Compatibility

- Express `sendDeviceCommand` in [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L886-L900) sends `POST ${NODERED_URL}/device/command` with `'x-nodered-secret': env.NODERED_INGEST_SECRET` and JSON `{ deviceId, deviceCode, command }`, matching both `httpNodeMiddleware` and `fn-build-cmd`.
- [server/.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example#L35-L40) documents `NODERED_HOST=127.0.0.1`, `NODERED_ENABLE_ADMIN=false`, `NODERED_ADMIN_USER=`, `NODERED_ADMIN_PASS_HASH=`, `NODERED_INGEST_SECRET=`, and `NODERED_CREDENTIAL_SECRET=` with blank defaults.

---

## 3. Defense-in-Depth Command & Middleware Architecture

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#111827', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Caller["Express or Internal Caller\nPOST /device/command"] --> Middleware["settings.js httpNodeMiddleware\ncrypto.timingSafeEqual"]
    Middleware -->|"Unset secret -> 503\nBad header -> 401"| RejectHttp["HTTP 503 or 401 JSON\nBlocked before Flow"]
    Middleware -->|"Valid x-nodered-secret"| FnCmd["flows.json fn-build-cmd\nDefense-in-Depth Check"]
    FnCmd -->|"503 / 401 / 400 Error\nReturn [null, msg]"| HttpResp["http-resp-cmd\nError JSON Only"]
    FnCmd -->|"Valid Secret & Command\nOutput 1"| WsOut["ws-out-cmd\nws-listener-hw"]
    FnCmd -->|"Valid Secret & Command\nOutput 2"| HttpResp
```

---

## 4. Verification Evidence Summary

> **Important Runtime Constraint:** The `node-red` CLI runtime is **not installed** in this local Windows environment. All Node-RED checks below were verified via Node.js module loading, `node:vm` sandbox execution of every Function node script in `flows.json`, and static AST/string guards—not against a live `node-red` daemon on `:1880`.

| Check | Command / Source | Observed Result |
| :--- | :--- | :--- |
| **TypeScript Typecheck & Build** | `npm run typecheck` and `npm run build` | Exit `0` (verified in [phase5d_dep1_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json#L5-L10)) |
| **DEP-1 Unit Suite (No PG)** | `npx vitest run --config vitest.dep1.config.ts --reporter=verbose` in [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L254-L396) | `16` / `16` tests passed (`settings.js` loopback & admin guard, `503`/`401`/`next` middleware, `flows.json` zero fallback secrets, `fn-build-cmd` `[null, msg]` output isolation, `fn-gateway-status` auth) |
| **Manifest & Guard Audit** | `nodeRedGuard` in [phase5d_dep1_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json#L98-L104) | `settingsFallbackCount: 0`, `flowsFallbackCount: 0`, `defaultUiHost: "127.0.0.1"`, `defaultHttpAdminRoot: false`, `defaultCredentialSecret: false` |
| **Artifacts** | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) (`5,256` bytes), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) (`34,791` bytes) | SHA-256 `e5fece4b...` and `29013ed8...` recorded in manifest |

---

## 5. Mandatory Four-Bucket Verification Matrix

### 1. Implemented and verified
- `node_red/settings.js`: `uiHost` loopback default (`127.0.0.1`), deny-by-default `httpAdminRoot: false` (requires `NODERED_ADMIN_USER` + `NODERED_ADMIN_PASS_HASH` + `NODERED_ENABLE_ADMIN=true` in prod), `credentialSecret || false`, `httpNodeMiddleware` timing-safe `x-nodered-secret` validation (`503`/`401`/`next`), and preserved production fail-fast + CORS checks.
- `node_red/flows.json`: zero hardcoded fallback secret strings across all Function nodes, `fn-buffer-epoch` `x-nodered-secret` header preserved, `fn-build-cmd` (`[null, msg]` WS output isolation) and `fn-gateway-status` fail-closed `503`/`401` defense-in-depth verified in `node:vm` unit tests.
- `server/.env.example`: Node-RED environment keys documented with blank defaults.

### 2. Implemented but not fully verified
- **Live Node-RED runtime execution (`:1880`):** Node-RED is not installed locally, so live Express `sendDeviceCommand` -> `POST /device/command` -> `ws-out-cmd` and live `GET /gateway/status` over HTTP were not executed against a running Node-RED v5 process.
- **`start_unified_server.py` launcher compatibility:** [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L728-L743) polls `GET /gateway/status` without `x-nodered-secret` (receives `401`/`503` and falls back to `is_port_open` check); unverified with a live Node-RED process.

### 3. Not implemented
- **Per-device WebSocket auth on Node-RED `:1880/ws/hardware`:** `ws-listener-hw` does not enforce `x-device-key` at the Node-RED WebSocket upgrade layer; protection relies on `uiHost: 127.0.0.1` loopback binding and internal network isolation.
- **Timing-safe comparison inside Function nodes:** `fn-build-cmd` and `fn-gateway-status` use `!==` inside Node-RED's Function sandbox because `httpNodeMiddleware` already enforces `crypto.timingSafeEqual` before any flow executes.

### 4. Deferred with a concrete reason
- **`DEP-2` (Backend Packaging, Proxy & Observability):** Containerized Node-RED deployment (`Dockerfile`/Compose internal network isolation), injection of real production secrets & bcrypt `NODERED_ADMIN_PASS_HASH`, and aligning `start_unified_server.py` health checks with authenticated headers are deferred to `DEP-2` infrastructure packaging.
- **`DEP-3` (Frontend Same-Origin Hardening):** Removing hardcoded `http://127.0.0.1:1880` references in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594) is scoped to `DEP-3`.

---

## 6. Final Gate Decision

**Gate Verdict:** **`APPROVED WITH RESTRICTIONS`**

- **Permitted:** Closing `E3-002` code-level remediation within `DEP-1` scope, subject to the recorded verification gap that live Node-RED v5 runtime tests were not executed locally.
- **Restricted / Prohibited:** Does **not** authorize `DEP-2` deployment or public exposure of port `1880`; Node-RED must remain loopback-bound (`127.0.0.1`) or isolated on an internal private network with `NODERED_INGEST_SECRET` and `NODERED_CREDENTIAL_SECRET` provisioned from a secret manager before any staging/production startup.
