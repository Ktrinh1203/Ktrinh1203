# Phase 5D-B — Orphan Dataset Reference Evidence Matrix

> **[GATE_STATUS: INVESTIGATION_COMPLETE — READY FOR REMEDIATION REVIEW]**
>
> **Evidence Basis:** All entries below are derived strictly from read-only inspection of `pbl4_web` (`PostgreSQL 16.14`, `default_transaction_read_only = on`), [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json), git history, and verified source code in `D:\Antigravity\Neurolink_V1.1`. Zero personal emails, passwords, `DATABASE_URL` strings, or `passwordHash` values are included.

**Document ID:** `NL-ARCH-P5DB-MAT-001`  
**Related Investigation Report:** [PHASE5D_B_ORPHAN_INVESTIGATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_ORPHAN_INVESTIGATION.md)  
**Related Remediation Proposal:** [PHASE5D_B_REMEDIATION_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_REMEDIATION_PROPOSAL.md)

---

## 1. Consolidated Side-by-Side Comparison Summary

| Dimension | `rec-48ea768e` | `rec-60c42a5e` | `rec-37783a0a` |
| :--- | :--- | :--- | :--- |
| **Sample UUID** | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` |
| **Created At** | `2026-12-05 03:57:59.601` | `2026-12-08 03:48:24.839` | `2026-12-08 03:50:00.375` |
| **Uploader (`role`/`status`)** | `dr_minh` (`USER` / `ACTIVE`) | `hoa_health` (`USER` / `ACTIVE`) | `hoa_health` (`USER` / `ACTIVE`) |
| **`subjectCode`** | `NL-_LVO` | `SIM-VASC-01` | `NL-LPHA` |
| **Category / Label** | `VASCULAR_STROKE` / `ISCHEMIC_STROKE` | `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` *(mismatch)* | `SLEEP_COGNITIVE` / `CONTROL` |
| **DSP Engine Path** | TS DSP fallback (`Spherical Geodesic`) | Python qEEG service (`Spline`) | Python qEEG service (`Spline`) |
| **UI Entrypoint** | Mobile UI ([EegPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625)) | Web UI ([QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2059)) | Mobile UI ([EegPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625)) |
| **Synthetic Case Source** | `case_ischemia_lvo` | `SIM-VASC-01` (`9b569cd`) | `case_healthy_alpha` ([app.py:L188](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L188), [qeeg-dsp.engine.ts:L341](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L341), [EegPage.tsx:L106, L2483](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L106)) |
| **Downstream Table Refs** | `0` across all `34` other tables | `0` across all `34` other tables | `0` across all `34` other tables |
| **Verified / `_meta` / Split** | Unverified / No `_meta` / `TRAIN` | Unverified / No `_meta` / `TRAIN` | Unverified / No `_meta` / `TRAIN` |
| **Primary Remediation** | Option 2: Archive snapshot + `SET "datasetId" = NULL` | Option 2: Archive snapshot + `SET "datasetId" = NULL` *(or Option 4 if dev noise purged)* | Option 2: Archive snapshot + `SET "datasetId" = NULL` |

---

## 2. Per-ID 9-Field Forensic Evidence Matrix

### 2.1 Orphan Reference #1 — `rec-37783a0a`

| Matrix Field | Verified Forensic Evidence |
| :--- | :--- |
| **`datasetId`** | `rec-37783a0a` |
| **Training sample** | `NeuralTrainingSample.id = 4e5e8efd-0036-491f-95dd-7fe0f32e205e`; `createdAt = 2026-12-08 03:50:00.375`; `uploader = hoa_health` (`USER` / `ACTIVE`); `subjectCode = NL-LPHA`; `clinicalCategory = SLEEP_COGNITIVE`; `groundTruthLabel = CONTROL`; `split = TRAIN`; `verifiedById = NULL`; `samplingRateHz = 500`; `channelsCount = 6`; `montage = ... -> 19 vị trí Spline`; `signalQualityScore = 0.977`; `dar = 0.049`, `bsi = 0.012`, `tar = 0.004`, `pri = 0.044`, `wpli = 0.654`; `deidentifiedConfirmed = true`; `tpaLockoutTriggered = false`; `spectralBandsJson` has NO `_meta`; `featureVectorJson` length `80`; `waveformPreviewJson = 78,409 B`. |
| **Parent dataset** | Missing. `EegDataset` table does not exist yet in `pbl4_web` (`8` migrations, `36` public tables); `0` matches in any `pbl4_web` table (`34` other tables scanned). |
| **Original JSON match** | **0 matches** in [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) (`4,976 B`, mtime `2026-12-19 12:39:36`, SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`), which holds only `rec-01`, `rec-02`, `rec-03`. |
| **Provenance** | Built-in synthetic case `case_healthy_alpha` ([app.py:L188](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L188), [qeeg-dsp.engine.ts:L341](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L341), [EegPage.tsx:L106, L2483](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L106)) saved via **Mobile UI** (`'case_healthy_alpha'.slice(-4).toUpperCase()` -> `'LPHA'` -> `NL-LPHA`, `ensureSavedForPatient` added `2026-12-08` in commit `306b8d0`) while Python qEEG service was online (`19 vị trí Spline`) on `2026-12-08 03:50:00.375`, **11 days before** commit `ef4cbca` (`2026-12-19 15:12:12 +0700`) added `eeg_datasets.json` disk persistence. Parent `rec-37783a0a` existed only in process RAM and was lost on server restart. |
| **Related code path** | [EegPage.tsx:L2625](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625) (`NL-${res.caseId.slice(-4).toUpperCase()}` -> `NL-LPHA`), [EegPage.tsx:L3088-L3103](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L3088-L3103) (`qeegApi.saveToPlatform`), [qeeg.routes.ts:L423-L464](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L423-L464), [app.py:L2036](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2036) (`19 vị trí Spline`), [neural-db.service.ts:L327-L355](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L327-L355). |
| **Risk** | **FK Blocker (High):** Causes `ALTER TABLE "NeuralTrainingSample" VALIDATE CONSTRAINT "NeuralTrainingSample_datasetId_fkey"` to fail in Phase 5D-B. **ML Hygiene (Low-Medium):** Unverified synthetic save missing `_meta` schema tracking. **Cross-Table Blast Radius:** `0` (`0` consultations, `0` Data Bank listings). |
| **Classification** | `Stale / Lost Pre-Persistence RAM Dataset Reference (Synthetic Dev/UI Test Save — Mobile + Python qEEG Online)` |
| **Recommended remediation** | **Option 2 (Recommended):** Export immutable pre-remediation snapshot, then execute `UPDATE "NeuralTrainingSample" SET "datasetId" = NULL WHERE "id" = '4e5e8efd-0036-491f-95dd-7fe0f32e205e';` *(Alternative: Option 4 archive & delete only if owner explicitly purges Dec 5/8 disposable dev test saves).* |

---

### 2.2 Orphan Reference #2 — `rec-48ea768e`

| Matrix Field | Verified Forensic Evidence |
| :--- | :--- |
| **`datasetId`** | `rec-48ea768e` |
| **Training sample** | `NeuralTrainingSample.id = 6f517cf1-9c6b-4272-892e-9b4e886634ad`; `createdAt = 2026-12-05 03:57:59.601`; `uploader = dr_minh` (`USER` / `ACTIVE`); `subjectCode = NL-_LVO`; `clinicalCategory = VASCULAR_STROKE`; `groundTruthLabel = ISCHEMIC_STROKE`; `split = TRAIN`; `verifiedById = NULL`; `samplingRateHz = 500`; `channelsCount = 6`; `montage = ... -> 19 vị trí Spherical Geodesic`; `signalQualityScore = 0.985`; `dar = 11.47`, `bsi = 0.3901`, `tar = 1.031`, `pri = 11.177`, `wpli = 0.5385`; `deidentifiedConfirmed = true`; `tpaLockoutTriggered = false`; `spectralBandsJson` has NO `_meta`; `featureVectorJson` length `80`; `waveformPreviewJson = 83,151 B`. |
| **Parent dataset** | Missing. `EegDataset` table does not exist yet in `pbl4_web`; `0` matches across all `34` other tables in `pbl4_web`. |
| **Original JSON match** | **0 matches** in [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) (`4,976 B`, mtime `2026-12-19 12:39:36`, SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`). |
| **Provenance** | Built-in synthetic case `case_ischemia_lvo` saved via **Mobile UI** while Python qEEG service was **offline** (triggering TypeScript DSP fallback `Spherical Geodesic`) on `2026-12-05 03:57:59.601`, **14 days before** commit `ef4cbca` (`2026-12-19 15:12:12 +0700`) added `eeg_datasets.json` disk persistence. Parent `rec-48ea768e` existed only in process RAM and was lost on server restart. |
| **Related code path** | [EegPage.tsx:L2625](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625) (`NL-${res.caseId.slice(-4).toUpperCase()}` -> `NL-_LVO`), [EegPage.tsx:L2704-L2734](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2704-L2734) (`saveToPlatformMut` at commit `e8eb7a3` on `2026-12-05 11:17:47 +0700` for verified physician `dr_minh` per [seed.ts:L104-L110](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L104-L110); `ensureSavedForPatient` at `L3088-L3103` was added later on `2026-12-08` in commit `306b8d0`), [qeeg.routes.ts:L423-L464](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L423-L464), [qeeg-dsp.engine.ts:L1939](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L1939) (`19 vị trí Spherical Geodesic`), [neural-db.service.ts:L327-L355](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L327-L355). |
| **Risk** | **FK Blocker (High):** Blocks `NeuralTrainingSample_datasetId_fkey` validation in Phase 5D-B. **ML Hygiene (Low-Medium):** Unverified TS-fallback synthetic save missing `_meta` schema tracking. **Cross-Table Blast Radius:** `0` (`0` consultations, `0` Data Bank listings). |
| **Classification** | `Stale / Lost Pre-Persistence RAM Dataset Reference (Synthetic Dev/UI Test Save — Mobile + TS DSP Fallback)` |
| **Recommended remediation** | **Option 2 (Recommended):** Export immutable pre-remediation snapshot, then execute `UPDATE "NeuralTrainingSample" SET "datasetId" = NULL WHERE "id" = '6f517cf1-9c6b-4272-892e-9b4e886634ad';` *(Alternative: Option 4 archive & delete only if owner explicitly purges Dec 5/8 disposable dev test saves).* |

---

### 2.3 Orphan Reference #3 — `rec-60c42a5e`

| Matrix Field | Verified Forensic Evidence |
| :--- | :--- |
| **`datasetId`** | `rec-60c42a5e` |
| **Training sample** | `NeuralTrainingSample.id = ecfecca8-2cd0-4b31-bf01-3c832c56ed3d`; `createdAt = 2026-12-08 03:48:24.839`; `uploader = hoa_health` (`USER` / `ACTIVE`); `subjectCode = SIM-VASC-01`; `clinicalCategory = VASCULAR_STROKE`; `groundTruthLabel = COGNITIVE_FATIGUE`; `split = TRAIN`; `verifiedById = NULL`; `samplingRateHz = 500`; `channelsCount = 6`; `montage = ... -> 19 vị trí Spline`; `signalQualityScore = 0.99`; `dar = 4.841`, `bsi = 0.257`, `tar = 0.581`, `pri = 5.354`, `wpli = 0.801`; `deidentifiedConfirmed = true`; `tpaLockoutTriggered = false`; `spectralBandsJson` has NO `_meta`; `featureVectorJson` length `80`; `waveformPreviewJson = 83,466 B`. |
| **Parent dataset** | Missing. `EegDataset` table does not exist yet in `pbl4_web`; `0` matches across all `34` other tables in `pbl4_web`. |
| **Original JSON match** | **0 matches** in [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) (`4,976 B`, mtime `2026-12-19 12:39:36`, SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`). |
| **Provenance** | Built-in synthetic case `SIM-VASC-01` (introduced in commit `9b569cd` on `2026-11-28 09:59:54 +0700`) saved via **Web UI** while Python qEEG service was online (`19 vị trí Spline`) on `2026-12-08 03:48:24.839`, **11 days before** commit `ef4cbca` (`2026-12-19 15:12:12 +0700`) added `eeg_datasets.json` disk persistence. Parent `rec-60c42a5e` existed only in process RAM and was lost on server restart. |
| **Related code path** | [QeegStudioPanel.tsx:L2059](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2059) (`matched?.subjectId` -> `SIM-VASC-01`), [QeegStudioPanel.tsx:L2124-L2162](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2124-L2162) (`saveToPlatformMutation`), [qeeg.routes.ts:L423-L464](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L423-L464), [app.py:L2036](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2036) (`19 vị trí Spline`), [neural-db.service.ts:L327-L355](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L327-L355). |
| **Risk** | **FK Blocker (High):** Blocks `NeuralTrainingSample_datasetId_fkey` validation in Phase 5D-B. **ML Hygiene (Medium-High):** Combines missing `_meta` schema version with **category/label mismatch** (`VASCULAR_STROKE` paired with `COGNITIVE_FATIGUE` despite stroke-range `dar=4.841`, `bsi=0.257`). **Cross-Table Blast Radius:** `0` (`0` consultations, `0` Data Bank listings). |
| **Classification** | `Stale / Lost Pre-Persistence RAM Dataset Reference (Synthetic Dev/UI Test Save — Web + Python qEEG Online + Label Mismatch)` |
| **Recommended remediation** | **Option 2 (Recommended for FK Unblock):** Export immutable pre-remediation snapshot, then execute `UPDATE "NeuralTrainingSample" SET "datasetId" = NULL WHERE "id" = 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d';` **plus** flag for ML exclusion (`verifiedById` remains `NULL`), **OR Option 4** archive & delete if owner chooses to purge Dec 5/8 disposable dev test saves. |
