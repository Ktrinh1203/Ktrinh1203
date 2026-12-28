# Phase 5D-DEP-3 Frontend Integration Report

**Project:** NeuroLink (`D:\Antigravity\Neurolink_V1.1`)  
**Phase:** `5D-DEP-3` (Frontend & Realtime Hardware Integration + Visual Polish)  
**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits/pushes)  
**External Backup:** `D:\Antigravity\Neurolink_V1.1_backups_dep3_20261227T092218Z` (`icacls` exit `0`, `14/14` matched)  

---

## 1. Executive Summary

Phase `5D-DEP-3` integrates the NeuroLink React frontend (`client/`) with the hardened Express backend (`server/`) across contracts **C1–C6** without modifying Prisma schemas (`0` schema/migration changes), while keeping `F-001` intact and explicitly deferring `GAP-01` (`rotate-key`). After the 10-scenario live E2E run (`S1`–`S10`), a Rule 6 visual polish pass corrected 3 layout/labeling defects in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx) (`SHA-256: B439B5486813FD7DCE0605CC7AC3948D000F84DD6FFA254796C046B805C5A2D5`) and re-verified client tests (`12/12`), `typecheck` (`0`), `build` (`0`), `client/dist/` secret scan (`0` matches), and 3-viewport screenshots.

> **Verification Scope Restriction:** `PHYSICAL HARDWARE HIL: NOT PERFORMED` · `FIRMWARE COMPILATION: NOT PERFORMED` · `DOCKER BUILD: NOT PERFORMED` · `GAP-01 (rotate-key): EXPLICITLY DEFERRED`.

---

## 2. Frontend Integration Architecture (C1–C6)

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
    C1["C1: config.ts<br/>resolveApiBaseUrl / buildApiUrl"] --> REST["client.ts + endpoints.ts<br/>Cookie + X-CSRF-Token"]
    C1 --> SSE["C3: realtimeLifecycle.ts<br/>SSE /api/realtime/stream"]
    SSE --> BUS["useRealtimeEvents.ts<br/>Window CustomEvent + Query Invalidation"]
    BUS --> BIND["C3/C4: hardwareUtils.ts<br/>doesWaveformEventMatchDevice & validateTelemetryPayload"]
    REST --> PANEL["C2/C5/C6: HardwareDevicePanel.tsx<br/>Oscilloscope Ring Buffer + Command Lock + Dual Mode"]
    BIND --> PANEL
```

---

## 3. Contract-by-Contract Integration Matrix (C1–C6)

| Contract | Scope | Implemented Behavior & Guards | Verified Evidence |
| :--- | :--- | :--- | :--- |
| **C1** | Canonical API Base URL | `resolveApiBaseUrl`, `getApiBaseUrl`, `buildApiUrl` default to `/api`, strip trailing slashes, prevent `/api/api` doubling, and reject protocol-relative `//...` and unsafe schemes (`javascript:`, `ws:`, `wss:`, `ftp:`). | [config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/config.ts#L28-L113), [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L67) |
| **C2** | Auth, CSRF & Device Key Separation | Browser uses `credentials: 'include'` + `X-CSRF-Token` on mutations. One-time `apiKey` is held solely in React memory (`createdCred`) and auto-cleared on device switch or unmount. Provisioning previews use `<GATEWAY_HOST>` / `<DEVICE_CODE>` placeholders. `GAP-01` (`rotate-key`) explicitly noted as deferred. | [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L53-L73), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L807-L819), [L1535-L1598](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1535-L1598), [L2567-L2640](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2567-L2640) |
| **C3** | SSE Realtime & Strict Waveform Binding | Browser connects exclusively via SSE `/api/realtime/stream` (`0` browser `WebSocket` calls). `doesWaveformEventMatchDevice` rejects untagged frames lacking both `deviceId` and `deviceCode`. `OscilloscopeCanvas` renders 8 channels (`F3..T4`) via `Float32Array` ring buffer (`RING_CAPACITY = 1000`) and `requestAnimationFrame` without per-batch React re-renders. | [realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L161-L388), [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L174-L202), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L379-L651), [L913-L924](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L913-L924) |
| **C4** | Telemetry Validation, Provenance & Simulator Isolation | `validateTelemetryPayload` rejects `NaN`, `Infinity`, invalid CM08 `deviceCode`, and out-of-range battery/mask fields. `isTelemetryStale` flags `lastSeenAt` older than `30_000 ms`. `resolveQeegProvenanceMeta` separates `PYTHON_QEEG`, `TS_DSP_FALLBACK`, `DEGRADED`, `ERROR`, `UNKNOWN`. Persistent `DỮ LIỆU MÔ PHỎNG / SIMULATOR` banner never hides when connected; `isRealHardwareStreaming` blocks synthetic overwrite. | [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L49-L151), [L214-L289](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L214-L289), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1267-L1394), [L1484-L1503](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1484-L1503) |
| **C5** | Command Lifecycle & Authoritative SD State | Tracks `PENDING` → `SENT` → `ACKNOWLEDGED \| FAILED \| TIMEOUT`. `isCommandInFlight` locks `MKR`, `REC_START`, `REC_STOP` buttons concurrently. `resolveConfirmedSdRecording` flips `sdRecording` only after `ACKNOWLEDGED`. Bounded polling (`maxPolls = 15`, `intervalMs = 1000`) handles `COMMAND_LOST_AFTER_RESTART` cleanly with zero auto-replay. | [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L291-L532), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1076-L1158), [L2211-L2335](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2211-L2335) |
| **C6** | Dual-Mode Theme, Error Visibility & Offline Continuity | `ModeContext` (`isProfessional` vs General) styles clinical navy/slate vs friendly teal UI. Query/telemetry/corruption errors render visible `<Alert tone="error">` banners with retry controls. `Cảnh báo phần cứng` and `Phiên ghi đã lưu` cards remain visible when device status is `OFFLINE`. | [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L742-L772), [L1840-L1866](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1840-L1866), [L2339-L2534](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2339-L2534) |

---

## 4. Rule 6 Visual Polish Pass & Transparency Disclosure

> [!IMPORTANT]
> **Live E2E vs. Post-Polish Sequencing:** The 10-scenario live E2E suite (`S1`–`S10` in `dep3_stage_e_live.json`) executed against the **pre-polish** `HardwareDevicePanel.tsx`. Subsequent visual inspection of the captured browser screenshots identified 3 minor UI defects, which were patched in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx) (`SHA-256: B439B5486813FD7DCE0605CC7AC3948D000F84DD6FFA254796C046B805C5A2D5`) and re-verified.

### 4.1 Three Visual Defects Resolved

| Defect ID | Pre-Polish Issue Observed in Screenshots | Patch Applied in `HardwareDevicePanel.tsx` | Verified Source Lines |
| :--- | :--- | :--- | :--- |
| **UI-01** | Oscilloscope empty-state placeholder overlapped the left channel gutter (`F3..T4`), and the scale/filter legend clipped on narrower widths. | Constrained overlay bounds (`left-9 right-2 sm:left-12 px-2`) and converted the footer legend to `flex flex-wrap items-center gap-x-1.5 gap-y-0.5`. | [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L672-L694) |
| **UI-02** | `Phiên ghi đã lưu` table columns squeezed and wrapped awkwardly on narrow mobile/tablet viewports. | Wrapped table in `overflow-x-auto`, enforced `min-w-[560px] lg:min-w-full` (Pro) / `min-w-[520px] lg:min-w-full` (General), and added `min-w-[140px]` on title column and `whitespace-nowrap` on rate/duration cells. | [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2437-L2486) |
| **UI-03** | Misleading label mixing UI burst draw rate (`6 Hz · Thực tế (Live)`) with hardware ADC rate (`500 Hz (Thực tế)`). | Separated hardware ADC sampling pill (`{spsDisplay.value} Hz · {spsDisplay.kind}` using `actualSpsVal`) from UI render throughput pill (`{liveStats.sps} mẫu/s (UI)`). | [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1301-L1308), [L2086-L2102](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2086-L2102) |

### 4.2 Post-Polish Verification Evidence

1. **Client Unit Tests:** `npx vitest run` (`client/`) → `12/12` passed (`exitCode: 0`).
2. **Typecheck & Production Build:** `npm run typecheck` → `exitCode: 0`; `npm run build` → `exitCode: 0`.
3. **Production Bundle Secret Scan:** `client/dist/` (`31` `.js/.css/.html` files) → `0` matches across all sensitive patterns (`x-nodered-secret`, `x-device-key`, `new WebSocket`, internal hosts, etc.).
4. **3-Viewport Mock UI Screenshots (Zero Horizontal Overflow):**
   - Desktop (`1440px`): [dep3_polish_desktop_1440.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep3_polish_desktop_1440.png)
   - Tablet (`768px`): [dep3_polish_tablet_768.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep3_polish_tablet_768.png)
   - Mobile (`375px`): [dep3_polish_mobile_375.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep3_polish_mobile_375.png)
