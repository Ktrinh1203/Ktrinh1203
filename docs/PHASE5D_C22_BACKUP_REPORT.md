# Phase 5D-C2.2 — Native PostgreSQL Backup Report

> **Gate Status:** **`APPROVED`**
>
> **Execution Scope & Operational Notes:** Phase 5D-C2.2 executed native pre-remediation backup capture (`pg_dump.exe -Fc`), TOC verification (`pg_restore.exe --list`), isolated restore validation, and lossless historical orphan archiving **only**. Zero mutations were applied to `pbl4_web`, `pbl4_web_test`, `server/storage/state/*.json`, `schema.prisma`, Prisma migrations, or application code. **Phase 5D-C2.3 remediation has NOT started and must NOT begin without explicit approval.** Operational transparency notes: (1) Windows `IsReadOnly=True` (`0o444`) is a filesystem guard and is **not** equivalent to cryptographic WORM immutability; (2) backup artifacts currently reside on a single local drive (`D:\`) pending an off-host copy for Disaster Recovery (DR).

**Document ID:** `NL-ARCH-P5DC22-BKP-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Backup Artifact Directory:** [phase5d_c2_2_20261226T041606Z](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z)  
**Companion Deliverables:**
- [PHASE5D_C22_RESTORE_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C22_RESTORE_VALIDATION.md)
- [PHASE5D_C22_ORPHAN_ARCHIVE_MANIFEST.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C22_ORPHAN_ARCHIVE_MANIFEST.md)
- [PHASE5D_C22_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C22_ROLLBACK_PLAN.md)
- [PHASE5D_C22_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C22_IMPLEMENTATION_REPORT.md)

---

## 1. Environment Identity & Source Database Baselines

### 1.1 PostgreSQL Server, Client Binaries & State Store Configuration

| Component | Verified Value / Full Path | Size / Metadata |
| :--- | :--- | :--- |
| **Embedded PG Server Version** | `PostgreSQL 16.14, compiled by Visual C++ build 1944, 64-bit` | Major version `16` (`TimeZone = Asia/Bangkok`, `UTF8`, `C`/`C`) |
| **Embedded Data Directory** | `D:\Antigravity\Neurolink_V1.1\server\data\db` | Existing cluster booted via `@embedded-postgres` `pg_ctl.exe` (no `initdb`) |
| **Embedded `pg_ctl.exe`** | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe` | `124,928 B` (`16.14`) |
| **Embedded `postgres.exe`** | `D:\Antigravity\Neurolink_V1.1\node_modules\@embedded-postgres\windows-x64\native\bin\postgres.exe` | `8,672,256 B` (`16.14`) |
| **Client `pg_dump.exe`** | `C:\Program Files\PostgreSQL\16\bin\pg_dump.exe` | `512,120 B` (`16.16`) |
| **Client `pg_restore.exe`** | `C:\Program Files\PostgreSQL\16\bin\pg_restore.exe` | `290,424 B` (`16.16`) |
| **Client `psql.exe`** | `C:\Program Files\PostgreSQL\16\bin\psql.exe` | `634,488 B` (`16.16`) |
| **`STATE_STORE_BACKEND` Default** | `'json'` | Defined in [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L28) |

### 1.2 Source Database & JSON State Baselines

| Asset / Database | Verified Pre-Backup & Post-Backup State | Checksum / Detail |
| :--- | :--- | :--- |
| **`pbl4_web`** | `8` `_prisma_migrations`, `36` `public` tables, `15` `NeuralTrainingSample` rows | `109` indexes, `105` constraints, `1` trigger, `1` user function ([source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json)) |
| **`pbl4_web_test`** | `9` `_prisma_migrations`, `43` `public` tables, `0` `EegDataset` rows, `0` `Community` rows | Unmodified baseline (`0` writes) |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976 B` (unchanged) | SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064 B` (unchanged) | SHA-256 `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` |

---

## 2. Native Backup Execution (`pg_dump.exe -Fc`)

### 2.1 Exact Command & Exit Status

Authentication was supplied strictly through an out-of-band session environment variable (never passed on the command line or persisted to disk).

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" `
  -Fc `
  -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web `
  -f "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump"
```

| Metric | Verified Value |
| :--- | :--- |
| **Exit Code** | `0` |
| **Backup File Path** | `D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump` |
| **Backup Timestamp (UTC)** | `2026-12-26T04:16:10.878613+00:00` (`2026-12-26 11:16:10` UTC+7 in TOC header) |
| **File Size** | `294,876 B` |
| **SHA-256 (Uppercase)** | `1B92BB004FA9175B2F770D927522373AA4B2D6323C4B25E195E6B0CE07CCC57A` |
| **SHA-256 (Lowercase)** | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` |
| **Archive Format / Compression** | `CUSTOM` (`Dump Version: 1.15-0`, `Compression: gzip`, `Integer: 4 bytes`, `Offset: 8 bytes`) |
| **Windows Read-Only Attribute** | `IsReadOnly=True` (`0o444` applied post-write; note: filesystem guard only, not cryptographic WORM immutability) |

---

## 3. Backup Catalog Verification (`pg_restore.exe --list`)

### 3.1 Exact Command & Header Metadata

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" --list `
  "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump" `
  | Out-File -Encoding utf8 "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pg_restore_list.txt"
```

- **Exit Code:** `0` (`0` stderr errors/warnings)
- **Output Artifact:** [pg_restore_list.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_restore_list.txt) (`20,000 B`, SHA-256 `8b873fa5d4afadc419890a1dfdd5e45383428cfd7b2dabee861d2cafe55faa16`)
- **Line Count:** `287` total lines (`15` `;` header comment lines + `272` selected non-comment TOC entry lines; header records `dbname: pbl4_web`, `TOC Entries: 276`, `Dumped from database version: 16.14`, `Dumped by pg_dump version: 16.16`)

### 3.2 Selected TOC Entry Breakdown (`272` Entries)

| TOC Object Type | Selected Entry Count | Notes |
| :--- | ---: | :--- |
| `TYPE` | `25` | All 25 PostgreSQL enum types in `public` |
| `FUNCTION` | `1` | `public.enforce_immutable_credit_transaction()` |
| `TABLE` | `36` | All 35 application tables + `_prisma_migrations` |
| `TABLE DATA` | `36` | Complete data payloads for all 36 tables |
| `CONSTRAINT` | `36` | Primary key and unique constraints |
| `INDEX` | `73` | Secondary btree indexes across all tables |
| `TRIGGER` | `1` | `trg_immutable_credit_transaction` on `CreditTransaction` |
| `FK CONSTRAINT` | `64` | Referential integrity foreign keys |
| **Total Selected TOC Entries** | **`272`** | Matches `287 - 15 = 272` non-comment lines in `pg_restore_list.txt` |

---

## 4. Operational Limitations & Security Disclosures

1. **Filesystem Read-Only vs. Cryptographic WORM:** `IsReadOnly=True` on `pbl4_web_full.dump` prevents accidental modification by normal unprivileged writes, but **does not provide cryptographic WORM immutability**. Any local administrator or privileged process can clear the Windows `ReadOnly` attribute. Integrity verification relies on the recorded SHA-256 digest (`1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a`).
2. **Single Local Drive Storage:** All Phase 5D-C2.2 backup and archive files currently reside on a single local drive (`D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\`). Copying the verified directory and `SHA256SUMS.txt` to off-host/offline storage is recommended for full Disaster Recovery (DR).
3. **Phase 5D-C2.3 Boundary:** This report certifies backup capture and readability only. **Do NOT begin Phase 5D-C2.3** without explicit human authorization.

---

## 5. Final Gate

**Final Status:** **`APPROVED`**
