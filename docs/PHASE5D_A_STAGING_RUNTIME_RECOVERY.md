# Phase 5D-A — Staging Runtime Recovery Audit

**Document ID:** `NL-ARCH-P5D-A-RECOVERY-001`  
**Audit Date:** `2026-12-26`  
**Audit Mode:** Strictly Read-Only (`0` database startups, `0` schema/data mutations, `0` file modifications outside this report)  
**PostgreSQL Cluster State:** Stopped cleanly (`pg_ctl: no server running`, `postmaster.pid` absent, port `5432` closed)  
**Overall Phase 5D-A Gate:** **`[GATE_STATUS: BLOCKED]`** *(unchanged — awaiting explicit approval to boot the cluster and execute native `16.16` `pg_dump.exe` / `pg_restore.exe` / `psql.exe` verification)*

---

## Executive Summary

A strictly read-only inspection of the Windows host, installed PostgreSQL `16.16` client tools, embedded PostgreSQL `16.14` binaries, cluster directory `D:\Antigravity\Neurolink_V1.1\server\data\db`, and Phase 5D-A teardown artifacts confirms that **no data loss or crash occurred**:

1. **Client & Server Binaries Ready:** Native PostgreSQL `16.16` client tools (`pg_dump.exe`, `pg_restore.exe`, `psql.exe`) are now installed in `C:\Program Files\PostgreSQL\16\bin` (not yet on `PATH`, so explicit paths should be used) and are major-version compatible with the embedded `16.14` server binaries.
2. **Clean Teardown Confirmed:** `pbl4_web_phase5d_staging` was **intentionally dropped** during Phase 5D-A teardown (`stagingDbExists: false` in [final_isolation_proof.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/final_isolation_proof.json)). `postmaster.pid` is absent, and `global/pg_control` was flushed at `2026-12-26T05:04:43.1048104+07:00`, immediately after teardown proof capture at `2026-12-26T05:04:32.5056515+07:00` (`2026-12-25T22:04:32.504Z`).
3. **Zero Post-Teardown Cluster Writes:** Neither `pbl4_web` nor `pbl4_web_test` data directories (`base/17236`, `base/17237`) show any file modifications since `2026-12-26T04:56:42+07:00`.
4. **JSON Sources Untouched:** `eeg_datasets.json` and `communities.json` match their exact baseline SHA-256 checksums (`F7DEBC6E...` and `681D1865...`).
5. **Non-Destructive Startup Verified:** [pg-daemon.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/pg-daemon.ts) checks for `PG_VERSION` before calling `pg.initialise()` and configures `persistent: true`, ensuring it will not re-initialize or overwrite the existing cluster.

---

## 1. Runtime Identification

### 1.1 PostgreSQL Binary Inventory & Version Compatibility

| Role | Executable | Full Path | Size (Bytes) | Version String | `PATH` Status |
| :--- | :--- | :--- | ---: | :--- | :--- |
| **Installed Client** | `pg_dump.exe` | `C:\Program Files\PostgreSQL\16\bin\pg_dump.exe` | `512,120` | `pg_dump (PostgreSQL) 16.16` | Not in `PATH` |
| **Installed Client** | `pg_restore.exe` | `C:\Program Files\PostgreSQL\16\bin\pg_restore.exe` | `290,424` | `pg_restore (PostgreSQL) 16.16` | Not in `PATH` |
| **Installed Client** | `psql.exe` | `C:\Program Files\PostgreSQL\16\bin\psql.exe` | `634,488` | `psql (PostgreSQL) 16.16` | Not in `PATH` |
| **Embedded Server** | `postgres.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\postgres.exe` | `8,672,256` | `postgres (PostgreSQL) 16.14` | Embedded only |
| **Embedded Control** | `pg_ctl.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe` | `124,928` | `pg_ctl (PostgreSQL) 16.14` | Embedded only |
| **Embedded Init** | `initdb.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\initdb.exe` | `228,352` | `initdb (PostgreSQL) 16.14` | Embedded only |
| **Embedded Client** | `pg_dump.exe` / `pg_restore.exe` / `psql.exe` | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\` | `N/A` | Missing from `@embedded-postgres/windows-x64` | Not bundled |

**Compatibility Verdict:** Both client tools (`16.16`) and embedded server (`16.14`) belong to PostgreSQL major release `16`, with client minor version `16.16 >= 16.14` server minor version. Consequently, `pg_dump.exe`, `pg_restore.exe`, and `psql.exe` are **fully compatible** for logical/custom-format dumps and restores against the embedded `16.14` server. Because `C:\Program Files\PostgreSQL\16\bin` is not currently on `PATH`, commands must invoke full executable paths or prepend that directory to `$env:PATH` in the current shell session.

### 1.2 Current Windows Service, Process & Port State

| Check | Command Executed (Read-Only) | Observed Result | Interpretation |
| :--- | :--- | :--- | :--- |
| **Windows Services** | `Get-Service *postgres*` | `0` services | No background PostgreSQL service installed/running |
| **OS Processes** | `Get-Process postgres` | `0` processes | No active `postgres.exe` daemon running |
| **TCP Listener** | `Get-NetTCPConnection -LocalPort 5432` | `0` connections/listeners | Port `5432` on `127.0.0.1` / `::1` is completely closed |
| **Cluster Control** | `pg_ctl.exe status -D D:\Antigravity\Neurolink_V1.1\server\data\db` | `pg_ctl: no server running` | Embedded cluster is stopped cleanly |

---

## 2. Data Directory Audit

### 2.1 Cluster Metadata & Clean Shutdown Proof

Cluster Root: `D:\Antigravity\Neurolink_V1.1\server\data\db`

| Cluster Artifact | Observed Value / State | Timestamp (`LastWriteTime`) | Verification Meaning |
| :--- | :--- | :--- | :--- |
| **`PG_VERSION`** | `16` (`3` bytes) | `2026-11-18T14:17:26+07:00` | Initialized PostgreSQL 16 cluster; skips `initdb` |
| **`postmaster.pid`** | **Absent** (`Test-Path` = `False`) | `N/A` | Confirms clean shutdown (no stale PID lock) |
| **`global\pg_control`** | Present (`8,192` bytes) | `2026-12-26T05:04:43.1048104+07:00` | Flushed 10.6s after `final_isolation_proof.json` (`05:04:32.505+07:00`) during `pg_ctl stop -m fast` |
| **`postmaster.opts`** | `postgres.exe "-D" "D:\Antigravity\Neurolink_V1.1\server\data\db" "-p" "5432"` (`162` bytes) | `2026-12-26T04:54:59+07:00` | Confirms last boot arguments (`port 5432`) |
| **`postgresql.conf`** | `max_connections = 100`, `timezone = 'Asia/Bangkok'`, `lc_messages = C`, `lc_* = 'English_United States.1252'`, `default_text_search_config = 'pg_catalog.english'` (`#port = 5432`, `#listen_addresses = 'localhost'` commented defaults; `-p 5432` passed via CLI) | `2026-11-18T14:17:26+07:00` | Standard non-secret cluster settings intact |
| **`postgresql.auto.conf`** | Header comments only (`90` bytes, no `ALTER SYSTEM` overrides) | `2026-11-18T14:17:26+07:00` | No runtime config mutations |

### 2.2 `base/` OID Subdirectory Audit (Zero Post-Teardown Mutations)

| OID Subdirectory | Role / Mapping | Directory `LastWriteTime` | Latest File & `LastWriteTime` | Audit Conclusion |
| :--- | :--- | :--- | :--- | :--- |
| **`base\1`** | `template1` (PG system template) | `2026-11-18T14:19:18.6622267+07:00` | `2841` (`2026-11-18T14:21:57.2090180+07:00`) | Untouched since cluster creation |
| **`base\4`** | `template0` (PG system template) | `2026-11-18T14:17:29.7133678+07:00` | `827` (`2026-11-18T14:17:29.7133678+07:00`) | Untouched since cluster creation |
| **`base\5`** | `postgres` (default maintenance DB) | `2026-12-26T05:03:57.6193597+07:00` | `pg_internal.init` (`2026-12-26T05:03:57.6173604+07:00`) | Reflects Phase 5D-A teardown session (~35s before `final_isolation_proof.json`) |
| **`base\17236`** | User DB (`pbl4_web` / `pbl4_web_test`) | `2026-12-26T04:56:21.0349790+07:00` | `2840` (`2026-12-26T04:56:42.3571915+07:00`) | Zero writes after `04:56:42+07:00` (before Phase 5D-A rehearsal) |
| **`base\17237`** | User DB (`pbl4_web` / `pbl4_web_test`) | `2026-12-26T04:56:21.4369672+07:00` | `2619` (`2026-12-26T04:56:42.3517746+07:00`) | Zero writes after `04:56:42+07:00` (before Phase 5D-A rehearsal) |
| *(No 3rd user OID)* | `pbl4_web_phase5d_staging` | *Absent* | *Dropped cleanly* | Confirms `pbl4_web_phase5d_staging` is gone as intended |

### 2.3 Why `pg-daemon.ts` Will NOT Re-Initialize or Overwrite the Cluster

Inspection of [pg-daemon.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/pg-daemon.ts) and [package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json) confirms built-in protection against accidental re-initialization:

1. **Persistence Enabled (`L13`):** `new EmbeddedPostgres({ databaseDir: dbDir, ..., port: 5432, persistent: true })` preserves `D:\Antigravity\Neurolink_V1.1\server\data\db` across stops and starts.
2. **`PG_VERSION` Guard (`L52–L56`):**
   - `const isInitialized = fs.existsSync(path.join(dbDir, 'PG_VERSION'));`
   - `if (!isInitialized) { await pg.initialise(); }`
   - Because `D:\Antigravity\Neurolink_V1.1\server\data\db\PG_VERSION` exists, `pg.initialise()` (`initdb.exe`) is skipped.
3. **Existing Database Guards (`L62–L67`):** `pg.createDatabase('pbl4_web')` and `pg.createDatabase('pbl4_web_test')` are wrapped in empty `try { ... } catch {}` blocks, so existing databases are left untouched if already present.

---

## 3. Database & Source File Status

### 3.1 Configured Databases & Recorded State

Redacted connection targets from `server/.env` (verified against [`.env.example`](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example), with credentials omitted):
- `DATABASE_URL` -> `host=localhost`, `port=5432`, `db=pbl4_web`, `query=?schema=public`
- `TEST_DATABASE_URL` -> `host=localhost`, `port=5432`, `db=pbl4_web_test`, `query=?schema=public`

| Target | Expected / Last Recorded State (`final_isolation_proof.json`) | On-Disk Cluster Evidence Since `2026-12-26T05:04:32+07:00` | Current Status |
| :--- | :--- | :--- | :--- |
| **`pbl4_web`** (Dev DB) | `8` migrations, `36` public tables (`eegDatasetTableExists: false`; `3` pre-existing Pre-5D-B orphan `datasetId` rows in `NeuralTrainingSample` per [PHASE5D_A_STAGING_REHEARSAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_STAGING_REHEARSAL_REPORT.md)) | Zero writes to `base/17236` & `base/17237` after `04:56:42+07:00`; `pg_control` flushed at `05:04:43+07:00` | **Untouched** *(live SQL re-confirmation pending approval to start PostgreSQL)* |
| **`pbl4_web_test`** (Test DB) | `9` migrations, `43` public tables, `0` `EegDataset`, `0` `Community` | Zero writes to `base/17236` & `base/17237` after `04:56:42+07:00`; `pg_control` flushed at `05:04:43+07:00` | **Untouched** *(live SQL re-confirmation pending approval to start PostgreSQL)* |
| **`pbl4_web_phase5d_staging`** | Intentionally dropped via `DROP DATABASE IF EXISTS "pbl4_web_phase5d_staging" WITH (FORCE)` (`stagingDbExists: false`) | Only `base/1`, `4`, `5`, `17236`, `17237` exist in `base/` | **Intentionally Dropped** *(clean Section 9/10 teardown — NOT a crash or data loss)* |

### 3.2 Active JSON State Files (Live SHA-256 Verification)

| State File | Baseline SHA-256 (`final_isolation_proof.json`) | Current Live SHA-256 | Size (Bytes) | `LastWriteTime` | Status |
| :--- | :--- | :--- | ---: | :--- | :--- |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | `4,976` | `2026-12-19T12:39:36.2543369+07:00` | **Identical / Untouched** |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | `4,064` | `2026-12-20T13:46:40.0780407+07:00` | **Identical / Untouched** |

---

## 4. Safe Startup & Shutdown Commands (NOT EXECUTED — Awaiting Approval)

> [!IMPORTANT]
> None of the commands below have been executed during this audit. Do not run them until explicit approval is granted for native backup/restore verification.

| Option | Purpose | Exact PowerShell Command | Behavior & Safety Notes |
| :--- | :--- | :--- | :--- |
| **Primary Startup (`db:start`)** | Start embedded PG daemon via npm script | `Set-Location D:\Antigravity\Neurolink_V1.1\server; npm.cmd run db:start` | Runs `tsx scripts/pg-daemon.ts` on `127.0.0.1:5432` with `persistent: true`; skips `initdb` (`PG_VERSION` guard); issues `createDatabase` probes for `pbl4_web` and `pbl4_web_test` (safely ignored in `catch`) |
| **Direct Startup (`pg_ctl.exe`)** | Stricter read-only cluster boot (Recommended for Audit) | `& "D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe" -D "D:\Antigravity\Neurolink_V1.1\server\data\db" -l "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_a_20261226\pg_native_rehearsal.log" -o "-p 5432" start` | Boots existing cluster directly on port `5432` **without** issuing any `CREATE DATABASE` statements at all |
| **Clean Shutdown (`pg_ctl.exe`)** | Stop embedded PG cleanly | `& "D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe" -D "D:\Antigravity\Neurolink_V1.1\server\data\db" stop -m fast` | Flushes `global\pg_control`, removes `postmaster.pid`, and closes `:5432` |

**Why `pg_ctl.exe start` is stricter than `npm.cmd run db:start`:** `pg_ctl.exe start` simply starts `postgres.exe` on `D:\Antigravity\Neurolink_V1.1\server\data\db` with `-p 5432` without connecting to `postgres` or attempting any `CREATE DATABASE` statements, making it a pure cluster-level boot.

---

## 5. Exact Next Steps for Native Backup Verification (Pending Explicit Approval)

Once explicit approval is granted, execute Steps A–E in sequence using `C:\Program Files\PostgreSQL\16\bin\{pg_dump.exe,pg_restore.exe,psql.exe}` and redacted environment variables (never logging secrets):

| Step | Action Scope | Target Database / Artifact | Required Verification & Exit Criteria |
| :--- | :--- | :--- | :--- |
| **Step A — Safe Boot & Baseline Check** | Start embedded PostgreSQL (`16.14`) and inspect existing DBs read-only via `psql.exe` (`16.16`) | `pbl4_web`, `pbl4_web_test` | Confirm `pbl4_web` = `8` migrations / `36` public tables; `pbl4_web_test` = `9` migrations / `43` public tables / `0` `EegDataset` / `0` `Community` |
| **Step B — Isolated Native Backup Source Prep** | Create `pbl4_web_phase5d_native_backup` (`ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`), deploy `9/9` migrations (`npx prisma migrate deploy`), seed (`npx tsx prisma/seed.ts`), import JSON via Phase 5B CLI (`--confirm-db pbl4_web_phase5d_native_backup`), and run [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) | `pbl4_web_phase5d_native_backup` | `9/9` migrations applied (`exit 0`); `43` tables; Phase 5B import (`exit 0`); reconciliation `passed: true`, `mismatches: []` |
| **Step C — Native `pg_dump.exe -Fc` & Archive Check** | Run `"C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" --format=custom --no-owner --no-privileges --file=...` against `pbl4_web_phase5d_native_backup`; compute SHA-256 & byte size; validate TOC with `pg_restore.exe --list` | Native `.dump` artifact in `server/storage/backups/` | `pg_dump.exe` exits `0`; SHA-256 & exact byte size recorded; `pg_restore.exe --list` exits `0` |
| **Step D — Isolated Restore & Parity Verification** | Create empty `pbl4_web_phase5d_native_restore` (`UTF8`/`C`), restore with `pg_restore.exe --exit-on-error --no-owner --no-privileges`, verify `43/43` tables, `9/9` `_prisma_migrations`, row counts, indexes, both immutable triggers (`trg_immutable_eeg_access_audit_log`, `trg_immutable_credit_transaction`), and run `reconcile-json-vs-pg.ts` | `pbl4_web_phase5d_native_restore` | `pg_restore.exe` exits `0`; `43/43` tables & `9/9` migrations match; both triggers reject `UPDATE`/`DELETE`; reconciliation `passed: true`, `mismatches: []` |
| **Step E — Clean Teardown & Gate Report Update** | Drop both temporary databases (`pbl4_web_phase5d_native_backup`, `pbl4_web_phase5d_native_restore`), re-verify `pbl4_web`, `pbl4_web_test`, and JSON SHA-256s untouched, stop PostgreSQL cleanly (`pg_ctl.exe stop -m fast`), and update [PHASE5D_A_NATIVE_BACKUP_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_NATIVE_BACKUP_VALIDATION.md) | Temporary DBs dropped; report updated | Both temporary DBs absent; `pbl4_web`/`pbl4_web_test`/JSON unchanged; `:5432` closed; native backup gate evidence complete |
