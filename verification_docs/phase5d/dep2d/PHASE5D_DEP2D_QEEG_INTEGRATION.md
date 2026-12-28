# Phase 5D-DEP-2D — qEEG Integration Verification Report (Doc 5)

**Audit Run Timestamp:** `2026-12-27T06:46:49.361Z` – `2026-12-27T06:47:47.350Z` (Stage E)  
**Target Stack:** Isolated `127.0.0.1` (`PG:15432` `pbl4_web_dep2d_test`, `qEEG:18001`, `Express:14000`, `Node-RED:11880`)  
**Git HEAD:** `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`, zero repo source edits made)  
**Stage E Verdict:** **PASS WITH DEFECT (`DEFECT-E2` MEDIUM)**  
**Overall Phase 5D-DEP-2D Gate:** **`NOT READY`** *(Honest Gate: `DEFECT-G1` HIGH, `DEFECT-H7` HIGH, `DEFECT-D1` MEDIUM, `DEFECT-E2` MEDIUM, `DEFECT-F-SWEEP` MEDIUM, `DEFECT-F-CLOSE` MEDIUM, `DEFECT-G2` MEDIUM/HIGH, `DEFECT-BIND` MEDIUM, `DEFECT-STATE-BOOT` MEDIUM, `DEFECT-CM08` LOW)*

---

## 1. Executive Summary & Clinical Disclaimer

Stage E verified the end-to-end quantitative EEG (qEEG) processing pipeline across the **Node-RED gateway (`127.0.0.1:11880`)**, **Express API proxy (`127.0.0.1:14000`)**, **Python FastAPI qEEG service (`127.0.0.1:18001`)**, and **PostgreSQL persistence (`127.0.0.1:15432`)**.

- **Runtime Environment:** Real Python FastAPI service running under `.venv` Python `3.15.2` with `scikit-learn 1.9.1` loading a `1.8.0` model bundle (`InconsistentVersionWarning` emitted on startup; `modelLoaded: true`, `n1BenchmarkLoaded: true`, `ads1299SampleLoaded: true`, `n1BundleLoaded: false`).
- **Path 1 (Hardware Stream -> Node-RED -> Express -> Python FastAPI -> PostgreSQL):** **PASS**. Raw `rate_sps: 1000` stream was decimated to `500 Hz` (`decimationFactor = 2`), buffered to a 4-second epoch (`2,000` samples across 8 channels `F3,F4,C3,C4,O1,O2,T3,T4`), dispatched via `POST /api/qeeg/analyze-csv` with `x-nodered-secret`, processed by FastAPI (`HTTP 200`), and persisted to `DeviceRecordingSession` (`engineSource = "python_qeeg_service"`, `featureSchemaVersion = "py_v1_6ch10_asym6_wpli6_glob8"`, `80` features).
- **Path 2 (Multi-Profile & Multi-Rate Matrix):** **5/5 PASS** across all 4 clinical categories (`VASCULAR_STROKE`, `EPILEPSY_ICU`, `SLEEP_COGNITIVE`, `HARDWARE_BCI` at `500 Hz` and `HARDWARE_BCI_1000HZ` at `1000 Hz`). Non-canonical temporal channels `T3` and `T4` were deterministically dropped to yield `6` processed channels (`F3,F4,C3,C4,O1,O2`).
- **Negative & Health Matrix (`E_NEG1`–`E_NEG7`):** **7/7 executed**. Uncovered **`DEFECT-E2` (MEDIUM)** in [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L163-L170): `proxyJson()` returns `null` on `401`/`403` and `500`, causing Express to silently return `HTTP 200` with `ts_dsp_fallback` instead of failing closed or surfacing an upstream authentication/service error.

> [!IMPORTANT]
> **Clinical Scope & Non-Diagnostic Notice:** All qEEG metrics (`featureVector80`, `engineSource`, `clinicalCategory` triage flags) observed in this verification run are **technical pipeline validation outputs on synthetic/simulated 6-channel ADS1299 signals**. **No clinical diagnosis, medical efficacy, or diagnostic accuracy is claimed.**

---

## 2. Architecture & Dataflow Diagram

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
    DEV["ESP32 / Sim Device\n1000 Hz 8-ch Stream"] -->|"WS /ws/hardware\n197B Frames"| NR["Node-RED Gateway\nDecimate to 500 Hz\n4s Epoch = 2000 Rows"]
    NR -->|"POST /api/qeeg/analyze-csv\nx-nodered-secret"| EXP["Express qEEG Proxy\nqeeg.routes.ts"]
    EXP -->|"POST /api/qeeg/analyze-csv\nX-Qeeg-Internal-Token"| PY["FastAPI :18001\nDrop T3,T4 -> 6 ch\n80-Feature Vector"]
    PY -->|"200 python_qeeg_service"| EXP
    EXP -->|"401/403/500 or Network Err\nproxyJson() == null (DEFECT-E2)"| TS["TS DSP Fallback\nts_dsp_fallback (200)"]
    EXP -->|"JSON Analysis Result"| NR
    NR -->|"POST /api/devices/ingest/epoch\nx-nodered-secret"| PG["PostgreSQL :15432\nDeviceRecordingSession"]
```

---

## 3. Contract & Code Anchors Verified

| Layer | File & Anchor | Verified Contract Detail |
| :--- | :--- | :--- |
| Node-RED Rate Decimation | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70) | `computeEffectiveWsRate(rawRate)`: `r > 500 ? Math.floor(r / 500) : 1` (`1000 Hz` -> `decimationFactor = 2`, `effectiveRateSps = 500`). |
| Node-RED Epoch Buffer | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L460-L464) | `fn-buffer-epoch`: buffers `Math.round(cleanEffectiveRate * 4)` (`2,000` rows at `500 Hz`), hardcodes `clinicalCategory: "HARDWARE_BCI"`, sends `x-nodered-secret` to `${qeegBaseUrl}/api/qeeg/analyze-csv`. |
| Node-RED Epoch Persist | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L508) | `fn-wrap-epoch`: validates `2xx` JSON and `msg._epochMeta`, forwards to `POST /api/devices/ingest/epoch` with `csvSummary <= 61` lines and `qeegResultJson`. |
| Express qEEG Proxy | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L28-L33) | `PYTHON_UPSTREAM_TIMEOUT_MS = 15000`, `PYTHON_PROBE_TIMEOUT_MS = 1200`, `PYTHON_CIRCUIT_COOLDOWN_MS = 60_000`, `MAX_CONCURRENT_QEEG_JOBS = 4`, `MAX_QEEG_QUEUE_SIZE = 12`. |
| Express Auth & Fallback | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L133-L179) | `buildQeegInternalHeaders()` attaches `x-qeeg-internal-token`; `proxyJson()` catches `401`/`403` and any `!res.ok` and returns `null`, triggering `analyzeCsvTs()` fallback. |
| Express Ingest Epoch | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L634-L714) | `ingestEpoch()` writes `DeviceRecordingSession` to PostgreSQL and emits `device:session` on `realtimeBus`. |
| FastAPI Auth Guard | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L257) | `require_internal_token()`: deny-by-default (`503 QEEG_INTERNAL_TOKEN_UNCONFIGURED` if unset; `401 UNAUTHORIZED_INTERNAL_TOKEN` on mismatch). |
| FastAPI CSV Analysis | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2539-L2603) | `post_analyze_csv()`: accepts 4 `CLINICAL_CATEGORIES` (defaults unknown to `HARDWARE_BCI`), caps window at `30.0s`, drops non-canonical channels (`T3,T4`), returns `py_v1_6ch10_asym6_wpli6_glob8`. |

---

## 4. Test Execution Matrix & Observed Results

### 4.1 Path 1 — Node-RED 4-Second Epoch Ingestion (`SIM-DEP2D-A`)

| Metric / Field | Observed Value |
| :--- | :--- |
| Result | **PASS** (`sessionsBefore: 0` -> `sessionsAfter: 1`) |
| Persisted Session ID | `3f598ec6-d1d4-4ecc-b7f1-9d798469fc2b` |
| Title | `Node-RED 4s qEEG Epoch (SIM-DEP2D-A)` |
| Montage / Rate | `neurolink6` / `500` sps (decimated from `rate_sps: 1000`) |
| Channel Names (8 raw) | `["F3", "F4", "C3", "C4", "O1", "O2", "T3", "T4"]` |
| Sample Count / Duration | `2000` samples / `4` sec |
| `qeegEngineSource` | `python_qeeg_service` |
| `qeegFeatureSchemaVersion` | `py_v1_6ch10_asym6_wpli6_glob8` |
| `qeegClinicalCategory` | `HARDWARE_BCI` |
| `featureVectorLen` | `80` |
| Direct Express (`x-nodered-secret`) | `HTTP 200`, `engineSource: "python_qeeg_service"`, `featureSchemaVersion: "py_v1_6ch10_asym6_wpli6_glob8"` |

### 4.2 Path 2 — Clinical Profiles & Sampling Rate Matrix (`5/5 PASS`)

| Profile Test Case | HTTP | Engine Source | Schema Version | Rate (Hz) | Duration (s) | Rows (Orig / Analyzed) | Processed Channels | Dropped Channels | Features |
| :--- | :---: | :--- | :--- | :---: | :---: | :---: | :--- | :--- | :---: |
| `VASCULAR_STROKE` | `200` | `python_qeeg_service` | `py_v1_6ch10_asym6_wpli6_glob8` | `500` | `4` | `2000 / 2000` (`NONE`) | `F3,F4,C3,C4,O1,O2` | `T3,T4` | `80` |
| `EPILEPSY_ICU` | `200` | `python_qeeg_service` | `py_v1_6ch10_asym6_wpli6_glob8` | `500` | `4` | `2000 / 2000` (`NONE`) | `F3,F4,C3,C4,O1,O2` | `T3,T4` | `80` |
| `SLEEP_COGNITIVE` | `200` | `python_qeeg_service` | `py_v1_6ch10_asym6_wpli6_glob8` | `500` | `4` | `2000 / 2000` (`NONE`) | `F3,F4,C3,C4,O1,O2` | `T3,T4` | `80` |
| `HARDWARE_BCI` | `200` | `python_qeeg_service` | `py_v1_6ch10_asym6_wpli6_glob8` | `500` | `4` | `2000 / 2000` (`NONE`) | `F3,F4,C3,C4,O1,O2` | `T3,T4` | `80` |
| `HARDWARE_BCI_1000HZ` | `200` | `python_qeeg_service` | *(inherited py_v1)* | `1000` | `2` | `2000 / 2000` (`NONE`, max `30000`) | `F3,F4,C3,C4,O1,O2` | `T3,T4` | `80` *(2s epoch)* |

All 5 Path 2 payloads reported `isTruncated: false`, `missingValueCount: 0`, `invalidTimestampCount: 0`, `missingPrimaryChannels: []`, `physicalReference: null`, `impedanceAvailable: false`.

### 4.3 Negative, Auth & Health Matrix (`E_NEG1`–`E_NEG7`, `7/7` Executed)

| ID | Test Case | Status | Observed Evidence |
| :--- | :--- | :---: | :--- |
| `E_NEG1` | Short CSV (`<32` lines, 11 data lines) | **PASS** | FastAPI returned `400` (`"Tệp CSV cần tối thiểu 32 mẫu dữ liệu liên tục (hiện có 11 dòng)."`). Express returned `400` (TS fallback also rejects `<16` lines, so `silentTsFallbackOccurred: false` for 11 lines; note 16–31 line CSVs remain susceptible per `CM-07`). |
| `E_NEG2` | CSV with `NaN` / non-numeric cells (40 rows, 2 missing) | **PASS** | FastAPI & Express both returned `200` (`engineSource: "python_qeeg_service"`, `originalRowCount: 40`, `analyzedRowCount: 40`, `missingValueCount: 2`). |
| `E_NEG3` | Incomplete epoch (`<2000` samples in Node-RED buffer) | **PASS** | Not dispatched by `fn-buffer-epoch`; PG `sessionsBefore: 1` -> `sessionsAfter: 1`. |
| `E_NEG4` | Direct FastAPI missing/wrong `X-Qeeg-Internal-Token` | **PASS** | Missing token `401`, wrong token GET `401`, wrong token POST `401`. |
| `E_NEG5` | Express with wrong `QEEG_INTERNAL_TOKEN` | **OBS / DEFECT** | Express returned `HTTP 200` with `engineSource: "ts_dsp_fallback"` (`silentFallbackOnInternal403: true`) -> **`DEFECT-E2`**. |
| `E_NEG6` | FastAPI `500` / Down & Express Down | **OBS / DEFECT** | When FastAPI down: `/api/qeeg/health` returned `200` (`pythonServiceAvailable: false`, `engineSource: "ts_dsp_fallback"`). When FastAPI returned `500`: Express returned `200 ts_dsp_fallback` and persisted session `9958731b-bf97-4eb3-adb1-e43861a30389` (`sessionsBefore: 0` -> `1`). When Express down (`ECONNREFUSED`): Node-RED `fn-http-status-check` & `fn-wrap-epoch` dropped error (`sessionsAfterExpressDownCount: 1`). |
| `E_NEG7` | FastAPI & Express Health / OpenAPI / 404 | **PASS** | FastAPI `/api/qeeg/health` `200` (`modelLoaded: true`, `n1BenchmarkLoaded: true`, `ads1299SampleLoaded: true`, `n1BundleLoaded: false`), OpenAPI title `"Trạm Điện Não Định Lượng Lâm Sàng NeuroLink"`, unknown route `404`; Express health `200` (`pythonServiceAvailable: true`, `engineSource: "python_qeeg_service"`). |

---

## 5. Defect Registry & Remediation Plan

### `DEFECT-E2` (MEDIUM) — Silent Fallback to `ts_dsp_fallback` on FastAPI `401`/`403` and `500`

- **File:** [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L163-L170), [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L338-L356), [qeeg-dsp.engine.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L147-L148)
- **Root Cause:** `proxyJson()` treats upstream `401`/`403` (internal token mismatch) and `500` (Python service internal exception) identically to network outages by logging to console and returning `null`. Callers `/api/qeeg/analyze-case` and `/api/qeeg/analyze-csv` then fall through unconditionally to `analyzeCaseTsCached()` / `analyzeCsvTs()`, returning `HTTP 200` with `engineSource: "ts_dsp_fallback"` and `featureSchemaVersion: "ts_v1_6ch11_glob14"`. Additionally, `proxyJson()` returns `null` on `400` validation errors from Python (so `16–31` line CSVs rejected with `400` by Python silently succeed on TS fallback `MIN >= 16`).
- **Impact:**
  1. Misconfigured `QEEG_INTERNAL_TOKEN` in production is completely masked behind `HTTP 200` responses, silently downgrading ML+19ch spline analysis to the 6ch TS DSP fallback (`ts_v1_6ch11_glob14`).
  2. Internal Python `500` bugs during epoch ingestion are persisted as `DeviceRecordingSession` rows (`9958731b-bf97-4eb3-adb1-e43861a30389`) without alerting operators.
- **Recommended Fix:**
  1. Return a discriminated result from `proxyJson()` (e.g., `{ ok: true, data } | { ok: false, kind: 'AUTH_ERROR' | 'CLIENT_ERROR' | 'UPSTREAM_5XX' | 'NETWORK_ERROR', status, detail }`).
  2. Fail closed with `HTTP 502/503` (or surface `400` directly) on `AUTH_ERROR` (`401`/`403`) and `CLIENT_ERROR` (`400`/`422`), restricting automatic `ts_dsp_fallback` strictly to `NETWORK_ERROR` / circuit-open states (or explicit opt-in degradation header/flag).
  3. Align TS minimum CSV line threshold with Python (`32` rows) and pin `scikit-learn` / re-export joblib artifacts under a single runtime version to eliminate `InconsistentVersionWarning` (`1.8.0` vs `1.9.1`).
- **Rollback Plan:** Because `DEFECT-E2` is isolated to `proxyJson()` and its route handlers in [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L141-L179), reverting the single commit or toggling a `QEEG_STRICT_PROXY=false` env flag immediately restores legacy silent-fallback behavior without DB schema changes.

### Auxiliary Observations in Stage E Context

- **`CM-05` (Contract Constraint):** `NEUROLINK_QEEG_URL` in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L69-L73) must point to Express (`:14000` / `:4000`) rather than FastAPI (`:18001` / `:8001`), because `fn-buffer-epoch` sends `x-nodered-secret` whereas FastAPI requires `X-Qeeg-Internal-Token`.
- **`CM-06` (Env Default Gap):** Express `env.ts` allows empty `QEEG_INTERNAL_TOKEN` in non-prod, while FastAPI [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L250-L252) fails closed with `503 QEEG_INTERNAL_TOKEN_UNCONFIGURED`, silently triggering `DEFECT-E2` fallback if unconfigured in dev/test.
- **Hardcoded `clinicalCategory` in Node-RED:** [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L464) (`fn-buffer-epoch`) and [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L669) (`ingestEpoch`) both hardcode `clinicalCategory: "HARDWARE_BCI"` for live streaming epochs.

---

## 6. Cross-Reference Summary

- **Stage E Totals:** Path 1 `1/1 PASS`, Path 2 `5/5 PASS`, Negative/Health `7/7 executed` (`DEFECT-E2` observed on `E_NEG5` & `E_NEG6`).
- **Artifacts Grounded:** `dep2d_preflight_b.json`, `dep2d_wave2_cde.json`.
- **No repo source files were modified during this verification run.**
