# Phase 5D-DEP-2B HTTP Reliability Report (`DEFECT-3`)

**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Focus:** Bounded `httpRequestTimeout`, `http request` Status & Payload Validation (`9` nodes, all `senderr: false`), and Per-Tab `catch` Safe Error Logging  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, zero commits/pushes)

---

## 1. Verified Facts

### 1.1 Inventory of `http request` Nodes (`9`, NOT `8`)
Static analysis of both the current [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L86-L758) and the pre-DEP-2B backup confirms there are **9 `http request` nodes** (not `8`), and **all 9 have `senderr: false`** (`senderrTrueCount: 0`, `senderrMissingCount: 0`):
1. Gateway Tab (`2`): `http-post-telemetry` ([L86-L108](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L86-L108)), `http-post-samples` ([L110-L132](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L110-L132)) -> `fn-http-status-check-gw`.
2. Alert Tab (`2`): `http-post-alert-crit` ([L339-L361](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L339-L361)), `http-post-alert-warn` ([L363-L385](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L363-L385)) -> `fn-http-status-check-alerts`.
3. qEEG Epoch Tab (`2`): `http-post-qeeg-csv` ([L480-L502](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L480-L502)) -> `fn-http-status-check` -> `fn-wrap-epoch` -> `http-post-ingest-epoch` ([L524-L546](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L524-L546)) -> `fn-http-status-check-epoch`.
4. Simulator Tab (`3`): `http-sim-telemetry` ([L688-L710](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L688-L710)), `http-sim-samples` ([L712-L734](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L712-L734)), `http-sim-alert` ([L736-L758](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L736-L758)) -> `fn-http-status-check-sim`.

### 1.2 Pre-DEP-2B Vulnerability
Before DEP-2B, all 9 `http request` nodes wired directly to `debug` nodes or `fn-wrap-epoch`, and [settings.js](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/node_red/settings.js) did not set `httpRequestTimeout`. Upstream HTTP `400`/`401`/`403`/`500` responses, HTML `200` error pages, or `{ error: "..." }` envelopes on `/api/qeeg/analyze-csv` flowed unchecked into `fn-wrap-epoch` and `/api/devices/ingest/epoch`.

---

## 2. Implemented Changes

### 2.1 Bounded `httpRequestTimeout` (`node_red/settings.js`)
- Added line `63` in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L63):
  `httpRequestTimeout: Math.min(Math.max(Number(process.env.NODERED_HTTP_TIMEOUT_MS || 5000) || 5000, 500), 30000)`
- Defaults to `5000` ms and clamps operator overrides strictly to `[500, 30000]` ms.

### 2.2 Uniform HTTP Status & Response Envelope Guards (`flows.json`)
All 9 `http request` nodes keep `senderr: false` (so HTTP status errors pass downstream on the message rather than throwing opaque exceptions) and terminate into 5 dedicated status guards (`fn-http-status-check-gw` [L878-L899](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L878-L899), `fn-http-status-check-alerts` [L948-L969](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L948-L969), `fn-http-status-check` [L1018-L1036](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1018-L1036), `fn-http-status-check-epoch` [L1038-L1056](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1038-L1056), `fn-http-status-check-sim` [L1089-L1107](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1089-L1107)), plus defense-in-depth inside `fn-wrap-epoch` ([L504-L522](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L522)):
- Drops `msg` and logs `node.error(...)` (path only, stripping query string & headers) if `msg.error` is set (`ETIMEDOUT`, `ECONNREFUSED`), if `typeof msg.statusCode !== "number"`, or if `statusCode < 200 || statusCode >= 300`.
- Drops `msg` if `msg.payload` is not a plain object (e.g., HTML string, `null`, `undefined`, number, array) or contains `typeof msg.payload.error === "string"`.

### 2.3 Per-Tab `catch` Nodes & Secret-Free Error Logging
Added 4 `catch` -> `fn-catch-*` pairs ([catch-gateway](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L901-L930), [catch-alerts](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L971-L1000), [catch-epoch](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1058-L1087), [catch-sim](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1109-L1138)) that log only `err.source.id`, `err.source.name`, and `err.message` truncated to 160 characters—never headers, secrets, or EEG payloads.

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
    REQ["9x http request<br/>(senderr: false, timeout 500..30000ms)"] --> CHK["fn-http-status-check-*<br/>(!msg.error && 2xx && valid JSON)"]
    CHK -->|Valid 2xx JSON| OK["Downstream Debug / fn-wrap-epoch"]
    CHK -->|4xx/5xx / HTML / ETIMEDOUT / ECONNREFUSED| DROP["node.error(path + code)<br/>Drop Message"]
    TAB["Any Node Exception"] --> CATCH["4x catch-* -> fn-catch-*<br/>(safe metadata log only)"]
```

---

## 3. Tests Actually Executed

| Check | Exact Command / Context | Verified Cases | Exit Code |
|---|---|---|---:|
| DEP-2B HTTP Guard Unit Tests (`DEFECT-3`) | `npx vitest run --config vitest.dep2b.config.ts` ([test file](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L636-L714)) | `httpRequestTimeout` in `(0, 30000]`; `fn-http-status-check` & `fn-wrap-epoch` allow `200` valid JSON object and reject `400`, `401`, `403`, `500`, `ECONNREFUSED`, `ETIMEDOUT`, HTML `200`, `null`, `undefined`, `12345`, `{ error }` | `0` |
| Live Node-RED Runtime (`node-red@5.0.12`) | Isolated Boot Run 1 against controlled fault-injection mock HTTP server | Process stayed alive and dropped all 8 failure modes (`http400`, `http401`, `http403`, `http500`, `malformedHtml200`, `errorJson200`, `timeout6500msVsDefault5000ms_etimedout`, `closedLocalPort_econnrefused`); log audit confirmed `containsSecret=false`, `containsCredSecret=false`, `containsRawCsvHeader=false` | `0` |
| DEP-1 + Typecheck + Build | `vitest.dep1.config.ts` (`16/16`), `npm run typecheck`, `npm run build` | All passed | `0` |

---

## 4. Tests Not Executed

- **Containerized Healthcheck & Loopback HTTP Failure Recovery:** [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L30-L31) `HEALTHCHECK` was not executed (`dockerAvailable=false`).
- **Live Express + PostgreSQL Upstream Backpressure Test:** Not executed (`PG_PROC=0`, `TCP_5432=False`).

---

## 5. Known Limitations

- **Drop-Without-Retry Policy:** Failed HTTP requests (`4xx`/`5xx`, `ETIMEDOUT`, `ECONNREFUSED`) are logged and dropped rather than queued to disk/DLQ; high-frequency sample bursts rely on SD-card recording on the ESP32 Holter rather than Node-RED disk buffering.
- **No Exponential Backoff Circuit Breaker:** Node-RED continues attempting outbound HTTP POSTs up to the bounded `httpRequestTimeout` (`5000` ms default) on each incoming frame when Express is down.

---

## 6. Remaining Blockers

- **Docker Unavailable:** Blocks verifying [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) `HEALTHCHECK` and `NODERED_HTTP_TIMEOUT_MS=5000` inside `node:22-alpine`.
- **PostgreSQL Offline:** Blocks testing HTTP reliability against real Express + Prisma latency spikes.
