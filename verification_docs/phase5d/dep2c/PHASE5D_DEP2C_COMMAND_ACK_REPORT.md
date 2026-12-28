# Phase 5D-DEP-2C Command & ACK Lifecycle Report

**Final Gate Status:** `APPROVED WITH RESTRICTIONS`
**Focus Area:** End-to-End Command Dispatch, State Machine (`CommandTracker`), Idempotent Retry Guard & Device ACK Relay
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `statusShortCount=126` pre-docs)

---

## 1. Command State Machine (`CommandTracker`)

Every command issued via `POST /api/devices/:id/command` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L209-L220)) is tracked in [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L462) through `CommandTracker` (`maxRecords: 500`, LRU terminal-first eviction) and can be polled via `GET /api/devices/:id/commands/:commandId` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L196-L207)) or observed in real time via `device:command` SSE events.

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
  [*] --> PENDING: create()
  PENDING --> SENT: markSent() via WS_DIRECT or NODERED_HTTP
  PENDING --> FAILED: markFailed(DISPATCH_FAILED)
  SENT --> SENT: idempotent retry (attempts <= maxRetries)
  SENT --> ACKNOWLEDGED: applyAck(ACKNOWLEDGED | OK)
  SENT --> FAILED: applyAck(FAILED | ERROR | NACK)
  SENT --> FAILED: failBySession / failByDeviceDisconnect
  SENT --> TIMEOUT: timeout timer / sweepTimeouts()
  TIMEOUT --> TIMEOUT: late ACK recorded (lateAckAt, rejected LATE_ACK)
```

---

## 2. Verified Facts

- **Strict ACK-Only Mutation of `sdRecording`:** In [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L928-L936), `onCommandAckAccepted()` updates `prisma.hardwareDevice.sdRecording` **only** when `record.status === 'ACKNOWLEDGED'` and `record.command` is `'REC_START'` or `'REC_STOP'`. Dispatch (`sendDeviceCommand`) never mutates `sdRecording` optimistically.
- **SSE Emission Coordination:** `commandTracker.addTransitionListener` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L919-L926)) skips `'ACKNOWLEDGED'` so `onCommandAckAccepted()` emits `'device:command'` after the DB `sdRecording` update completes.
- **Idempotency Classification ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L6-L13), [#L168-L171](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L168-L171)):**
  - `IDEMPOTENT_COMMANDS = {'STATUS', 'PING', 'HEARTBEAT', 'LED_ON', 'LED_OFF', 'INFO'}` (maxRetries clamped to `0..2`, default `0` via `DEVICE_IDEMPOTENT_MAX_RETRIES`).
  - Non-idempotent commands (`MKR`, `REC_START`, `REC_STOP`, `BLE_BURST`, `CFG_RESET`, `RECOVER`, etc.) always enforce `maxRetries = 0`.
- **Node-RED Command & ACK Relay ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L185-L207), [#L1240-L1263](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1240-L1263)):**
  - `fn-build-cmd` emits `{"type":"cmd","commandId","deviceCode","command","idempotent","issuedAt"}` strictly to `target._session`.
  - `fn-decode-esp32` validates inbound `ack` frames (`commandId` 1..128 chars, `status` in `ACKNOWLEDGED` | `FAILED`) and forwards `{commandId, deviceCode, status, sessionSeq, ts, command?, detail?}` to `POST /api/devices/ingest/command-ack` (`requireNodeRedSecret`).

---

## 3. Implemented Changes

- **Express `CommandTracker` & Endpoints:**
  - `applyAck()` ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L254-L314)) rejects `UNKNOWN_COMMAND_ID`, `DEVICE_IDENTITY_MISMATCH`, `LATE_ACK` (setting `lateAckAt` while preserving `TIMEOUT`), and `DUPLICATE_ACK` (preserving terminal `ACKNOWLEDGED` / `FAILED`).
  - `sendDeviceCommand()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1162-L1265)) tries `WS_DIRECT` first (`sendStructuredCommandToWsDevice`), falls back to Node-RED `POST /device/command` (`NODERED_HTTP`) with `AbortSignal.timeout(Math.min(3000, commandTimeoutMs))`, and marks `FAILED` (`DISPATCH_FAILED`) if both fail.
  - `handleIngestCommandAck()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1000-L1033)) and `ingestCommandAckSchema` ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L156-L171)) normalize `OK` -> `ACKNOWLEDGED` and `ERROR`/`NACK` -> `FAILED`.
  - Direct WS `ack` handler in [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L933-L980) applies `commandTracker.applyAck()`, triggers `onCommandAckAccepted()`, and returns `{type:"ack_result", ok, commandId, reason}`.
- **Firmware & Python Bridge ACK + Deduplication:**
  - [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L384-L390), [#L569-L594](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L569-L594), [#L735-L780](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L735-L780): Parses `cmd` envelopes, enforces `ws_auth_confirmed_` and `deviceCode` match (`DEVICE_IDENTITY_MISMATCH`), checks an 8-slot `CmdHistoryEntry` dedup ring so replayed `commandId` values return the cached ACK without re-running `MKR`/`REC_START`/`REC_STOP`/`BLE_BURST`/`CFG_RESET`/`RECOVER`, executes via `on_cmd_result_`, and sends `{"type":"ack",...}`.
  - [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L87-L95) & [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1324-L1335): Propagate real execution outcome (`SD_REC_FAILED`, `SD_MOUNT_FAILED`, `MKR_TRIGGERED`, `UNKNOWN_COMMAND`) into `outDetail`.
  - [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L640-L663): `HardwareWsClient.poll_once()` mirrors the 8-entry `_cmd_history` dedup deque and `NON_IDEMPOTENT_COMMANDS` check.

---

## 4. Tests Executed (with Evidence)

- **`vitest.dep2c` Section 2 ([dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L662-L890)):**
  - Part of **`30/30` PASS** (exit `0`):
    - `PENDING -> SENT -> ACKNOWLEDGED` and `sdRecording` mutated only on `ACKNOWLEDGED`.
    - Timeout expiry transitions to `TIMEOUT`, late ACK rejected (`LATE_ACK`) while preserving `TIMEOUT`.
    - Duplicate ACK (`DUPLICATE_ACK`), unknown `commandId` (`UNKNOWN_COMMAND_ID`), and cross-device ACK (`DEVICE_IDENTITY_MISMATCH`) rejected without mutating record.
    - Dual-path dispatch failure marks `FAILED` (`DISPATCH_FAILED`).
    - WS disconnect fails in-flight commands with `DEVICE_DISCONNECTED`.
    - Idempotent retry guard enforces `maxRetries=0` on `MKR`/`REC_START` while permitting configured retries on `STATUS`.
    - `getDeviceCommandStatus` enforces device ownership and `ADMIN` authorization.
- **Live `node-red@5.0.12` Validation ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L73-L87)):**
  - **Scenario 6 (`scenario6_commandAckRelay`):** PASS — `SIM-DEV-A` ACK for `cmd-sim-a-1` relayed to `/api/devices/ingest/command-ack` with `hasSecretMatch: true`, `status: "ACKNOWLEDGED"`, `sessionSeq: 1`; spoofed ACK from `SIM-DEV-B` dropped (`spoofAckDelta: 0`).

---

## 5. Tests Not Executed

- **PHYSICAL HARDWARE HIL: NOT PERFORMED** (0 USB-UART/ESP32 adapters; 6 Bluetooth COM ports).
- **FIRMWARE COMPILATION: NOT PERFORMED** (no `pio`/`arduino-cli`/`g++`/`clang`/`gcc`).

---

## 6. Known Limitations, Remaining Blockers & Compatibility Impact

- **Known Limitations:** `CommandTracker` is stored in-memory (`maxRecords: 500`) without Prisma persistence; restarting the Express server clears historical `commandId` statuses (`GET /api/devices/:id/commands/:commandId` returns `404` after restart).
- **Remaining Blockers:** Physical ESP32 HIL verification of `CmdHistoryEntry` dedup ring and `REC_START` / `REC_STOP` / `MKR` hardware ACK responses.
- **Compatibility Impact:** Additive and backward-compatible for Express API callers (`POST /api/devices/:id/command` retains `ok`, `dispatched`, `via`, `command`, `deviceCode` while adding `commandId`, `status`, `expiresAt`, `ackRequired`, `idempotent`). Legacy Node-RED plain-string `cmd` dispatch is replaced by structured JSON `cmd` envelopes, matched by firmware `wifi_ws_link.h` and `neurolink_bridge.py`.
