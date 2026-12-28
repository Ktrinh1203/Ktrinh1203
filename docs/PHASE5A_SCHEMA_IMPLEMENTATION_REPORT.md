# Phase 5A Schema Implementation Report: EEG Governance, Raw Artifacts & Communities

> **STATUS: PHASE 5A COMPLETE — ADDITIVE SCHEMA & MIGRATION ONLY**
>
> This report documents the exact Phase 5A Prisma schema additions, PostgreSQL migration DDL, custom constraints, immutability trigger, and anti-deadlock foreign-key design implemented in `server/prisma/`. **No JSON state files, runtime persistence services, feature flags, `mobile/` code, or the development database `pbl4_web` were modified.**

**Document ID:** `NL-ARCH-P5A-IMPL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Primary Artifacts:**
- [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) (`L220-L279`, `L340-L347`, `L1096-L1279`)
- [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql) (`L1-L371`)
- [phase5a_schema_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5a_schema_migration.test.ts) (`L1-L452`)
- **Design Baseline:** [PHASE4_PRISMA_SCHEMA_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_PRISMA_SCHEMA_PROPOSAL.md), [PHASE4_DATABASE_MIGRATION_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_DATABASE_MIGRATION_PLAN.md)

---

## 1. Executive Summary & Scope Compliance

Phase 5A executes **only** the additive PostgreSQL schema foundation designed in Phase 4, introducing relational models for personal EEG dataset governance, policy-versioned consent grants, append-only EEG access auditing, encrypted raw EEG artifact metadata, and neuro-specialty communities.

| Scope Dimension | Phase 5A Mandate | Observed State | Compliance |
| :--- | :--- | :--- | :--- |
| **Prisma Schema (`schema.prisma`)** | Additive-only: 8 enums, 8 `User` back-relations, 7 models | Implemented at `L220-L279`, `L340-L347`, `L1096-L1279`; zero edits to existing models/enums | **PASS** |
| **PostgreSQL Migration** | Single additive migration + companion SQL constraints/trigger | Created `20261225183000_add_eeg_governance_and_communities/migration.sql` (371 lines, UTF-8 no-BOM) | **PASS** |
| **JSON State Files** | Zero JSON data migration or edits | `server/storage/state/eeg_datasets.json` & `communities.json` untouched | **PASS** |
| **Runtime Persistence & Flags** | Zero persistence switch; zero feature flags enabled | `eeg-access.service.ts` & `communities.service.ts` remain on JSON `Map` store; no `STATE_STORE_BACKEND` switch active | **PASS** |
| **Development DB (`pbl4_web`)** | Zero mutations until explicit approval | Verified untouched at **8** `_prisma_migrations` rows and **36** `public` tables | **PASS** |
| **Mobile Workspace (`mobile/`)** | Zero edits | Untouched | **PASS** |
| **Deferred Cross-Table FKs** | Defer Phase 5D FKs until backfill orphan audit | Kept commented in `EegDataset` (`L1129-L1133`); existing tables untouched | **PASS** |

---

## 2. Models & Enums Implemented

### 2.1 Enums Added (`server/prisma/schema.prisma`, `L220-L279`)

All 8 enums are isolated from existing enums (`L19-L218`) with zero modifications or duplications.

| # | Enum Name | `schema.prisma` Lines | `migration.sql` Lines | Values |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `EegDatasetStatus` | `L224-L229` | `L4` | `RAW_RECORDING`, `REVIEW_PENDING`, `ANALYZED`, `ARCHIVED` |
| 2 | `EegConsentScope` | `L231-L237` | `L7` | `CLINICAL_REVIEW`, `CONSULTATION`, `RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING` |
| 3 | `EegConsentStatus` | `L239-L243` | `L10` | `ACTIVE`, `REVOKED`, `EXPIRED` |
| 4 | `EegAuditAction` | `L245-L255` | `L13` | `DATASET_REGISTERED`, `CONSENT_GRANTED`, `CONSENT_REVOKED`, `CONSENT_EXPIRED`, `DATASET_ACCESSED`, `DATASET_EXPORTED`, `MARKETPLACE_LISTED`, `RAW_ARTIFACT_UPLOADED`, `RAW_ARTIFACT_DELETED` |
| 5 | `EegArtifactFormat` | `L257-L261` | `L16` | `CSV`, `EDF_PLUS`, `BDF_PLUS` |
| 6 | `EegStorageProvider` | `L263-L266` | `L19` | `LOCAL_PRIVATE`, `S3_COMPATIBLE` |
| 7 | `CommunityCategory` | `L268-L273` | `L22` | `CLINICAL`, `RESEARCH`, `PATIENT`, `GENERAL` |
| 8 | `CommunityMemberRole` | `L275-L279` | `L25` | `MEMBER`, `MODERATOR`, `LEAD` |

### 2.2 Models Added (`server/prisma/schema.prisma`, `L1096-L1279`)

Primary key types preserve legacy natural identifiers (`rec-*` and `comm-*`) via `@db.VarChar(80)` on `EegDataset` and `Community`, while normalized child/governance entities use `@db.Uuid`. Additionally, `EegDataset.montage` is typed as `String @db.VarChar(200)` (`schema.prisma:L1113`, `migration.sql:L40`) to match `NeuralTrainingSample.montage` (`schema.prisma:L855`).

| # | Model Name | `schema.prisma` Lines | `migration.sql` Lines | Primary Key Type | Key Governance / Compatibility Columns |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `EegDataset` | `L1100-L1138` | `L28-L53` | `String @id @db.VarChar(80)` | Preserves `rec-01`..`rec-03` & `rec-<8hex>`; `montage @db.VarChar(200)`; `deidentifiedAttested`, `deidentificationVerified`, `deletedAt` |
| 2 | `ConsentPolicyVersion` | `L1140-L1154` | `L56-L68` | `String @id @default(uuid()) @db.Uuid` | `versionCode @unique @db.VarChar(40)`, `documentSha256 @db.VarChar(64)`, `effectiveFrom`, `supersededAt`, `isActive` |
| 3 | `EegConsentGrant` | `L1156-L1186` | `L71-L91` | `String @id @default(uuid()) @db.Uuid` | `datasetId @db.VarChar(80)`, `granteeUserId? @db.Uuid`, `policyVersionId @db.Uuid`, `scope`, `status`, `expiresAt`, `revokedAt`, snapshots |
| 4 | `EegAccessAuditLog` | `L1188-L1212` | `L94-L112` | `String @id @default(uuid()) @db.Uuid` | `legacyEntryId? @unique @db.VarChar(80)` (`hist-01`..`hist-04`), `actorUsernameSnapshot`, `actorDisplayNameSnapshot`, `metadataJson` |
| 5 | `EegRawArtifact` | `L1214-L1243` | `L115-L140` | `String @id @default(uuid()) @db.Uuid` | `storageProvider`, `storageBucket`, `objectKey @unique`, `byteSize BigInt`, `sha256Checksum @db.VarChar(64)`, `kmsKeyVersion?`, `legalHold` |
| 6 | `Community` | `L1245-L1263` | `L143-L159` | `String @id @db.VarChar(80)` | Preserves `comm-01`..`comm-06`; `code @unique @db.VarChar(40)`, `category`, `baseMembersCount`, `isVerifiedOnly` |
| 7 | `CommunityMember` | `L1265-L1279` | `L162-L172` | `String @id @default(uuid()) @db.Uuid` | `@@unique([communityId, userId])`, `role CommunityMemberRole @default(MEMBER)`, `joinedAt` |

### 2.3 Entity-Relationship Architecture

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    User["User (UUID PK)"] -->|"Restrict"| EegDataset["EegDataset (VarChar 80 PK)"]
    User -->|"Restrict / SetNull"| EegConsentGrant["EegConsentGrant (UUID PK)"]
    User -->|"Restrict"| EegAccessAuditLog["EegAccessAuditLog (UUID PK)"]
    User -->|"Restrict"| EegRawArtifact["EegRawArtifact (UUID PK)"]
    User -->|"Cascade"| CommunityMember["CommunityMember (UUID PK)"]

    EegDataset -->|"Restrict"| EegConsentGrant
    EegDataset -->|"Restrict"| EegAccessAuditLog
    EegDataset -->|"Restrict"| EegRawArtifact
    ConsentPolicyVersion["ConsentPolicyVersion (UUID PK)"] -->|"Restrict"| EegConsentGrant
    EegConsentGrant -->|"Restrict"| EegAccessAuditLog
    Community["Community (VarChar 80 PK)"] -->|"Cascade"| CommunityMember
```

---

## 3. Refinements Applied Over Phase 4 Proposal

During Phase 5A pre-flight hardening against [PHASE4_PRISMA_SCHEMA_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_PRISMA_SCHEMA_PROPOSAL.md) (`L587-L616`), two schema-level integrity refinements were applied in `migration.sql`:

| Refinement | Phase 4 Proposal Baseline | Phase 5A Hardened Implementation (`migration.sql`) | Technical Rationale |
| :--- | :--- | :--- | :--- |
| **1. Broad Marketplace Consent Scope** | `eeg_consent_grantee_required_for_named_scopes` allowed `granteeUserId IS NULL` only for `('RESEARCH_DEIDENTIFIED', 'AI_TRAINING')` (`PHASE4_PRISMA_SCHEMA_PROPOSAL.md:L587-L592`) | Added `'MARKETPLACE_LISTING'` to the broad-scope allowlist: `"scope" IN ('RESEARCH_DEIDENTIFIED', 'MARKETPLACE_LISTING', 'AI_TRAINING') OR "granteeUserId" IS NOT NULL` (`migration.sql:L315-L320`) | Enables broad DataBank marketplace listing consents (`granteeUserId IS NULL`) to satisfy the `CHECK` constraint and be governed by partial unique index `uq_eeg_consent_active_broad_scope` (`L291-L293`), preventing duplicate active marketplace listings for the same dataset. Verified by Test 3 (`phase5a_schema_migration.test.ts:L211-L260`). |
| **2. Artifact & Policy Integrity `CHECK`s** | `EegRawArtifact` checked only `"byteSize" >= 0` (`eeg_raw_artifact_non_negative_size` at `L614-L616`); `ConsentPolicyVersion` had no `CHECK` constraint | Replaced with `eeg_raw_artifact_positive_dimensions` (`"byteSize" > 0`, `char_length("sha256Checksum") = 64`, positive optional `sampleRateHz`/`channelsCount`, non-negative optional `durationSec` at `L333-L341`) and added `consent_policy_version_integrity` (`char_length("documentSha256") = 64` and `supersededAt >= effectiveFrom` at `L304-L309`) | Blocks zero-byte artifact metadata, malformed SHA-256 digests (`!= 64` hex chars), impossible sampling rates/channel counts, and inverted policy validity windows directly at the PostgreSQL layer. Verified by Test 4 (`phase5a_schema_migration.test.ts:L347-L375`). |

---

## 4. Existing Relations & Non-Regression Verification

### 4.1 `User` Model Back-Relation Audit (`schema.prisma:L285-L350`)

- **Existing Relations Verified:** `User` declares exactly **39** existing relation fields across `L301-L339` (`sessions` through `deviceRecordingSessions`).
- **New Virtual Back-Relations Added:** Exactly **8** virtual relation fields were appended at `L340-L347` (requiring zero physical columns on `"User"`):
  1. `eegDatasets` (`EegDataset[]`, `@relation("UserEegDatasets")`)
  2. `eegConsentsGranted` (`EegConsentGrant[]`, `@relation("EegConsentOwner")`)
  3. `eegConsentsReceived` (`EegConsentGrant[]`, `@relation("EegConsentGrantee")`)
  4. `eegConsentsRevoked` (`EegConsentGrant[]`, `@relation("EegConsentRevoker")`)
  5. `eegAccessAuditLogsActed` (`EegAccessAuditLog[]`, `@relation("EegAuditActor")`)
  6. `eegAccessAuditLogsTargeted` (`EegAccessAuditLog[]`, `@relation("EegAuditTarget")`)
  7. `eegRawArtifactsUploaded` (`EegRawArtifact[]`, `@relation("EegRawArtifactUploader")`)
  8. `communityMemberships` (`CommunityMember[]`, `@relation("UserCommunityMemberships")`)
- **Collision Check:** **0** naming collisions across all 47 `User` relation fields (`39 + 8`).

### 4.2 Deferred Phase 5D Cross-Table Foreign Keys

The soft `datasetId` columns on existing models remain untouched with **no** FK constraint in Phase 5A, and the corresponding back-relations remain commented out on `EegDataset` (`schema.prisma:L1129-L1133`):

| Existing Model | Schema Location | Current Phase 5A State | Target Phase |
| :--- | :--- | :--- | :--- |
| `NeuralTrainingSample` | `schema.prisma:L846` | `datasetId String? @db.VarChar(80)` (no FK, untouched) | Phase 5D (post Stage 7/8 backfill orphan audit) |
| `DataBankListing` | `schema.prisma:L882` | `datasetId String? @db.VarChar(80)` (no FK, untouched) | Phase 5D (post Stage 7/8 backfill orphan audit) |
| `ConsultationTicket` | `schema.prisma:L923` | `datasetId String? @db.VarChar(80)` (no FK, untouched) | Phase 5D (post Stage 7/8 backfill orphan audit) |
| `DeviceRecordingSession` | `schema.prisma:L1075-L1094` | No `datasetId` column yet (untouched) | Phase 5D |

### 4.3 Existing Immutability Ledger Preservation

- `CreditTransaction` (`schema.prisma:L721-L745`) and its database trigger `trg_immutable_credit_transaction` / function `enforce_immutable_credit_transaction()` (`20261118100000_fintech_ledger_and_payments/migration.sql:L166-L192`) were not modified or touched.
- Non-regression is proven by Test 6 in `phase5a_schema_migration.test.ts:L437-L451`, confirming `UPDATE` and `DELETE` on `CreditTransaction` still raise `IMMUTABLE_LEDGER_VIOLATION`.

---

## 5. Migration File & Companion Raw SQL Documentation

**Migration File:** [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql) (`371` lines, UTF-8 without BOM).

### 5.1 Prisma-Generated DDL Summary (`L1-L280`)

| DDL Statement Group | Count | `migration.sql` Line Range | Details |
| :--- | :--- | :--- | :--- |
| `CREATE TYPE ... AS ENUM` | `8` | `L3-L25` | `EegDatasetStatus`, `EegConsentScope`, `EegConsentStatus`, `EegAuditAction`, `EegArtifactFormat`, `EegStorageProvider`, `CommunityCategory`, `CommunityMemberRole` |
| `CREATE TABLE` | `7` | `L27-L172` | `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `EegRawArtifact`, `Community`, `CommunityMember` |
| `CREATE [UNIQUE] INDEX` | `22` | `L174-L238` | `5` unique indexes (`ConsentPolicyVersion_versionCode_key`, `EegAccessAuditLog_legacyEntryId_key`, `EegRawArtifact_objectKey_key`, `Community_code_key`, `CommunityMember_communityId_userId_key`) + `17` B-Tree / composite indexes |
| `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY` | `14` | `L240-L280` | `11` `ON DELETE RESTRICT`, `1` `ON DELETE SET NULL`, `2` `ON DELETE CASCADE` (all `ON UPDATE CASCADE`) |

### 5.2 Companion Raw PostgreSQL SQL (`L282-L371`)

Because Prisma SDL does not natively express partial unique indexes, `CHECK` constraints, or PL/pgSQL triggers, lines `L282-L371` of `migration.sql` append the exact companion SQL below:

#### Partial Unique Indexes (`L286-L293`)

```sql
CREATE UNIQUE INDEX "uq_eeg_consent_active_grant"
  ON "EegConsentGrant"("datasetId", "granteeUserId", "scope")
  WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NOT NULL;

CREATE UNIQUE INDEX "uq_eeg_consent_active_broad_scope"
  ON "EegConsentGrant"("datasetId", "scope")
  WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NULL;
```

#### `CHECK` Constraints (`L295-L349`)

```sql
ALTER TABLE "EegDataset"
  ADD CONSTRAINT "eeg_dataset_positive_dimensions"
  CHECK (
    "channelsCount" > 0
    AND ("samplingRateHz" IS NULL OR "samplingRateHz" > 0)
    AND ("durationSec" IS NULL OR "durationSec" >= 0)
  );

ALTER TABLE "ConsentPolicyVersion"
  ADD CONSTRAINT "consent_policy_version_integrity"
  CHECK (
    char_length("documentSha256") = 64
    AND ("supersededAt" IS NULL OR "supersededAt" >= "effectiveFrom")
  );

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_no_self_grant"
  CHECK ("granteeUserId" IS NULL OR "granteeUserId" <> "ownerId");

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_grantee_required_for_named_scopes"
  CHECK (
    "scope" IN ('RESEARCH_DEIDENTIFIED', 'MARKETPLACE_LISTING', 'AI_TRAINING')
    OR "granteeUserId" IS NOT NULL
  );

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_revoked_consistency"
  CHECK (
    ("status" = 'REVOKED' AND "revokedAt" IS NOT NULL)
    OR ("status" <> 'REVOKED' AND "revokedAt" IS NULL)
  );

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_expiry_after_grant"
  CHECK ("expiresAt" IS NULL OR "expiresAt" > "grantedAt");

ALTER TABLE "EegRawArtifact"
  ADD CONSTRAINT "eeg_raw_artifact_positive_dimensions"
  CHECK (
    "byteSize" > 0
    AND char_length("sha256Checksum") = 64
    AND ("sampleRateHz" IS NULL OR "sampleRateHz" > 0)
    AND ("channelsCount" IS NULL OR "channelsCount" > 0)
    AND ("durationSec" IS NULL OR "durationSec" >= 0)
  );

ALTER TABLE "Community"
  ADD CONSTRAINT "community_non_negative_counts"
  CHECK (
    "baseMembersCount" >= 0
    AND "discussionsCount" >= 0
    AND "activeProtocolsCount" >= 0
  );
```

#### Immutable Append-Only Audit Trigger (`L351-L371`)

```sql
CREATE OR REPLACE FUNCTION enforce_immutable_eeg_access_audit_log()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows cannot be deleted';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows are strictly append-only and cannot be updated';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_eeg_access_audit_log ON "EegAccessAuditLog";
CREATE TRIGGER trg_immutable_eeg_access_audit_log
BEFORE UPDATE OR DELETE ON "EegAccessAuditLog"
FOR EACH ROW
EXECUTE FUNCTION enforce_immutable_eeg_access_audit_log();
```

---

## 6. `onDelete` Matrix & Anti-Deadlock Proof

### 6.1 Complete Foreign Key Matrix (14 FKs)

| # | Child Table | FK Column | Constraint Name (`migration.sql`) | Parent Table (PK) | `onDelete` (`confdeltype`) | `onUpdate` | Governance & Lifecycle Rationale |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `EegDataset` | `ownerId` | `EegDataset_ownerId_fkey` (`L241`) | `User(id)` | `Restrict` (`r`) | `Cascade` | Blocks deleting an owner with clinical datasets; use `deletedAt` soft-delete |
| 2 | `EegConsentGrant` | `datasetId` | `EegConsentGrant_datasetId_fkey` (`L244`) | `EegDataset(id)` | `Restrict` (`r`) | `Cascade` | Preserves legal consent provenance for every dataset |
| 3 | `EegConsentGrant` | `ownerId` | `EegConsentGrant_ownerId_fkey` (`L247`) | `User(id)` | `Restrict` (`r`) | `Cascade` | Blocks deleting granting owner while grants exist |
| 4 | `EegConsentGrant` | `granteeUserId` | `EegConsentGrant_granteeUserId_fkey` (`L250`) | `User(id)` | `Restrict` (`r`) | `Cascade` | Blocks deleting professional grantee referenced by grants |
| 5 | `EegConsentGrant` | `policyVersionId` | `EegConsentGrant_policyVersionId_fkey` (`L253`) | `ConsentPolicyVersion(id)` | `Restrict` (`r`) | `Cascade` | Policy versions bound to grants cannot be deleted |
| 6 | `EegConsentGrant` | `revokedByUserId` | `EegConsentGrant_revokedByUserId_fkey` (`L256`) | `User(id)` | `SetNull` (`n`) | `Cascade` | Non-critical revoker pointer; immutable audit log retains actor snapshot |
| 7 | `EegAccessAuditLog` | `datasetId` | `EegAccessAuditLog_datasetId_fkey` (`L259`) | `EegDataset(id)` | `Restrict` (`r`) | `Cascade` | **Anti-deadlock:** rejects parent delete before audit row cascade/update |
| 8 | `EegAccessAuditLog` | `actorUserId` | `EegAccessAuditLog_actorUserId_fkey` (`L262`) | `User(id)` | `Restrict` (`r`) | `Cascade` | **Anti-deadlock:** rejects actor delete; snapshots also retained |
| 9 | `EegAccessAuditLog` | `targetUserId` | `EegAccessAuditLog_targetUserId_fkey` (`L265`) | `User(id)` | `Restrict` (`r`) | `Cascade` | **Anti-deadlock:** rejects target user delete cleanly via FK error |
| 10 | `EegAccessAuditLog` | `consentGrantId` | `EegAccessAuditLog_consentGrantId_fkey` (`L268`) | `EegConsentGrant(id)` | `Restrict` (`r`) | `Cascade` | **Anti-deadlock:** rejects grant delete when referenced by audit entries |
| 11 | `EegRawArtifact` | `datasetId` | `EegRawArtifact_datasetId_fkey` (`L271`) | `EegDataset(id)` | `Restrict` (`r`) | `Cascade` | Prevents orphaning encrypted raw EEG blobs in object storage |
| 12 | `EegRawArtifact` | `uploadedById` | `EegRawArtifact_uploadedById_fkey` (`L274`) | `User(id)` | `Restrict` (`r`) | `Cascade` | Preserves uploader accountability for medical artifact provenance |
| 13 | `CommunityMember` | `communityId` | `CommunityMember_communityId_fkey` (`L277`) | `Community(id)` | `Cascade` (`c`) | `Cascade` | Membership has no lifecycle outside its parent community |
| 14 | `CommunityMember` | `userId` | `CommunityMember_userId_fkey` (`L280`) | `User(id)` | `Cascade` (`c`) | `Cascade` | Standard membership cleanup when a user account is deleted |

### 6.2 Anti-Deadlock & `TRUNCATE` Compatibility Proof

1. **Zero Cascade/Trigger Conflict on `EegAccessAuditLog`:** If a foreign key referencing `EegAccessAuditLog` used `onDelete: Cascade` or `onDelete: SetNull`, deleting a parent `User`, `EegDataset`, or `EegConsentGrant` would cause PostgreSQL to attempt a child `DELETE` or `UPDATE` on `"EegAccessAuditLog"`, firing `trg_immutable_eeg_access_audit_log` mid-cascade and raising `IMMUTABLE_EEG_AUDIT_VIOLATION` instead of a clean referential integrity error. By setting `onDelete: Restrict` on **all 4 FKs** of `EegAccessAuditLog` (rows #7–#10) and across the entire upstream parent chain (`EegDataset` -> `User`, `EegConsentGrant` -> `EegDataset`/`User`/`ConsentPolicyVersion`), PostgreSQL immediately raises a standard FK violation (`Prisma P2003`) before touching `EegAccessAuditLog`. Proven empirically by Test 5 (`phase5a_schema_migration.test.ts:L419-L434`).
2. **Test Suite `TRUNCATE` Compatibility (`server/tests/helpers.ts:L26`):** `resetDatabase()` executes `TRUNCATE TABLE ... CASCADE` across all `public` tables except `_prisma_migrations`. Because `trg_immutable_eeg_access_audit_log` is a **row-level** `BEFORE UPDATE OR DELETE ... FOR EACH ROW` trigger (`migration.sql:L368-L371`), PostgreSQL does not invoke it during `TRUNCATE` (a statement-level/relation-level operation), matching the existing `trg_immutable_credit_transaction` pattern.

---

## 7. Security & Secrets Hygiene

- **Metadata-Only Artifact Model (`EegRawArtifact`):** Stores only storage provider metadata (`storageProvider`, `storageBucket`, `objectKey`), payload metrics (`byteSize`, `sha256Checksum`, `sampleRateHz`, `channelsCount`, `durationSec`), and cryptographic envelope pointers (`encryptionAlgorithm` defaulting to `'AES-256-GCM'`, `kmsKeyVersion?`). Zero raw EEG signal payloads, encryption keys, KEK/DEK secrets, or presigned URLs are stored in PostgreSQL or source files.
- **Deferred Private Storage Implementation:** Private Local Streaming (`server/storage/eeg_raw`, AES-256-GCM envelope encryption, and S3-compatible short-TTL presigned URLs) is intentionally deferred to Phase 5B/5C (`IArtifactStorage`), keeping Phase 5A free of external storage credentials or SDK dependencies.
- **Zero Sensitive Artifacts:** No passwords, database credentials, API tokens, or patient PII appear in `schema.prisma`, `migration.sql`, `phase5a_schema_migration.test.ts`, or documentation.

---

## 8. Remaining Issues & Phase 5B Gate

The following work remains outside Phase 5A scope and is queued for subsequent sub-phases:

| Item | Target Phase | Current Status / Gate Requirement |
| :--- | :--- | :--- |
| **Apply Migration to Dev DB (`pbl4_web`)** | Pre-5B Gate | `pbl4_web` remains at 8 migrations (1 pending migration). **Explicit stakeholder approval is required** before running `prisma migrate deploy` against `pbl4_web`. |
| **Repository Abstraction & Feature Flag** | Phase 5B | Implement `IEegDatasetRepository`, `ICommunityRepository`, `Prisma*Repository`, `JsonState*Repository`, and `STATE_STORE_BACKEND` (`json` / `shadow_verify` / `postgres`). |
| **Private Raw Artifact Storage (`IArtifactStorage`)** | Phase 5B / 5C | Implement Stage 1 encrypted local disk streaming (`server/storage/eeg_raw`) and Stage 2 S3/R2 adapter. |
| **JSON Backfill ETL & Parity Cutover** | Phase 5C | Seed `ConsentPolicyVersion` (`v1.0-legacy-json`), backfill `eeg_datasets.json` & `communities.json` with idempotent upserts, verify shadow parity, and cut over runtime reads/writes. **Explicit approval required** before migrating live JSON data. |
| **Deferred Cross-Table Foreign Keys** | Phase 5D | Enable `EegDataset` FKs on `NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`, and `DeviceRecordingSession` (`schema.prisma:L1129-L1133`) strictly after Stage 7/8 orphan audit confirms 0 orphaned `datasetId` references. |
