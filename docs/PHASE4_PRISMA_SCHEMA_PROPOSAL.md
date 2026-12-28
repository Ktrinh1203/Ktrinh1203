# Phase 4 Prisma Schema Proposal: EEG Governance, Raw Artifacts & Communities

> **STATUS: PROPOSAL ONLY — NOT ACTIVATED IN `server/prisma/schema.prisma`**
>
> This document is a pure design specification for Phase 4 PostgreSQL persistence of `eeg_datasets.json`, `communities.json`, and future raw EEG artifact object-storage pointers. **No application code, Prisma schema, migration file, or database state has been modified.**

---

## 1. Executive Summary & Architectural Goals

NeuroLink V1.1 currently persists core accounts, clinical verification, social graph, fintech ledger, qEEG Neural DB samples, Data Bank listings, consultations, and hardware telemetry in PostgreSQL via Prisma (`server/prisma/schema.prisma`), while two domain stores remain in JSON flat-file / in-memory state (`server/storage/state/eeg_datasets.json` and `server/storage/state/communities.json`).

This proposal replaces those two JSON stores with normalized, relational PostgreSQL tables while maintaining:
1. **Strict Data-Owner Consent Governance**: Explicit, scoped, revocable consent grants (`EegConsentGrant`) bound to an immutable policy version (`ConsentPolicyVersion`).
2. **Cryptographically-Style Append-Only Auditability**: Tamper-resistant `EegAccessAuditLog` protected by `onDelete: Restrict` on every foreign key and a PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`trg_immutable_eeg_access_audit_log`).
3. **Zero-Breakage Legacy ID Compatibility**: Retaining `VARCHAR(80)` natural/legacy IDs (`rec-01`, `rec-<8hex>`, `comm-01`) so existing `NeuralTrainingSample`, `DataBankListing`, and `ConsultationTicket` records preserve their soft references cleanly prior to deferred FK enforcement.
4. **Object-Storage Decoupling**: Storing binary EEG payload metadata (`EegRawArtifact`) in PostgreSQL while keeping raw CSV/EDF+/BDF+ blobs in private local/S3-compatible encrypted storage.

---

## 2. Verified Baseline Audit (`server/prisma/schema.prisma` & Migrations)

### 2.1 `User` Primary Key & Back-Relation Collision Check
* **Primary Key**: `User.id` is `String @id @default(uuid()) @db.Uuid` (`server/prisma/schema.prisma:225`).
* **Existing Relations**: `User` currently declares **39 relation fields** across lines `L240-L278` (`sessions` through `deviceRecordingSessions`).
* **Collision Check**: The **8 proposed back-relations** (`eegDatasets`, `eegConsentsGranted`, `eegConsentsReceived`, `eegConsentsRevoked`, `eegAccessAuditLogsActed`, `eegAccessAuditLogsTargeted`, `eegRawArtifactsUploaded`, `communityMemberships`) have **zero name collisions** with any of the 39 existing fields.

### 2.2 Existing Soft `datasetId` References
The codebase already contains nullable, unindexed `datasetId String? @db.VarChar(80)` columns with no foreign-key constraint:

| Existing Model | Schema Location | Current Type & Nullability | Seeded Values (`server/prisma/seed.ts`) |
| :--- | :--- | :--- | :--- |
| `NeuralTrainingSample` | `schema.prisma:777` | `String? @db.VarChar(80)` | `'rec-01'`, `'rec-02'` (×2), `'rec-03'`, and 8 `null` (`seed.ts:1080-1233`) |
| `DataBankListing` | `schema.prisma:813` | `String? @db.VarChar(80)` | `'rec-01'`, `'rec-03'`, `'rec-02'`, and 2 `null` (`seed.ts:1286-1412`) |
| `ConsultationTicket` | `schema.prisma:854` | `String? @db.VarChar(80)` | `'rec-01'`, `'rec-03'`, `'rec-02'`, and 1 `null` (`seed.ts:1459-1562`) |
| `DeviceRecordingSession` | `schema.prisma:1006-1025` | *No `datasetId` column yet* | Optional future nullable `datasetId String? @db.VarChar(80)` FK is safe for existing rows |

### 2.3 PostgreSQL Conventions & Precedents in Existing Migrations
1. **Timestamp Precision (`TIMESTAMP(3)` vs `TIMESTAMPTZ`)**:
   * Prisma's default `DateTime @default(now())` maps to PostgreSQL `TIMESTAMP(3)` (without time zone), with UTC enforced by the Node.js/Prisma runtime across all existing tables (`User`, `VerificationRequest`, `CreditTransaction`, etc.).
   * For consistency with the existing 25+ models in `schema.prisma`, the proposed Prisma SDL uses `DateTime` (`TIMESTAMP(3)` in UTC). If future cross-region reporting requires database-level timezone awareness, all tables should be migrated uniformly to `@db.Timestamptz(3)` in a dedicated platform-wide migration.
2. **Immutability Trigger Precedent & Cascade Deadlock Warning**:
   * **Precedent**: `server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql:165-192` defines `enforce_immutable_credit_transaction()` and trigger `trg_immutable_credit_transaction` (`BEFORE UPDATE OR DELETE ON "CreditTransaction"`), raising `IMMUTABLE_LEDGER_VIOLATION` on deletes or financial/hash mutations.
   * **Cascade Risk Lesson**: `CreditTransaction.wallet` (`schema.prisma:655`) uses `onDelete: Cascade`, and `VerificationAuditLog` (`schema.prisma:376, 378`) uses `onDelete: Cascade` on `request` and `actor`. If a parent `CreditWallet` is ever deleted via SQL `DELETE`, PostgreSQL's cascade triggers `BEFORE DELETE` on `CreditTransaction` and aborts/deadlocks against `IMMUTABLE_LEDGER_VIOLATION`.
   * **Mandatory Rule for `EegAccessAuditLog`**: Every foreign key pointing **from** or **to** `EegAccessAuditLog` MUST use `onDelete: Restrict` (zero `Cascade`, zero `SetNull` on parent rows that would mutate/delete audit rows).
3. **`CHECK` Constraint Naming Convention**:
   * Existing migrations use lowercase `snake_case`, e.g. `follow_no_self_follow` (`Follow`) and `credit_wallet_non_negative_buckets` (`CreditWallet`). All new `CHECK` constraints follow this convention.
4. **Enum Isolation (No Duplication)**:
   * Existing enums (`Role`, `ProfessionalType`, `VerificationStatus`, `ClinicalCategory`, `VerificationRequestStatus`, `AccountStatus`, `ContentStatus`, etc. at `schema.prisma:19-218`) MUST NOT be duplicated or modified by Phase 4.

---

## 3. Entity-Relationship Diagram (ERD)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
erDiagram
    User ||--o{ EegDataset : "owns (Restrict)"
    User ||--o{ EegConsentGrant : "grants as owner (Restrict)"
    User ||--o{ EegConsentGrant : "receives as grantee (Restrict)"
    User ||--o{ EegConsentGrant : "revokes (SetNull)"
    User ||--o{ EegAccessAuditLog : "acts (Restrict)"
    User ||--o{ EegAccessAuditLog : "targeted (Restrict)"
    User ||--o{ EegRawArtifact : "uploads (Restrict)"
    User ||--o{ CommunityMember : "joins (Cascade)"

    EegDataset ||--o{ EegConsentGrant : "governed by (Restrict)"
    EegDataset ||--o{ EegAccessAuditLog : "audited in (Restrict)"
    EegDataset ||--o{ EegRawArtifact : "stores raw (Restrict)"
    ConsentPolicyVersion ||--o{ EegConsentGrant : "binds version (Restrict)"
    EegConsentGrant ||--o{ EegAccessAuditLog : "referenced by (Restrict)"

    Community ||--o{ CommunityMember : "has members (Cascade)"

    EegDataset ||--o{ NeuralTrainingSample : "deferred Phase 5D (SetNull)"
    EegDataset ||--o{ DataBankListing : "deferred Phase 5D (SetNull)"
    EegDataset ||--o{ ConsultationTicket : "deferred Phase 5D (SetNull)"
    EegDataset ||--o{ DeviceRecordingSession : "deferred Phase 5D (SetNull)"

    User {
        uuid id PK
        varchar username UK
        varchar displayName
    }

    EegDataset {
        varchar80 id PK
        uuid ownerId FK
        varchar80 patientCode
        varchar200 title
        enum status
        boolean deidentifiedAttested
        timestamp deletedAt
    }

    ConsentPolicyVersion {
        uuid id PK
        varchar40 versionCode UK
        varchar64 documentSha256
        boolean isActive
    }

    EegConsentGrant {
        uuid id PK
        varchar80 datasetId FK
        uuid ownerId FK
        uuid granteeUserId FK
        uuid policyVersionId FK
        enum scope
        enum status
        timestamp expiresAt
        timestamp revokedAt
    }

    EegAccessAuditLog {
        uuid id PK
        varchar80 legacyEntryId UK
        varchar80 datasetId FK
        uuid actorUserId FK
        uuid targetUserId FK
        uuid consentGrantId FK
        enum action
        timestamp occurredAt
    }

    EegRawArtifact {
        uuid id PK
        varchar80 datasetId FK
        uuid uploadedById FK
        enum format
        enum storageProvider
        varchar500 objectKey UK
        bigint byteSize
        varchar64 sha256Checksum
    }

    Community {
        varchar80 id PK
        varchar40 code UK
        varchar200 name
        enum category
        int baseMembersCount
        boolean isVerifiedOnly
    }

    CommunityMember {
        uuid id PK
        varchar80 communityId FK
        uuid userId FK
        enum role
        timestamp joinedAt
    }

    NeuralTrainingSample {
        uuid id PK
        varchar80 datasetId FK
    }

    DataBankListing {
        uuid id PK
        varchar80 datasetId FK
    }

    ConsultationTicket {
        uuid id PK
        varchar80 datasetId FK
    }

    DeviceRecordingSession {
        uuid id PK
        varchar80 datasetId FK
    }
```

---

## 4. Proposed Prisma Schema Additions (Design SDL Only)

### 4.1 New Enums

```prisma
// ---------------------------------------------------------------------------
// Phase 4 Proposed Enums: EEG Governance, Raw Artifacts & Communities
// ---------------------------------------------------------------------------

enum EegDatasetStatus {
  RAW_RECORDING
  REVIEW_PENDING
  ANALYZED
  ARCHIVED
}

enum EegConsentScope {
  CLINICAL_REVIEW
  CONSULTATION
  RESEARCH_DEIDENTIFIED
  MARKETPLACE_LISTING
  AI_TRAINING
}

enum EegConsentStatus {
  ACTIVE
  REVOKED
  EXPIRED
}

enum EegAuditAction {
  DATASET_REGISTERED
  CONSENT_GRANTED
  CONSENT_REVOKED
  CONSENT_EXPIRED
  DATASET_ACCESSED
  DATASET_EXPORTED
  MARKETPLACE_LISTED
  RAW_ARTIFACT_UPLOADED
  RAW_ARTIFACT_DELETED
}

enum EegArtifactFormat {
  CSV
  EDF_PLUS
  BDF_PLUS
}

enum EegStorageProvider {
  LOCAL_PRIVATE
  S3_COMPATIBLE
}

enum CommunityCategory {
  CLINICAL
  RESEARCH
  PATIENT
  GENERAL
}

enum CommunityMemberRole {
  MEMBER
  MODERATOR
  LEAD
}
```

### 4.2 Core Models

#### A. `EegDataset`
* **Primary Key Rationale**: `id String @id @db.VarChar(80)` intentionally uses `VARCHAR(80)` instead of `UUID` so that:
  1. Legacy seeded IDs (`'rec-01'`, `'rec-02'`, `'rec-03'`) and runtime-generated IDs (`'rec-<8hex>'` from `eeg-access.service.ts:333`) migrate losslessly without rewriting URL paths, client caches, or bookmark links.
  2. It matches the exact column width of existing `datasetId String? @db.VarChar(80)` in `NeuralTrainingSample`, `DataBankListing`, and `ConsultationTicket`, allowing clean foreign-key binding in Phase 5D.

```prisma
model EegDataset {
  id                       String           @id @db.VarChar(80)
  ownerId                  String           @db.Uuid
  owner                    User             @relation("UserEegDatasets", fields: [ownerId], references: [id], onDelete: Restrict)
  patientCode              String           @db.VarChar(80)
  title                    String           @db.VarChar(200)
  recordedAt               DateTime?
  displayDate              String           @db.VarChar(40)
  durationLabel            String           @db.VarChar(60)
  durationSec              Float?
  samplingRateLabel        String           @db.VarChar(40)
  samplingRateHz           Int?
  channelsCount            Int
  montage                  String           @db.VarChar(200)
  filterConfig             String           @db.VarChar(160)
  status                   EegDatasetStatus @default(RAW_RECORDING)
  clinicalNote             String           @default("") @db.Text
  deidentifiedAttested     Boolean          @default(false)
  deidentifiedAttestedAt   DateTime?
  deidentificationVerified Boolean          @default(false)
  sourceOrigin             String           @default("PLATFORM") @db.VarChar(40)
  createdAt                DateTime         @default(now())
  updatedAt                DateTime         @updatedAt
  deletedAt                DateTime?

  consentGrants   EegConsentGrant[]
  accessAuditLogs EegAccessAuditLog[]
  rawArtifacts    EegRawArtifact[]

  // Deferred Phase 5D back-relations (enable ONLY after Stage 7/8 backfill verifies 0 orphans):
  // neuralSamples         NeuralTrainingSample[]
  // dataBankListings      DataBankListing[]
  // consultationTickets   ConsultationTicket[]
  // deviceRecordingSessions DeviceRecordingSession[]

  @@index([ownerId, createdAt(sort: Desc)])
  @@index([status, createdAt(sort: Desc)])
  @@index([deletedAt])
}
```

#### B. `ConsentPolicyVersion`

```prisma
model ConsentPolicyVersion {
  id             String    @id @default(uuid()) @db.Uuid
  versionCode    String    @unique @db.VarChar(40)
  title          String    @db.VarChar(200)
  summary        String    @db.Text
  documentSha256 String    @db.VarChar(64)
  effectiveFrom  DateTime
  supersededAt   DateTime?
  isActive       Boolean   @default(true)
  createdAt      DateTime  @default(now())

  consentGrants EegConsentGrant[]

  @@index([isActive, effectiveFrom(sort: Desc)])
}
```

#### C. `EegConsentGrant`
* Captures explicit data-owner authorization to either a specific verified professional (`granteeUserId != null`) or a broad de-identified scope (`granteeUserId == null`, e.g., `RESEARCH_DEIDENTIFIED` or `AI_TRAINING`).
* Preserves point-in-time professional credentials (`granteeTitleSnapshot`, `granteeSpecialtySnapshot`) to mirror legacy `ConsentedProfessionalEntry` DTO rendering even if a professional later updates their profile title.

```prisma
model EegConsentGrant {
  id                       String               @id @default(uuid()) @db.Uuid
  datasetId                String               @db.VarChar(80)
  dataset                  EegDataset           @relation(fields: [datasetId], references: [id], onDelete: Restrict)
  ownerId                  String               @db.Uuid
  owner                    User                 @relation("EegConsentOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  granteeUserId            String?              @db.Uuid
  granteeUser              User?                @relation("EegConsentGrantee", fields: [granteeUserId], references: [id], onDelete: Restrict)
  policyVersionId          String               @db.Uuid
  policyVersion            ConsentPolicyVersion @relation(fields: [policyVersionId], references: [id], onDelete: Restrict)
  scope                    EegConsentScope      @default(CLINICAL_REVIEW)
  purpose                  String               @db.VarChar(500)
  status                   EegConsentStatus     @default(ACTIVE)
  grantedAt                DateTime             @default(now())
  expiresAt                DateTime?
  revokedAt                DateTime?
  revokedByUserId          String?              @db.Uuid
  revokedByUser            User?                @relation("EegConsentRevoker", fields: [revokedByUserId], references: [id], onDelete: SetNull)
  revocationReason         String?              @db.VarChar(500)
  granteeTitleSnapshot     String?              @db.VarChar(120)
  granteeSpecialtySnapshot String?              @db.VarChar(160)
  createdAt                DateTime             @default(now())
  updatedAt                DateTime             @updatedAt

  auditLogs EegAccessAuditLog[]

  @@index([datasetId, status])
  @@index([granteeUserId, status])
  @@index([ownerId, status])
  @@index([expiresAt])
}
```

#### D. `EegAccessAuditLog` (Append-Only Immutable Audit Ledger)
* **Anti-Deadlock Immutability Design**: Every FK (`dataset`, `actorUser`, `targetUser`, `consentGrant`) uses `onDelete: Restrict`. Deleting a `User`, `EegDataset`, or `EegConsentGrant` via SQL `DELETE` is blocked at the FK layer before any cascade could collide with `trg_immutable_eeg_access_audit_log`.
* **Test Harness Compatibility (`TRUNCATE`)**: In `server/tests/helpers.ts:26`, `resetDatabase()` executes `TRUNCATE TABLE ... CASCADE`. PostgreSQL `BEFORE UPDATE OR DELETE ... FOR EACH ROW` triggers do **not** fire on `TRUNCATE`, so the test suite can reset the test database cleanly without disabling triggers, while any application-level `UPDATE` or `DELETE` is strictly rejected with `IMMUTABLE_EEG_AUDIT_VIOLATION`.

```prisma
model EegAccessAuditLog {
  id                       String           @id @default(uuid()) @db.Uuid
  legacyEntryId            String?          @unique @db.VarChar(80)
  datasetId                String           @db.VarChar(80)
  dataset                  EegDataset       @relation(fields: [datasetId], references: [id], onDelete: Restrict)
  actorUserId              String?          @db.Uuid
  actorUser                User?            @relation("EegAuditActor", fields: [actorUserId], references: [id], onDelete: Restrict)
  actorUsernameSnapshot    String           @db.VarChar(80)
  actorDisplayNameSnapshot String           @db.VarChar(160)
  targetUserId             String?          @db.Uuid
  targetUser               User?            @relation("EegAuditTarget", fields: [targetUserId], references: [id], onDelete: Restrict)
  targetLabelSnapshot      String?          @db.VarChar(200)
  consentGrantId           String?          @db.Uuid
  consentGrant             EegConsentGrant? @relation(fields: [consentGrantId], references: [id], onDelete: Restrict)
  action                   EegAuditAction
  note                     String           @db.VarChar(1000)
  ipAddress                String?          @db.VarChar(64)
  userAgent                String?          @db.VarChar(300)
  metadataJson             Json?
  occurredAt               DateTime         @default(now())

  @@index([datasetId, occurredAt(sort: Desc)])
  @@index([actorUserId, occurredAt(sort: Desc)])
  @@index([action, occurredAt(sort: Desc)])
}
```

#### E. `EegRawArtifact` (Task E Object-Storage Pointer)
* Tracks encrypted binary EEG files (CSV, EDF+, BDF+) offloaded to `LOCAL_PRIVATE` or `S3_COMPATIBLE` storage, including SHA-256 integrity checksums, KMS key versioning, retention lifecycle, and legal hold flags.
* *Implementation note*: Prisma maps `BigInt` (`byteSize`) to JS `bigint`; service DTO serializers must cast `Number(artifact.byteSize)` or `.toString()` before `JSON.stringify`.

```prisma
model EegRawArtifact {
  id                  String             @id @default(uuid()) @db.Uuid
  datasetId           String             @db.VarChar(80)
  dataset             EegDataset         @relation(fields: [datasetId], references: [id], onDelete: Restrict)
  uploadedById        String             @db.Uuid
  uploadedBy          User               @relation("EegRawArtifactUploader", fields: [uploadedById], references: [id], onDelete: Restrict)
  format              EegArtifactFormat
  storageProvider     EegStorageProvider @default(LOCAL_PRIVATE)
  storageBucket       String             @db.VarChar(120)
  objectKey           String             @unique @db.VarChar(500)
  originalFilename    String             @db.VarChar(255)
  mimeType            String             @db.VarChar(100)
  byteSize            BigInt
  sha256Checksum      String             @db.VarChar(64)
  encryptionAlgorithm String             @default("AES-256-GCM") @db.VarChar(40)
  kmsKeyVersion       String?            @db.VarChar(80)
  sampleRateHz        Int?
  channelsCount       Int?
  durationSec         Float?
  isTruncated         Boolean            @default(false)
  retentionUntil      DateTime?
  legalHold           Boolean            @default(false)
  purgedAt            DateTime?
  createdAt           DateTime           @default(now())
  updatedAt           DateTime           @updatedAt

  @@index([datasetId, createdAt(sort: Desc)])
  @@index([sha256Checksum])
  @@index([retentionUntil])
}
```

#### F. `Community` & `CommunityMember`

```prisma
model Community {
  id                   String            @id @db.VarChar(80)
  code                 String            @unique @db.VarChar(40)
  name                 String            @db.VarChar(200)
  description          String            @db.Text
  category             CommunityCategory
  specialtyLabel       String            @db.VarChar(160)
  baseMembersCount     Int               @default(0)
  discussionsCount     Int               @default(0)
  activeProtocolsCount Int               @default(0)
  isVerifiedOnly       Boolean           @default(false)
  leadInstitution      String            @db.VarChar(200)
  createdAt            DateTime          @default(now())
  updatedAt            DateTime          @updatedAt

  members CommunityMember[]

  @@index([category, isVerifiedOnly])
}

model CommunityMember {
  id          String              @id @default(uuid()) @db.Uuid
  communityId String              @db.VarChar(80)
  community   Community           @relation(fields: [communityId], references: [id], onDelete: Cascade)
  userId      String              @db.Uuid
  user        User                @relation("UserCommunityMemberships", fields: [userId], references: [id], onDelete: Cascade)
  role        CommunityMemberRole @default(MEMBER)
  joinedAt    DateTime            @default(now())
  createdAt   DateTime            @default(now())
  updatedAt   DateTime            @updatedAt

  @@unique([communityId, userId])
  @@index([userId, joinedAt(sort: Desc)])
  @@index([communityId, role])
}
```

### 4.3 Additions to Existing Models

#### 1. `User` Back-Relations (Safe at Phase 4a)
Append the following 8 back-relations to `model User` (`schema.prisma:224-281`; verified zero overlap with lines `240-278`):

```prisma
  // Proposed Phase 4 back-relations on model User
  eegDatasets                EegDataset[]        @relation("UserEegDatasets")
  eegConsentsGranted         EegConsentGrant[]   @relation("EegConsentOwner")
  eegConsentsReceived        EegConsentGrant[]   @relation("EegConsentGrantee")
  eegConsentsRevoked         EegConsentGrant[]   @relation("EegConsentRevoker")
  eegAccessAuditLogsActed    EegAccessAuditLog[] @relation("EegAuditActor")
  eegAccessAuditLogsTargeted EegAccessAuditLog[] @relation("EegAuditTarget")
  eegRawArtifactsUploaded    EegRawArtifact[]    @relation("EegRawArtifactUploader")
  communityMemberships       CommunityMember[]   @relation("UserCommunityMemberships")
```

#### 2. Deferred Foreign Keys on Existing Tables (Phase 5D Only)
The following FKs and indexes MUST **NOT** be added in Phase 4a. They are deferred to **Phase 5D**, strictly **after** Stage 7/8 backfill verification confirms `0` orphaned `datasetId` values across all 4 tables:

```prisma
// NeuralTrainingSample (schema.prisma:777) — Phase 5D
  datasetId String?     @db.VarChar(80)
  dataset   EegDataset? @relation(fields: [datasetId], references: [id], onDelete: SetNull)
  // Add @@index([datasetId])

// DataBankListing (schema.prisma:813) — Phase 5D
  datasetId String?     @db.VarChar(80)
  dataset   EegDataset? @relation(fields: [datasetId], references: [id], onDelete: SetNull)
  // Add @@index([datasetId])

// ConsultationTicket (schema.prisma:854) — Phase 5D
  datasetId String?     @db.VarChar(80)
  dataset   EegDataset? @relation(fields: [datasetId], references: [id], onDelete: SetNull)
  // Add @@index([datasetId])

// DeviceRecordingSession (schema.prisma:1006-1025) — Phase 5D
  datasetId String?     @db.VarChar(80)
  dataset   EegDataset? @relation(fields: [datasetId], references: [id], onDelete: SetNull)
  // Add @@index([datasetId])
```

**Why Deferred to Phase 5D?**
* Adding `FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id")` before `EegDataset` is populated with `rec-01`, `rec-02`, `rec-03` and any runtime `rec-<8hex>` records will immediately fail `ALTER TABLE ... ADD CONSTRAINT` against seeded `NeuralTrainingSample` (`seed.ts:1082, 1132, 1170, 1209`), `DataBankListing` (`seed.ts:1289, 1315, 1366`), and `ConsultationTicket` (`seed.ts:1462, 1490, 1508`).
* Staging `EegDataset` creation + JSON backfill + orphan audit (`SELECT DISTINCT "datasetId" FROM ... WHERE "datasetId" IS NOT NULL AND NOT EXISTS (...)`) guarantees zero failed migrations and zero unintended data loss; `onDelete: SetNull` protects analytical samples/listings/tickets if a dataset is ever hard-purged outside soft-delete.

---

## 5. Relation, Constraint & Index Matrix

### 5.1 Foreign Key & `onDelete` Policy Table

| Child Model | FK Column | Parent Model (PK) | `onDelete` Policy | Rationale |
| :--- | :--- | :--- | :--- | :--- |
| `EegDataset` | `ownerId` | `User(id)` | `Restrict` | Prevents deleting an owner while clinical EEG datasets exist; use `deletedAt` soft-delete or formal data transfer |
| `EegConsentGrant` | `datasetId` | `EegDataset(id)` | `Restrict` | Preserves legal consent record history for every dataset |
| `EegConsentGrant` | `ownerId` | `User(id)` | `Restrict` | Prevents orphaning grant provenance |
| `EegConsentGrant` | `granteeUserId` | `User(id)` | `Restrict` | Prevents orphaning active/historical professional authorizations |
| `EegConsentGrant` | `policyVersionId` | `ConsentPolicyVersion(id)` | `Restrict` | Policy versions referenced by grants cannot be deleted |
| `EegConsentGrant` | `revokedByUserId` | `User(id)` | `SetNull` | Non-critical revoker reference (audit log retains immutable snapshot) |
| `EegAccessAuditLog` | `datasetId` | `EegDataset(id)` | `Restrict` | **Mandatory**: blocks parent delete before `trg_immutable_eeg_access_audit_log` deadlock |
| `EegAccessAuditLog` | `actorUserId` | `User(id)` | `Restrict` | **Mandatory**: preserves immutable actor link (`actorUsernameSnapshot` also retained) |
| `EegAccessAuditLog` | `targetUserId` | `User(id)` | `Restrict` | **Mandatory**: blocks deleting referenced target user without audit reconciliation |
| `EegAccessAuditLog` | `consentGrantId` | `EegConsentGrant(id)` | `Restrict` | **Mandatory**: audit entry cannot be cascaded or nulled |
| `EegRawArtifact` | `datasetId` | `EegDataset(id)` | `Restrict` | Prevents orphaning encrypted blobs in object storage |
| `EegRawArtifact` | `uploadedById` | `User(id)` | `Restrict` | Preserves uploader accountability for medical artifact provenance |
| `CommunityMember` | `communityId` | `Community(id)` | `Cascade` | Membership rows have no independent lifecycle outside the community |
| `CommunityMember` | `userId` | `User(id)` | `Cascade` | Standard membership cleanup when an account is deleted |
| `NeuralTrainingSample` *(5D)* | `datasetId` | `EegDataset(id)` | `SetNull` | De-identified ML training sample survives dataset archival/purge |
| `DataBankListing` *(5D)* | `datasetId` | `EegDataset(id)` | `SetNull` | Published marketplace listing metadata survives dataset removal |
| `ConsultationTicket` *(5D)* | `datasetId` | `EegDataset(id)` | `SetNull` | Consultation clinical history survives dataset removal |
| `DeviceRecordingSession` *(5D)* | `datasetId` | `EegDataset(id)` | `SetNull` | Hardware session telemetry survives dataset unlinking |

### 5.2 Unique Constraints & Indexes Summary

| Model | Index / Unique Name | Columns & Ordering | Type | Query Pattern Served |
| :--- | :--- | :--- | :--- | :--- |
| `EegDataset` | `EegDataset_ownerId_createdAt_idx` | `(ownerId, createdAt DESC)` | Composite B-Tree | `GET /api/eeg-datasets/my` |
| `EegDataset` | `EegDataset_status_createdAt_idx` | `(status, createdAt DESC)` | Composite B-Tree | Clinical review queue filtering |
| `EegDataset` | `EegDataset_deletedAt_idx` | `(deletedAt)` | B-Tree | Active non-deleted filtering (`WHERE deletedAt IS NULL`) |
| `ConsentPolicyVersion` | `ConsentPolicyVersion_versionCode_key` | `(versionCode)` | Unique | Lookup `v1.0-legacy-json` (`effectiveFrom = 2026-01-01T00:00:00.000Z`) / active policy |
| `ConsentPolicyVersion` | `ConsentPolicyVersion_isActive_effectiveFrom_idx` | `(isActive, effectiveFrom DESC)` | Composite B-Tree | Fetch current active consent policy |
| `EegConsentGrant` | `uq_eeg_consent_active_grant` | `(datasetId, granteeUserId, scope) WHERE status = 'ACTIVE' AND granteeUserId IS NOT NULL` | **Partial Unique (SQL)** | Prevents duplicate active grants to the same professional for the same scope while allowing re-grant after `REVOKED`/`EXPIRED` |
| `EegConsentGrant` | `uq_eeg_consent_active_broad_scope` | `(datasetId, scope) WHERE status = 'ACTIVE' AND granteeUserId IS NULL` | **Partial Unique (SQL)** | At most one active broad grant per dataset & scope |
| `EegConsentGrant` | `EegConsentGrant_datasetId_status_idx` | `(datasetId, status)` | Composite B-Tree | Fetch active consented professionals for a dataset |
| `EegConsentGrant` | `EegConsentGrant_granteeUserId_status_idx` | `(granteeUserId, status)` | Composite B-Tree | `GET /api/eeg-datasets/workspace` |
| `EegConsentGrant` | `EegConsentGrant_ownerId_status_idx` | `(ownerId, status)` | Composite B-Tree | Owner consent dashboard |
| `EegConsentGrant` | `EegConsentGrant_expiresAt_idx` | `(expiresAt)` | B-Tree | Expiry sweep worker |
| `EegAccessAuditLog` | `EegAccessAuditLog_legacyEntryId_key` | `(legacyEntryId)` | Unique | Idempotent JSON backfill (`hist-01`..`hist-04`) |
| `EegAccessAuditLog` | `EegAccessAuditLog_datasetId_occurredAt_idx` | `(datasetId, occurredAt DESC)` | Composite B-Tree | Recent 100 `accessHistory` projection |
| `EegAccessAuditLog` | `EegAccessAuditLog_actorUserId_occurredAt_idx` | `(actorUserId, occurredAt DESC)` | Composite B-Tree | Actor compliance audit |
| `EegAccessAuditLog` | `EegAccessAuditLog_action_occurredAt_idx` | `(action, occurredAt DESC)` | Composite B-Tree | Action-type forensics |
| `EegRawArtifact` | `EegRawArtifact_objectKey_key` | `(objectKey)` | Unique | Object storage key deduplication |
| `EegRawArtifact` | `EegRawArtifact_datasetId_createdAt_idx` | `(datasetId, createdAt DESC)` | Composite B-Tree | Latest artifact lookup per dataset |
| `EegRawArtifact` | `EegRawArtifact_sha256Checksum_idx` | `(sha256Checksum)` | B-Tree | Integrity / duplicate payload verification |
| `EegRawArtifact` | `EegRawArtifact_retentionUntil_idx` | `(retentionUntil)` | B-Tree | Retention & purge scheduler |
| `Community` | `Community_code_key` | `(code)` | Unique | Lookup by `BRD-NEURO-01`, etc. |
| `Community` | `Community_category_isVerifiedOnly_idx` | `(category, isVerifiedOnly)` | Composite B-Tree | `GET /api/communities?category=...` |
| `CommunityMember` | `CommunityMember_communityId_userId_key` | `(communityId, userId)` | Unique | Idempotent join (`ON CONFLICT DO NOTHING`) |
| `CommunityMember` | `CommunityMember_userId_joinedAt_idx` | `(userId, joinedAt DESC)` | Composite B-Tree | User's joined communities lookup |
| `CommunityMember` | `CommunityMember_communityId_role_idx` | `(communityId, role)` | Composite B-Tree | Moderator/Lead lookup per community |

---

## 6. Companion Raw PostgreSQL SQL (Triggers, `CHECK` Constraints & Partial Unique Indexes)

Prisma SDL does not natively express partial unique indexes (`WHERE ...`), `CHECK` constraints, or PL/pgSQL triggers. The Phase 4a migration SQL MUST append the following statements after Prisma-generated DDL:

```sql
-- ===========================================================================
-- Phase 4a Companion PostgreSQL Constraints & Triggers (DESIGN SPEC ONLY)
-- ===========================================================================

-- 1. Partial Unique Indexes on EegConsentGrant
CREATE UNIQUE INDEX "uq_eeg_consent_active_grant"
  ON "EegConsentGrant" ("datasetId", "granteeUserId", "scope")
  WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NOT NULL;

CREATE UNIQUE INDEX "uq_eeg_consent_active_broad_scope"
  ON "EegConsentGrant" ("datasetId", "scope")
  WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NULL;

-- 2. CHECK Constraints on EegConsentGrant
ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_no_self_grant"
  CHECK ("granteeUserId" IS NULL OR "ownerId" <> "granteeUserId");

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_grantee_required_for_named_scopes"
  CHECK (
    "scope" IN ('RESEARCH_DEIDENTIFIED', 'AI_TRAINING')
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

-- 3. CHECK Constraints on EegDataset & EegRawArtifact & Community
ALTER TABLE "EegDataset"
  ADD CONSTRAINT "eeg_dataset_positive_dimensions"
  CHECK (
    "channelsCount" > 0
    AND ("samplingRateHz" IS NULL OR "samplingRateHz" > 0)
    AND ("durationSec" IS NULL OR "durationSec" >= 0)
  );

ALTER TABLE "EegRawArtifact"
  ADD CONSTRAINT "eeg_raw_artifact_non_negative_size"
  CHECK ("byteSize" >= 0);

ALTER TABLE "Community"
  ADD CONSTRAINT "community_non_negative_counts"
  CHECK (
    "baseMembersCount" >= 0
    AND "discussionsCount" >= 0
    AND "activeProtocolsCount" >= 0
  );

-- 4. Append-Only Immutability Trigger on EegAccessAuditLog
-- Matches precedent: trg_immutable_credit_transaction (20261118100000_fintech_ledger_and_payments)
-- Note: Row-level BEFORE UPDATE OR DELETE triggers do NOT block TRUNCATE TABLE ... CASCADE
-- in server/tests/helpers.ts:26.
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
