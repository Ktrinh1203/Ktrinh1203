# Phase 5D-DEP-2B Epoch Integrity Report (`DEFECT-2`)

**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Focus:** Sample-Rate Decimation Alignment, Valid Rate Enforcement (`125..4000` SPS), Mid-Stream Rate Switch Buffer Reset, and 4-Second qEEG Epoch Integrity  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, zero commits/pushes)

---

## 1. Verified Facts

### 1.1 Firmware Decimation Contract (Read-Only Reference)
In [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L181-L186), `WifiWsLink::pushSample` decimates samples before packing 197-byte WebSocket frames so the stream stays `<= 500` SPS over Wi-Fi:
- Line `183`: `uint16_t decim = (sampleRateSps > 500) ? (sampleRateSps / 500) : 1;`
- Consequently, when the ESP32 advertises `rate_sps` of `1000`, `2000`, or `4000` in telemetry, the actual WebSocket sample rate transmitted over `/ws/hardware` is `500` SPS (`decim = 2, 4, 8`), whereas `250` SPS (`decim = 1`) and `500` SPS (`decim = 1`) remain `250` and `500` SPS respectively.

### 1.2 Root Cause & Fixed Calculation
Prior to DEP-2B, `fn-buffer-epoch` used raw `rate_sps` directly instead of the post-decimation effective WebSocket rate, causing 4-second epoch buffers at `rate_sps > 500` (e.g., `1000` or `2000` SPS) to accumulate `4000` or `8000` decimated samples (`8s` or `16s` of wall-clock EEG labeled as `4s`) and pass distorted `samplingRateHz` to `/api/qeeg/analyze-csv`.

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
    TEL["JSON Telemetry<br/>(rate_sps: 125..4000)"] --> RATE["computeEffectiveWsRate<br/>decim = r > 500 ? floor(r/500) : 1"]
    RATE -->|Valid| META["global hwEffectiveRateSps<br/>hwLastRateInvalid = false"]
    RATE -->|Invalid| DROP["hwLastRateInvalid = true<br/>Drop Samples & Epoch"]
    META --> FAN["fn-fanout-epoch -> link-in-epoch<br/>(cloned rows + _rateMeta)"]
    FAN --> BUF["fn-buffer-epoch<br/>(reset on rate change, 4s target)"]
    BUF --> CSV["POST /api/qeeg/analyze-csv<br/>-> fn-wrap-epoch -> ingest/epoch"]
```

---

## 2. Implemented Changes

### 2.1 Effective Rate Computation & Invalid-Rate Blocking
- **`fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)):**
  - Implements `computeEffectiveWsRate(rawRate)`: rejects non-finite values or rates outside `[125, 4000]`, sets `hwLastRateInvalid = true` and clears `hwEffectiveRateSps` / `hwDecimationFactor` when invalid.
  - When valid, computes `decim = r > 500 ? Math.floor(r / 500) : 1` and `effectiveRateSps = Math.round(r / decim)`.
  - Drops incoming binary sample batches whenever `hwLastRateInvalid === true` and attaches `_rateMeta` (`rawRateSps`, `decimationFactor`, `effectiveRateSps`) to outgoing `samples` messages.
- **`fn-fanout-epoch` -> `link-out-epoch` -> `link-in-epoch` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L832-L875), [L1002-L1016](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1002-L1016)):**
  - Clones each 8-channel row (`p.samples.map(r => r.slice())`) with `topic: "decoded_samples"` and forwards `rawRateSps`, `decimationFactor`, `effectiveRateSps`.

### 2.2 Epoch Buffering, Validation & Mid-Stream Rate Switch Reset
- **`fn-buffer-epoch` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L460-L478)):**
  - Rejects buffering immediately if `hwLastRateInvalid === true` or if `effectiveRateSps` is missing/outside `[125, 4000]`.
  - Validates `decoded_samples` rows (must be 8-element arrays of finite numbers) and caps oversized partial buffers (`targetSamples * 2` -> slice `-targetSamples`).
  - **Mid-buffer rate switch guard:** If `prevMeta.effectiveRateSps !== cleanEffectiveRate` while `buffer.length > 0`, discards the stale buffer segment before appending new samples so mixed-rate CSVs cannot occur.
  - **4-second window & flush floor:** Targets `Math.round(cleanEffectiveRate * 4)` samples (`2000` at `500` SPS, `1000` at `250` SPS, `3000` at `750` SPS); manual `inj-flush-epoch` ([L431-L458](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L431-L458)) requires at least `Math.min(64, targetSamples)` samples (`>=64` at `>=125` SPS) and drops empty/incomplete flushes.
  - Emits `{ filename, csvText, samplingRateHz: cleanEffectiveRate, clinicalCategory: "HARDWARE_BCI" }` along with `_epochMeta` (`durationSec = Number((epoch.length / cleanEffectiveRate).toFixed(3))`).

### 2.3 Downstream Packaging Guard
- **`fn-wrap-epoch` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L522)):** Re-verifies `_epochMeta` (`deviceCode` non-empty, `125 <= sampleRateSps <= 4000`, `sampleCount > 0`, `durationSec > 0`, `channelNames.length === 8`) before posting to `/api/devices/ingest/epoch`.

---

## 3. Tests Actually Executed

| Check | Exact Command / Context | Verified Cases | Exit Code |
|---|---|---|---:|
| DEP-2B Epoch Unit Tests (`DEFECT-2`) | `npx vitest run --config vitest.dep2b.config.ts` ([test file](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L464-L634)) | `500`->`500` (`2000` samples, `4s`), `1000`->`500` (`decim=2`, `2000`), `2000`->`500` (`decim=4`, `2000`), `4000`->`500` (`decim=8`, `2000`), `250`->`250` (`1000`), `750`->`750` (`3000`); rejects `-1`, `0`, `99999`, `NaN`, `'bad'`; rejects empty & `30`-sample flush; resets cleanly on `500`->`250` rate switch | `0` |
| Full DEP-2B & DEP-1 Suites + Build | `vitest.dep2b.config.ts` (`32/32`), `vitest.dep1.config.ts` (`16/16`), `npm run typecheck`, `npm run build` | All passed | `0` |
| Live Node-RED Runtime (`node-red@5.0.12`) | Isolated Boot Run 1 against mocked Express `/api/qeeg/analyze-csv` & `/api/devices/ingest/epoch` | `raw1000Sps_effective500_2000samples_4sec=true`, `raw2000Sps_effective500_2000samples_4sec=true`, `invalidRatesRejected_0_neg1_99999=true` | `0` |

---

## 4. Tests Not Executed

- **Real Python/TS qEEG DSP + PostgreSQL `DeviceRecordingSession` Persistence:** Live Express + PostgreSQL execution of `/api/qeeg/analyze-csv` -> `/api/devices/ingest/epoch` was not run (`PG_PROC=0`, `TCP_5432=False`).
- **Docker Container Epoch Pipeline Test:** Not executed (`dockerAvailable=false`).

---

## 5. Known Limitations

- **Single-Device Global Rate Context:** `hwActiveDeviceCode`, `hwLastRateSps`, `hwEffectiveRateSps`, `hwDecimationFactor`, and `hwLastRateInvalid` are stored in Node-RED `global` context rather than keyed per `deviceCode` (concurrent multi-device streaming is part of the `DEFECT-6` scope deferred to DEP-2C).
- **Integer Floor Decimation Alignment:** `fn-decode-esp32` assumes firmware `decim = floor(rate / 500)` from [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L183); e.g., `750` SPS yields `decim=1`, `effectiveRate=750`.

---

## 6. Remaining Blockers

- **PostgreSQL Offline:** Blocks verifying end-to-end `DeviceRecordingSession` storage and SSE `device:session` emission from `ingestEpoch` ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L615-L698)).
- **Docker Unavailable:** Blocks container runtime validation.
