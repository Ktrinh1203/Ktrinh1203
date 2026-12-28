# NeuroLink — Phase 3 EEG Data Integrity, DSP Consistency & Consent Safety Report

> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Phase Executed:** Phase 3 (Web-First — zero `mobile/` edits, zero Prisma migrations, zero DSP algorithm rewrites, zero firmware edits, zero commits/pushes)  
> **Companion Specs:** [docs/EEG_FEATURE_SCHEMA_SPEC.md](./EEG_FEATURE_SCHEMA_SPEC.md) · [docs/EEG_CONSENT_GOVERNANCE_SPEC.md](./EEG_CONSENT_GOVERNANCE_SPEC.md)

---

## 1. Confirmed Findings & Root Causes

| Task | Issue Confirmed | Exact Location & Root Cause |
| :--- | :--- | :--- |
| **Task A (CSV)** | Silent CSV truncation at 4 layers | Client `QeegStudioPanel.tsx:2366` sliced `350,000` chars mid-line; `DataBankMarketplacePanel.tsx:193` sliced `120,000` chars; TS `qeeg-dsp.engine.ts:2078` capped `15,000` rows; Python `app.py:2439` capped `int(sfreq * 30.0)` (30s). Zero truncation warnings returned or displayed. |
| **Task B (DSP)** | Incompatible Python vs TS `featureVector80` | Python (`6ch×10 + 6 asym + 6 wPLI + 8 global`) diverges from TS (`6ch×11 + 14 global`) starting at **index 7**. No `featureSchemaVersion` persisted in `NeuralTrainingSample` or checked on export. |
| **Task C (Channels)** | `T3`/`T4` dropped or misassigned in 8→6 mapping | Both `app.py:693-699` and `qeeg-dsp.engine.ts:2174-2182` blindly assigned remaining columns (`T3`,`T4`, etc.) into unused primary `F3..O2` slots during Pass 2 positional fallback. |
| **Task D (Consent)** | Pre-checked `deidentifiedConfirmed`, DataBank gap & JSON store | `QeegStudioPanel.tsx:1944,2057,2111` defaulted `deidentifiedConfirmed` to `true` and `:2877` hardcoded `true` on patient handoff; `DataBankMarketplacePanel.tsx` had no checkbox; `databank.service.ts:115` never checked ownership of `datasetId`. |
| **Task E (`case_healthy_alpha`)** | `"Bất đối xứng năng l…"` on TS fallback | **Dual root cause:** (1) In `qeeg-dsp.engine.ts:730`, `phaseShift = idx * 0.37` shifts `C3` (`0.74 rad`) vs `C4` (`1.11 rad`) against `O1/O2`-dominated CAR (`26 µV` ~0 rad), producing `C3=6.96 µV` vs `C4=9.06 µV` and tripping `maxAsym >= 0.28` (`"Bất đối xứng năng lượng liên bán cầu"`); (2) `BrainWaveformViewer.tsx:1163,1239` capped `pillW <= 130` and hard-truncated `.slice(0, 19) + '…'`. UI never displayed `engineSource`. |

---

## 2. End-to-End Web EEG Data Flow

```text
Web File Input (.csv/.txt)
  └─▶ QeegStudioPanel.tsx (newline-safe <=350k chars + truncation warning)
        └─▶ POST /api/qeeg/analyze-csv (requireQeegAuthOrIngest + qeegComputeLimiter, <=2MB JSON)
              ├─▶ Python FastAPI (:8001) [py_v1_6ch10_asym6_wpli6_glob8] (<=30s duration cap)
              └─▶ TS Fallback (on outage) [ts_v1_6ch11_glob14] (<=15,000 rows cap)
                    └─▶ Returns analysis + engineSource + featureSchemaVersion + dataIntegrity + channelMapping
                          └─▶ User explicitly checks deidentifiedConfirmed (default false)
                                └─▶ POST /api/qeeg/save-to-platform
                                      ├─▶ eeg_datasets.json (metadata + ACL, no raw CSV)
                                      └─▶ PostgreSQL NeuralTrainingSample (featureVector80 + spectralBandsJson._meta)
                                            └─▶ GET /api/neural-db/export (?schemaVersion= + X-NeuroLink-Mixed-Schemas)
```

---

## 3. Python vs TypeScript DSP Comparison (Comparability Matrix)

| Aspect | Python (`qeeg_service/app.py`) | TypeScript (`qeeg-dsp.engine.ts`) | Affects Scientific Comparability? |
| :--- | :--- | :--- | :---: |
| High-pass / Low-pass | 4th-order Butterworth `filtfilt` (`0.5` / `min(45, 0.45*fs)`) | 2nd-order Biquad fwd-bwd (`min(0.5,0.1*fs)` / `min(45,0.42*fs)`) | **YES** |
| Notch 50 Hz guard | `sfreq > 105 Hz` | `sfreq > 110 Hz` (quality gate `>105`) | **YES** (106–110 Hz) |
| Welch PSD bin width | `df = 0.5 Hz` (`nperseg=1000` @500Hz) | `df ≈ 0.98 Hz` (`nfft=512` @500Hz) | **YES** |
| wPLI band & pairs | `1–13 Hz`, **7 pairs** | `1–30 Hz`, **5 pairs** | **YES** |
| `featureVector80` | `6ch×10 + 6 asym + 6 wPLI + 8 global` | `6ch×11 + 14 global` | **YES — Incompatible** |
| CUSUM trigger | `bsi > 0.15 \|\| dar > 3.5` | `bsi > 0.15 \|\| dar > 3.2 \|\| tpaLockout` | **YES** |
| Classifier | `TwoStageHierarchicalStrokeClassifier` + heuristics | Threshold heuristics / fixed demo scores | **YES** |
| `case_healthy_alpha` synth | Coherent phase across `C3/C4` | `phaseShift = idx * 0.37` (causes CAR asym!) | **YES** (demo artifact) |
| `case_ads1299_hardware` | Real CSV `ads1299_500hz_sample.csv` | Synthetic sine wave | **YES** (provenance) |
| Topomap interpolation | Perrin 1989 Spherical Spline (time domain) | Geodesic Gaussian kernel (scalar) | Visualization + spatial estimate |
| Annotation pill rendering | Server emits full `labelVi` | Client `BrainWaveformViewer` fixed in Phase 3 | Visualization only |

---

## 4. Minimal Changes Implemented (Zero DSP Rewrite, Zero DB Migration)

### Backend TS (`server/`)
- `server/src/modules/qeeg/qeeg-dsp.engine.ts`: Added `TS_ENGINE_SOURCE`, `TS_FEATURE_SCHEMA_VERSION`, `PY_FEATURE_SCHEMA_VERSION`, `dataIntegrity`, and `channelMapping`; blocked known non-canonical 10–20 leads (`T3`, `T4`, etc.) & duplicate canonical names from positional overwrite into `F3..O2`.
- `server/src/modules/qeeg/qeeg.routes.ts`: Attached `engineSource` & `featureSchemaVersion` on Python proxy responses and forwarded them in `saveToPlatformSchema`.
- `server/src/modules/neural-db/{neural-db.schemas,neural-db.service,neural-db.routes}.ts`: Stored `_meta: { engineSource, featureSchemaVersion }` inside existing `spectralBandsJson` (zero Prisma migration); exposed fields in `formatNeuralSample`; added `?schemaVersion=` filter, `X-NeuroLink-Mixed-Schemas` / `X-NeuroLink-Schemas` headers, and CSV/JSONL schema columns in `export`.
- `server/src/modules/eeg/eeg-access.service.ts` & `server/src/modules/databank/databank.service.ts`: Added read-only `assertDatasetOwnershipForListing()` blocking `POST /api/databank` when `datasetId` is missing or not owned by caller (`403 DATA_OWNER_CONSENT_REQUIRED`).

### Python qEEG (`qeeg_service/`)
- `qeeg_service/app.py`: Added `PY_ENGINE_SOURCE`, `PY_FEATURE_SCHEMA_VERSION`, `KNOWN_NON_CANONICAL_10_20`, `dataIntegrity` (capturing `originalRowCount` before 30s truncation), `channelMapping` (explicit `droppedChannels`, `missingPrimaryChannels`, `missingValueCount`, `invalidTimestampCount`), and blocked `T3`/`T4`/non-canonical positional overwrite.

### Web UI (`client/`)
- `client/src/api/{types,endpoints}.ts`: Optional `featureSchemaVersion`, `dataIntegrity`, `channelMapping`, `schemaVersion` export param.
- `client/src/features/eeg/BrainWaveformViewer.tsx`: Dynamic pill width (`120–280px`), removed 19-char mid-word clipping, 2-row stacking layout so `"Bất đối xứng năng lượng liên bán cầu"` renders cleanly with full tooltip.
- `client/src/features/eeg/QeegStudioPanel.tsx` & `PatientEegSummaryView.tsx`: Newline-safe `350k` slicing + persistent amber truncation/missing-value banners; explicit `Python qEEG Engine` vs **`TypeScript Fallback (không dùng mô hình Python ML)`** badge; dropped-channels notice; **`deidentifiedConfirmed` default/reset changed to `false`** with honest attestation copy; removed hardcoded `true` on patient handoff.
- `client/src/features/eeg/NeuralDatabasePanel.tsx`: Per-row/modal schema badges, mixed-schema warning banner, and `schemaVersion` export filter.
- `client/src/features/eeg/DataBankMarketplacePanel.tsx`: Newline-safe `120k` slicing + amber truncation banner + required unchecked `deidentifiedConfirmed` checkbox.

---

## 5. Tests & Verification

| Check | Result | Exit Code |
| :--- | :--- | :---: |
| `pytest qeeg_service/tests -q` | **PASS** — **17 passed, 3 warnings** (`11.59s`; `sklearn 1.8.0 → 1.9.1` version warning noted) | `0` |
| `npm.cmd test -w server` (incl. `phase3_eeg_integrity_and_consent.test.ts` 5/5) | **PASS** — **12/12 files, 78/78 tests** (`123.85s` on `pbl4_web_test`) | `0` |
| `npm.cmd run typecheck` (`server` + `client`) | **PASS** (0 errors) | `0` |
| `npm.cmd run build -w client` | **PASS** (`2031` modules) | `0` |
| Python `post_analyze_csv` smoke check (`F3,F4,C3,C4,T3,T4` + `NaN` + bad timestamp + `>30s`) | **PASS** — `droppedChannels: ['T3','T4']`, `missingPrimaryChannels: ['O1','O2']`, `limitType: 'DURATION_LIMIT'` | `0` |
| Live Playwright UI proof (`phase3_doctor_qeeg_fallback_fixed.png`) | **PASS** — `TypeScript Fallback (không dùng mô hình Python ML)` visible, full `"Bất đối xứng năng lượng liên bán cầu"` unclipped, `#save-qeeg-deid` defaults **unchecked (`false`)** | `0` |
| Live Playwright UI proof (`phase3_doctor_neural_db_schemas.png`) | **PASS** (after stacking schema chip beneath `MÃ MẪU` to eliminate table overflow) | `0` |
