# Phase 5D-C2.2 — Future Execution & Rollback Plan (`Phase 5D-C2.3` — NOT EXECUTED)

> **Gate Status:** **`APPROVED`** *(Plan & Backup Readiness Certified; Execution Deferred)*
>
> **CRITICAL EXECUTION BOUNDARY — NOT EXECUTED:** **ZERO** `UPDATE`, `DELETE`, or `pg_restore` mutations have been executed against `pbl4_web`. This document specifies the exact pre-check, locked transactional `UPDATE`, pre-`COMMIT` verification, targeted 3-row rollback SQL, and full `pg_restore.exe` disaster recovery procedure for **future Phase 5D-C2.3**. **Do NOT begin Phase 5D-C2.3 without explicit approval.** Note also that `IsReadOnly=True` is not cryptographic WORM immutability and backups currently reside on a single local drive pending an off-host DR copy.

**Document ID:** `NL-ARCH-P5DC22-RBK-001`  
**Verified Backup Artifact:** [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) (`294,876 B`, SHA-256 `1B92BB004FA9175B2F770D927522373AA4B2D6323C4B25E195E6B0CE07CCC57A`)  
**Verified Orphan Archive:** [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) (`501,764 B`, SHA-256 `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687`)  
**Archive Manifest:** [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) (`2,256 B`, SHA-256 `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065`)

---

## 1. Pre-Check Identification & Pre-Update SHA-256 Verification *(NOT EXECUTED)*

Before mutating any row in future Phase 5D-C2.3, verify archive checksums on disk (`SHA256SUMS.txt` / `manifest.json` / `historical_orphans.json`) and execute the following read-only pre-check against `pbl4_web`:

### 1.1 Exact Pre-Check Identification & Archive Parity Query

```sql
-- FUTURE PHASE 5D-C2.3 PLAN ONLY — DO NOT EXECUTE WITHOUT APPROVAL
SELECT
  current_database() AS db_name,
  COUNT(*) AS total_samples,
  COUNT("datasetId") AS non_null_dataset_count,
  COUNT(*) FILTER (WHERE "datasetId" IS NULL) AS null_dataset_count
FROM "NeuralTrainingSample";

SELECT
  s."id",
  s."datasetId",
  s."subjectCode",
  s."clinicalCategory",
  s."groundTruthLabel",
  s."verifiedById",
  octet_length(row_to_json(s)::text) AS row_json_bytes,
  encode(sha256(convert_to(row_to_json(s)::text, 'UTF8')), 'hex') AS row_json_sha256,
  encode(sha256(convert_to(s."spectralBandsJson", 'UTF8')), 'hex') AS spectral_sha256,
  encode(sha256(convert_to(s."featureVectorJson", 'UTF8')), 'hex') AS feature_sha256,
  encode(sha256(convert_to(s."waveformPreviewJson", 'UTF8')), 'hex') AS waveform_sha256
FROM "NeuralTrainingSample" s
WHERE s."id" IN (
  '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
  '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
  'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
)
ORDER BY s."id" ASC;

SELECT
  encode(
    sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')),
    'hex'
  ) AS combined_three_row_sha256
FROM "NeuralTrainingSample" s
WHERE s."id" IN (
  '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
  '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
  'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
);
```

### 1.2 Required Pre-Update Verification Values (Must Match `manifest.json` & `historical_orphans.json` 100%)

| Check Target | Required Pre-Update Value |
| :--- | :--- |
| **`current_database()` / Table Counts** | `pbl4_web`, `total_samples = 15`, `non_null_dataset_count = 7`, `null_dataset_count = 8` |
| **`combined_three_row_sha256`** | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` |
| **`4e5e8efd-0036-491f-95dd-7fe0f32e205e` (`rec-37783a0a`)** | `row_to_json`: `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` |
| **`6f517cf1-9c6b-4272-892e-9b4e886634ad` (`rec-48ea768e`)** | `row_to_json`: `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` |
| **`ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` (`rec-60c42a5e`)** | `row_to_json`: `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` |

---

## 2. Locked Transactional `UPDATE` & Pre-`COMMIT` Sub-Field SHA-256 Assertion *(NOT EXECUTED)*

The future Phase 5D-C2.3 mutation must run inside `psql.exe -v ON_ERROR_STOP=1` with:
- Explicit row locking via `SELECT ... FOR UPDATE` (`ORDER BY "id" ASC`)
- `UPDATE` predicate matching **both** exact `id` (full UUID) **and** exact original `datasetId`
- Fail-closed `IF v_updated <> 3 THEN RAISE EXCEPTION ...`
- Pre-`COMMIT` sub-field SHA-256 verification across `spectralBandsJson`, `featureVectorJson`, and `waveformPreviewJson`

```sql
-- FUTURE PHASE 5D-C2.3 PLAN ONLY — DO NOT EXECUTE WITHOUT APPROVAL
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
  v_db text;
  v_locked integer;
  v_updated integer;
  v_total integer;
  v_non_null integer;
  v_null integer;
  v_orphan_remaining integer;
  v_seeded_intact integer;
  v_subfield_matches integer;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Refusing execution on unexpected database % (expected pbl4_web)', v_db;
  END IF;

  -- 1. Acquire deterministic row locks before updating
  PERFORM 1
  FROM "NeuralTrainingSample" n
  WHERE (n."id", n."datasetId") IN (
    ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80)),
    ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
    ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80))
  )
  ORDER BY n."id" ASC
  FOR UPDATE;

  GET DIAGNOSTICS v_locked = ROW_COUNT;
  IF v_locked <> 3 THEN
    RAISE EXCEPTION 'ABORT: SELECT ... FOR UPDATE locked % rows (expected 3)', v_locked;
  END IF;

  -- 2. Scoped UPDATE matching BOTH full UUID id AND original datasetId
  UPDATE "NeuralTrainingSample" AS n
  SET "datasetId" = NULL
  FROM (
    VALUES
      ('4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid, 'rec-37783a0a'::varchar(80)),
      ('6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid, 'rec-48ea768e'::varchar(80)),
      ('ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid, 'rec-60c42a5e'::varchar(80))
  ) AS target(id, original_dataset_id)
  WHERE n."id" = target.id
    AND n."datasetId" = target.original_dataset_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 3 THEN
    RAISE EXCEPTION 'ABORT: Expected 3 updated rows, got % — rolling back', v_updated;
  END IF;

  -- 3. Pre-COMMIT row count & orphan elimination assertions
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
    RAISE EXCEPTION 'ABORT: % orphan datasetId rows still remain', v_orphan_remaining;
  END IF;

  SELECT COUNT(*) INTO v_seeded_intact
  FROM "NeuralTrainingSample"
  WHERE "datasetId" IN ('rec-01', 'rec-02', 'rec-03');

  IF v_seeded_intact <> 4 THEN
    RAISE EXCEPTION 'ABORT: Seeded rec-01/rec-02/rec-03 row count changed to %', v_seeded_intact;
  END IF;

  -- 4. Pre-COMMIT sub-field SHA-256 assertion against archive values
  SELECT COUNT(*) INTO v_subfield_matches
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
  ) AS expected(id, s_sha, f_sha, w_sha)
    ON n."id" = expected.id
  WHERE n."datasetId" IS NULL
    AND encode(sha256(convert_to(n."spectralBandsJson", 'UTF8')), 'hex') = expected.s_sha
    AND encode(sha256(convert_to(n."featureVectorJson", 'UTF8')), 'hex') = expected.f_sha
    AND encode(sha256(convert_to(n."waveformPreviewJson", 'UTF8')), 'hex') = expected.w_sha;

  IF v_subfield_matches <> 3 THEN
    RAISE EXCEPTION 'ABORT: Sub-field SHA-256 verification matched % of 3 rows', v_subfield_matches;
  END IF;
END $$;

COMMIT;
```

---

## 3. Targeted 3-Row Rollback SQL *(Restores Original `datasetId` from Archive Values)*

If rollback is required after Phase 5D-C2.3 commits, execute the following targeted transaction using `VALUES` derived directly from [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json), verifying both sub-field SHA-256 checksums and the original combined 3-row fingerprint before `COMMIT`:

```sql
-- FUTURE ROLLBACK SQL — TARGETED RESTORE OF ORIGINAL datasetId FROM ARCHIVE VALUES
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
  v_db text;
  v_locked integer;
  v_restored integer;
  v_subfield_matches integer;
  v_combined_sha text;
BEGIN
  SELECT current_database() INTO v_db;
  IF v_db <> 'pbl4_web' THEN
    RAISE EXCEPTION 'ABORT: Refusing rollback on unexpected database %', v_db;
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

  SELECT COUNT(*) INTO v_subfield_matches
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
  ) AS expected(id, s_sha, f_sha, w_sha)
    ON n."id" = expected.id
  WHERE encode(sha256(convert_to(n."spectralBandsJson", 'UTF8')), 'hex') = expected.s_sha
    AND encode(sha256(convert_to(n."featureVectorJson", 'UTF8')), 'hex') = expected.f_sha
    AND encode(sha256(convert_to(n."waveformPreviewJson", 'UTF8')), 'hex') = expected.w_sha;

  IF v_subfield_matches <> 3 THEN
    RAISE EXCEPTION 'ABORT: Rollback sub-field SHA-256 check matched % of 3 rows', v_subfield_matches;
  END IF;

  SELECT encode(
    sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')),
    'hex'
  )
  INTO v_combined_sha
  FROM "NeuralTrainingSample" s
  WHERE s."id" IN (
    '4e5e8efd-0036-491f-95dd-7fe0f32e205e'::uuid,
    '6f517cf1-9c6b-4272-892e-9b4e886634ad'::uuid,
    'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'::uuid
  );

  IF v_combined_sha <> '123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b' THEN
    RAISE EXCEPTION 'ABORT: Post-rollback combined SHA-256 mismatch (%)', v_combined_sha;
  END IF;
END $$;

COMMIT;
```

---

## 4. Full `pg_restore.exe` Disaster Recovery Procedure

If targeted SQL rollback is insufficient or broader corruption occurs:

1. **Verify Dump Integrity Before Restoring:**
   Confirm SHA-256 of `D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump` (`294,876 B`) equals:
   `1B92BB004FA9175B2F770D927522373AA4B2D6323C4B25E195E6B0CE07CCC57A`
2. **Start Embedded Cluster Safely:**
   Always use `@embedded-postgres` `pg_ctl.exe` (`D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe`) on `D:\Antigravity\Neurolink_V1.1\server\data\db` (never `C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe`). Stop all Node.js/Express application processes first.
3. **Restore Into Clean Replacement DB or Recreate `pbl4_web`:**
   ```powershell
   # Recommended: restore into a clean database created with UTF8 / C / C on template0
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d postgres `
     -c "CREATE DATABASE pbl4_web_recovery ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;"

   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_recovery `
     --exit-on-error --verbose `
     "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump"
   ```
   Or in-place replacement (only after verifying `pbl4_web_recovery` succeeds and terminating active sessions):
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web `
     --clean --if-exists --exit-on-error --verbose `
     "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump"
   ```
4. **Post-Restore Parity Verification:**
   Confirm `36` public tables, `109` indexes, `105` constraints, `1` trigger (`trg_immutable_credit_transaction`), `1` user function (`enforce_immutable_credit_transaction()`), `8` `_prisma_migrations`, `15` `NeuralTrainingSample` rows, and combined 3-row SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`.

---

## 5. Final Gate

**Final Status:** **`APPROVED`** *(NOT EXECUTED — Do NOT begin Phase 5D-C2.3 without explicit approval)*
