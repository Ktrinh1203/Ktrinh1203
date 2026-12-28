# NeuroLink — EEG Feature Schema Specification

> **Document Version:** `1.0.0` (Phase 3 Baseline — Zero-Migration Spec)  
> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Status:** Active documentation of **current** schemas; **no breaking change applied to `featureVector80`**.  
> **Clinical Notice:** Neither engine's classification scores are clinically validated probabilities (`isCalibratedProbability: false`, `validationStatus: 'UNVALIDATED_FOR_CLINICAL_TRIAGE'`).

---

## 1. Engine Identifiers & Schema Versions

| Constant | Value | Engine File | Feature Vector Layout |
| :--- | :--- | :--- | :--- |
| `PY_ENGINE_SOURCE` | `python_qeeg_service` | `qeeg_service/app.py` | `6ch × 10 + 6 asym + 6 pairwise wPLI + 8 globals = 80` |
| `PY_FEATURE_SCHEMA_VERSION` | `py_v1_6ch10_asym6_wpli6_glob8` | `qeeg_service/app.py:89-92` | Canonical Python ML/DSP layout |
| `TS_ENGINE_SOURCE` | `ts_dsp_fallback` | `server/src/modules/qeeg/qeeg-dsp.engine.ts` | `6ch × 11 + 14 globals = 80` |
| `TS_FEATURE_SCHEMA_VERSION` | `ts_v1_6ch11_glob14` | `server/src/modules/qeeg/qeeg-dsp.engine.ts` | Fallback TypeScript heuristic layout |
| Legacy Unspecified | `legacy_unspecified` | Historical rows saved before Phase 3 | **Unknown** — inspect before training |

**Zero-Migration Storage Location:** `NeuralTrainingSample.spectralBandsJson._meta = { engineSource, featureSchemaVersion }`, keeping `featureVectorJson` as pure `number[80]`.

---

## 2. Channel Definitions & Hardware-to-qEEG Mapping

### 2.1 Canonical Processed Channels (6 Slots)
`ACTIVE_HARDWARE_CHANNELS = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2']`

| Slot Index | Label | Region | Homologous Pair |
| :-: | :---: | :--- | :--- |
| `0` | `F3` | Left Frontal | `F3–F4` (`[0, 1]`) |
| `1` | `F4` | Right Frontal | `F3–F4` (`[0, 1]`) |
| `2` | `C3` | Left Central | `C3–C4` (`[2, 3]`) |
| `3` | `C4` | Right Central | `C3–C4` (`[2, 3]`) |
| `4` | `O1` | Left Occipital | `O1–O2` (`[4, 5]`) |
| `5` | `O2` | Right Occipital | `O1–O2` (`[4, 5]`) |

### 2.2 8-Channel Hardware Stream (`neurolink6` / TI ADS1299)
`DEFAULT_8CH_NAMES = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4']` (`devices.service.ts:37`, `node_red/flows.json:527`, `hardware/src/protocol_codec.py:23`).

| Physical Electrode | Mapped qEEG Slot | Current Phase 3 Handling |
| :---: | :---: | :--- |
| `F3`, `F4`, `C3`, `C4`, `O1`, `O2` | Slots `0..5` | Directly processed (Pass 1 exact name match). |
| `T3`, `T4` (and `T7→T3`, `T8→T4` in Python) | **None** | **Explicitly listed in `channelMapping.droppedChannels`.** Blocked from Pass 2 positional overwrite into unused primary slots. |
| Other named 10–20 leads (`FP1`, `FP2`, `F7`, `F8`, `FZ`, `CZ`, `PZ`, `P3`, `P4`, `P7`, `P8`, `T5`, `T6`, `OZ`, `A1`, `A2`, `M1`, `M2`) | **None** | Explicitly recorded in `droppedChannels`; never silently relabeled as `F3..O2`. |
| Unlabeled generic columns (`CH1..CH6`, `col_0..`) | Open slots `0..5` | Allowed positional fallback when primary slot is unrecorded. |

### 2.3 Backward-Compatible Channel Metadata Structure (`channelMapping`)
```json
{
  "physicalChannels": ["F3", "F4", "C3", "C4", "T3", "T4"],
  "processedChannels": ["F3", "F4", "C3", "C4", "O1", "O2"],
  "droppedChannels": ["T3", "T4"],
  "missingPrimaryChannels": ["O1", "O2"],
  "physicalReference": null,
  "impedanceAvailable": false
}
```
- **Reference Electrode:** Common Average Reference (CAR) applied across valid recorded channels; **`physicalReference` is `null`** (not supplied by firmware/CSV headers).
- **Impedance:** **`impedanceAvailable: false`** (`impedanceKOhm` is always `null`; ADS1299 hardware only reports binary DC lead-off mask `loff_p`).

---

## 3. Sampling Frequency & Data Integrity Limits

- **Detection precedence:** Explicit manual override (`forceSamplingRate && samplingRateHz`) → monotonic `CSV_TIMESTAMP` (`>= 95%` positive deltas, `[50, 4000] Hz`) → `samplingRateHz` parameter → fallback `500 Hz`.
- **Hardware nominal rate:** `500 Hz` Wi-Fi/Serial (`250 Hz` BLE downsampled).
- **Current Processing Limits (Distinguished by Type):**
  - Client Web Upload Size Limit (`QeegStudioPanel.tsx`): `350,000` chars (newline-safe boundary slice + persistent warning banner).
  - Client DataBank Upload Size Limit (`DataBankMarketplacePanel.tsx`): `120,000` chars (newline-safe boundary slice + persistent warning banner).
  - Express JSON Body Limit (`app.ts:84`): `2 MB` (`csvText` max `1,800,000` chars).
  - TypeScript Fallback Row Limit (`qeeg-dsp.engine.ts`): `15,000` rows (`limitType: 'ROW_COUNT_LIMIT'`).
  - Python Service Duration Limit (`qeeg_service/app.py`): `int(sfreq * 30.0)` rows (`30.0 s`, `limitType: 'DURATION_LIMIT'`).

---

## 4. `featureVector80` Index-by-Index Structure (Incompatible Across Engines!)

### 4.1 `py_v1_6ch10_asym6_wpli6_glob8` (Python `app.py:1352-1396`)
| Index Range | Count | Definition |
| :--- | :-: | :--- |
| `0..59` | `60` | `6 ch × 10`: `[rel_delta, rel_theta, rel_alpha, rel_beta, rel_gamma, dar, tar, mobility, complexity, spectral_entropy]` (relative powers over `0.5–45 Hz`) |
| `60..65` | `6` | `3 pairs (F3-F4, C3-C4, O1-O2) × 2`: `[abs_delta_asym, signed_dar_asym]` |
| `66..71` | `6` | Pairwise wPLI (`1–13 Hz`): `(0,1), (2,3), (4,5), (0,2), (1,3), (2,4)` |
| `72..79` | `8` | `[mean_dar, mean_tar, mean_bsi, pri, wpli, alpha_peak_hz, quality_score, ap_alpha_grad]` |

### 4.2 `ts_v1_6ch11_glob14` (TypeScript `qeeg-dsp.engine.ts:1607-1640`)
| Index Range | Count | Definition |
| :--- | :-: | :--- |
| `0..65` | `66` | `6 ch × 11`: `[relDelta, relTheta, relAlpha, relBeta, relGamma, dar, tar, pri, hjorth.activity, hjorth.mobility, hjorth.complexity]` (shifts `F4` start from `10 → 11`!) |
| `66..71` | `6` | `[meanDar, meanTar, meanBsi, pri, wpli(1-30Hz,5-pair), alphaPeakHz]` |
| `72` | `1` | `signalQualityScore` |
| `73..75` | `3` | `bsiPairs[0..2].bsi` |
| `76..79` | `4` | `bandPowers.{delta, theta, alpha, beta}` (normalized `0.5–30 Hz`) |

---

## 5. Compatibility Rules (MUST Enforce Downstream)

1. **NEVER mix `py_v1_6ch10_asym6_wpli6_glob8` and `ts_v1_6ch11_glob14`** inside the same ML training, normalization, or benchmark split.
2. **Legacy rows (`legacy_unspecified`)** must be excluded from automated training exports until provenance is confirmed or signals are re-processed from archived raw files.
3. **Export API Enforcement (`GET /api/neural-db/export`):**
   - Pass `?schemaVersion=<version>` to export a homogeneous dataset.
   - When an unfiltered export contains `> 1` distinct `featureSchemaVersion`, Express sets `X-NeuroLink-Mixed-Schemas: true` and `X-NeuroLink-Schemas: <list>`.
   - CSV export emits `engine_source` and `feature_schema_version` immediately after `tpa_lockout` (`f0..f79` preserved untouched).
4. **Missing-Channel Policy:** Missing canonical primary slots remain zero-filled during DSP staging, recorded in `missingPrimaryChannels` and `unavailableChannels`, and **must never** be fabricated or populated by named non-canonical electrodes (`T3`/`T4`). When `recordedChannelCount < 4`, `usableDurationSec < 2.0`, or `dropoutOrSatCount >= 2`, `signalQuality.aiSuppressedByQuality = true`.
5. **Future Schema Migration (`v2` — Pending Approval):** Define a single versioned canonical `8ch` vector (`F3,F4,C3,C4,O1,O2,T3,T4`) backed by dedicated PostgreSQL columns (`engineSource`, `featureSchemaVersion`, `montageVersion`, `rawArtifactSha256`) and immutable object-storage raw EEG files (EDF+/BIDS).
