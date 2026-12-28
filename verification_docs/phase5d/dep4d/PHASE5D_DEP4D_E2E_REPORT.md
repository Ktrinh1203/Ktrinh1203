# Phase 5D-DEP-4D: Software End-to-End Acceptance Report

> **Final Gate Verdict:** `APPROVED WITH RESTRICTIONS`  
> **Mandatory Explicit Status Flags:**
> - **`SOFTWARE_E2E = PASS`** *(verified across Scopes A–F)*
> - **`SIMULATOR = USED`** *(`tools/dep4c/hardware_simulator.mjs` + `eeg_replay.mjs`)*
> - **`PHYSICAL_HIL = NOT PERFORMED`**
> - **`FIRMWARE_BUILD = DEFERRED`**
> - **`PRODUCTION_READINESS = NOT APPROVED`**

---

## 1. Executive Summary & Live Runtime Topology

Phase **5D-DEP-4D** executed full-stack, multi-process software end-to-end (E2E) acceptance on `127.0.0.1` against an ephemeral, ACL-locked PostgreSQL `16.14` cluster, FastAPI qEEG service, compiled Express gateway, isolated Node-RED `5.0.12` broker, and static/SSE proxy served to headless Google Chrome via Playwright `1.64.1`.

- **Execution Window:** `2026-12-27T17:08:40.205Z` to `2026-12-27T17:12:16.355Z` (`216.15 s` total) — [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L2-L11)
- **Driver Script:** [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs)
- **Simulator & Replay Tooling:** [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs) and [eeg_replay.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs)
- **Provisioned Ephemeral Database:** `43` base tables across `9` deployed Prisma migrations in temporary cluster (`127.0.0.1:15432`, `0` repo schema/migration edits) — [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L13-L19)
- **Seeded Synthetic Identities & Devices:**
  - `SIM-DEP4D.A` (`id`: `51d7b1ac-04a9-47fc-805e-0af4e12f4c0f`, `2000 SPS` nominal / `500 Hz` effective decimated stream)
  - `SIM-DEP4D.B` (`id`: `07ede089-66bb-481c-9600-d4ae2ef42232`, `500 Hz` nominal)
  - Initial Node-RED `gatewayBootId`: `a1015884-9322-4926-8bec-cad560261f1b`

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
    SIM["Hardware Simulator + EEG Replay<br/>(SIM-DEP4D.A 2000 SPS, SIM-DEP4D.B 500 Hz)"]
    NR["Node-RED 5.0.12 Gateway<br/>127.0.0.1:11880<br/>(bootId + sessionSeq)"]
    EXP["Express API & WS Server<br/>127.0.0.1:14000<br/>(/ws/hardware, /api/*, SSE)"]
    PG[("PostgreSQL 16.14<br/>127.0.0.1:15432<br/>43 tables / 9 migrations")]
    QEEG["FastAPI qEEG Service<br/>127.0.0.1:18001<br/>(PYTHON_QEEG)"]
    WEB["Static + Zero-Buffer SSE Proxy<br/>127.0.0.1:15173"]
    CHROME["Headless Chrome + Playwright 1.64.1<br/>(1440 / 768 / 375 Viewports)"]

    SIM -->|"WS + 197B Frames + Heartbeat"| NR
    SIM -->|"Direct WS (:14000) & Replay HTTP"| EXP
    NR -->|"x-nodered-secret + Epoch Ingest"| EXP
    EXP -->|"Prisma Queries & Telemetry"| PG
    EXP -->|"x-qeeg-internal-token"| QEEG
    EXP -->|"SSE + REST"| WEB
    WEB -->|"HTTP + Cookie/CSRF + SSE"| CHROME
```

### Ephemeral Port Map & Timing Configuration

| Service Component | Ephemeral Bind | Role in DEP-4D Run | Source Reference |
| :--- | :--- | :--- | :--- |
| **PostgreSQL `16.14`** | `127.0.0.1:15432` | Isolated DB cluster (`43` tables, `9` migrations) | [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs#L14-L20) |
| **FastAPI qEEG** | `127.0.0.1:18001` | Python qEEG analysis (`PYTHON_QEEG`) | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) |
| **Express Server** | `127.0.0.1:14000` | API, SSE, direct WS, TTL (`6000 ms` offline, `2500 ms` cmd timeout) | [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs#L382-L402) |
| **Node-RED `5.0.12`** | `127.0.0.1:11880` | Hardware WS broker (`4000 ms` HB TTL, `2000 ms` sweep) | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) |
| **Static/SSE Proxy** | `127.0.0.1:15173` | Serves `client/dist` + unbuffered `/api` proxy for Chrome | [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs#L219-L286) |

---

## 2. Scope A — Device Lifecycle & Session Hygiene (`PASS`)

All Scope A assertions passed in [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L20-L29) against [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts) and [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts):

| Verification Case | Expected Contract | Measured Result (`dep4d_results.json`) | Status |
| :--- | :--- | :--- | :--- |
| **Query-Token WS Rejection (`?token=`)** | HTTP `401` upgrade rejection | `queryTokenStatus: 401` | **PASS** |
| **Invalid Device Credentials** | WS auth rejected (`401`) | `invalidAuthRejected: true` | **PASS** |
| **Graceful Disconnect & Reconnect** | `OFFLINE` on disconnect, clean reconnect | `gracefulDisconnectAndReconnect: true` | **PASS** |
| **Heartbeat Keeps Device Online** | Remains `ONLINE`/`STREAMING` over `4.5 s` | `heartbeatKeptOnlineStatus: "ONLINE"` | **PASS** |
| **Duplicate Session Replacement** | New WS replaces old (`4001`), stops reconnect loop | `duplicateSessionReplaced: true`, `tightLoopStoppedReason: "SESSION_REPLACED"` | **PASS** |
| **Stale Device Eviction (Silent `SIM-DEP4D.B`)** | Marked `OFFLINE` within TTL window (`<= 7500 ms`) | `staleEvictedMs: 6367` | **PASS** |

---

## 3. Scope B — Command Lifecycle & Idempotency (`PASS`)

All Scope B command state transitions passed via Node-RED (`NODERED_HTTP`) and direct WS (`WS_DIRECT`) in [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L30-L42):

| Verification Case | Expected Contract | Measured Result (`dep4d_results.json`) | Status |
| :--- | :--- | :--- | :--- |
| **`REC_START` Deferred Mutation** | Stays `SENT` & `sdRecording: false` until device ACK | `midPollStatus: "SENT"`, `ackedStatus: "ACKNOWLEDGED"` | **PASS** |
| **Duplicate ACK Idempotency** | Duplicate ACK rejected cleanly without mutation | `duplicateAckReason: "DUPLICATE_ACK"` | **PASS** |
| **Offline Command Dispatch (`SIM-DEP4D.B`)** | Immediate `FAILED` with `DISPATCH_FAILED` | `offlineDispatchErrorCode: "DISPATCH_FAILED"` | **PASS** |
| **Graceful Disconnect During In-Flight Command** | Transitions to `FAILED` (`DEVICE_DISCONNECTED`) | `gracefulDisconnectErrorCode: "DEVICE_DISCONNECTED"` | **PASS** |
| **Command Timeout + Late ACK Guard** | Expires to `TIMEOUT` (`2500 ms`), rejects late ACK | `timeoutStatus: "TIMEOUT"`, `lateAckReason: "LATE_ACK"`, `stayedTimeoutAfterLate: true` | **PASS** |
| **Session Replacement During Pending Command** | Marks `FAILED` (`SESSION_REPLACED`), `0` auto-replays | `sessionReplacedErrorCode: "SESSION_REPLACED"`, `autoReplayedCount: 0` | **PASS** |

---

## 4. Scope C — Telemetry, `197 B` Binary Framing, Replay & qEEG Provenance (`PASS`)

All Scope C checks passed in [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L43-L62):

| Sub-Scope | Verification Detail | Measured Result (`dep4d_results.json`) | Status |
| :--- | :--- | :--- | :--- |
| **C.1 (`CRIT-03` & `HIGH-10`)** | Preserves nominal `sampleRateSps=2000` alongside `actualSps=500`; stores `aiDar=250.5` (`> 100`) | `c1NominalSps: 2000`, `c1ActualSps: 500`, `c1HighDar: 250.5` | **PASS** |
| **C.2 (`eeg_replay.mjs`)** | Replays [ads1299_500hz_sample.csv](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/sample_data/ads1299_500hz_sample.csv) & parses [live_2ksps_short.csv](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/live_2ksps_short.csv) (`2000 -> 500 Hz` decimation `4`) | `c2_500hzProvenance: "PYTHON_QEEG"`, `c2_500hzDegraded: false`, `c2_2ksps: { nominal: 2000, decim: 4, effective: 500 }` | **PASS** |
| **C.3 (`197 B` Resync & `NaN` Guard)** | Sends junk prefix + split `[50, 170]` `197 B` frame, then `NaN`-injected frame to `SIM-DEP4D.B` | `c3ResyncCount: 1`, `c3NonFiniteFrameCount: 1` | **PASS** |
| **C.4 (qEEG Provenance & Fallback)** | FastAPI down (`QEEG_ALLOW_TS_FALLBACK=false`) -> `503 ERROR`; opt-in `true` -> `200 TS_DSP_FALLBACK` (`degraded: true`); restored -> `PYTHON_QEEG` | `c4OutageStatus: 503`, `c4OutageProvenance: "ERROR"`, `c4FallbackProvenance: "TS_DSP_FALLBACK"`, `c4FallbackDegraded: true`, `c4RestoredProvenance: "PYTHON_QEEG"` | **PASS** |

---

## 5. Automated Regression & `pytest` Environment Note

Per the DEP-4C/4D verification baseline (refer to [PHASE5D_DEP4C_TEST_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4c/PHASE5D_DEP4C_TEST_REPORT.md#L12-L31)), all TypeScript/Vitest suites (`client`, `dep1`, `dep2b`, `dep2c`, `dep2d1`, `dep3`, `dep4c`) and Python bridge `pytest` checks in [hardware/tests/](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_v3_studio_and_bridge.py) remain clean with zero DEP-4D source modifications.

> **Transparent Note on `pytest` Secret Fail-Closed Behavior (`22/24` vs `24/24`):**  
> In [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L88-L90) and `post_eeg_epoch` (`L276-L314`), `NODERED_INGEST_SECRET` is enforced fail-closed with zero hardcoded fallback (`"NODERED_INGEST_SECRET missing (fail-closed)"`).  
> - Running `pytest` in a clean shell **without** `NODERED_INGEST_SECRET` yields **`22/24`** (the two HTTP-epoch tests in [test_v3_studio_and_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_v3_studio_and_bridge.py#L375-L529) — `test_ws_server_handshake_binary_eeg_telemetry_and_http_post_e2e` and `test_http_forwarder_offline_resilience_and_retry` — fail closed as designed).  
> - Running `pytest` **with** an ephemeral `NODERED_INGEST_SECRET` yields **`24/24` (`100%`)**.

---

## 6. Scope F — Baseline Hygiene, Safety Guards & Cleanup Attestation (`PASS`)

All post-run hygiene and non-mutation invariants were verified after full runtime teardown:

| Control / Invariant | Verified Value | Reference |
| :--- | :--- | :--- |
| **Git Baseline & Staged Diff** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`, `git diff --cached` empty | Repo baseline |
| **Repo Source & Schema Mutations** | `0` source files modified in DEP-4D, `0` new repo Prisma migrations | Verification-only phase |
| **Hardware & Toolchain Safety** | `0` Arduino installs, `0` COM ports opened (`PHYSICAL_HIL = NOT PERFORMED`) | [PHASE5D_DEP4D_FINAL_GATE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4d/PHASE5D_DEP4D_FINAL_GATE.md) |
| **`F-001` State Store Guard** | Intact (`STATE_STORE_BACKEND` unset) | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) |
| **Protected State Files** | Unchanged: [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) & [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | Integrity preserved |
| **Log Secret Scan & Temp Cleanup** | `SECRET_LEAKS_IN_LOGS=0`, `TEMP_DIR_EXISTS=False` | [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L106-L109) |
| **Process & Port Teardown** | `LISTEN_COUNT=0`, `PG_PROC=0`, `node-red=0`, `uvicorn=0`, `postmaster.pid=False` | Ephemeral teardown verified |
