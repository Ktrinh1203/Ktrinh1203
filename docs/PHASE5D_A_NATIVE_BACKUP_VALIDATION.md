# Phase 5D-A — Native PostgreSQL 16.16 Backup & Restore Validation

**Document ID:** `NL-ARCH-P5D-A-NATIVE-BACKUP-001`  
**Repository:** `D:\Antigravity\Neurolink_V1.1`  
**Validation Date (UTC):** `2026-12-25` (`2026-12-26` UTC+7)  
**Artifact Root:** [phase5d_a_native_20261226](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226)  
**Native Backup Gate:** **`[NATIVE_BACKUP_GATE: APPROVED — PENDING INDEPENDENT REVIEW]`**  
**Overall Phase 5D-A Gate:** **`[GATE_STATUS: BLOCKED]`** *(unchanged — awaiting independent review and explicit approval)*

---

## 1. Executive Summary & Gate Classification

Live native PostgreSQL backup and restore validation was executed end-to-end against the existing embedded PostgreSQL `16.14` cluster (`D:\Antigravity\Neurolink_V1.1\server\data\db`) using the newly installed official PostgreSQL `16.16` Windows client binaries (`pg_dump.exe`, `pg_restore.exe`, `psql.exe`). All rehearsal writes were strictly isolated to two disposable databases (`pbl4_web_phase5d_native_backup` and `pbl4_web_phase5d_native_restore`), both of which were cleanly dropped before graceful cluster shutdown.

| Validation Gate / Stage | Scope | Observed Result | Verdict |
| :--- | :--- | :--- | :--- |
| **Tooling & Compatibility** | `16.16` client CLI vs `16.14` server | `pg_dump.exe` / `pg_restore.exe` / `psql.exe` (`16.16`) >= `postgres.exe` (`16.14`); same major version `16` | **PASS** |
| **Cluster Startup (Section A)** | Existing `server\data\db` via `pg_ctl.exe` | Started without `initdb` (`exit 0`); `:5432` open during run, closed after `stop -m fast` | **PASS** |
| **Pre-Run Read-Only Baselines (Section B)** | `pbl4_web`, `pbl4_web_test`, JSON state files | `pbl4_web` (`8` migrations, `36` tables); `pbl4_web_test` (`9` migrations, `43` tables, `0`/`0`); JSON SHA-256 matched | **PASS** |
| **Isolated Staging & Pre-Backup Reconcile (Section C)** | `pbl4_web_phase5d_native_backup` | `9/9` migrations (`exit 0`), seed (`exit 0`), Phase 5B import `1/3/4/4/6/6` (`0` quarantined, `exit 0`), `mismatches: []` | **PASS** |
| **Native Backup & TOC Check (Section D)** | `pg_dump.exe -Fc` + `pg_restore.exe --list` | `exit 0`; `319,478 B` archive; SHA-256 `7EB2F74E...`; `356` list lines (`341` TOC entries); `0` errors | **PASS** |
| **Native Restore & Parity (Section E)** | Empty `pbl4_web_phase5d_native_restore` | `pg_restore --exit-on-error --verbose` (`exit 0`, `342` lines); `43/43` table rows, `140/140` indexes, `2/2` triggers (`4/4` DML rejections `exit 3`), `post_restore_reconciliation` `passed: true` | **PASS** |
| **Isolation & Clean Teardown (Sections F & G)** | Source DBs, JSONs, `mobile/`, cluster stop | Both rehearsal DBs dropped (`exit 0`); `pbl4_web` & `pbl4_web_test` untouched; `:5432` closed; `0` `postgres.exe`; `postmaster.pid` absent | **PASS** |
| **Native Backup Gate** | Native binary backup/restore criteria | All native validation criteria verified on disk | **`[NATIVE_BACKUP_GATE: APPROVED — PENDING INDEPENDENT REVIEW]`** |
| **Overall Phase 5D-A Gate** | Full Phase 5D-A sign-off | Unchanged; requires independent review & explicit approval | **`[GATE_STATUS: BLOCKED]`** |

---

## 2. Tool Versions & Executable Paths

### 2.1 Embedded Server Binaries (`16.14`)

| Executable | Full Path | Byte Size | Reported Version |
| :--- | :--- | ---: | :--- |
| `postgres.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\postgres.exe` | `8,672,256 B` | `postgres (PostgreSQL) 16.14` |
| `pg_ctl.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe` | `124,928 B` | `pg_ctl (PostgreSQL) 16.14` |
| `initdb.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\initdb.exe` | `228,352 B` | `initdb (PostgreSQL) 16.14` |

### 2.2 Installed Native Client Binaries (`16.16`)

| Executable | Full Path | Byte Size | Reported Version |
| :--- | :--- | ---: | :--- |
| `pg_dump.exe` | `C:\Program Files\PostgreSQL\16\bin\pg_dump.exe` | `512,120 B` | `pg_dump (PostgreSQL) 16.16` |
| `pg_restore.exe` | `C:\Program Files\PostgreSQL\16\bin\pg_restore.exe` | `290,424 B` | `pg_restore (PostgreSQL) 16.16` |
| `psql.exe` | `C:\Program Files\PostgreSQL\16\bin\psql.exe` | `634,488 B` | `psql (PostgreSQL) 16.16` |

### 2.3 Version Compatibility Note

Client tools (`16.16`) are newer than the embedded server (`16.14`) within the same PostgreSQL major version (`16`). Both `pg_dump.exe` (`16.16`) and `pg_restore.exe` (`16.16`) executed cleanly against the `16.14` cluster (`Dumped from database version: 16.14`, `Dumped by pg_dump version: 16.16`, `Dump Version: 1.15-0`). Note that `C:\Program Files\PostgreSQL\16\bin` is not currently on the Windows system `PATH`, so full executable paths were used throughout.

---

## 3. Cluster Startup & Pre-Run Read-Only Baselines (Sections A & B)

### 3.1 Cluster Startup (Zero `initdb`)

- **Pre-start host state:** `TCP_5432_Open=False`, `Postgres_Proc_Count=0`, `Postmaster_Pid_Exists=False`.
- **Exact command** (executed inside a persistent background task wrapper so Windows Job Object termination did not kill `postgres.exe` between commands):
  ```powershell
  & "D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe" -D "D:\Antigravity\Neurolink_V1.1\server\data\db" -l "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_a_native_20261226\pg_ctl_server.log" start
  ```
- **Exit code:** `0` (`initdb.exe` was **not** called; existing `D:\Antigravity\Neurolink_V1.1\server\data\db` cluster reused directly).
- **Post-start check:** `TCP_5432_Open=True` on `127.0.0.1:5432` and `::1:5432` (confirmed in [pg_ctl_server.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pg_ctl_server.log)).

### 3.2 Pre-Run Read-Only Database & JSON Baselines

All queries were executed read-only via `psql.exe` (credentials supplied via `PGPASSWORD` environment variable and never logged).

| Target | Verified Baseline Metric | Observed Value | Status |
| :--- | :--- | :--- | :--- |
| `pg_database` (non-template) | Existing databases | `pbl4_web`, `pbl4_web_test`, `postgres` | **MATCH** |
| `pbl4_web` | `_prisma_migrations` / `pg_tables (public)` | `8` migrations / `36` public tables | **MATCH** |
| `pbl4_web_test` | `_prisma_migrations` / `pg_tables (public)` | `9` migrations / `43` public tables | **MATCH** |
| `pbl4_web_test` | `"EegDataset"` / `"Community"` row counts | `0` / `0` | **MATCH** |
| `server/storage/state/eeg_datasets.json` | Byte size & SHA-256 | `4,976 B`, `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | **MATCH** |
| `server/storage/state/communities.json` | Byte size & SHA-256 | `4,064 B`, `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | **MATCH** |

---

## 4. Isolated Staging Preparation & Pre-Backup Reconciliation (Section C)

### 4.1 Rehearsal Database Creation & Collation Verification

Both isolated rehearsal databases were created cleanly against `template0`:

```sql
CREATE DATABASE "pbl4_web_phase5d_native_backup" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;
CREATE DATABASE "pbl4_web_phase5d_native_restore" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;
```

| Database | Exit Code | Server Version | Encoding | `LC_COLLATE` | `LC_CTYPE` | Purpose |
| :--- | ---: | :--- | :--- | :--- | :--- | :--- |
| `pbl4_web_phase5d_native_backup` | `0` | `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit` | `UTF8` | `C` | `C` | Populated source DB for `pg_dump` |
| `pbl4_web_phase5d_native_restore` | `0` | `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit` | `UTF8` | `C` | `C` | Left empty (`0` tables) for `pg_restore` |

### 4.2 Schema Deployment, Seed & Phase 5B JSON Import (Backup DB Only)

`DATABASE_URL` was scoped exclusively to `pbl4_web_phase5d_native_backup` (`pbl4_web_phase5d_native_restore` remained completely empty).

| Step | Command (Working Dir: `D:\Antigravity\Neurolink_V1.1\server`) | Exit Code | Key Output / Evidence |
| :--- | :--- | ---: | :--- |
| Deploy all migrations | `npx.cmd prisma migrate deploy` | `0` | `9/9` migrations applied (including #9 `20261225183000_add_eeg_governance_and_communities`) |
| Verify migration status | `npx.cmd prisma migrate status` | `0` | `9 migrations found`, `Database schema is up to date!` |
| Seed relational fixture | `npx.cmd tsx prisma/seed.ts` | `0` | Base users, clinical/research profiles, wallets, ledger, hardware & training samples seeded |
| Phase 5B JSON import | `npx.cmd tsx scripts/migrate-json-to-pg.ts --confirm-db pbl4_web_phase5d_native_backup --report-dir storage/backups/phase5d_a_native_20261226/import_run` | `0` | Executed at `2026-12-25T23:00:05.273Z`; inserted `1/3/4/4/6/6`; `quarantined: 0`; `crossTableOrphanDatasetIds: []`; `2` preserved non-blocking warnings (`MISSING_GENESIS_REGISTRATION_EVENT` for `rec-02`, `rec-03`) |
| Pre-backup reconciliation | `npx.cmd tsx scripts/reconcile-json-vs-pg.ts --report-file storage/backups/phase5d_a_native_20261226/pre_backup_reconciliation.json` | `0` | Checked at `2026-12-25T23:00:08.209Z`; `passed: true`, `mismatches: []`, `crossTableOrphanDatasetIds: []` |

### 4.3 Pre-Backup 6-Table Reconciliation & Source Catalog Summary

From [migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/import_run/migration_report.json), [quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/import_run/quarantine_report.json), and [pre_backup_reconciliation.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pre_backup_reconciliation.json):

| Entity Group | Source Total | Planned | Inserted | Skipped Existing | Quarantined | DB Count | Accounting Matched |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `policyVersions` (`ConsentPolicyVersion`) | `1` | `1` | `1` | `0` | `0` | `1` | `true` |
| `datasets` (`EegDataset`) | `3` | `3` | `3` | `0` | `0` | `3` | `true` |
| `consentGrants` (`EegConsentGrant`) | `4` | `4` | `4` | `0` | `0` | `4` | `true` |
| `auditLogs` (`EegAccessAuditLog`) | `4` | `4` | `4` | `0` | `0` | `4` | `true` |
| `communities` (`Community`) | `6` | `6` | `6` | `0` | `0` | `6` | `true` |
| `communityMembers` (`CommunityMember`) | `6` | `6` | `6` | `0` | `0` | `6` | `true` (`deduplicatedRefs: 0`) |

- **Consent Scope Distribution:** `expected: { "CLINICAL_REVIEW": 4 }`, `actual: { "CLINICAL_REVIEW": 4 }`.
- **Source Catalog Snapshot** ([source_db_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/source_db_catalog.json), captured `2026-12-25T23:00:31Z`): `43` public tables, `140` public indexes, `2` non-internal triggers (`trg_immutable_credit_transaction`, `trg_immutable_eeg_access_audit_log`).

---

## 5. Native Backup & Archive Validation (Section D)

### 5.1 Custom-Format `pg_dump.exe -Fc` Execution

Authentication was passed via the `PGPASSWORD` environment variable; no password or unredacted connection string was passed on the command line or logged.

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -Fc -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_phase5d_native_backup -f "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_a_native_20261226\pbl4_web_phase5d_native_backup.dump"
```

| Property | Observed Value |
| :--- | :--- |
| **Exit Code** | `0` |
| **Backup Timestamp (UTC)** | `2026-12-25T23:00:31Z` *(archive header local UTC+7: `2026-12-26 06:00:31`)* |
| **Dump Format & Compression** | `CUSTOM` (`Dump Version: 1.15-0`, `Compression: gzip`, `Integer: 4 bytes`, `Offset: 8 bytes`) |
| **Server / Dumper Versions** | `Dumped from database version: 16.14`, `Dumped by pg_dump version: 16.16` |
| **Archive File Size** | `319,478 B` |
| **Archive SHA-256** | `7EB2F74ED68E4358632F721324BD6E0868F33C7956845655D31FCBFF2DB38D1C` |

### 5.2 Archive TOC Validation (`pg_restore.exe --list`)

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" --list "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_a_native_20261226\pbl4_web_phase5d_native_backup.dump"
```

- **Exit code:** `0`
- **Saved listing:** [pg_restore_list.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pg_restore_list.txt) — **`356` total lines** (`15` header comment lines + **`341` selected TOC entry lines**; archive header reports `TOC Entries: 345` including `4` internal metadata entries).

| TOC Object Type | Verified Count in `pg_restore_list.txt` | Notes |
| :--- | ---: | :--- |
| `TYPE public` | `33` | All Prisma PostgreSQL enums |
| `FUNCTION public` | `2` | `enforce_immutable_credit_transaction()`, `enforce_immutable_eeg_access_audit_log()` |
| `TABLE public` | `43` | `42` application tables + `_prisma_migrations` |
| `TABLE DATA public` | `43` | Matching data stream for all `43` tables |
| `INDEX public` | `97` | Non-PK indexes (including `uq_eeg_consent_active_grant` & `uq_eeg_consent_active_broad_scope`) |
| `CONSTRAINT` (total lines matching `CONSTRAINT`) | `121` | `43` primary key `CONSTRAINT public` entries + `78` `FK CONSTRAINT public` entries (`43 + 97 = 140` `pg_indexes`) |
| `FK CONSTRAINT public` | `78` | All active foreign key constraints |
| `TRIGGER public` | `2` | `trg_immutable_credit_transaction`, `trg_immutable_eeg_access_audit_log` |

---

## 6. Native Restore, Full 43-Table Parity, Indexes, Triggers & Post-Restore Reconciliation (Section E)

### 6.1 Empty Target Verification & `pg_restore.exe` Execution

- **Pre-restore target check:** `pbl4_web_phase5d_native_restore` contained `0` public tables.
- **Exact restore command:**
  ```powershell
  & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_phase5d_native_restore --exit-on-error --verbose "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_a_native_20261226\pbl4_web_phase5d_native_backup.dump"
  ```
- **Exit code:** `0`
- **Verbose log:** [pg_restore_verbose.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pg_restore_verbose.log) (`342` lines, `24,284 B`, zero errors).
- **Verification report:** [restore_verification_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/restore_verification_report.json) (`verifiedAtUtc: "2026-12-25T23:01:13Z"`, `overallPassed: true`).

### 6.2 Full 43/43 Public Table Row-Count Parity

| # | Public Table | `pbl4_web_phase5d_native_backup` | `pbl4_web_phase5d_native_restore` | Match |
| ---: | :--- | ---: | ---: | :--- |
| 1 | `Comment` | `3` | `3` | **1:1** |
| 2 | `Community` | `6` | `6` | **1:1** |
| 3 | `CommunityMember` | `6` | `6` | **1:1** |
| 4 | `ConsentPolicyVersion` | `1` | `1` | **1:1** |
| 5 | `ConsultationReply` | `2` | `2` | **1:1** |
| 6 | `ConsultationTicket` | `4` | `4` | **1:1** |
| 7 | `Contribution` | `2` | `2` | **1:1** |
| 8 | `ContributionReview` | `2` | `2` | **1:1** |
| 9 | `Conversation` | `1` | `1` | **1:1** |
| 10 | `ConversationParticipant` | `2` | `2` | **1:1** |
| 11 | `CreditTransaction` | `15` | `15` | **1:1** |
| 12 | `CreditWallet` | `7` | `7` | **1:1** |
| 13 | `DataBankListing` | `5` | `5` | **1:1** |
| 14 | `DataBankPurchase` | `1` | `1` | **1:1** |
| 15 | `DeviceAlert` | `2` | `2` | **1:1** |
| 16 | `DeviceRecordingSession` | `2` | `2` | **1:1** |
| 17 | `DeviceTelemetryLog` | `5` | `5` | **1:1** |
| 18 | `EegAccessAuditLog` | `4` | `4` | **1:1** |
| 19 | `EegConsentGrant` | `4` | `4` | **1:1** |
| 20 | `EegDataset` | `3` | `3` | **1:1** |
| 21 | `EegRawArtifact` | `0` | `0` | **1:1** |
| 22 | `Follow` | `7` | `7` | **1:1** |
| 23 | `HardwareDevice` | `2` | `2` | **1:1** |
| 24 | `HealthCheckIn` | `9` | `9` | **1:1** |
| 25 | `Message` | `2` | `2` | **1:1** |
| 26 | `NeuralTrainingSample` | `12` | `12` | **1:1** |
| 27 | `Notification` | `0` | `0` | **1:1** |
| 28 | `PaymentOrder` | `0` | `0` | **1:1** |
| 29 | `PayoutRequest` | `0` | `0` | **1:1** |
| 30 | `Post` | `4` | `4` | **1:1** |
| 31 | `PostLike` | `9` | `9` | **1:1** |
| 32 | `PostMedia` | `0` | `0` | **1:1** |
| 33 | `ProfessionalProfile` | `5` | `5` | **1:1** |
| 34 | `Report` | `0` | `0` | **1:1** |
| 35 | `RewardCatalog` | `5` | `5` | **1:1** |
| 36 | `RewardRedemption` | `0` | `0` | **1:1** |
| 37 | `Session` | `0` | `0` | **1:1** |
| 38 | `User` | `7` | `7` | **1:1** |
| 39 | `VerificationAuditLog` | `10` | `10` | **1:1** |
| 40 | `VerificationDocument` | `5` | `5` | **1:1** |
| 41 | `VerificationRequest` | `5` | `5` | **1:1** |
| 42 | `WorkingPlanBlock` | `7` | `7` | **1:1** |
| 43 | `_prisma_migrations` | `9` | `9` | **1:1** |

- **Total public tables compared:** `43/43` (`mismatchCount: 0`).

### 6.3 Prisma Migrations & `pg_indexes` Parity

- **Prisma migration check (`npx.cmd prisma migrate status` on `pbl4_web_phase5d_native_restore`):**
  - **Exit code:** `0`
  - **Output:** `9 migrations found in prisma/migrations` -> `Database schema is up to date!` (`_prisma_migrations` row count: `9`).
- **Index parity (`pg_indexes` in `public`):**
  - `sourceIndexCount: 140`, `restoreIndexCount: 140`, `diffCount: 0`.
  - Partial unique consent indexes confirmed present and identical:
    - `uq_eeg_consent_active_grant` (`uq_eeg_consent_active_grant_present: true`)
    - `uq_eeg_consent_active_broad_scope` (`uq_eeg_consent_active_broad_scope_present: true`)

### 6.4 Immutability Triggers & Live DML Rejection Tests

- **Trigger catalog parity (`pg_trigger`, `NOT tgisinternal`):** `sourceTriggerCount: 2`, `restoreTriggerCount: 2`, `diffCount: 0`:
  1. `trg_immutable_credit_transaction` on `"CreditTransaction"` -> `enforce_immutable_credit_transaction()`
  2. `trg_immutable_eeg_access_audit_log` on `"EegAccessAuditLog"` -> `enforce_immutable_eeg_access_audit_log()`
- **Live DML enforcement tests** executed on `pbl4_web_phase5d_native_restore` via `psql.exe -v ON_ERROR_STOP=1` inside `BEGIN; SAVEPOINT sp1; ... ROLLBACK TO SAVEPOINT sp1; ROLLBACK;`:

| Test Case | Target Statement | Exit Code | Verified Error Output | Status |
| :--- | :--- | ---: | :--- | :--- |
| `EegAccessAuditLog_UPDATE` | `UPDATE "EegAccessAuditLog" SET id = id WHERE id = (SELECT id FROM "EegAccessAuditLog" LIMIT 1);` | `3` | `ERROR:  IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows are strictly append-only and cannot be updated` (`enforce_immutable_eeg_access_audit_log() line 8`) | **PASS** |
| `EegAccessAuditLog_DELETE` | `DELETE FROM "EegAccessAuditLog" WHERE id = (SELECT id FROM "EegAccessAuditLog" LIMIT 1);` | `3` | `ERROR:  IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows cannot be deleted` (`enforce_immutable_eeg_access_audit_log() line 4`) | **PASS** |
| `CreditTransaction_UPDATE` | `UPDATE "CreditTransaction" SET amount = amount + 1 WHERE id = (SELECT id FROM "CreditTransaction" LIMIT 1);` | `3` | `ERROR:  IMMUTABLE_LEDGER_VIOLATION: CreditTransaction financial and cryptographic fields cannot be mutated` (`enforce_immutable_credit_transaction() line 14`) | **PASS** |
| `CreditTransaction_DELETE` | `DELETE FROM "CreditTransaction" WHERE id = (SELECT id FROM "CreditTransaction" LIMIT 1);` | `3` | `ERROR:  IMMUTABLE_LEDGER_VIOLATION: CreditTransaction rows cannot be deleted` (`enforce_immutable_credit_transaction() line 4`) | **PASS** |

### 6.5 Post-Restore Independent Reconciliation

- **Command:** `npx.cmd tsx scripts/reconcile-json-vs-pg.ts --report-file storage/backups/phase5d_a_native_20261226/post_restore_reconciliation.json` (exit `0`).
- **Result** ([post_restore_reconciliation.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/post_restore_reconciliation.json), checked `2026-12-25T23:01:13.802Z`):
  - `targetDatabaseName`: `"pbl4_web_phase5d_native_restore"`
  - `passed`: `true`
  - `mismatches`: `[]`
  - `crossTableOrphanDatasetIds`: `[]`
  - `scopeDistribution`: `expected: { "CLINICAL_REVIEW": 4 }`, `actual: { "CLINICAL_REVIEW": 4 }`
  - All 6 entity groups (`1/3/4/4/6/6`) reported `quarantined: 0` and `accountingMatched: true`.

---

## 7. Isolation Verification, Cleanup & Preserved Artifacts (Sections F & G)

### 7.1 Post-Run Isolation Verification (Section F)

| Protected Target | Verification Check | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| `pbl4_web` | `_prisma_migrations` / `pg_tables (public)` | `8` migrations / `36` public tables (unchanged) | **INTACT** |
| `pbl4_web_test` | `_prisma_migrations` / `pg_tables` / `"EegDataset"` / `"Community"` | `9` migrations / `43` public tables / `0` / `0` (unchanged) | **INTACT** |
| `server/storage/state/eeg_datasets.json` | SHA-256 & byte size | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` (`4,976 B`, unchanged) | **INTACT** |
| `server/storage/state/communities.json` | SHA-256 & byte size | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` (`4,064 B`, unchanged) | **INTACT** |
| `mobile/` & `server/storage/state/` | `git -C D:\Antigravity\Neurolink_V1.1 status --short -- mobile server/storage/state` | Exit `0`, empty output (`''`, zero modified/untracked files) | **INTACT** |

### 7.2 Rehearsal Database Drop & Graceful Cluster Shutdown (Section G)

- **Dropped rehearsal databases (`psql.exe`):**
  - `DROP DATABASE "pbl4_web_phase5d_native_backup" WITH (FORCE);` -> exit `0`
  - `DROP DATABASE "pbl4_web_phase5d_native_restore" WITH (FORCE);` -> exit `0`
- **Post-drop `pg_database` check:** `remainingUserDbs: ["pbl4_web", "pbl4_web_test"]` (both rehearsal databases confirmed absent).
- **Graceful cluster stop command:**
  ```powershell
  & "D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe" -D "D:\Antigravity\Neurolink_V1.1\server\data\db" stop -m fast
  ```
  - **Exit code:** `0` (`pg_ctl_server.log` records `received fast shutdown request` -> `database system is shut down` at `2026-12-26 06:01:26.636 +07`).
- **Post-stop host verification:** `TCP_5432_Open=False`, `Postgres_Proc_Count=0`, `Postmaster_Pid_Exists=False`.

### 7.3 Preserved Evidence Artifacts Inventory

All validation artifacts are preserved under [phase5d_a_native_20261226](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226):

| Artifact | Byte Size | Lines | SHA-256 |
| :--- | ---: | ---: | :--- |
| [pbl4_web_phase5d_native_backup.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pbl4_web_phase5d_native_backup.dump) | `319,478` | `-` | `7EB2F74ED68E4358632F721324BD6E0868F33C7956845655D31FCBFF2DB38D1C` |
| [pg_ctl_server.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pg_ctl_server.log) | `5,382` | `44` | `E1C3751D6C90B3BD266302C4965EE3889044A9E75517CE65D8850712E3EA867E` |
| [pg_restore_list.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pg_restore_list.txt) | `25,506` | `356` | `9A2C5F37B9EA70605B34A612B4CACFB6B71D5E2CCC266FC805C5603B8AC5E884` |
| [pg_restore_verbose.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pg_restore_verbose.log) | `24,284` | `342` | `F00A8BEA583E283B412E1A607290D88341AADCFD556E5AA0AD48DBAED6ED6055` |
| [source_db_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/source_db_catalog.json) | `53,324` | `768` | `E9922E3B31568F1A79447B128B33938595225EB8818F33EF956C702B683EE94B` |
| [pre_backup_reconciliation.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/pre_backup_reconciliation.json) | `1,394` | `67` | `03AEC3F4DA7E0D4B8DB2D1D401DD4C51C69B05B4BEC64DF1D090146B4BF4F181` |
| [post_restore_reconciliation.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/post_restore_reconciliation.json) | `1,395` | `67` | `4B1D2A8A0869ECA5161AE539539AFFA4E9E57E5B9EF6C710FB10790EA1257BB6` |
| [restore_verification_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/restore_verification_report.json) | `10,500` | `129` | `6A95EEDC00FDF1B2B72CF4800E08DE60FC778396599FD564A9E652207AC8BA33` |
| [migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/import_run/migration_report.json) | `2,009` | `74` | `FD274AA6DD438B881BAFEEFE62747D4F988FE4BCB2DC8EF7FAA16F1AB6325AA` |
| [quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_native_20261226/import_run/quarantine_report.json) | `745` | `23` | `5785F63AE626A37FC89C699BD86E9F0758687E266552A83D14FA29AF9A4608D5` |

---

## 8. Remaining Limitations & Next Gate

1. **Client Tools Not on `PATH`:** `C:\Program Files\PostgreSQL\16\bin` (`pg_dump.exe`, `pg_restore.exe`, `psql.exe` `16.16`) is not registered on the Windows system `PATH`. Operators and scripts must invoke full executable paths unless `C:\Program Files\PostgreSQL\16\bin` is added to `PATH`.
2. **Overall Phase 5D-A Gate Unchanged:** **`[GATE_STATUS: BLOCKED]`** remains unchanged in [PHASE5D_A_STAGING_REHEARSAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_STAGING_REHEARSAL_REPORT.md) pending independent review and explicit human approval of this native backup validation (`[NATIVE_BACKUP_GATE: APPROVED — PENDING INDEPENDENT REVIEW]`).
3. **Pre-Existing `pbl4_web` Orphan Risk Unresolved:** The **3 pre-existing orphan `NeuralTrainingSample.datasetId` rows** on `pbl4_web` (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) remain untouched and must be remediated before Phase 5D-B foreign-key activation on `pbl4_web`.
4. **Scope Boundary Respected:** Execution stopped strictly after native backup/restore validation and cleanup. No Phase 5D-B work, no foreign-key constraint activation, and no production cutover were performed.
