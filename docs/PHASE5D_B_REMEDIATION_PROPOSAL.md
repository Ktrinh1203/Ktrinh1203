# Phase 5D-B — Orphan Dataset Reference Remediation Proposal

> **PROPOSAL ONLY — NOT EXECUTED**
>
> **Execution Status:** **ZERO** SQL statements, **ZERO** schema migrations, **ZERO** code edits, and **ZERO** JSON or database mutations have been performed. This document evaluates remediation options and future guardrails for explicit human approval prior to Phase 5D-B execution.

**Document ID:** `NL-ARCH-P5DB-REM-001`  
**Investigation Gate:** `INVESTIGATION_COMPLETE — READY FOR REMEDIATION REVIEW`  
**Supporting Documents:**
- [PHASE5D_B_ORPHAN_INVESTIGATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_ORPHAN_INVESTIGATION.md)
- [PHASE5D_B_EVIDENCE_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_EVIDENCE_MATRIX.md)
- [PHASE5D_A_FOREIGN_KEY_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_FOREIGN_KEY_READINESS.md)

---

## 1. Decision Context & Empirical Constraints

The Phase 5D-B investigation confirmed that exactly **3** `NeuralTrainingSample` rows in `pbl4_web` (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) point to `EegDataset` records that were created only in RAM on `2026-12-05` and `2026-12-08` (prior to `ef4cbca` JSON persistence on `2026-12-19`) and permanently lost on server restart.

Three verified facts constrain remediation choice:
1. **No Source Recovery Exists:** The 3 parent `EegDataset` objects were never written to disk (`eeg_datasets.json` contains only `rec-01`, `rec-02`, `rec-03`) and `0` references exist in any of the other `34` tables of `pbl4_web`.
2. **No-Fabrication Rule (Phase 5A/5B Policy):** Reconstructing synthetic `EegDataset` rows (`ownerId`, `patientCode`, `recordedAt`, consent history) from partial child rows violates data provenance integrity.
3. **ML Dataset Hygiene Observation:** All 3 rows are unverified (`verifiedById = NULL`), lack `spectralBandsJson._meta`, and `rec-60c42a5e` exhibits a label mismatch (`VASCULAR_STROKE` paired with `COGNITIVE_FATIGUE`).

---

## 2. Evaluation of All 4 Remediation Options

### Option 1 — Restore or Reconstruct Missing Parent `EegDataset` Records *(NOT RECOMMENDED — INFEASIBLE WITHOUT FABRICATION)*

- **Mechanism:** Backfill 3 synthetic parent rows into `EegDataset` (or `eeg_datasets.json`) with IDs `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a` so the existing child `datasetId` pointers resolve.
- **Why True Restoration Is Impossible:** Before commit `ef4cbca` (`2026-12-19`), `createPersonalDataset()` persisted nothing to disk. Original `EegDataset` attributes (`patientCode` random digits `BN-****XX`, exact `title`, `clinicalNote`, `recordedAt` millisecond, `accessHistory`) do not exist in any database table, JSON file, or backup artifact.
- **Policy Violation:** Synthesizing missing parent records, `DATASET_REGISTERED` audit events, or clinical metadata creates fabricated provenance and directly violates the Phase 5A/5B no-fabrication invariant.
- **Verdict:** **Reject.**

### Option 2 — Archive Immutable Snapshot + Nullify `datasetId -> NULL` on the 3 Rows *(RECOMMENDED PRIMARY OPTION)*

- **Mechanism:**
  1. Export an immutable pre-remediation JSON/table snapshot of the 3 `NeuralTrainingSample` rows (preserving `id`, `datasetId`, `uploaderId`, `subjectCode`, `createdAt`, and full payload checksums) into the Phase 5D-B backup folder.
  2. Execute a scoped update inside a verified transaction:
     ```sql
     -- PROPOSAL ONLY — DO NOT EXECUTE WITHOUT HUMAN APPROVAL
     UPDATE "NeuralTrainingSample"
     SET "datasetId" = NULL
     WHERE "id" IN (
       '6f517cf1-9c6b-4272-892e-9b4e886634ad',
       'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d',
       '4e5e8efd-0036-491f-95dd-7fe0f32e205e'
     )
       AND "datasetId" IN ('rec-48ea768e', 'rec-60c42a5e', 'rec-37783a0a');
     ```
- **Why It Works:**
  - `NeuralTrainingSample.datasetId` is already nullable (`String? @db.VarChar(80)`, matching `8` of the `12` baseline seeded rows that already have `datasetId = NULL`).
  - Preserves all sample waveforms, biomarkers, and upload timestamps with **zero fabrication** and **zero cross-table breakage** (`0` downstream references exist).
  - Immediately unblocks `NeuralTrainingSample_datasetId_fkey` (`ON DELETE SET NULL`) validation in Phase 5D-B.
  - Because `verifiedById` remains `NULL`, ML training pipelines filtering `verifiedOnly = true` remain insulated from `rec-60c42a5e`'s label mismatch and missing `_meta`.
- **Verdict:** **Recommended Primary Option.**

### Option 3 — Retain Legacy References Without Activating FK / Defer via `NOT VALID` *(INTERIM SAFE OPTION ONLY)*

- **Mechanism:** Leave the 3 `datasetId` strings intact on `NeuralTrainingSample`. Either keep `NeuralTrainingSample_datasetId_fkey` deferred, or add it with PostgreSQL `NOT VALID` (enforcing referential integrity on *new* writes while skipping `VALIDATE CONSTRAINT` on the 3 legacy rows).
- **Pros:** Zero mutation to existing historical rows.
- **Cons:** Leaves broken dangling references in `pbl4_web`, keeps the Phase 5D-A/5D-B full FK validation gate incomplete (`schema.prisma` back-relation remains partially unvalidated), and causes any future Prisma or SQL join expecting valid `EegDataset` parents to return `null` matches.
- **Verdict:** **Interim fallback only** if the owner explicitly requires deferring data cleanup beyond Phase 5D-B.

### Option 4 — Archive & Delete Disposable Synthetic Dev Test Rows *(ALTERNATIVE IF OWNER PURGES DEV TEST NOISE)*

- **Mechanism:** Export the 3 rows to an immutable archive snapshot, then delete the 3 rows (`WHERE "id" IN (...)`) because all 3 are unverified (`verifiedById = NULL`), created from built-in synthetic cases (`case_ischemia_lvo`, `SIM-VASC-01`, `case_healthy_alpha`), lack `_meta`, and have `0` downstream dependencies (`0` consultations, `0` Data Bank listings).
- **Pros:** Eliminates unverified synthetic UI test clutter from `NeuralTrainingSample`, removes the `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` label mismatch on `rec-60c42a5e`, removes all 3 `_meta`-less rows, and unblocks `NeuralTrainingSample_datasetId_fkey` cleanly.
- **Cons:** Destructive row deletion from `NeuralTrainingSample` (even though backed by an archive snapshot and `0` foreign-key dependents). Should **only** be chosen if the project owner explicitly classifies the Dec 5 and Dec 8 saves by `dr_minh` and `hoa_health` as disposable dev/UI smoke-test artifacts.
- **Verdict:** **Viable clean-house alternative**, strictly gated on explicit owner confirmation that the 3 Dec 5/8 rows are disposable test saves.

---

## 3. Remediation Risk Comparison Matrix

| Evaluation Criterion | Option 1 (Reconstruct Parent) | Option 2 (Archive + Nullify `datasetId`) | Option 3 (Defer / `NOT VALID` FK) | Option 4 (Archive + Delete Rows) |
| :--- | :--- | :--- | :--- | :--- |
| **Data Integrity & No-Fabrication** | **FAIL** (fabricates missing metadata) | **PASS** (zero fabrication) | **PASS** (leaves stale strings) | **PASS** (archived before removal) |
| **Auditability** | **POOR** (synthetic audit trail) | **HIGH** (snapshot retains lost IDs) | **HIGH** (unchanged DB state) | **MEDIUM-HIGH** (archived off-table) |
| **ML Dataset Hygiene (`_meta` / Label Mismatch)** | **POOR** (keeps unverified rows + mismatch) | **MODERATE** (unverified; requires `verifiedOnly` filter or separate ML quarantine) | **MODERATE** (unverified; requires `verifiedOnly` filter) | **HIGH** (removes `rec-60c42a5e` mismatch & missing `_meta` rows) |
| **Phase 5D-B FK Activation (`VALIDATE CONSTRAINT`)** | Unblocks via synthetic rows | **UNBLOCKS CLEANLY** (`0` orphans) | **BLOCKED** (`VALIDATE CONSTRAINT` fails) | **UNBLOCKS CLEANLY** (`0` orphans) |
| **Reversibility** | Low (pollutes `EegDataset`) | **HIGH** (trivial restore from snapshot) | **HIGH** (no data change) | **HIGH** (restore `INSERT` from snapshot) |

---

## 4. Complementary Future Code Guardrails *(Proposal Only — NOT Implemented)*

Even after cleaning the 3 existing rows, the Phase 5D-B code audit identified **3 active paths** capable of generating new orphan references. Before enabling strict FK constraints and cutover, propose the following code guardrails:

| # | Target Code Path | Proposed Guardrail *(Not Yet Implemented)* |
| :--- | :--- | :--- |
| **G1** | `POST /api/neural-db/samples` ([neural-db.routes.ts:L40-L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L40-L45), [neural-db.service.ts:L329](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L329)) | Validate `input.datasetId` (when provided) against `IEegDatasetRepository.findById()` and verify ownership/consent before creating `NeuralTrainingSample` (mirroring `assertDatasetOwnershipForListing` in [databank.service.ts:L119-L121](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts#L119-L121)). |
| **G2** | `POST /api/consultations` ([consultations.schemas.ts:L23](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts#L23), [consultations.service.ts:L210](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts#L210)) | Validate `input.datasetId` (when provided) against `IEegDatasetRepository.findById()` and ownership/access rights inside `createConsultation()`, matching the existing `neuralSampleId` check at `L168-L179`. |
| **G3** | `POST /api/qeeg/save-to-platform` ([qeeg.routes.ts:L423-L464](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L423-L464)) | Post-cutover (`STATE_STORE_DRIVER=prisma`), wrap `createPersonalDataset()` and `createNeuralSample()` inside a single `prisma.$transaction()` so partial failures cannot leave child samples without parent `EegDataset` rows; prevent `resetEegDatasetStore()` ([eeg-access.service.ts:L18-L20](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L18-L20)) from running against non-test databases. |

---

## 5. Human Approval Decision Checklist (Required Before Any Phase 5D-B Execution)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    A["1. Owner Selects Option<br/>Option 2 (Nullify) vs Option 4 (Delete)"] --> B["2. Pre-Remediation Snapshot<br/>Export 3 rows + verify SHA-256"]
    B --> C["3. Execute Approved SQL<br/>on pbl4_web + verify 0 orphans"]
    C --> D["4. Enable G1-G3 Guardrails<br/>& Apply Migration #9 + FK VALIDATE"]
```

- [ ] **Decision 1 (Data Action):** Approve **Option 2** (Archive snapshot + `SET "datasetId" = NULL` on the 3 rows) **OR** explicitly approve **Option 4** (Archive snapshot + delete the 3 disposable synthetic dev test rows).
- [ ] **Decision 2 (ML Hygiene on `rec-60c42a5e`):** If Option 2 is chosen, confirm whether `rec-60c42a5e` (`VASCULAR_STROKE` / `COGNITIVE_FATIGUE` mismatch, no `_meta`) should remain unverified (`verifiedById = NULL`) or be quarantined/excluded from training exports.
- [ ] **Decision 3 (Code Guardrails G1–G3):** Approve implementing `datasetId` validation on `POST /api/neural-db/samples` and `POST /api/consultations`, plus unified Prisma transaction wrapping for `POST /api/qeeg/save-to-platform`.
- [ ] **Decision 4 (Phase 5D-B Migration Gate):** Confirm fresh `pbl4_web` backup snapshot and `0` orphans before running Migration #9 (`EegDataset`) and `NOT VALID` -> `VALIDATE CONSTRAINT` FK activation.
