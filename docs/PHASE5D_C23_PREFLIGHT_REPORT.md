# Phase 5D-C2.3 — Stage A Read-Only Preflight & Execution Preparation Report

> **Verdict:** **`AWAITING EXPLICIT APPROVAL FOR DATABASE MODIFICATION`**
>
> **Zero-Write Guarantee (Stage A):** **ZERO** `UPDATE`, `DELETE`, `INSERT`, `TRUNCATE`, `ALTER`, `DROP`, or `CREATE` statements were executed during Stage A. Every `psql.exe` session enforced `PGOPTIONS="-c default_transaction_read_only=on"` and explicitly asserted `current_setting('default_transaction_read_only') = 'on'` and `current_database() = 'pbl4_web'` before running any query. Zero edits were made to `pbl4_web`, `pbl4_web_test`, `server/storage/state/*.json`, backup/archive files, `schema.prisma`, Prisma migrations, `server/src/`, `client/`, or `mobile/`.

**Document ID:** `NL-ARCH-P5DC23-PRE-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`, `public` schema)  
**Verified Backup & Archive Directory:** [phase5d_c2_2_20261226T041606Z](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z)  
**Stage A Machine Baseline JSON:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\phase5dc23_stageA_baseline.json`  
**Stage A PG Server Log:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\phase5dc23_stageA_pg.log`

---

## 1. Stage A Execution Summary & Gate Checks

All Stage A preflight checks passed with zero discrepancies across disk artifacts, live `pbl4_web` metadata, `23`-column record parity, cross-table isolation, and clean embedded PostgreSQL lifecycle management.

| Preflight Gate | Result | Verified Empirical Evidence |
| :--- | :--- | :--- |
| **Read-Only Session Guard** | **PASS** | `PGOPTIONS="-c default_transaction_read_only=on"` active; `current_setting('default_transaction_read_only') = 'on'`, `transaction_read_only = 'on'`; **`0`** write SQL statements executed |
| **Backup Dump & TOC** | **PASS** | `pbl4_web_full.dump` (`294,876 B`, `IsReadOnly=True`) SHA-256 `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`; `pg_restore.exe --list` exit `0` (`287` lines, `0` stderr); `restore_validation_report.json` `overallPassed: true` |
| **Orphan Archive Parity** | **PASS** | All `4` files in `historical_orphans\` match SHA-256 (`IsReadOnly=True`); `3` records × `23` keys re-parsed; combined SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` |
| **Live DB Identity** | **PASS** | `pbl4_web`, `PostgreSQL 16.14`, `::1/128:5432`, `public`, `Asia/Bangkok`, `UTF8`, `8` `_prisma_migrations`, `36` public tables, `15` `NeuralTrainingSample` rows |
| **Orphan Isolation** | **PASS** | Only `rec-01` (`1`), `rec-02` (`2`), `rec-03` (`1`), `rec-37783a0a` (`1`), `rec-48ea768e` (`1`), `rec-60c42a5e` (`1`) are non-null (**`0`** additional orphans) |
| **23-Column Live vs Archive** | **PASS** | `3/3` targets matched by `(id, datasetId)`, all `verifiedById IS NULL`, all `split = 'TRAIN'`, **`0`** field diffs across all `23` columns |
| **Unrelated Rows & 34-Table Scan** | **PASS** | `12` unrelated rows baseline SHA-256 `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`; **`0`** references across `34` other non-migration public tables (`386` columns scanned) |
| **Embedded PG Shutdown** | **PASS** | `pg_ctl.exe stop -m fast` exit `0`; `TCP_5432=False`, `postgres.exe=0`, `postmaster.pid=False` |

---

## 2. Database Identity & Embedded Cluster Lifecycle

Embedded PostgreSQL `16.14` (`D:\Antigravity\Neurolink_V1.1\server\data\db`) was started cleanly via `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe` (`TCP_5432=True`) and interrogated via `C:\Program Files\PostgreSQL\16\bin\psql.exe` (`16.16`) under `default_transaction_read_only = on`.

| Identity / Configuration Field | Verified Value |
| :--- | :--- |
| **`current_database()`** | `pbl4_web` |
| **`version()`** | `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit` (`server_version_num = 160014`) |
| **`inet_server_addr()` / `inet_server_port()`** | `::1/128` / `5432` |
| **`current_schema()`** | `public` |
| **`current_setting('default_transaction_read_only')`** | `on` |
| **`current_setting('transaction_read_only')`** | `on` |
| **`current_setting('TimeZone')`** | `Asia/Bangkok` |
| **`current_setting('server_encoding')`** | `UTF8` (`lc_collate = C`, `lc_ctype = C`) |
| **`_prisma_migrations` Count** | `8` (latest: `20261119000000_hardware_devices_and_telemetry`) |
| **`pg_tables` (`schemaname = 'public'`)** | `36` (`35` application tables + `_prisma_migrations`) |
| **`NeuralTrainingSample` Total Rows** | `15` (`7` non-null `datasetId`, `8` `datasetId IS NULL`) |
| **Graceful Shutdown Proof** | `pg_ctl.exe stop -m fast` exit `0`; `TCP_5432=False`, `postgres.exe=0`, `postmaster.pid=False` |

### 2.1 Distinct Non-Null `datasetId` Distribution in `NeuralTrainingSample`

| `datasetId` Value | Row Count | Classification | Stage B Action |
| :--- | ---: | :--- | :--- |
| `rec-01` | `1` | Seeded baseline dataset | Untouched |
| `rec-02` | `2` | Seeded baseline dataset | Untouched |
| `rec-03` | `1` | Seeded baseline dataset | Untouched |
| `rec-37783a0a` | `1` | Historical orphan target #1 | Set `datasetId = NULL` |
| `rec-48ea768e` | `1` | Historical orphan target #2 | Set `datasetId = NULL` |
| `rec-60c42a5e` | `1` | Historical orphan target #3 | Set `datasetId = NULL` |
| **Total Non-Null (`datasetId IS NOT NULL`)** | **`7`** | **`4` seeded + `3` target orphans (`0` additional orphans)** | **`4` post-Stage B** |

---

## 3. Target Record Verification (`23` Columns), Unrelated-Row Baseline & 34-Table Isolation

### 3.1 Live `pbl4_web` vs. C2.2 Archive (`historical_orphans.json`) Parity (`ORDER BY s."id" ASC`)

All `3` target rows were matched simultaneously by `(id, datasetId)`. Each row returned `23` columns, `verifiedById IS NULL`, `split = 'TRAIN'`, and **0 field diffs** against `historical_orphans.json`.

| Field / Digest | Target 1 | Target 2 | Target 3 |
| :--- | :--- | :--- | :--- |
| **`id` (UUID)** | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` |
| **`datasetId`** | `rec-37783a0a` | `rec-48ea768e` | `rec-60c42a5e` |
| **`subjectCode`** | `NL-LPHA` | `NL-_LVO` | `SIM-VASC-01` |
| **`clinicalCategory`** | `SLEEP_COGNITIVE` | `VASCULAR_STROKE` | `VASCULAR_STROKE` |
| **`groundTruthLabel`** | `CONTROL` | `ISCHEMIC_STROKE` | `COGNITIVE_FATIGUE` |
| **`split` / `verifiedById`** | `TRAIN` / `null` | `TRAIN` / `null` | `TRAIN` / `null` |
| **Columns / Field Diffs vs Archive** | `23` / `0` | `23` / `0` | `23` / `0` |
| **`row_to_json(s)::text` Size** | `79,854 B` | `84,502 B` | `84,924 B` |
| **`row_to_json(s)::text` SHA-256** | `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` | `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` | `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` |
| **`spectralBandsJson` (`60 B`) SHA-256** | `3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb` | `7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975` | `0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b` |
| **`featureVectorJson` SHA-256** | `a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0` (`704 B`) | `67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2` (`587 B`) | `73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f` (`704 B`) |
| **`waveformPreviewJson` SHA-256** | `357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd` (`78,409 B`) | `940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13` (`83,151 B`) | `22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef` (`83,466 B`) |

- **Combined `|`-Joined 3-Row SHA-256 (`ORDER BY s."id" ASC`):** `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` (both live `pbl4_web` and re-parsed `historical_orphans.json`).

### 3.2 Unrelated `12`-Row Baseline & `34`-Table Zero-Reference Proof

- **12 Unrelated `NeuralTrainingSample` Rows (`WHERE id NOT IN (...)`, `string_agg(row_to_json(s)::text, '|' ORDER BY s."id")`)**:
  - **Row Count:** `12`
  - **Baseline SHA-256 (UTF-8):** `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`
  - **Expected Post-Stage B SHA-256:** `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab` (must remain 100% unchanged before `COMMIT;`)
- **Cross-Table Reference Scan (`34` Other Non-Migration Public Tables):**
  - **Scope:** All `34` `public` tables excluding `NeuralTrainingSample` and `_prisma_migrations`, scanning **`386` columns** via `position(needle in col::text) > 0` for all `3` target UUIDs and all `3` `datasetId` strings.
  - **Total Matches Found:** **`0`** (zero downstream references).

### 3.3 Complete `36`-Table Baseline Row Counts (`pbl4_web`)

| # | Public Table | Baseline Rows | # | Public Table | Baseline Rows |
| ---: | :--- | ---: | ---: | :--- | ---: |
| 1 | `Comment` | `3` | 19 | `NeuralTrainingSample` | `15` |
| 2 | `ConsultationReply` | `2` | 20 | `Notification` | `21` |
| 3 | `ConsultationTicket` | `4` | 21 | `PaymentOrder` | `46` |
| 4 | `Contribution` | `2` | 22 | `PayoutRequest` | `0` |
| 5 | `ContributionReview` | `2` | 23 | `Post` | `4` |
| 6 | `Conversation` | `4` | 24 | `PostLike` | `9` |
| 7 | `ConversationParticipant` | `8` | 25 | `PostMedia` | `0` |
| 8 | `CreditTransaction` | `32` | 26 | `ProfessionalProfile` | `5` |
| 9 | `CreditWallet` | `7` | 27 | `Report` | `0` |
| 10 | `DataBankListing` | `5` | 28 | `RewardCatalog` | `5` |
| 11 | `DataBankPurchase` | `1` | 29 | `RewardRedemption` | `0` |
| 12 | `DeviceAlert` | `2` | 30 | `Session` | `63` |
| 13 | `DeviceRecordingSession` | `2` | 31 | `User` | `7` |
| 14 | `DeviceTelemetryLog` | `26` | 32 | `VerificationAuditLog` | `10` |
| 15 | `Follow` | `7` | 33 | `VerificationDocument` | `5` |
| 16 | `HardwareDevice` | `2` | 34 | `VerificationRequest` | `5` |
| 17 | `HealthCheckIn` | `9` | 35 | `WorkingPlanBlock` | `6` |
| 18 | `Message` | `3` | 36 | `_prisma_migrations` | `8` |

---

## 4. Backup, Archive & State File Integrity Verification

### 4.1 Backup & Historical Orphan Archive Artifacts (`phase5d_c2_2_20261226T041606Z`)

| Artifact | Size | `IsReadOnly` | Verified Lowercase SHA-256 | Additional Check |
| :--- | ---: | :--- | :--- | :--- |
| [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) | `294,876 B` | `True` | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` | `pg_restore --list` exit `0` (`287` lines, `0` stderr) |
| [restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json) | `5,118 B` | `False` | *(validated JSON report)* | `overallPassed: true` (`36/36` tables, `0` diffs) |
| [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) | `501,764 B` | `True` | `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687` | `3` records × `23` keys; combined `123e5176...` |
| [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) | `2,256 B` | `True` | `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065` | Matches `SHA256SUMS.txt` |
| [SHA256SUMS.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/SHA256SUMS.txt) | `342 B` | `True` | `f8f179f0c1d200b6622157c83890d4c23bfbfd4910884872d66f07b875d9a898` | Checksum index verified |
| [ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md) | `2,017 B` | `True` | `4526732dbdb1daffd668118bf6157180deb7dc428639d7d17b9f3ae07394f03e` | Matches `SHA256SUMS.txt` |

### 4.2 JSON State Store Checksums (`server/storage/state/`)

| State File | Byte Size | Pre-Run & Post-Run SHA-256 (Lowercase) | Status |
| :--- | ---: | :--- | :--- |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976 B` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Unmodified (`0` writes) |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064 B` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Unmodified (`0` writes) |

---

## 5. Planned Stage B Execution SQL *(NOT EXECUTED — AWAITING APPROVAL)*

- **Target Database:** `pbl4_web`
- **Transaction Isolation & Timeouts:** `BEGIN ISOLATION LEVEL REPEATABLE READ;`, `SET LOCAL lock_timeout = '5s';`, `SET LOCAL statement_timeout = '15s';`
- **Expected Affected Row Count:** **`3`** (`GET DIAGNOSTICS v_updated = ROW_COUNT; IF v_updated <> 3 THEN RAISE EXCEPTION ...`)
- **Fail-Closed Pre-`COMMIT` Invariants:**
  1. `current_database() = 'pbl4_web'`
  2. `SELECT ... FOR UPDATE` keyed by `(id, datasetId)` locks exactly `3` rows (`verifiedById IS NULL` and `split = 'TRAIN'`)
  3. All `9` sub-field SHA-256 digests (`spectralBandsJson`, `featureVectorJson`, `waveformPreviewJson` × `3` rows) match Stage A/C2.2 baseline before and after `UPDATE`
  4. Unrelated `12`-row SHA-256 equals `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab` both before `UPDATE` and after `UPDATE` before `COMMIT`
  5. Post-update counts: `total = 15`, `non_null = 4`, `null = 11`, `3/3` targets have `datasetId IS NULL`, `0` remaining orphan `datasetId` rows, `4` seeded `rec-01`/`rec-02`/`rec-03` rows intact

```sql
-- STAGE B PLAN ONLY — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
  v_db text;
  v_locked integer;
  v_pre_subfields integer;
  v_pre_unrelated_sha text;
  v_updated integer;
  v_total integer;
  v_non_null integer;
  v_null integer;
  v_targets_null integer;
  v_orphan_remaining integer;
  v_seeded_intact integer;
  v_post_subfields integer;
  v_post_unrelated_sha text;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Unexpected database % (expected pbl4_web)', v_db;
  END IF;

  -- 1. Lock exact 3 target rows keyed by BOTH id AND datasetId
  PERFORM 1
  FROM "NeuralTrainingSample" n
  WHERE (n."id", n."datasetId") IN (
    ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80)),
    ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
    ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80))
  )
  AND n."verifiedById" IS NULL
  AND n."split" = 'TRAIN'::"DatasetSplit"
  ORDER BY n."id" ASC
  FOR UPDATE;

  GET DIAGNOSTICS v_locked = ROW_COUNT;
  IF v_locked <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3 locked target rows (verifiedById IS NULL, split=TRAIN), got %', v_locked;
  END IF;

  -- 2. Precondition: verify all 9 sub-field SHA-256 digests & 12-unrelated-row baseline
  SELECT COUNT(*) INTO v_pre_subfields
  FROM "NeuralTrainingSample" n
  JOIN (
    VALUES
      (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
        'rec-37783a0a'::varchar(80),
        '3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb',
        'a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0',
        '357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd'
      ),
      (
        '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
        'rec-48ea768e'::varchar(80),
        '7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975',
        '67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2',
        '940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13'
      ),
      (
        'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid,
        'rec-60c42a5e'::varchar(80),
        '0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b',
        '73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f',
        '22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef'
      )
  ) AS exp(id, expected_did, s_sha, f_sha, w_sha)
    ON n."id" = exp.id AND n."datasetId" = exp.expected_did
  WHERE n."verifiedById" IS NULL
    AND n."split" = 'TRAIN'::"DatasetSplit"
    AND encode(sha256(convert_to(n."spectralBandsJson", 'UTF8')), 'hex') = exp.s_sha
    AND encode(sha256(convert_to(n."featureVectorJson", 'UTF8')), 'hex') = exp.f_sha
    AND encode(sha256(convert_to(n."waveformPreviewJson", 'UTF8')), 'hex') = exp.w_sha;

  IF v_pre_subfields <> 3 THEN
    RAISE EXCEPTION 'ABORT: Precondition sub-field SHA-256 check matched % of 3 rows', v_pre_subfields;
  END IF;

  SELECT encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
  INTO v_pre_unrelated_sha
  FROM "NeuralTrainingSample" s
  WHERE s."id" NOT IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  );

  IF v_pre_unrelated_sha <> 'cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab' THEN
    RAISE EXCEPTION 'ABORT: Precondition 12-unrelated-row SHA-256 mismatch: %', v_pre_unrelated_sha;
  END IF;

  -- 3. Scoped 3-row UPDATE keyed by BOTH id AND datasetId (Expected affected rows = 3)
  UPDATE "NeuralTrainingSample" AS n
  SET "datasetId" = NULL
  FROM (
    VALUES
      ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80)),
      ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
      ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80))
  ) AS target(id, expected_dataset_id)
  WHERE n."id" = target.id
    AND n."datasetId" = target.expected_dataset_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected ROW_COUNT = 3, got %', v_updated;
  END IF;

  -- 4. Pre-COMMIT post-update verification checks
  SELECT COUNT(*) INTO v_targets_null
  FROM "NeuralTrainingSample" n
  WHERE n."id" IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  )
  AND n."datasetId" IS NULL;

  IF v_targets_null <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3/3 targets with datasetId IS NULL, got %', v_targets_null;
  END IF;

  SELECT
    COUNT(*),
    COUNT("datasetId"),
    COUNT(*) FILTER (WHERE "datasetId" IS NULL)
  INTO v_total, v_non_null, v_null
  FROM "NeuralTrainingSample";

  IF v_total <> 15 OR v_non_null <> 4 OR v_null <> 11 THEN
    RAISE EXCEPTION 'ABORT: Post-update count mismatch total=%, non_null=%, null=%', v_total, v_non_null, v_null;
  END IF;

  SELECT COUNT(*) INTO v_orphan_remaining
  FROM "NeuralTrainingSample"
  WHERE "datasetId" IN ('rec-37783a0a', 'rec-48ea768e', 'rec-60c42a5e');

  IF v_orphan_remaining <> 0 THEN
    RAISE EXCEPTION 'ABORT: % orphan datasetId rows remain', v_orphan_remaining;
  END IF;

  SELECT COUNT(*) INTO v_seeded_intact
  FROM "NeuralTrainingSample"
  WHERE "datasetId" IN ('rec-01', 'rec-02', 'rec-03');

  IF v_seeded_intact <> 4 THEN
    RAISE EXCEPTION 'ABORT: Seeded rec-01/rec-02/rec-03 count changed to %', v_seeded_intact;
  END IF;

  SELECT COUNT(*) INTO v_post_subfields
  FROM "NeuralTrainingSample" n
  JOIN (
    VALUES
      (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
        '3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb',
        'a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0',
        '357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd'
      ),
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
      )
  ) AS exp(id, s_sha, f_sha, w_sha)
    ON n."id" = exp.id
  WHERE n."datasetId" IS NULL
    AND encode(sha256(convert_to(n."spectralBandsJson", 'UTF8')), 'hex') = exp.s_sha
    AND encode(sha256(convert_to(n."featureVectorJson", 'UTF8')), 'hex') = exp.f_sha
    AND encode(sha256(convert_to(n."waveformPreviewJson", 'UTF8')), 'hex') = exp.w_sha;

  IF v_post_subfields <> 3 THEN
    RAISE EXCEPTION 'ABORT: Post-update sub-field SHA-256 check matched % of 3 rows', v_post_subfields;
  END IF;

  SELECT encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
  INTO v_post_unrelated_sha
  FROM "NeuralTrainingSample" s
  WHERE s."id" NOT IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  );

  IF v_post_unrelated_sha <> 'cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab' THEN
    RAISE EXCEPTION 'ABORT: Post-update 12-unrelated-row SHA-256 changed to %', v_post_unrelated_sha;
  END IF;
END $$;

COMMIT;
```

---

## 6. Exact Level A & Level B Rollback Strategies

### 6.1 Level A — Pre-`COMMIT` `ROLLBACK` & Post-`COMMIT` Targeted 3-Row Restore SQL

1. **Pre-`COMMIT` Automatic / Manual `ROLLBACK`:** Any exception inside the `DO $$ ... END $$;` block aborts the uncommitted `REPEATABLE READ` transaction; running `ROLLBACK;` leaves `pbl4_web` byte-for-byte identical to Stage A.
2. **Post-`COMMIT` Targeted 3-Row Restore SQL (Keyed by `(id, datasetId IS NULL)`):** Restores the exact original `datasetId` strings from `historical_orphans.json` and verifies all `9` sub-field hashes, the combined 3-row SHA-256 (`123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`), and the 12-unrelated-row SHA-256 (`cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`) before `COMMIT;`.

```sql
-- LEVEL A POST-COMMIT TARGETED ROLLBACK SQL — RESTORES ORIGINAL datasetId VALUES
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
  v_db text;
  v_locked integer;
  v_restored integer;
  v_subfields integer;
  v_combined_sha text;
  v_unrelated_sha text;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Unexpected database % (expected pbl4_web)', v_db;
  END IF;

  PERFORM 1
  FROM "NeuralTrainingSample" n
  WHERE n."id" IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  )
  AND n."datasetId" IS NULL
  ORDER BY n."id" ASC
  FOR UPDATE;

  GET DIAGNOSTICS v_locked = ROW_COUNT;
  IF v_locked <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3 locked NULL-datasetId rows, got %', v_locked;
  END IF;

  UPDATE "NeuralTrainingSample" AS n
  SET "datasetId" = orig.original_dataset_id
  FROM (
    VALUES
      ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80)),
      ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
      ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80))
  ) AS orig(id, original_dataset_id)
  WHERE n."id" = orig.id
    AND n."datasetId" IS NULL;

  GET DIAGNOSTICS v_restored = ROW_COUNT;
  IF v_restored <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3 restored rows, got %', v_restored;
  END IF;

  SELECT COUNT(*) INTO v_subfields
  FROM "NeuralTrainingSample" n
  JOIN (
    VALUES
      (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
        '3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb',
        'a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0',
        '357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd'
      ),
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
      )
  ) AS exp(id, s_sha, f_sha, w_sha)
    ON n."id" = exp.id
  WHERE encode(sha256(convert_to(n."spectralBandsJson", 'UTF8')), 'hex') = exp.s_sha
    AND encode(sha256(convert_to(n."featureVectorJson", 'UTF8')), 'hex') = exp.f_sha
    AND encode(sha256(convert_to(n."waveformPreviewJson", 'UTF8')), 'hex') = exp.w_sha;

  IF v_subfields <> 3 THEN
    RAISE EXCEPTION 'ABORT: Level A rollback sub-field check matched % of 3 rows', v_subfields;
  END IF;

  SELECT encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
  INTO v_combined_sha
  FROM "NeuralTrainingSample" s
  WHERE s."id" IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  );

  IF v_combined_sha <> '123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b' THEN
    RAISE EXCEPTION 'ABORT: Level A rollback combined 3-row SHA-256 mismatch: %', v_combined_sha;
  END IF;

  SELECT encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
  INTO v_unrelated_sha
  FROM "NeuralTrainingSample" s
  WHERE s."id" NOT IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  );

  IF v_unrelated_sha <> 'cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab' THEN
    RAISE EXCEPTION 'ABORT: Level A rollback 12-unrelated-row SHA-256 mismatch: %', v_unrelated_sha;
  END IF;
END $$;

COMMIT;
```

### 6.2 Level B — Full `pg_restore.exe` Disaster Recovery (Isolated Target First)

If Level A is insufficient or any broader structural corruption is suspected:

1. **Verify Dump Digest Before Restoring:** Confirm SHA-256 of `D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump` (`294,876 B`) equals `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`.
2. **Stop App Processes & Boot Embedded PG Safely:** Stop any Node.js/Express processes, and start `server\data\db` exclusively via `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe`.
3. **Restore Into Isolated Target Database First (`pbl4_web_recovery`):**
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d postgres `
     -c "CREATE DATABASE pbl4_web_recovery ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;"

   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_recovery `
     --exit-on-error --verbose `
     "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump"
   ```
4. **Verify Isolated Target Parity (`pbl4_web_recovery`):** Assert `36/36` public tables match Section 3.3 counts, `8` `_prisma_migrations`, `109` indexes, `105` constraints, `1` trigger, `1` user function, combined 3-row SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`, and 12-unrelated-row SHA-256 `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`.
5. **Promote / Replace `pbl4_web` Only After Isolated Verification Succeeds:** Terminate active sessions on `pbl4_web`, restore via `pg_restore.exe --clean --if-exists --exit-on-error` (or swap database names), re-verify all `36` table counts and checksums, and drop `pbl4_web_recovery`.

---

## 7. Stage A Final Verdict

**`AWAITING EXPLICIT APPROVAL FOR DATABASE MODIFICATION`**
