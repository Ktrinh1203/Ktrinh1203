# Phase 5D-DEP-4C API Integration Guide

> **Final Gate:** `APPROVED WITH RESTRICTIONS`
> **Mandatory Flags:** `PHYSICAL_HIL = NOT PERFORMED` | `FIRMWARE_BUILD = DEFERRED` | `PRODUCTION_READINESS = NOT APPROVED`

## 1. Governance Baseline & Scope

| Invariant | Verified Value |
| :--- | :--- |
| **Git Baseline** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits/pushes) |
| **Firmware & DB Isolation** | `0` firmware source edits, `0` Arduino library installs, `0` Prisma migrations |
| **F-001 Data Integrity** | Intact (`eeg_datasets.json` SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`; `communities.json` SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) |
| **External Backup** | `D:\Antigravity\Neurolink_V1.1_backups_dep4c_20261227T155631Z` (`icacls` exit `0`, `14/14` matched, `.env` excluded) |

This guide documents all Express HTTP/WS endpoints, Node-RED gateway routes, and TypeScript client bindings verified in Phase 5D-DEP-4C. All examples use placeholder credentials (`<DEVICE_KEY>`, `<NODERED_INGEST_SECRET>`, `<JWT_OR_COOKIE>`).

---

## 2. Authentication Boundaries

| Surface | Auth Mechanism | Source Anchor |
| :--- | :--- | :--- |
| **Browser / Clinician Device REST (`/api/devices/*`)** | `requireAuth` session/token + `assertDeviceOwnership` (owner or privileged role) | [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L161) |
| **Gateway & Device Ingest (`/api/devices/ingest/*`)** | Mounted before `csrfProtection`; `x-nodered-secret` (`timingSafeSecretEqual`) or `x-device-key` | [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L27-L63) |
| **Gateway Verify Auth (`/api/devices/gateway/verify-auth`)** | `requireNodeRedSecret` (`x-nodered-secret`) | [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L152-L159) |
| **Node-RED Gateway HTTP (`/device/command`, `/gateway/status`)** | `x-nodered-secret` (`safeEqual` constant-time comparison; `503` if unconfigured, `401` if invalid) | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L251) |
| **Hardware WebSocket (`/ws/hardware`)** | Upgrade headers `x-device-code` + `x-device-key` (or `Authorization: Bearer`) + first-frame JSON `auth`; `?key=`/`?apiKey=`/`?token=` rejected (`401 QUERY_KEY_AUTH_DISABLED`) | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L583-L613) |

---

## 3. Hardware Ingestion REST Endpoints (`/api/devices/ingest/*`)

Defined in [`devicesIngestRouter`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L63-L144) and validated by [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L58-L194):

| Method & Path | Auth | Key Schema & Behavior |
| :--- | :--- | :--- |
| `POST /api/devices/ingest/telemetry` | `x-nodered-secret` or `x-device-key` | `ingestTelemetrySchema` (`#L97-L103`). Enforces `gatewayEpochTracker` when `gatewayBootId` or `sessionSeq` is present (`#L581-L598`). Preserves `HardwareDevice.sampleRateSps`; logs `actualSps` to `DeviceTelemetryLog`. Accepts finite `ai_dar` in `[0, 1e12]`. |
| `POST /api/devices/ingest/samples` | `x-nodered-secret` or `x-device-key` | `ingestSamplesSchema` (`#L105-L115`). Accepts `1..4000` sample rows (`2..16` finite channels) and `sampleRateSps` in `[1, 16000]`. Enforces `gatewayEpochTracker` (`#L817-L835`) and appends to `2,000`-sample ring buffer. |
| `POST /api/devices/ingest/alert` | `x-nodered-secret` or `x-device-key` | `ingestAlertSchema` (`#L117-L123`): `severity` (`INFO | WARNING | CRITICAL`), `code`, `message`. |
| `POST /api/devices/ingest/epoch` | `x-nodered-secret` or `x-device-key` | `ingestEpochSchema` (`#L125-L143`): persists 8-channel epoch + qEEG JSON with explicit `provenance`, `degraded`, `engineSource`, `fallbackReason`. |
| `POST /api/devices/ingest/command-ack` | `requireNodeRedSecret` | `ingestCommandAckSchema` (`#L160-L176`): maps `OK`/`ACKNOWLEDGED` -> `ACKNOWLEDGED` and `FAILED`/`ERROR`/`NACK` -> `FAILED`; updates `sdRecording` on `REC_START`/`REC_STOP`. |
| `POST /api/devices/ingest/heartbeat` | `requireNodeRedSecret` | `ingestHeartbeatSchema` (`#L178-L194`): `status` (`ONLINE | STREAMING | OFFLINE`), `gatewayBootId`, `sessionSeq`, `disconnectReason`, `ts`, `seq`, `uptimeMs`. |

> **Epoch Rejection Response:** When `gatewayBootId` is from a superseded boot (`STALE_GENERATION`) or `sessionSeq` regresses (`STALE_SESSION_SEQ`), `/telemetry`, `/samples`, and `/heartbeat` return HTTP `200` with `{ "ok": true, "ignored": true, "reason": "STALE_SESSION", "detail": "STALE_GENERATION | STALE_SESSION_SEQ" }` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L588-L596), [`#L824-L833`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L824-L833)).

---

## 4. Device Management, Diagnostics & Control (`/api/devices/*`)

Defined in [`devicesRouter`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L149-L278):

| Method & Path | Response / Notes |
| :--- | :--- |
| `POST /api/devices/gateway/verify-auth` | Verifies `{ deviceCode, deviceKey, gatewayBootId? }`; returns `200 { ok: true, ... }` or `401 { ok: false, ... }` (`requireNodeRedSecret`). |
| `GET /api/devices` | Lists owned devices (`actualSps`, `processingProvenance`, `processingDegraded`, `processingEngineSource`), alerts, sessions, and `gateway: { wsPath, nodeRedUrl, ingestPath }` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1170-L1206)). |
| `POST /api/devices` | Registers device (`sampleRateSps` `[125..4000]`, default `500`; `pgaGain` `[1..24]`, default `24`). Returns one-time `apiKey`, 7-field `wifiSetCommand`, `wsAuthHeader: "x-device-key"`, `wsAuthGuidance` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1209-L1249)). |
| `PATCH /api/devices/:id` | Updates `name`, `model`, `firmwareVersion`, `montage`, `sampleRateSps`, or `pgaGain` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1251-L1272)). |
| `DELETE /api/devices/:id` | Deletes device and clears ring buffer, epoch state, diagnostics, and rate maps ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1274-L1284)). |
| `GET /api/devices/:id/telemetry` | Returns `{ device, logs, bufferedSamples }` (`limit` clamped `[1, 500]`). |
| `GET /api/devices/:id/diagnostics` | Owner-scoped (`200` owner, `403` non-owner; zero secrets). Returns `device`, `actualSps`, `processingProvenance`, `processingDegraded`, `processingEngineSource`, `packetDiagnostics`, `gatewayEpoch`, `activeWsSession`, and `commands` (including `firmwareSupported` & `commandCategory`, [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1324-L1397)). |
| `POST /api/devices/:id/command` | Creates `CommandTracker` record (`PENDING`), sends via `WS_DIRECT` if connected or `POST <NODERED_URL>/device/command` (`NODERED_HTTP` fallback) ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1746-L1849)). |
| `GET /api/devices/:id/commands/:commandId` | Polls command state; returns `404` `COMMAND_LOST_AFTER_RESTART` if boot tag belongs to a prior Express process ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1724-L1744)). |
| `POST /api/devices/:id/simulate` | Runs `simulateDeviceBurst` (`normal | stroke_alert | low_battery`) with `source: "SIMULATOR"` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1911-L2004)). |
| `POST /api/devices/:id/alerts/:alertId/ack` | Marks `DeviceAlert.acknowledged = true`. |
| `POST /api/devices/:id/sessions/capture` | Captures >= `16` samples using `analyzeCsvTs`, explicitly tagging `provenance: "TS_DSP_FALLBACK"`, `degraded: true`, `engineSource: "ts_dsp_fallback"` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L2030-L2110)). |
| `POST /api/devices/:id/ble-sync` | Batch ingests mobile BLE telemetry/samples (`source: "MOBILE_BLE_SYNC"`) and optionally captures a session ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L2112-L2169)). |

---

## 5. qEEG CSV Analysis Endpoint (`POST /api/qeeg/analyze-csv`)

Implemented in [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L604-L689) and bound on the client via [`qeegApi.analyzeCsv`](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L567-L577):

- **Request Bounds ([protocol_contract.json](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/protocol_contract.json#L311-L316)):** `csvText` max length `1,800,000` chars; `samplingRateHz` in `[50, 4000]`; `defaultClinicalCategory: "HARDWARE_BCI"`.
- **Provenance Enforcement:**
  - Python qEEG UP & valid payload -> HTTP `200`, `provenance: "PYTHON_QEEG"`, `degraded: false`, `engineSource: "python_qeeg_service"`.
  - Python qEEG DOWN & `QEEG_ALLOW_TS_FALLBACK === "true"` -> HTTP `200`, `provenance: "TS_DSP_FALLBACK"`, `degraded: true`, `engineSource: "ts_dsp_fallback"`.
  - Python qEEG DOWN & fallback disabled (live Wave 3 verified) -> HTTP `503` (or `502` on upstream auth/invalid response), `provenance: "ERROR"`, `degraded: true`.

---

## 6. Client API Types & UI Integration

| Client Module | Key Exports & Verified Behavior |
| :--- | :--- |
| [types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L949-L1055) | `HardwareDeviceItem` (includes `actualSps`, `processingProvenance`, `processingDegraded`, `processingEngineSource`), `DeviceDiagnosticsResponse` (`device`, `actualSps`, `processingProvenance`, `processingDegraded`, `processingEngineSource`, `packetDiagnostics` with `reconnectHistory[].detail`, `gatewayEpoch`, `activeWsSession`, `commands`) |
| [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L805-L884) | `devicesApi` (`list`, `create`, `update`, `remove`, `getTelemetry`, `getDiagnostics`, `sendCommand`, `getCommandStatus`, `simulate`, `ackAlert`, `captureSession`) |
| [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L49-L139) | `validateTelemetryPayload` (`actualSps` bounded `[0, 16000]`, `aiDar`/`lastAiDar` bounded `[0, 1e12]`), `formatAiDar` (`>99.9` clamp at `#L534-L551`), `buildWifiSetCli` (`#L553-L581`) |
| [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1310-L1318) | Computes `effectiveNotchSampleRateSps = (selectedDevice?.actualSps ?? actualSpsVal ?? nominalSpsVal) \|\| 500` for `OscilloscopeCanvas` (`#L2167-L2170`) and exposes `2000` / `4000` Hz options (`#L2011-L2012`) |

---

## 7. Known Regression Note (`dep1_security.unit.test.ts`)

In the final regression suite (`161/161` passed, all `exitCode: 0`):
- `typecheck`, `build`, `pyCompileBridge`, `clientVitest` (`12/12`), `dep2bVitest` (`32/32`), `dep2cVitest` (`30/30`), `dep2d1Vitest` (`20/20`), `dep3Vitest` (`7/7`), `dep4cVitest` (`20/20`, including diagnostics parity & `HIGH-10` `ai_dar` `[0, 1e12]` bounds), and `hardwarePytest` (`24/24`) all passed (`exitCode: 0`).
- `dep1Vitest` initially failed `15/16` (`exitCode: 1`) in `dep4c_wave3_results.json` because `server/tests/dep1_security.unit.test.ts:674` asserted the legacy `/ws/hardware?deviceCode=NL-TEST-99` provisioning string superseded by the `CRIT-02` 7-field pipe-delimited `WIFI_SET ...|/ws/hardware|NL-TEST-99|<DEVICE_KEY_FROM_ABOVE>` contract; after updating `#L674-L675`, `dep1Vitest` passed `16/16` (`exitCode: 0`).
