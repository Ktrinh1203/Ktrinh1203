# Phase 5D-C2.3 — Rollback & Disaster Recovery Validation Report

> **Final Status:** **`APPROVED`**
>
> **Execution Notice:** The Level A targeted rollback SQL documented below was **NOT EXECUTED** on `pbl4_web`. Only a live **read-only** precondition check (`default_transaction_read_only = on`) was executed post-commit (`updateExecuted = false`, `matchedRows = 3`, `readyForTargetedRollbackIfAuthorized = true`).
>
> **Operational Note:** Phase 5D-C2.2 backup and archive artifacts remain on a single local drive (`D:\`) pending an off-host DR copy. **No** Phase 5D-D work, foreign-key activation, or PostgreSQL cutover (`STATE_STORE_BACKEND='postgres'`) has started.

**Document ID:** `NL-ARCH-P5DC23-RBK-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`, `public` schema)  
**Stage B Audit JSON:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\phase5dc23_stageB_audit.json`  
**Verified Backup Dump:** [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) (`294,876 B`, SHA-256 `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`)  
**C2.2 Restore Proof:** [restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json) (`overallPassed: true`)

---

## 1. Live Read-Only Level A Precondition Validation Result

During the post-commit read-only audit (`phase5dc23_stageB_audit.json` -> `levelARollbackPreconditionReadOnly`), a non-mutating precondition query verified that `pbl4_web` matches the exact Level A rollback entry predicate:

| Check Field | Observed Value | Interpretation |
| :--- | :--- | :--- |
| **`updateExecuted`** | **`false`** | **Zero** rollback writes executed on `pbl4_web` |
| **`matchedRows`** | **`3`** | All `3` target UUIDs currently match `(id, datasetId IS NULL)` |
| **`readyForTargetedRollbackIfAuthorized`** | **`true`** | Level A targeted rollback preconditions satisfied if explicitly authorized |

---

## 2. Level A — Targeted 3-Row Rollback SQL *(NOT EXECUTED on `pbl4_web`)*

**Status:** **VALIDATED READ-ONLY / NOT EXECUTED.**  
This `REPEATABLE READ` transaction restores the exact original `datasetId` strings (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) from [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) keyed by `(id, datasetId IS NULL)`, asserts `ROW_COUNT = 3` (`IF v_restored <> 3`), verifies all `9` sub-field SHA-256 digests (`spectralBandsJson`, `featureVectorJson`, `waveformPreviewJson` × `3` rows), verifies the pre-Stage B combined 3-row SHA-256 (`123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`), and verifies the 12-unrelated-row SHA-256 (`cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`) before `COMMIT;`.

```sql
-- LEVEL A POST-COMMIT TARGETED ROLLBACK SQL — NOT EXECUTED ON pbl4_web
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

---

## 3. Level B — Full `pg_restore.exe` Disaster Recovery Procedure *(NOT EXECUTED)*

### 3.1 Prior C2.2 Full `36/36` Table Restore Proof

During Phase 5D-C2.2 ([restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json)), the native custom-format backup `pbl4_web_full.dump` (`294,876 B`, SHA-256 `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`) was empirically restored and validated end-to-end:

| Restore Validation Check | Verified C2.2 Result (`restore_validation_report.json`) |
| :--- | :--- |
| **`overallPassed`** | **`true`** (`validatedAtUtc: 2026-12-26T04:16:15.445985+00:00`) |
| **Isolated Restore Database** | `pbl4_web_phase5dc22_restore_check` (subsequently dropped cleanly) |
| **Public Tables Restored** | `36/36` (`tableCountSource: 36`, `tableCountRestored: 36`, `tableDiffCount: 0`) |
| **Indexes / Constraints** | `109` indexes (`indexDiffs: []`), `105` constraints (`constraintDiffs: []`) |
| **Triggers / Functions / Migrations** | `1` trigger (`hasImmutableCreditTransactionTrigger: true`), `1` function, `8` `_prisma_migrations` (`0` diffs) |
| **Orphan Archive Parity in Restored DB** | `3` rows × `23` columns (`orphanDiffs: []`, `combinedOrphanSha256: 123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`) |
| **Post-Stage B Dump Integrity** | `pbl4_web_full.dump` unchanged (`294,876 B`, `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`, `unchangedVsBaseline: true`) |

### 3.2 Level B Isolated Restore Procedure

1. **Verify Dump SHA-256 Before Restoring:** Confirm SHA-256 of `D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump` (`294,876 B`) equals `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`.
2. **Stop Application Processes & Boot Embedded PostgreSQL Exclusively:** Ensure no Node.js backend processes hold connections, and start `D:\Antigravity\Neurolink_V1.1\server\data\db` via `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe`.
3. **Restore Into Isolated Target Database First (`pbl4_web_recovery`)** *(supply credentials out-of-band via environment variables; never hardcode credentials)*:
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d postgres `
     -c "CREATE DATABASE pbl4_web_recovery ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;"

   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_recovery `
     --exit-on-error --verbose `
     "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump"
   ```
4. **Verify Isolated Target Parity (`pbl4_web_recovery`):** Confirm `36/36` public table counts, `8` `_prisma_migrations`, `109` indexes, `105` constraints, `1` trigger, `1` function, combined 3-row SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`, and 12-unrelated-row SHA-256 `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`.
5. **Promote Only After Explicit Human Authorization & Isolated Pass:** Terminate active sessions on `pbl4_web`, restore/promote only after isolated verification passes, re-verify all `36` table counts and checksums, drop `pbl4_web_recovery`, and shut down embedded PostgreSQL cleanly.

---

## 4. Mandatory Recovery Preconditions & Operational Guardrails

1. **Always Restore Into an Isolated Database First:** Never run `pg_restore` directly over `pbl4_web` without first passing an isolated restore parity check on `pbl4_web_recovery`.
2. **Never Overwrite `pbl4_web` Automatically:** No automated script, hook, or background job may mutate or replace `pbl4_web`.
3. **Explicit Human Authorization Mandatory:** Both Level A targeted rollback (`UPDATE`) and Level B database promotion require explicit human sign-off before execution.
4. **Zero-Mutation Status:** As of this report, neither Level A nor Level B recovery has been executed on `pbl4_web`.

---

## 5. Final Verdict

**Final Status:** **`APPROVED`** *(C2.2 backups remain on a single local drive pending off-host DR copy; no Phase 5D-D, FK activation, or PostgreSQL cutover started.)*
