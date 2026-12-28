# Phase 5D-D Foreign Key, Constraint & Referential Integrity Readiness (Scopes C & D)

- **Phase:** `5D-D` (Pre-Cutover Deep Audit & Readiness Assessment)
- **Audit Date:** `2026-12-26`
- **Audit Mode:** `STRICTLY READ-ONLY` (PostgreSQL `pbl4_web` / `pbl4_web_test` stopped; zero SQL executed; zero source/schema/migration files modified)
- **Scopes Covered:** Scope C (Referential Integrity, Cascade-vs-Trigger Deadlocks, Audit Destruction, `User` Deletion Behavior) & Scope D (Deferred FK Readiness, Partial Unique Indexes, `CHECK` Constraints, Missing/Redundant Indexes, Staged `NOT VALID` Rollout Proposal)
- **Final Gate Decision:** **`NOT READY`**

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `NOT READY`**

Static inspection of [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) (1,279 lines, 42 models, 33 enums) and all 9 SQL migrations establishes **7 canonical findings** across Scopes C & D (**2 `HIGH`**, **2 `MEDIUM`**, **2 `LOW`**, **1 `INFORMATIONAL`**):

- **`F-005` (`HIGH`):** `CreditTransaction` cascade-vs-immutable-trigger deadlock (`User` / `CreditWallet` `ON DELETE CASCADE` collides with `trg_immutable_credit_transaction` raising `IMMUTABLE_LEDGER_VIOLATION`), plus `ON DELETE SET NULL` on `actorId`, `contributionId`, `redemptionId` silently nulling financial provenance without tripping the trigger.
- **`F-006` (`HIGH`):** Silent `ON DELETE CASCADE` audit and clinical review destruction on `VerificationAuditLog` (`requestId`, `actorId`), `ContributionReview` (`reviewerId`), and `ConsultationReply` (`responderId`) — zero immutability triggers exist on these tables.
- **`F-012` (`MEDIUM`):** Missing FKs and missing indexes on `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, `HealthCheckIn.neuralSampleId` (orphan count **`UNKNOWN (PG stopped; absent from static catalog)`**), missing `DeviceRecordingSession.datasetId` column, and unindexed `ConsultationTicket.neuralSampleId` / `acceptedReplyId`.
- **`F-023` (`MEDIUM`):** Missing DB-level `CHECK` constraints on bounded domain tables (`ContributionReview` 1..5 scores, `HealthCheckIn` scores/hours, `RewardCatalog.creditCost > 0`, `ConsultationTicket.bountyCredits >= 0`, `CreditTransaction.amount <> 0`).
- **`F-026` (`LOW`):** Redundant index on `CreditWallet.userId` (`@unique` + `@@index`) and unindexed nullable FK columns across verification, moderation, rewards, and EEG audit/consent tables.
- **`F-027` (`LOW`):** Lock-heavy bare `ALTER TABLE ... ADD CONSTRAINT` migration risk unless staged with `NOT VALID` -> `VALIDATE CONSTRAINT` and `CREATE INDEX CONCURRENTLY`.
- **`F-030` (`INFORMATIONAL`):** Intentional external/legacy string refs (`referenceId`, `providerTxId`, `legacyEntryId`) and C2.3 neutralization of 3 `NeuralTrainingSample` target orphans.

---

## 2. Schema & 9-Migration Inventory [Verified Fact]

| Migration # | Directory | PKs | FKs | `CHECK` Constraints | Explicit Indexes | `TIMESTAMP(3)` | `TIMESTAMPTZ` | Triggers |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `1` | `20261024121859_init` | `13` | `25` | `0` | `26` | `27` | `0` | `0` |
| `2` | `20261024121944_add_check_constraints` | `0` | `0` | `2` (`follow_no_self_follow`, `user_username_format`) | `0` | `0` | `0` | `0` |
| `3` | `20261028074712_add_verification_system` | `3` | `6` | `0` | `5` | `5` | `0` | `0` |
| `4` | `20261031132027_add_contribution_and_rewards_module` | `6` | `13` | `0` | `14` | `12` | `0` | `0` |
| `5` | `20261117000000_unified_qeeg_neural_db_and_startup_pillars` | `7` | `12` | `0` | `14` | `11` | `0` | `0` |
| `6` | `20261118000000_add_user_cover_url` | `0` | `0` | `0` | `0` | `0` | `0` | `0` |
| `7` | `20261118100000_fintech_ledger_and_payments` | `2` | `3` | `3` (`credit_wallet_non_negative_buckets`, `payment_order_positive_amounts`, `payout_request_positive_amounts`) | `7` | `7` | `0` | `1` (`trg_immutable_credit_transaction`) |
| `8` | `20261119000000_hardware_devices_and_telemetry` | `4` | `5` | `0` | `7` | `8` | `0` | `0` |
| `9` | `20261225183000_add_eeg_governance_and_communities` | `7` | `14` | `8` (`eeg_dataset_positive_dimensions` .. `community_non_negative_counts`) | `24` (`22` Prisma + `2` partial unique) | `23` | `0` | `1` (`trg_immutable_eeg_access_audit_log`) |
| **Total** | **9 migrations (`provider = "postgresql"`)** | **`42`** | **`78`** | **`13`** | **`97`** | **`93`** | **`0`** | **`2`** |

---

## 3. Referential Integrity & Relationship Readiness Matrix [Verified Fact]

| Child Table | Column (Schema Line) | Parent Target | Nullable | DB FK Status | Index Status | Static Row / Orphan Count (`pbl4_web`) | Expected Referential Action | Risk & Finding ID |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| `EegDataset` | `ownerId` (`L1102-L1103`) | `User.id` | No | Defined (`RESTRICT`) | `@@index([ownerId, createdAt])` | Absent on `pbl4_web`; `3` JSON (`0` quarantined in staging) | `ON DELETE RESTRICT` | Safe (`F-003` migration needed) |
| `EegConsentGrant` | `datasetId`, `ownerId`, `granteeUserId`, `policyVersionId`, `revokedByUserId` (`L1158-L1178`) | `EegDataset`, `User`, `ConsentPolicyVersion` | `granteeUserId`, `revokedByUserId` Yes | Defined (`RESTRICT` x4, `SET NULL` on `revokedByUserId`) | `datasetId+status`, `granteeUserId+status`, `ownerId`, + 2 partial unique; `policyVersionId`/`revokedByUserId` unindexed | Absent on `pbl4_web`; `4` JSON grants | `RESTRICT` / `SET NULL` | `F-026` (minor unindexed FKs) |
| `EegAccessAuditLog` | `datasetId`, `actorUserId`, `targetUserId`, `consentGrantId` (`L1191-L1203`) | `EegDataset`, `User`, `EegConsentGrant` | `targetUserId`, `consentGrantId` Yes | Defined (`RESTRICT` x4) + trigger | `datasetId+occurredAt`, `actorUserId+occurredAt`; `targetUserId`/`consentGrantId` unindexed | Absent on `pbl4_web`; `4` JSON entries | `ON DELETE RESTRICT` + append-only trigger | Safe (`RESTRICT` prevents trigger deadlock); `F-026` |
| `EegRawArtifact` | `datasetId`, `uploadedById` (`L1216-L1220`) | `EegDataset`, `User` | No | Defined (`RESTRICT` x2) | `datasetId+createdAt`, `sha256Checksum`; `uploadedById` unindexed | `0` rows | `ON DELETE RESTRICT` | `F-026` |
| `CommunityMember` | `communityId`, `userId` (`L1267-L1270`) | `Community`, `User` | No | Defined (`CASCADE` x2) | `@@unique([communityId, userId])`, `@@index([userId])` | Absent on `pbl4_web`; `6` JSON (`0` quarantined in staging) | `ON DELETE CASCADE` | Safe |
| `NeuralTrainingSample` | `datasetId` (`L846`) | `EegDataset.id` | Yes | **MISSING FK** | **UNINDEXED** | `15` total: `4` valid (`rec-01..03`), `11` `NULL`, **`0` target orphans** (post-C2.3) | `ON DELETE SET NULL` (or `RESTRICT` once linked) | `F-012`, `F-027`, `F-030` |
| `DataBankListing` | `datasetId` (`L882`) | `EegDataset.id` | Yes | **MISSING FK** | **UNINDEXED** | `5` total: `3` valid (`rec-01..03`), `2` `NULL`, `0` orphans | `ON DELETE SET NULL` / `RESTRICT` | `F-012`, `F-027` |
| `ConsultationTicket` | `datasetId` (`L923`) | `EegDataset.id` | Yes | **MISSING FK** | **UNINDEXED** | `4` total: `3` valid (`rec-01..03`), `1` `NULL`, `0` orphans | `ON DELETE SET NULL` | `F-012`, `F-027` |
| `ConsultationTicket` | `neuralSampleId` (`L924-L925`) | `NeuralTrainingSample.id` | Yes | Defined (`SET NULL`) | **UNINDEXED** | `4` rows | `ON DELETE SET NULL` | `F-012` (table scan on parent delete) |
| `ConsultationTicket` | `acceptedReplyId` (`L932`) | `ConsultationReply.id` | Yes | **MISSING FK** | **UNINDEXED** | `4` rows | `ON DELETE SET NULL` + composite `(id, ticketId)` check | `F-012` |
| `DeviceRecordingSession` | *(missing `datasetId`)* (`L1075-L1094`, `L1133`) | `EegDataset.id` | N/A | **MISSING COLUMN & FK** | None | `2` rows | Add nullable `datasetId` + index + `SET NULL` FK | `F-012` |
| `HealthCheckIn` | `neuralSampleId` (`L965`) | `NeuralTrainingSample.id` | Yes | **MISSING FK** | **UNINDEXED** | `9` total rows; orphan count: **`UNKNOWN (PG stopped; absent from static catalog)`** | `ON DELETE SET NULL` | `F-012` |
| `CreditTransaction` | `walletId`, `actorId`, `contributionId`, `redemptionId` (`L724-L741`) | `CreditWallet`, `User`, `Contribution`, `RewardRedemption` | `actorId`, `contributionId`, `redemptionId` Yes | Defined (`CASCADE` on `walletId`, `SET NULL` x3) + trigger | `walletId+createdAt`; `actorId`/`contributionId`/`redemptionId` unindexed | Existing ledger rows | `ON DELETE RESTRICT` on `walletId` & provenance FKs | `F-005` (**Deadlock + provenance nulling**), `F-026` |
| `VerificationAuditLog` | `requestId`, `actorId` (`L444-L448`) | `VerificationRequest`, `User` | No | Defined (`CASCADE` x2), **NO trigger** | `requestId+createdAt`, `actorId` | Existing verification logs | `ON DELETE RESTRICT` + immutability trigger | `F-006` (**Silent audit destruction**) |
| `ContributionReview` | `reviewerId` (`L676`) | `User.id` | No | Defined (`CASCADE`), **NO trigger** | `contributionId`, `reviewerId` | Existing review rows | `ON DELETE RESTRICT` | `F-006` (**Silent review destruction**) |
| `ConsultationReply` | `responderId` (`L948`) | `User.id` | No | Defined (`CASCADE`), **NO trigger** | `ticketId+createdAt`, `responderId` | Existing reply rows | `ON DELETE RESTRICT` | `F-006` (**Silent reply destruction**) |
| `CreditTransaction` / `PaymentOrder` / `EegAccessAuditLog` | `referenceId` (`L729`), `providerTxId` (`L757`), `legacyEntryId` (`L1190`) | External / Legacy IDs | Yes | Intentional non-FK strings | `referenceId` unindexed; others `@unique` | N/A | Keep as string identifiers | `F-030` |

---

## 4. Cascade-vs-Immutable-Trigger Deadlock & Audit Destruction Diagram [Verified Fact]

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    UserDel["DELETE FROM User"] -->|"ON DELETE CASCADE"| WalletDel["CreditWallet deleted"]
    WalletDel -->|"ON DELETE CASCADE"| LedgerDel["CreditTransaction DELETE fired"]
    LedgerDel -->|"BEFORE DELETE trigger"| LedgerErr["FAILS: IMMUTABLE_LEDGER_VIOLATION (F-005)"]
    UserDel -->|"ON DELETE SET NULL"| Provenance["CreditTransaction.actorId = NULL (F-005)"]
    UserDel -->|"ON DELETE CASCADE (no trigger)"| AuditGone["VerificationAuditLog / ContributionReview / ConsultationReply DESTROYED (F-006)"]
    UserDel -->|"ON DELETE RESTRICT"| EegSafe["EegDataset / EegConsentGrant / EegAccessAuditLog BLOCKED cleanly before trigger"]
```

---

## 5. `User` Deletion Behavior Matrix [Verified Fact]

No `prisma.user.delete` HTTP route exists in `server/src/` (only `server/prisma/seed.ts:85`). At the PostgreSQL constraint layer, deleting a `User` produces four conflicting behaviors:

1. **Clean Block (`ON DELETE RESTRICT`):** Blocked if the user owns or acts in `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, or `EegRawArtifact` (once migration #9 is applied).
2. **Trigger Deadlock (`ON DELETE CASCADE` -> `BEFORE DELETE` Trigger):** Fails with `IMMUTABLE_LEDGER_VIOLATION` if the user has any `CreditTransaction` via `CreditWallet`, forcing `seed.ts:66` to `TRUNCATE ... CASCADE` (`F-005`).
3. **Silent Provenance Loss (`ON DELETE SET NULL`):** Nullifies `CreditTransaction.actorId` without tripping `trg_immutable_credit_transaction` (`F-005`).
4. **Silent Compliance/Clinical Destruction (`ON DELETE CASCADE` without trigger):** Destroys `VerificationAuditLog.actorId`, `ContributionReview.reviewerId`, and `ConsultationReply.responderId` across other users' workflows (`F-006`).

---

## 6. Partial Unique Indexes, `CHECK` Constraints & Index Hygiene [Verified Fact]

### 6.1 Partial Unique Indexes (`20261225183000_add_eeg_governance_and_communities/migration.sql:287-293`)
- `uq_eeg_consent_active_grant`: `ON "EegConsentGrant" ("datasetId", "granteeUserId", "scope") WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NOT NULL`
- `uq_eeg_consent_active_broad_scope`: `ON "EegConsentGrant" ("datasetId", "scope") WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NULL`

### 6.2 Existing vs. Missing `CHECK` Constraints
- **Existing (13):** `follow_no_self_follow`, `user_username_format` (mig #2); `credit_wallet_non_negative_buckets`, `payment_order_positive_amounts`, `payout_request_positive_amounts` (mig #7); `eeg_dataset_positive_dimensions`, `consent_policy_version_integrity`, `eeg_consent_no_self_grant`, `eeg_consent_grantee_required_for_named_scopes`, `eeg_consent_revoked_consistency`, `eeg_consent_expiry_after_grant`, `eeg_raw_artifact_positive_dimensions`, `community_non_negative_counts` (mig #9).
- **Missing (`F-023`):** `ContributionReview` (`scoreAccuracy`, `scoreClarity`, `scoreCompleteness`, `scoreImpact` between 1 and 5; `scoreOverall`), `HealthCheckIn` (`focusScore`, `stressLevel`, `sleepHours`), `RewardCatalog` (`creditCost > 0`), `ConsultationTicket` (`bountyCredits >= 0`), `CreditTransaction` (`amount <> 0`).

### 6.3 Staged `NOT VALID` -> `VALIDATE CONSTRAINT` Rollout Pattern (**PROPOSAL ONLY — NOT EXECUTED**)

> [!IMPORTANT]
> The SQL below is a **PROPOSAL ONLY — NOT EXECUTED** for a post-migration-#9 Phase 5D hardening release (`F-012`, `F-027`). It avoids `SHARE ROW EXCLUSIVE` / `ACCESS EXCLUSIVE` full-table validation locks during live writes.

```sql
-- PROPOSAL ONLY — NOT EXECUTED
-- Prerequisite: migration #9 applied, JSON datasets backfilled into "EegDataset",
-- and HealthCheckIn.neuralSampleId orphan check run first.

-- Step 1: Online index creation (outside transaction block)
CREATE INDEX CONCURRENTLY IF NOT EXISTS "NeuralTrainingSample_datasetId_idx" ON "NeuralTrainingSample"("datasetId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "DataBankListing_datasetId_idx" ON "DataBankListing"("datasetId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "ConsultationTicket_datasetId_idx" ON "ConsultationTicket"("datasetId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "ConsultationTicket_neuralSampleId_idx" ON "ConsultationTicket"("neuralSampleId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "HealthCheckIn_neuralSampleId_idx" ON "HealthCheckIn"("neuralSampleId");

-- Step 2: Add FK constraints NOT VALID (metadata lock only, instant)
ALTER TABLE "NeuralTrainingSample"
  ADD CONSTRAINT "NeuralTrainingSample_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id") ON DELETE SET NULL NOT VALID;

ALTER TABLE "DataBankListing"
  ADD CONSTRAINT "DataBankListing_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id") ON DELETE SET NULL NOT VALID;

ALTER TABLE "ConsultationTicket"
  ADD CONSTRAINT "ConsultationTicket_datasetId_fkey"
  FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id") ON DELETE SET NULL NOT VALID;

ALTER TABLE "HealthCheckIn"
  ADD CONSTRAINT "HealthCheckIn_neuralSampleId_fkey"
  FOREIGN KEY ("neuralSampleId") REFERENCES "NeuralTrainingSample"("id") ON DELETE SET NULL NOT VALID;

-- Step 3: Validate without blocking concurrent reads/writes
ALTER TABLE "NeuralTrainingSample" VALIDATE CONSTRAINT "NeuralTrainingSample_datasetId_fkey";
ALTER TABLE "DataBankListing" VALIDATE CONSTRAINT "DataBankListing_datasetId_fkey";
ALTER TABLE "ConsultationTicket" VALIDATE CONSTRAINT "ConsultationTicket_datasetId_fkey";
ALTER TABLE "HealthCheckIn" VALIDATE CONSTRAINT "HealthCheckIn_neuralSampleId_fkey";
```

---

## 7. Canonical Finding Register (Scopes C & D)

### `F-005` (`HIGH`) — `CreditTransaction` Cascade-vs-Trigger Deadlock & `SET NULL` Provenance Gap
- **File path:** [20261118100000_fintech_ledger_and_payments/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L166-L192), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L699), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L724)
- **Function/model/route/SQL object:** `trg_immutable_credit_transaction`, `CreditWallet.userId`, `CreditTransaction.walletId`, `actorId`, `contributionId`, `redemptionId`
- **Line numbers:** `migration #7:L166-L192`; `schema.prisma:L699,L724,L735,L739,L741`
- **Actual observed behavior:** `CreditWallet.userId` and `CreditTransaction.walletId` both specify `ON DELETE CASCADE`, which fires `trg_immutable_credit_transaction` (`BEFORE DELETE`) and aborts with `IMMUTABLE_LEDGER_VIOLATION`. Meanwhile `actorId`/`contributionId`/`redemptionId` specify `ON DELETE SET NULL`, silently erasing provenance without tripping the `UPDATE` trigger guard.
- **Risk classification:** `HIGH`
- **Recommended remediation:** Change `CreditWallet.userId` and `CreditTransaction` FKs to `ON DELETE RESTRICT` (implementing soft-delete/anonymization for users) and add `actorId`, `contributionId`, `redemptionId` to the immutable trigger `UPDATE` guard.

### `F-006` (`HIGH`) — Silent `ON DELETE CASCADE` Audit & Review Destruction
- **File path:** [20261028074712_add_verification_system/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261028074712_add_verification_system/migration.sql#L94-L97), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L445)
- **Function/model/route/SQL object:** `VerificationAuditLog` (`requestId`, `actorId`), `ContributionReview.reviewerId`, `ConsultationReply.responderId`
- **Line numbers:** `schema.prisma:L445,L447,L676,L948`; `migration #3:L94,L97`
- **Actual observed behavior:** Deleting a reviewer/admin `User` or `VerificationRequest` silently cascade-deletes immutable compliance audit logs (`VerificationAuditLog`) and clinical/peer review records (`ContributionReview`, `ConsultationReply`) because zero immutability triggers exist on those tables.
- **Risk classification:** `HIGH`
- **Recommended remediation:** Convert these FKs to `ON DELETE RESTRICT` and add an append-only `BEFORE UPDATE OR DELETE` trigger on `VerificationAuditLog`.

### `F-012` (`MEDIUM`) — Missing FKs, Missing Columns & Unindexed Soft References
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L846)
- **Function/model/route/SQL object:** `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, `ConsultationTicket.neuralSampleId`, `ConsultationTicket.acceptedReplyId`, `HealthCheckIn.neuralSampleId`, `DeviceRecordingSession`
- **Line numbers:** `schema.prisma:L846,L882,L923,L924,L932,L965,L1075-L1094,L1133`
- **Actual observed behavior:** `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, `HealthCheckIn.neuralSampleId`, and `ConsultationTicket.acceptedReplyId` lack both `@relation` FKs and indexes; `DeviceRecordingSession` lacks a `datasetId` column altogether; `ConsultationTicket.neuralSampleId` has an `ON DELETE SET NULL` FK without an index. `HealthCheckIn.neuralSampleId` orphan count is **`UNKNOWN (PG stopped; absent from static catalog)`**.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** After migration #9 and JSON backfill, inspect `HealthCheckIn.neuralSampleId` in live PG, add `DeviceRecordingSession.datasetId`, create concurrent indexes, and roll out FKs via `NOT VALID` -> `VALIDATE CONSTRAINT`.

### `F-023` (`MEDIUM`) — Missing `CHECK` Constraints on Bounded Clinical/Reward Columns
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L671)
- **Function/model/route/SQL object:** `ContributionReview`, `HealthCheckIn`, `RewardCatalog`, `ConsultationTicket`, `CreditTransaction`
- **Line numbers:** `schema.prisma:L671-L695,L721-L745,L917-L942,L961-L977`
- **Actual observed behavior:** Domain invariants (`scoreAccuracy..scoreImpact` 1..5, `focusScore`/`stressLevel`/`sleepHours` bounds, `creditCost > 0`, `bountyCredits >= 0`, `CreditTransaction.amount <> 0`) are enforced only in app code/Zod, not via PostgreSQL `CHECK` constraints.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Add `CHECK` constraints using `NOT VALID` -> `VALIDATE CONSTRAINT` after auditing existing rows.

### `F-026` (`LOW`) — Redundant `CreditWallet.userId` Index & Unindexed Nullable FKs
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L698)
- **Function/model/route/SQL object:** `CreditWallet_userId_idx` vs `CreditWallet_userId_key`; nullable FKs across `VerificationRequest`, `Report`, `CreditTransaction`, `EegConsentGrant`, `EegAccessAuditLog`, `EegRawArtifact`
- **Line numbers:** `schema.prisma:L698,L718` (and FK declarations across `L380-L1240`)
- **Actual observed behavior:** `CreditWallet.userId` maintains two identical B-tree indexes (`@unique` + `@@index([userId])`), while multiple nullable FKs lack supporting indexes.
- **Risk classification:** `LOW`
- **Recommended remediation:** Drop redundant `CreditWallet_userId_idx` and add partial/FK indexes where deletion or lookup frequency warrants.

### `F-027` (`LOW`) — Lock-Heavy Bare Constraint Migrations Risk
- **File path:** [server/prisma/migrations/](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations)
- **Function/model/route/SQL object:** Future `ALTER TABLE ... ADD CONSTRAINT` / `CREATE INDEX` statements
- **Line numbers:** Migration pattern across all 9 `migration.sql` files
- **Actual observed behavior:** Prisma's default generated SQL uses bare `ALTER TABLE ... ADD CONSTRAINT` and `CREATE INDEX` (non-concurrent), holding `SHARE ROW EXCLUSIVE` / `ACCESS EXCLUSIVE` locks during validation.
- **Risk classification:** `LOW`
- **Recommended remediation:** Use `CREATE INDEX CONCURRENTLY` and `NOT VALID` -> `VALIDATE CONSTRAINT` for all post-cutover FK and `CHECK` additions.

### `F-030` (`INFORMATIONAL`) — Intentional External/Legacy String Refs & C2.3 Remediation
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L729)
- **Function/model/route/SQL object:** `CreditTransaction.referenceId`, `PaymentOrder.providerTxId`, `EegAccessAuditLog.legacyEntryId`, `NeuralTrainingSample`
- **Line numbers:** `schema.prisma:L729,L757,L1190`
- **Actual observed behavior:** Polymorphic/external string identifiers are intentional and must not be converted into FKs; C2.3 cleared 3 target orphans in `NeuralTrainingSample` (`0` remaining).
- **Risk classification:** `INFORMATIONAL`
- **Recommended remediation:** Retain as documented string columns.

---

## 8. Epistemic Summary (Verified Facts / Inferences / Unknowns / Recommendations)

| Category | Summary |
| :--- | :--- |
| **Verified Facts** | Counts across `schema.prisma` (1,279 L, 42 models, 33 enums) and 9 migrations (42 PKs, 78 FKs, 97 explicit indexes [`95` Prisma + `2` partial unique], 13 `CHECK`s, 2 triggers, 93 `TIMESTAMP(3)` / 0 `TIMESTAMPTZ`); exact `ON DELETE` clauses on `CreditTransaction`, `VerificationAuditLog`, `ContributionReview`, `ConsultationReply`, and Phase 5A tables; post-C2.3 counts on `NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`, `DeviceRecordingSession`. |
| **Inferences** | Deleting any `User` with ledger rows or verification/review activity will trigger either an immediate `IMMUTABLE_LEDGER_VIOLATION` deadlock (`F-005`) or silent cross-user audit deletion (`F-006`). |
| **Unknowns** | `HealthCheckIn.neuralSampleId` orphan/null count on `pbl4_web` is **`UNKNOWN (PG stopped; absent from static catalog)`**; runtime row counts of `VerificationAuditLog`, `ContributionReview`, `ConsultationReply`, and `CreditTransaction` on `pbl4_web` beyond catalog totals are not enumerated row-by-row. |
| **Recommendations** | Fix `F-005` and `F-006` (`ON DELETE RESTRICT` + `VerificationAuditLog` immutability trigger), audit `HealthCheckIn.neuralSampleId` once PG is online in cutover staging, and adopt the staged `NOT VALID` -> `VALIDATE CONSTRAINT` pattern (`F-012`, `F-027`) post-cutover. |
