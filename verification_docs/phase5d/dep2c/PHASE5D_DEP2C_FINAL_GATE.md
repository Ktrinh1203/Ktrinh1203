# Phase 5D-DEP-2C — Final Gate Determination

> **FINAL GATE: `APPROVED WITH RESTRICTIONS`**
>
> **STOP — Awaiting explicit user authorization before DEP-2D or DEP-3. No Git commit/push performed.**
>
> No Git commit, stage, or push has been executed (`stagedFiles: 0`). This gate concludes **Phase 5D-DEP-2C** (Hardened Device Protocol: Authentication, Command ACK, Heartbeat/TTL, Session Targeting & Zero Default Device Fallback) only.

---

## 1. Verified Facts

- **Git Baseline & Protected Backup:**
  - Repository `D:\Antigravity\Neurolink_V1.1` on `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`; `git diff --cached` empty; `statusShortCount=126` (pre-docs).
  - Protected backup verified at `D:\Antigravity\Neurolink_V1.1_backups_dep2c_20261227T052439Z` ([backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2c_20261227T052439Z/backup_manifest.json), `icacls` exit `0`, `13/13` verified SHA-256 match).
  - Transparency note: [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) (`backedUp: false` in `backup_manifest.json`) was modified additively for the `5` optional bounded `DEVICE_*` env vars on top of existing DEP-1 working-tree edits (`HEAD` blob SHA-256 `48b6e22aa7932976c411fa8d7bee343a48bd67575d11d8827868df0dd4709a0b`, `4,308` bytes), recorded transparently in [PHASE5D_DEP2C_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2c/PHASE5D_DEP2C_CHANGE_MANIFEST.json).
- **Node-RED Flow & Identity Topology ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323)):**
  - `69` nodes across `4` tabs, `12` `http request` nodes (all `senderr: false`), `0` occurrences of `NL-HOLTER-01`, `0` dangling wires.
- **Cleanup & Environment Guardrails:**
  - `TEMP_DIR_EXISTS=False`, `TEMP_SCRIPT_EXISTS=False`, `TCP_1880_LISTEN=False`, `leftover_nodered_proc=0`.
  - `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`, `STATE_STORE_BACKEND` unset (defaults to `json`), Docker unavailable.
  - `F-001` PostgreSQL production/opt-in guard intact at [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88).

---

## 2. Implemented Changes (`14` Modified, `3` Created)

- **Created (`3` files):**
  - [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L1-L510): `DEVICE_CODE_REGEX`, `IDEMPOTENT_COMMANDS`, `getDeviceProtocolConfig()`, `CommandTracker`, `SessionEpochGuard`.
  - [vitest.dep2c.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep2c.config.ts#L1-L18) & [dep2c_device_protocol.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2c_device_protocol.unit.test.ts#L1-L1370): `30`-case no-PG protocol & contract test suite.
- **Modified (`14` files):**
  - **Express (`5`):** [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1-L1110), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1-L1570), [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L1-L267), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L1-L202), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L18-L69).
  - **Node-RED (`3`):** [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L74-L185), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323), [README.md](file:///D:/Antigravity/Neurolink_V1.1/node_red/README.md#L1-L105).
  - **Firmware & Bridge (`4`):** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L1-L889), [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L82-L95), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1168-L1226), [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L402-L954).
  - **Regression Tests Updated (`2`):** [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L322-L392) (`fn-build-cmd` session/envelope fixture) and [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L125-L175) / [L1271-L1335](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1271-L1335) (mock session helper + `fn-build-cmd`).
- **Two Real Contract Bugs Caught & Fixed:**
  1. Added `ok: result.verified` to `POST /api/devices/gateway/verify-auth` in [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L148-L155) + case-insensitive `deviceCode` checks in `fn-handle-auth-result` and `fn-decode-esp32`.
  2. Permitted and processed `status: 'OFFLINE'` on `POST /api/devices/ingest/heartbeat` in [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L173-L187) and [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1060-L1102).

---

## 3. Tests Actually Executed

- `npm run typecheck` (`server`): **Passed** (exit `0`).
- `npm run build` (`server`): **Passed** (exit `0`).
- `python -m py_compile hardware/src/neurolink_bridge.py`: **Passed** (exit `0`).
- `vitest.dep1.config.ts`: **`16/16` passed** (exit `0`).
- `vitest.dep2b.config.ts`: **`32/32` passed** (exit `0`).
- `vitest.dep2c.config.ts`: **`30/30` passed** (exit `0`, after fixing 2 contract bugs discovered at `28/30`).
- Live `node-red@5.0.12` Boot Run 1: **S1–S12 ALL PASS**, `0` missing nodes, `0` flow errors, `0` secret/CSV leaks ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L4-L183)).
- Live `node-red@5.0.12` Boot Run 2 (empty `NODERED_INGEST_SECRET`): **`503`/`503` PASS**, `0` WS messages emitted ([phase5d_dep2c_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep2c_validation.json#L184-L190)).

---

## 4. Tests Not Executed

- **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** (`0` ESP32-ADS1299 boards attached on workstation; only 6 Bluetooth virtual COM ports present).
- **`FIRMWARE COMPILATION: NOT PERFORMED`** (no `pio`, `arduino-cli`, `g++`, `clang`, or `gcc` compiler installed on workstation; C++ firmware verified by static inspection only).
- **PostgreSQL-Backed Backend Suites (`npm test -w server` / `vitest.isolated.config.ts`):** Not executed (`PG_PROC=0`, `TCP_5432=False`).
- **Docker Container Build (`node_red/Dockerfile`):** Not executed (`dockerAvailable: false`).

---

## 5. Known Limitations & Observations

1. **In-Memory Lifecycle State Only:** `CommandTracker` (`maxRecords: 500`) and `SessionEpochGuard` in [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L510) are in-memory structures (zero Prisma schema or migration edits); command history resets on Express process restart.
2. **Static `inj-ttl-sweep` Interval:** `inj-ttl-sweep` in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1303) uses static `"repeat": "5"` (`5000 ms`) rather than dynamically honoring `NODERED_TTL_SWEEP_MS` (verified `SIM-DEV-B` evicted at `7054 ms` in S12).
3. **Untouched Out-of-Scope `NL-HOLTER-01` Occurrences:** [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L1746) / [L1938](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L1938) (demo seed fixture) and [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L895) (client UI display fallback deferred to **DEP-3**) remain untouched outside DEP-2C scope.
4. **Firmware & Bridge Runtime Unexercised Live:** C++ ESP32 sketch compilation/flashing and live Python `HardwareWsClient` <-> ESP32 hardware exchange require a compiler toolchain and physical hardware board.

---

## 6. Remaining Blockers

- **Hardware Compilation & Physical HIL Gate:** Compile and flash [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino) on a physical ESP32-ADS1299 board and verify `WIFI_SET`, auth rejection, `197 B` streaming, heartbeat/TTL, and command ACK end-to-end.
- **PostgreSQL CI & Container Gates:** Run PostgreSQL-backed CI suites (`npm test -w server`, `vitest.isolated.config.ts`) and build/verify `node_red/Dockerfile` in a Docker + PostgreSQL environment.
- **Downstream Phase Authorization:** Proceed to **DEP-2D** / **DEP-3** ([HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx)) only upon explicit user authorization.

> **STOP — Awaiting explicit user authorization before DEP-2D or DEP-3. No Git commit/push performed.**
