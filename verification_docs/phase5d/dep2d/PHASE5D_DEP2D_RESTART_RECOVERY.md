# Phase 5D-DEP-2D — Restart, Crash Recovery & State Resilience Report (Doc 7 — HIGH PRIORITY)

**Audit Run Timestamp:** `2026-12-27T06:57:23.829Z` – `2026-12-27T06:59:44.728Z` (Stage G)  
**Target Stack:** Isolated `127.0.0.1` (`PG:15432` `pbl4_web_dep2d_test`, `qEEG:18001`, `Express:14000`, `Node-RED:11880`)  
**Stage G Verdict:** **FAIL / BLOCKED FOR PRODUCTION (`DEFECT-G1` HIGH, `DEFECT-G2` MEDIUM/HIGH)**  
**Overall Phase 5D-DEP-2D Gate:** **`NOT READY`** *(Honest Gate: `DEFECT-G1` HIGH, `DEFECT-H7` HIGH, `DEFECT-D1` MEDIUM, `DEFECT-E2` MEDIUM, `DEFECT-F-SWEEP` MEDIUM, `DEFECT-F-CLOSE` MEDIUM, `DEFECT-G2` MEDIUM/HIGH, `DEFECT-BIND` MEDIUM, `DEFECT-STATE-BOOT` MEDIUM, `DEFECT-CM08` LOW)*

---

## 1. Executive Summary

Stage G executed four live process kill/restart scenarios across the full stack to classify volatile state loss, reconstructible state, persistence gaps, duplicate command risks, and false-online hazards:

1. **Scenario 1 — Node-RED Restart (`11880`):** **EXPOSED CRITICAL RELIABILITY BUG `DEFECT-G1` (HIGH)**. When Node-RED restarts, its in-memory `gwSessionSeq` counter resets to `1`, whereas Express retains `lastHeartbeatSessionSeqByDevice` (`13` pre-kill) in memory ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L60)). After devices reconnect and send WS heartbeats, Node-RED sends `heartbeat_ack` over WS, **but Express silently drops the forwarded HTTP heartbeats as `STALE_SESSION`**, trapping PG `HardwareDevice.status` at `OFFLINE` (`connectionSource: "NONE"`) until `gwSessionSeq` catches up to `13`.
2. **Scenario 2 — Express Restart (`14000`):** **EXPOSED `DEFECT-G2` (MEDIUM/HIGH)**. User auth sessions survive in PostgreSQL `Session`, **but Express loses its entire in-memory `CommandTracker` (`maxRecords: 500`)**, causing `GET /api/devices/:id/commands/:commandId` to return `404` and device ACKs to return `UNKNOWN_COMMAND_ID` (`sdRecording` stays `false`). Meanwhile, PG retains `status: "STREAMING"` (`connectionSource: "NODERED"`), creating a **false-online** window across restarts.
3. **Scenario 3 — qEEG FastAPI Restart (`18001`):** Express seamlessly failed over to `ts_dsp_fallback` (`HTTP 200`, persisting epoch `5fff13b6-56a2-4aec-a21d-c478494e47ad`), held fallback immediately after FastAPI restarted due to the `60,000ms` circuit breaker ([qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L30)), and recovered to `python_qeeg_service` at **`58,647ms`** (`~58.6s`, `recoveryElapsedMs` in `dep2d_wave3_fghjk.json`). Note `/api/qeeg/health` still reports `HTTP 200 status="ok"` with `pythonServiceAvailable: false` during outage.
4. **Scenario 4 — Full Multi-Restart (`PG(15432) -> qEEG(18001) -> Express(14000) -> Node-RED(11880)`):** **PASS** post-boot recovery. After ordered startup, auth succeeded, telemetry restored PG `STREAMING` (`lastBatteryMv: 3944`), 2000-sample epoch `171a44df-2926-455e-b5de-c89db3ff7847` persisted with `engine: "python_qeeg_service"`, and `REC_START` reached `ACKNOWLEDGED` (`sdRecordingAfterAck: true`).

---

## 2. Restart & Recovery Failure Architecture Diagrams

### 2.1 `DEFECT-G1`: Node-RED `gwSessionSeq` Reset vs Express `lastHeartbeatSessionSeqByDevice`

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
    PRE["Pre-Restart State\nExpress Map: seq=13\nPG: OFFLINE/STREAMING"] -->|"Kill & Restart\nNode-RED :11880"| NR["Node-RED Boot\ngwSessionSeq = 0 (RAM)"]
    NR -->|"Device A & B Reconnect\nauth_result sessionSeq=1, 2"| HB["Device Sends WS Heartbeat\nNode-RED Replies heartbeat_ack"]
    HB -->|"POST /ingest/heartbeat\nsessionSeq=2"| EXP["Express Guard (1045-1058)\n2 < 13 -> STALE_SESSION"]
    EXP -->|"ignored: true\nNo PG Update"| PG["PG Stuck at OFFLINE\nconnectionSource=NONE\nFalse Offline Until seq >= 13"]
```

### 2.2 `DEFECT-G2` & Scenario 3 Circuit-Breaker Recovery Paths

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
    E_KILL["Express Restart\nRAM Cleared"] -->|"CommandTracker Lost"| E_CMD["GET /commands/:id -> 404\nACK -> UNKNOWN_COMMAND_ID\nsdRecording stays false"]
    E_KILL -->|"No Startup Sweep"| E_PG["PG Retains STREAMING\nFalse Online Risk"]
    Q_KILL["FastAPI :18001 Down"] -->|"ECONNREFUSED\npythonDownUntil = now+60s"| Q_CB["Circuit Open 60s\n/health=200 pyAvail=false\nanalyze-csv -> ts_dsp_fallback"]
    Q_CB -->|"FastAPI Restarted\nWait ~58.6s (58,647ms)"| Q_REC["Cooldown Expires\npython_qeeg_service Restored"]
```

---

## 3. Comprehensive 4-Scenario Recovery Matrix

| Dimension | Scenario 1: Node-RED Restart (`11880`) | Scenario 2: Express Restart (`14000`) | Scenario 3: qEEG FastAPI Restart (`18001`) | Scenario 4: Multi-Restart (`PG -> qEEG -> Express -> Node-RED`) |
| :--- | :--- | :--- | :--- | :--- |
| **Observed Outcome** | **FAIL (`DEFECT-G1`)** — Reconnect `sessionSeq=1,2` rejected as `STALE_SESSION` (`preKillSessionSeq: A=12, B=13`); PG stayed `OFFLINE` on HB until telemetry forced `STREAMING` (`3905 mV`); in-flight cmd `cmd-90d95db4...` went `SENT` -> `TIMEOUT`. | **FAIL (`DEFECT-G2`)** — User cookie valid, but `cmd-037777be...` poll returned `404`, ACK returned `UNKNOWN_COMMAND_ID`, `sdRecording=false`; PG stayed `STREAMING` (`NODERED`) while down & right after boot; telemetry recovered (`3933 mV`). | **PASS (w/ 60s CB caveat)** — Outage persisted `5fff13b6...` (`2000` samples, `ts_dsp_fallback`); immediate post-restart stayed `ts_dsp_fallback`; recovered to `python_qeeg_service` at `58,647ms` (`~58.6s`); `0` duplicate epochs. | **PASS** — Ordered startup recovered WS auth, telemetry (`STREAMING`, `3944 mV`), epoch `171a44df...` (`2000` samples, `python_qeeg_service`), and `REC_START` -> `ACKNOWLEDGED` (`sdRecordingAfterAck: true`). |
| **State Lost (Volatile)** | Node-RED `gwSessionsById`, `gwSessionByDevice`, `gwSessionSeq` (reset to `0`), `gwRateByDevice`, partial 4s `gwEpochByDevice`, `alertDebounce`, `cmdSeq`. | Express `CommandTracker` (`500` records), `sampleRingBuffers` (`2000`/device), `activeSessionsByCode` (`WS_DIRECT`), `lastHeartbeatSessionSeqByDevice`, `pythonDownUntil`. | Stateless per request; only in-flight `/analyze-csv` request during kill fails over to `ts_dsp_fallback`. | All volatile process state in Node-RED & Express (WS sessions, `CommandTracker`, ring buffers, partial 4s epoch, CB timers, `sessionSeq`). |
| **State Reconstructible** | WS sessions & rate metadata once devices re-auth & send telemetry; partial `<4s` epoch is permanently lost. | PG `Session`, `HardwareDevice`, `lastSeenAt`, `DeviceTelemetryLog`, `DeviceAlert`; telemetry & Node-RED WS sessions auto-recover. | Full Python DSP/ML capability restores automatically after FastAPI boots & `60,000ms` circuit-breaker cooldown expires. | Full PG persistence (`Users`, `Sessions`, `HardwareDevices`, `TelemetryLogs`, `Alerts`, `RecordingSessions`) + clean ordered topology recovery. |
| **State Needing Persistence** | `gwSessionSeq` (or monotonic epoch-ms/UUID session token instead of 1-based RAM counter) + optional partial epoch buffer if lossless capture required. | `CommandTracker` records (PG `HardwareCommand` table) so in-flight ACKs & `sdRecording` transitions survive Express restarts. | Provenance already persisted in `DeviceRecordingSession.qeegResultJson.engineSource` (`ts_dsp_fallback` vs `python_qeeg_service`). | `CommandTracker` + gateway `sessionSeq` for zero-gap command reconciliation across full-stack restarts. |
| **Duplicate Command Risk** | **HIGH** for non-idempotent commands (`REC_START`): device executed pre-kill, ACK lost on WS drop, Express timed out (`TIMEOUT`), operator retry re-executes. | **MODERATE-HIGH**: Express returns `404` / `UNKNOWN_COMMAND_ID`, masking execution status and prompting operator retry of `REC_START`. | **NONE** for qEEG compute (`0` duplicate epochs; Node-RED does not retry HTTP `200 ts_dsp_fallback`). | **MODERATE-HIGH** for commands in flight prior to shutdown; `0` duplicate epochs post-recovery. |
| **False Online / False Offline Risk** | **HIGH (False Offline + False Online)**: PG stays `ONLINE` during Node-RED outage; post-restart **`DEFECT-G1` drops valid heartbeats as `STALE_SESSION`**, trapping PG at `OFFLINE` (`connectionSource=NONE`) despite active WS session. | **HIGH (False Online)**: PG retains pre-restart `ONLINE`/`STREAMING` across Express restart even when direct WS clients dropped, until TTL (`6–11s`) or sweep runs. | **HIGH (Health Masking)**: `/api/qeeg/health` returns `HTTP 200 status="ok"` with `pythonServiceAvailable=false`, and CB holds fallback up to `60s` after Python recovers. | **MEDIUM (Boot Window)**: Between PG/Express boot and first heartbeat/TTL sweep, PG retains pre-crash `status`. |

---

## 4. Defect Registry & Remediation Plan

### `DEFECT-G1` (HIGH) — Node-RED `gwSessionSeq` Reset Causes Express `STALE_SESSION` Heartbeat Drop

- **File:** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L60), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1043-L1058)
- **Root Cause:** Node-RED `fn-handle-auth-result` generates `newSeq = (Number(global.get("gwSessionSeq")) || 0) + 1` in volatile RAM, which resets to `1` on every Node-RED restart. Express tracks `lastHeartbeatSessionSeqByDevice` in a separate volatile RAM `Map` and rejects any heartbeat where `input.sessionSeq < trackedSessionSeq` (`STALE_SESSION`).
- **Impact:** After any Node-RED crash/restart without an accompanying Express restart, **all reconnecting devices with prior `sessionSeq > 1` have their heartbeats silently ignored by Express** (`ignored: true, reason: "STALE_SESSION"`). Node-RED misleads the device with `heartbeat_ack`, while PostgreSQL leaves the device `OFFLINE` (`connectionSource: "NONE"`) until `gwSessionSeq` increments past the old Express high-water mark (`13` in Stage G).
- **Recommended Fix:**
  1. Replace the 1-based counter with a **monotonic gateway epoch-scaled sequence** (e.g., `Date.now() * 1000 + localSeq` or `gatewayBootEpochMs` combined with per-device monotonic sequence) or persist `gwSessionSeq` / `gatewayInstanceId` in PostgreSQL so restarts never regress below `trackedSessionSeq`.
  2. Scope `STALE_SESSION` comparisons by `(gatewayInstanceId, sessionSeq)` or monotonic timestamp epoch so a newly booted gateway instance supersedes stale pre-crash sequences cleanly.
- **Rollback Plan:** Revert `fn-handle-auth-result` seq generation in `flows.json` and `handleIngestHeartbeat()` comparison in `devices.service.ts` if legacy simulator tests expect small integers (`1, 2, ...`); note that `Date.now() * 1000` remains a positive safe integer (`< Number.MAX_SAFE_INTEGER`) compatible with `ingestHeartbeatSchema`.

### `DEFECT-G2` (MEDIUM/HIGH) — Express Restart Loses `CommandTracker` & Leaves Stale `STREAMING`/`ONLINE` Status in PG

- **File:** [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142), [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L510), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1006), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1154-L1158), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L11-L26)
- **Root Cause:** `commandTracker` is a pure in-memory singleton `Map` (`maxRecords: 500`) not backed by PostgreSQL, and `boot()` in `server/src/index.ts` does not reconcile stale `ONLINE`/`STREAMING` `HardwareDevice` rows on Express startup.
- **Impact:**
  1. Commands dispatched before Express restarts return `404` on status polling and `UNKNOWN_COMMAND_ID` when the device sends its ACK, preventing `sdRecording` from updating and inviting duplicate non-idempotent retries (`REC_START`).
  2. PG continues showing `status = "STREAMING"` / `"ONLINE"` after Express dies and restarts even if all direct WS clients were disconnected.
- **Recommended Fix:**
  1. Persist `CommandRecord` lifecycle (`PENDING`, `SENT`, `ACKNOWLEDGED`, `FAILED`, `TIMEOUT`) in a PostgreSQL `HardwareCommand` table with `expiresAt` indexing.
  2. In `boot()` ([index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L11-L26)), transition stale `WS_DIRECT` devices (`status IN ('ONLINE', 'STREAMING')`) to `OFFLINE` (`connectionSource: 'NONE'`) and mark expired in-flight commands as `TIMEOUT` / `FAILED`.
- **Rollback Plan:** Feature-flag DB-backed `CommandTracker` behind `COMMAND_TRACKER_PERSISTENCE=true` so rolling back reverts to in-memory `Map` without breaking API contracts.
