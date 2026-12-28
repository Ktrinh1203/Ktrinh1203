# Phase 5D-A Foreign Key Readiness & Pre-5D-B Remediation Plan

> **[GATE_STATUS: BLOCKED]**
>
> **Foreign Key Activation & Cutover Gate Status:** Phase 5D-A remains **`[GATE_STATUS: BLOCKED]`** because:
> 1. **Pre-5D-B Orphan Data Blocker on `pbl4_web`:** Read-only inspection of `pbl4_web` discovered **3 orphan `NeuralTrainingSample.datasetId` values** (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) that do **not** exist in `eeg_datasets.json`. Activating the `NeuralTrainingSample.datasetId -> EegDataset.id` foreign key on `pbl4_web` before resolving or quarantining these 3 rows is strictly blocked.
> 2. **Host Tooling Gate:** Native `pg_dump.exe` / `psql.exe` are unavailable on this Windows host (preventing literal Section 3 `pg_dump` execution; see [PHASE5D_A_ROLLBACK_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_ROLLBACK_VALIDATION.md)).
>
> **Schema Isolation Confirmation:** **ZERO** Phase 5D cross-table foreign keys were enabled during Phase 5D-A; all deferred `@relation` back-relations in [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1133) remain commented out, and `pbl4_web` was inspected strictly read-only.

**Document ID:** `NL-ARCH-P5DA-FKR-001`  
**Primary Evidence Artifacts:**
- [fk_readiness_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/fk_readiness_report.json) (`3,421 B`, SHA-256 `F7F8BE90DBCF2D4DBE6231CF0938C199B13997333A8ABC5E79D7B4040F5FDF0A`, `checkedAt: 2026-12-25T21:58:37.043Z`)
- [pre_rehearsal_db_baselines.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/pre_rehearsal_db_baselines.json) (`4,083 B`, SHA-256 `1EA18EADF189FAA2FAA188ABC4656CF0F9E2CDBB45451A13DAE3389194CAA185`)
- [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L840-L930) (`NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`)
- [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1075-L1140) (`DeviceRecordingSession`, `EegDataset` deferred back-relations)

---

## 1. Confirmation of Zero Phase 5D Foreign Key Activation

Inspection of [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1133) confirms that **zero** Phase 5D cross-table foreign keys are active:

- `EegDataset` (`L1129-L1133`) retains the explicit deferral comment (`// Deferred Phase 5D back-relations (enable ONLY after Stage 7/8 backfill verifies 0 orphans):`) with `neuralSamples`, `dataBankListings`, `consultationTickets`, and `deviceRecordingSessions` commented out.
- `NeuralTrainingSample.datasetId` (`L846`), `DataBankListing.datasetId` (`L882`), and `ConsultationTicket.datasetId` (`L923`) remain untyped nullable `String? @db.VarChar(80)` columns without `@relation` directives.
- `DeviceRecordingSession` (`L1075-L1094`) does not have a `datasetId` column yet.

---

## 2. Table-by-Table Readiness Audit: Staging vs. Read-Only `pbl4_web`

The table below compares `pbl4_web_phase5d_staging` (`9` migrations, `EegDataset` present with `3` rows: `rec-01`, `rec-02`, `rec-03`) against read-only `pbl4_web` (`8` migrations, `36` public tables, `eegDatasetTableExists: false`, `eegDatasetCount: 0`) from [fk_readiness_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/fk_readiness_report.json).

*(Note: On `pbl4_web`, `orphanCount` is reported as `null` in the raw JSON because `EegDataset` does not yet exist in `pbl4_web`; however, cross-referencing `distinctDatasetIds` against `server/storage/state/eeg_datasets.json` (`rec-01`, `rec-02`, `rec-03`) establishes exact orphan status.)*

| Table & Schema Location | `pbl4_web_phase5d_staging` Audit | Read-Only `pbl4_web` Audit | `pbl4_web` FK Readiness |
| :--- | :--- | :--- | :--- |
| **`NeuralTrainingSample.datasetId`** ([schema.prisma:L846](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L846)) | `columnExists: true` (`character varying`), `12` total rows, `4` non-null (`rec-01`, `rec-02`, `rec-03`), **`0` orphans**, `fkReady: true` | `columnExists: true` (`character varying`), `15` total rows, `7` non-null, `6` distinct IDs: `rec-01`, `rec-02`, `rec-03`, **`rec-37783a0a`**, **`rec-48ea768e`**, **`rec-60c42a5e`** | **BLOCKED — 3 ORPHAN IDs** (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e` absent from `eeg_datasets.json`) |
| **`DataBankListing.datasetId`** ([schema.prisma:L882](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L882)) | `columnExists: true` (`character varying`), `5` total rows, `3` non-null (`rec-01`, `rec-02`, `rec-03`), **`0` orphans**, `fkReady: true` | `columnExists: true` (`character varying`), `5` total rows, `3` non-null (`rec-01`, `rec-02`, `rec-03`) | **READY AFTER IMPORT** (`0` orphans once `eeg_datasets.json` is imported) |
| **`ConsultationTicket.datasetId`** ([schema.prisma:L923](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L923)) | `columnExists: true` (`character varying`), `4` total rows, `3` non-null (`rec-01`, `rec-02`, `rec-03`), **`0` orphans**, `fkReady: true` | `columnExists: true` (`character varying`), `4` total rows, `3` non-null (`rec-01`, `rec-02`, `rec-03`) | **READY AFTER IMPORT** (`0` orphans once `eeg_datasets.json` is imported) |
| **`DeviceRecordingSession`** ([schema.prisma:L1075-L1094](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1075-L1094)) | `columnExists: false` (`datasetId` absent), `2` total rows, `0` non-null | `columnExists: false` (`datasetId` absent), `2` total rows, `0` non-null | **REQUIRES SCHEMA ADDITION** (additive nullable `datasetId String? @db.VarChar(80)` + index in Phase 5D-B) |

### 2.1 Why `pbl4_web` Differs from Staging on `NeuralTrainingSample`

`pbl4_web_phase5d_staging` was seeded cleanly via Prisma seed (`12` `NeuralTrainingSample` rows referencing only `rec-01`, `rec-02`, `rec-03`), whereas `pbl4_web` accumulated `3` extra rows (`15` total vs `12`) referencing dynamic `rec-*` IDs (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) whose corresponding `EegDataset` entries were never persisted in `eeg_datasets.json`. Enabling a validated foreign key on `pbl4_web` without first resolving those `3` rows will fail immediately with a PostgreSQL foreign-key violation.

---

## 3. Safe Phase 5D-B Foreign Key Activation Plan

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    E["EegDataset (id VARCHAR 80)<br/>Soft-delete via deletedAt"] -->|"ON DELETE RESTRICT"| G["EegConsentGrant<br/>EegAccessAuditLog<br/>EegRawArtifact"]
    E -->|"ON DELETE SET NULL (Phase 5D-B)"| N["NeuralTrainingSample<br/>(Pre-check 3 orphans on pbl4_web)"]
    E -->|"ON DELETE SET NULL (Phase 5D-B)"| D["DataBankListing<br/>ConsultationTicket"]
    E -->|"ON DELETE SET NULL (Phase 5D-B)"| S["DeviceRecordingSession<br/>(Add nullable datasetId first)"]
```

### 3.1 Why `ON DELETE SET NULL` Is Mandatory for Cross-Domain Tables

- `EegDataset` enforces `onDelete: Restrict` on `EegConsentGrant`, `EegAccessAuditLog`, and `EegRawArtifact` (`schema.prisma:L1159, L1192, L1217`), backed by `trg_immutable_eeg_access_audit_log`.
- Using `ON DELETE CASCADE` on `NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`, or `DeviceRecordingSession` would destroy clinical consultations, purchased marketplace listings, training feature vectors, or hardware telemetry history.
- Using `ON DELETE RESTRICT` on those 4 peripheral tables would create circular or brittle delete-lock chains during future archival/purge workflows.
- **`ON DELETE SET NULL`** preserves all downstream clinical, marketplace, training, and hardware records cleanly while maintaining strict referential integrity whenever a non-null `datasetId` is present.

### 3.2 Step 1 — Pre-5D-B Orphan Inspection & Remediation on `pbl4_web`

Before deploying Phase 5D-B migrations on `pbl4_web`, execute the read-only inspection query below (after Migration #9 + `migrate-json-to-pg.ts` backfill, or directly against the orphan IDs):

```sql
-- Pre-5D-B Read-Only Orphan Inspection on pbl4_web
SELECT
  s."id",
  s."datasetId",
  s."subjectCode",
  s."clinicalCategory",
  s."groundTruthLabel",
  s."uploaderId",
  s."createdAt",
  COUNT(ct."id") AS linked_consultations
FROM "NeuralTrainingSample" s
LEFT JOIN "ConsultationTicket" ct ON ct."neuralSampleId" = s."id"
WHERE s."datasetId" IN ('rec-37783a0a', 'rec-48ea768e', 'rec-60c42a5e')
GROUP BY s."id", s."datasetId", s."subjectCode", s."clinicalCategory",
         s."groundTruthLabel", s."uploaderId", s."createdAt"
ORDER BY s."createdAt" ASC;
```

**Approved Remediation Options (Operator Selection Required Before Phase 5D-B):**

| Option | Action | When to Choose |
| :--- | :--- | :--- |
| **Option A — Archive & Nullify *(Recommended)*** | Export the 3 rows to an immutable pre-remediation JSON/table snapshot, then execute `UPDATE "NeuralTrainingSample" SET "datasetId" = NULL WHERE "datasetId" IN ('rec-37783a0a', 'rec-48ea768e', 'rec-60c42a5e');` | Chosen when the parent EEG files no longer exist, preserving all qEEG biomarkers, waveform previews, and any linked `ConsultationTicket` rows |
| **Option B — Restore Missing Parent `EegDataset` Rows** | Import or reconstruct the 3 `EegDataset` records from historical backups prior to validation | Chosen only if original EEG metadata for `rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e` exists in an external archive |
| **Option C — Delete Ephemeral Test Samples** | Delete the 3 rows only if confirmed to be disposable local smoke-test data with `linked_consultations = 0` | Chosen only after explicit operator confirmation that all 3 samples are non-clinical test artifacts |

### 3.3 Step 2 — Additive `DeviceRecordingSession.datasetId` & Zero-Lock `NOT VALID` -> `VALIDATE CONSTRAINT` Pattern

To avoid blocking concurrent reads/writes with long `ACCESS EXCLUSIVE` / `SHARE ROW EXCLUSIVE` validation scans during Phase 5D-B, deploy the schema additions and foreign keys in two lock-safe phases:

```sql
-- Phase 5D-B Step 1: Additive nullable column on DeviceRecordingSession + supporting indexes
ALTER TABLE "DeviceRecordingSession"
  ADD COLUMN IF NOT EXISTS "datasetId" VARCHAR(80);

CREATE INDEX CONCURRENTLY IF NOT EXISTS "NeuralTrainingSample_datasetId_idx"
  ON "NeuralTrainingSample"("datasetId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "DataBankListing_datasetId_idx"
  ON "DataBankListing"("datasetId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "ConsultationTicket_datasetId_idx"
  ON "ConsultationTicket"("datasetId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "DeviceRecordingSession_datasetId_idx"
  ON "DeviceRecordingSession"("datasetId");

-- Phase 5D-B Step 2: Add FK constraints as NOT VALID (minimal metadata lock, enforces new writes immediately)
ALTER TABLE "NeuralTrainingSample"
  ADD CONSTRAINT "NeuralTrainingSample_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id")
  ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "DataBankListing"
  ADD CONSTRAINT "DataBankListing_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id")
  ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "ConsultationTicket"
  ADD CONSTRAINT "ConsultationTicket_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id")
  ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "DeviceRecordingSession"
  ADD CONSTRAINT "DeviceRecordingSession_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id")
  ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

-- Phase 5D-B Step 3: Validate existing rows under weaker SHARE UPDATE EXCLUSIVE lock
ALTER TABLE "NeuralTrainingSample"   VALIDATE CONSTRAINT "NeuralTrainingSample_datasetId_fkey";
ALTER TABLE "DataBankListing"        VALIDATE CONSTRAINT "DataBankListing_datasetId_fkey";
ALTER TABLE "ConsultationTicket"     VALIDATE CONSTRAINT "ConsultationTicket_datasetId_fkey";
ALTER TABLE "DeviceRecordingSession" VALIDATE CONSTRAINT "DeviceRecordingSession_datasetId_fkey";
```

Once `VALIDATE CONSTRAINT` succeeds across all 4 tables with `0` orphans, uncomment and enable the 4 `@relation` fields on `EegDataset` (`schema.prisma:L1129-L1133`) and their matching `dataset EegDataset? @relation(fields: [datasetId], references: [id], onDelete: SetNull)` fields on `NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`, and `DeviceRecordingSession`.
