# Phase 5C Repository Architecture: Abstraction, Feature-Flagged Persistence & Shadow Verification

> **STATUS: PHASE 5C COMPLETE — DEFAULT RUNTIME BACKEND REMAINS `json`**
>
> This specification documents the hexagonal repository abstraction layer (`server/src/modules/state-store/`), domain-only DTO boundaries, RBAC/ABAC authorization separation, feature-flag resolution (`STATE_STORE_BACKEND`, `STATE_STORE_POSTGRES_OPT_IN`, `STATE_STORE_SHADOW_LOG_LIMIT`), startup schema validation, and non-blocking `shadow_verify` read comparison architecture.

**Document ID:** `NL-ARCH-P5C-ARCH-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Runtime Default:** `STATE_STORE_BACKEND=json` (`STATE_STORE_POSTGRES_OPT_IN=false`, `STATE_STORE_SHADOW_LOG_LIMIT=50`)

---

## 1. Dependency Flow & Hexagonal Boundary

Application services own authentication lookups, RBAC/ABAC checks, and HTTP DTO projection, while delegating persistence solely through the typed domain ports (`IEegDatasetRepository`, `ICommunityRepository`) resolved by `state-store.registry.ts`.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Routes["Express Routes<br/>eeg-access.routes.ts<br/>communities.routes.ts"] --> Services["Domain Services (RBAC / ABAC)<br/>eeg-access.service.ts<br/>communities.service.ts"]
    Services --> Registry["Registry & Factory<br/>state-store.registry.ts"]
    Config["Feature Flag Config<br/>state-store.config.ts<br/>env.ts / index.ts"] --> Registry

    Registry -->|"STATE_STORE_BACKEND=json"| JsonAdapters["JsonEegDatasetRepository<br/>JsonCommunityRepository"]
    Registry -->|"STATE_STORE_BACKEND=shadow_verify"| ShadowAdapters["ShadowVerifying*Repository<br/>(Primary JSON + Shadow Read PG)"]
    Registry -->|"STATE_STORE_BACKEND=postgres<br/>(Explicit Opt-In)"| PrismaAdapters["PrismaEegDatasetRepository<br/>PrismaCommunityRepository"]

    JsonAdapters --> JsonFiles["server/storage/state/*.json<br/>(eeg_datasets.json, communities.json)"]
    ShadowAdapters -->|"Read & All Writes"| JsonAdapters
    ShadowAdapters -.->|"Read-Only Shadow Compare"| PrismaAdapters
    PrismaAdapters --> PgDb["PostgreSQL 16<br/>(Phase 5A Relational Tables)"]
```

**Architectural Invariants:**
1. **Unidirectional Dependency:** Routes call services; services depend exclusively on `IEegDatasetRepository` / `ICommunityRepository` interfaces and `getEegDatasetRepository()` / `getCommunityRepository()` accessors. Services never import `Json*Repository`, `Prisma*Repository`, or `ShadowVerifying*Repository`.
2. **Zero Prisma Leakage:** Neither `IEegDatasetRepository` nor `ICommunityRepository` exposes `@prisma/client` model payloads, `Prisma.TransactionClient`, or database row types. All repository methods accept and return plain domain DTOs (`EegDatasetRecord`, `CommunityDomainRecord`).
3. **Zero Silent Fallback:** Selecting `postgres` instantiates `PrismaEegDatasetRepository` and `PrismaCommunityRepository` directly (`state-store.registry.ts:L68-L74`) with no `try/catch` fallback to JSON.

---

## 2. Repository Interface Contracts & Domain DTOs

### 2.1 `IEegDatasetRepository` ([eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts))

**Domain DTOs (`L1-L89`):**
- `ConsentedProfessionalEntry`: `{ userId, username, displayName, title, specialty, grantedAt }`
- `EegAccessHistoryEntry`: `{ id, action, actorUsername, actorDisplayName, targetProfessional?, timestamp, note }` where `action` is `'DATASET_REGISTERED' | 'CONSENT_GRANTED' | 'CONSENT_REVOKED' | 'DATASET_ACCESSED'`
- `EegDatasetRecord`: `{ id, ownerId, ownerUsername, patientCode, title, date, duration, samplingRate, channelsCount, montage, filter, status, clinicalNote, consentedProfessionals, accessHistory }` where `status` is `'RAW_RECORDING' | 'REVIEW_PENDING' | 'ANALYZED' | 'ARCHIVED'`
- `DatasetActorRef`: `{ id, username, displayName }`
- Typed Mutation Inputs: `CreateEegDatasetRepoInput`, `RecordEegAccessRepoInput`, `GrantEegConsentRepoInput`, `RevokeEegConsentRepoInput`

| Method Signature | Semantics & Return Contract |
| :--- | :--- |
| `readonly adapterName: string` | Adapter identifier (`'json'`, `'prisma'`, or `'shadow_verify'`) |
| `listByOwner(owner: { id: string; username: string }): Promise<EegDatasetRecord[]>` | Returns non-deleted datasets owned by `owner.id` or `owner.username` |
| `listAccessibleByProfessional(professional: { id: string; username: string }): Promise<EegDatasetRecord[]>` | Returns datasets owned by the professional or holding an active non-expired consent for `professional` |
| `findById(datasetId: string): Promise<EegDatasetRecord \| null>` | Retrieves a single non-deleted dataset record or `null` |
| `create(input: CreateEegDatasetRepoInput): Promise<EegDatasetRecord>` | Atomically persists the dataset and initial `DATASET_REGISTERED` audit history entry |
| `recordProfessionalAccess(input: RecordEegAccessRepoInput): Promise<EegDatasetRecord>` | Appends a `DATASET_ACCESSED` audit entry; throws `notFound` (`404`) if missing |
| `grantConsent(input: GrantEegConsentRepoInput): Promise<EegDatasetRecord>` | Idempotently grants `CLINICAL_REVIEW` consent and records `CONSENT_GRANTED` audit entry |
| `revokeConsent(input: RevokeEegConsentRepoInput): Promise<EegDatasetRecord>` | Marks active consent `REVOKED` (or removes from active list) and records `CONSENT_REVOKED` audit entry |
| `resetForTesting?(): void` | Optional in-memory/file test reset hook implemented by JSON and shadow wrappers |

### 2.2 `ICommunityRepository` ([community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/community.repository.ts))

**Domain DTOs (`L1-L18`):**
- `CommunityCategory`: `'clinical' | 'research' | 'patient' | 'general'`
- `CommunityDomainRecord`: `{ id, code, name, description, category, specialtyLabel, baseMembersCount, discussionsCount, activeProtocolsCount, isVerifiedOnly, leadInstitution, memberUsernames, memberUserIds, dynamicMembersCount }`

| Method Signature | Semantics & Return Contract |
| :--- | :--- |
| `readonly adapterName: string` | Adapter identifier (`'json'`, `'prisma'`, or `'shadow_verify'`) |
| `listAll(query?: { category?: string; q?: string }): Promise<CommunityDomainRecord[]>` | Lists communities filtered by `category` (ignoring `'all'`) and case-insensitive substring `q` across `name`, `description`, `specialtyLabel`, and `code` |
| `findById(communityId: string): Promise<CommunityDomainRecord \| null>` | Retrieves a single community by primary key or `null` |
| `addMember(communityId: string, user: { id: string; username: string }): Promise<CommunityDomainRecord>` | Idempotently adds user membership; throws `notFound` (`404`) if community does not exist |
| `removeMember(communityId: string, user: { id: string; username: string }): Promise<CommunityDomainRecord>` | Removes user membership; throws `notFound` (`404`) if community does not exist |
| `resetForTesting?(): void` | Optional test reset hook |

---

## 3. Authorization Boundary Design (RBAC / ABAC Separation)

**Repositories are strictly storage adapters and NEVER enforce RBAC or ABAC policies.** All identity validation, professional verification checks, ownership assertions, and consent enforcement remain in the service layer:

| Layer | File | Enforced Policies & Error Codes |
| :--- | :--- | :--- |
| **EEG Service** | [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | `assertDatasetOwnershipForListing` (`403 DATA_OWNER_CONSENT_REQUIRED`, `L30-L50`), `getWorkspaceDatasetsForProfessional` (`assertVerifiedProfessional`, `L129-L138`), `getDatasetByIdWithConsentCheck` (`isDataOwner` OR `assertVerifiedProfessional` + `hasActiveConsent`, `403 EEG_CONSENT_REQUIRED`, `L143-L179`), `grantDatasetConsent` (`403 ONLY_DATA_OWNER_CAN_MANAGE_CONSENT`, `400 TARGET_NOT_VERIFIED_PROFESSIONAL`, `L185-L251`), `revokeDatasetConsent` (`403 ONLY_DATA_OWNER_CAN_MANAGE_CONSENT`, `L257-L298`) |
| **Community Service** | [communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts) | `listCommunities` (validates `prisma.user.findUnique`, maps `membersCount = baseMembersCount + dynamicMembersCount` & `isMember`, `L81-L91`), `joinCommunity` (`assertVerifiedProfessional` when `rec.isVerifiedOnly === true`, `L98-L118`), `leaveCommunity` (`L123-L139`) |
| **Repositories** | `json-*.ts`, `prisma-*.ts` | Pure persistence, atomic writes/transactions, structural validation, and `404 notFound` when target entity ID does not exist |

---

## 4. Adapter Responsibilities & Capability Differences Matrix

### 4.1 Adapter Implementation Summary

| Adapter | File | Persistence & Concurrency Mechanism |
| :--- | :--- | :--- |
| `JsonEegDatasetRepository` | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) | In-memory `Map<string, EegDatasetRecord>` backed by `server/storage/state/eeg_datasets.json`; serialized async `persistQueue` writing `<file>.<pid>.<uuid>.tmp` + atomic `renameSync` / `fs.promises.rename`; strict `validateDatasetRecordStructure()` with `onMalformedRecord` callback (`L176-L212`, `L247-L259`). |
| `JsonCommunityRepository` | [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts) | In-memory `Map<string, StoredCommunityRecord>` backed by `server/storage/state/communities.json`; serialized `persistQueue` + atomic temp-file rename; `validateCommunityRecordStructure()` (`L170-L223`); `dynamicMembersCount` computed from deduplicated `memberUsernames` + `memberUserIds` (`L36-L38`). |
| `PrismaEegDatasetRepository` | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) | Atomic `prismaClient.$transaction` across `EegDataset`, `ConsentPolicyVersion` (`v1.0-legacy-json` upsert at `L156-L170`), `EegConsentGrant`, and append-only `EegAccessAuditLog`; filters `deletedAt: null` and active non-expired grants (`status: 'ACTIVE'`, `expiresAt IS NULL OR > now`); parses `durationSec` / `samplingRateHz` (`L38-L62`). |
| `PrismaCommunityRepository` | [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts) | Maps `CommunityCategory` (`clinical`/`research`/`patient`/`general` <-> `CLINICAL`/`RESEARCH`/`PATIENT`/`GENERAL`); transactional `upsert` on `CommunityMember` (`role: 'MEMBER'`, `L120-L130`) and `deleteMany` (`L153-L155`) using `communityId_userId` unique index. |

### 4.2 Explicit Capability Differences Matrix

| Dimension | JSON Adapters (`Json*Repository`) | PostgreSQL Adapters (`Prisma*Repository`) | Shadow / Phase 5C Reconciliation Handling |
| :--- | :--- | :--- | :--- |
| **Access History Cap** | Enforces `MAX_ACCESS_HISTORY_ENTRIES = 100` (`capAccessHistory`, `json-eeg-dataset.repository.ts:L16, L25-L34`) | Unbounded append-only `EegAccessAuditLog` protected by DB immutability trigger (`IMMUTABLE_EEG_AUDIT_VIOLATION`) | Normalized comparison compares exact entry IDs (`legacyEntryId ?? id`) while Phase 5C remains `<100` entries; Phase 5D retires JSON cap |
| **User Identifier Format** | Seeded fixtures use synthetic strings (`seed-owner-hoa`, `seed-dr-minh`, `seed-prof-lan`, `seed-owner-tuan`); community seeds store `memberUsernames` with `memberUserIds: []` | Strictly relational `@db.Uuid` foreign keys (`ownerId`, `granteeUserId`, `CommunityMember.userId`) | `shadow-verifier.ts` normalizes ownership and consents by lowercase `username` and community membership by lowercase `memberUsernames` set + `baseMembersCount + dynamicMembersCount` |
| **Consent Scope & Lifecycle** | Flat `consentedProfessionals[]` array; single implicit review scope; revocation deletes array entry | `EegConsentGrant` supports `scope` (`CLINICAL_REVIEW` in Phase 5C), `policyVersionId`, `expiresAt`, and preserves `REVOKED` rows with `revokedAt` / `revokedByUserId` | `PrismaEegDatasetRepository` filters `status: 'ACTIVE'` & non-expired grants and maps `LEGACY_AUDIT_ACTIONS` (`DATASET_REGISTERED`, `CONSENT_GRANTED`, `CONSENT_REVOKED`, `DATASET_ACCESSED`) |
| **Community Member Metadata** | Flat `memberUsernames[]` / `memberUserIds[]` without roles or timestamps | `CommunityMember` tracks `role` (`MEMBER` / `MODERATOR` / `LEAD`) and `joinedAt` | Phase 5C `addMember()` inserts `role: 'MEMBER'`; DTO shape (`CommunityItemDto`) stays unchanged |
| **Unimplemented Route Methods** | No dataset `PATCH`/`DELETE` or community `POST`/`GET /:id` routes exist in the app | `deletedAt` filter (`deletedAt: null`) & `findById` exist defensively in adapters | Intentionally omitted from `IEegDatasetRepository` / `ICommunityRepository` write mutations until product routes require them |

---

## 5. Feature-Flag Semantics, Startup Validation & Shadow Verification

### 5.1 Feature Flags ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts))

| Environment Variable | Valid Values | Default | Guardrails & Rejection Error Codes |
| :--- | :--- | :--- | :--- |
| `STATE_STORE_BACKEND` | `'json' \| 'shadow_verify' \| 'postgres'` | `'json'` (unset or whitespace) | Rejects unknown values with `INVALID_STATE_STORE_BACKEND`; `shadow_verify` requires `DATABASE_URL` (`SHADOW_VERIFY_DATABASE_URL_REQUIRED`) |
| `STATE_STORE_POSTGRES_OPT_IN` | `'true' \| 'false'` | `false` | Rejects non-boolean strings with `INVALID_STATE_STORE_POSTGRES_OPT_IN`; `postgres` requires `'true'` (`POSTGRES_BACKEND_OPT_IN_REQUIRED`), non-empty `DATABASE_URL` (`POSTGRES_DATABASE_URL_REQUIRED`), and blocks `NODE_ENV=production` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) |
| `STATE_STORE_SHADOW_LOG_LIMIT` | Integer `1..1000` | `50` | Rejects non-integers or out-of-range values with `INVALID_STATE_STORE_SHADOW_LOG_LIMIT` |

### 5.2 Startup Validation (`validateStateStoreStartup`)

Executed during server boot in [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L12-L17):
- **`json` mode:** No-op returning `{ backend: 'json', verifiedTables: [] }`.
- **`shadow_verify` / `postgres` mode:** Queries `pg_tables WHERE schemaname = 'public'` and verifies all 6 `REQUIRED_PHASE5A_TABLES` (`EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, `CommunityMember`). Fails closed with `STATE_STORE_SCHEMA_MISSING` if any table is missing or the DB query fails.

### 5.3 Shadow Verification Architecture ([shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts))

1. **Correlation Tracking:** Express middleware in [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L67-L70) wraps every HTTP request in `runWithCorrelationId(req.header('x-request-id') || randomUUID(), next)` backed by `AsyncLocalStorage<string>`.
2. **Primary-Only Writes & Immutable Responses:** Write methods (`create`, `recordProfessionalAccess`, `grantConsent`, `revokeConsent`, `addMember`, `removeMember`) delegate exclusively to the JSON primary repository (**zero dual-write**). Read methods clone the primary output via `structuredClone(...)` prior to shadow comparison so shadow logic cannot mutate the caller's response, and swallow shadow exceptions into `SHADOW_READ_ERROR` telemetry.
3. **All 9 `ShadowMismatchCategory` Values (`L25-L34`):**
   - `MISSING_IN_POSTGRES` — record exists in JSON primary, absent in PostgreSQL shadow
   - `EXTRA_IN_POSTGRES` — record exists in PostgreSQL shadow, absent in JSON primary
   - `OWNERSHIP_MISMATCH` — normalized `ownerUsername` differs
   - `CONSENT_MISMATCH` — normalized consented grantee username sets differ
   - `MEMBERSHIP_MISMATCH` — normalized `memberUsernames` sets or `baseMembersCount + dynamicMembersCount` totals differ
   - `TIMESTAMP_MISMATCH` — display `date`, consent `grantedAt`, or audit entry `timestamp` differs after ISO normalization
   - `METADATA_MISMATCH` — scalar dataset fields (`title`, `duration`, `samplingRate`, `channelsCount`, `montage`, `filter`, `status`) or community fields (`code`, `name`, `category`, `specialtyLabel`, `baseMembersCount`, `discussionsCount`, `activeProtocolsCount`, `isVerifiedOnly`, `leadInstitution`) differ
   - `AUDIT_HISTORY_MISMATCH` — `accessHistory` entry ID sets, `action`, or `actorUsername` differ
   - `SHADOW_READ_ERROR` — exception thrown during PostgreSQL shadow read (logged with `err.name` only)
4. **Privacy-Safe Bounded Logging (`ShadowVerificationTelemetry`):** Sliding 60-second window capped at `maxLogsPerMinute` (`50` default), incrementing `suppressedLogs` when exceeded. Logs omit `clinicalNote`, `patientCode`, `note`, emails, and secrets; shadow error details log `err.name` only rather than raw error strings.
