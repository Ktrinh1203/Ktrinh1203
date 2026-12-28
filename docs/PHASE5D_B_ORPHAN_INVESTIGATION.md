# Phase 5D-B — Orphan Dataset Reference Investigation Report

> **[GATE_STATUS: INVESTIGATION_COMPLETE — READY FOR REMEDIATION REVIEW]**
>
> **Scope & Safety Confirmation:** Strictly read-only forensic investigation against `pbl4_web` (`PostgreSQL 16.14`), codebase (`D:\Antigravity\Neurolink_V1.1`), git history, and disk JSON state artifacts (`eeg_datasets.json`, `communities.json`). **Zero** code, Prisma schema, migrations, JSON files, backup artifacts, or database rows were modified. **Zero** remediation SQL or foreign-key constraints were executed.

**Document ID:** `NL-ARCH-P5DB-INV-001`  
**Investigation Target:** `NeuralTrainingSample.datasetId` orphan values (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) blocking Phase 5D-B FK activation (`NeuralTrainingSample_datasetId_fkey`) on `pbl4_web`.

---

## 1. Executive Summary

During Phase 5D-A foreign-key readiness inspection ([PHASE5D_A_FOREIGN_KEY_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_FOREIGN_KEY_READINESS.md)), three `NeuralTrainingSample` rows in `pbl4_web` were found referencing `datasetId` values (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) absent from `server/storage/state/eeg_datasets.json`.

This Phase 5D-B forensic investigation establishes with **100% empirical certainty**:

1. **Exact Affected Footprint:** Exactly **3** of `15` rows in `NeuralTrainingSample` are affected (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`), all created on `2026-12-05` and `2026-12-08`. The remaining `12` rows are baseline seeded samples created on `2026-11-27 22:56:23.703–.794` (`4` referencing `rec-01`/`rec-02`/`rec-03` and `8` with `datasetId = NULL`).
2. **Zero Downstream Cross-Table Impact:** Scanning all `35` non-migration public tables in `pbl4_web` confirms **0** references in `DataBankListing`, `ConsultationTicket`, `DeviceRecordingSession`, `CreditTransaction`, `Notification`, `Contribution`, `Post`, `Comment`, `VerificationAuditLog`, or any other table to either the 3 `datasetId` strings or the 3 `NeuralTrainingSample.id` UUIDs.
3. **Confirmed Root Cause (Split Persistence Window):** All 3 rows originated from built-in synthetic demonstration cases (`case_ischemia_lvo`, `SIM-VASC-01`, `case_healthy_alpha`) saved through the platform's `POST /api/qeeg/save-to-platform` workflow **11–14 days before** commit `ef4cbca` (`2026-12-19 15:12:12 +0700`) added disk persistence for `eeg_datasets.json`. Because `createPersonalDataset()` then wrote `rec-*` metadata strictly to process RAM while `createNeuralSample()` wrote synchronously to PostgreSQL, restarting the backend discarded the parent `EegDataset` objects in RAM while leaving the child `NeuralTrainingSample` rows persisted in PostgreSQL.
4. **Ongoing Orphan-Creation Risk:** Even today, **3 active backend paths** can generate new orphan `datasetId` references because application-layer validation is missing on `POST /api/neural-db/samples` and `POST /api/consultations`, and `POST /api/qeeg/save-to-platform` spans two stores without a unified transaction.

**Final Gate:** **`INVESTIGATION_COMPLETE — READY FOR REMEDIATION REVIEW`**

---

## 2. Target Database Identity & Engine-Enforced Read-Only Proof

All database queries ran exclusively against `pbl4_web` with PostgreSQL engine-level read-only enforcement via `PGOPTIONS="-c default_transaction_read_only=on"` combined with session-level `SET default_transaction_read_only = on;`.

| Verification Dimension | Verified Empirical Value |
| :--- | :--- |
| **`current_database()`** | `pbl4_web` |
| **`version()`** | `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit` |
| **`default_transaction_read_only`** | `on` |
| **`_prisma_migrations` count** | `8` (matches pre-5D-B baseline; Migration #9 not applied to `pbl4_web`) |
| **`pg_tables` (`public` schema)** | `36` (`35` application tables + `_prisma_migrations`) |
| **3-Row SHA-256 Fingerprint (Before == After)** | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` |
| **Write-Capable SQL Audit** | `0` `INSERT` / `UPDATE` / `DELETE` / `TRUNCATE` / `ALTER` / `DROP` / `CREATE` commands executed |
| **Cluster Shutdown Verification** | `pg_ctl.exe -D server\data\db stop -m fast` exited `0`; TCP `127.0.0.1:5432 = False`; `postgres.exe = 0`; `postmaster.pid = False` |

### 2.1 Before vs. After Table Counts & JSON Checksums

| Asset / Table | Initial Count / Size | Final Count / Size | Integrity Status |
| :--- | :--- | :--- | :--- |
| `NeuralTrainingSample` | `15` | `15` | Unchanged (`Before == After`) |
| `DataBankListing` | `5` | `5` | Unchanged (`Before == After`) |
| `ConsultationTicket` | `4` | `4` | Unchanged (`Before == After`) |
| `DeviceRecordingSession` | `2` | `2` | Unchanged (`Before == After`) |
| `User` | `7` | `7` | Unchanged (`Before == After`) |
| `CreditTransaction` | `32` | `32` | Unchanged (`Before == After`) |
| `Notification` | `21` | `21` | Unchanged (`Before == After`) |
| `Post` / `Comment` / `Contribution` | `4` / `3` / `2` | `4` / `3` / `2` | Unchanged (`Before == After`) |
| `VerificationAuditLog` | `10` | `10` | Unchanged (`Before == After`) |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) (`4,976 B`, mtime `2026-12-19 12:39:36`) | SHA-256 `F7DEBC6E...81EBAA` | SHA-256 `F7DEBC6E...81EBAA` | Unchanged (`F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`) |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) (`4,064 B`, mtime `2026-12-20 13:46:40`) | SHA-256 `681D1865...92F056E` | SHA-256 `681D1865...92F056E` | Unchanged (`681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`) |

---

## 3. Detailed Inspection of All 3 Affected `NeuralTrainingSample` Rows

All 3 affected rows share identical structural and governance characteristics that distinguish them from the `12` seeded training rows (`2026-11-27 22:56:23.703–.794`):

- **Verification Status:** `verifiedById = NULL` (unverified; never clinically reviewed or approved by a verified professional)
- **Dataset Split & Acquisition Specs:** `split = TRAIN`, `samplingRateHz = 500`, `channelsCount = 6`
- **Safety & Attestation Flags:** `deidentifiedConfirmed = true`, `tpaLockoutTriggered = false`
- **Schema Metadata Hygiene:** `spectralBandsJson` contains **no `_meta` block** (resolves to `legacy_unspecified` via [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L87-L98)), and `featureVectorJson` has length `80`

| Field | Row 1 (`rec-48ea768e`) | Row 2 (`rec-60c42a5e`) | Row 3 (`rec-37783a0a`) |
| :--- | :--- | :--- | :--- |
| **`NeuralTrainingSample.id`** | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` |
| **`datasetId`** | `rec-48ea768e` | `rec-60c42a5e` | `rec-37783a0a` |
| **`createdAt`** | `2026-12-05 03:57:59.601` | `2026-12-08 03:48:24.839` | `2026-12-08 03:50:00.375` |
| **Uploader (`role` / `status`)** | `dr_minh` (`USER` / `ACTIVE`) | `hoa_health` (`USER` / `ACTIVE`) | `hoa_health` (`USER` / `ACTIVE`) |
| **`subjectCode`** | `NL-_LVO` | `SIM-VASC-01` | `NL-LPHA` |
| **`clinicalCategory` / `groundTruthLabel`** | `VASCULAR_STROKE` / `ISCHEMIC_STROKE` | `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` *(label mismatch)* | `SLEEP_COGNITIVE` / `CONTROL` |
| **`montage` suffix** | `... -> 19 vị trí Spherical Geodesic` *(TS DSP fallback)* | `... -> 19 vị trí Spline` *(Python qEEG online)* | `... -> 19 vị trí Spline` *(Python qEEG online)* |
| **`signalQualityScore`** | `0.985` | `0.99` | `0.977` |
| **Biomarkers (`dar` / `bsi` / `tar` / `pri` / `wpli`)** | `11.47` / `0.3901` / `1.031` / `11.177` / `0.5385` | `4.841` / `0.257` / `0.581` / `5.354` / `0.801` | `0.049` / `0.012` / `0.004` / `0.044` / `0.654` |
| **`waveformPreviewJson` size** | `83,151 B` | `83,466 B` | `78,409 B` |
| **Built-in Synthetic Origin** | `case_ischemia_lvo` via Mobile UI | `SIM-VASC-01` via Web UI | `case_healthy_alpha` via Mobile UI |

### 3.1 Contrast With the 12 Seeded Baseline Rows

| Cohort | Row Count | Creation Window | `datasetId` Values | `_meta` / Verification Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Seeded Baseline Rows** | `12` | `2026-11-27 22:56:23.703–.794` | `4` linked to `rec-01`, `rec-02`, `rec-03`; `8` with `NULL` | Seeded reproducibly by Prisma seed; `rec-01`..`rec-03` exist in `eeg_datasets.json` |
| **Orphan Investigation Cohort** | `3` | `2026-12-05` & `2026-12-08` | `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a` | All `verifiedById = NULL`, all missing `_meta`, all synthetic UI test saves pre-`ef4cbca` |

---

## 4. 35-Table Cross-Reference Scan

Every application table (`35` non-migration public tables in `pbl4_web`) was scanned for any reference to:
- the `3` orphan `datasetId` values (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`), and
- the `3` `NeuralTrainingSample.id` UUIDs (`6f517cf1-9c6b-4272-892e-9b4e886634ad`, `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d`, `4e5e8efd-0036-491f-95dd-7fe0f32e205e`).

| Table / Domain | Matches to 3 `datasetId` Strings | Matches to 3 `sample.id` UUIDs | Impact Assessment |
| :--- | :--- | :--- | :--- |
| `DataBankListing` (`5` rows) | `0` | `0` | Zero marketplace packages reference these datasets/samples |
| `ConsultationTicket` (`4` rows) | `0` | `0` | Zero consultation tickets (`datasetId` or `neuralSampleId`) reference them |
| `DeviceRecordingSession` (`2` rows) | `0` | `0` | Zero hardware recording sessions link to them |
| `CreditTransaction` (`32` rows) | `0` | `0` | Zero ledger/escrow entries reference them |
| `Notification` (`21` rows) | `0` | `0` | Zero notifications reference them |
| `Post` (`4`), `Comment` (`3`), `Contribution` (`2`) | `0` | `0` | Zero social or contribution links |
| `VerificationAuditLog` (`10`) & Remaining `25` Tables | `0` | `0` | Completely isolated; zero cascading dependencies |

**Result:** **0** downstream references exist anywhere in the remaining `34` tables of `pbl4_web`.

---

## 5. Root Cause Timeline & Git/Disk Provenance Analysis

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    T1["2026-11-27<br/>12 baseline NeuralTrainingSample<br/>rows seeded (rec-01..03 + NULL)"] --> T2["2026-11-28 (9b569cd)<br/>SIM-VASC-01 & 6-ch topography<br/>added in qeeg_service/app.py"]
    T2 --> T3["2026-12-05 & 2026-12-08<br/>UI saves call POST /api/qeeg/save-to-platform<br/>creating rec-48ea768e, rec-60c42a5e, rec-37783a0a"]
    T3 --> S1["RAM-only datasetStore<br/>EegDataset held in memory ONLY<br/>(lost on server restart)"]
    T3 --> S2["PostgreSQL NeuralTrainingSample<br/>3 child rows persisted to disk<br/>with datasetId = rec-*"]
    S1 --> T4["2026-12-19 (ef4cbca)<br/>eeg_datasets.json disk persistence added<br/>(11-14 days AFTER the 3 saves)"]
    S2 --> O1["Result on pbl4_web<br/>3 orphan datasetId pointers<br/>with no parent on disk or backup"]
```

### 5.1 Forensic Provenance Breakdown

1. **`2026-11-27 22:56:23.703–.794` — Initial DB Seed:** `12` `NeuralTrainingSample` rows seeded cleanly (`rec-01`, `rec-02`, `rec-03`, and `NULL`).
2. **`2026-11-28 09:59:54 +0700` (Commit `9b569cd`):** `feat(eeg,qeeg): improve physician EEG dashboard clinical safety, signal integrity, and 6-ch topography` introduced built-in case `SIM-VASC-01` in [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py).
3. **`2026-12-05 03:57:59.601` (`rec-48ea768e`):** Verified physician `dr_minh` ([seed.ts:L104-L110](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L104-L110)) saved built-in synthetic case `case_ischemia_lvo` via **Mobile UI** ([EegPage.tsx:L2625](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625) computing `NL-${res.caseId.slice(-4).toUpperCase()}` -> `NL-_LVO` and calling `saveToPlatformMut` at [L2704-L2734](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2704-L2734), present at commit `e8eb7a3` on `2026-12-05 11:17:47 +0700`) while the Python qEEG service was offline, hitting the TypeScript DSP fallback (`19 vị trí Spherical Geodesic`, [qeeg-dsp.engine.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L1939)).
4. **`2026-12-08 03:48:24.839` (`rec-60c42a5e`):** User `hoa_health` saved built-in synthetic case `SIM-VASC-01` via **Web UI** ([QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2059) setting `subjectCode = SIM-VASC-01` and saving via [L2124-L2162](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2124-L2162)) while the Python qEEG service was online (`19 vị trí Spline`, [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2036)). Notably, `VASCULAR_STROKE` was saved with `COGNITIVE_FATIGUE` (label mismatch) and without `_meta`.
5. **`2026-12-08 03:50:00.375` (`rec-37783a0a`):** User `hoa_health` saved built-in synthetic case `case_healthy_alpha` ([app.py:L188](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L188), [qeeg-dsp.engine.ts:L341](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L341), [EegPage.tsx:L106, L2483](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L106)) via **Mobile UI** ([EegPage.tsx:L2625](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625) slicing `'case_healthy_alpha'.slice(-4).toUpperCase()` -> `'LPHA'` -> `NL-LPHA`, and saving via `ensureSavedForPatient` at [L3088-L3103](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L3088-L3103), added `2026-12-08 10:56:42 +0700` in commit `306b8d0`) while Python qEEG service was online (`19 vị trí Spline`).
6. **`2026-12-19 15:12:12 +0700` (Commit `ef4cbca`):** `perf(platform): eliminate rAF/RAM leaks, set 3m QR TTL, and fix P0-P2 review issues` introduced persistent disk storage at [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json). Prior to `ef4cbca`, `createPersonalDataset()` stored `rec-*` records only in an in-memory store. When the Node server restarted, those 3 in-memory parent `EegDataset` objects vanished permanently without ever reaching disk.

---

## 6. Complete Code Path Analysis (Creation, Consumption & Ongoing Risk)

### 6.1 Where the 3 Orphans Were Created & How They Are Consumed

| Stage | Code Location | Observed Behavior |
| :--- | :--- | :--- |
| **Mobile subjectCode & Save Trigger** | [EegPage.tsx:L106, L2483, L2625](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2625), [L2704-L2734](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L2704-L2734), [L3088-L3103](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx#L3088-L3103) | `NL-${res.caseId.slice(-4).toUpperCase()}` produced `NL-_LVO` (`case_ischemia_lvo`) and `NL-LPHA` (`case_healthy_alpha`); physician `dr_minh` saved via `saveToPlatformMut` (`L2704-L2734`, commit `e8eb7a3`), while general user `hoa_health` saved via `ensureSavedForPatient` (`L3088-L3103`, commit `306b8d0`). |
| **Web subjectCode & Save Trigger** | [QeegStudioPanel.tsx:L2059](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2059), [L2124-L2162](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2124-L2162) | `matched?.subjectId` set `SIM-VASC-01`; `saveToPlatformMutation` sent `analysis`, `saveCategory`, and `saveLabel` to `qeegApi.saveToPlatform`. |
| **Dual-Store Save Route** | [qeeg.routes.ts:L423-L464](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L423-L464) | Calls `createPersonalDataset()` (`L427-L437`, previously RAM-only, now JSON/Prisma repository) and then `createNeuralSample()` (`L439-L461`, PostgreSQL `NeuralTrainingSample`) with no cross-store transaction. |
| **TS Fallback vs. Python Montage** | [qeeg-dsp.engine.ts:L1939](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L1939) vs. [app.py:L2036](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2036) | Distinguishes `Spherical Geodesic` (`rec-48ea768e`, Python offline) from `Spline` (`rec-60c42a5e`, `rec-37783a0a`, Python online). |
| **Read / Export Behavior** | [neural-db.service.ts:L87-L148](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L87-L148) | `formatNeuralSample()` returns `row.datasetId` verbatim without joining `EegDataset`; missing `_meta` falls back to `'legacy_unspecified'`. |

### 6.2 Can the Current App Still Create Additional Orphan References? (**YES — 3 Active Paths**)

| # | Active Risk Path | Exact Code Location | Why It Can Still Create Orphans |
| :--- | :--- | :--- | :--- |
| **1** | **`POST /api/neural-db/samples`** | [neural-db.routes.ts:L40-L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L40-L45), [neural-db.schemas.ts:L21](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L21), [neural-db.service.ts:L329](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L329) | Accepts optional `datasetId` string (`1..80` chars) and writes `input.datasetId ?? null` directly to PostgreSQL with **zero existence check** against `IEegDatasetRepository`. |
| **2** | **`POST /api/consultations`** | [consultations.schemas.ts:L23](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts#L23), [consultations.service.ts:L168-L179](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts#L168-L179), [L210](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts#L210) | Validates `input.neuralSampleId` ownership (`L168-L179`), yet persists `input.datasetId ?? null` (`L210`) with **zero existence check** against `IEegDatasetRepository`. |
| **3** | **`POST /api/qeeg/save-to-platform`** | [qeeg.routes.ts:L423-L464](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L423-L464), [eeg-access.service.ts:L18-L20](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L18-L20), [json-eeg-dataset.repository.ts:L373-L384](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L373-L384) | Splits writes across `createPersonalDataset()` (`L427-L437`) and `createNeuralSample()` (`L439-L461`) without a unified PostgreSQL transaction; JSON store reset (`resetEegDatasetStore()`) or split-store failure still orphans `datasetId`. *(Contrast: `createDataBankListing` in [databank.service.ts:L119-L121](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts#L119-L121) explicitly validates via `assertDatasetOwnershipForListing`.)* |
