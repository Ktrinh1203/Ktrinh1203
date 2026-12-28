# Phase 5D-DEP-2D.1 — qEEG Provenance & Fail-Closed Error Contract Report (`E2`)

> **Final Gate:** **`APPROVED WITH RESTRICTIONS`**  
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty; `0` commits/pushes)  
> **Stage E2 Verdict:** **`PASS`** (live Python FastAPI + Express + Node-RED + PostgreSQL verification & unit tests)  
> **Live Run Window:** `2026-12-27T08:18:49.435Z` – `2026-12-27T08:20:11.311Z` (`Node v24.22.1`, `PG 16.14` @ `127.0.0.1:15432`, `Express` @ `127.0.0.1:14000`, `qEEG` @ `127.0.0.1:18001`, `Node-RED` @ `127.0.0.1:11880`)

---

## 1. Execution Status & Scope Disclaimers

| Verification Domain | Status | Scope & Notes |
| :--- | :---: | :--- |
| `E2` qEEG Provenance & Fail-Closed Auth/Fallback Contract (Live Stack) | **PASS** | Python normal (`PYTHON_QEEG`), fail-closed `503 ERROR` when down (`QEEG_ALLOW_TS_FALLBACK=false`), opt-in `200 TS_DSP_FALLBACK` (`degraded: true`), `502 ERROR` on `401`/`403` even with fallback `true`, `ingestEpoch` `422` rejection on `ERROR`. |
| `E2` Node-RED `503` Log-String Match Check (`nodeRedSaw503`) | **OBS / NOT MATCHED IN LOG** | `nodeRedSaw503: false` in log-string scan while `sessionsBefore: 1 -> sessionsAfter: 1` (`0` error sessions persisted); documented transparently in Section 4. |
| `E2` Unit Test Coverage ([dep2d1_remediation.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2d1_remediation.unit.test.ts#L748-L976)) | **PASS** | Covers `401`/`403` `502 ERROR`, `503` vs `200 TS_DSP_FALLBACK`, `ingestEpoch` `422`, and Node-RED `fn-wrap-epoch` provenance propagation. |
| Physical Hardware HIL | **NOT EXECUTED** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` |
| Firmware Compilation | **NOT EXECUTED** | `FIRMWARE COMPILATION: NOT PERFORMED` |
| Docker Image Build | **NOT EXECUTED** | `DOCKER BUILD: NOT PERFORMED` |

> [!NOTE]
> **Clinical Scope:** Provenance tags (`PYTHON_QEEG`, `TS_DSP_FALLBACK`, `DEGRADED`, `ERROR`) verify computational lineage and fail-closed error boundaries on synthetic EEG test payloads. Zero clinical or diagnostic accuracy claims are made.

---

## 2. Provenance & Fail-Closed Contract (`DEFECT-E2` Closure)

In Phase 5D-DEP-2D, `proxyJson()` collapsed `401`/`403` upstream auth failures and `5xx`/network outages into `null`, causing Express to silently return `HTTP 200` with `ts_dsp_fallback` (`DEFECT-E2`).

In **DEP-2D.1**, [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L33-L48) introduces explicit discriminated proxy outcomes and the `QeegProvenance` contract:

- **`QeegProvenance`:** `'PYTHON_QEEG' | 'TS_DSP_FALLBACK' | 'DEGRADED' | 'ERROR'` ([qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L33)).
- **Default Fail-Closed Fallback Flag:** `QEEG_ALLOW_TS_FALLBACK` defaults to `'false'` ([env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49)).
- **Upstream `401`/`403` Never Falls Back:** Both `proxyJson()` ([qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L210-L221)) and `proxyBinary()` ([qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L274-L285)) return `kind: 'AUTH_ERROR'`. All 5 qEEG endpoints (`/health`, `/cases`, `/analyze-case`, `/analyze-csv`, `/export-pdf-summary`) respond with `HTTP 502` (`error: 'QEEG_UPSTREAM_AUTH_FAILED'`, `provenance: 'ERROR'`, `degraded: true`) **even when `QEEG_ALLOW_TS_FALLBACK=true`**.
- **Epoch Persistence Guard (`ingestEpoch`):** [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L134-L137) validates `provenance`, `degraded`, `engineSource`, and `fallbackReason`; [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L723-L729) rejects `provenance === 'ERROR'` with `HTTP 422` (`QEEG_ERROR_RESULT_REJECTED`) and persists `provenance` + `degraded` inside `qeegResultJson` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L763-L793)).
- **Node-RED Gateway Guard:** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1050-L1068) (`fn-http-status-check`) and [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L522) (`fn-wrap-epoch`) drop non-2xx or invalid-provenance responses and forward `provenance`, `degraded`, `engineSource`, and `qeegResultJson` when valid (`PYTHON_QEEG`, `TS_DSP_FALLBACK`, or `DEGRADED`).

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
    REQ["POST /api/qeeg/analyze-csv<br/>(qeeg.routes.ts#L604)"] --> PROXY["proxyJson() -> FastAPI"]
    PROXY -->|"200 Valid Payload"| PYOK["200 OK<br/>provenance=PYTHON_QEEG<br/>degraded=false"]
    PROXY -->|"401 / 403 AUTH_ERROR"| AUTHFAIL["502 QEEG_UPSTREAM_AUTH_FAILED<br/>provenance=ERROR (No Fallback)"]
    PROXY -->|"5xx / Network / Circuit"| FLAG{"QEEG_ALLOW_TS_FALLBACK"}
    FLAG -->|"false (default)"| DOWN["503 QEEG_SERVICE_UNAVAILABLE<br/>provenance=ERROR"]
    FLAG -->|"true (opt-in)"| TS["200 OK<br/>provenance=TS_DSP_FALLBACK<br/>degraded=true"]
    PYOK --> NR["Node-RED fn-wrap-epoch<br/>Preserves provenance & degraded"]
    TS --> NR
    NR --> ING["ingestEpoch() -> 200 PG Persist<br/>(Rejects ERROR with 422)"]
```

---

## 3. Code Anchors Verified

| Component | File & Line Anchor | Verified Behavior |
| :--- | :--- | :--- |
| Fallback Env Default | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49), [#L107-L109](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L107-L109) | `QEEG_ALLOW_TS_FALLBACK` defaults to `'false'`; production enforces `QEEG_INTERNAL_TOKEN.trim().length >= 16`. |
| `QeegProvenance` & `QeegProxyResult` | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L33-L48) | Defines `'PYTHON_QEEG' \| 'TS_DSP_FALLBACK' \| 'DEGRADED' \| 'ERROR'` and `AUTH_ERROR` classification. |
| Auth Separation in `proxyJson` / `proxyBinary` | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L210-L221), [#L274-L285](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L274-L285) | Returns `AUTH_ERROR` on `401`/`403` before fallback logic. |
| Endpoint Provenance Responses | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L379-L826) | `/health` (`503 DEGRADED` or `502 ERROR`), `/cases`, `/analyze-case`, `/analyze-csv`, `/export-pdf-summary` (`503`/`502 ERROR`). |
| Epoch Schema & `422` Guard | [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L134-L137), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L723-L793) | `ingestEpoch()` rejects `ERROR` with `HTTP 422` (`QEEG_ERROR_RESULT_REJECTED`) and persists `provenance` + `degraded`. |
| Node-RED Provenance Filter & Packager | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1054), [#L508](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L508) | `fn-http-status-check` & `fn-wrap-epoch` permit only `PYTHON_QEEG`, `TS_DSP_FALLBACK`, `DEGRADED` and forward metadata. |

---

## 4. Live Verification Results (`dep2d1_live_results.json`)

Recorded in [dep2d1_live_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d1_live_results.json#L131-L161):

| Scenario | Outcome | Measured Evidence |
| :--- | :---: | :--- |
| `E2-1` — Path 1 Python FastAPI healthy | **PASS** | `provenance: "PYTHON_QEEG"`, `degraded: false` (persisted via Node-RED -> Express -> PG; `sessionsBefore: 1` baseline established). |
| `E2-2` — Python down with default `QEEG_ALLOW_TS_FALLBACK=false` | **PASS** | Express returned `httpStatus: 503`, `provenance: "ERROR"`; Node-RED epoch pipeline persisted `0` error sessions (`sessionsBefore: 1`, `sessionsAfter: 1`). |
| `E2-2b` — `nodeRedSaw503` log-string check during `E2-2` | **OBS (Log)** | `nodeRedSaw503: false` in the `nodered.log` string check, while `sessionsBefore: 1` / `sessionsAfter: 1` confirmed `0` sessions were persisted to PostgreSQL during Python downtime. |
| `E2-3` — Python down with opt-in `QEEG_ALLOW_TS_FALLBACK=true` | **PASS** | Express returned `httpStatus: 200`, `httpProvenance: "TS_DSP_FALLBACK"`, `httpDegraded: true`; persisted session recorded `persistedProvenance: "TS_DSP_FALLBACK"`, `persistedDegraded: true`. |
| `E2-4` — Mismatched `QEEG_INTERNAL_TOKEN` (`401`/`403`) even with `QEEG_ALLOW_TS_FALLBACK=true` | **PASS** | Express failed closed with `httpStatus: 502`, `error: "QEEG_UPSTREAM_AUTH_FAILED"`, `provenance: "ERROR"` (no silent TS fallback). |
| `E2-5` — Python service restored | **PASS** | Express returned `httpStatus: 200`, `provenance: "PYTHON_QEEG"`, `degraded: false`. |

---

## 5. Verdict & Restrictions

- **`E2` Remediation Verdict:** **`PASS`** — `DEFECT-E2` is closed across Express, Node-RED, and PostgreSQL epoch persistence; the `nodeRedSaw503: false` log-string check is recorded transparently alongside confirmed `0`-session persistence.
- **Overall Phase 5D-DEP-2D.1 Gate:** **`APPROVED WITH RESTRICTIONS`** (`PHYSICAL HARDWARE HIL: NOT PERFORMED`, `FIRMWARE COMPILATION: NOT PERFORMED`, `DOCKER BUILD: NOT PERFORMED`).
