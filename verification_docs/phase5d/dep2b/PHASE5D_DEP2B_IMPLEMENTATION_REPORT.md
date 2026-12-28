# Phase 5D-DEP-2B Implementation Report

**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Scope:** Node-RED v5 (`5.0.12`) IoT Visual Gateway Reliability & Backend Alert Alignment (`DEFECT-1` through `DEFECT-5`; `DEFECT-6` assessed & deferred to DEP-2C)  
**Repository:** `D:\Antigravity\Neurolink_V1.1`  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, zero commits/pushes; `117` modified/untracked working-tree entries)

---

## 1. Verified Facts

### 1.1 Baseline, Backup & File Integrity
Before applying DEP-2B modifications, a pre-change backup snapshot was captured in [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/backup_manifest.json#L1-L33). Protected baseline files remained untouched relative to the DEP-2B baseline:
- [node_red/package.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/package.json): SHA-256 `e86727f6965372f0514c9b2d006241644aac49e42349fec5659daa443cc70127` (unchanged vs. backup).
- [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts): SHA-256 `dc0a1046b4d265d0cdc0cc35dfb0178528fc4cb0d68826088d314d715fb7db26` (`git diff` clean).
- [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts): SHA-256 `8cd292a4212cac9c2c1aed9352d2a48aa6ab7ee6178eeadb60ac19105134f008` (DEP-1 modified vs. HEAD; untouched in DEP-2B).
- [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h): SHA-256 `252d1ac9a0224ec9e6b23ac330cc3d9dfc07aaaed271b994bf3fe2a3d7be7d27` (`git diff` clean).
- [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h): SHA-256 `9d5b7cd61a64f4f1ed78f8d29e6c3126e2a0a2a840a476eaf99bf272572d82a5` (`git diff` clean).
- [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) & [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json): `git diff` clean.
- State-store safety guard `F-001` in [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) remains intact (`STATE_STORE_BACKEND` unset, defaulting to `json`).

### 1.2 Flow Topology Metrics (`node_red/flows.json`)
Static inspection of [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1139) against the pre-DEP-2B backup ([backup flows.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/node_red/flows.json#L1-L500)) confirms:

| Metric | Pre-DEP-2B Backup | Current DEP-2B | Delta / Verification |
|---|---:|---:|---|
| Total Nodes | `45` | `62` | `+17` net nodes |
| Tabs | `4` | `4` | Unchanged (`Gateway`, `Alerts`, `qEEG Epoch`, `Simulator`) |
| `websocket-listener` | `1` | `1` | `ws-listener-hw` on `/ws/hardware` (NOT `/ws/esp32`) |
| `websocket in` | `3` | `1` | Consolidated to `ws-in-gateway` only |
| `http request` | `9` | `9` | `2` gateway + `2` alert + `2` epoch + `3` simulator; all `9` have `senderr: false` |
| `link out` / `link in` | `0` / `0` | `2` / `2` | `link-out-alerts`->`link-in-alerts`, `link-out-epoch`->`link-in-epoch` |
| `catch` nodes | `0` | `4` | One per tab (`catch-gateway`, `catch-alerts`, `catch-epoch`, `catch-sim`) |
| Contrib / Disabled / Dangling | `0` / `0` / `0` | `0` / `0` / `0` | 100% built-in core nodes, 0 disabled, 0 dangling wires |

### 1.3 Security & Runtime Baseline Verified Live on `node-red@5.0.12`
- Booting [run-isolated-nodered.mjs](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L120-L167) with `node-red@5.0.12` in an external temp directory started all flows cleanly (`missingNodesCount=0`, `flowErrorCount=0`, `adminUiDisabled=true`, root `/` returns `404`, bound strictly to `127.0.0.1:1880`).
- Zero hardcoded secret fallbacks or passwords exist in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L1-L166) or [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1139); production CORS is `isProd ? process.env.NODERED_CORS_ORIGIN || false : '*'`.
- With empty `NODERED_INGEST_SECRET`, `/gateway/status` and `/device/command` fail closed with HTTP `503` and emit `0` WebSocket frames.

---

## 2. Implemented Changes

### 2.1 Modified & Created Artifacts (with SHA-256)
1. [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1139) (`b198099480064cc0bbafe634c60c017d1cabf1068cf3fe645315c5ad193b0b15`):
   - **DEFECT-1**: Removed duplicate `ws-in-alerts` and `ws-in-epoch` listeners; refactored `fn-decode-esp32` ([L66-L84](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L84)) to return freshly allocated messages; wired `sw-gateway-route` ([L777-L810](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L777-L810)) to `fn-fanout-alerts` -> `link-out-alerts` -> `link-in-alerts` -> `fn-eval-alerts` and `fn-fanout-epoch` -> `link-out-epoch` -> `link-in-epoch` -> `fn-buffer-epoch`.
   - **DEFECT-2**: Added `computeEffectiveWsRate` in `fn-decode-esp32` and `fn-buffer-epoch` ([L460-L478](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L460-L478)) matching firmware decimation, rejecting invalid rates (`<125` or `>4000`) and resetting buffer on mid-stream rate changes.
   - **DEFECT-3**: Added HTTP status/envelope checks (`fn-http-status-check-gw`, `fn-http-status-check-alerts`, `fn-http-status-check`, `fn-http-status-check-epoch`, `fn-http-status-check-sim`) and per-tab `catch` -> `fn-catch-*` safe loggers with zero secret/payload leakage.
   - **DEFECT-5**: Upgraded `fn-decode-esp32` to a sliding-window 197B parser (`rxRemainder` capped at `197 * 20 = 3940` bytes) with finite Float32 checks (`Number.isFinite`) and cross-chunk frame reconstruction.
2. [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L63) (`9ee69758a0a105a1886d632e50967275f346316086445a55ebc912383e6ab1c8`): Added bounded `httpRequestTimeout: Math.min(Math.max(Number(process.env.NODERED_HTTP_TIMEOUT_MS || 5000) || 5000, 500), 30000)`.
3. [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L398-L613) (`62ad50136a6c68602ae58e44551858ead7f1189d28e4682e01c47242e4787685`): Aligned `LOW_BATTERY` severity in `ingestTelemetry` (`vbatMv < 3350 ? 'CRITICAL' : 'WARNING'`, `3350-3449` `WARNING`, `>=3450` none) and added `createDebouncedAlert` (30s `deviceId+code` unacked window) + `CRITICAL`-only `status='ALERT'` update in `ingestAlert`.
4. [run-isolated-nodered.mjs](file:///D:/Antigravity/Neurolink_V1.1/node_red/scripts/run-isolated-nodered.mjs#L1-L252) (`03036798c13ae7c5a4d947f4ca422547dd4eb2ce883f4ec6c48a17e87f97adee`): Added isolated runtime launcher (`--mode start|health|stop-note`) outside repo root.
5. [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) (`28528bed58deae240b22f754483a62a3c613318410568180ff834ce8d9063fc8`): Added non-root `node:22-alpine` image definition pinned to `node-red@5.0.12`.
6. [node_red/README.md](file:///D:/Antigravity/Neurolink_V1.1/node_red/README.md#L1-L79) (`120c70078fea0cbac329a0f115446a970947b4b018b79ff84834d53ebfbf9f3e`): Updated architecture, env vars, and launcher instructions.
7. [vitest.dep2b.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2b.config.ts#L1-L17) (`f3e645fc332709a916e151ae7cd1c7c693c44be308006c07209856fb78a67ece`) & [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1-L1287) (`47db1fc431442d9e628e525a2a699e9d4d6007b3098931674ceb68bab46e4a51`): Added 32-case unit regression suite covering DEFECT-1..5 and DEP-1 security invariants.

### 2.2 Fixed Flow Topology (Mermaid)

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
    WS["ws-in-gateway<br/>(/ws/hardware)"] --> DEC["fn-decode-esp32<br/>(197B + JSON, Zero Mutation)"]
    DEC --> SW["sw-gateway-route<br/>(telemetry vs samples)"]
    SW -->|telemetry| HPT["http-post-telemetry<br/>-> fn-http-status-check-gw"]
    SW -->|telemetry| FAA["fn-fanout-alerts<br/>-> link-out-alerts"]
    SW -->|samples| HPS["http-post-samples<br/>-> fn-http-status-check-gw"]
    SW -->|samples| FAE["fn-fanout-epoch<br/>-> link-out-epoch"]
    FAA --> LIA["link-in-alerts -> fn-eval-alerts<br/>-> sw-alert-severity -> HTTP Alerts"]
    FAE --> LIE["link-in-epoch -> fn-buffer-epoch<br/>-> analyze-csv -> fn-wrap-epoch -> ingest/epoch"]
```

### 2.3 Explicit Assessment & Deferral of `DEFECT-6` (Deferred to DEP-2C)
`DEFECT-6` covers bidirectional WebSocket command acknowledgment, Ping/Pong TTL offline detection, and targeted `_session` device routing. **It was assessed and explicitly DEFERRED — NOT implemented in DEP-2B**:
- **Gap 1 (Unacknowledged Broadcast Commands):** In [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L185-L216), `fn-build-cmd` emits `{ payload: command }` without `msg._session`, so `ws-out-cmd` broadcasts to all clients attached to `ws-listener-hw`, and `fn-build-cmd` returns HTTP `200 { ok: true, forwarded: true }` immediately without waiting for a device ACK.
- **Gap 2 (No Ping/TTL Offline Detection):** Neither [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) nor [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) implements periodic WS ping/pong tracking or last-seen TTL expiry to transition silent devices offline; meanwhile [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L853-L917) delegates to `sendCommandToWsDevice` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L108-L130)) first and falls back to Node-RED HTTP `/device/command`.
- **Why Deferred to DEP-2C:** Implementing `_session` routing and stateful command-correlation ACKs requires pairing device registration handshakes (`deviceCode` -> `msg._session.id` map) with firmware/protocol ACK semantics and multi-device soak testing, which are outside DEP-2B's single-gateway stabilization scope.

---

## 3. Tests Actually Executed

| Suite / Check | Exact Command / Runner | Result & Count | Exit Code |
|---|---|---|---:|
| Workspace Typecheck | `npm run typecheck` (`server` + `client`) | Pass | `0` |
| Workspace Build | `npm run build` (`server` + `client`) | Pass | `0` |
| DEP-1 Security Unit Suite | `npx vitest run --config vitest.dep1.config.ts` | `16/16` passed | `0` |
| DEP-2B Reliability Unit Suite | `npx vitest run --config vitest.dep2b.config.ts` | `32/32` passed | `0` |
| Launcher Syntax Check | `node --check node_red/scripts/run-isolated-nodered.mjs` | Pass | `0` |
| Launcher CLI Checks | `--help` (`0`), invalid `--mode` (`1`), missing secret `start`/`health` (`1`), `stop-note` (`0`) | Pass | `0` / `1` expected |
| Live Node-RED Runtime (`node-red@5.0.12`) | Isolated Boot Run 1 (valid secret) + Boot Run 2 (empty secret) against mocked Express HTTP | All DEFECT-1,2,3,5 & DEP-1 live checks passed | `0` |

Note on CI wiring: [vitest.dep2b.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2b.config.ts#L1-L17) is not directly referenced in `server/package.json` or `ci-quality-gates.yml`, though `server/vitest.config.ts` includes `tests/**/*.test.ts` (which executes with PG `globalSetup`).

---

## 4. Tests Not Executed

1. **Docker Build & Container Runtime Test:** [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35) was NOT built or runtime-tested (`dockerAvailable=false`).
2. **PostgreSQL-Backed Backend Integration Tests:** Full `npm test -w server` and live Prisma persistence tests against PostgreSQL were NOT run (PostgreSQL stopped: `PG_PROC=0`, `TCP_5432=False`, `POSTMASTER_PID=false`).
3. **Physical ESP32-ADS1299 Hardware Soak:** End-to-end Wi-Fi WS streaming from physical ESP32 hardware was NOT run in this gate.

---

## 5. Known Limitations

- **Whitespace `deviceCode` Fallback in `fn-build-cmd`:** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L189) preserves the DEP-1 fallback to `NL-HOLTER-01` (HTTP `200`) when `body.deviceCode` is empty/whitespace rather than returning `400`.
- **String-Only `STROKE_ALERT` Trigger:** `fn-eval-alerts` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L292)) triggers `STROKE_ALERT` strictly on `t.ai_state === "STROKE_ALERT"` (string), not numeric enum `2`.
- **`DEFECT-4` Mocked Prisma Scope:** Backend unit assertions in [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L716-L1038) spy on `prisma.*` methods in memory rather than exercising real SQL transactions.

---

## 6. Remaining Blockers

- **Docker Engine Unavailable:** Blocks container image build, `chmod 0444` permission check, and `HEALTHCHECK` verification for [Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L1-L35).
- **PostgreSQL Service Offline:** Blocks live DB-backed integration verification of `ingestTelemetry`, `ingestAlert`, and `ingestEpoch` under concurrent load.
- **DEP-2C Scope Deferred (`DEFECT-6`):** Multi-device `_session` targeting, WS command ACKs, and heartbeat TTL offline detection remain open for DEP-2C.
