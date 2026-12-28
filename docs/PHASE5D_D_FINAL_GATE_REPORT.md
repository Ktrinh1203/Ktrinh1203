# Phase 5D-D Executive Final Gate Report

> **FINAL GATE DECISION: `NOT READY`**  
> **Important Notice:** This decision is **NOT `APPROVED`** for production cutover to PostgreSQL (`STATE_STORE_BACKEND=postgres`). Do NOT switch `STATE_STORE_BACKEND` or start PostgreSQL cutover until all P0 Exit Criteria below are satisfied and re-verified.

---

## 1. Decision Box & Status Rationale

| Allowed Gate Statuses | Meaning | Selected for Phase 5D-D? |
| :--- | :--- | :---: |
| `READY FOR CUTOVER DESIGN` | Baseline architecture & data only sufficient to design a cutover plan (not execute) | No |
| `READY WITH RESTRICTIONS` | Cutover executable immediately under narrow operational constraints | No |
| **`NOT READY`** | **Cutover design is complete and baseline data/backups are sound, but concrete internal code, migration, UI, and operational P0 gaps prevent safe cutover execution right now** | **YES — SELECTED** |
| `BLOCKED` | External or unresolvable hard impasse (e.g., corrupted source DB, irrecoverable orphans, missing vendor dependency) | No |

### Why `NOT READY` (and NOT `BLOCKED` or `READY WITH RESTRICTIONS`)

- **Why NOT `BLOCKED`:** Phase 5D-C2.2 and 5D-C2.3 succeeded cleanly — `pbl4_web_full.dump` passed full 36-table restore verification ([restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json)), all 3 historical `NeuralTrainingSample` dataset orphans were archived and remediated (`0` remaining dataset orphans), and all identified gaps are internal engineering/operations tasks with clear remediation paths.
- **Why NOT `READY WITH RESTRICTIONS`:** Cutover cannot be safely executed even with operational restrictions today because `1 CRITICAL` and `10 HIGH` blockers remain open on disk — including the hardcoded `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` throw (`F-001`), absence of any `AI_TRAINING` consent write path in `PrismaEegDatasetRepository.grantConsent` (`F-002`), unapplied Migration #9 on `pbl4_web` (`F-003`), shallow startup table-only guard (`F-004`), silent client `FALLBACK_*` masking (`F-007`), zero automated/off-host backups or WAL/PITR (`F-008`), unencrypted DB/docs & `#ssl = off` (`F-009`), `deidentifiedAttested = false` bug (`F-010`), and zero backend/DB CI workflows (`F-011`).

---

## 2. Executive Baseline Summary & Cryptographic Verification

| Baseline Dimension | Verified State (2026-12-26) | Source Evidence |
| :--- | :--- | :--- |
| **PostgreSQL Runtime Status** | **STOPPED** (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`) | Live host check |
| **`pbl4_web` Schema State** | `8` applied migrations, `36` tables (`35` models + `_prisma_migrations`); **0 Phase 5A tables** | [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json) |
| **`pbl4_web_test` Schema State** | `9` applied migrations, `43` tables (`0` rows in `EegDataset` and `Community`) | `phase5dc23_stageB_audit.json`, `pre_rehearsal_db_baselines.json` |
| **Authoritative Transitional Store** | `STATE_STORE_BACKEND=json` default (`eeg_datasets.json`: 3 records; `communities.json`: 6 records) | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L28) |
| **C2.3 Orphan Remediation** | 3 `NeuralTrainingSample` dataset orphans (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) archived & nulled; 0 remaining against `rec-01..03` | [archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json) |
| **Phase 5D-D Risk Profile** | **30 Findings:** `1 CRITICAL`, `10 HIGH`, `13 MEDIUM`, `4 LOW`, `2 INFORMATIONAL` | [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) |

### Verified Baseline Checksums (SHA-256 Computed Directly From Disk)

| File Path | Size (Bytes) | Verified Lowercase 64-Hex SHA-256 |
| :--- | :---: | :--- |
| [archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json) | `1918` | `b1938bef2d32a387deb26067c8384d55efcb60c1537ace88eceb09e13be7d560` |
| [ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md) | `2017` | `4526732dbdb1daffd668118bf6157180deb7dc428639d7d17b9f3ae07394f03e` |
| [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) | `501764` | `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687` |
| [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) | `2256` | `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065` |
| [SHA256SUMS.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/SHA256SUMS.txt) | `342` | `f8f179f0c1d200b6622157c83890d4c23bfbfd4910884872d66f07b875d9a898` |
| [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) | `294876` | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` |
| [pg_ctl_server.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_ctl_server.log) | `1640` | `542332ecb40d32cb7e7f69244b8c431a19dbacf1f09bc28269a1e4e66a6ee53f` |
| [pg_restore_list.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_restore_list.txt) | `20000` | `8b873fa5d4afadc419890a1dfdd5e45383428cfd7b2dabee861d2cafe55faa16` |
| [pg_restore_verbose.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_restore_verbose.log) | `19280` | `3c4de0309e7fb155c8d897e9380e18523b8f0ba7027970a2a2e73aba5b90e768` |
| [restore_check_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_check_catalog.json) | `71597` | `c2007d5a5f258d6566bc34e21285f02da3944ea3fd3c82bd8e89f74bec97105a` |
| [restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json) | `5118` | `02875c9cbca8a34f3b8bfbcf3c09dcbc26ec243a709a751d2c01cefdfbcb243d` |
| [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json) | `71572` | `f05dc718f24e4f7af0d33f6979c55db2f193be32a5ae1687d6c21113efc3e661` |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4064` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4976` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` |

---

## 3. Epistemic Classification

### 3.1 Verified Facts
1. [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) blocks `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`), and `validateStateStoreStartup` ([L105-L137](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L105-L137)) verifies only table names in `pg_tables`.
2. [PrismaEegDatasetRepository.grantConsent](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L333-L395) hardcodes `scope: 'CLINICAL_REVIEW'`; there is no write path to grant `AI_TRAINING` consent required by [resolveTrainingConsentContext](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L401-L420). `createWithTransaction` ([L257-L276](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L257-L276)) omits `deidentifiedAttested: true`, leaving PG rows at `false`.
3. `pbl4_web` currently has `8` migrations (`36` tables) without Phase 5A tables, while `pbl4_web_test` has `9` migrations (`43` tables).
4. `CreditTransaction` (`ON DELETE CASCADE` on `walletId`/`userId` + `trg_immutable_credit_transaction`) deadlocks on parent deletion, while `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` allow silent `ON DELETE CASCADE` audit destruction (`F-005`, `F-006`).
5. Six client UI modules (`CommunitiesPage.tsx`, `EEGHubPage.tsx`, `ProfessionalDashboardPage.tsx`, `QeegStudioPanel.tsx`, `RewardsPage.tsx`, `PatientEegSummaryView.tsx`) expose hardcoded fallback/seed data (`F-007`): the first 5 silently substitute hardcoded fallback/demo arrays on API failure or empty response, while `PatientEegSummaryView.tsx` has no swallowed fetch (and defaults `deidentifiedConfirmed = false`) but always renders hardcoded `RECOMMENDED_DOCTORS`.
6. Runtime DB uses `embedded-postgres` (`devDependencies`), `#ssl = off`, `#wal_level = replica` / `#archive_mode = off`, `#logging_collector = off`, zero automated/off-host backups, zero backend/DB CI workflows, zero Dockerfile/reverse-proxy files, and zero S3/R2/MinIO SDKs (`F-008`, `F-009`, `F-011`, `F-018`).
7. All 14 baseline backup/archive/state files on disk match their cryptographic SHA-256 checksums above, and PostgreSQL is stopped.

### 3.2 Inferences
1. **Timestamp Comparison Skew (`F-017`):** Because all `93` timestamp columns across all `9` migrations are `TIMESTAMP(3)` (without time zone) while [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L722) uses `timezone = 'Asia/Bangkok'` (+07:00) and Prisma Client JS serializes UTC `Date`s, mixing SQL `CURRENT_TIMESTAMP` writes with Prisma JS queries can introduce a 7-hour skew.
2. **Usernames in `pbl4_web` (`F-029`):** Although `source_pbl4_web_catalog.json` logs only `User: 7`, Phase 5D-A staging reconciliation (`quarantined: 0`) against a `pbl4_web` clone indicates the 4 usernames referenced by JSON (`hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan`) were present at baseline.

### 3.3 Unknowns (Explicitly Unverified by Static Inspection)
1. **`HealthCheckIn.neuralSampleId` Orphan Count on `pbl4_web`:** `HealthCheckIn` has `9` rows in `source_pbl4_web_catalog.json`, but no static catalog or audit report records `HealthCheckIn.neuralSampleId` values (`F-012`). Must be queried read-only in Cutover Step 8 before Step 9 FK activation.
2. **`pbl4_web` Individual `User` Usernames in Static Catalog:** `source_pbl4_web_catalog.json` captures row counts (`User: 7`) rather than individual `username` values (`F-029`).
3. **Live Query Latency & Memory Under Production Load:** Actual p95/p99 latency, connection pool saturation, and memory footprint of `PrismaEegDatasetRepository` / `PrismaCommunityRepository` (including unbounded `accessAuditLogs` & `members` joins, `F-013`) under concurrent load are unknown without live load testing.
4. **Actual Backup Restore RPO/RTO Under Realistic Data Volume:** `pbl4_web_full.dump` (`294,876` bytes) is small; actual dump/restore duration and WAL volume under multi-GB clinical + `EegRawArtifact` growth are unknown.
5. **External Production Hosting Provider Details:** Target cloud/VPS provider, managed PostgreSQL tier, off-host object storage bucket, and TLS termination topology have not yet been provisioned or specified in the repository.

---

## 4. Prioritized Recommendations

| Priority | Action Items | Linked Findings |
| :--- | :--- | :--- |
| **P0 — Mandatory Before Cutover** | 1. Implement multi-scope `AI_TRAINING`/expiry consent in `PrismaEegDatasetRepository.grantConsent` (`F-002`) and fix `deidentifiedAttested: true` + `NeuralTrainingSample.deidentifiedConfirmed @default(false)` (`F-010`).<br>2. Expand `validateStateStoreStartup` to check `_prisma_migrations`, triggers, and partial unique indexes (`F-004`).<br>3. Remove client `FALLBACK_*` silent failure masking (`F-007`).<br>4. Convert `shadow-verifier.ts` to async non-blocking (`F-019`) and cap `accessAuditLogs`/paginated fetches (`F-013`, `F-014`).<br>5. Enforce `ALLOWED_CATEGORY_LABELS` & `datasetId` dedup (`F-016`), DB-probing `/api/health` + awaited `server.close()` + `P2003`/503 error mapping (`F-018`).<br>6. Establish production PostgreSQL host with TLS (`ssl = on`), WAL archiving/PITR, automated off-host backups (`F-008`, `F-009`), CI test gate (`F-011`), and externalized secrets (`F-028`), then remove the Phase 5C prod block (`F-001`). | `F-001`..`F-004`, `F-007`..`F-011`, `F-013`, `F-014`, `F-016`, `F-018`, `F-019`, `F-028` |
| **P1 — Mandatory Before Phase 5D FK Activation** | 1. Run read-only orphan audit on `HealthCheckIn.neuralSampleId` and all deferred `datasetId` tables (Step 8).<br>2. Fix `CreditTransaction` cascade-vs-trigger deadlock (`ON DELETE RESTRICT`) and `VerificationAuditLog`/`ContributionReview`/`ConsultationReply` `CASCADE` risks (`F-005`, `F-006`).<br>3. Fix verification file orphan leak (`F-021`), `eeg-access` `:id` regex/tx TOCTOU (`F-022`), `writeLimiter` route coverage (`F-020`), and PG `timezone = 'UTC'` (`F-017`).<br>4. Add FK indexes (`CONCURRENTLY`) and activate Phase 5D FKs via `NOT VALID` -> `VALIDATE CONSTRAINT` (`F-012`, `F-027`). | `F-005`, `F-006`, `F-012`, `F-017`, `F-020`..`F-022`, `F-027` |
| **P2 — Hardening & Operational Excellence** | 1. Implement S3/R2/MinIO driver for `EegRawArtifact` (`F-009`) and `DeviceRecordingSession.datasetId` schema linkage (`F-012`).<br>2. Add domain `CHECK` constraints (`F-023`), drop redundant `CreditWallet_userId_idx` (`F-026`), bound `sampleRingBuffers` (`F-025`), and add structured logging/Prometheus metrics (`F-018`). | `F-009`, `F-012`, `F-018`, `F-023`, `F-025`, `F-026` |

---

## 5. Exit Criteria to Advance Status (`NOT READY` -> `READY WITH RESTRICTIONS` -> Cutover Execution)

| Gate Transition | Mandatory Objective Exit Criteria | Verification Evidence Required |
| :--- | :--- | :--- |
| **`NOT READY` -> `READY WITH RESTRICTIONS`** | All P0 code fixes (`F-002`, `F-004`, `F-007`, `F-010`, `F-013`, `F-014`, `F-016`, `F-018`, `F-019`) merged; `F-001` replaced with guarded Phase 5D flag; CI workflow (`F-011`) passing; managed/hardened PG with TLS + WAL archiving + off-host backup & restore drill verified (`F-008`, `F-009`). | CI green run log (`0` skipped tests); staging Playwright verification showing real error UI on DB failure; verified off-host restore SHA-256 report. |
| **`READY WITH RESTRICTIONS` -> Cutover Execution** | Step 2 off-host backup & restore check green; Step 3 Migration #9 applied (`43` tables, triggers & partial indexes verified); Step 4 reconciliation `mismatches: []`; Step 5 async `shadow_verify` soak `0` errors / `0` mismatches; Step 6 maintenance window & write freeze active. | Step 2–6 signed gate artifacts per [PHASE5D_D_CUTOVER_STRATEGY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_CUTOVER_STRATEGY.md). |

---

## 6. Deliverable Index (All 6 Phase 5D-D Documents)

| # | Document | Scope | Link |
| :---: | :--- | :--- | :--- |
| 1 | Architecture Audit | Scopes A & E (State-store, HTTP write paths, client fallbacks, process-local maps) | [PHASE5D_D_ARCHITECTURE_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_ARCHITECTURE_AUDIT.md) |
| 2 | Data Consistency Matrix | Scope B (JSON↔PG mapping, checksums, non-reversible divergences) | [PHASE5D_D_DATA_CONSISTENCY_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_DATA_CONSISTENCY_MATRIX.md) |
| 3 | Foreign Key Readiness | Scopes C & D (Schema, triggers, cascade deadlocks, missing FKs/indexes, orphan status) | [PHASE5D_D_FOREIGN_KEY_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FOREIGN_KEY_READINESS.md) |
| 4 | Cutover Strategy | Scope G (Operational readiness, Option 1/2/3 trade-offs, 9-step cutover & rollback gates) | [PHASE5D_D_CUTOVER_STRATEGY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_CUTOVER_STRATEGY.md) |
| 5 | Risk Register | Consolidated Findings `F-001`..`F-030` | [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) |
| 6 | Executive Final Gate Report | Gate Decision (`NOT READY`), epistemic classification, exit criteria | [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md) |

---

## 7. Read-Only Compliance Attestation

- **Zero unauthorized repository modifications:** No files were modified in `server/src/`, `server/prisma/`, `server/storage/state/`, `server/storage/backups/`, `client/`, `mobile/`, `qeeg_service/`, or pre-existing docs. Only the new Phase 5D-D documentation deliverables were created under `D:\Antigravity\Neurolink_V1.1\docs\`.
- **PostgreSQL untouched:** PostgreSQL was not started at any point (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`); no write SQL, `prisma db push`, or `STATE_STORE_BACKEND` mutations were executed.
- **Zero secrets or PII exposed:** No passwords, tokens, API keys, `DATABASE_URL` credentials, or personal data were read or printed.
