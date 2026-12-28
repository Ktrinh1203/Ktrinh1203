# Phase 5D-DEP-4C EEG Replay Guide

> **Final Gate:** `APPROVED WITH RESTRICTIONS`
> **Mandatory Flags:** `PHYSICAL_HIL = NOT PERFORMED` | `FIRMWARE_BUILD = DEFERRED` | `PRODUCTION_READINESS = NOT APPROVED`

## 1. Governance Baseline & Clinical Disclaimer

| Invariant | Verified Value |
| :--- | :--- |
| **Git Baseline** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits/pushes) |
| **Firmware & DB Isolation** | `0` firmware source edits, `0` Arduino library installs, `0` Prisma migrations |
| **F-001 Data Integrity** | Intact (`eeg_datasets.json` SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`; `communities.json` SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) |
| **External Backup** | `D:\Antigravity\Neurolink_V1.1_backups_dep4c_20261227T155631Z` (`icacls` exit `0`, `14/14` matched, `.env` excluded) |
| **Primary Tool** | [eeg_replay.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L1-L583) |

> **Zero Clinical Interpretation Notice:** Every object returned by [eeg_replay.mjs](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L209-L226) is tagged `replay: true`, `simulated: true`, `source: "REPLAY_FIXTURE"`, `fixtureSha256`, and `clinicalInterpretation: null`. Replay runs validate ingestion, decimation, framing, and qEEG provenance—never clinical diagnosis.

---

## 2. Deterministic Replay Pipeline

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
  CSV["Repo CSV Fixture (8ch or 10ch)"]
  Parse["parseAndValidateEegCsv (SHA-256 + REPLAY_FIXTURE)"]
  Chunk["chunkTo197BFrames (Decimation + 6x8 float32_le)"]
  WS["replayToDeviceWs (/ws/hardware)"]
  Ser["serializeCanonical8ChCsv (F3..T4)"]
  API["replayToQeegApi (POST /api/qeeg/analyze-csv)"]
  Prov["Provenance Guard (PYTHON_QEEG / TS_DSP_FALLBACK / ERROR)"]

  CSV --> Parse
  Parse --> Chunk
  Chunk --> WS
  Parse --> Ser
  Ser --> API
  API --> Prov
```

---

## 3. Built-In Repository Fixtures

Defined in [`REPO_FIXTURES`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L18-L34) and verified against disk sizes/row counts in `dep4c_preflight.json`:

| Fixture Key | File Path | Size (Bytes) | Data Rows | Columns | Nominal Rate | Decimation Factor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ads1299_500hz_sample.csv` | [ads1299_500hz_sample.csv](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/sample_data/ads1299_500hz_sample.csv) | `1,248,210` | `15,000` | `8` (`CH1..CH8`) | `500` Hz | `1` (effective `500` Hz) |
| `live_2ksps_short.csv` | [live_2ksps_short.csv](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/live_2ksps_short.csv) | `302,797` | `3,990` | `10` (`timestamp_s,sample_idx,CH1_uV..CH8_uV`) | `2,000` Hz | `4` (effective `500` Hz) |
| `live_capture_test.csv` | [live_capture_test.csv](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/live_capture_test.csv) | `141,101` | `1,494` | `10` (`timestamp_s,sample_idx,CH1_uV..CH8_uV`) | `500` Hz | `1` (effective `500` Hz) |

---

## 4. Validation, Decimation & Framing Rules

Implemented in [`parseAndValidateEegCsv`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L118-L227) and [`chunkTo197BFrames`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L261-L303):

1. **Header Classification (`#L60-L95`):** Accepts either 8 EEG channel columns (`CH1..CH8`, `CH1_uV..CH8_uV`, or `F3,F4,C3,C4,O1,O2,T3,T4`) or 10 columns (`timestamp_s`, `sample_idx`, followed by 8 EEG channels).
2. **Strict Numeric & Monotonicity Checks (`#L48-L58`, `#L145-L178`):** Every cell must match `STRICT_NUMBER_RE` and be finite (`Number.isFinite`). For 10-column captures, `timestamp_s` must be non-decreasing and `sample_idx` must be non-decreasing integers. Minimum row floor is `minRows = 32`.
3. **Sample Rate Cross-Check (`#L180-L203`):** When `timestamp_s` is present and `expectedRateHz` is provided, the median timestamp-inferred rate must agree within `15%` (`relDiff <= 0.15`), otherwise parsing fails fast.
4. **Decimation (`#L40-L46`):** `computeDecimationFactor(nominalRateHz)` enforces `[125, 16000]` Hz and computes `r > 500 ? Math.floor(r / 500) : 1`, matching firmware [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L357).
5. **197B Binary Packing (`#L261-L303`):** Groups decimated rows into chunks of `6` samples x `8` channels via `build197BFrame` and reports `droppedTrailingRows` when the row count is not divisible by `6`.

---

## 5. Replay Modes & Provenance Integrity

### 5.1 Supported Replay Modes

| Mode | Entry Function | Action & Output |
| :--- | :--- | :--- |
| `validate` / `frames` | [`loadRepoFixture`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L248-L256) + [`chunkTo197BFrames`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L261-L303) | Validates CSV, computes `fixtureSha256`, packs 197B frames in memory, prints deterministic summary JSON |
| `qeeg-api` | [`replayToQeegApi`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L319-L401) | Serializes canonical `F3..T4` CSV (`maxCsvTextLength: 1800000`), `POST`s to `/api/qeeg/analyze-csv` (`samplingRateHz` clamped `[50, 4000]`), verifies provenance |
| `ws-stream` | [`replayToDeviceWs`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L403-L446) | Connects `SimulatedDevice`, emits `telemetry` (`rate_sps` nominal, `sps` effective), streams up to `maxFrames` 197B frames |

### 5.2 Provenance Integrity Guard (`#L364-L384`)

[`replayToQeegApi`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L364-L384) refuses responses missing a valid `provenance` (`PYTHON_QEEG`, `TS_DSP_FALLBACK`, `DEGRADED`, `ERROR`) and throws a `Provenance integrity violation` if `provenance === "PYTHON_QEEG"` is ever returned alongside `degraded: true` or `engineSource !== "python_qeeg_service"`.

---

## 6. CLI Usage & Security Rules

Raw keys on the CLI (`--key` / `--device-key`) are **forbidden** ([`#L475-L477`](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/eeg_replay.mjs#L475-L477)). Use `--key-env <ENV_VAR>` for `ws-stream`.

```powershell
# Validate all 3 built-in repo fixtures offline
node tools/dep4c/eeg_replay.mjs --all-fixtures --mode validate

# Replay the 2000 Hz capture fixture as decimated 197B frames (max 10 frames)
node tools/dep4c/eeg_replay.mjs --fixture live_2ksps_short.csv --mode frames --max-frames 10

# Replay canonical 8ch CSV to Express /api/qeeg/analyze-csv
node tools/dep4c/eeg_replay.mjs --fixture ads1299_500hz_sample.csv --mode qeeg-api --api-url http://127.0.0.1:4000

# Stream fixture over /ws/hardware using environment-stored device key
$env:NEUROLINK_DEVICE_KEY = "<DEVICE_KEY>"
node tools/dep4c/eeg_replay.mjs --fixture live_2ksps_short.csv --mode ws-stream --ws-url ws://127.0.0.1:4000/ws/hardware --device-code NL-SIM-01 --key-env NEUROLINK_DEVICE_KEY --max-frames 10
```

---

## 7. Live Replay Verification Evidence (Wave 3)

Recorded in `dep4c_wave3_results.json` (`liveReplay`):

| Condition | HTTP Status | `provenance` | `degraded` | `engineSource` |
| :--- | :--- | :--- | :--- | :--- |
| **Python qEEG Service UP** (`:18001`) | `200` | `PYTHON_QEEG` | `false` | `python_qeeg_service` |
| **Python qEEG Service DOWN** | `503` | `ERROR` | `true` | `none` |
