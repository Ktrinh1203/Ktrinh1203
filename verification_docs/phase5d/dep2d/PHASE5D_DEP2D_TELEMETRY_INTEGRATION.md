# Phase 5D-DEP-2D — Stage C Telemetry & 197B Binary Integration

> **FINAL GATE: `NOT READY`** *(Honest Gate per Section 15: `DEFECT-G1`, `DEFECT-H7`, `DEFECT-G2`, `DEFECT-D1`, `DEFECT-E2`, `DEFECT-F-SWEEP`, `DEFECT-F-CLOSE`, `DEFECT-BIND`, `DEFECT-STATE-BOOT`, `DEFECT-CM08`; zero repo source edits performed in DEP-2D.)*
>
> **Stage C Result:** **`12/12` PASS** (`C1`–`C12`), with `1` informational observation (`OBS-C12`: no binary frame sequence deduplication).

---

## 1. Scope Exclusions

- **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** (synthetic `SIM-DEP2D-A` and `SIM-DEP2D-B` WS streams used).
- **`FIRMWARE COMPILATION: NOT PERFORMED`**.
- **`DOCKER BUILD: NOT PERFORMED`**.
- **`0` clinical/diagnostic claims** from synthetic telemetry or sample frames.

---

## 2. End-to-End Telemetry & Binary Ingestion Flow

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f8fafc',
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
  DEV["SIM-DEP2D-A / B<br/>WS Auth + JSON + 197B Binary"] --> DEC["fn-decode-esp32<br/>Auth Gate & 0xA5C211D3..0x5A Reassembly"]
  DEC -->|"verify_auth"| VAUTH["POST /gateway/verify-auth<br/>Express :14000"]
  DEC -->|"telemetry JSON"| RT_TEL["POST /ingest/telemetry<br/>ingestTelemetry()"]
  DEC -->|"samples (6x8 float32)"| RT_SMP["POST /ingest/samples<br/>ingestSamples()"]
  RT_TEL --> PG_TEL["PostgreSQL: DeviceTelemetryLog<br/>& HardwareDevice status/metrics"]
  RT_SMP --> MEM_RING["Express sampleRingBuffers (cap 2000)<br/>+ SSE device:waveform (50ms) + PG STREAMING"]
```

Relevant implementation anchors:
- Node-RED decoder & gateway router: `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L84)) and `sw-gateway-route` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L777-L842)).
- Express ingest routes & handlers: [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L65-L103), `ingestTelemetry` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L351-L530)), and `ingestSamples` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L532-L601)).

---

## 3. Stage C Verification Matrix (`12/12` PASS)

All results recorded in [dep2d_wave2_cde.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_wave2_cde.json#L21-L247):

| Case | Test Scenario | Outcome | Observed Evidence |
| :--- | :--- | :--- | :--- |
| `C1` | `SIM-DEP2D-A` WS auth succeeds | **PASS** | `auth_result` `{ ok: true, deviceCode: "SIM-DEP2D-A", heartbeatTtlMs: 6000, sessionSeq: 1 }`; DB row `status="OFFLINE"` |
| `C2` | `SIM-DEP2D-B` WS auth succeeds | **PASS** | `auth_result` `{ ok: true, deviceCode: "SIM-DEP2D-B", heartbeatTtlMs: 6000, sessionSeq: 2 }`; DB row `status="OFFLINE"` |
| `C3` | Missing credential rejected | **PASS** | `auth_result` `{ ok: false, error: "UNAUTHORIZED" }`; `spoofedLogCount=0` |
| `C4` | Wrong credential rejected | **PASS** | `auth_result` `{ ok: false, error: "UNAUTHORIZED" }`; `spoofedLogCount=0` |
| `C5` | Device identity mismatch rejected (auth + post-auth) | **PASS** | `authSpoofReply.error="UNAUTHORIZED"`; `postAuthSpoofCountUnderB=0` |
| `C6` | Telemetry A stored under `SIM-DEP2D-A` | **PASS** | `deviceId="9d07ae14-5d75-4b1a-ba77-f73bfbdd7b17"`, `vbatMv=3890`, `aiState="NORMAL"`, `loffMask=0`, `source="NODERED"` |
| `C7` | Telemetry B stored under `SIM-DEP2D-B` | **PASS** | `deviceId="0f5667f6-a138-4777-bf2a-2a9ca2d684b1"`, `vbatMv=3810`, `aiState="NORMAL"`, `loffMask=0`, `source="NODERED"` |
| `C8` | Valid `197B` binary frame decoded (`6x8`) -> Express | **PASS** | `bufferedCount=6`, `firstRow=[100..107]`, `lastRow=[150..157]`, `HardwareDevice.status="STREAMING"` |
| `C9` | Split `197B` frame (`80B + 117B`) reconstructed | **PASS** | `bufferedCount=12`, `row6=[200..207]`, `row11=[250..257]` |
| `C10` | Interleaved split chunks A & B (zero cross-contamination) | **PASS** | `aCount=18`, `aLatest=[300..307]`; `bCount=6`, `bFirst=[400..407]` |
| `C11` | Junk + stray `0xA5` resyncs; `NaN` float32 rejected | **PASS** | `NaN` frame dropped; valid frame resynced (`bufferedCount=24`, `resyncedFirst=[500..507]`, `resyncedLast=[550..557]`) |
| `C12` | Duplicate `197B` frame sent twice (dedup observation) | **PASS** | `samplesAddedFor2IdenticalFrames=12`, `bufferedCountAfter=36`, `dedupImplemented=false` (`OBS-C12`) |

---

## 4. Technical Observations & Behavioral Boundaries

- **`OBS-C12` (INFO — `NO_BINARY_FRAME_DEDUP`):** The `197`-byte ADS1299 frame format (`0xA5 0xC2 0x11 0xD3` header + `6 x 8` little-endian `float32` = `192` B + `0x5A` footer) carries no frame sequence number ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)). Sending an identical `197B` buffer twice decodes and appends `12` samples (`6 + 6`) to Express `sampleRingBuffers` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L59-L76)).
- **Persistence & Throttling:** Raw EEG samples from `POST /api/devices/ingest/samples` are held in Express `sampleRingBuffers` (capped at `2000` samples/device) and emitted via SSE `device:waveform` (throttled to `50 ms`), while PostgreSQL `HardwareDevice.lastSeenAt` updates are throttled to `1500 ms` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L555-L592)). Persistent PostgreSQL EEG storage occurs on 4-second epoch completion (`DeviceRecordingSession`, Stage E).
- **Telemetry Key Contract (`CM-09`):** `fn-decode-esp32` inspects snake_case telemetry keys (`rate_sps`) when tracking device sample rate for downstream 4-second epoch buffering ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)).
