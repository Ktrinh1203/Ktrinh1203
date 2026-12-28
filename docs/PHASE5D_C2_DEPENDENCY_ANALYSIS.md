# Phase 5D-C2 — Module Dependency & Downstream Impact Analysis

> **Gate Status:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**
>
> **Strict Read-Only Confirmation:** This Phase 5D-C2 dependency and impact analysis executed **zero** database writes, **zero** schema or migration modifications, **zero** JSON state edits, **zero** application code changes, and created **zero** archive files.

**Document ID:** `NL-ARCH-P5DC2-DEP-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`)  
**Companion Deliverable:** [PHASE5D_C2_PREFLIGHT_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C2_PREFLIGHT_REPORT.md)

---

## 1. Executive Summary & Dependency Risk Overview

This document completes **Task B** (complete module dependency classification for `datasetId` and the 3 orphan IDs `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) and **Task D** (deep downstream impact analysis across all 9 functional domains, ML dataset export/training pipelines, and `split × verifiedById × has_dataset` cohort distribution).

### Key Findings

1. **Zero Hard/Blocking Dependencies:** Across the entire codebase (`server/src/`, `server/scripts/`, `client/src/`, `qeeg_service/`, `mobile/`), **0** modules hold a hard/required dependency on `NeuralTrainingSample.datasetId`, and **0** hardcoded occurrences of `rec-48ea768e`, `rec-60c42a5e`, or `rec-37783a0a` exist.
2. **Nullable Dependency Only on Active Consumers:** Only **6** modules/files reference `NeuralTrainingSample.datasetId` at all, and all **6** handle `null` safely (`Nullable dependency`).
3. **Zero Export Payload Impact — Critical ML Exclusion Gap Identified:** `GET /api/neural-db/export` ([neural-db.service.ts:L485-L609](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L609)) omits `datasetId` completely from both CSV and JSONL outputs, meaning setting `datasetId = NULL` produces **zero** export payload change. However, `exportNeuralDataset` does **not** filter out `verifiedById = NULL` or `split = TRAIN` rows by default, leaving unverified rows (including `rec-60c42a5e` with its `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` label mismatch) eligible for export unless future safeguards are added.
4. **Schema Compatibility:** Can `datasetId` safely be set to `NULL` without schema modification? **YES** — nullable `VARCHAR(80)` / `character varying(80)`, zero schema change required.
5. **Target Record UUID `<->` `datasetId` Mappings:**
   - `6f517cf1-9c6b-4272-892e-9b4e886634ad` `<->` `rec-48ea768e` (`NL-_LVO`, `dr_minh`)
   - `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` `<->` `rec-60c42a5e` (`SIM-VASC-01`, `hoa_health`)
   - `4e5e8efd-0036-491f-95dd-7fe0f32e205e` `<->` `rec-37783a0a` (`NL-LPHA`, `hoa_health`)

**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    T["3 Target Rows<br/>datasetId -> NULL"] --> Q1["Backend & Migration<br/>Nullable dependency (4 files)<br/>No dependency found (4 files)"]
    T --> Q2["Frontend, Mobile & Python<br/>Nullable dependency (2 files)<br/>No dependency found (9 targets)"]
    T --> Q3["GET /api/neural-db/export<br/>Omits datasetId completely<br/>0 payload diff on NULL"]
    Q3 --> W["Safeguard Restriction<br/>verifiedById=NULL not excluded<br/>Require future verifiedOnly policy"]
```

---

## 2. Task B — Complete Module Dependency Matrix

### 2.1 Five-Label Classification Taxonomy

Every audited module and UI surface is classified using the exact 5-label dependency taxonomy below:

| Classification Label | Definition | Module Count Observed |
| :--- | :--- | :--- |
| **`No dependency found`** | Module neither reads, writes, validates, nor renders `NeuralTrainingSample.datasetId` or the 3 target IDs | `13` |
| **`Nullable dependency`** | Module reads, forwards, or types `datasetId` as optional/nullable (`string \| null \| undefined`) and degrades cleanly when `null` | `6` |
| **`Requires code adjustment`** | Module requires application-layer code changes before `datasetId` can safely be set to `NULL` | `0` |
| **`Requires schema adjustment`** | Module or constraint requires a database or Prisma schema change before `datasetId` can safely be set to `NULL` | `0` |
| **`Unresolved`** | Dependency behavior could not be determined from static or runtime inspection | `0` |

### 2.2 Complete Codebase Dependency Matrix

| Scope / Layer | Module / File | Exact Classification | Reference Surface & Null-Safety Behavior |
| :--- | :--- | :--- | :--- |
| Backend Service | [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | **`Nullable dependency`** | Selects and formats `datasetId` (`L38`, `L124`); `createNeuralSample` validates `datasetId` only when `!== null` (`L356`, `L403`, `L416`); `exportNeuralDataset` (`L485-L609`) omits `datasetId` entirely |
| Backend Service | [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts) | **`Nullable dependency`** | Coordinates atomic/compensated dual-write (`saveQeegAnalysisToPlatform`) linking newly created `EegDataset.id` to `NeuralTrainingSample.datasetId`; does not fail on historical `NULL` rows |
| Backend Service | [consultations.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts) | **`Nullable dependency`** | Enforces optional `datasetId` ownership (`OWNER_ONLY`) on `ConsultationTicket` creation (`L163-L171`); handles `datasetId = null` safely; `0` tickets reference target rows |
| Backend Service | [databank.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts) | **`No dependency found`** | Validates `DataBankListing.datasetId` against `EegDataset`; never queries `NeuralTrainingSample.datasetId`; `0` listings match target IDs |
| Backend Service | [self-service.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/self-service/self-service.service.ts) | **`No dependency found`** | `HealthCheckIn` links optionally to `neuralSampleId` (`L25-L47`), never reads `NeuralTrainingSample.datasetId`; `0` check-ins match target UUIDs |
| Backend Service | [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | **`No dependency found`** | Governs `EegDataset` ownership, consent grants, and audit logs (`L58-L249`); does not depend on `NeuralTrainingSample.datasetId` |
| Backend Service | [search.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/search/search.service.ts) | **`No dependency found`** | Does not query or index `NeuralTrainingSample.datasetId` or the 3 target dataset IDs |
| Migration Script | [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts) | **`Nullable dependency`** | Reads/reconciles `datasetId` as optional nullable pointer during JSON-to-PostgreSQL checks without requiring non-null values |
| Frontend API Types | [client/src/api/types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts) | **`Nullable dependency`** | Types `datasetId` on `NeuralTrainingSample` as nullable (`string \| null`) |
| Frontend Component | [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2257) | **`Nullable dependency`** | Reads `setSavedDatasetId(sample.datasetId ?? null)` at `L2257` and conditionally appends `&datasetId=...` at `L4553` (`savedDatasetId ? ... : ''`), rendering cleanly when `null` |
| Frontend Component | [NeuralDatabasePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/NeuralDatabasePanel.tsx) | **`No dependency found`** | Displays sample clinical categories, labels, splits, verification badges, and biomarkers without requiring `datasetId` |
| Frontend Component | [DataBankMarketplacePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/DataBankMarketplacePanel.tsx) | **`No dependency found`** | Operates on `DataBankListing` records; no dependency on `NeuralTrainingSample.datasetId` |
| Frontend Page | [ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx) | **`No dependency found`** | Manages `ConsultationTicket` workflows; unaffected by `NeuralTrainingSample.datasetId = NULL` |
| Frontend Page | [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx) | **`No dependency found`** | Hosts EEG vault and qEEG studio containers without hard dependency on `NeuralTrainingSample.datasetId` |
| Frontend Page | [MyHealthPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/MyHealthPage.tsx) | **`No dependency found`** | Renders `HealthCheckIn` and personal wellness timelines; no `NeuralTrainingSample.datasetId` dependency |
| Frontend Page | [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx) | **`No dependency found`** | Professional verification and review queues do not depend on `NeuralTrainingSample.datasetId` |
| Frontend Page | [AdminPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx) | **`No dependency found`** | Administrative moderation/verification panels do not query or require `NeuralTrainingSample.datasetId` |
| Mobile Page | [mobile/src/pages/EegPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/pages/EegPage.tsx) | **`No dependency found`** | Mobile EEG/qEEG workflow submits `POST /api/qeeg/save-to-platform`; no hardcoded dependency on `NeuralTrainingSample.datasetId` or orphan IDs |
| Python Microservice | `qeeg_service/` | **`No dependency found`** | Stateless DSP/qEEG computation service; zero database access and zero references to `NeuralTrainingSample.datasetId` or `rec-48ea768e`/`rec-60c42a5e`/`rec-37783a0a` |

### 2.3 Hardcoded String Scan Result

Scanning `server/src/`, `server/scripts/`, `client/src/`, `qeeg_service/`, and `mobile/` yielded **`0`** occurrences of `rec-48ea768e`, `rec-60c42a5e`, or `rec-37783a0a`.

---

## 3. Task D — Deep Impact Analysis Across All 9 Functional Domains

| # | Functional Domain | Impact of Setting `datasetId = NULL` on 3 Rows | Exact Code / Schema Evidence & Caveats |
| :--- | :--- | :--- | :--- |
| 1 | **`NeuralTrainingSample` Queries & CRUD** | **Zero breakage** | `getNeuralDbStats` (`L177-L248`), `listNeuralSamples` (`L250-L285`), and `getNeuralSampleById` (`L287-L301`) in [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) never filter or join on `datasetId`. `8` seeded rows already have `datasetId = NULL`. |
| 2 | **ML Training Dataset Construction (`exportNeuralDataset`)** | **Zero export payload change; unverified-row safeguard required** | `GET /api/neural-db/export` ([neural-db.service.ts:L485-L609](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L609)) **omits `datasetId` completely** from both JSONL (`L517-L541`) and CSV (`L556-L600`), so nulling `datasetId` causes zero byte diff in exports. **Critical Caveat:** `exportNeuralDataset` accepts only `clinicalCategory`, `split`, and `schemaVersion` (`L488-L493`) and **does not exclude `verifiedById = NULL` or `split = TRAIN` rows** unless query params explicitly filter. |
| 3 | **Dataset Splits (`TRAIN` / `VALIDATION` / `TEST` / `EXTERNAL_HOLDOUT`)** | **Zero split counts changed; `4` unverified `TRAIN` rows remain** | Nullifying `datasetId` keeps all `15` rows in their existing splits (`8` `TRAIN`, `2` `VALIDATION`, `2` `TEST`, `3` `EXTERNAL_HOLDOUT`). See Section 3.1 for exact `split × verifiedById × has_dataset` matrix. |
| 4 | **Provenance, `_meta` Schema & Label Integrity** | **Preserves waveforms/biomarkers; retains `legacy_unspecified` & label mismatch if Option 2 chosen** | All 3 target rows lack `spectralBandsJson._meta`, resolving to `engineSource = 'legacy_unspecified'` and `featureSchemaVersion = 'legacy_unspecified'` ([neural-db.service.ts:L102-L114](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L102-L114)). Row 2 (`rec-60c42a5e`) retains its label mismatch (`VASCULAR_STROKE` / `COGNITIVE_FATIGUE`) if kept in-table under Option 2. |
| 5 | **DataBank Marketplace** | **Zero impact** | `0` of `5` `DataBankListing` rows match the 3 orphan `datasetId` strings or 3 UUIDs; `databank.service.ts` does not read `NeuralTrainingSample.datasetId`. |
| 6 | **Clinical Consultations** | **Zero impact** | `0` of `4` `ConsultationTicket` rows reference the 3 orphan `datasetId` strings or 3 UUIDs (`ConsultationTicket_neuralSampleId_fkey` `ON DELETE SET NULL` targets `id`, not `datasetId`). |
| 7 | **EEG Vault & Access Control** | **Zero impact** | [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) holds only `rec-01`, `rec-02`, `rec-03`. Parent `EegDataset` objects for `rec-48ea768e`, `rec-60c42a5e`, and `rec-37783a0a` were lost in RAM before commit `ef4cbca`. |
| 8 | **qEEG Studio & Save-to-Platform Workflows** | **Zero impact** | [QeegStudioPanel.tsx:L2257,L4553](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2257) explicitly handles `sample.datasetId ?? null` and omits `&datasetId=` when null. `POST /api/qeeg/save-to-platform` ([qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts)) is already hardened for new writes by Phase 5D-C1. |
| 9 | **Reporting, Self-Service & Analytics** | **Zero impact** | `getNeuralDbStats` aggregates by `groundTruthLabel`, `clinicalCategory`, `split`, `verifiedById`, and biomarker averages — never `datasetId`. `HealthCheckIn` (`9` rows) has `0` matches to the 3 sample UUIDs. |

### 3.1 Verified `pbl4_web` `NeuralTrainingSample` Distribution (`split × verifiedById × has_dataset`)

The `15` rows currently in `pbl4_web` partition across `split`, verification status (`verifiedById IS NOT NULL`), and dataset linkage (`datasetId IS NOT NULL`) as follows:

| `split` | `verified` (`verifiedById IS NOT NULL`) | `has_dataset` (`datasetId IS NOT NULL`) | Row Count | Composition Notes |
| :--- | :--- | :--- | :--- | :--- |
| `TRAIN` | `true` (`t`) | `true` (`t`) | `3` | Seeded baseline rows linked to `rec-01`..`rec-03` |
| `TRAIN` | `true` (`t`) | `false` (`f`) | `1` | Seeded baseline row with `datasetId = NULL` |
| `TRAIN` | `false` (`f`) | `false` (`f`) | `1` | Seeded baseline unverified row (`ADS1299-FTG-12`, `datasetId = NULL`) |
| `TRAIN` | `false` (`f`) | `true` (`t`) | **`3`** | **Target orphan rows (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`)** |
| `VALIDATION` | `false` (`f`) | `false` (`f`) | `2` | Seeded baseline validation rows (`datasetId = NULL`) |
| `TEST` | `true` (`t`) | `false` (`f`) | `2` | Seeded baseline test rows (`datasetId = NULL`) |
| `EXTERNAL_HOLDOUT` | `true` (`t`) | `true` (`t`) | `1` | Seeded baseline external holdout row linked to `rec-01`..`rec-03` |
| `EXTERNAL_HOLDOUT` | `true` (`t`) | `false` (`f`) | `2` | Seeded baseline external holdout rows (`datasetId = NULL`) |
| **Total** | **`9` verified / `6` unverified** | **`7` linked / `8` NULL** | **`15`** | **Setting the 3 target rows to `NULL` shifts `TRAIN \| f \| t` (`3`) into `TRAIN \| f \| f` (`1 -> 4`)** |

---

## 4. Recommended Future ML Training Exclusion Policy *(Proposal Only — NOT Applied in Phase 5D-C2)*

Because `GET /api/neural-db/export` ([neural-db.service.ts:L485-L609](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L609)) currently omits `verifiedById` filtering and only checks `clinicalCategory`, `split`, and `schemaVersion`, future Phase 5D hardening should introduce explicit export/training safeguards (not applied during Phase 5D-C2 preflight):

1. **Require/Default `verifiedOnly=true` for Training Exports:** Expose a `verifiedOnly` query parameter on `GET /api/neural-db/export` (matching `listNeuralSamples` at `L257, L267`) and default training export pipelines to `verifiedOnly=true` (`verifiedById IS NOT NULL`), automatically excluding all `4` unverified `TRAIN` rows (the `3` target orphan rows + `ADS1299-FTG-12`).
2. **Enforce `schemaVersion` Consistency Filtering:** Reject or require explicit opt-in when `hasMixedSchemas === true` (`L514`, `L61-L64` in [neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L61-L64)), preventing `legacy_unspecified` rows (missing `_meta`) from mixing into versioned feature vectors.
3. **Quarantine or Purge Label-Mismatched Synthetic Row (`rec-60c42a5e`):** Regardless of Option 2 (`datasetId = NULL`) vs. Option 4 (archive + delete), ensure `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` (`VASCULAR_STROKE` / `COGNITIVE_FATIGUE`) cannot be verified or included in clinical stroke training sets without manual relabeling or removal.

---

## 5. Epistemic Separation: Facts, Assumptions, Unresolved Questions & Proposed Future Operations

### 5.1 Verified Facts

- Across `server/src/`, `server/scripts/`, `client/src/`, `qeeg_service/`, and `mobile/`, **0** hardcoded occurrences of `rec-48ea768e`, `rec-60c42a5e`, or `rec-37783a0a` exist, and **0** modules are classified as `Requires code adjustment`, `Requires schema adjustment`, or `Unresolved` for `NeuralTrainingSample.datasetId`.
- Exactly **6** codebase files hold a `Nullable dependency` (`neural-db.service.ts`, `qeeg-save.service.ts`, `consultations.service.ts`, `json-migration.lib.ts`, `client/src/api/types.ts`, `QeegStudioPanel.tsx:L2257,L4553`), and all remaining **13** audited backend/frontend/mobile/Python targets show `No dependency found`.
- `GET /api/neural-db/export` ([neural-db.service.ts:L485-L609](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L609)) omits `datasetId` from both JSONL and CSV exports and does not filter by `verifiedById` or exclude `TRAIN` rows when optional params are omitted.
- In `pbl4_web`, `NeuralTrainingSample` has `15` rows total (`8` `TRAIN`, of which `4` have `verifiedById = NULL`: `1` seeded `ADS1299-FTG-12` + the `3` target orphan rows; plus `VALIDATION|f|f`: `2`, `TEST|t|f`: `2`, `EXTERNAL_HOLDOUT|t|f`: `2`, `EXTERNAL_HOLDOUT|t|t`: `1`, `TRAIN|t|f`: `1`, `TRAIN|t|t`: `3`).

### 5.2 Engineering Assumptions

- **A1:** External scripts or offline Python ML notebooks consuming `GET /api/neural-db/export` rely solely on the documented CSV/JSONL columns (`sample_id`, `feature_schema_version`, `verified`, `f0..f79`) and do not expect a `dataset_id` column.
- **A2:** No unindexed external client outside this repository scrapes `NeuralTrainingSample.datasetId` directly from PostgreSQL without going through the repository's TypeScript API.

### 5.3 Unresolved Questions

- **Q1:** Should `GET /api/neural-db/export` default `verifiedOnly` to `true` (requiring an explicit `includeUnverified=true` flag for exploratory exports) or require explicit `verifiedOnly=true` from callers to avoid breaking existing admin export expectations?
- **Q2:** Will `ADS1299-FTG-12` (`TRAIN | verified=false | datasetId=NULL`) also remain unverified in `pbl4_web` alongside the 3 remediated rows, or undergo separate curation?

### 5.4 Proposed Future Operations *(NOT Executed in Preflight)*

- **P1:** Implement `verifiedOnly` query parameter on `exportNeuralDbQuerySchema` and `exportNeuralDataset` ([neural-db.service.ts:L485-L512](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L512)) as a dedicated safeguard patch before production ML export use.
- **P2:** Execute the owner-selected remediation (Option 2 `datasetId = NULL` or Option 4 archive + delete) only after immutable snapshot backup and explicit sign-off.
- **P3:** Proceed to Phase 5D-D FK activation (`NeuralTrainingSample_datasetId_fkey` `ON DELETE SET NULL`) once `0` orphan `datasetId` strings remain in PostgreSQL.

---

## 6. Final Gate Confirmation

**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**
