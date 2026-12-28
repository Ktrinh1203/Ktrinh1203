# Phase 5D-DEP-2B Alert Pipeline Report (`DEFECT-1` & `DEFECT-4`)

**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Focus:** Shared WebSocket Message Mutation Root Cause (`DEFECT-1`), Single-Gateway Fan-Out Isolation, and Backend Alert Debounce & Severity Alignment (`DEFECT-4`)  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, zero commits/pushes)

---

## 1. Verified Facts

### 1.1 `DEFECT-1` Root Cause Proven on `node-red@5.0.12`
Inspection of Node-RED v5 core runtime (`node-red@5.0.12`, `22-websocket.js` lines `356-358`) confirmed that a `websocket-listener` dispatches the **exact same non-cloned `msg` object reference** across all `websocket in` nodes bound to that listener.
- In the pre-DEP-2B flow ([backup flows.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/node_red/flows.json#L51-L64), [L321-L334](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/node_red/flows.json#L321-L334), [L479-L492](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/node_red/flows.json#L479-L492)), three separate `websocket in` nodes (`ws-in-gateway`, `ws-in-alerts`, `ws-in-epoch`) attached to `ws-listener-hw` (`/ws/hardware`).
- `fn-decode-esp32` mutated `msg.payload` in place (`msg.payload = { deviceCode, source, telemetry }` or `{ ... samples }`) before `fn-eval-alerts` and `fn-buffer-epoch` executed, corrupting or obscuring raw frames and breaking alert/epoch isolation.

### 1.2 Current Alert Flow & Backend Alignment
- [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L51-L64) now attaches **exactly 1** `websocket in` node (`ws-in-gateway`) to `ws-listener-hw` (`/ws/hardware`).
- `fn-eval-alerts` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L288-L306)) triggers `STROKE_ALERT` (`CRITICAL` on `t.ai_state === "STROKE_ALERT"`), `LOW_BATTERY` (`0 < vbat_mv < 3350` -> `CRITICAL`; `3350 <= vbat_mv < 3450` -> `WARNING`; `>=3450` -> none), and `LEAD_OFF` (`loff_p > 0` -> `WARNING`) with a `30000` ms per-`deviceCode:code` debounce map in flow context.
- Backend [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L398-L503) `ingestTelemetry` enforces identical thresholds (`vbatMv > 0 && vbatMv < 3450`, `vbatMv < 3350 ? 'CRITICAL' : 'WARNING'`), and `ingestAlert` ([L584-L613](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L584-L613)) calls `createDebouncedAlert` ([L265-L306](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L265-L306)).

---

## 2. Implemented Changes

### 2.1 Before vs. After Message Cloning & Routing (Mermaid)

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
    subgraph Before["Before DEP-2B (Shared Non-Cloned msg)"]
        direction LR
        B_WS["ws-listener-hw<br/>(/ws/hardware)"] --> B_GW["ws-in-gateway -> fn-decode-esp32<br/>(mutated msg.payload in place)"]
        B_WS --> B_AL["ws-in-alerts -> fn-eval-alerts<br/>(saw mutated msg.payload)"]
        B_WS --> B_EP["ws-in-epoch -> fn-buffer-epoch<br/>(saw mutated msg.payload)"]
    end
    subgraph After["After DEP-2B (Single Listener + Explicit Cloned Fan-Out)"]
        direction LR
        A_WS["ws-listener-hw -> ws-in-gateway"] --> A_DEC["fn-decode-esp32<br/>(returns fresh msg, 0 mutation)"]
        A_DEC --> A_SW["sw-gateway-route"]
        A_SW -->|telemetry| A_FA["fn-fanout-alerts<br/>(JSON deep clone)"]
        A_FA --> A_LA["link-out-alerts -> link-in-alerts -> fn-eval-alerts"]
        A_SW -->|samples| A_FE["fn-fanout-epoch<br/>(slice-cloned rows + _rateMeta)"]
        A_FE --> A_LE["link-out-epoch -> link-in-epoch -> fn-buffer-epoch"]
    end
```

### 2.2 Node-RED Alert & Fan-Out Changes (`node_red/flows.json`)
- **Non-mutating decoder (`fn-decode-esp32`):** Returns a brand-new `{ topic, url, headers, payload }` object rather than overwriting `msg.payload` on the incoming message ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)).
- **Explicit cloned fan-out (`fn-fanout-alerts` & `link-out-alerts` -> `link-in-alerts`):** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L812-L863) deep-clones `p.telemetry` via `JSON.parse(JSON.stringify(p.telemetry))` and sets `topic: "raw_telemetry"` and `deviceCode: p.deviceCode`.
- **Alert evaluation & severity split:** `fn-eval-alerts` ([L288-L306](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L288-L306)) handles both wrapped `{ deviceCode, telemetry }` and flat `{ ... }` objects (while rejecting binary Buffers, arrays, and malformed JSON), clones `flow.get("alertDebounce")`, and routes via `sw-alert-severity` ([L308-L337](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L308-L337)) to `http-post-alert-crit` and `http-post-alert-warn` (`senderr: false`).

### 2.3 Backend Alert Consistency (`server/src/modules/devices/devices.service.ts`)
- **`ingestTelemetry` ([L484-L493](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L484-L493)):** Aligned `LOW_BATTERY` severity (`vbatMv < 3350 ? 'CRITICAL' : 'WARNING'` when `0 < vbatMv < 3450`).
- **`ingestAlert` ([L584-L613](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L584-L613)):** Replaced direct `prisma.deviceAlert.create` with `createDebouncedAlert` ([L265-L306](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L265-L306)), enforcing a 30-second unacknowledged `deviceId + code` window (`ALERT_DEBOUNCE_WINDOW_MS = 30_000`, [L39](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L39)). Returns `{ ok: true, alert: null, deduplicated: true }` on duplicates and updates `hardwareDevice.status = 'ALERT'` only when `input.severity === 'CRITICAL'` ([L605-L610](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L605-L610)).

---

## 3. Tests Actually Executed

| Check | Exact Command / Context | Verified Assertions | Exit Code |
|---|---|---|---:|
| DEP-2B Unit Suite (`DEFECT-1` & `DEFECT-4`) | `npx vitest run --config vitest.dep2b.config.ts` ([test file](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L295-L462), [L716-L1038](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L716-L1038)) | `32/32` total passed: single `ws-in-gateway` topology reachability; `Object.freeze` & `Buffer` non-mutation; `3349` (`CRITICAL`), `3350`/`3449` (`WARNING`), `3450` (none); 30s debounce in Node-RED & `ingestAlert`; distinct code within 30s allowed; `WARNING` does not set `status='ALERT'` | `0` |
| DEP-1 Security Regression | `npx vitest run --config vitest.dep1.config.ts` | `16/16` passed | `0` |
| Workspace Typecheck & Build | `npm run typecheck` & `npm run build` | `server` + `client` clean | `0` |
| Live Node-RED Runtime (`node-red@5.0.12`) | Isolated Boot Run 1 against mocked Express endpoints | `5` telemetry messages received (`telemetryAllSecretMatch=true`), `3300 mV` `CRITICAL`, duplicate within 30s suppressed by Node-RED, `3400 mV` `WARNING`, `STROKE_ALERT` `CRITICAL`, `LEAD_OFF` `WARNING` | `0` |

---

## 4. Tests Not Executed

- **PostgreSQL-backed `ingestAlert` / `ingestTelemetry` tests:** Real Prisma queries against PostgreSQL (`prisma.deviceAlert.findFirst` / `create`, `prisma.$transaction`) were not executed (`PG_PROC=0`, `TCP_5432=False`).
- **Docker container alert pipeline test:** Not executed (`dockerAvailable=false`).

---

## 5. Known Limitations

- **String `STROKE_ALERT` Check in Node-RED:** `fn-eval-alerts` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L292)) checks `t.ai_state === "STROKE_ALERT"` (string), whereas numeric code `2` is not mapped in Node-RED unless converted upstream.
- **In-Memory Node-RED Debounce Map:** `flow.get("alertDebounce")` resets on Node-RED restart, though backend `createDebouncedAlert` in PostgreSQL provides durable 30s deduplication across Node-RED restarts.
- **Mocked Prisma in Unit Tests:** `DEFECT-4` unit tests in [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L724-L1008) spy on `prisma` rather than executing live SQL queries.

---

## 6. Remaining Blockers

- **PostgreSQL Offline:** Blocks end-to-end persistence and `deviceAlert` index/query verification under concurrent `telemetry` + `alert` bursts.
- **Docker Unavailable:** Blocks container-isolated testing of Node-RED -> Express alert delivery.
