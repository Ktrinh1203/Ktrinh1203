# Phase 5D-C2.3 — Historical Orphan Remediation Implementation Report

> **Final Gate:** **`APPROVED`**
>
> **Operational Note:** Phase 5D-C2.2 backup and archive artifacts remain on a single local drive (`D:\`) pending an off-host DR copy. **No** Phase 5D-D work, foreign-key activation, or PostgreSQL cutover (`STATE_STORE_BACKEND='postgres'`) has started.

**Document ID:** `NL-ARCH-P5DC23-IMPL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Target Database:** `pbl4_web` (`PostgreSQL 16.14`, `public` schema)  
**Authorization Timestamp:** `2026-12-26T11:34:09+07:00`  
**Execution Window (UTC):** `2026-12-26T04:37:11.048578+00:00` -> `2026-12-26T04:37:11.285344+00:00` (`exitCode = 0`, **`COMMITTED`**)

---

## 1. Documentation Deliverables (`5` Created Reports)

| # | Document | Role in Phase 5D-C2.3 |
| ---: | :--- | :--- |
| 1 | [PHASE5D_C23_PREFLIGHT_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_PREFLIGHT_REPORT.md) | Stage A read-only preflight baseline (`0` writes), `36`-table baseline, `34`-table zero-reference scan, backup/archive SHA-256 verification |
| 2 | [PHASE5D_C23_EXECUTION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_EXECUTION_REPORT.md) | Explicit authorization record, verbatim `stageB_remediation.sql`, `stageB_execution.log`, `NOTICE`, post-commit DB summary, shutdown proof |
| 3 | [PHASE5D_C23_POST_REMEDIATION_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_POST_REMEDIATION_AUDIT.md) | Fresh read-only `23`-column audit, `-10 B` byte deltas, per-row & `9` sub-field SHA-256s, `12` unrelated rows proof, `36/36` table parity |
| 4 | [PHASE5D_C23_ROLLBACK_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_ROLLBACK_VALIDATION.md) | Level A targeted rollback SQL (**NOT EXECUTED**), live read-only Level A precondition check (`matchedRows=3`), Level B `pg_restore.exe` runbook |
| 5 | [PHASE5D_C23_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_IMPLEMENTATION_REPORT.md) | End-to-end Phase 5D-C2.3 closure report, boundary/checksum proofs, remaining limitations, and final gate *(this document)* |

---

## 2. Exact SQL Executed & Transaction Scope

Upon explicit user authorization at `2026-12-26T11:34:09+07:00` (`UPDATE pbl4_web.public."NeuralTrainingSample" SET "datasetId" = NULL for exactly the three identified records.`), Stage B executed **1** atomic `UPDATE` inside **1** `REPEATABLE READ` transaction (`lock_timeout = '5s'`, `statement_timeout = '15s'`), modifying **3 rows × 1 field** (`"datasetId"`):

| Target Row UUID | Subject Code | `datasetId` Before | `datasetId` After | `verifiedById` / `split` | `row_to_json` Byte Delta |
| :--- | :--- | :--- | :--- | :--- | ---: |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `NL-LPHA` | `rec-37783a0a` | `NULL` | `null` / `TRAIN` | `-10 B` (`79,854 B` -> `79,844 B`) |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `NL-_LVO` | `rec-48ea768e` | `NULL` | `null` / `TRAIN` | `-10 B` (`84,502 B` -> `84,492 B`) |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `SIM-VASC-01` | `rec-60c42a5e` | `NULL` | `null` / `TRAIN` | `-10 B` (`84,924 B` -> `84,914 B`) |

- **Combined 3-Row SHA-256:** `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` -> `7dad5007a6a3954705ccf393fb966f7d58ce07e01e1033470bae854184498e04`
- **12 Unrelated Rows SHA-256:** `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab` (unchanged)
- **Remaining Target Orphans:** `0` (`rec-01: 1`, `rec-02: 2`, `rec-03: 1`, `null: 11`, `totalRows: 15`)
- **Public Table Parity (`36/36`):** `diffCount = 0`

---

## 3. Schema, Migration, Runtime Config & Non-Target Proofs

### 3.1 Schema, Migration & Backend State

| Domain | Verified State |
| :--- | :--- |
| **`pbl4_web` Prisma Migrations** | `8` (`latest_migration`: `20261119000000_hardware_devices_and_telemetry`), `36` public tables |
| **`pbl4_web_test` (Untouched)** | `transaction_read_only = 'on'`, `9` `_prisma_migrations`, `43` public tables, `0` `eeg_dataset`, `0` `community` |
| **Schema & FK Changes** | **`0`** edits to `schema.prisma`, **`0`** Prisma migrations added or applied, **`0`** FKs added on `pbl4_web` |
| **Runtime Store Posture** | `STATE_STORE_BACKEND='json'` baseline preserved; **0** PostgreSQL cutover started |

### 3.2 Post-Run JSON State & C2.2 Backup / Archive SHA-256 Unchanged Proofs

| Artifact | Bytes | Post-Run SHA-256 (Lowercase) | Unchanged vs Baseline |
| :--- | ---: | :--- | :--- |
| [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) | `294,876 B` | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` | `true` |
| [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) | `501,764 B` | `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687` | `true` |
| [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) | `2,256 B` | `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065` | `true` |
| [SHA256SUMS.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/SHA256SUMS.txt) | `342 B` | `f8f179f0c1d200b6622157c83890d4c23bfbfd4910884872d66f07b875d9a898` | `true` |
| [ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md) | `2,017 B` | `4526732dbdb1daffd668118bf6157180deb7dc428639d7d17b9f3ae07394f03e` | `true` |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976 B` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | `true` |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064 B` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | `true` |

### 3.3 Clean Embedded PostgreSQL Shutdown

- **Shutdown Window (UTC):** `2026-12-26T04:37:12.692468+00:00` -> `2026-12-26T04:37:12.913169+00:00`
- **Process & Socket Proof:** `exitCode = 0`, `TCP_5432 = False`, `postgres.exe = 0`, `postmaster.pid = False`

---

## 4. Remaining Limitations & Operational Disclosures

1. **Single Local Drive Backup Exposure:** Phase 5D-C2.2 backup (`pbl4_web_full.dump`) and orphan archive files (`historical_orphans\`) still reside exclusively on local drive `D:\` pending an off-host DR copy (and Windows `IsReadOnly=True` is not cryptographic WORM immutability).
2. **Zero Foreign Key Constraints on `pbl4_web`:** `pbl4_web` remains on `8` Prisma migrations with `0` FK constraints on `NeuralTrainingSample.datasetId`.
3. **Training Export Exclusion Maintained (`C2.1` Policy):** `ADS1299-FTG-12` and all `3` remediated rows retain `verifiedById = NULL` and remain excluded from normal ML training exports under Phase 5D-C2.1 (`nl-training-eligibility-v1`).
4. **Deferred Downstream Phases:** Phase 5D-D, FK activation, and PostgreSQL cutover (`STATE_STORE_BACKEND='postgres'`) have **not** started.

---

## 5. Final Gate

**Final Gate:** **`APPROVED`** *(C2.2 backups remain on a single local drive pending off-host DR copy; no Phase 5D-D, FK activation, or PostgreSQL cutover started.)*
