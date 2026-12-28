# Phase 5D-C2 — Historical Orphan Remediation Archive Design

> **DESIGN SPECIFICATION ONLY — NO ARCHIVE CREATED, NO SQL EXECUTED**
>
> **Execution Status:** **ZERO** archive files, **ZERO** SQL statements, **ZERO** schema migrations, **ZERO** code edits, and **ZERO** JSON or database mutations have been performed. This document specifies the immutable pre-remediation archive format, 23-column preservation rules, cryptographic integrity checks, and row-level recovery procedures for **Option 2 (`OPTION_2_ARCHIVE_AND_NULLIFY`)**.

**Document ID:** `NL-ARCH-P5DC2-ARC-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`, `TimeZone = Asia/Bangkok`)  
**Target Table:** `"NeuralTrainingSample"` (`3` historical orphan rows out of `15` total rows)  
**Companion Execution Plan:** [PHASE5D_C2_EXECUTION_AND_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C2_EXECUTION_AND_ROLLBACK_PLAN.md)  
**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**

---

## 1. Purpose & Remediation Strategy Context

Phase 5D-B forensic investigation ([PHASE5D_B_ORPHAN_INVESTIGATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_ORPHAN_INVESTIGATION.md)) and Phase 5D-B remediation analysis ([PHASE5D_B_REMEDIATION_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_REMEDIATION_PROPOSAL.md)) established that exactly **3** rows in `"NeuralTrainingSample"` on `pbl4_web` reference non-existent `datasetId` strings (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) lost from process RAM before disk persistence was introduced in commit `ef4cbca`.

Under the recommended **Option 2 (`OPTION_2_ARCHIVE_AND_NULLIFY`)**, future remediation sets `"datasetId" = NULL` on those exact 3 rows while leaving all waveform, spectral, feature-vector, and timestamp columns intact. Because nullifying `"datasetId"` removes the original `rec-*` pointer from the live table, an immutable, cryptographically verifiable pre-remediation archive **must** be captured on disk before any `UPDATE` runs.

- **Schema Compatibility:** Can `datasetId` safely be set to `NULL` without schema modification? **YES** — nullable `VARCHAR(80)` / `character varying(80)`, zero schema change required.

---

## 2. Proposed Archive Directory Layout & Immutability Controls

### 2.1 Gitignored Archive Root

All Phase 5D-C2 archive artifacts are designed to live under the existing root-gitignored backup tree (`server/storage/` is excluded in [.gitignore](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L14)):

- **Proposed Archive Directory:** `D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_orphan_archive_<YYYYMMDDTHHMMSSZ>\`
- **Precedent Layout Reference:** Follows the Phase 5D-A native backup layout in `server/storage/backups/phase5d_a_native_20261226/` ([PHASE5D_A_NATIVE_BACKUP_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_NATIVE_BACKUP_VALIDATION.md)).

### 2.2 Proposed Archive File Inventory

| # | Relative File Name | Purpose | Mode / Write Guard |
| :--- | :--- | :--- | :--- |
| 1 | `manifest.json` | Master metadata, target DB identity, strategy tag, combined 3-row fingerprints, per-file SHA-256 catalog, and `preBackupDumpRef` | `0o444`, exclusive create (`COPYFILE_EXCL` / `wx`) |
| 2 | `sample_6f517cf1-9c6b-4272-892e-9b4e886634ad.snapshot.json` | Full 23-column + `row_to_json(s)::text` snapshot for `rec-48ea768e` (`NL-_LVO`, `dr_minh`) | `0o444`, exclusive create |
| 3 | `sample_ecfecca8-2cd0-4b31-bf01-3c832c56ed3d.snapshot.json` | Full 23-column + `row_to_json(s)::text` snapshot for `rec-60c42a5e` (`SIM-VASC-01`, `hoa_health`) | `0o444`, exclusive create |
| 4 | `sample_4e5e8efd-0036-491f-95dd-7fe0f32e205e.snapshot.json` | Full 23-column + `row_to_json(s)::text` snapshot for `rec-37783a0a` (`NL-LPHA`, `hoa_health`) | `0o444`, exclusive create |
| 5 | `raw_rows_sorted.ndjson` | Exact 3 lines of `row_to_json(s)::text ORDER BY s.id` (`UTF-8`, `\n`-joined) reproducing the `6f705b96...` combined fingerprint | `0o444`, exclusive create |
| 6 | `SHA256SUMS.txt` | Standard lowercase hex SHA-256 checksums for all files inside the archive directory | `0o444`, exclusive create |
| 7 | `preBackupDumpRef` *(sibling directory)* | Reference to `server/storage/backups/phase5d_c2_pre_remediation_<YYYYMMDDTHHMMSSZ>/pbl4_web_pre_5dc2.dump` (`pg_dump.exe -Fc`) | `0o444`, verified via `pg_restore.exe --list` |

### 2.3 Mandatory Immutability & Anti-Overwrite Rules

1. **No-Overwrite Guard (`COPYFILE_EXCL` / `O_EXCL`):** Archive creation scripts must fail closed (`BACKUP_ALREADY_EXISTS`) if the target timestamped directory or `manifest.json` already exists, matching the pattern in [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L109-L116).
2. **Read-Only File Mode (`0o444`):** After writing and verifying each archive artifact's SHA-256, apply `chmod 0o444` (read-only attribute on Windows NTFS) to `manifest.json`, all `.snapshot.json` files, `raw_rows_sorted.ndjson`, `SHA256SUMS.txt`, and the companion `.dump` file.
3. **Zero Credential Persistence:** Archive files must never contain database credentials, authentication environment variables, unredacted `DATABASE_URL` strings, credential hashes, or personal email PII.

---

## 3. Complete 23-Column Preservation Schema (`NeuralTrainingSample`)

Column definitions below are verified directly from [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L844-L876) and [20261117000000_unified_qeeg_neural_db_and_startup_pillars/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261117000000_unified_qeeg_neural_db_and_startup_pillars/migration.sql#L29-L55).

| # | Column Name | PostgreSQL Type | Nullability & Default | Preservation & Serialization Rule |
| ---: | :--- | :--- | :--- | :--- |
| 1 | `id` | `UUID` | `NOT NULL` (PK) | Store canonical lowercase hyphenated UUID string; primary key for both targeted restore and `ORDER BY s.id` fingerprint ordering. |
| 2 | `datasetId` | `VARCHAR(80)` | `NULL` (nullable) | **Mutated column under Option 2.** Must preserve exact pre-change string (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) verbatim in both `rawRowToJsonText` and `typedFields.datasetId`. |
| 3 | `uploaderId` | `UUID` | `NOT NULL` (FK -> `User.id`) | Store canonical UUID string (`5280a3aa-...` or `58b0d568-...`); immutable during remediation. |
| 4 | `subjectCode` | `VARCHAR(60)` | `NOT NULL` | Store exact string (`NL-_LVO`, `SIM-VASC-01`, `NL-LPHA`); preserve underscore/hyphen casing verbatim. |
| 5 | `clinicalCategory` | `"ClinicalCategory"` (enum) | `NOT NULL` | Store exact uppercase PostgreSQL enum token (`VASCULAR_STROKE` or `SLEEP_COGNITIVE`). |
| 6 | `groundTruthLabel` | `"NeuralLabel"` (enum) | `NOT NULL` | Store exact uppercase PostgreSQL enum token (`ISCHEMIC_STROKE`, `COGNITIVE_FATIGUE`, `CONTROL`). |
| 7 | `split` | `"DatasetSplit"` (enum) | `NOT NULL DEFAULT 'TRAIN'` | Store exact enum token (`TRAIN`). |
| 8 | `samplingRateHz` | `INTEGER` | `NOT NULL DEFAULT 500` | Store exact 32-bit integer (`500`). |
| 9 | `channelsCount` | `INTEGER` | `NOT NULL DEFAULT 6` | Store exact 32-bit integer (`6`). |
| 10 | `montage` | `VARCHAR(200)` | `NOT NULL` | Store UTF-8 string verbatim (including Vietnamese diacritics `19 vị trí ...`) without whitespace trimming or Unicode normalization. |
| 11 | `signalQualityScore` | `DOUBLE PRECISION` (`float8`) | `NOT NULL DEFAULT 0.95` | Preserve full IEEE-754 double precision; rely on PostgreSQL `row_to_json(s)::text` (`extra_float_digits = 1` default in PG 16) so shortest exact round-trip representation is retained. |
| 12 | `dar` | `DOUBLE PRECISION` (`float8`) | `NOT NULL` | Preserve exact `float8` value via `row_to_json` and unrounded numeric literal. |
| 13 | `bsi` | `DOUBLE PRECISION` (`float8`) | `NOT NULL` | Preserve exact `float8` value via `row_to_json` and unrounded numeric literal. |
| 14 | `tar` | `DOUBLE PRECISION` (`float8`) | `NOT NULL` | Preserve exact `float8` value via `row_to_json` and unrounded numeric literal. |
| 15 | `pri` | `DOUBLE PRECISION` (`float8`) | `NOT NULL DEFAULT 0.0` | Preserve exact `float8` value via `row_to_json` and unrounded numeric literal. |
| 16 | `wpli` | `DOUBLE PRECISION` (`float8`) | `NOT NULL DEFAULT 0.3` | Preserve exact `float8` value via `row_to_json` and unrounded numeric literal. |
| 17 | `tpaLockoutTriggered` | `BOOLEAN` | `NOT NULL DEFAULT false` | Store strict JSON boolean (`false` / `true`). |
| 18 | `spectralBandsJson` | `TEXT` | `NOT NULL` | Store **raw unparsed string** verbatim (not parsed/re-stringified JSON) so `60 B` length and SHA-256 remain invariant (`7f184ea4...`, `0f4297dd...`, `3ce43a16...`). |
| 19 | `featureVectorJson` | `TEXT` | `NOT NULL` | Store **raw unparsed string** verbatim (length `80` array serialized in `587 B` / `704 B`) so byte size and SHA-256 remain invariant (`67a49beb...`, `73d8fb0c...`, `a51318fd...`). |
| 20 | `waveformPreviewJson` | `TEXT` | `NOT NULL` | Store **raw unparsed string** verbatim (`83,151 B`, `83,466 B`, `78,409 B`) so byte size and SHA-256 remain invariant (`940e7b18...`, `22cddf43...`, `357d4376...`). |
| 21 | `verifiedById` | `UUID` | `NULL` (FK -> `User.id`) | Preserve SQL `NULL` explicitly as JSON `null` (must not be omitted or coerced to `""`). |
| 22 | `deidentifiedConfirmed` | `BOOLEAN` | `NOT NULL DEFAULT true` | Store strict JSON boolean (`true`). |
| 23 | `createdAt` | `TIMESTAMP(3)` (`timestamp without time zone`) | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | **Raw literal preservation required (see Section 3.1).** Preserve exact `YYYY-MM-DD HH24:MI:SS.MS` literal (`2026-12-05 03:57:59.601`, `2026-12-08 03:48:24.839`, `2026-12-08 03:50:00.375`) and `row_to_json` string without timezone offset shifting. |

### 3.1 Critical Timestamp Rule: `TIMESTAMP(3)` vs. `TimeZone = Asia/Bangkok` vs. Prisma UTC Convention

1. **Verified Engine Configuration:** On `pbl4_web`, the PostgreSQL server `TimeZone` is `Asia/Bangkok` (`UTC+7`), while `"NeuralTrainingSample"."createdAt"` is defined in DDL as `TIMESTAMP(3)` (`timestamp without time zone`).
2. **Why Timezone Conversion Corrupts Restores:**
   - Because `createdAt` has **no timezone**, PostgreSQL stores and emits the literal wall-clock timestamp (`2026-12-05 03:57:59.601`) without applying `TimeZone = Asia/Bangkok` during `row_to_json(s)`.
   - By contrast, Prisma Client treats `timestamp without time zone` values as UTC when hydrating JavaScript `Date` objects (`2026-12-05T03:57:59.601Z`).
   - If a naive restore script parses `createdAt` as local `Asia/Bangkok` (`+07:00`) and converts to UTC—or casts through `timestamptz`—every restored timestamp shifts by `7 hours`, permanently breaking `row_to_json` SHA-256 parity.
3. **Mandatory Archive & Restore Rule:** Archive `createdAt` both inside `rawRowToJsonText` and as `createdAtRawLiteral` via `to_char(s."createdAt", 'YYYY-MM-DD HH24:MI:SS.MS')`. Any future SQL restore must cast strictly as `'2026-12-05 03:57:59.601'::timestamp(3)` (never `::timestamptz`).

---

## 4. Proposed Snapshot Envelope & Manifest Schemas

### 4.1 Per-Record Snapshot Envelope (`sample_<uuid>.snapshot.json`)

Each of the 3 target rows gets one dedicated JSON file named `sample_<uuid>.snapshot.json`. Example structure (illustrated for `6f517cf1-9c6b-4272-892e-9b4e886634ad`, with long payload strings abbreviated here only for documentation readability):

```json
{
  "schemaVersion": "1.0.0",
  "archiveRole": "NEURAL_TRAINING_SAMPLE_PRE_REMEDIATION_SNAPSHOT",
  "capturedAtUtc": "<YYYY-MM-DDTHH:MM:SS.sssZ>",
  "sourceDatabase": "pbl4_web",
  "postgresVersion": "16.14",
  "serverTimeZone": "Asia/Bangkok",
  "tableName": "NeuralTrainingSample",
  "recordId": "6f517cf1-9c6b-4272-892e-9b4e886634ad",
  "originalDatasetId": "rec-48ea768e",
  "integrity": {
    "rowToJsonByteLength": 84502,
    "rowToJsonSha256": "f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f",
    "subFields": {
      "spectralBandsJson": {
        "bytes": 60,
        "sha256": "7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975"
      },
      "featureVectorJson": {
        "bytes": 587,
        "arrayLength": 80,
        "sha256": "67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2"
      },
      "waveformPreviewJson": {
        "bytes": 83151,
        "sha256": "940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13"
      }
    }
  },
  "rawRowToJsonText": "<exact verbatim output of row_to_json(s)::text>",
  "typedFields": {
    "id": "6f517cf1-9c6b-4272-892e-9b4e886634ad",
    "datasetId": "rec-48ea768e",
    "uploaderId": "5280a3aa-d1fa-4a5c-94a0-41ae2fe7e503",
    "subjectCode": "NL-_LVO",
    "clinicalCategory": "VASCULAR_STROKE",
    "groundTruthLabel": "ISCHEMIC_STROKE",
    "split": "TRAIN",
    "samplingRateHz": 500,
    "channelsCount": 6,
    "montage": "<exact verbatim montage string>",
    "signalQualityScore": 0.985,
    "dar": 11.47,
    "bsi": 0.3901,
    "tar": 1.031,
    "pri": 11.177,
    "wpli": 0.5385,
    "tpaLockoutTriggered": false,
    "spectralBandsJson": "<exact verbatim 60-byte TEXT>",
    "featureVectorJson": "<exact verbatim 587-byte TEXT>",
    "waveformPreviewJson": "<exact verbatim 83151-byte TEXT>",
    "verifiedById": null,
    "deidentifiedConfirmed": true,
    "createdAtRawLiteral": "2026-12-05 03:57:59.601"
  }
}
```

### 4.2 Master Archive Manifest Schema (`manifest.json`)

```json
{
  "archiveVersion": "1.0.0",
  "createdAtUtc": "<YYYY-MM-DDTHH:MM:SS.sssZ>",
  "sourceDatabase": "pbl4_web",
  "postgresVersion": "16.14",
  "serverTimeZone": "Asia/Bangkok",
  "tableName": "NeuralTrainingSample",
  "remediationStrategy": "OPTION_2_ARCHIVE_AND_NULLIFY",
  "combinedFingerprintSha256": {
    "orderBy": "s.id ASC (LC_COLLATE=C)",
    "pipeDelimited": "123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b",
    "newlineDelimited": "6f705b96744a430d462b5edc48841437d1aeb2cbd23e8170986a9cd974958279",
    "concatenated": "e434d10af6edf3781b255a9982ef32d021a4eda1e4688ae574dac38efc8e45e2"
  },
  "records": [
    {
      "id": "4e5e8efd-0036-491f-95dd-7fe0f32e205e",
      "datasetId": "rec-37783a0a",
      "subjectCode": "NL-LPHA",
      "snapshotFile": "sample_4e5e8efd-0036-491f-95dd-7fe0f32e205e.snapshot.json",
      "snapshotFileSha256": "<computed at archive write>",
      "rowToJsonByteLength": 79854,
      "rowToJsonSha256": "c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af"
    },
    {
      "id": "6f517cf1-9c6b-4272-892e-9b4e886634ad",
      "datasetId": "rec-48ea768e",
      "subjectCode": "NL-_LVO",
      "snapshotFile": "sample_6f517cf1-9c6b-4272-892e-9b4e886634ad.snapshot.json",
      "snapshotFileSha256": "<computed at archive write>",
      "rowToJsonByteLength": 84502,
      "rowToJsonSha256": "f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f"
    },
    {
      "id": "ecfecca8-2cd0-4b31-bf01-3c832c56ed3d",
      "datasetId": "rec-60c42a5e",
      "subjectCode": "SIM-VASC-01",
      "snapshotFile": "sample_ecfecca8-2cd0-4b31-bf01-3c832c56ed3d.snapshot.json",
      "snapshotFileSha256": "<computed at archive write>",
      "rowToJsonByteLength": 84924,
      "rowToJsonSha256": "f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca"
    }
  ],
  "preBackupDumpRef": {
    "relativePath": "../phase5d_c2_pre_remediation_<YYYYMMDDTHHMMSSZ>/pbl4_web_pre_5dc2.dump",
    "format": "CUSTOM",
    "pgDumpVersion": "16.16",
    "byteLength": "<computed at dump time>",
    "sha256": "<computed at dump time>",
    "tocEntryCount": "<verified via pg_restore --list>"
  }
}
```

---

## 5. Evidence Table for the 3 Target Records

All metrics below are verified directly against `pbl4_web` (`PostgreSQL 16.14`, `TimeZone = Asia/Bangkok`):

| Field / Checksum Metric | Target Record #1 (`rec-48ea768e`) | Target Record #2 (`rec-60c42a5e`) | Target Record #3 (`rec-37783a0a`) |
| :--- | :--- | :--- | :--- |
| **Sample UUID (`id`)** | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` |
| **Orphan `datasetId`** | `rec-48ea768e` | `rec-60c42a5e` | `rec-37783a0a` |
| **Uploader Username & UUID** | `dr_minh` (`5280a3aa-d1fa-4a5c-94a0-41ae2fe7e503`) | `hoa_health` (`58b0d568-c59f-4a2e-8f6d-6348bdf06085`) | `hoa_health` (`58b0d568-c59f-4a2e-8f6d-6348bdf06085`) |
| **`subjectCode`** | `NL-_LVO` | `SIM-VASC-01` | `NL-LPHA` |
| **`clinicalCategory` / `groundTruthLabel`** | `VASCULAR_STROKE` / `ISCHEMIC_STROKE` | `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` | `SLEEP_COGNITIVE` / `CONTROL` |
| **`split` / `verifiedById`** | `TRAIN` / `NULL` | `TRAIN` / `NULL` | `TRAIN` / `NULL` |
| **`createdAt` (`TIMESTAMP(3)`)** | `2026-12-05 03:57:59.601` | `2026-12-08 03:48:24.839` | `2026-12-08 03:50:00.375` |
| **`row_to_json(s)::text` Size** | `84,502 B` | `84,924 B` | `79,854 B` |
| **`row_to_json(s)::text` SHA-256** | `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` | `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` | `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` |
| **`spectralBandsJson` Size & SHA-256** | `60 B` — `7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975` | `60 B` — `0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b` | `60 B` — `3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb` |
| **`featureVectorJson` Size, Len & SHA-256** | `587 B` (`len 80`) — `67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2` | `704 B` (`len 80`) — `73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f` | `704 B` (`len 80`) — `a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0` |
| **`waveformPreviewJson` Size & SHA-256** | `83,151 B` — `940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13` | `83,466 B` — `22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef` | `78,409 B` — `357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd` |

### 5.1 Combined 3-Row Fingerprints (`ORDER BY s.id ASC`)

Note that under `LC_COLLATE = 'C'` (verified on the cluster), lexical UUID order is `4e5e8efd-...` < `6f517cf1-...` < `ecfecca8-...`:

| Aggregation Expression | Verified Lowercase SHA-256 |
| :--- | :--- |
| `string_agg(row_to_json(s)::text, '\|' ORDER BY s.id)` | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` |
| `string_agg(row_to_json(s)::text, E'\n' ORDER BY s.id)` | `6f705b96744a430d462b5edc48841437d1aeb2cbd23e8170986a9cd974958279` |
| `string_agg(row_to_json(s)::text, '' ORDER BY s.id)` | `e434d10af6edf3781b255a9982ef32d021a4eda1e4688ae574dac38efc8e45e2` |

---

## 6. Pre-Restore Integrity Verification Steps

Before using any snapshot file or `preBackupDumpRef` for row recovery, an operator **must** execute all six verification checks and abort on any mismatch:

1. **Database Identity Verification:** Confirm `current_database() = 'pbl4_web'`, PostgreSQL major version `16`, and session `SHOW TimeZone` (`Asia/Bangkok`) before any read or write.
2. **Manifest Schema & Strategy Check:** Parse `manifest.json` and assert `archiveVersion === "1.0.0"`, `sourceDatabase === "pbl4_web"`, `remediationStrategy === "OPTION_2_ARCHIVE_AND_NULLIFY"`, and `records.length === 3` containing the exact 3 target UUIDs.
3. **File-Level SHA-256 Verification:** Verify every `.snapshot.json`, `raw_rows_sorted.ndjson`, and the referenced `.dump` file against `SHA256SUMS.txt` and `manifest.json` (`records[].snapshotFileSha256` and `preBackupDumpRef.sha256`).
4. **Per-Row `row_to_json` Byte Size & SHA-256 Check:** Hash `Buffer.from(snapshot.rawRowToJsonText, 'utf8')` and verify exact equality against `snapshot.integrity.rowToJsonByteLength` and `rowToJsonSha256` (`84,502 B` / `f3c3312b...`, `84,924 B` / `f44da78c...`, `79,854 B` / `c2555176...`).
5. **Sub-Field SHA-256 Verification:** Hash `typedFields.spectralBandsJson`, `typedFields.featureVectorJson`, and `typedFields.waveformPreviewJson` as UTF-8 strings and confirm exact equality with the 9 sub-field SHA-256 digests in Section 5. Also verify `JSON.parse(featureVectorJson).length === 80`.
6. **Combined 3-Row Fingerprint Verification:** Join the 3 `rawRowToJsonText` strings ordered by `id` ascending (`4e5e8efd...`, `6f517cf1...`, `ecfecca8...`) with `'|'`, `'\n'`, and `''` and confirm exact equality with `123e5176...`, `6f705b96...`, and `e434d10a...`.

---

## 7. Complete Row-Level Recovery Procedure

### 7.1 Primary Recovery (`datasetId`-Only Transactional Restore)

Use this procedure when only `"datasetId"` was set to `NULL` by Option 2 and all 22 remaining columns (including the 3 immutable JSON sub-fields) are unchanged.

```sql
-- DESIGN SPECIFICATION ONLY — DO NOT EXECUTE WITHOUT APPROVED ROLLBACK TRIGGER
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
  v_db text;
  v_matched integer;
  v_restored integer;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Unexpected target database %', v_db;
  END IF;

  -- Guard: confirm all 3 target rows have datasetId IS NULL and intact sub-field SHA-256 digests
  SELECT COUNT(*) INTO v_matched
  FROM "NeuralTrainingSample" s
  JOIN (
    VALUES
      (
        '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
        '7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975',
        '67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2',
        '940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13'
      ),
      (
        'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid,
        '0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b',
        '73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f',
        '22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef'
      ),
      (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
        '3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb',
        'a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0',
        '357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd'
      )
  ) AS expected(id, s_sha, f_sha, w_sha)
    ON s."id" = expected.id
  WHERE s."datasetId" IS NULL
    AND encode(sha256(convert_to(s."spectralBandsJson", 'UTF8')), 'hex') = expected.s_sha
    AND encode(sha256(convert_to(s."featureVectorJson", 'UTF8')), 'hex') = expected.f_sha
    AND encode(sha256(convert_to(s."waveformPreviewJson", 'UTF8')), 'hex') = expected.w_sha;

  IF v_matched <> 3 THEN
    RAISE EXCEPTION 'ABORT: Pre-recovery guard matched only % of 3 expected nullified rows', v_matched;
  END IF;

  UPDATE "NeuralTrainingSample" AS s
  SET "datasetId" = v.orig_dataset_id
  FROM (
    VALUES
      ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
      ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80)),
      ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80))
  ) AS v(id, orig_dataset_id)
  WHERE s."id" = v.id
    AND s."datasetId" IS NULL;

  GET DIAGNOSTICS v_restored = ROW_COUNT;
  IF v_restored <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3 restored rows, restored %', v_restored;
  END IF;
END $$;

COMMIT;
```

### 7.2 Full-Row Comparison & Fallback Recovery Procedure

If a post-remediation audit detects that any column other than `datasetId` changed (or if rows were accidentally deleted), do **not** run the `datasetId`-only update:

1. **Pre-Condition Check:** Verify whether `ConsultationTicket.neuralSampleId` or any other child table references the 3 UUIDs (`0` expected per Phase 5D-B).
2. **Row-by-Row Diff:** Query `SELECT s.id, encode(sha256(convert_to(row_to_json(s)::text, 'UTF8')), 'hex') FROM "NeuralTrainingSample" s WHERE s.id IN (...)` and compare against the archive's `rawRowToJsonText`.
3. **Full-Row Replacement or Native `pg_restore`:**
   - **Preferred (Cluster-Wide Consistency):** Restore the pre-remediation native archive `preBackupDumpRef` (`pbl4_web_pre_5dc2.dump`) into a fresh replacement `pbl4_web` database via `pg_restore.exe --exit-on-error --verbose` after verifying in a throwaway DB first.
   - **Targeted Full-Row Restore (Only if Other Concurrent Writes Must Be Kept):** Inside `BEGIN ... COMMIT`, insert or update all 23 columns from `typedFields` in `sample_<uuid>.snapshot.json` using parameterized SQL, explicitly casting `createdAtRawLiteral::timestamp(3)` (`timestamp without time zone`) and binding `spectralBandsJson`, `featureVectorJson`, and `waveformPreviewJson` as unparsed UTF-8 text.
4. **Post-Recovery Proof:** Re-run the combined 3-row fingerprint query and verify exact equality with `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`.

---

## 8. Epistemic Classification & Final Gate

### 8.1 Verified Facts

- `pbl4_web` runs on embedded PostgreSQL `16.14` (`D:\Antigravity\Neurolink_V1.1\server\data\db`) with `TimeZone = Asia/Bangkok`, `8` `_prisma_migrations`, and `36` public tables (`15` rows in `"NeuralTrainingSample"`, of which `3` have orphan `datasetId` values `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`, `verifiedById = NULL`, `split = TRAIN`).
- `"NeuralTrainingSample"` has `23` columns matching [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L844-L876) and [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261117000000_unified_qeeg_neural_db_and_startup_pillars/migration.sql#L29-L55), with `"createdAt"` stored as `TIMESTAMP(3)` (`timestamp without time zone`).
- All 3 target rows' `row_to_json(s)::text` byte lengths (`84,502 B`, `84,924 B`, `79,854 B`), SHA-256 digests (`f3c3312b...`, `f44da78c...`, `c2555176...`), sub-field SHA-256 digests (Section 5), and combined 3-row SHA-256 fingerprints (`123e5176...`, `6f705b96...`, `e434d10a...`) are empirically verified on `pbl4_web`.
- Native client binaries (`16.16`: `pg_dump.exe` `512,120 B`, `pg_restore.exe` `290,424 B`, `psql.exe` `634,488 B`) and embedded server binaries (`16.14`: `pg_ctl.exe` `124,928 B`, `postgres.exe` `8,672,256 B`) are verified on this host, and Phase 5D-A already proved a `43/43` table native backup/restore cycle (`319,478 B`, SHA-256 `7EB2F74E...`).
- `server/storage/` is excluded from git tracking via [.gitignore](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L14).

### 8.2 Engineering Assumptions

- The 3 target rows on `pbl4_web` remain unmodified between this preflight design and future Phase 5D-C2 execution (to be re-verified immediately before archiving via the `123e5176...` fingerprint check).
- Standard Node.js (`fs.constants.COPYFILE_EXCL`, `fs.chmodSync(..., 0o444)`) or PowerShell/PostgreSQL tooling executed in the workspace can set read-only attributes on `server\storage\backups\` without NTFS ACL conflicts.
- `double precision` (`float8`) values serialized by PostgreSQL 16 `row_to_json(s)::text` round-trip identically if ever re-parsed from `rawRowToJsonText` in PostgreSQL 16.14.

### 8.3 Unresolved Questions

- **Owner Sign-Off on Option 2 vs. Option 4:** Explicit project-owner decision between Option 2 (nullify `datasetId`, retain the 3 unverified synthetic rows) and Option 4 (archive + delete the 3 disposable dev test rows), as well as ML exclusion handling for `rec-60c42a5e` (`VASCULAR_STROKE` / `COGNITIVE_FATIGUE` mismatch), remains open per [PHASE5D_B_REMEDIATION_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_REMEDIATION_PROPOSAL.md#L109-L110).
- **Archive Retention & Off-Host Copy:** Whether the gitignored `phase5d_c2_orphan_archive_*` directory should also be copied to external/off-machine storage prior to Phase 5D-B Migration #9.

### 8.4 Proposed Future Operations *(NOT Executed)*

- Implement or run an archive export script (targeting `server/storage/backups/phase5d_c2_orphan_archive_<YYYYMMDDTHHMMSSZ>/`) **only after** explicit human approval of Option 2 and completion of the pre-remediation `pg_dump -Fc` backup + throwaway restore rehearsal.
- Lock all generated archive files as `0o444` and verify all 6 pre-restore integrity checks before running any remediation `UPDATE`.

---

**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**
