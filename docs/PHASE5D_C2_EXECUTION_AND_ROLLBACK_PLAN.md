# Phase 5D-C2 — Historical Orphan Remediation Execution & Rollback Plan

> **EXECUTION & ROLLBACK PLAN ONLY — NOT EXECUTED**
>
> **Execution Status:** **ZERO** SQL statements, **ZERO** archive exports, **ZERO** `pg_dump` / `pg_restore` runs, **ZERO** schema migrations, **ZERO** code edits, and **ZERO** JSON or database mutations have been performed. This document defines the Task E backup/rollback readiness requirements and the deterministic Task F 8-step future execution plan for **Option 2 (`OPTION_2_ARCHIVE_AND_NULLIFY`)**.

**Document ID:** `NL-ARCH-P5DC2-PLAN-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`, `TimeZone = Asia/Bangkok`)  
**Companion Archive Design:** [PHASE5D_C2_ARCHIVE_DESIGN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C2_ARCHIVE_DESIGN.md)  
**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**

---

## 1. Operational Baseline & Verified Tooling Constraints

- **Schema Compatibility:** Can `datasetId` safely be set to `NULL` without schema modification? **YES** — nullable `VARCHAR(80)` / `character varying(80)`, zero schema change required.

### 1.1 Pre-Remediation `pbl4_web` Baseline Inventory

| Asset / Table | Verified Baseline Count / State | Expected Post-Remediation State (Option 2) |
| :--- | :--- | :--- |
| `_prisma_migrations` | `8` migrations (`Migration #9` not yet applied) | `8` (unchanged by Phase 5D-C2 data cleanup) |
| `public` tables (`pg_tables`) | `36` (`35` app tables + `_prisma_migrations`) | `36` (unchanged) |
| `NeuralTrainingSample` (total) | `15` rows (`8` `TRAIN`, `4` unverified `TRAIN`, `3` orphan `datasetId`) | `15` rows (unchanged total) |
| `NeuralTrainingSample` (`datasetId IS NOT NULL`) | `7` rows (`4` seeded `rec-01`/`rec-02`/`rec-03` + `3` orphan rows) | `4` rows (`rec-01`/`rec-02`/`rec-03` untouched) |
| `NeuralTrainingSample` (`datasetId IS NULL`) | `8` rows | `11` rows (`8` seeded + `3` remediated) |
| `NeuralTrainingSample` (orphan `datasetId`) | `3` rows (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) | `0` rows |
| `DataBankListing` / `ConsultationTicket` / `DeviceRecordingSession` | `5` / `4` / `2` | `5` / `4` / `2` (unchanged) |
| `User` / `CreditTransaction` / `Notification` | `7` / `32` / `21` | `7` / `32` / `21` (unchanged) |
| `HealthCheckIn` / `Post` / `Comment` / `Contribution` | `9` / `4` / `3` / `2` | `9` / `4` / `3` / `2` (unchanged) |

### 1.2 Verified Native Binary Paths & Operational Gotcha

Per Phase 5D-A empirical validation ([PHASE5D_A_NATIVE_BACKUP_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_NATIVE_BACKUP_VALIDATION.md)):

1. **Client Tools (`16.16`, NOT on System `PATH`):** Always invoke via full paths:
   - `C:\Program Files\PostgreSQL\16\bin\pg_dump.exe` (`512,120 B`)
   - `C:\Program Files\PostgreSQL\16\bin\pg_restore.exe` (`290,424 B`)
   - `C:\Program Files\PostgreSQL\16\bin\psql.exe` (`634,488 B`)
2. **Embedded Server Tools (`16.14`) — Critical `pg_ctl.exe` Gotcha:**
   - Always boot and stop `D:\Antigravity\Neurolink_V1.1\server\data\db` using `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe` (`124,928 B`) and `postgres.exe` (`8,672,256 B`).
   - **Operational Gotcha Verified Live:** `C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe` fails against `server\data\db` due to missing `share/timezone` relative to that binary layout. Never use `C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe` on `server\data\db`.
3. **Precedent Validation Reference:** `server/storage/backups/phase5d_a_native_20261226/pbl4_web_phase5d_native_backup.dump` (`319,478 B`, SHA-256 `7EB2F74ED68E4358632F721324BD6E0868F33C7956845655D31FCBFF2DB38D1C`, `43/43` tables, `140/140` indexes, `2/2` triggers) proved `16.16` client interoperability with the `16.14` cluster.
4. **Credential Hygiene:** Supply PostgreSQL authentication exclusively via external session environment variables or `.pgpass` at execution time. Never pass passwords on command lines, and never log unredacted `DATABASE_URL` strings or credentials.
5. **Reconciliation Script Scope Constraint:** [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts#L61) enforces `assertSafeTargetDatabase` (which **refuses both `pbl4_web` and `pbl4_web_test`**) and requires the `EegDataset` table (Migration #9). Therefore, `reconcile-json-vs-pg.ts` cannot run directly against pre-Migration-#9 `pbl4_web`; see Step 7 for the safe verification procedure.

---

## 2. Task E — Backup & Rollback Readiness Specification *(PLAN ONLY)*

### 2.1 Required Pre-Remediation `pg_dump.exe -Fc` Command

Create a timestamped gitignored backup directory `D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_pre_remediation_<YYYYMMDDTHHMMSSZ>\` and capture a custom-format binary dump of `pbl4_web`:

```powershell
# PLAN ONLY — DO NOT EXECUTE WITHOUT APPROVAL
# Supply authentication via external PostgreSQL env var / .pgpass (never on CLI)
$BackupDir = "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_pre_remediation_<YYYYMMDDTHHMMSSZ>"
New-Item -ItemType Directory -Path $BackupDir -ErrorAction Stop | Out-Null

& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" `
  -Fc `
  -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web `
  -f "$BackupDir\pbl4_web_pre_5dc2.dump"
```

### 2.2 TOC Validation (`pg_restore.exe --list`)

```powershell
# PLAN ONLY — Validate TOC integrity before any write
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" --list `
  "$BackupDir\pbl4_web_pre_5dc2.dump" | Out-File -Encoding utf8 "$BackupDir\pg_restore_list.txt"
```

- Must return `exit 0` with `0` stderr warnings.
- Must list all `36` `TABLE public` and `36` `TABLE DATA public` entries (including `_prisma_migrations` and `NeuralTrainingSample`).
- Record exact `pbl4_web_pre_5dc2.dump` byte length and SHA-256, then lock both files to read-only (`0o444`).

### 2.3 Isolated Restore Rehearsal Procedure (`pbl4_web_phase5dc2_restore_check`)

Before mutating `pbl4_web`, prove the backup is restorable inside a disposable database (`pbl4_web_phase5dc2_restore_check`) that is dropped immediately after verification:

1. **Create Disposable Target DB:**
   ```sql
   CREATE DATABASE "pbl4_web_phase5dc2_restore_check"
     ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;
   ```
2. **Restore Native Dump (`--exit-on-error`):**
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_phase5dc2_restore_check `
     --exit-on-error --verbose "$BackupDir\pbl4_web_pre_5dc2.dump"
   ```
3. **Verify Parity & Rehearse Update/Rollback:**
   - Assert `36/36` public tables match `pbl4_web` row counts (`NeuralTrainingSample = 15`), `8` `_prisma_migrations`, and combined 3-row SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`.
   - Execute Steps 2–6 (the 3-row `UPDATE` + `ROW_COUNT` check + sub-field SHA-256 verification + targeted rollback) inside `pbl4_web_phase5dc2_restore_check` to confirm zero syntax, lock, or cast issues.
4. **Drop Throwaway Database:**
   ```sql
   DROP DATABASE "pbl4_web_phase5dc2_restore_check";
   ```

### 2.4 Record-Level Pre-Change Snapshot Capture

Generate the immutable 3-row JSON archive (`manifest.json`, 3 `sample_<uuid>.snapshot.json` files, `raw_rows_sorted.ndjson`, `SHA256SUMS.txt`) per [PHASE5D_C2_ARCHIVE_DESIGN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C2_ARCHIVE_DESIGN.md) and confirm all 6 integrity checks pass (`123e5176...`, `6f705b96...`, `e434d10a...`).

### 2.5 Expected Post-Remediation Checksum Behavior

| Verification Layer | Expected Before (`pbl4_web`) | Expected After Option 2 (`pbl4_web`) |
| :--- | :--- | :--- |
| **`row_to_json(s)::text` SHA-256** | `f3c3312b...`, `f44da78c...`, `c2555176...` | **EXPECTED TO CHANGE** (solely because `"datasetId":"rec-..."` becomes `"datasetId":null`) |
| **`spectralBandsJson` SHA-256 (`60 B`)** | `7f184ea4...`, `0f4297dd...`, `3ce43a16...` | **100% IDENTICAL** |
| **`featureVectorJson` SHA-256 (`587 B`/`704 B`, len `80`)** | `67a49beb...`, `73d8fb0c...`, `a51318fd...` | **100% IDENTICAL** |
| **`waveformPreviewJson` SHA-256 (`83,151 B`/`83,466 B`/`78,409 B`)** | `940e7b18...`, `22cddf43...`, `357d4376...` | **100% IDENTICAL** |
| **Other 12 `NeuralTrainingSample` Rows** | `4` linked (`rec-01`..`rec-03`) + `8` `NULL` | **100% IDENTICAL** |

### 2.6 Fail-Closed Abort Rules

Abort immediately without committing any change to `pbl4_web` if **any** of the following conditions occurs:

- `current_database()` is not `'pbl4_web'`, or `server_version` major is not `16`.
- `pg_dump.exe`, `pg_restore.exe --list`, or `pbl4_web_phase5dc2_restore_check` restore returns non-zero exit code or reports warnings.
- Pre-change 3-row fingerprint does not equal `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`.
- Any archive file already exists (`COPYFILE_EXCL` conflict) or fails SHA-256 verification.
- `lock_timeout` (`5s`) or `statement_timeout` (`15s`) triggers.
- `GET DIAGNOSTICS v_updated = ROW_COUNT` is anything other than `3`.
- Post-update uncommitted verification shows `orphan_count <> 0`, `total_count <> 15`, `non_null_dataset_count <> 4`, `null_dataset_count <> 11`, any alteration to `rec-01`/`rec-02`/`rec-03`, or any change to any sub-field SHA-256.

---

## 3. Target Record Evidence Table

| Field / Metric | Record #1 (`rec-48ea768e`) | Record #2 (`rec-60c42a5e`) | Record #3 (`rec-37783a0a`) |
| :--- | :--- | :--- | :--- |
| **Sample UUID (`id`)** | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` |
| **Original `datasetId`** | `rec-48ea768e` | `rec-60c42a5e` | `rec-37783a0a` |
| **Uploader (`username` / UUID)** | `dr_minh` (`5280a3aa-d1fa-4a5c-94a0-41ae2fe7e503`) | `hoa_health` (`58b0d568-c59f-4a2e-8f6d-6348bdf06085`) | `hoa_health` (`58b0d568-c59f-4a2e-8f6d-6348bdf06085`) |
| **`subjectCode`** | `NL-_LVO` | `SIM-VASC-01` | `NL-LPHA` |
| **`clinicalCategory` / `groundTruthLabel`** | `VASCULAR_STROKE` / `ISCHEMIC_STROKE` | `VASCULAR_STROKE` / `COGNITIVE_FATIGUE` | `SLEEP_COGNITIVE` / `CONTROL` |
| **`split` / `verifiedById`** | `TRAIN` / `NULL` | `TRAIN` / `NULL` | `TRAIN` / `NULL` |
| **`createdAt` (`TIMESTAMP(3)`)** | `2026-12-05 03:57:59.601` | `2026-12-08 03:48:24.839` | `2026-12-08 03:50:00.375` |
| **`row_to_json` Size & SHA-256** | `84,502 B` — `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` | `84,924 B` — `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` | `79,854 B` — `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` |
| **`spectralBandsJson` (`60 B`)** | `7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975` | `0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b` | `3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb` |
| **`featureVectorJson` (len `80`)** | `587 B` — `67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2` | `704 B` — `73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f` | `704 B` — `a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0` |
| **`waveformPreviewJson`** | `83,151 B` — `940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13` | `83,466 B` — `22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef` | `78,409 B` — `357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd` |

- **Combined 3-Row Fingerprints (`ORDER BY s.id ASC`):**
  - `string_agg(row_to_json(s)::text, '|' ORDER BY s.id)`: `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`
  - `string_agg(row_to_json(s)::text, E'\n' ORDER BY s.id)`: `6f705b96744a430d462b5edc48841437d1aeb2cbd23e8170986a9cd974958279`
  - `string_agg(row_to_json(s)::text, '' ORDER BY s.id)`: `e434d10af6edf3781b255a9982ef32d021a4eda1e4688ae574dac38efc8e45e2`

---

## 4. Task F — Deterministic 8-Step Future Execution Plan *(PLAN ONLY)*

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    S1["1. Backup & Archive<br/>pg_ctl + pg_dump -Fc + Rehearsal + 3-Row JSON"] --> S2["2. Begin Transaction<br/>lock_timeout=5s, statement_timeout=15s"]
    S2 --> S3["3. Scoped 3-Row UPDATE<br/>Keyed by (id, datasetId)"]
    S3 --> S4["4. ROW_COUNT = 3 Check<br/>Auto-ROLLBACK on Mismatch"]
    S4 --> S5["5. Pre-COMMIT Verify<br/>0 Orphans, 11 NULL, Sub-Field SHA-256"]
    S5 -->|All Pass| S7["7. App Smoke Tests<br/>API & Orphan Reconciliation"]
    S4 -->|Mismatch / Error| S6["6. Rollback Path<br/>Targeted 3-Row SQL or pg_restore"]
    S5 -->|Any Drift| S6
    S7 --> S8["8. Adversarial Review<br/>& Clean PG Shutdown"]
```

### Step 1 — Cluster Boot, Native Backup & Archive Verification

1. Start embedded PostgreSQL `16.14` cleanly using `@embedded-postgres` `pg_ctl.exe` (never `C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe`):
   ```powershell
   & "D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe" `
     -D "D:\Antigravity\Neurolink_V1.1\server\data\db" `
     -l "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_pre_remediation_<YYYYMMDDTHHMMSSZ>\pg_ctl_server.log" start
   ```
2. Verify `pbl4_web` baseline counts (`15` rows in `NeuralTrainingSample`) and pre-change 3-row SHA-256 `123e5176...`.
3. Execute `pg_dump.exe -Fc`, validate with `pg_restore.exe --list`, complete the `pbl4_web_phase5dc2_restore_check` isolated restore rehearsal and drop the throwaway DB, then write and verify the immutable 3-row JSON archive (`0o444`).

### Step 2 — Explicit Transaction Boundary & Lock Guard

Run inside `psql.exe -v ON_ERROR_STOP=1` against `pbl4_web`:

```sql
-- PLAN ONLY — DO NOT EXECUTE WITHOUT APPROVAL
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
```

### Step 3 & Step 4 — Exact 3-Row `UPDATE` Restricted by BOTH `id` and `datasetId` + `ROW_COUNT = 3` Auto-Rollback

**Explicit Prohibition:** Broad predicates such as `WHERE "datasetId" IS NOT NULL` or `WHERE "verifiedById" IS NULL` are **strictly prohibited**. Every updated row must match both its exact full UUID and its exact original `datasetId` inside an atomic `DO` block that forces transaction rollback if `ROW_COUNT <> 3`.

```sql
-- PLAN ONLY — DO NOT EXECUTE WITHOUT APPROVAL
DO $$
DECLARE
  v_db text;
  v_updated integer;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Refusing execution on database % (expected pbl4_web)', v_db;
  END IF;

  UPDATE "NeuralTrainingSample" AS n
  SET "datasetId" = NULL
  FROM (
    VALUES
      ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
      ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80)),
      ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80))
  ) AS target(id, expected_dataset_id)
  WHERE n."id" = target.id
    AND n."datasetId" = target.expected_dataset_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected exactly 3 updated rows, got % — rolling back transaction', v_updated;
  END IF;
END $$;
```

### Step 5 — Post-Update Orphan, Baseline & Sub-Field SHA-256 Verification Before `COMMIT`

Execute inside the **same uncommitted transaction** before issuing `COMMIT;`:

```sql
-- PLAN ONLY — Pre-COMMIT assertions inside the open transaction
DO $$
DECLARE
  v_total integer;
  v_non_null integer;
  v_null integer;
  v_orphan_remaining integer;
  v_seeded_intact integer;
  v_subfield_matches integer;
BEGIN
  SELECT
    COUNT(*),
    COUNT("datasetId"),
    COUNT(*) FILTER (WHERE "datasetId" IS NULL)
  INTO v_total, v_non_null, v_null
  FROM "NeuralTrainingSample";

  IF v_total <> 15 OR v_non_null <> 4 OR v_null <> 11 THEN
    RAISE EXCEPTION 'ABORT: Unexpected table counts total=%, non_null=%, null=%', v_total, v_non_null, v_null;
  END IF;

  SELECT COUNT(*) INTO v_orphan_remaining
  FROM "NeuralTrainingSample"
  WHERE "datasetId" IN ('rec-48ea768e', 'rec-60c42a5e', 'rec-37783a0a');

  IF v_orphan_remaining <> 0 THEN
    RAISE EXCEPTION 'ABORT: % orphan datasetId rows still remain', v_orphan_remaining;
  END IF;

  SELECT COUNT(*) INTO v_seeded_intact
  FROM "NeuralTrainingSample"
  WHERE "datasetId" IN ('rec-01', 'rec-02', 'rec-03');

  IF v_seeded_intact <> 4 THEN
    RAISE EXCEPTION 'ABORT: Seeded rec-01/rec-02/rec-03 row count changed to %', v_seeded_intact;
  END IF;

  SELECT COUNT(*) INTO v_subfield_matches
  FROM "NeuralTrainingSample" n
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
    ON n."id" = expected.id
  WHERE n."datasetId" IS NULL
    AND encode(sha256(convert_to(n."spectralBandsJson", 'UTF8')), 'hex') = expected.s_sha
    AND encode(sha256(convert_to(n."featureVectorJson", 'UTF8')), 'hex') = expected.f_sha
    AND encode(sha256(convert_to(n."waveformPreviewJson", 'UTF8')), 'hex') = expected.w_sha;

  IF v_subfield_matches <> 3 THEN
    RAISE EXCEPTION 'ABORT: Sub-field SHA-256 verification matched only % of 3 rows', v_subfield_matches;
  END IF;
END $$;

COMMIT;
```

### Step 6 — Exact Rollback SQL & Full `pg_restore` Fallback

#### Option 6A — Targeted 3-Row Rollback SQL *(Restores Exact Pre-Remediation State)*

```sql
-- PLAN ONLY — Targeted Rollback SQL (restores original datasetId on exact 3 UUIDs)
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
  v_db text;
  v_restored integer;
  v_combined_sha text;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Refusing rollback on unexpected database %', v_db;
  END IF;

  UPDATE "NeuralTrainingSample" AS n
  SET "datasetId" = orig.dataset_id
  FROM (
    VALUES
      ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
      ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80)),
      ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80))
  ) AS orig(id, dataset_id)
  WHERE n."id" = orig.id
    AND n."datasetId" IS NULL;

  GET DIAGNOSTICS v_restored = ROW_COUNT;
  IF v_restored <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3 restored rows, got %', v_restored;
  END IF;

  SELECT encode(
    sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s.id), 'UTF8')),
    'hex'
  )
  INTO v_combined_sha
  FROM "NeuralTrainingSample" s
  WHERE s."id" IN (
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid,
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid
  );

  IF v_combined_sha <> '123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b' THEN
    RAISE EXCEPTION 'ABORT: Post-rollback 3-row SHA-256 mismatch (%)', v_combined_sha;
  END IF;
END $$;

COMMIT;
```

#### Option 6B — Full Database `pg_restore.exe` Fallback

If any broader anomaly occurs or targeted rollback fails:

1. Terminate all application server processes and active connections to `pbl4_web`.
2. Verify `pbl4_web_pre_5dc2.dump` SHA-256 against Step 1 records.
3. Restore into a clean empty replacement database (or `--clean --if-exists` after verifying `pbl4_web_phase5dc2_restore_check` succeeded) using:
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web `
     --clean --if-exists --exit-on-error --verbose `
     "$BackupDir\pbl4_web_pre_5dc2.dump"
   ```
4. Verify all `36/36` public tables and combined 3-row SHA-256 `123e5176...`.

### Step 7 — Application Smoke Tests & Cross-Table Orphan Verification

| # | Smoke Check Target | Verification Scope & Safeguard | Expected Result |
| ---: | :--- | :--- | :--- |
| 1 | `GET /api/neural-db/samples` | Read-only check against remediated `pbl4_web` | `200 OK`; returns `15` samples cleanly with `datasetId: null` on the 3 remediated rows |
| 2 | `GET /api/neural-db/stats` | Read-only check against remediated `pbl4_web` | `200 OK`; `totalSamples: 15`, counts and averages match pre-remediation baseline |
| 3 | `GET /api/neural-db/export` | Read-only export (`jsonl`/`csv`) | `200 OK`; valid export with zero null-pointer crashes on `datasetId: null` |
| 4 | `POST /api/qeeg/save-to-platform` | Run in isolated rehearsal/test DB or rollback-isolated check (do not pollute `pbl4_web`) | `201 Created` on valid save, or clean rejection without creating any new orphan `datasetId` |
| 5 | `POST /api/consultations` | Run in isolated rehearsal/test DB (verify G2 `OWNER_ONLY` rejection on nonexistent `datasetId`) | `403 DATASET_REFERENCE_FORBIDDEN` for invalid/orphan `datasetId`, `400 VALIDATION_ERROR` for malformed ID |
| 6 | `reconcile-json-vs-pg.ts` (`crossTableOrphanDatasetIds`) | **Scope Note:** `reconcile-json-vs-pg.ts` CLI refuses `pbl4_web` by design (`assertSafeTargetDatabase`) and requires Migration #9 (`EegDataset`). Run against a cloned staging copy of post-remediation `pbl4_web` after applying Migration #9 + Phase 5B JSON import; supplement on `pbl4_web` directly with a read-only SQL check verifying all non-null `datasetId` values in `NeuralTrainingSample`, `DataBankListing`, and `ConsultationTicket` belong to `('rec-01','rec-02','rec-03')`. | `crossTableOrphanDatasetIds: []` (`0` orphan references across all tables) |

### Step 8 — Independent Evidence Review & Clean PostgreSQL Shutdown

1. Submit all terminal stdout/stderr logs, archive checksums, pre/post SQL assertions, and smoke-test results to an independent **`adversarial-review-gate`** audit before declaring remediation complete.
2. Shut down the embedded PostgreSQL cluster cleanly:
   ```powershell
   & "D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe" `
     -D "D:\Antigravity\Neurolink_V1.1\server\data\db" stop -m fast
   ```
3. Verify `TCP 127.0.0.1:5432` closed (`False`), `postgres.exe` process count `0`, and `server\data\db\postmaster.pid` absent.

---

## 5. Final Pre-Execution Validation Checklist

- [ ] **Owner Decision Signed:** Explicit human approval recorded for Option 2 (`OPTION_2_ARCHIVE_AND_NULLIFY`) and ML exclusion handling of `rec-60c42a5e`.
- [ ] **Correct Binaries Selected:** `@embedded-postgres` `pg_ctl.exe` (`16.14`) used for cluster lifecycle; `C:\Program Files\PostgreSQL\16\bin\{pg_dump,pg_restore,psql}.exe` (`16.16`) used for backup/restore/SQL.
- [ ] **Native Dump & Throwaway Restore Verified:** `pbl4_web_pre_5dc2.dump` created (`exit 0`), `pg_restore --list` clean, `pbl4_web_phase5dc2_restore_check` restored (`36/36` tables) and dropped cleanly.
- [ ] **Immutable 3-Row Archive Locked:** `manifest.json` + 3 `.snapshot.json` files + `SHA256SUMS.txt` verified against `123e5176...` and set to `0o444`.
- [ ] **Transaction Guarded:** `BEGIN`, `lock_timeout = '5s'`, `statement_timeout = '15s'`, dual `(id, datasetId)` predicate, `ROW_COUNT = 3`, and pre-`COMMIT` sub-field SHA-256 checks executed verbatim.
- [ ] **Smoke & Reconciliation Verified:** API smoke checks passed without polluting `pbl4_web`, `crossTableOrphanDatasetIds = []` verified on cloned staging DB + read-only SQL check on `pbl4_web`.
- [ ] **Clean Shutdown & Review Gate:** `adversarial-review-gate` passed and PostgreSQL cluster stopped cleanly (`0` `postgres.exe`, `:5432` closed).

---

## 6. Epistemic Classification & Final Gate

### 6.1 Verified Facts

- Current `pbl4_web` state (`PostgreSQL 16.14`, `TimeZone = Asia/Bangkok`, `8` `_prisma_migrations`, `36` public tables): `NeuralTrainingSample = 15` (`8` `TRAIN`, `4` unverified `TRAIN`, `3` orphan `datasetId`), `DataBankListing = 5`, `ConsultationTicket = 4`, `DeviceRecordingSession = 2`, `User = 7`, `CreditTransaction = 32`, `Notification = 21`, `HealthCheckIn = 9`, `Post = 4`, `Comment = 3`, `Contribution = 2`.
- The 3 target rows' UUIDs (`6f517cf1-...`, `ecfecca8-...`, `4e5e8efd-...`), `datasetId`s (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`), raw `TIMESTAMP(3)` `createdAt` values, `row_to_json` byte lengths/SHA-256s, 9 sub-field SHA-256s, and 3 combined SHA-256 fingerprints (`123e5176...`, `6f705b96...`, `e434d10a...`) are empirically verified on `pbl4_web`.
- Native client tooling `16.16` (`C:\Program Files\PostgreSQL\16\bin\pg_dump.exe`, `pg_restore.exe`, `psql.exe`) is absent from system `PATH`, requires full executable paths, and successfully interoperated with embedded `16.14` in Phase 5D-A (`319,478 B`, `7EB2F74E...`, `43/43` tables).
- `C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe` fails on `server\data\db` due to missing `share/timezone`; `@embedded-postgres` `pg_ctl.exe` (`124,928 B`) must be used.
- [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts#L61) refuses `pbl4_web` and `pbl4_web_test` via `assertSafeTargetDatabase`.

### 6.2 Engineering Assumptions

- No concurrent write processes mutate the 3 target `NeuralTrainingSample` rows during the `5s` lock window once application servers are paused or quiescent.
- Existing Phase 5D-C1 write-path guardrails (`POST /api/neural-db/samples`, `POST /api/consultations`, `POST /api/qeeg/save-to-platform`) prevent new orphan `datasetId` rows from entering after remediation while `STATE_STORE_BACKEND` remains in pre-cutover operation.
- The throwaway rehearsal database `pbl4_web_phase5dc2_restore_check` can be created and dropped cleanly on the embedded `16.14` instance with sufficient local disk space.

### 6.3 Unresolved Questions

- **Option 2 vs. Option 4 Approval:** Owner confirmation is still pending on whether to nullify `datasetId` (Option 2) or delete the 3 synthetic dev rows (Option 4), and whether `rec-60c42a5e` (`VASCULAR_STROKE` / `COGNITIVE_FATIGUE`) requires an explicit ML exclusion flag beyond `verifiedById = NULL`.
- **Smoke-Test Execution Environment:** Whether Step 7 `POST /api/qeeg/save-to-platform` and `POST /api/consultations` smoke tests will run strictly against an isolated staging copy (`pbl4_web_phase5dc2_smoke`) or `pbl4_web_test` so `pbl4_web` retains exact `15`/`4` row counts.

### 6.4 Proposed Future Operations *(NOT Executed)*

- Execute Task E (native `pg_dump -Fc`, `pg_restore --list`, `pbl4_web_phase5dc2_restore_check` rehearsal, and immutable 3-row JSON archive capture) followed by Task F Steps 2–8 **only after** explicit human authorization.
- After Task F completes and passes `adversarial-review-gate`, proceed to Phase 5D-B Migration #9 (`EegDataset`) + FK `NOT VALID` / `VALIDATE CONSTRAINT` rollout under a separate approved change plan.

---

**Final Gate:** **`READY WITH RESTRICTIONS — ADDITIONAL SAFEGUARDS REQUIRED`**
