# Phase 5D-C2.3 — Historical Orphan Remediation Execution Report

> **Final Status:** **`APPROVED`**
>
> **Operational Note:** Phase 5D-C2.2 backup and archive artifacts remain on a single local drive (`D:\`) pending an off-host DR copy. **No** Phase 5D-D work, foreign-key activation, or PostgreSQL cutover (`STATE_STORE_BACKEND='postgres'`) has started.

**Document ID:** `NL-ARCH-P5DC23-EXEC-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`, `public` schema)  
**Authorization Timestamp:** `2026-12-26T11:34:09+07:00`  
**SQL Script Executed:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\stageB_remediation.sql`  
**Execution Log:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\stageB_execution.log`  
**Stage B Audit Artifact:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\phase5dc23_stageB_audit.json`

---

## 1. Explicit Authorization & Scope Boundary

Stage B remediation was executed strictly after Stage A read-only preflight verification ([PHASE5D_C23_PREFLIGHT_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_PREFLIGHT_REPORT.md)) and upon explicit user authorization:

- **Authorization Timestamp:** `2026-12-26T11:34:09+07:00`
- **Verbatim Authorization Scope:**
  `UPDATE pbl4_web.public."NeuralTrainingSample" SET "datasetId" = NULL for exactly the three identified records.`
- **Mutation Boundary:** Exactly **1** `UPDATE` statement inside **1** `REPEATABLE READ` transaction, modifying **1** column (`"datasetId"`) across **3** locked rows (`ROW_COUNT = 3`), with **0** schema changes, **0** Prisma migrations, **0** `DELETE`s, and **0** edits to `server/storage/state/*.json`, `pbl4_web_test`, or C2.2 archive/backup files.

---

## 2. Execution Summary & Verified Timestamps

| Execution Field | Verified Value |
| :--- | :--- |
| **Target Database & Schema** | `pbl4_web` / `public` (`PostgreSQL 16.14`, `::1/128:5432`, `UTF8`, `Asia/Bangkok`) |
| **Transaction Isolation & Timeouts** | `REPEATABLE READ`; `lock_timeout = '5s'`; `statement_timeout = '15s'` |
| **Execution Start (UTC)** | `2026-12-26T04:37:11.048578+00:00` |
| **Execution End (UTC)** | `2026-12-26T04:37:11.285344+00:00` |
| **`psql.exe` Exit Code** | `0` |
| **Locked Rows (`SELECT ... FOR UPDATE`)** | `3` |
| **Affected Rows (`UPDATE` `ROW_COUNT`)** | **`3`** |
| **Transaction Result** | **`COMMITTED`** (`BEGIN` / `SET` / `SET` / `DO` / `COMMIT`) |
| **Pre-Commit Verification `NOTICE`** | `STAGE_B_PRECOMMIT_VERIFIED\|locked=3\|updated=3\|total=15\|null_targets=3\|remaining_orphans=0\|unrelated_sha=cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab` |

---

## 3. Verbatim Execution Log (`stageB_execution.log`)

```text
=== EXEC START UTC: 2026-12-26T04:37:11.048578+00:00 ===
=== EXIT CODE: 0 ===
--- STDOUT ---
BEGIN
SET
SET
DO
COMMIT

--- STDERR ---
psql:C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/stageB_remediation.sql:183: NOTICE:  STAGE_B_PRECOMMIT_VERIFIED|locked=3|updated=3|total=15|null_targets=3|remaining_orphans=0|unrelated_sha=cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab

=== EXEC END UTC: 2026-12-26T04:37:11.285344+00:00 ===
```

Verbatim `NOTICE` line emitted at `stageB_remediation.sql` line 183:

```text
psql:C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/stageB_remediation.sql:183: NOTICE:  STAGE_B_PRECOMMIT_VERIFIED|locked=3|updated=3|total=15|null_targets=3|remaining_orphans=0|unrelated_sha=cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab
```

---

## 4. Exact SQL Executed (`stageB_remediation.sql`)

### 4.1 In-Transaction Guardrail Breakdown

| Step | SQL Guardrail / Operation | Enforced Assertion |
| ---: | :--- | :--- |
| 1 | `BEGIN ISOLATION LEVEL REPEATABLE READ;` + `SET LOCAL lock_timeout = '5s';` + `SET LOCAL statement_timeout = '15s';` | Snapshot isolation + bounded lock/statement wait |
| 2 | `current_database()` & `current_schema()` check | Must equal `pbl4_web` and `public` |
| 3 | `SELECT s."id" ... FOR UPDATE` keyed by `(id, datasetId)` | Must lock exactly `v_locked = 3` rows |
| 4 | Pre-update integrity assertion (`verifiedById IS NULL`, `split = 'TRAIN'`, per-row SHA-256, combined 3-row SHA-256 `123e5176...`, 12-unrelated-row SHA-256 `cac52324...`) | Must match Stage A & C2.2 archive 100% (`v_verified_ok = 3`, `v_pre_unrelated_cnt = 12`) |
| 5 | `UPDATE public."NeuralTrainingSample" SET "datasetId" = NULL` keyed by exact `(id, datasetId)` pairs | `GET DIAGNOSTICS v_updated = ROW_COUNT;` must equal `3` (`IF v_updated <> 3 THEN RAISE EXCEPTION ...`) |
| 6 | Pre-commit checks (`v_total = 15`, `v_null_targets = 3`, `v_remaining_orphans = 0`, `v_post_unrelated_sha = cac52324...`, `v_subfield_ok = 3` across all `9` sub-field SHA-256s) | Any mismatch aborts and rolls back automatically |
| 7 | `RAISE NOTICE 'STAGE_B_PRECOMMIT_VERIFIED|...'` + `COMMIT;` | Atomic commit confirmed |

### 4.2 Full Verbatim SQL Script (`185` Lines)

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
DECLARE
    v_db                 text;
    v_schema             text;
    v_locked             integer;
    v_verified_ok        integer;
    v_pre_combined_sha   text;
    v_pre_unrelated_sha  text;
    v_pre_unrelated_cnt  integer;
    v_updated            integer;
    v_total              integer;
    v_null_targets       integer;
    v_remaining_orphans  integer;
    v_post_unrelated_sha text;
    v_subfield_ok        integer;
BEGIN
    -- 1. Assert exact database and schema identity
    v_db := current_database();
    v_schema := current_schema();
    IF v_db <> 'pbl4_web' THEN
        RAISE EXCEPTION 'PRECONDITION_DB_MISMATCH: expected pbl4_web, got %', v_db;
    END IF;
    IF v_schema <> 'public' THEN
        RAISE EXCEPTION 'PRECONDITION_SCHEMA_MISMATCH: expected public, got %', v_schema;
    END IF;

    -- 2. Row-level lock on exact 3 (id, datasetId) pairs
    PERFORM s."id"
    FROM public."NeuralTrainingSample" s
    WHERE (s."id" = '6f517cf1-9c6b-4272-892e-9b4e886634ad' AND s."datasetId" = 'rec-48ea768e')
       OR (s."id" = 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d' AND s."datasetId" = 'rec-60c42a5e')
       OR (s."id" = '4e5e8efd-0036-491f-95dd-7fe0f32e205e' AND s."datasetId" = 'rec-37783a0a')
    ORDER BY s."id"
    FOR UPDATE;

    -- 3. Assert exact lock count = 3
    GET DIAGNOSTICS v_locked = ROW_COUNT;
    IF v_locked <> 3 THEN
        RAISE EXCEPTION 'PRECONDITION_LOCK_COUNT_MISMATCH: %', v_locked;
    END IF;

    -- 4. Verify verifiedById IS NULL, split = 'TRAIN', and exact per-row SHA-256
    SELECT count(*)::integer
    INTO v_verified_ok
    FROM public."NeuralTrainingSample" s
    WHERE s."verifiedById" IS NULL
      AND s."split" = 'TRAIN'
      AND (
          (s."id" = '4e5e8efd-0036-491f-95dd-7fe0f32e205e'
           AND s."datasetId" = 'rec-37783a0a'
           AND encode(sha256(convert_to(row_to_json(s)::text, 'UTF8')), 'hex') = 'c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af')
       OR (s."id" = '6f517cf1-9c6b-4272-892e-9b4e886634ad'
           AND s."datasetId" = 'rec-48ea768e'
           AND encode(sha256(convert_to(row_to_json(s)::text, 'UTF8')), 'hex') = 'f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f')
       OR (s."id" = 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'
           AND s."datasetId" = 'rec-60c42a5e'
           AND encode(sha256(convert_to(row_to_json(s)::text, 'UTF8')), 'hex') = 'f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca')
      );

    IF v_verified_ok <> 3 THEN
        RAISE EXCEPTION 'PRECONDITION_ROW_INTEGRITY_MISMATCH: verified_ok=%', v_verified_ok;
    END IF;

    -- 5. Verify combined 3-row SHA-256 and 12-unrelated-row SHA-256
    SELECT encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
    INTO v_pre_combined_sha
    FROM public."NeuralTrainingSample" s
    WHERE s."id" IN (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e',
        '6f517cf1-9c6b-4272-892e-9b4e886634ad',
        'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'
    );

    IF v_pre_combined_sha IS DISTINCT FROM '123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b' THEN
        RAISE EXCEPTION 'PRECONDITION_COMBINED_SHA_MISMATCH: %', v_pre_combined_sha;
    END IF;

    SELECT count(*)::integer,
           encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
    INTO v_pre_unrelated_cnt, v_pre_unrelated_sha
    FROM public."NeuralTrainingSample" s
    WHERE s."id" NOT IN (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e',
        '6f517cf1-9c6b-4272-892e-9b4e886634ad',
        'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'
    );

    IF v_pre_unrelated_cnt <> 12 OR v_pre_unrelated_sha IS DISTINCT FROM 'cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab' THEN
        RAISE EXCEPTION 'PRECONDITION_UNRELATED_SHA_MISMATCH: cnt=%, sha=%', v_pre_unrelated_cnt, v_pre_unrelated_sha;
    END IF;

    -- 6. Execute exact narrowly scoped UPDATE restricted by BOTH (id, datasetId)
    UPDATE public."NeuralTrainingSample"
    SET "datasetId" = NULL
    WHERE ("id" = '6f517cf1-9c6b-4272-892e-9b4e886634ad' AND "datasetId" = 'rec-48ea768e')
       OR ("id" = 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d' AND "datasetId" = 'rec-60c42a5e')
       OR ("id" = '4e5e8efd-0036-491f-95dd-7fe0f32e205e' AND "datasetId" = 'rec-37783a0a');

    -- 7. Assert exact update row count = 3
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 3 THEN
        RAISE EXCEPTION 'UPDATE_ROW_COUNT_MISMATCH: %', v_updated;
    END IF;

    -- 8. Pre-commit in-transaction verification
    SELECT count(*)::integer INTO v_total FROM public."NeuralTrainingSample";
    IF v_total <> 15 THEN
        RAISE EXCEPTION 'PRECOMMIT_TOTAL_COUNT_MISMATCH: %', v_total;
    END IF;

    SELECT count(*)::integer
    INTO v_null_targets
    FROM public."NeuralTrainingSample" s
    WHERE s."id" IN (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e',
        '6f517cf1-9c6b-4272-892e-9b4e886634ad',
        'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'
    )
      AND s."datasetId" IS NULL
      AND s."verifiedById" IS NULL
      AND s."split" = 'TRAIN';

    IF v_null_targets <> 3 THEN
        RAISE EXCEPTION 'PRECOMMIT_NULL_TARGETS_MISMATCH: %', v_null_targets;
    END IF;

    SELECT count(*)::integer
    INTO v_remaining_orphans
    FROM public."NeuralTrainingSample" s
    WHERE s."datasetId" IN ('rec-48ea768e', 'rec-60c42a5e', 'rec-37783a0a');

    IF v_remaining_orphans <> 0 THEN
        RAISE EXCEPTION 'PRECOMMIT_REMAINING_ORPHANS_MISMATCH: %', v_remaining_orphans;
    END IF;

    SELECT encode(sha256(convert_to(string_agg(row_to_json(s)::text, '|' ORDER BY s."id"), 'UTF8')), 'hex')
    INTO v_post_unrelated_sha
    FROM public."NeuralTrainingSample" s
    WHERE s."id" NOT IN (
        '4e5e8efd-0036-491f-95dd-7fe0f32e205e',
        '6f517cf1-9c6b-4272-892e-9b4e886634ad',
        'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'
    );

    IF v_post_unrelated_sha IS DISTINCT FROM 'cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab' THEN
        RAISE EXCEPTION 'PRECOMMIT_UNRELATED_SHA_MISMATCH: %', v_post_unrelated_sha;
    END IF;

    SELECT count(*)::integer
    INTO v_subfield_ok
    FROM public."NeuralTrainingSample" s
    WHERE (
        s."id" = '4e5e8efd-0036-491f-95dd-7fe0f32e205e'
        AND s."datasetId" IS NULL
        AND encode(sha256(convert_to(s."spectralBandsJson", 'UTF8')), 'hex') = '3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb'
        AND encode(sha256(convert_to(s."featureVectorJson", 'UTF8')), 'hex') = 'a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0'
        AND encode(sha256(convert_to(s."waveformPreviewJson", 'UTF8')), 'hex') = '357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd'
    ) OR (
        s."id" = '6f517cf1-9c6b-4272-892e-9b4e886634ad'
        AND s."datasetId" IS NULL
        AND encode(sha256(convert_to(s."spectralBandsJson", 'UTF8')), 'hex') = '7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975'
        AND encode(sha256(convert_to(s."featureVectorJson", 'UTF8')), 'hex') = '67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2'
        AND encode(sha256(convert_to(s."waveformPreviewJson", 'UTF8')), 'hex') = '940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13'
    ) OR (
        s."id" = 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d'
        AND s."datasetId" IS NULL
        AND encode(sha256(convert_to(s."spectralBandsJson", 'UTF8')), 'hex') = '0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b'
        AND encode(sha256(convert_to(s."featureVectorJson", 'UTF8')), 'hex') = '73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f'
        AND encode(sha256(convert_to(s."waveformPreviewJson", 'UTF8')), 'hex') = '22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef'
    );

    IF v_subfield_ok <> 3 THEN
        RAISE EXCEPTION 'PRECOMMIT_SUBFIELD_SHA_MISMATCH: %', v_subfield_ok;
    END IF;

    -- 9. Emit verification notice
    RAISE NOTICE 'STAGE_B_PRECOMMIT_VERIFIED|locked=%|updated=%|total=%|null_targets=%|remaining_orphans=%|unrelated_sha=%',
        v_locked, v_updated, v_total, v_null_targets, v_remaining_orphans, v_post_unrelated_sha;
END $$;

COMMIT;
```

---

## 5. Actual Post-Execution Database State & Graceful Shutdown Proof

### 5.1 Post-Execution `pbl4_web` State Summary

| Metric | Stage A Baseline | Stage B Post-Commit | Delta / Verdict |
| :--- | ---: | ---: | :--- |
| **`NeuralTrainingSample` Total Rows** | `15` | `15` | `0` rows added or deleted |
| **Non-Null `datasetId` Rows** | `7` | `4` | `-3` (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e` nullified) |
| **`datasetId IS NULL` Rows** | `8` | `11` | `+3` (the 3 target rows) |
| **Remaining Target Orphans** | `3` | **`0`** | Remediated (`100%`) |
| **Seeded Datasets (`rec-01`, `rec-02`, `rec-03`)** | `1`, `2`, `1` (`4` total) | `1`, `2`, `1` (`4` total) | Untouched (`0` diffs) |
| **12 Unrelated Rows SHA-256** | `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab` | `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab` | Byte-for-byte identical |
| **Public Tables Row-Count Parity (`36` Tables)** | `36` tables | `36` tables (`diffCount = 0`) | Zero side effects |

### 5.2 Embedded PostgreSQL Graceful Shutdown Proof

| Shutdown Check | Verified Value |
| :--- | :--- |
| **Shutdown Start (UTC)** | `2026-12-26T04:37:12.692468+00:00` |
| **Shutdown Complete (UTC)** | `2026-12-26T04:37:12.913169+00:00` |
| **`pg_ctl.exe stop -m fast` Exit Code** | `0` |
| **`TCP_5432`** | `False` |
| **`postgres.exe` Process Count** | `0` |
| **`postmaster.pid` Exists** | `False` |

---

## 6. Final Verdict

**Final Status:** **`APPROVED`** *(C2.2 backups remain on a single local drive pending off-host DR copy; no Phase 5D-D, FK activation, or PostgreSQL cutover started.)*
