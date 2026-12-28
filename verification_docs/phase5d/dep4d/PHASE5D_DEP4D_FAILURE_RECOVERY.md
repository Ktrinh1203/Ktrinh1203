# Phase 5D-DEP-4D: Failure & Recovery Verification (Scope E)

> **Final Gate Verdict:** `APPROVED WITH RESTRICTIONS`  
> **Mandatory Explicit Status Flags:**
> - **`SOFTWARE_E2E = PASS`** *(verified across Scopes A–F)*
> - **`SIMULATOR = USED`** *(`tools/dep4c/hardware_simulator.mjs` + `eeg_replay.mjs`)*
> - **`PHYSICAL_HIL = NOT PERFORMED`**
> - **`FIRMWARE_BUILD = DEFERRED`**
> - **`PRODUCTION_READINESS = NOT APPROVED`**

---

## 1. Overview

Scope **E** validated real OS process termination and restart resilience across all runtime dependencies (`Node-RED`, `Express`, `FastAPI qEEG`, `PostgreSQL 16.14`, browser `SSE` auth expiration, and abrupt hardware `TCP` socket drops) using [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs#L1253-L1455). Every assertion recorded in [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L89-L105) passed (`scopeE.passed: true`).

---

## 2. Recovery Architecture Diagram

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
    E1A["E.1 Node-RED Restart<br/>(:11880 stop/start)"] --> E1B["New gatewayBootId Issued<br/>Old Boot Rejected: STALE_SESSION"]
    E2A["E.2 Express Restart<br/>(:14000 stop/start)"] --> E2B["SSE Degrades -> Auto-Recovers<br/>404 COMMAND_LOST_AFTER_RESTART"]
    E3A["E.3 FastAPI qEEG Outage<br/>(:18001 stop/start)"] --> E3B["503 ERROR (No Silent Fallback)<br/>Cooldown Ends -> PYTHON_QEEG"]
    E4A["E.4 PostgreSQL Restart<br/>(:15432 fast stop/start)"] --> E4B["/live=200 & /ready=503<br/>Auto-Recovers /ready=200"]
    E5A["E.5 Cleared Auth Cookie<br/>+ SSE Reconnect Probe"] --> E5B["UI Shows Phiên hết hạn (401)<br/>0 Retries Over 2.5 s"]
    E6A["E.6 Abrupt WS TCP Drop<br/>(graceful: false)"] --> E6B["In-Flight MKR Fails Fast<br/>FAILED: DEVICE_DISCONNECTED"]
```

---

## 3. Detailed Failure & Recovery Scenario Results (`E.1` – `E.6`)

| ID | Fault Injected | Observed Intermediate Behavior | Recovery & Reconciliation Outcome | Measured Codes / Timings |
| :--- | :--- | :--- | :--- | :--- |
| **E.1** | **Node-RED Process Kill & Restart** (`127.0.0.1:11880`) | `SIM-DEP4D.A` disconnects before broker stop; Node-RED restarts cleanly on `:11880` and rotates epoch UUID | New `bootId` (`4c54ef62-45bb-4636-a37e-5ff531238251`) accepted (`ok: true`); replayed heartbeat with old `bootId` (`a1015884-9322-4926-8bec-cad560261f1b`) rejected | `e1_oldBootRejectedReason: "STALE_SESSION"` |
| **E.2** | **Express Process Kill & Restart** (`127.0.0.1:14000`) with open Chrome tab & pending `MKR` | Browser SSE degrades immediately (`Đang thử kết nối lại` / `Lỗi kênh thời gian thực`) | After Express restarts, browser SSE auto-recovers to `SSE Trực tiếp`; `SIM-DEP4D.A` reconciles to `OFFLINE`; prior in-memory command fails explicitly | `e2_sawSseDegraded: true`, `e2_reconciledStatus: "OFFLINE"`, `e2_oldCmdStatus: 404`, `e2_oldCmdErrorCode: "COMMAND_LOST_AFTER_RESTART"` |
| **E.3** | **FastAPI qEEG Outage & Restart** (`127.0.0.1:18001`, `QEEG_ALLOW_TS_FALLBACK=false`) | `POST /api/qeeg/analyze-csv` fails closed with `503` & `provenance: "ERROR"` (no silent fallback) | After FastAPI `:18001` restarts and Express circuit-breaker cooldown (`60 s` window polled up to `65 s` every `2000 ms`) clears, analysis recovers | `e3_outageStatus: 503`, `e3_recoveredProvenance: "PYTHON_QEEG"` |
| **E.4** | **PostgreSQL Fast Stop & Restart** (`127.0.0.1:15432`) without restarting Express | Express process stays alive: `/api/health/live` returns `200` while `/api/health/ready` returns `503` | Once `postgres.exe` restarts on `:15432`, `/api/health/ready` auto-recovers to `200` within `40 x 500 ms` poll budget without Express restart | `e4_liveDuringPgDown: 200`, `e4_readyDuringPgDown: 503`, `e4_readyRecovered: true` |
| **E.5** | **Session Cookie Cleared + SSE Reconnect** (via proxy bounce in Chrome) | `EventSource` triggers auth probe on reconnect | Probe receives `401`, UI displays `Phiên hết hạn (401)`, and client halts all `/realtime/stream` and `/auth/me` polling (`0` requests over `2500 ms`) | `e5_sseStoppedWith401: true`, `sseRetriesAfter401: 0` |
| **E.6** | **Abrupt Hardware TCP Drop** (`graceful: false`) during in-flight `MKR` | `POST /api/devices/:id/command` returns `SENT` before socket destroy | Express detects dropped WS socket within `400 ms` poll window and marks command `FAILED` | `e6_abruptDropErrorCode: "DEVICE_DISCONNECTED"` |

---

## 4. Source Implementation References

- **Gateway Epoch & Stale Session Guards:** [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json)
- **qEEG Circuit Breaker & Fail-Closed Provenance:** [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts)
- **Client SSE Auth-Stop & Reconnect Lifecycle:** [realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts), [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts)
- **Failure Recovery Runner & Results:** [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs#L1253-L1455), [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L89-L105)
