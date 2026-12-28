# Phase 5D-C2.2 — Isolated Restore Validation Report

> **Gate Status:** **`APPROVED`**
>
> **Isolation & Operational Notes:** Full restore validation ran strictly against a disposable database (`pbl4_web_phase5dc22_restore_check`) that was cleanly dropped immediately after verification (`remainingUserDbs: ["pbl4_web", "pbl4_web_test"]`). Both `pbl4_web` and `pbl4_web_test` experienced **zero** mutations. **Do NOT begin Phase 5D-C2.3.** Operational notes: Windows `IsReadOnly=True` is not cryptographic WORM immutability, and backup artifacts currently reside on a single local drive pending an off-host DR copy.

**Document ID:** `NL-ARCH-P5DC22-RES-001`  
**Source Dump:** [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) (`294,876 B`, SHA-256 `1B92BB004FA9175B2F770D927522373AA4B2D6323C4B25E195E6B0CE07CCC57A`)  
**Machine Validation Report:** [restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json)  
**Source & Restored Catalogs:** [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json) | [restore_check_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_check_catalog.json)

---

## 1. Restore Environment & Execution

### 1.1 Disposable Target Database Specification

| Parameter | Verified Value |
| :--- | :--- |
| **Target Database** | `pbl4_web_phase5dc22_restore_check` |
| **Creation SQL** | `CREATE DATABASE "pbl4_web_phase5dc22_restore_check" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;` |
| **Encoding / Collation / Ctype** | `UTF8` / `C` / `C` |
| **PostgreSQL Server** | `16.14` (`D:\Antigravity\Neurolink_V1.1\server\data\db`) |
| **Restore Binary** | `C:\Program Files\PostgreSQL\16\bin\pg_restore.exe` (`16.16`, `290,424 B`) |
| **Validation Timestamp (UTC)** | `2026-12-26T04:16:15.445985+00:00` |

### 1.2 `pg_restore.exe` Command & Log Verification

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
  -h 127.0.0.1 -p 5432 -U postgres -d pbl4_web_phase5dc22_restore_check `
  --exit-on-error --verbose `
  "D:\Antigravity\Neurolink_V1.1\server\storage\backups\phase5d_c2_2_20261226T041606Z\pbl4_web_full.dump"
```

| Metric | Verified Result |
| :--- | :--- |
| **Exit Code** | `0` |
| **Verbose Log File** | [pg_restore_verbose.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_restore_verbose.log) (`19,280 B`, SHA-256 `3c4de0309e7fb155c8d897e9380e18523b8f0ba7027970a2a2e73aba5b90e768`) |
| **Verbose Log Line Count** | `273` lines (`1` connection line + `272` restored object/data lines) |
| **Errors / Fatal Messages** | `0` |
| **`overallPassed`** | `true` |

---

## 2. Full 36/36 Table Row-Count Comparison (`source == restored`, `0` Diffs)

All `36` public tables from `pbl4_web` (`source_pbl4_web_catalog.json`) matched `pbl4_web_phase5dc22_restore_check` (`restore_check_catalog.json`) with **`tableDiffCount = 0`**:

| # | Table Name (`public`) | Source Rows (`pbl4_web`) | Restored Rows (`pbl4_web_phase5dc22_restore_check`) | Match |
| ---: | :--- | ---: | ---: | :--- |
| 1 | `Comment` | `3` | `3` | `true` |
| 2 | `ConsultationReply` | `2` | `2` | `true` |
| 3 | `ConsultationTicket` | `4` | `4` | `true` |
| 4 | `Contribution` | `2` | `2` | `true` |
| 5 | `ContributionReview` | `2` | `2` | `true` |
| 6 | `Conversation` | `4` | `4` | `true` |
| 7 | `ConversationParticipant` | `8` | `8` | `true` |
| 8 | `CreditTransaction` | `32` | `32` | `true` |
| 9 | `CreditWallet` | `7` | `7` | `true` |
| 10 | `DataBankListing` | `5` | `5` | `true` |
| 11 | `DataBankPurchase` | `1` | `1` | `true` |
| 12 | `DeviceAlert` | `2` | `2` | `true` |
| 13 | `DeviceRecordingSession` | `2` | `2` | `true` |
| 14 | `DeviceTelemetryLog` | `26` | `26` | `true` |
| 15 | `Follow` | `7` | `7` | `true` |
| 16 | `HardwareDevice` | `2` | `2` | `true` |
| 17 | `HealthCheckIn` | `9` | `9` | `true` |
| 18 | `Message` | `3` | `3` | `true` |
| 19 | `NeuralTrainingSample` | `15` | `15` | `true` |
| 20 | `Notification` | `21` | `21` | `true` |
| 21 | `PaymentOrder` | `46` | `46` | `true` |
| 22 | `PayoutRequest` | `0` | `0` | `true` |
| 23 | `Post` | `4` | `4` | `true` |
| 24 | `PostLike` | `9` | `9` | `true` |
| 25 | `PostMedia` | `0` | `0` | `true` |
| 26 | `ProfessionalProfile` | `5` | `5` | `true` |
| 27 | `Report` | `0` | `0` | `true` |
| 28 | `RewardCatalog` | `5` | `5` | `true` |
| 29 | `RewardRedemption` | `0` | `0` | `true` |
| 30 | `Session` | `63` | `63` | `true` |
| 31 | `User` | `7` | `7` | `true` |
| 32 | `VerificationAuditLog` | `10` | `10` | `true` |
| 33 | `VerificationDocument` | `5` | `5` | `true` |
| 34 | `VerificationRequest` | `5` | `5` | `true` |
| 35 | `WorkingPlanBlock` | `6` | `6` | `true` |
| 36 | `_prisma_migrations` | `8` | `8` | `true` |

---

## 3. Schema Objects, Trigger Enforcement & Historical Orphan Parity

### 3.1 Catalog Parity Checks (`0` Diffs)

| Catalog Dimension | Source (`pbl4_web`) | Restored (`pbl4_web_phase5dc22_restore_check`) | Diffs | Verdict |
| :--- | ---: | ---: | ---: | :--- |
| **`pg_tables` (`public`)** | `36` | `36` | `0` | **PASS** |
| **`pg_indexes`** | `109` | `109` | `0` (`indexDiffs: []`) | **PASS** |
| **`pg_constraint`** | `105` | `105` | `0` (`constraintDiffs: []`) | **PASS** |
| **Non-internal Triggers** | `1` | `1` (`trg_immutable_credit_transaction`) | `0` (`triggerDiffs: []`) | **PASS** |
| **User `pg_proc` Functions** | `1` | `1` (`enforce_immutable_credit_transaction()`) | `0` (`functionDiffs: []`) | **PASS** |
| **`_prisma_migrations`** | `8` | `8` | `0` (`migrationDiffs: []`) | **PASS** |

### 3.2 Live Ledger Immutability Trigger Verification

Inside `pbl4_web_phase5dc22_restore_check`, `trg_immutable_credit_transaction` (`BEFORE DELETE OR UPDATE ON "CreditTransaction" FOR EACH ROW EXECUTE FUNCTION enforce_immutable_credit_transaction()`) was live-tested inside a rolled-back transaction (`BEGIN; ... ROLLBACK;`):

| Operation Tested (Inside Rolled-Back TX) | Expected Behavior | Observed Behavior |
| :--- | :--- | :--- |
| `UPDATE "CreditTransaction"` (mutating financial/cryptographic field) | Reject with exception | Raised `IMMUTABLE_LEDGER_VIOLATION` (`enforce_immutable_credit_transaction()`) |
| `DELETE FROM "CreditTransaction"` | Reject with exception | Raised `IMMUTABLE_LEDGER_VIOLATION` (`enforce_immutable_credit_transaction()`) |

### 3.3 Historical Orphan 3-Row × 23-Column Byte-for-Byte Parity

| Check | Value | Verdict |
| :--- | :--- | :--- |
| **`orphanRowsCompared`** | `3` | **PASS** |
| **`orphanColumnsPerRow`** | `23` | **PASS** |
| **`orphanDiffs`** | `[]` (`0` differences across all 3 rows × 23 columns) | **PASS** |
| **Combined `row_to_json(s)::text` `\|`-Joined SHA-256** | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` | **EXACT MATCH** |

---

## 4. Disposable Database Teardown

```sql
DROP DATABASE "pbl4_web_phase5dc22_restore_check";
```

- **Exit Code:** `0`
- **Remaining Non-Template User Databases:** `["pbl4_web", "pbl4_web_test"]` (plus standard `postgres` maintenance DB).
- **Backup Security & DR Reminder:** `IsReadOnly=True` on disk is not cryptographic WORM immutability, and `pbl4_web_full.dump` resides on a single local drive pending an off-host DR copy. **Do NOT begin Phase 5D-C2.3.**

---

## 5. Final Gate

**Final Status:** **`APPROVED`**
