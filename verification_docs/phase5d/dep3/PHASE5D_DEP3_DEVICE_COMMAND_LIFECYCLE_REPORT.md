# Phase 5D-DEP-3 Device Command Lifecycle Report

**Project:** NeuroLink (`D:\Antigravity\Neurolink_V1.1`)  
**Phase:** `5D-DEP-3` (End-to-End Command State Machine & Safety Separation)  
**Final Gate:** `APPROVED WITH RESTRICTIONS`  

---

## 1. Five-State Command Lifecycle (`PENDING | SENT | ACKNOWLEDGED | FAILED | TIMEOUT`)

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
stateDiagram-v2
    [*] --> PENDING : sendDeviceCommand() [cmd-<boot>-<uuid>]
    PENDING --> SENT : WS_DIRECT or NODERED_HTTP dispatch ok
    PENDING --> FAILED : dispatch error [DISPATCH_FAILED / DEVICE_OFFLINE]
    SENT --> ACKNOWLEDGED : device ACK accepted [updates sdRecording if REC_START/REC_STOP]
    SENT --> FAILED : NACK [DEVICE_NACK] or disconnect [DEVICE_DISCONNECTED] or restart 404 [COMMAND_LOST_AFTER_RESTART]
    SENT --> TIMEOUT : timeout timer / sweepTimeouts [COMMAND_TIMEOUT / TIMEOUT]
    ACKNOWLEDGED --> [*]
    FAILED --> [*]
    TIMEOUT --> [*]
```

Verified sources: [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L17-L23), [L179-L385](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L179-L385), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1590-L1693), [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L319-L532).

---

## 2. Authoritative `sdRecording` State (ACK-Gated Only)

Neither the server nor the client flips `sdRecording` optimistically when a command is queued (`PENDING`) or dispatched (`SENT`):

1. **Server Gate ([`onCommandAckAccepted`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1299-L1320)):** Updates `prisma.hardwareDevice.sdRecording` to `record.command === 'REC_START'` **only** when `record.status === 'ACKNOWLEDGED'` and `record.command` is `REC_START` or `REC_STOP`, then emits `device:command` to the owner.
2. **Client Gate ([`resolveConfirmedSdRecording`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L342-L353)):** Returns `currentSdRecording` unchanged unless `commandState.status === 'ACKNOWLEDGED'` (then `REC_START -> true`, `REC_STOP -> false`).
3. **Live E2E Evidence (`s5_commandAckLifecycle`):** `preAckSdStillOff: true` while `REC_START` was in `SENT`, transitioning to `postAckSdActive: true` only after `postAckStatus: "ACKNOWLEDGED"`.

---

## 3. Terminal Error Codes, Zero Auto-Replay & Express Restart Handling

### 3.1 Terminal Code Catalog

| Error / Reject Code | Layer | Trigger Condition | Client Message Mapping |
| :--- | :--- | :--- | :--- |
| `DEVICE_DISCONNECTED` | WS / Heartbeat | Active WS closed (`unregisterClient`, `closeAllHardwareWsConnections`) or Node-RED `WS_CLOSED` heartbeat while command `PENDING`/`SENT`. | [hardwareUtils.ts#L292](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L292) |
| `COMMAND_LOST_AFTER_RESTART` | Express REST Poll | `GET /api/devices/:id/commands/:commandId` receives a boot-tagged `cmd-<bootTag>-<uuid>` whose `<bootTag>` differs from current `EXPRESS_BOOT_TAG` (`404`). | [devices.service.ts#L1578-L1584](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1578-L1584), [hardwareUtils.ts#L294-L295](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L294-L295) |
| `UNKNOWN_OR_LOST_AFTER_RESTART` | Server ACK Tracker | Late `applyAck()` arrives for an unrecognized `commandId` matching a previous `EXPRESS_BOOT_TAG`. | [device-protocol.ts#L276-L278](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L276-L278), [hardwareUtils.ts#L296-L297](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L296-L297) |
| `DEVICE_OFFLINE` / `DISPATCH_FAILED` | Dispatch / Sweep | Both `WS_DIRECT` and Node-RED HTTP fallback fail, or WS heartbeat TTL expires (`runWsTtlSweep`). | [hardware.ws.ts#L305](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L305), [devices.service.ts#L1678-L1692](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1678-L1692) |
| `TIMEOUT` / `COMMAND_TIMEOUT` | Server Timer / Poll | Device fails to ACK before `expiresAt` or client `pollCommandStatusUntilSettled` exceeds `COMMAND_MAX_POLLS` (`15 × 1000 ms`). | [device-protocol.ts#L377-L382](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L377-L382), [hardwareUtils.ts#L520-L531](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L520-L531) |
| `DEVICE_NACK` / `DEVICE_IDENTITY_MISMATCH` | WS / Ingest ACK | Device responds `FAILED`/`ERROR`/`NACK`, or `deviceCode` does not match `record.deviceCode`. | [device-protocol.ts#L282-L327](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L282-L327) |

### 3.2 Zero Auto-Replay & Cross-Button Lock
- **Zero Auto-Replay:** Mutating commands (`MKR`, `REC_START`, `REC_STOP`) are outside `IDEMPOTENT_COMMANDS` (`STATUS`, `PING`, `HEARTBEAT`, `LED_ON`, `LED_OFF`, `INFO`), so `CommandTracker` assigns `maxRetries = 0` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L8-L15), [L185-L188](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L185-L188)). On client polling, any `404` or `COMMAND_LOST_AFTER_RESTART` / `UNKNOWN_OR_LOST_AFTER_RESTART` immediately resolves to `FAILED` without re-sending ([hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L492-L516)).
- **Cross-Button In-Flight Lock:** [`HardwareDevicePanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1157-L1158) computes `isCommandInFlight = commandMutation.isPending || isCommandInFlightState(activeCommandState)` and disables all three command buttons (`MKR`, `REC_START`, `REC_STOP`) concurrently ([L2277-L2318](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2277-L2318)) until a terminal state (`ACKNOWLEDGED | FAILED | TIMEOUT`) settles.

---

## 4. Simulator vs. Real Device & Provenance Separation

| Dimension | Built-in Simulator (`SIMULATOR`) | Real Hardware (`WS_DIRECT` / `NODERED_HTTP`) |
| :--- | :--- | :--- |
| **Backend Trigger** | `POST /api/devices/:id/simulate` (`simulateDeviceBurst`) tags samples and telemetry with `source: 'SIMULATOR'` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1755-L1848)). | `WS /ws/hardware` (`WS_DIRECT`) or `/api/devices/ingest/*` (`NODERED_HTTP` / `DEVICE_HTTP`). |
| **UI Banner & Isolation** | Persistent amber banner (`DỮ LIỆU MÔ PHỎNG / SIMULATOR · Không phải dữ liệu thiết bị thật`) stays visible even when `isConnected` is true ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1484-L1503)). | `isRealHardwareStreaming` disables demo start and blocks synthetic interval waveform injection ([L1336-L1382](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1336-L1382)). |
| **Local Session Capture Provenance** | `captureRecordingSession` uses TypeScript DSP fallback and explicitly sets `provenance: 'TS_DSP_FALLBACK'`, `degraded: true`, `engineSource: 'ts_dsp_fallback'` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1903-L1941)). | `ingestEpoch` preserves `PYTHON_QEEG` (`python_qeeg_service`, `degraded: false`) when provided and rejects `provenance=ERROR` with `422 QEEG_ERROR_RESULT_REJECTED` ([L894-L907](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L894-L907)). |
