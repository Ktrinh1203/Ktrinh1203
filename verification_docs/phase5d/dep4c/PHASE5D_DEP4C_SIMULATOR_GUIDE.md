# Phase 5D-DEP-4C Hardware Simulator Guide

> **Final Gate:** `APPROVED WITH RESTRICTIONS`
> **Mandatory Flags:** `PHYSICAL_HIL = NOT PERFORMED` | `FIRMWARE_BUILD = DEFERRED` | `PRODUCTION_READINESS = NOT APPROVED`

## 1. Governance Baseline & Scope

| Artifact / Invariant | Verified Value |
| :--- | :--- |
| **Git Baseline** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits/pushes) |
| **Firmware & Schema Isolation** | `0` firmware source edits, `0` Arduino library installs, `0` Prisma migrations |
| **F-001 Data Integrity** | Intact (`eeg_datasets.json` SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`; `communities.json` SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) |
| **External Backup** | `D:\Antigravity\Neurolink_V1.1_backups_dep4c_20261227T155631Z` (`icacls` exit `0`, `14/14` matched, `.env` excluded) |
| **Primary Tool** | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L1-L1345) |
| **Contract Source** | [protocol_contract.json](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/protocol_contract.json#L1-L319) |

> **Clinical Non-Interpretation Notice:** All telemetry, waveforms, and diagnostics produced by [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L289-L377) are synthetic and MUST carry explicit `simulated: true` and `source: "SIMULATOR"` markers. Simulator outputs are strictly for software/protocol verification and carry zero clinical interpretation.

---

## 2. Simulator Architecture

The Phase 5D-DEP-4C deterministic hardware simulator exercises the NeuroLink ESP32-ADS1299 protocol end-to-end across both the direct Express WebSocket endpoint (`/ws/hardware`) and the Node-RED gateway (`ws://.../ws/hardware` -> `/api/devices/ingest/*`), without requiring physical ESP32 hardware.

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
  Sim["SimulatedDevice or SimulatorFleet (simulated: true)"]
  DirectWS["Express Direct WS (/ws/hardware)"]
  NodeRed["Node-RED Gateway (:1880 /ws/hardware)"]
  IngestAPI["Express Ingest REST (/api/devices/ingest/*)"]
  Trackers["CommandTracker, GatewayEpochTracker, PacketDiagnosticsTracker"]

  Sim -->|"Headers + First-Frame Auth + 197B Binary"| DirectWS
  Sim -->|"Headers + First-Frame Auth + 197B Binary"| NodeRed
  NodeRed -->|"x-nodered-secret + gatewayBootId + sessionSeq"| IngestAPI
  DirectWS --> Trackers
  IngestAPI --> Trackers
```

---

## 3. Core Modules & Programmatic API

All protocol constants in [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L11-L26) load directly from [protocol_contract.json](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/protocol_contract.json#L1-L319) so simulator behavior never drifts from the canonical contract.

| Symbol | Location | Responsibility |
| :--- | :--- | :--- |
| `createRng(seed)` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L67-L86) | Seeded Mulberry32 PRNG providing deterministic `.float()`, `.int()`, and `.normal()` distributions |
| `build197BFrame(samples6x8, opts)` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L92-L141) | Encodes `[0xA5, 0xC2, 0x11, 0xD3]` + 48 `float32_le` values (6 samples x 8 channels in uV) + `0x5A`; supports `corruptPrefix`, `corruptTrailer`, `injectNaN` fault injection |
| `encodeWsFrame` / `parseWsFrames` / `fragmentBuffer` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L146-L283) | Raw RFC 6455 masked client framing, close frames, and arbitrary TCP chunk splitting (`splitSizes`) |
| `createSimulatedTelemetry` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L289-L377) | Generates deterministic JSON telemetry tagged `simulated: true, source: "SIMULATOR"` across 5 scenarios |
| `generateSyntheticEegSamples` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L379-L401) | Generates 8-channel (`F3..T4`) synthetic uV waveforms at the configured `nominalRateSps` |
| `SimulatedDevice` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L445-L1151) | Full WS device state machine: header + first-frame `auth`, `heartbeat`, `telemetry`, `sendBinaryFrame`, command dedup ring (`8` slots), `ackMode` injection, and `4001` / `session_replaced` suppression |
| `SimulatorFleet` | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L1153-L1219) | Multi-device fleet orchestration including `sendInterleavedBinaryChunks()` (`#L1184-L1214`) for concurrent TCP resync isolation tests |

---

## 4. Telemetry Scenarios & Fault Injection Modes

### 4.1 Supported Telemetry Scenarios

Defined in [`createSimulatedTelemetry`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L336-L376):

| Scenario | `ai_state` | Key Field Behavior | Verification Purpose |
| :--- | :--- | :--- | :--- |
| `normal` | `NORMAL` | `vbat_mv` 3880–4050, `loff_p` `0`, `ai_dar` 1.05–1.35 | Baseline healthy streaming |
| `low_battery` | `NORMAL` | `vbat_mv` 3300 or 3400, `bat_pct` 7 or 12 | Triggers `LOW_BATTERY` alert (`< 3450` mV) |
| `lead_off` | `NORMAL` | `loff_p` `0x05`, `loff_n` `0x03`, `ai_usable_ch` `5` | Triggers `LEAD_OFF` electrode contact warning |
| `stroke_alert` | `STROKE_ALERT` | `ai_rf_prob` 0.88–0.96, `ai_bsi` 0.31–0.48, `ai_dar` 4.1–5.8 | Triggers `STROKE_ALERT` (`CRITICAL`) and elevated delta waveform |
| `high_dar` | `STROKE_ALERT` | `ai_dar` in `[105.0, 145.0]` (`> 100`) | Verifies `HIGH-10` flat-alpha `ai_dar > 100` acceptance without HTTP 400 |

### 4.2 Command ACK & Lifecycle Fault Modes

`SimulatedDevice` supports `ackMode` configuration ([`#L470`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L470), [`#L539-L541`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L539-L541), [`#L846-L912`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L846-L912)):

1. `ack`: Evaluates firmware command rules (`FIRMWARE_EXACT_COMMANDS`, `RATE`, `GAIN`, `LOFF`, `BIAS`, `CH_MASK`, `WIFI_SET`) and returns `ACKNOWLEDGED` or `FAILED` (`UNKNOWN_COMMAND`, `INVALID_RATE`, `INVALID_GAIN`, `INVALID_CH_MASK`), using an 8-slot `cmdDedupRing` (`#L562-L572`, `#L866-L872`).
2. `fail`: Always returns `FAILED` with `SIMULATED_COMMAND_FAILURE`.
3. `timeout`: Drops the command silently (`IGNORED_TIMEOUT_MODE`) so `CommandTracker` triggers `TIMEOUT` / `COMMAND_TIMEOUT`.
4. `duplicate`: Emits the same `ack` payload twice to verify `DUPLICATE_ACK` idempotency.
5. `late`: Delays ACK by `lateAckDelayMs` (default `1500` ms) to exercise `LATE_ACK` detection after command expiration.
6. `wrong_device`: Responds with `deviceCode: "WRONG-DEV-999"` to verify `DEVICE_IDENTITY_MISMATCH` rejection.

### 4.3 Session Replacement & Resync Protection

- On receiving either WS close code `4001` (`SESSION_REPLACED`) or JSON `{ "type": "session_replaced" }`, `#markSessionReplaced` ([`#L829-L844`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L829-L844)) sets `sessionReplaced = true`, sets `autoReconnectSuppressed = true`, clears timers, and appends to `reconnectHistory`. Subsequent `reconnect()` calls return `{ reconnected: false, reason: "SESSION_REPLACED" }` unless `{ force: true }` is explicitly passed (`#L999-L1007`).
- Passing `invalidAuth: true` (`#L469`, `#L543-L548`) appends `-INVALID-<seed>` to the key for negative auth testing.
- Passing `pauseHeartbeat: true` (`#L473`, `#L535-L537`) suppresses outgoing heartbeats to test `4000` `HEARTBEAT_TIMEOUT`.

---

## 5. CLI Usage & Secret Hygiene

> **Secret Security Policy:** Passing raw credentials on the command line (`--key` or `--device-key`) is **explicitly forbidden** and throws an immediate error at [`#L1246-L1248`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L1246-L1248). Always pass `--key-env <ENV_VAR_NAME>` instead.

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--url <ws-url>` | `ws://127.0.0.1:4000/ws/hardware` | Target WebSocket endpoint (Express Direct or Node-RED `:1880`) |
| `--device-code <code>` | `NL-SIM-01` | Device code matching `^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$` |
| `--key-env <ENV_VAR>` | `NEUROLINK_DEVICE_KEY` | Environment variable holding the device API key |
| `--rate <sps>` | `500` | Nominal ADC sampling rate in `[125..16000]` |
| `--scenario <name>` | `normal` | `normal`, `low_battery`, `lead_off`, `stroke_alert`, or `high_dar` |
| `--seed <int>` | `42` | Deterministic PRNG seed |
| `--mode <mode>` | `dry-run` | `dry-run`, `single`, `stream`, or `heartbeat` |
| `--frames <n>` | `2` | Number of 197-byte binary frames to emit in `single`/`stream` mode |

### Example Commands

```powershell
# Offline dry-run: prints deterministic 197B frame metadata and simulated telemetry
node tools/dep4c/hardware_simulator.mjs --mode dry-run --scenario high_dar --rate 2000 --seed 42

# Live stream against local Express WS or Node-RED gateway using an environment variable
$env:NEUROLINK_DEVICE_KEY = "<DEVICE_KEY>"
node tools/dep4c/hardware_simulator.mjs --url ws://127.0.0.1:4000/ws/hardware --device-code NL-SIM-01 --key-env NEUROLINK_DEVICE_KEY --mode stream --frames 5 --scenario normal
```

---

## 6. Comparison with Existing Repo Simulators

| Simulator | Location | Scope & Transport |
| :--- | :--- | :--- |
| **DEP-4C Simulator** | [hardware_simulator.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/hardware_simulator.mjs#L445-L1219) | Full RFC 6455 WS client, 197B binary framing, TCP fragmentation, fault injection, multi-device `SimulatorFleet` |
| **Backend Burst Helper** | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1911-L2004) | `POST /api/devices/:id/simulate` (`normal`, `stroke_alert`, `low_battery`); calls `ingestSamples` + `ingestTelemetry` in-process |
| **Frontend Demo Loop** | [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1358-L1400) | Client-only 500 Hz oscilloscope waveform (`25` samples / `50` ms) blocked automatically when real hardware is streaming |
| **Node-RED Sim Generator** | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) | `fn-sim-generator` -> `http-sim-telemetry` / `http-sim-samples` synthetic HTTP bursts inside Node-RED |

---

## 7. Observed Verification Evidence (Wave 3)

Live integration results recorded in `dep4c_wave3_results.json` across isolated temporary runtime ports (`pg: 15432`, `qeeg: 18001`, `express: 14000`, `nodered: 11880`):

| Check | Observed Result |
| :--- | :--- |
| **Fleet Connection via Node-RED (`:11880`)** | `connectedCount: 2` (`SIM-DEP4C.A` @ `2000` SPS, `SIM-DEP4C.B` @ `500` SPS) |
| **`HIGH-10` (`high_dar` > 100) Ingestion** | `deviceAHighDarStored: true` |
| **`CRIT-03` Rate Separation** | `deviceASampleRateSpsPreserved: 2000`, `deviceALatestActualSps: 500` |
| **`HIGH-12` Epoch/Seq Guard** | `staleTelemetryIgnored: true` (`STALE_SESSION`), `staleSamplesIgnored: true` (`STALE_SESSION`) |
| **Command Dispatch & Side Effects** | `commandDispatchVia: "NODERED_HTTP"`, `commandStatus: "ACKNOWLEDGED"`, `sdRecordingAfterAck: true` |
| **Diagnostics Access & Secret Hygiene** | Owner `200`, non-owner `403`, `diagnosticsContainsSecrets: false`, `SECRET_LEAKS_IN_LOGS: 0` |
| **Direct WS (`:14000`) Resync & NaN Guard** | `directBStatus: 200`, `resyncEvents: 1`, `nonFiniteRejected: 1` (`NON_FINITE_FLOAT32: 1`) |
| **Query-String Auth Rejection** | `queryTokenRejectedStatus: 401`, body `{"error":"QUERY_KEY_AUTH_DISABLED"}` |
| **DEP-4C Unit Suite (`dep4cVitest`)** | `20/20` passed (`exitCode: 0`) |
