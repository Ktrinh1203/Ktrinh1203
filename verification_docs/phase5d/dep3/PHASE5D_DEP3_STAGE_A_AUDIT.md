# Phase 5D-DEP-3 — Stage A Read-Only Audit & Backup Plan

> **Audit Scope:** Frontend Web Hardware Integration & Real-Time Device UX (`client/` + Web-Facing Backend Contracts)
> **Mode:** Strictly Read-Only Audit (Zero source edits, zero backups created, zero PostgreSQL/runtime services started)
> **Audit Date (UTC):** `2026-12-27`
> **Artifacts Grounded:** `dep3_stage_a_frontend.json` & `dep3_stage_a_backend.json` + direct repository inspection

---

## 1. Header & Baseline Status

| Baseline Check | Verified State | Evidence / Anchor |
| :--- | :--- | :--- |
| **Git Branch & HEAD** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | `git diff --cached --stat` empty (`diffCachedStatEmpty=true`); `git status --short` count = `132` |
| **DEP-2D.1 SHA-256 Manifest** | `27/27` intact (`HASH_MISMATCHES=0`) | [PHASE5D_DEP2D1_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d1/PHASE5D_DEP2D1_CHANGE_MANIFEST.json#L1-L30) (modified `18/18`, backed-up unmodified `3/3`, created `2/2`, protected baselines `4/4`) |
| **F-001 Guard** | Intact (`postgres` opt-in + prod block + `DATABASE_URL` check) | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) |
| **Runtime Processes & Ports** | `PG_PROC=0`, `LISTEN_COUNT=0` (checked `1880, 4000, 8001, 5432`) | `postmaster.pid=False`; `STATE_STORE_BACKEND` unset |
| **Playwright & Browsers** | Playwright `1.64.1` (`^1.64.1` in root) + system Chrome & Edge available | `playwright-cli` absent in PATH; `ms-playwright=False`; system `chrome.exe` & `msedge.exe` present |
| **Client Test Runner** | **NONE** in `client/package.json` | [package.json](file:///D:/Antigravity/Neurolink_V1.1/client/package.json#L6-L11) (`dev`, `build`, `preview`, `typecheck` only; zero test libraries or test files) |

---

## 2. Architecture Diagram (Actual Current vs Target Stage C)

The diagram below contrasts the actual current browser-to-backend topology against the hardened Stage C target architecture.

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
  subgraph CUR["Actual Current Flow (Gaps in C1-C6)"]
    direction LR
    C_UI["Browser UI (HardwareDevicePanel.tsx)"]
    C_API["Relative /api + Hardcoded :4000 and :1880"]
    C_SSE["EventSource /api/realtime/stream (4 events only)"]
    C_NR["Exposed Node-RED UI Link (:1880)"]
    C_EXP["Express Backend (:4000) + Device-Only /ws/hardware"]
    C_UI --> C_API --> C_EXP
    C_UI --> C_SSE --> C_EXP
    C_UI -.-> C_NR
  end

  subgraph TGT["Target Stage C Flow (Hardened Web Client)"]
    direction LR
    T_UI["Browser UI (General Teal / Pro Navy-Slate)"]
    T_CFG["Centralized config.ts (VITE_API_BASE_URL)"]
    T_SSE["Authenticated 6-State SSE (Backoff, Jitter, 6 Events)"]
    T_EXP["Express /api/* + /api/realtime/stream (Cookie + CSRF)"]
    T_DEV["ESP32 and Node-RED (/ws/hardware and /ingest, Backend-Auth)"]
    T_UI --> T_CFG --> T_EXP
    T_UI --> T_SSE --> T_EXP
    T_DEV --> T_EXP
  end
```

---

## 3. Existing Functionality Inventory

### 3.1 `HardwareDevicePanel.tsx` & EEG Tab Integration
- **Consumer:** Mounted inside Tab 3 (`activeTab === 'device'`) of [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L22) and rendered at [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L1073-L1076).
- **Current Capabilities in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L546-L1919):**
  - **Device CRUD & One-Time Key Banner:** Create (`POST /api/devices`), select, and delete (`DELETE /api/devices/:id`) devices; displays one-time `apiKey` and `wifiSetCommand` in React state only at [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L731-L753) and [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1057-L1117).
  - **60fps Ring-Buffer Canvas Oscilloscope:** Uses `Float32Array[]` (`RING_CAPACITY = 1000`, `CHANNEL_NAMES` = 8 channels `F3, F4, C3, C4, O1, O2, T3, T4`) with `ResizeObserver` and `requestAnimationFrame` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L42-L54)) plus scale selector (`auto`, `±50`, `±100`, `±200 µV`) and pause/resume ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1479-L1530)).
  - **Lead-Off & Edge AI Strip:** Computes electrode contact from `lastLeadOffMask` / `latestLog.loffMask` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L903-L908), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1532-L1576)) and shows `DAR` / `BSI` or general-user stability hints ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1581-L1596)).
  - **Remote Commands & Capture:** Dispatches `MKR`, `REC_START`, `REC_STOP` via `devicesApi.sendCommand` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L786-L808), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1599-L1644)) and captures buffered samples to `/sessions/capture` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L881-L890)).
  - **Alerts & Recorded Sessions:** Displays global `alerts` (with `ackAlert`) and `sessions` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1660-L1832)), plus collapsible Technical / Node-RED Center ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1836-L1919)).

### 3.2 API Client, Endpoints, Realtime Hook & Vite Proxy
- **HTTP Client ([client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L24-L105)):** Uses `fetch` with `credentials: 'include'`, `X-CSRF-Token` held in module-level memory (`setCsrfToken`), `30_000 ms` timeout via `AbortController`, and relative `buildUrl` (`new URL('/api' + path, window.location.origin)` at [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L38-L46)).
- **Endpoints ([endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L804-L870)):** Exposes `devicesApi.list`, `create`, `update`, `remove`, `getTelemetry`, `sendCommand`, `simulate`, `ackAlert`, `captureSession`. Direct href helpers `exportPdfSummaryUrl` ([endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L577-L578)) and `neuralDbApi.exportUrl` ([endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L659-L668)), plus [AdminPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx#L315-L320), also hardcode relative `/api/...`.
- **Realtime Hook ([useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L33-L104)):** Opens `new EventSource('/api/realtime/stream', { withCredentials: true })`, listens to `device:waveform`, `device:telemetry`, `device:alert`, `device:session` (re-broadcasting on `window` via `CustomEvent(DEVICE_REALTIME_EVENT_NAME)` and invalidating `['devices']` for non-waveform events).
- **Vite Dev Proxy ([vite.config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/vite.config.ts#L53-L57)):** Proxies `/api`, `/uploads`, and `/ws/hardware` (`ws: true`) to `http://127.0.0.1:4000` with `changeOrigin: false` so cookies stay first-party on port `5173`.

### 3.3 qEEG Provenance Comparison Across EEG Panels
- **`QeegStudioPanel.tsx`:** Explicitly displays `engineSource` (`TypeScript Fallback` amber badge vs `Python qEEG Engine` emerald badge) with `featureSchemaVersion` tooltip at [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L3406-L3425), plus `dataIntegrity` truncation/NaN warnings and `droppedChannels` transparency at [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L3736-L3785).
- **`NeuralDatabasePanel.tsx`:** Parses `sample.engineSource` and `sample.featureSchemaVersion` into provenance badges (`Python v1`, `TS Fallback`, `Chưa rõ schema`) at [NeuralDatabasePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/NeuralDatabasePanel.tsx#L50-L80).
- **`HardwareDevicePanel.tsx`:** Completely omits provenance, `degraded`, `engineSource`, and `featureSchemaVersion` in `summarizeSessionQeeg` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L114-L176)) and the sessions table ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1759-L1829)).

### 3.4 Browser Storage Security Audit
- **`sessionStorage`:** `0` usages across `client/src/`.
- **`localStorage`:** Exactly `4` benign keys (zero tokens, zero device API keys, zero Node-RED secrets, zero PII):
  1. `nl_session_hint` (`'1'` boolean guest-check optimization) — [AuthContext.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L7-L31)
  2. `neurolink_mode` & `neurolink_mode_<userId>` (`'general' | 'professional'`) — [ModeContext.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/context/ModeContext.tsx#L217-L249)
  3. `neurolink_eeg_review_<caseId>` (local draft clinical review text/annotations) — [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L1993-L2031)
  4. `neurolink_landing_lang` (`'en' | 'vi'`) — [LandingPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx#L8-L212)

---

## 4. C1–C6 Audit & Gap Matrix

| Track | Status | Verified Findings & Exact Code Anchors |
| :--- | :--- | :--- |
| **C1: API & Env Config** | **FAIL** | 1. `VITE_API_BASE_URL` is absent from [vite-env.d.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/vite-env.d.ts#L1-L9) (only `VITE_STATIC_HOST`), [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L38-L46), [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L43), [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L577-L578), [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L667), and [AdminPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx#L316).<br>2. Hardcoded `:4000` in `wsFullUrl` and `wifiSetCli` at [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L897-L900).<br>3. Hardcoded `http://127.0.0.1:1880` fallback and exposed Node-RED Gateway UI link at [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594) and [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L898), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1882-L1901).<br>4. Hardcoded `'NL-HOLTER-01'` fallback when `selectedDevice` is null at [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L895). |
| **C2: Auth & Security** | **PASS WITH NOTES** | 1. Session uses `HttpOnly`, `sameSite=lax` cookie `pbl4_sid` (`credentials: 'include'`) + in-memory `X-CSRF-Token` ([client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L24-L27), [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L61), [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L79)).<br>2. Zero `x-nodered-secret` or `x-device-key` references in `client/`; `apiKey` exists only in one-time React state ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L737), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1094)).<br>3. **Cross-Origin Cookie Caveat:** Because `pbl4_sid` is `sameSite: 'lax'`, configuring `VITE_API_BASE_URL` to a different site/origin without a same-site proxy will fail cookie-authenticated `fetch` and `EventSource` requests. |
| **C3: Realtime / WS Lifecycle** | **CRITICAL ARCHITECTURE FINDING (PARTIAL)** | 1. **No user-authenticated browser WebSocket exists on backend:** `/ws/hardware` is strictly device-auth (`x-device-key` / `x-nodered-secret`). Browser realtime is **SSE** via [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30) (`GET /api/realtime/stream`, max 5 per user, `20s` heartbeat comment) + React Query polling (`15s` overview / `12s` telemetry at [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L585), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L617)).<br>2. Missing 6-state machine (`DISCONNECTED \| CONNECTING \| AUTHENTICATING \| CONNECTED \| RECONNECTING \| ERROR`) and UI connection badge.<br>3. [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L82-L85) relies solely on browser `EventSource` retry: zero custom exponential backoff + jitter, zero `401`/stale-session probe & recovery, and ignores `device:command` and `device:heartbeat` events.<br>4. **Wildcard Waveform Bleed:** [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L703) accepts `(!payload.deviceId && !payload.deviceCode)`, allowing untagged waveform events to paint onto any selected device. Unmount cleanup is intact ([useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L92-L102), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L713-L716)). |
| **C4: Status, Telemetry & qEEG Provenance** | **FAIL** | 1. Missing `lastSeenAt` display & stale telemetry indicator (`lastSeenAt` typed at [types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L961) but unused).<br>2. Missing `sdRecording` / `latestLog.sdRec` indicator ([types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L969), [types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L985)), missing `deviceCode` badge in header ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1134-L1173)), and header shows nominal `sampleRateSps` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1160)) rather than `actualSps`.<br>3. **Channel Count Drift:** `CHANNEL_NAMES` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L42)) defines `8` channels and the canvas renders `8` lanes, yet UI copy says `"6 kênh"` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L444), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1259), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1464)) and electrode grid uses `grid-cols-3 sm:grid-cols-6` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1548)).<br>4. **Demo vs Real Data Blur:** `handleStartDemo` ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L974-L986)) calls `devicesApi.simulate()` against a real DB device while simultaneously running a local `Math.sin` generator ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L943-L972)); telemetry defaults mix simulated values ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L910-L940)); and `statusMeta` hides the Demo badge whenever `isConnected` is true ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1021-L1027)).<br>5. Missing `provenance` / `degraded` / `engineSource` / `featureSchemaVersion` in `summarizeSessionQeeg` and sessions table ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L114-L176), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1759-L1829)). |
| **C5: Recording & Command Lifecycle** | **FAIL** | 1. [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L840-L844) types `sendCommand` return as `{ dispatched, via, command }`, dropping `commandId`, `status`, `expiresAt`, `ackRequired`, `idempotent`, `deviceCode`, `ok` actually returned by [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L209-L220).<br>2. Missing 5-state command tracking (`PENDING \| SENT \| ACKNOWLEDGED \| FAILED \| TIMEOUT`) via `device:command` SSE and `GET /api/devices/:id/commands/:commandId` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L196-L207)), including `DEVICE_DISCONNECTED`, `COMMAND_LOST_AFTER_RESTART`, and `UNKNOWN_OR_LOST_AFTER_RESTART` handling.<br>3. `sdRecording` is not synchronized with `REC_START` / `REC_STOP` state or button transitions.<br>4. **Incomplete Concurrency Guard:** Command buttons ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1606), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1619), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1633)) only check `disabled={!selectedDevice}` — not `commandMutation.isPending` or active in-flight command — allowing concurrent `REC_START` / `REC_STOP` / `MKR` clicks. |
| **C6: UI/UX & Error States** | **PARTIAL** | 1. [index.css](file:///D:/Antigravity/Neurolink_V1.1/client/src/index.css#L49-L67) uses Emerald/Mint light tokens for both `general` (`#f5faf7`) and `professional` (`#f2f7f4`), with no navy/slate visual distinction in `HardwareDevicePanel.tsx`.<br>2. `overviewQuery.isError` and `telemetryQuery.isError` are unhandled: when `GET /api/devices` fails, the component silently renders the plug-and-play card ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1249-L1289)).<br>3. When saved devices exist but are `OFFLINE` (`!isWorkspaceOpen`), alerts, saved sessions, and device status remain hidden behind the plug-and-play card unless Demo is started. |

---

## 5. Backend Contract Gaps (`GAP-01` through `GAP-07`)

All user-facing device routes in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L157-L267) are protected by `requireAuth`, `assertDeviceOwnership`, Zod validation, and CSRF checks. Seven contract gaps exist between backend emissions/endpoints and target Stage C expectations:

| Gap ID | Severity | Contract Gap | Impact | Frontend-Only Workaround Possible? |
| :--- | :--- | :--- | :--- | :--- |
| **GAP-01** | **HIGH** | No `POST /api/devices/:id/rotate-key` endpoint exists in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L159-L267). | Users cannot rotate a compromised device API key from the UI. | **No.** Key rotation requires backend hashing & persistence; must be omitted/deferred unless backend addition is approved. |
| **GAP-02** | **MEDIUM** | No `device:status` SSE event exists; `device:heartbeat` is emitted only on Node-RED HTTP `/ingest/heartbeat`, not on `hardware.ws.ts` `WS_DIRECT` connect, disconnect, or TTL timeout. | SSE alone does not push immediate `WS_DIRECT` online/offline state transitions to the browser. | **Partial.** Client can combine `device:telemetry` + `device:heartbeat` SSE listeners with `GET /api/devices` polling (`15s`) and a client-side `lastSeenAt` stale timer, though instant WS disconnect push requires backend emission. |
| **GAP-03** | **MEDIUM** | `SerializedHardwareDevice` on `GET /api/devices` returns configured `sampleRateSps` only; `actualSps` lives on `DeviceTelemetryLog`, and qEEG `provenance` lives on `session.qeegResultJson`. | Device overview card lacks `actualSps` until telemetry loads. | **Yes.** Derive effective rate from `latestLog?.actualSps` (from `telemetryQuery` or `device:telemetry` SSE) and session provenance from `session.qeegResultJson`. |
| **GAP-04** | **LOW** | `POST /api/devices/:id/command` response omits `sessionId` and `attempts` (present on `SerializedDeviceCommand`). | Initial POST response has summary fields only. | **Yes.** Hydrate full `SerializedDeviceCommand` from `device:command` SSE and `GET /api/devices/:id/commands/:commandId`. |
| **GAP-05** | **LOW** | No per-device `/api/devices/:id/alerts`, `/sessions`, or `/commands` list endpoints exist. | Lists are scoped globally (`alerts` take `30`, `sessions` take `20`) in `GET /api/devices`. | **Yes.** Filter `alerts` and `sessions` strictly by `selectedDevice.id` (removing the unfiltered fallback at `HardwareDevicePanel.tsx:998`) and track issued commands in client state + single-ID query. |
| **GAP-06** | **MEDIUM** | `POST /api/devices/:id/sessions/capture` (`captureRecordingSession`) calls `analyzeCsvTs` directly, setting `engineSource='ts_dsp_fallback'` without explicit `provenance` or `degraded` booleans. | Strict `session.qeegResultJson.provenance` checks evaluate to `undefined` on browser-captured sessions. | **Yes.** Derive defensively in client: `provenance ?? (engineSource === 'ts_dsp_fallback' ? 'TS_DSP_FALLBACK' : engineSource === 'python_qeeg_service' ? 'PYTHON_QEEG' : 'UNKNOWN')` and `degraded ?? (engineSource === 'ts_dsp_fallback')`. |
| **GAP-07** | **MEDIUM** | [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L7-L18) ignores `device:command` and `device:heartbeat`; [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L39) and SSE hardcode relative `/api`. | Command ACKs and heartbeats never reach UI; custom `VITE_API_BASE_URL` ignored. | **Yes (Pure Frontend).** Add `client/src/api/config.ts` and subscribe to all 6 `device:*` SSE event names. |

---

## 6. Stage B External Backup Plan (Exact Bytes & SHA-256)

Before any Stage C edit begins, all candidate modified files will be backed up externally to:
- **Target Directory:** `D:\Antigravity\Neurolink_V1.1_backups_dep3_<UTC>\` (e.g., `20261227T...Z`)
- **Access Lock & Provenance:** Locked via `icacls` read-only permissions + generated `backup_manifest.json` storing exact pre-edit SHA-256 and byte counts verified fresh on disk below:

| Candidate File | Planned Action | Current Bytes | Verified Lowercase SHA-256 |
| :--- | :--- | ---: | :--- |
| `client/src/api/config.ts` | **CREATE (NEW)** | `0` (absent) | `N/A` (new file) |
| [vite-env.d.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/vite-env.d.ts#L1-L9) | **MODIFY** | `162` | `b975f5a7c0aa2341d1e29fcf54fa5113e6339a6f4841c0d03a6663f870cff78a` |
| [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L1-L140) | **MODIFY** | `5094` | `c87ec029402fbec671e2664949997c26d731d36dae1ab1296e7d2f6559cff9eb` |
| [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L570-L870) | **MODIFY** | `30718` | `a023d98ea13a3b0beaf0811933926303d419ae80253594e34dea6e49372de436` |
| [types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L940-L1060) | **MODIFY** | `25735` | `c65f984641553c74723e03fcd56a4dfb5cb59d06fad25086bfa3e2bdebeca814` |
| [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L1-L104) | **MODIFY** | `3635` | `84d2af95bf26c3181d4e3e02035c3646b1b023f94114b89222fc1efef97648a5` |
| [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1-L1919) | **MODIFY** | `80722` | `6def13328e7e248c3698c4dee6ddb5ec70a47c43d90f5660daa62d4ecde971fd` |
| [package.json](file:///D:/Antigravity/Neurolink_V1.1/client/package.json#L1-L29) | **MODIFY (Optional)** | `698` | `2282d1543647c92fa6f71e1bcbf1a4e9acf342151125d0bfd28451acae138feb` |

*(Note: `client/package.json` is only modified if Vitest is added inside `client/`.)*

---

## 7. Proposed File-Level Change Plan & Acceptance Criteria (C1–C6, Stages D–F)

### 7.1 Minimal File-Level Plan (Zero Prisma / Migration / `F-001` / Breaking Backend Changes)
1. **`client/src/api/config.ts` (NEW) & `client/src/vite-env.d.ts`:**
   - Declare `VITE_API_BASE_URL?: string` in `ImportMetaEnv`.
   - Implement `getApiBaseUrl()` and `buildApiUrl(path, query)` (defaulting to relative `/api` when unset so Vite proxy/same-origin works seamlessly, and normalizing trailing slashes when `VITE_API_BASE_URL` is configured).
   - Provide `buildHardwareWsEndpoint(wsPath, deviceCode)` deriving host/port/protocol dynamically from `VITE_API_BASE_URL` or `window.location` without hardcoded `:4000`, `:1880`, or `'NL-HOLTER-01'`.
2. **`client/src/api/client.ts` & `client/src/api/endpoints.ts`:**
   - Route `buildUrl`, `qeegApi.exportPdfSummaryUrl`, and `neuralDbApi.exportUrl` through `buildApiUrl(...)`.
   - Update `devicesApi.sendCommand` return type to match the full backend response (`ok, dispatched, via, command, commandId, status, deviceCode, expiresAt, ackRequired, idempotent`) and add `devicesApi.getCommandStatus(id, commandId)` (`GET /api/devices/:id/commands/:commandId`).
3. **`client/src/api/types.ts`:**
   - Add `CommandLifecycleStatus` (`'PENDING' | 'SENT' | 'ACKNOWLEDGED' | 'FAILED' | 'TIMEOUT'`), `SerializedDeviceCommand`, `RealtimeConnectionState` (`'DISCONNECTED' | 'CONNECTING' | 'AUTHENTICATING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR'`), and expand `DeviceRealtimeEventDetail['type']` to include `'device:command'` and `'device:heartbeat'`.
   - Mark `DeviceGatewayInfo.nodeRedUrl` optional/internal so UI never depends on hardcoded `:1880`.
4. **`client/src/features/realtime/useRealtimeEvents.ts`:**
   - Replace passive `EventSource` wrapper with a managed 6-state SSE client (`DISCONNECTED | CONNECTING | AUTHENTICATING | CONNECTED | RECONNECTING | ERROR`), explicit `onopen`/`connected` transition, custom exponential backoff + jitter reconnect loop on error (closing native `EventSource` to prevent uncontrolled retry storms), and `401` / stale-session probe handling via `/api/auth/me` before reconnecting.
   - Subscribe to all 6 device events (`device:waveform`, `device:telemetry`, `device:alert`, `device:session`, `device:command`, `device:heartbeat`), emit realtime connection state changes, and preserve clean unmount teardown.
5. **`client/src/features/eeg/HardwareDevicePanel.tsx`:**
   - **C1/C2:** Remove `:4000`, `:1880`, `'NL-HOLTER-01'`, and the external Node-RED UI `<a href>` link (`:1882-1901`). Keep zero secrets in storage.
   - **C3:** Display realtime SSE connection state badge (`CONNECTED` / `RECONNECTING` / `ERROR`); enforce strict `deviceId`/`deviceCode` matching on `device:waveform` (drop untagged wildcard match at `:703`).
   - **C4:** Render `deviceCode`, `lastSeenAt`, stale-telemetry badge (when `lastSeenAt` exceeds threshold), `actualSps` vs nominal `sampleRateSps`, `sdRecording` / `latestLog.sdRec` badge, fix `"6 kênh"` copy and `grid-cols-6` to match `8` channels (`CH1–CH8`) or dynamic montage count, strictly separate Demo Simulator mode from real device mode (no `devicesApi.simulate` mixed into real telemetry state; explicit Demo banner even if device was previously online), and display qEEG `provenance` (`PYTHON_QEEG` vs `TS_DSP_FALLBACK` / `degraded`) + `featureSchemaVersion` in the sessions table.
   - **C5:** Track active command lifecycle (`PENDING -> SENT -> ACKNOWLEDGED | FAILED | TIMEOUT`) via `device:command` SSE + fallback `getCommandStatus` polling; handle `DEVICE_DISCONNECTED`, `COMMAND_LOST_AFTER_RESTART`, and `UNKNOWN_OR_LOST_AFTER_RESTART`; sync `sdRecording` state with `REC_START` / `REC_STOP`; disable all command buttons while `commandMutation.isPending` or a command is in-flight.
   - **C6:** Render explicit error cards with retry for `overviewQuery.isError` / `telemetryQuery.isError`; show saved devices, alerts (strictly scoped to `selectedDevice.id`), and recorded sessions even when devices are `OFFLINE`; differentiate General mode (soft teal/white) vs Professional mode (navy/slate clinical surfaces & typography) cleanly within `HardwareDevicePanel.tsx`.

### 7.2 Acceptance Criteria & Stages D–F Gate
- **C1–C6 Verification (Stage D):** TypeScript `tsc -b` + `vite build` pass with `0` errors; unit tests pass covering `config.ts`, 6-state SSE reconnect/backoff/jitter/`401` handling, command 5-state lifecycle & restart codes, waveform filtering, and provenance derivation.
- **Live E2E & Visual Inspection (Stage E):** Using `DEP-2D.1` isolated JSON-backed stack + system Chrome via Playwright `1.64.1` across Mobile (`375x812`), Tablet (`768x1024`), and Desktop (`1440x900`) viewports verifying General & Professional modes, SSE states, command lifecycle, error banners, and zero console/network errors (`PHYSICAL HARDWARE HIL: NOT PERFORMED` explicitly recorded).
- **Final Audit (Stage F):** Verification manifest with post-edit SHA-256 hashes, untouched backend/F-001 confirmation, and clean Git status review.

---

## 8. Scope Decisions Requiring User Approval Before Stage B/C

1. **Backend Scope (`GAP-01`, `GAP-02`, `GAP-06`):** Proceed **strictly frontend-only** (preserving 100% of existing backend routes/contracts, omitting API key rotation from UI, using defensive provenance derivation for `captureRecordingSession`, and combining `device:telemetry`/`device:heartbeat` SSE + `15s` polling for `WS_DIRECT` status), **OR** authorize minimal additive backend patches for `GAP-02` (`WS_DIRECT` `device:status` emit) and `GAP-06` (explicit `provenance`/`degraded` on `captureRecordingSession`)?
2. **Realtime Transport (`C3`):** Standardize on the existing **authenticated SSE (`GET /api/realtime/stream`)** upgraded with the 6-state lifecycle, backoff/jitter, and `401` handling, **OR** add a new user-authenticated browser WebSocket endpoint on the backend? *(Recommendation: Keep authenticated SSE to preserve existing backend contracts.)*
3. **Frontend Test Runner (`client/package.json`):** Add `vitest` (and optionally `@testing-library/react` / `jsdom`) as `devDependencies` inside `client/package.json` for Stage D unit tests, **OR** execute client unit tests via the root/server Vitest runner without modifying `client/package.json`?
4. **Stage B–E Execution Environment:** Confirm proceeding with Stage B external backup (`D:\Antigravity\Neurolink_V1.1_backups_dep3_<UTC>\`) -> Stage C implementation -> Stage D tests -> Stage E live Playwright E2E using the `DEP-2D.1` isolated stack (`STATE_STORE_BACKEND` unset / JSON store, zero PostgreSQL) + system Chrome (`chrome.exe`), explicitly noting `PHYSICAL HARDWARE HIL: NOT PERFORMED`.

---

> **STOP — Stage A Read-Only Audit Complete. Zero source files modified. Awaiting user approval before Stage B backup and Stage C implementation.**
