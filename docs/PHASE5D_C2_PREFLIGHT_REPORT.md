# Phase 5D-C2 — Historical Orphan Remediation Preflight Report

> **Gate Status:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**
>
> **Strict Read-Only Confirmation:** This Phase 5D-C2 preflight executed **zero** database writes, **zero** schema or migration modifications, **zero** JSON state edits, **zero** application code changes, and created **zero** archive files. All database checks were enforced by PostgreSQL read-only mode (`default_transaction_read_only = on`, `transaction_read_only = on`).

**Document ID:** `NL-ARCH-P5DC2-PRE-001`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`)  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Companion Deliverable:** [PHASE5D_C2_DEPENDENCY_ANALYSIS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C2_DEPENDENCY_ANALYSIS.md)  
**Prior Phase Context:** [PHASE5D_B_ORPHAN_INVESTIGATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_ORPHAN_INVESTIGATION.md), [PHASE5D_B_REMEDIATION_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_REMEDIATION_PROPOSAL.md), [PHASE5D_C1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_IMPLEMENTATION_REPORT.md)

---

## 1. Executive Summary & Final Gate

Phase 5D-C1 hardened all active backend write paths to prevent creation of new orphan `datasetId` references ([PHASE5D_C1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_IMPLEMENTATION_REPORT.md)). This **Phase 5D-C2 Preflight** independently verifies schema readiness (Task A) and forensic target-row integrity (Task B) on `pbl4_web` prior to any human-approved historical remediation execution.

### Key Preflight Conclusions

1. **Task A Explicit Schema Answer:** **YES — `NeuralTrainingSample.datasetId` can safely be set to `NULL` without any schema modification.** The column is `character varying(80)`, `is_nullable = YES`, `column_default = NULL`, has **0** indexes referencing `datasetId`, **0** user/non-internal triggers, and **0** outgoing foreign keys on `datasetId` in `pbl4_web`.
2. **Task B Target Integrity & Isolation:** The **3** historical orphan rows (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) remain byte-for-byte identical to the Phase 5D-B forensic baseline (3-row `|`-joined SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`), with **0** references across all **34** other non-migration public tables in `pbl4_web` and **0** hardcoded occurrences across the codebase.
3. **Safeguard Restriction Requiring Gate Qualification:** While nullifying `datasetId` on the 3 rows is structurally safe and reversible, `GET /api/neural-db/export` ([neural-db.service.ts:L485-L609](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L609)) does **not** filter out `verifiedById = NULL` rows by default, and one target row (`rec-60c42a5e`) carries a label mismatch (`VASCULAR_STROKE` / `COGNITIVE_FATIGUE`) while all 3 lack `spectralBandsJson._meta`. An immutable pre-remediation backup plus explicit ML export exclusion safeguards remain required before execution and FK activation.

**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    A["Phase 5D-C1 Complete<br/>Write Paths Hardened"] --> B["Phase 5D-C2 Preflight<br/>Read-Only Audit on pbl4_web"]
    B --> C["Task A: Schema Audit<br/>datasetId Nullable = YES, 0 Triggers"]
    B --> D["Task B: 3-Row & 34-Table Audit<br/>Exact Hashes, 0 Downstream Refs"]
    B --> E["Task D: Export & ML Impact<br/>verifiedById=NULL Not Filtered"]
    C --> F["Final Gate: READY WITH RESTRICTIONS<br/>ADDITIONAL SAFEGUARDS REQUIRED"]
    D --> F
    E --> F
```

---

## 2. Database Identity & Engine-Enforced Read-Only Proof

All inspections executed against `pbl4_web` with PostgreSQL read-only transaction enforcement enabled at connection/session level (`default_transaction_read_only = on`, `transaction_read_only = on`).

| Verification Dimension | Verified Empirical Value |
| :--- | :--- |
| **Database Name** | `pbl4_web` |
| **PostgreSQL Version** | `16.14` |
| **`default_transaction_read_only`** | `on` |
| **`transaction_read_only`** | `on` |
| **`TimeZone`** | `Asia/Bangkok` |
| **`server_encoding`** | `UTF8` |
| **`_prisma_migrations` Count** | `8` (latest: `20261119000000_hardware_devices_and_telemetry`) |
| **`pg_tables` (`public` schema)** | `36` (`35` application tables + `_prisma_migrations`) |
| **3-Row `\|`-Joined SHA-256** | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` |
| **Cluster Shutdown Command** | `pg_ctl.exe stop -m fast` (exit `0`) |
| **Post-Shutdown State** | `TCP_5432=False`, `postgres_procs=0`, `postmaster_pid=False` |

### 2.1 Pre-Audit vs. Post-Audit Row Counts & JSON Checksums

| Asset / Table | Pre-Audit Count / Size | Post-Audit Count / Size | SHA-256 / Integrity Status |
| :--- | :--- | :--- | :--- |
| `NeuralTrainingSample` | `15` | `15` | Unchanged (`Pre == Post`) |
| `DataBankListing` | `5` | `5` | Unchanged (`Pre == Post`) |
| `ConsultationTicket` | `4` | `4` | Unchanged (`Pre == Post`) |
| `DeviceRecordingSession` | `2` | `2` | Unchanged (`Pre == Post`) |
| `User` | `7` | `7` | Unchanged (`Pre == Post`) |
| `CreditTransaction` | `32` | `32` | Unchanged (`Pre == Post`) |
| `Notification` | `21` | `21` | Unchanged (`Pre == Post`) |
| `HealthCheckIn` | `9` | `9` | Unchanged (`Pre == Post`) |
| `Post` | `4` | `4` | Unchanged (`Pre == Post`) |
| `Comment` | `3` | `3` | Unchanged (`Pre == Post`) |
| `Contribution` | `2` | `2` | Unchanged (`Pre == Post`) |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976 B` | `4,976 B` | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` (`Pre == Post`) |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064 B` | `4,064 B` | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` (`Pre == Post`) |

---

## 3. Task A — Schema, Constraint, Index & Trigger Audit (`NeuralTrainingSample`)

### 3.1 Explicit Task A Answer

**YES — `NeuralTrainingSample.datasetId` can safely be set to `NULL` without any schema modification.**

Specifically:
- In PostgreSQL `pbl4_web`, `NeuralTrainingSample.datasetId` is defined as `character varying(80)` with `is_nullable = YES` and `column_default = NULL`.
- In [schema.prisma:L844-L876](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L844-L876) and [migration.sql:L29-L55](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261117000000_unified_qeeg_neural_db_and_startup_pillars/migration.sql#L29-L55), `datasetId` is an optional nullable column (`String? @db.VarChar(80)`), and `8` of the `12` baseline seeded rows already store `datasetId = NULL`.
- Deferred back-relation `@relation` lines on `EegDataset` ([schema.prisma:L1129-L1133](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1133)) remain commented out, and `pbl4_web` currently has **0** foreign-key constraints on `datasetId`.

### 3.2 Complete 23-Column Schema Table (`NeuralTrainingSample`)

| # | Column Name | PostgreSQL Type | Nullable (`is_nullable`) | Default (`column_default`) | Prisma Definition (`schema.prisma:L845-L869`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `id` | `uuid` | `NO` | `NULL` *(Prisma `@default(uuid())`)* | `String @id @default(uuid()) @db.Uuid` |
| 2 | `datasetId` | `character varying(80)` | **`YES`** | **`NULL`** | `String? @db.VarChar(80)` |
| 3 | `uploaderId` | `uuid` | `NO` | `NULL` | `String @db.Uuid` |
| 4 | `subjectCode` | `character varying(60)` | `NO` | `NULL` | `String @db.VarChar(60)` |
| 5 | `clinicalCategory` | `ClinicalCategory` *(enum)* | `NO` | `NULL` | `ClinicalCategory` |
| 6 | `groundTruthLabel` | `NeuralLabel` *(enum)* | `NO` | `NULL` | `NeuralLabel` |
| 7 | `split` | `DatasetSplit` *(enum)* | `NO` | `'TRAIN'` | `DatasetSplit @default(TRAIN)` |
| 8 | `samplingRateHz` | `integer` | `NO` | `500` | `Int @default(500)` |
| 9 | `channelsCount` | `integer` | `NO` | `6` | `Int @default(6)` |
| 10 | `montage` | `character varying(200)` | `NO` | `NULL` | `String @db.VarChar(200)` |
| 11 | `signalQualityScore` | `double precision` | `NO` | `0.95` | `Float @default(0.95)` |
| 12 | `dar` | `double precision` | `NO` | `NULL` | `Float` |
| 13 | `bsi` | `double precision` | `NO` | `NULL` | `Float` |
| 14 | `tar` | `double precision` | `NO` | `NULL` | `Float` |
| 15 | `pri` | `double precision` | `NO` | `0.0` | `Float @default(0.0)` |
| 16 | `wpli` | `double precision` | `NO` | `0.3` | `Float @default(0.3)` |
| 17 | `tpaLockoutTriggered` | `boolean` | `NO` | `false` | `Boolean @default(false)` |
| 18 | `spectralBandsJson` | `text` | `NO` | `NULL` | `String @db.Text` |
| 19 | `featureVectorJson` | `text` | `NO` | `NULL` | `String @db.Text` |
| 20 | `waveformPreviewJson` | `text` | `NO` | `NULL` | `String @db.Text` |
| 21 | `verifiedById` | `uuid` | `YES` | `NULL` | `String? @db.Uuid` |
| 22 | `deidentifiedConfirmed` | `boolean` | `NO` | `true` | `Boolean @default(true)` |
| 23 | `createdAt` | `timestamp(3) without time zone` | `NO` | `CURRENT_TIMESTAMP` | `DateTime @default(now())` |

### 3.3 Indexes, Constraints, Incoming Foreign Keys & Triggers

| Category | Count | Exact Inventory & Impact on `datasetId = NULL` |
| :--- | :--- | :--- |
| **Indexes on `NeuralTrainingSample`** | `4` | 1. `NeuralTrainingSample_pkey` (`id`)<br>2. `NeuralTrainingSample_clinicalCategory_groundTruthLabel_idx` (`clinicalCategory`, `groundTruthLabel`)<br>3. `NeuralTrainingSample_split_createdAt_idx` (`split`, `createdAt DESC`)<br>4. `NeuralTrainingSample_uploaderId_idx` (`uploaderId`)<br>**Result:** **0** indexes include `datasetId`. |
| **Table Constraints on `NeuralTrainingSample`** | `3` | 1. `NeuralTrainingSample_pkey` (`PRIMARY KEY ("id")`)<br>2. `NeuralTrainingSample_uploaderId_fkey` (`FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE`)<br>3. `NeuralTrainingSample_verifiedById_fkey` (`FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE`)<br>**Result:** **0** CHECK or FK constraints restrict `datasetId = NULL`. |
| **Incoming References from Other Tables** | `1` FK + `1` scalar | 1. `ConsultationTicket_neuralSampleId_fkey` (`FOREIGN KEY ("neuralSampleId") REFERENCES "NeuralTrainingSample"("id") ON DELETE SET NULL ON UPDATE CASCADE`)<br>2. `HealthCheckIn.neuralSampleId` (unlinked scalar UUID column; no FK constraint)<br>**Result:** Both target `NeuralTrainingSample.id`, unaffected by updating `datasetId`. |
| **Triggers on `NeuralTrainingSample`** | `0` user triggers | **0** user/non-internal triggers exist. Only `6` PostgreSQL internal referential integrity (`RI_ConstraintTrigger_*`) triggers are present. |

---

## 4. Task B — Target 3-Row Forensic Evidence & 34-Table Zero-Reference Proof

### 4.1 Aggregate 3-Row Checksums (`ORDER BY s.id`)

| Aggregation Method | Verified SHA-256 Digest |
| :--- | :--- |
| `string_agg(row_to_json(s)::text, '\|' ORDER BY s.id)` | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` |
| `\n`-joined `row_to_json(s)::text` | `6f705b96744a430d462b5edc48841437d1aeb2cbd23e8170986a9cd974958279` |
| `''`-joined `row_to_json(s)::text` | `e434d10af6edf3781b255a9982ef32d021a4eda1e4688ae574dac38efc8e45e2` |

### 4.2 Per-Row Forensic Metadata & Payload Checksums

| Attribute | Target Row 1 | Target Row 2 | Target Row 3 |
| :--- | :--- | :--- | :--- |
| **`NeuralTrainingSample.id`** | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` |
| **`datasetId`** | `rec-48ea768e` | `rec-60c42a5e` | `rec-37783a0a` |
| **Uploader (`username` / `id`)** | `dr_minh` (`5280a3aa-d1fa-4a5c-94a0-41ae2fe7e503`) | `hoa_health` (`58b0d568-c59f-4a2e-8f6d-6348bdf06085`) | `hoa_health` (`58b0d568-c59f-4a2e-8f6d-6348bdf06085`) |
| **Uploader `role` / `status`** | `USER` / `ACTIVE` | `USER` / `ACTIVE` | `USER` / `ACTIVE` |
| **`subjectCode`** | `NL-_LVO` | `SIM-VASC-01` | `NL-LPHA` |
| **`clinicalCategory`** | `VASCULAR_STROKE` | `VASCULAR_STROKE` | `SLEEP_COGNITIVE` |
| **`groundTruthLabel`** | `ISCHEMIC_STROKE` | `COGNITIVE_FATIGUE` *(label mismatch)* | `CONTROL` |
| **`split`** | `TRAIN` | `TRAIN` | `TRAIN` |
| **`verifiedById`** | `NULL` | `NULL` | `NULL` |
| **`createdAt`** | `2026-12-05 03:57:59.601` | `2026-12-08 03:48:24.839` | `2026-12-08 03:50:00.375` |
| **`row_to_json` Size** | `84,502 B` | `84,924 B` | `79,854 B` |
| **`row_to_json` SHA-256** | `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` | `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` | `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` |
| **`spectralBandsJson` Size & `_meta`** | `60 B` (no `_meta`) | `60 B` (no `_meta`) | `60 B` (no `_meta`) |
| **`spectralBandsJson` SHA-256** | `7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975` | `0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b` | `3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb` |
| **`featureVectorJson` Size & Len** | `587 B` (len `80`) | `704 B` (len `80`) | `704 B` (len `80`) |
| **`featureVectorJson` SHA-256** | `67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2` | `73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f` | `a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0` |
| **`waveformPreviewJson` Size & Dims** | `83,151 B` (6ch × 2000) | `83,466 B` (6ch × 2000) | `78,409 B` (6ch × 2000) |
| **`waveformPreviewJson` SHA-256** | `940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13` | `22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef` | `357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd` |
| **Biomarkers (`dar` / `bsi` / `tar` / `pri` / `wpli`)** | `11.47` / `0.3901` / `1.031` / `11.177` / `0.5385` | `4.841` / `0.257` / `0.581` / `5.354` / `0.801` | `0.049` / `0.012` / `0.004` / `0.044` / `0.654` |
| **`signalQualityScore` / `tpaLockoutTriggered` / `deidentifiedConfirmed`** | `0.985` / `false` / `true` | `0.99` / `false` / `true` | `0.977` / `false` / `true` |

### 4.3 34-Table Database & Codebase Zero-Reference Proof

| Scan Scope | Targets Searched | Verified Matches | Conclusion |
| :--- | :--- | :--- | :--- |
| All **34** other non-migration `public` tables in `pbl4_web` | 3 `datasetId` strings (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) and 3 sample UUIDs | **`0`** | Zero cross-table references in `DataBankListing`, `ConsultationTicket`, `DeviceRecordingSession`, `HealthCheckIn`, `CreditTransaction`, `Notification`, `Post`, `Comment`, `Contribution`, or any other table |
| Source code directories (`server/src/`, `server/scripts/`, `client/src/`, `qeeg_service/`, `mobile/`) | Hardcoded `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a` | **`0`** | Zero hardcoded references anywhere in backend, scripts, web frontend, mobile app, or Python qEEG service |

---

## 5. Epistemic Separation: Facts, Assumptions, Unresolved Questions & Proposed Future Operations

### 5.1 Verified Facts

- PostgreSQL `pbl4_web` (`16.14`) operated under `default_transaction_read_only = on` and `transaction_read_only = on` (`TimeZone = Asia/Bangkok`, `server_encoding = UTF8`) with `8` `_prisma_migrations` (latest `20261119000000_hardware_devices_and_telemetry`) and `36` `public` tables.
- Pre-audit and post-audit row counts (`NeuralTrainingSample=15`, `DataBankListing=5`, `ConsultationTicket=4`, `DeviceRecordingSession=2`, `User=7`, `CreditTransaction=32`, `Notification=21`, `HealthCheckIn=9`, `Post=4`, `Comment=3`, `Contribution=2`), JSON SHA-256 checksums (`eeg_datasets.json` `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`; `communities.json` `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`), and 3-row SHA-256 checksums (`123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`) matched identically.
- `NeuralTrainingSample.datasetId` is `character varying(80)`, `is_nullable = YES`, `column_default = NULL`, with `4` indexes (none on `datasetId`), `3` table constraints (`pkey`, `uploaderId_fkey`, `verifiedById_fkey`), `1` incoming FK (`ConsultationTicket_neuralSampleId_fkey`), and `0` user triggers (`6` internal RI triggers only).
- **0** references to `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`, or the 3 target UUIDs exist in the other `34` non-migration public tables of `pbl4_web`, and **0** hardcoded occurrences exist in `server/src/`, `server/scripts/`, `client/src/`, `qeeg_service/`, or `mobile/`.
- `pg_ctl.exe stop -m fast` exited `0`, leaving `TCP_5432=False`, `postgres_procs=0`, and `postmaster_pid=False`.

### 5.2 Engineering Assumptions

- **A1:** Setting `datasetId = NULL` on the 3 target rows (rather than deleting the rows) is the intended Phase 5D-C2 remediation mechanism, subject to final owner sign-off between Option 2 (nullify `datasetId`) and Option 4 (archive + delete synthetic test rows) from [PHASE5D_B_REMEDIATION_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_REMEDIATION_PROPOSAL.md).
- **A2:** Downstream consumers reading `NeuralTrainingSample` rows treat `datasetId: null` identically for both historical seeded rows (`8` rows already `NULL`) and remediated orphan rows.
- **A3:** Future Phase 5D FK activation (`NeuralTrainingSample_datasetId_fkey`) will occur only after `EegDataset` rows in `eeg_datasets.json` (`rec-01`, `rec-02`, `rec-03`) are present in PostgreSQL and `0` orphan `datasetId` strings remain.

### 5.3 Unresolved Questions

- **Q1 (Option 2 vs. Option 4 Policy Choice):** Does the system owner prefer retaining the 3 rows with `datasetId = NULL` (Option 2) or archiving and deleting them as disposable Dec 2026 synthetic UI test saves (Option 4), especially given `rec-60c42a5e`'s `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` label mismatch?
- **Q2 (ML Export Guardrail Timing):** Should `GET /api/neural-db/export` ([neural-db.service.ts:L485-L609](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L485-L609)) be updated to support or enforce `verifiedOnly=true` and `schemaVersion` filtering *before* or *concurrently with* Phase 5D-C2 remediation execution?
- **Q3 (Archive Artifact Storage Location):** Where should the immutable pre-remediation JSON/row snapshot of the 3 rows be stored and checksum-signed prior to executing any `UPDATE` or `DELETE`?

### 5.4 Proposed Future Operations *(NOT Executed in Preflight)*

- **P1 — Immutable Pre-Remediation Snapshot:** Before mutating `pbl4_web`, export an immutable JSON snapshot containing the full 3 rows, their `row_to_json` SHA-256 digests, and the aggregate `123e5176...` digest.
- **P2 — Scoped Transactional Remediation (Option 2 Candidate):** Inside a single explicit transaction with pre/post row-count assertions, execute `UPDATE "NeuralTrainingSample" SET "datasetId" = NULL WHERE "id" IN ('6f517cf1-9c6b-4272-892e-9b4e886634ad', 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d', '4e5e8efd-0036-491f-95dd-7fe0f32e205e') AND "datasetId" IN ('rec-48ea768e', 'rec-60c42a5e', 'rec-37783a0a');`.
- **P3 — ML Export Safeguard Addition:** Add explicit `verifiedOnly=true` support/enforcement and `schemaVersion` hygiene filtering on `GET /api/neural-db/export` so unverified rows (`verifiedById = NULL`, including `rec-60c42a5e`) cannot silently enter production training datasets.

---

## 6. Final Preflight Validation Checklist

| # | Preflight Safety & Verification Check | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| 1 | Zero DB writes (`pbl4_web` Pre == Post counts & 3-row hashes) | Confirmed under `default_transaction_read_only = on` | **PASS** |
| 2 | Zero archive files created during preflight | Confirmed (`0` archive artifacts written) | **PASS** |
| 3 | Zero code, schema, migration, or JSON state edits | Confirmed (`eeg_datasets.json` & `communities.json` SHA-256 unchanged) | **PASS** |
| 4 | Task A schema answer explicitly confirmed | **YES — `datasetId` nullable (`varchar(80)`), `0` triggers, `0` `datasetId` indexes** | **PASS** |
| 5 | PostgreSQL clean shutdown verified | `pg_ctl.exe stop -m fast` exit `0`; `TCP_5432=False`; `postgres_procs=0`; `postmaster_pid=False` | **PASS** |
| 6 | Consistent Final Gate string assigned | **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`** | **PASS** |
