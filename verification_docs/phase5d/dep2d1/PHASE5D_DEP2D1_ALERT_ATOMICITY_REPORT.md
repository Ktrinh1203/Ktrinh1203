# Phase 5D-DEP-2D.1 — Alert Atomicity & Concurrency Verification Report (`D1`)

> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**  
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty; `0` commits/pushes)  
> **Stage D1 Verdict:** **`PASS`** (live PostgreSQL + Express + Node-RED concurrency verification & unit tests)  
> **Live Run Window:** `2026-12-27T08:18:49.435Z` – `2026-12-27T08:20:11.311Z` (`Node v24.22.1`, `PG 16.14` @ `127.0.0.1:15432`, `Express` @ `127.0.0.1:14000`, `Node-RED` @ `127.0.0.1:11880`)

---

## 1. Execution Status & Scope Disclaimers

| Verification Domain | Status | Scope & Notes |
| :--- | :---: | :--- |
| `D1` Alert Concurrency & Atomicity (Live PG + Express + Node-RED) | **PASS** | `10` concurrent identical POSTs -> `1` row; dual-fanout WS frames -> `1` row; post-ACK new alert -> `2` rows; rollback -> `0` extra rows. |
| `D1` Unit Test Coverage ([dep2d1_remediation.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L631-L746)) | **PASS** | Verifies `withAlertLock`, cross-device isolation, and post-ACK creation without live PG. |
| Physical Hardware HIL | **NOT EXECUTED** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` (synthetic telemetry & WS frames used). |
| Firmware Compilation | **NOT EXECUTED** | `FIRMWARE COMPILATION: NOT PERFORMED` |
| Docker Image Build | **NOT EXECUTED** | `DOCKER BUILD: NOT PERFORMED` |

> [!NOTE]
> **Clinical Scope:** All `STROKE_ALERT`, `LOW_BATTERY`, and `LEAD_OFF` payloads tested in `D1` are synthetic validation inputs verifying concurrency serialization, PostgreSQL transaction atomicity, and post-commit SSE/realtime emission only. Zero clinical or diagnostic efficacy claims are made.

---

## 2. Remediation Architecture (`DEFECT-D1` Closure)

In Phase 5D-DEP-2D, `createDebouncedAlert()` executed an unlocked `findFirst()` followed by `create()`, allowing concurrent branches from Node-RED's dual telemetry/alert fanout or overlapping HTTP requests to pass the debounce check simultaneously and insert duplicate unacknowledged `DeviceAlert` rows (`DEFECT-D1`).

In **DEP-2D.1**, `createDebouncedAlert()` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L314-L397)) enforces two-tier serialization plus post-commit event emission:

1. **Per-Process Promise Mutex (`withAlertLock`):** Serializes concurrent calls sharing `mutexKey = "${device.id}:${code}"` in-process ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L62-L82)) using a FIFO promise chain with deterministic map cleanup.
2. **PostgreSQL Transaction Advisory Lock (`pg_advisory_xact_lock`):** Inside `prisma.$transaction((tx) => runInClient(tx, true))` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L324-L368)), acquires `SELECT pg_advisory_xact_lock(hashtextextended(${advisoryLockKey}, 0::bigint))` where `advisoryLockKey = "alert:${device.id}:${code}"` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L320-L334)). This protects across multiple processes or workers while auto-releasing on commit or rollback.
3. **Post-Commit Realtime Emission:** `realtimeBus.emitToUser(..., 'device:alert', ...)` runs **only after** `$transaction(...)` resolves with a newly created `alert` row ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L382-L396)). Deduplicated (`null`) or rolled-back transactions emit zero events.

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
    REQ["Concurrent Alert Callers<br/>POST /ingest/telemetry &<br/>POST /ingest/alert"] --> MUTEX["withAlertLock(deviceId:code)<br/>In-Process FIFO Mutex"]
    MUTEX --> TX["prisma.$transaction(tx)<br/>pg_advisory_xact_lock(hashtextextended)"]
    TX --> CHECK{"Unacked Alert<br/>in 30s Window?"}
    CHECK -->|"Yes (Deduplicated)"| NULL["Return null<br/>0 DB writes, 0 emits"]
    CHECK -->|"No"| CREATE["tx.deviceAlert.create()"]
    CREATE -->|"Commit OK"| EMIT["realtimeBus.emitToUser()<br/>Post-Commit SSE Emit"]
    CREATE -->|"Tx Error / Rollback"| ROLLBACK["Lock Released<br/>0 extra rows, 0 emits"]
```

---

## 3. Code Anchors Verified

| Component | File & Line Anchor | Verified Behavior |
| :--- | :--- | :--- |
| Per-Process Mutex | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L62-L82) | `alertLocks` Map chains promises per `deviceId:code` and deletes entry when tail settles. |
| Advisory Lock + Debounce Query | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L314-L358) | Executes `pg_advisory_xact_lock(hashtextextended(...))` before `tx.deviceAlert.findFirst()` (`acknowledged: false`, `createdAt >= now - 30_000ms`). |
| Transaction Boundary & Unit Mock Compat | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L360-L380) | Runs inside `prisma.$transaction((tx) => runInClient(tx, true))` in production/PG; preserves unit-test spy/array-batching compatibility. |
| Post-Commit Emit | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L382-L396) | Guards `if (!alert) return null;` before invoking `realtimeBus.emitToUser(ownerId, 'device:alert', ...)`. |
| Telemetry & Alert Entrypoints | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L561-L594), [#L675-L704](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L675-L704) | Both `ingestTelemetry()` and `ingestAlert()` invoke `createDebouncedAlert()`. |
| Alert Acknowledgement | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1578-L1600) | `acknowledgeAlert()` sets `acknowledged: true`, clearing the active debounce filter for future alerts. |
| Node-RED Dual Fanout | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824), [#L288-L306](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L288-L306) | `sw-gateway-route` fans out concurrently to `http-post-telemetry` and `fn-fanout-alerts` -> `fn-eval-alerts`. |

---

## 4. Live Verification Results (`dep2d1_live_results.json`)

Recorded in [dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L52-L60):

| Test Case | Outcome | Measured Evidence |
| :--- | :---: | :--- |
| `D1-1` — `10` concurrent identical `POST /api/devices/ingest/alert` calls | **PASS** | `concurrent10CreatedRows: 1`, `concurrent10DedupCount: 9` (exactly `1` row persisted; `9` calls returned `deduplicated: true`). |
| `D1-2` — `2` dual-fanout WS/Node-RED frames on Device B | **PASS** | `dualFanoutBRows: 1` (concurrent `ingestTelemetry` + `ingestAlert` serialized cleanly to `1` `DeviceAlert` row). |
| `D1-3` — Cross-device lock isolation (Device A vs Device B) | **PASS** | `aRowsUnaffectedDuringB: 1` (Device B alert activity did not alter Device A's existing row count). |
| `D1-4` — Post-ACK new alert creation on Device A | **PASS** | `aRowsAfterAckAndNewAlert: 2` (acknowledging the first alert unlocked creation of the second `DeviceAlert` row). |
| `D1-5` — Transaction rollback atomicity | **PASS** | `rollbackExtraRows: 0` (failed transaction leaves `0` extra `DeviceAlert` rows and releases the advisory lock cleanly). |

---

## 5. Verdict & Restrictions

- **`D1` Remediation Verdict:** **`PASS`** — `DEFECT-D1` is closed with deterministic in-process + PostgreSQL transaction-level atomicity and post-commit event emission.
- **Overall Phase 5D-DEP-2D.1 Gate:** **`APPROVED WITH RESTRICTIONS`** (`PHYSICAL HARDWARE HIL: NOT PERFORMED`, `FIRMWARE COMPILATION: NOT PERFORMED`, `DOCKER BUILD: NOT PERFORMED`).
