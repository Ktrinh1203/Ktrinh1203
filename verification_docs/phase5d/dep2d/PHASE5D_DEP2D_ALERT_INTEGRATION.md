# Phase 5D-DEP-2D — Stage D Alert Integration & TOCTOU Race Analysis

> **FINAL GATE: `NOT READY`** *(Honest Gate per Section 15: `DEFECT-G1`, `DEFECT-H7`, `DEFECT-G2`, `DEFECT-D1`, `DEFECT-E2`, `DEFECT-F-SWEEP`, `DEFECT-F-CLOSE`, `DEFECT-BIND`, `DEFECT-STATE-BOOT`, `DEFECT-CM08`; zero repo source edits performed in DEP-2D.)*
>
> **Stage D Result:** **`8/8` PASS** in sequential run `task-104`; **`DEFECT-D1` (MEDIUM — intermittent TOCTOU race)** reproduced in `task-90` (`2` `STROKE_ALERT` rows created from `1` telemetry frame).

---

## 1. Scope Exclusions & Clinical Disclaimer

- **`PHYSICAL HARDWARE HIL: NOT PERFORMED`**
- **`FIRMWARE COMPILATION: NOT PERFORMED`**
- **`DOCKER BUILD: NOT PERFORMED`**
- **`0` clinical/diagnostic claims:** All `STROKE_ALERT`, `LOW_BATTERY`, and `LEAD_OFF` events tested in Stage D are synthetic simulator inputs verifying software routing, debouncing, and persistence only.

---

## 2. Dual Alert Path & `DEFECT-D1` TOCTOU Race Topology

In [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824), `sw-gateway-route` output `0` (`telemetry`) fans out **concurrently** to two independent HTTP paths that both invoke `createDebouncedAlert` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L284-L325)):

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
  SW["sw-gateway-route<br/>(flows.json#L821-L824)<br/>Single Telemetry Frame"] -->|"Branch 1"| P1["POST /ingest/telemetry<br/>ingestTelemetry()"]
  SW -->|"Branch 2 (concurrent)"| FAN["fn-fanout-alerts -> fn-eval-alerts<br/>-> POST /ingest/alert"]
  P1 --> DEB["createDebouncedAlert()<br/>(devices.service.ts#L284-L325)<br/>findFirst() then create()"]
  FAN --> DEB
  DEB -->|"Sequential timing (task-104)"| OK1["1 DeviceAlert row + 1 debounced"]
  DEB -->|"Overlapping findFirst() (task-90)"| RACE["DEFECT-D1: 2 STROKE_ALERT rows<br/>from 1 frame (TOCTOU race)"]
```

---

## 3. Stage D Test Matrix (`8/8` PASS in `task-104`)

Recorded in [dep2d_wave2_cde.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_wave2_cde.json#L248-L379):

| Case | Test Scenario | Outcome | Observed Evidence |
| :--- | :--- | :--- | :--- |
| `D1` | `STROKE_ALERT` (`CRITICAL`) -> PG `DeviceAlert` + `HardwareDevice.status=ALERT` | **PASS** | `strokeAlertCountAtD1=1`, alert `id="4ec58c62-1ac8-40c9-b7fc-e194eb5a7b0b"`, `severity="CRITICAL"`, `acknowledged=false`, `deviceStatus="ALERT"` |
| `D2` | `LOW_BATTERY` thresholds (`3450`=none, `3400`=WARNING, `3300`=CRITICAL) | **PASS** | `countAt3450=0`; `3400 mV` -> `WARNING`; `3300 mV` -> `CRITICAL` |
| `D3` | `LEAD_OFF` (`WARNING`) keeps `ONLINE` device at `ONLINE` | **PASS** | `statusBeforeD3="ONLINE"`, `leadOffAlert.severity="WARNING"`, `statusAfterD3="ONLINE"` |
| `D4` | Duplicate `STROKE_ALERT` within `30s` debounced | **PASS** | `beforeDuplicate=1`, `afterDuplicate=1` (0 extra rows in sequential run) |
| `D5` | Disconnect during `ALERT` -> `OFFLINE` while unacked `DeviceAlert` preserved | **PASS** | `statusBeforeDisconnect="ALERT"`, `statusAfterDisconnect="OFFLINE"`, `acknowledged=false`, `acknowledgedAt=null` |
| `D6` | Reconnect + heartbeat restores status cleanly to `ONLINE` | **PASS** | `reauth.sessionSeq=3`, `statusAfterReconnect="ONLINE"` |
| `D7` | Simultaneous `STROKE_ALERT` on A & B isolated by `deviceId` | **PASS** | `aBefore=1 -> aAfter=2`; `bBefore=0 -> bAfter=1` |
| `D8` | Alert ACK != Command ACK (`Alert` acked, `CommandTracker` unaffected) | **PASS** | `ackHttpStatus=200`, `alertAfterAck.acknowledged=true`; `cmd-e353a09c-a6fb-4447-9afb-a86c7fff56b9` remained `status="SENT"` |

---

## 4. `DEFECT-D1` (MEDIUM — Intermittent TOCTOU Alert Duplication)

- **Reproduction (`task-90`):** Sending a single `STROKE_ALERT` telemetry frame caused `sw-gateway-route` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824)) to dispatch `POST /api/devices/ingest/telemetry` and `fn-fanout-alerts` -> `fn-eval-alerts` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L288-L337)) -> `POST /api/devices/ingest/alert` in parallel.
- **Root Cause ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L284-L325)):** `createDebouncedAlert()` performs an unlocked `prisma.deviceAlert.findFirst(...)` ([L291-L299](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L291-L299)) followed by `prisma.deviceAlert.create(...)` ([L305-L312](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L305-L312)) without a transaction lock or database uniqueness constraint on active unacknowledged alerts. When both HTTP requests execute `findFirst()` before either commits, **2 `STROKE_ALERT` rows** are inserted from 1 frame (and `device:alert` is emitted twice).
- **Why `task-104` passed `8/8`:** In `task-104`, the first branch committed before the second branch ran `findFirst()`, confirming the race is timing-dependent (intermittent).
- **Recommended Remediation (Deferred — No Edits in DEP-2D):**
  1. Serialize `createDebouncedAlert()` per `(deviceId, code)` (e.g., PostgreSQL transaction advisory lock `pg_advisory_xact_lock`) or enforce an active-alert uniqueness guard in PostgreSQL.
  2. Eliminate redundant alert creation from Node-RED `fn-eval-alerts` when `/api/devices/ingest/telemetry` already evaluates identical `STROKE_ALERT`, `LOW_BATTERY`, and `LEAD_OFF` thresholds ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L489-L522)).
