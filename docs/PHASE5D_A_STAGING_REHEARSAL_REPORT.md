# Phase 5D-A — Staging Cutover Rehearsal Report

> **`[GATE_STATUS: BLOCKED]` — Strictly Due to Missing Native `pg_dump.exe` / `psql.exe` Binaries on Windows Host**
>
> All functional Phase 5D-A staging cutover checks passed **100%** against an isolated disposable PostgreSQL 16.14 staging database (`pbl4_web_phase5d_staging`): schema deployment (`9/9` migrations + seed), Phase 5B JSON-to-PostgreSQL dry-run/apply/idempotency runs, 6-table reconciliation (`passed: true`), staging FK readiness (`0` orphans), Phase 5C `shadow_verify` clean parity (`18/18`) & synthetic divergence (`6/6`), PostgreSQL opt-in adapter & live HTTP exercises, Playwright E2E regression (`1440x900`, `0` console/page/5xx errors), wire-protocol logical drop-and-restore + post-restore reconciliation + PG-to-JSON export parity (`diffCount: 0`), and clean teardown (`pbl4_web` and `pbl4_web_test` untouched).
>
> However, `@embedded-postgres/windows-x64` ships only `initdb.exe`, `pg_ctl.exe`, and `postgres.exe` — native `pg_dump.exe`, `psql.exe`, and `pg_restore.exe` are **not installed** on this Windows host. Because the strict Phase 5D-A Section 3 gate literally requires native `pg_dump` / `psql` binary execution, the gate is classified honestly as **`[GATE_STATUS: BLOCKED]`** until native `pg_dump` / `psql` backup-and-restore verification is executed on a host with PostgreSQL client binaries installed. Additionally, **3 orphan `datasetId` references** (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) were discovered in `NeuralTrainingSample` on read-only `pbl4_web` as a Pre-5D-B blocker.

**Document ID:** `NL-ARCH-P5D-A-REHEARSAL-001`  
**Artifact Root:** [phase5d_a_20261226](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226)  
**Companion Reports:**
- [PHASE5D_A_DATA_RECONCILIATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_DATA_RECONCILIATION.md)
- [PHASE5D_A_SHADOW_VERIFICATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_SHADOW_VERIFICATION.md)

---

## 1. Executive Summary & Strict Gate Classification

| Gate / Rehearsal Dimension | Target / Scope | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| **Section 2 — Live Baseline Capture** | Schema, 9 migrations, Phase 5B (4 files), Phase 5C (9 files), JSON SHA-256s, DB baselines | `1,279`-line schema; migration #9 verified; `STATE_STORE_BACKEND` default `'json'`; `pbl4_web` (`8` migrations/`36` tables) & `pbl4_web_test` (`9`/`43`) snapshotted | **PASS** |
| **Section 3 — Immutable JSON Backup** | `eeg_datasets.json` & `communities.json` | Copied via `backup_manifest.json` with identical SHA-256 digests and byte counts (`4,976 B` & `4,064 B`) | **PASS** |
| **Section 3 — Native `pg_dump` / `psql` Tooling** | Host PostgreSQL client CLI binaries | `pg_dump.exe`, `psql.exe`, `pg_restore.exe` = `NOT_FOUND`; logical wire-protocol backup (`neurolink-pg-logical-backup-v1`, `1,722,963 B`) used as fallback | **BLOCKED** |
| **Section 4 — Schema Deploy & Seed** | `pbl4_web_phase5d_staging` (`PG 16.14`, `UTF8`, `C`) | `prisma migrate deploy` (`9/9`, exit `0`) -> `43` public tables; `prisma/seed.ts` exit `0` | **PASS** |
| **Section 4 — Phase 5B Import & Idempotency** | Guard, `--dry-run`, Run 1, Run 2 | Guard rejected (`exit 1`); `--dry-run` (`exit 0`); Run 1 inserted `1/3/4/4/6/6` (`exit 0`); Run 2 inserted `0`, skipped `1/3/4/4/6/6` (`exit 0`) | **PASS** |
| **Section 5 — 6-Table Data Reconciliation** | Staging DB vs JSON source | `reconciliation_report.json`: `passed: true`, `mismatches: []`, `quarantine: 0`, `crossTableOrphanDatasetIds: []` | **PASS** |
| **Section 5B — Cross-Table FK Readiness** | Staging DB vs read-only `pbl4_web` | Staging: `0` orphans (`fkReady: true` on 3 tables). Read-only `pbl4_web`: **3 orphan IDs** in `NeuralTrainingSample` | **PASS (Staging) / RISK (`pbl4_web`)** |
| **Section 6 — Phase 5C Shadow Verification** | `shadow_verify` against live staging DB | Part A clean parity `18/18` (`0` errors/writes); Part B `6/6` synthetic categories, bounded logging (`3/2`), `0` PII leaks | **PASS** |
| **Section 7 — PostgreSQL Opt-In Adapter** | `STATE_STORE_BACKEND=postgres` guards & HTTP | Production & opt-in guards blocked; constraint rollbacks (`0` orphans); no silent fallback; live consent/community HTTP passed | **PASS** |
| **Section 8 — Web E2E Regression** | Playwright `1440x900` (`:4000` PG + `:5173` Vite) | Guest, `hoa_health`, `dr_minh`, `admin` verified; `0` console/page/5xx errors; `4` screenshots captured | **PASS** |
| **Section 9 — Logical Rollback & Export Parity** | Drop/recreate staging DB, restore, reconcile, export | `42` data tables (`166` rows) + `_prisma_migrations` (`9`) restored; triggers active; post-restore parity & export `diffCount: 0` | **PASS (Logical)** |
| **Section 10 — Isolation & Clean Teardown** | `pbl4_web`, `pbl4_web_test`, JSON files, ports | `pbl4_web_phase5d_staging` dropped; `pbl4_web` (`8`/`36`) & `pbl4_web_test` (`9`/`43`/`0`/`0`) intact; JSON SHA-256 identical; ports closed | **PASS** |
| **OVERALL PHASE 5D-A GATE** | Strict Section 3 `pg_dump` requirement | Blocked solely by missing native `pg_dump.exe` / `psql.exe` on Windows host | **`[GATE_STATUS: BLOCKED]`** |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    S2["1. Baseline &amp; JSON Backup<br/>(SHA-256 Verified)"] --> S3["2. Create Staging DB<br/>(pbl4_web_phase5d_staging, 0 Tables)"]
    S3 --> S4["3. Migrate Deploy (9/9) + Seed<br/>+ Phase 5B Dry-Run / Run 1 / Run 2"]
    S4 --> S5["4. Reconcile + FK Readiness<br/>+ Shadow Verify + PG Adapter"]
    S5 --> S8["5. Playwright Web E2E<br/>(1440x900, 4 Personas)"]
    S8 --> S9["6. Logical Backup -&gt; Drop DB<br/>-&gt; Restore -&gt; Reconcile &amp; Export"]
    S9 --> S10["7. Clean Teardown<br/>(Staging Dropped, Gate BLOCKED on pg_dump)"]
```

---

## 2. Live Baseline Evidence (Section 2)

### 2.1 Prisma Schema & All 9 Migrations

- **Prisma Schema:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) — **`1,279` lines** (`51,284 B`).
- **Migration History (`9` migrations in [migrations](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations)):**

| # | Migration Directory | `migration.sql` Bytes | `migration.sql` SHA-256 |
| :--- | :--- | ---: | :--- |
| 1 | `20261024121859_init` | `13,176 B` | `FD046F1ACA202A57DF040E984CA883C51399C674F7448E89E2947AF31DC666C6` |
| 2 | `20261024121944_add_check_constraints` | `348 B` | `89CC35E920045DE543BB785D3CA56BB53F30DCF4FC8111BC3EE4BFF2AC7A987C` |
| 3 | `20261028074712_add_verification_system` | `4,062 B` | `F63B6758EF19C79646C5BE25AA9878369D17BABB6A84233A9C7B7045C88E15D1` |
| 4 | `20261031132027_add_contribution_and_rewards_module` | `8,765 B` | `CB2A4EF8009196A8BE83CEE7531B452A94EC696892DB077FD6073A3B11FADB7B` |
| 5 | `20261117000000_unified_qeeg_neural_db_and_startup_pillars` | `9,629 B` | `30968034F43A6A0F6F98C4260C2BC04A5898D34286AEF0F0287CD974AF0338C8` |
| 6 | `20261118000000_add_user_cover_url` | `110 B` | `A37390C723B07A9E3465FE10F625F92F318ED9EA16D477B1460DEF624DDEB1A5` |
| 7 | `20261118100000_fintech_ledger_and_payments` | `7,744 B` | `B003D53F87C7B4BCC5EF2A25393F5CD1862D39DA4145F9AB7FEF3BA95C0809F4` |
| 8 | `20261119000000_hardware_devices_and_telemetry` | `5,070 B` | `0956A4419AF95885B23C1B0BFBA630888175610E8CEEF13A6CA09606824F0469` |
| 9 | `20261225183000_add_eeg_governance_and_communities` | `14,391 B` | `A12D406596D2CC2A840E926412FDA808FC08F7F393FE8D1820B73F35C3B8F4D5` |

### 2.2 Phase 5B ETL Scripts (4 Files) & Phase 5C State-Store Modules (9 Files)

| Component | File Path | Byte Size | Notes |
| :--- | :--- | ---: | :--- |
| **Phase 5B** | [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts) | `81,392 B` | Core library (`2,416` lines): safety guards, backup, planner, reconciler, exporter |
| **Phase 5B** | [migrate-json-to-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/migrate-json-to-pg.ts) | `4,945 B` | CLI migration runner (`--dry-run`, `--confirm-db`) |
| **Phase 5B** | [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) | `3,380 B` | Independent 6-table read-back parity CLI |
| **Phase 5B** | [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts) | `3,219 B` | Reverse PG-to-JSON rollback exporter & semantic parity verifier |
| **Phase 5C** | [community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/community.repository.ts) | `984 B` | Community repository interface |
| **Phase 5C** | [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) | `2,646 B` | EEG dataset repository interface |
| **Phase 5C** | [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts) | `15,873 B` | JSON file-backed community repository |
| **Phase 5C** | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) | `18,669 B` | JSON file-backed EEG dataset repository |
| **Phase 5C** | [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts) | `4,687 B` | Prisma PostgreSQL community repository |
| **Phase 5C** | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) | `14,565 B` | Prisma PostgreSQL EEG dataset repository |
| **Phase 5C** | [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts) | `18,906 B` | Non-blocking shadow comparator, bounded logger, correlation tracker |
| **Phase 5C** | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) | `4,365 B` | `STATE_STORE_BACKEND` defaults to `'json'`; `postgresOptIn` defaults to `false`; `shadowLogLimitPerMinute` defaults to `50` |
| **Phase 5C** | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts) | `3,461 B` | Repository registry wiring `json`, `shadow_verify`, and `postgres` backends |

### 2.3 JSON Source Checksums, Pre-Rehearsal DB Baselines & Host Binaries

- **JSON State Source SHA-256 Checksums:**
  - `server/storage/state/eeg_datasets.json`: `4,976 B`, SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`
  - `server/storage/state/communities.json`: `4,064 B`, SHA-256 `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`
- **Pre-Rehearsal Database Baselines** ([pre_rehearsal_db_baselines.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/pre_rehearsal_db_baselines.json), `2026-12-25T21:56:21.678Z`):
  - `pbl4_web`: `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit`, `UTF8`, `8` migrations, `36` public tables, `eegDatasetTableExists: false`.
    - **Pre-5D-B Orphan Risk Identified:** `NeuralTrainingSample` has `15` total rows / `7` non-null `datasetId` rows across `6` distinct IDs (`rec-01`, `rec-02`, `rec-03`, `rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`), meaning **3 orphan `datasetId` references** (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) have no backing record in `eeg_datasets.json`. `DataBankListing` (`5` rows, `3` non-null) and `ConsultationTicket` (`4` rows, `3` non-null) reference only `rec-01..03`. `DeviceRecordingSession` (`2` rows) has `columnExists: false` for `datasetId`.
  - `pbl4_web_test`: `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit`, `UTF8`, `9` migrations, `43` public tables, `0` rows across `EegDataset`, `Community`, `NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`, and `DeviceRecordingSession`.
- **Host PostgreSQL Binary Inventory:**
  - `pg_dump.exe`: `NOT_FOUND`
  - `psql.exe`: `NOT_FOUND`
  - `pg_restore.exe`: `NOT_FOUND`
  - Embedded Postgres (`node_modules/@embedded-postgres/windows-x64/native/bin/`): `initdb.exe` (`228,352 B`), `pg_ctl.exe` (`124,928 B`), `postgres.exe` (`8,672,256 B`).

---

## 3. Staging Database Preparation & Backup Rehearsal (Section 3 & Section 9)

### 3.1 Clean Staging DB State

Captured in [staging_pre_migration_state.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/staging_pre_migration_state.json) (`2026-12-25T22:02:31.392Z`):

| Property | Observed Value |
| :--- | :--- |
| **Database Name** | `pbl4_web_phase5d_staging` |
| **Connection** | `postgresql://[REDACTED]@localhost:5432/pbl4_web_phase5d_staging` |
| **PostgreSQL Version** | `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit` |
| **Encoding / Collation / Ctype** | `UTF8` / `C` / `C` |
| **Pre-Migration Tables / Migrations** | `publicTablesCount: 0`, `migrationsCount: 0`, `publicTables: []` |

### 3.2 Immutable JSON Backup & Logical PostgreSQL Backup

- **Immutable JSON Backup** ([backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/backup/backup_manifest.json), `createdAt: 2026-12-25T21:57:45.594Z`):
  - `eeg_datasets.json`: `4,976 B`, SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`
  - `communities.json`: `4,064 B`, SHA-256 `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`
- **Post-Import Logical PostgreSQL Backup** (`staging_post_import_backup.json` & [staging_post_import_backup.json.sha256](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/staging_post_import_backup.json.sha256)):
  - **Format:** `neurolink-pg-logical-backup-v1` (direct PostgreSQL wire-protocol export in topological FK dependency order)
  - **Created At:** `2026-12-25T21:58:31.562Z`
  - **Byte Size:** `1,722,963 B` (`43` public tables covered)
  - **SHA-256:** `6CBFC423396D74F8DD699291D2A8AE84B2393C1A99617FDD90815B8FA52F88D8`
- **Logical Drop-and-Restore Verification** ([rollback_rehearsal_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_rehearsal_report.json), `2026-12-25T22:04:19.487Z`):
  - Backup SHA-256 verified (`backupSha256Verified: true`), staging DB dropped and recreated cleanly, schema redeployed (`43` tables including `_prisma_migrations`), and all `42` application tables (`166` total rows) restored with `triggersDisabled: false`.
  - Post-restore checks (`2026-12-25T22:03:30.162Z`): `all43TablesRowCountsMatch: true`, `countMismatches: []`.
  - Immutability triggers verified active post-restore:
    - `trg_immutable_eeg_access_audit_log`: UPDATE and DELETE rejected (`IMMUTABLE_EEG_AUDIT_VIOLATION`).
    - `trg_immutable_credit_transaction`: UPDATE and DELETE rejected (`IMMUTABLE_LEDGER_VIOLATION`).
  - Post-restore reconciliation ([rollback_reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_reconciliation_report.json), `2026-12-25T22:03:36.000Z`): `passed: true`, `mismatches: []`.
  - Reverse PG-to-JSON export parity ([rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/rollback_diff_report.json), `2026-12-25T22:03:41.819Z`): `exactSemanticParity: true`, `diffCount: 0` (`3` datasets, `6` communities).

### 3.3 Native `pg_dump` / `psql` Commands Required to Clear Gate Block

To close `[GATE_STATUS: BLOCKED]` on a host with PostgreSQL 16 client binaries (`pg_dump` / `psql` / `pg_restore`) installed, execute the following sequence against the staging database using redacted credentials from environment configuration:

```powershell
# 1. Capture custom-format and plain-SQL backups prior to cutover/rollback
pg_dump --format=custom --no-owner --no-privileges --file=staging_post_import.dump "$env:STAGING_DATABASE_URL"
pg_dump --format=plain --no-owner --no-privileges --file=staging_post_import.sql "$env:STAGING_DATABASE_URL"
Get-FileHash staging_post_import.dump -Algorithm SHA256

# 2. Drop and recreate clean UTF-8/C staging database, then restore via pg_restore / psql
psql "$env:ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS pbl4_web_phase5d_staging;"
psql "$env:ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE pbl4_web_phase5d_staging ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;"
pg_restore --dbname="$env:STAGING_DATABASE_URL" --exit-on-error --no-owner --no-privileges staging_post_import.dump
```

---

## 4. Schema Deployment & Phase 5B Import Execution (Section 4)

| Step | Execution Artifact / Command | Exit Code | Key Observations & Counts |
| :--- | :--- | :---: | :--- |
| **1. Schema Deployment** | `npx prisma migrate deploy` -> `pbl4_web_phase5d_staging` | `0` | Applied **`9/9`** migrations (`43` public tables created) |
| **2. Seed Baseline Data** | `npx tsx prisma/seed.ts` -> `pbl4_web_phase5d_staging` | `0` | Seeded `7` users, `12` `NeuralTrainingSample`, `5` `DataBankListing`, `4` `ConsultationTicket`, `2` `DeviceRecordingSession` |
| **3. Confirmation Guard** | `migrate-json-to-pg.ts` (without matching `--confirm-db`) | `1` | Refused live execution (`DB_CONFIRMATION_MISMATCH`) |
| **4. Dry-Run** | [dryrun/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/dryrun/migration_report.json) (`21:57:46.126Z`) | `0` | `schemaErrors: []`; planned `1/3/4/4/6/6`; inserted `0`; `quarantine: []`; `2` warnings (`rec-02`, `rec-03`) |
| **5. Apply Run 1** | [run1/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/run1/migration_report.json) (`21:57:52.881Z`) | `0` | Inserted `1` policy, `3` datasets, `4` consents, `4` audits, `6` communities, `6` members (`1/3/4/4/6/6`); `skippedExisting: 0`; `quarantine: []`; `2` preserved warnings; **`0` fabricated events** |
| **6. Idempotency Run 2** | [run2/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/run2/migration_report.json) (`21:57:58.811Z`) | `0` | Inserted `0/0/0/0/0/0`; `skippedExisting: 1/3/4/4/6/6`; `quarantine: []`; `2` preserved warnings; **`0` fabricated events** |

- **Preserved Non-Fatal Genesis Warnings (`rec-02`, `rec-03`):** Both [run1/quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/run1/quarantine_report.json) and [run2/quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/run2/quarantine_report.json) record `quarantineCount: 0` and `warningCount: 2` (`MISSING_GENESIS_REGISTRATION_EVENT` on `rec-02` and `rec-03`), preserving `accessHistory` faithfully with `0` fabricated `DATASET_REGISTERED` entries.
- **Staging Cross-Table FK Readiness** ([fk_readiness_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/fk_readiness_report.json), `2026-12-25T21:58:37.043Z`):
  - On `pbl4_web_phase5d_staging`: `NeuralTrainingSample` (`12` rows, `4` non-null `datasetId`), `DataBankListing` (`5` rows, `3` non-null), and `ConsultationTicket` (`4` rows, `3` non-null) all reference only `rec-01`, `rec-02`, and `rec-03`, yielding **`orphanCount: 0`**, **`fkReady: true`** across all 3 tables. (`DeviceRecordingSession` has `2` rows and `columnExists: false` for `datasetId`.)

---

## 5. Reconciliation, Shadow Verification & PostgreSQL Adapter Summary (Sections 5, 6, 7)

- **Section 5 — Data Reconciliation:** Full 6-table parity (`1/3/4/4/6/6`), `CLINICAL_REVIEW: 4` scope distribution, UTC timestamp preservation, and `0` quarantine/orphans documented in [PHASE5D_A_DATA_RECONCILIATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_DATA_RECONCILIATION.md).
- **Section 6 — Shadow Verification:** Part A (`18/18` matched, `0` errors/writes/mutations) and Part B (`6/6` synthetic divergence categories, bounded logging `maxLogsPerMinute: 3` -> `3` emitted / `2` suppressed, `0` PII/secret leaks) documented in [PHASE5D_A_SHADOW_VERIFICATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_SHADOW_VERIFICATION.md).
- **Section 7 — PostgreSQL Opt-In Adapter & Live HTTP Exercises** ([postgres_adapter_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/postgres_adapter_report.json), `2026-12-25T21:59:16.369Z` & `2026-12-25T22:00:06.377Z`):
  - **Fail-Closed Startup Guards:** `productionGuardBlocked: true` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`); `optInGuardBlocked: true` (`POSTGRES_BACKEND_OPT_IN_REQUIRED`); `startupValidation` verified all `6` Phase 5A tables.
  - **Transactional Rollback & DB Constraints:** `zeroChannelsRejected: true` (`zeroChannelsConstraintTriggered: true`, `0` orphan datasets/audits); `selfGrantRejected: true` (`selfGrantConstraintTriggered: true`, `0` orphan grants/audits).
  - **No Silent Fallback:** `mode: "postgres"`, `threwOnBrokenDb: true` (`PrismaClientInitializationError`), `fellBackToJson: false`.
  - **Live HTTP Exercises:** `/api/health` -> `200`; created staging dataset `rec-593c8331`; unconsented doctor `GET` -> `403` (`EEG_CONSENT_REQUIRED`); grant consent -> `200`; consented doctor `GET` -> `200` (`pgDatasetAccessedRowsCount: 1`); revoke consent -> `200` (`pgRevokedConsentGrantsRetained: 1`, `pgConsentRevokedAuditRowsAppended: 1`); post-revoke doctor `GET` -> `403` (`EEG_CONSENT_REQUIRED`); `comm-01` `hoa_health` join -> `403`; `dr_minh` leave -> `200`; `dr_minh` rejoin -> `200`.

---

## 6. Web Regression Summary (Section 8)

Executed at `2026-12-25T22:01:15.368Z` ([web_regression_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/web_regression_report.json)) using Playwright (`1440x900`) against the live staging backend in `STATE_STORE_BACKEND=postgres` mode (`:4000`) and Vite frontend (`:5173`):

| Persona / Check | Verified Behavior | Expected Auth / Isolation Status | Result |
| :--- | :--- | :--- | :---: |
| **`guest`** | Landing loaded; protected `/eeg` redirected to `/login` (`finalUrl: http://127.0.0.1:5173/login`) | `401` probe on `/api/auth/me` (expected) | **PASS** |
| **`hoa_health`** | `sessionPersistedOnReload: true`; `rec-01` & `rec-02` rendered; Communities & Consultations loaded; `/admin` redirected to `/feed` | Cross-user `GET /api/eeg-datasets/rec-03` -> `403` | **PASS** |
| **`dr_minh`** | Consented `rec-01` in workspace; DataBank, Communities & Consultations loaded | Unconsented `GET /api/eeg-datasets/rec-03` -> `403` (`EEG_CONSENT_REQUIRED`) | **PASS** |
| **`admin`** | `/admin` dashboard loaded (`dashboardLoaded: true`) | N/A | **PASS** |
| **Telemetry & Errors** | `consoleErrors: []`, `pageErrors: []`, `http5xx: []`, `unexpected4xx: []` | `intentional403s: 2`; `expectedGuestAuthProbes: 1`; `expectedBrowserHttpConsoleLogs: 3` | **PASS** |

- **Verified Playwright Screenshots (`4` files):**
  - `phase5d_a_guest_login.png` — [phase5d_a_guest_login.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/phase5d_a_guest_login.png)
  - `phase5d_a_user_eeg_pg.png` — [phase5d_a_user_eeg_pg.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/phase5d_a_user_eeg_pg.png)
  - `phase5d_a_doctor_databank_pg.png` — [phase5d_a_doctor_databank_pg.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/phase5d_a_doctor_databank_pg.png)
  - `phase5d_a_admin_dashboard_pg.png` — [phase5d_a_admin_dashboard_pg.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/phase5d_a_admin_dashboard_pg.png)

---

## 7. Final Isolation, Clean Teardown Proofs & Unresolved Risks

### 7.1 Final Isolation & Clean Teardown Proofs

Verified in [final_isolation_proof.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/final_isolation_proof.json) (`verifiedAt: 2026-12-25T22:04:32.504Z`):

| Isolation Target | Expected Post-Rehearsal State | Observed Post-Rehearsal State | Status |
| :--- | :--- | :--- | :---: |
| **`pbl4_web_phase5d_staging`** | Dropped cleanly after rehearsal | `stagingDbExists: false` | **PASS** |
| **`pbl4_web` (Development DB)** | Zero schema or data changes | `migrations: 8`, `publicTables: 36` (unchanged from baseline) | **PASS** |
| **`pbl4_web_test` (Test DB)** | Unmodified by CLI rehearsal | `migrations: 9`, `publicTables: 43`, `EegDataset: 0`, `Community: 0` | **PASS** |
| **`eeg_datasets.json`** | Identical SHA-256 pre/post | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | **PASS** |
| **`communities.json`** | Identical SHA-256 pre/post | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | **PASS** |
| **Runtime Ports & Secrets** | Ports `5432`, `4000`, `5173` closed; `0` secrets exposed | Ports closed cleanly after teardown; `0` secret matches in artifacts | **PASS** |

### 7.2 Unresolved Risks & Pre-5D-B Blockers

| Risk ID | Severity | Description | Impact on Gate / Next Phase | Required Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **RISK-5DA-01** | **HIGH (Gate Blocker)** | Native PostgreSQL client binaries (`pg_dump.exe`, `psql.exe`, `pg_restore.exe`) are not installed on this Windows host; `@embedded-postgres/windows-x64` provides only `initdb.exe`, `pg_ctl.exe`, and `postgres.exe`. | Forces **`[GATE_STATUS: BLOCKED]`** for Phase 5D-A literal Section 3 `pg_dump` / `psql` backup-restore requirement despite logical backup/restore passing 100%. | Install PostgreSQL 16 client tools (or run Section 3 commands on a host with `pg_dump` / `psql`) and verify native dump + restore + reconciliation before Phase 5D-B cutover. |
| **RISK-5DB-01** | **HIGH (Pre-5D-B Blocker)** | Read-only `pbl4_web` `NeuralTrainingSample` (`15` rows, `7` non-null `datasetId`) contains **3 orphan `datasetId` references**: `rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e` (`fk_readiness_report.json`). | Adding a PostgreSQL foreign key constraint from `NeuralTrainingSample.datasetId` to `EegDataset.id` on `pbl4_web` will fail with a FK violation unless cleaned/reconciled first. | Audit and remediate (nullify, backfill, or archive) the 3 orphan `NeuralTrainingSample` rows on `pbl4_web` prior to Phase 5D-B FK enforcement. |
| **RISK-5DB-02** | **LOW (Schema Gap)** | `DeviceRecordingSession` (`2` rows on `pbl4_web` and staging) has `columnExists: false` for `datasetId`. | No immediate failure, but hardware session-to-EEG dataset FK linking cannot be enforced until the column is added. | Add optional `datasetId` column + index/FK in Phase 5D-B migration if hardware session linkage is required. |
