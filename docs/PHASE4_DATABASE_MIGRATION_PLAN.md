# Phase 4 Database Migration Plan: JSON State Consolidation, Repository Abstraction & EEG Raw Storage Strategy

> **STATUS: STRICTLY DESIGN-ONLY ARTIFACT — ZERO RUNTIME OR SCHEMA MUTATIONS EXECUTED**
> No files in `server/prisma/`, `server/storage/state/`, `server/src/`, `client/src/`, `mobile/`, or any live PostgreSQL database have been modified. Implementation of Phase 5 requires explicit stakeholder approval against this plan and its companion artifacts.

**Document ID:** `NL-ARCH-P4-PLAN-001`
**Target System:** NeuroLink Unified Platform (`Express 5.3.0` + `Prisma 6.19.3` + `PostgreSQL 16` + `React/Vite` + `qEEG Python/TS`)
**Companion Documents:**
- `docs/PHASE4_PRISMA_SCHEMA_PROPOSAL.md` *(companion schema specification)*
- `docs/PHASE4_JSON_TO_POSTGRES_MAPPING.md` *(companion field-level ETL mapping)*
- [PHASE4_MIGRATION_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_MIGRATION_RISK_REGISTER.md) *(companion risk matrix & Go/No-Go gates)*

---

## 1. Executive Summary & Requirements Scope

### 1.1 Problem Statement
NeuroLink currently operates a **dual-store persistence architecture**: core domain entities (users, sessions, verification dossiers, neural training samples, DataBank listings, consultations, wallets, chained credit ledgers, and hardware telemetry) reside in **PostgreSQL 16 via Prisma 6** (`server/prisma/schema.prisma`), whereas two security-critical state domains—**personal EEG dataset access/consent** and **communities/specialty boards**—remain persisted in process-local `Map` structures backed by synchronous JSON flat files:
1. `server/storage/state/eeg_datasets.json` (`4,976 B`), managed by `server/src/modules/eeg/eeg-access.service.ts` (`L1-559`) and exposed via `server/src/modules/eeg/eeg-access.routes.ts` (`L1-99`).
2. `server/storage/state/communities.json` (`4,064 B`), managed by `server/src/modules/communities/communities.service.ts` (`L1-341`) and exposed via `server/src/modules/communities/communities.routes.ts` (`L1-47`).

This split introduces cross-store partial failures (`POST /api/qeeg/save-to-platform`), missing foreign-key integrity (`NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`), silent write error swallowing, audit log truncation (`MAX_ACCESS_HISTORY_ENTRIES = 100`), synchronous file-rewrite amplification on `GET /api/eeg-datasets/:id`, and multi-process split-brain drift.

### 1.2 Functional & Non-Functional Requirements (NFRs)

| Category | Requirement | Target / Constraint | Verification Basis |
| :--- | :--- | :--- | :--- |
| **Atomicity & Consistency** | Single ACID transaction across EEG dataset creation, consent changes, and Neural DB sample registration | 0 split-brain partial writes on `POST /api/qeeg/save-to-platform` | `prisma.$transaction` integration tests |
| **Audit Immutability** | Unbounded, append-only EEG access & consent audit trail | 0 silent truncations (`MAX_ACCESS_HISTORY_ENTRIES = 100` eliminated); row-level `BEFORE UPDATE/DELETE` trigger | PostgreSQL trigger tests & staging parity |
| **Backward Compatibility** | Preserve existing REST DTO contracts and seed identifiers (`rec-01..03`, `comm-01..06`) | 100% pass rate on all 5 existing Vitest suites + 0 frontend regressions | Supertest API contract + Playwright E2E |
| **Zero-Downtime Cutover** | Feature-flagged storage backend (`json` / `shadow_verify` / `postgres`) with reversible rollback | Cutover freeze <= 5 min; Rollback RTO <= 10 min; RPO = 0 for pre-cutover snapshot | Dry-run timing & reverse-export script |
| **Raw EEG Scalability** | Decouple raw multi-channel EEG signal files from PostgreSQL relational tables | Support 1 hr (`28.8 MB` EDF+ / `149.8 MB` CSV) to 24 hr (`691.2 MB` EDF+ / `3.59 GB` CSV) without DB/OOM bloat | Disk streaming + SHA-256 + Object Storage |

---

## 2. Current Architecture vs. Target Architecture

### 2.1 Current Dual-Store Architecture (As-Is)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Client["Web / Mobile Clients<br/>(EEGHub, Workspace, Communities,<br/>DataBank, Consultations, Search)"] --> API["Express 5 API<br/>(server/src/app.ts)"]

    API --> EegSvc["eeg-access.service.ts<br/>(Process-local Map)"]
    API --> CommSvc["communities.service.ts<br/>(Process-local Map)"]
    API --> QeegRt["qeeg.routes.ts<br/>(/save-to-platform)"]
    API --> CoreSvc["DataBank / Consultations /<br/>NeuralDB / Verification"]

    QeegRt -->|"Write 1: Uncoordinated"| EegSvc
    QeegRt -->|"Write 2: Uncoordinated"| CoreSvc
    CoreSvc -->|"Unvalidated datasetId string"| PG[("PostgreSQL 16<br/>(Prisma 6)")]
    EegSvc -->|"Read User / VerifiedProfile"| PG
    CommSvc -->|"Read User / VerifiedProfile"| PG

    EegSvc -->|"writeFileSync + renameSync<br/>(Swallowed catch)"| EegJson["eeg_datasets.json<br/>(4,976 B)"]
    CommSvc -->|"writeFileSync + renameSync<br/>(Swallowed catch)"| CommJson["communities.json<br/>(4,064 B)"]
```

### 2.2 Target Modular Monolith Architecture (To-Be)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Client["Web / Mobile Clients"] --> API["Express 5 API<br/>(Routes & Zod Validation)"]
    API --> Svc["Domain Services<br/>(EEG Access, Communities,<br/>qEEG, DataBank, Consultations)"]

    Svc --> RepoIfc["Repository Interfaces<br/>(IEegDatasetRepository,<br/>ICommunityRepository)"]
    RepoIfc -->|"STATE_STORE_BACKEND=json<br/>(Emergency Fallback)"| JsonRepo["JsonState*Repository"]
    RepoIfc -->|"STATE_STORE_BACKEND=postgres<br/>(Target Production)"| PrismaRepo["Prisma*Repository<br/>(ACID $transaction)"]

    JsonRepo --> LegacyJson["Legacy JSON Files<br/>(.archived post-cutover)"]
    PrismaRepo --> PG[("PostgreSQL 16<br/>Metadata, Consent Grants,<br/>Immutable Audit Log, Communities")]

    Svc -->|"Authorized Stream /<br/>Short-TTL Presigned URL"| RawStore["Private Raw EEG Storage<br/>(Stage 1: server/storage/eeg_raw<br/>Stage 2: S3 / Cloudflare R2)"]
    RawStore -.->|"SHA-256 + Size +<br/>Encryption Key Ref"| PG
```

### 2.3 Key Architectural Decision Records (ADRs)

#### ADR-001: Consolidate Dual-Store JSON State into PostgreSQL 16 via Repository Abstraction
- **Status:** Proposed (Phase 4 Design)
- **Context:** `eeg-access.service.ts` and `communities.service.ts` store mutable state in Node.js process-local `Map` instances flushed synchronously to JSON files (`server/storage/state/*.json`), while `qeeg.routes.ts:427-441` performs two uncoordinated writes across JSON and PostgreSQL.
- **Decision:** Introduce `IEegDatasetRepository` and `ICommunityRepository` abstractions backed by `Prisma*Repository` implementations using PostgreSQL 16 ACID transactions (`prisma.$transaction`), gated behind `STATE_STORE_BACKEND=json|shadow_verify|postgres`. Preserve existing string IDs (`rec-01..03`, `comm-01..06`) to avoid breaking cross-table references and Web URLs.
- **Alternatives Considered:**
  1. *Big-bang direct Prisma rewrite in service layer without feature flag* — rejected because it eliminates instant post-cutover rollback capability and prevents shadow parity verification.
  2. *Keep JSON with `flock` file locking* — rejected because it fails across multiple server instances, provides no relational FK integrity with `User`/`NeuralTrainingSample`, and silently truncates history.
- **Consequences & Trade-offs:** Adds a thin repository interface layer and a temporary `shadow_verify` harness during Phase 5 transition, in exchange for full ACID atomicity, relational integrity, and zero-downtime rollback readiness.

#### ADR-002: Enforce Consent Policy Versioning & Immutable Audit Log Trigger
- **Status:** Proposed (Phase 4 Design)
- **Context:** Legacy JSON consents (`consentedProfessionals`) store no `scope`, `purpose`, `expiresAt`, or policy version, and `accessHistory` lacks `actorUserId` and truncates at 100 entries (`capAccessHistory`, `eeg-access.service.ts:58-62`).
- **Decision:** Model explicit `EegConsentGrant` rows linked to a seeded `ConsentPolicyVersion` (`'v1.0-legacy-json'` for migrated records, defaulting conservatively to `CLINICAL_REVIEW` scope—never automatically granting `RESEARCH_DEIDENTIFIED` or `MARKETPLACE_LISTING`). Enforce append-only semantics on `EegAccessAuditLog` via a PostgreSQL row-level `BEFORE UPDATE OR DELETE` trigger (which permits `TRUNCATE` in test resets).
- **Alternatives Considered:**
  1. *Application-only append enforcement* — rejected because manual SQL or buggy service code could mutate clinical access history.
  2. *Auto-promoting legacy consents to all scopes* — rejected as a severe privacy/governance violation.
- **Consequences & Trade-offs:** Requires explicit `ConsentPolicyVersion` bootstrap prior to data import and conservative UI/API scope checks; guarantees medical-grade auditability.

#### ADR-003: Two-Stage Raw EEG Storage Separation (Local Streaming -> S3/R2 Object Storage)
- **Status:** Proposed (Phase 4 Design)
- **Context:** Empirical measurement of `qeeg_service/sample_data/ads1299_500hz_sample.csv` (`1,248,210 B` for 30s @ 8ch 500 Hz = `41,607 B/s`) demonstrates that 1 hr to 24 hr recordings reach `149.8 MB`–`3.59 GB` (CSV) or `28.8 MB`–`691.2 MB` (EDF+). Meanwhile, `server/package.json:21-45` contains zero S3/R2 SDKs, `env.ts:32` caps `MAX_UPLOAD_MB` at 5 MB (max 20 MB), and `app.ts:93` caps `express.json` at 2 MB.
- **Decision:** Never store raw EEG signal payloads in PostgreSQL `bytea`/`TEXT`. Store only cryptographic metadata (`EegRawArtifact` with `sha256Checksum`, `byteSize`, `storageProvider`, `storageBucket`, `objectKey`, `format`, `encryptionAlgorithm`, `kmsKeyVersion`, `retentionUntil`, `legalHold`, `purgedAt`) in PostgreSQL, and execute a two-stage storage rollout: Stage 1 (private local disk streaming in `server/storage/eeg_raw` with AES-256-GCM envelope encryption), Stage 2 (S3/Cloudflare R2 with SSE-KMS and short-TTL presigned URLs gated by `EegConsentGrant`).
- **Alternatives Considered:**
  1. *Store raw CSV/EDF+ blobs in PostgreSQL TOAST/Large Objects* — rejected due to WAL amplification, vacuum overhead, `pg_dump` bottlenecks, and 5x–10x managed DB storage cost.
  2. *Immediate S3-only dependency before local staging* — rejected because `server/package.json` lacks object-storage dependencies and local/CI environments must run without cloud credentials.
- **Consequences & Trade-offs:** Preserves local/offline testability while establishing a clean `IArtifactStorage` abstraction ready for S3/R2 cutover.

---

## 3. Task A — Complete JSON Data Audit Summary

### 3.1 Inventory & Byte-Size Audit

| File Path | Size (Bytes) | Top-Level Records | Nested Sub-Records | Owning Service & Routes | Persistence Mechanism |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `server/storage/state/eeg_datasets.json` | `4,976 B` | `3` datasets (`rec-01`, `rec-02`, `rec-03`) | `4` `consentedProfessionals`; `4` `accessHistory` (`hist-01..04`) | `server/src/modules/eeg/eeg-access.service.ts` (`L1-559`), `eeg-access.routes.ts` (`L1-99`) | Process-local `Map` (`datasetStore`) + `fs.writeFileSync` + `fs.renameSync` (`L69-84`) |
| `server/storage/state/communities.json` | `4,064 B` | `6` communities (`comm-01..06`) | `6` username memberships (`memberUsernames`); `0` `memberUserIds` | `server/src/modules/communities/communities.service.ts` (`L1-341`), `communities.routes.ts` (`L1-47`) | Process-local `Map` (`communityStore`) + `fs.writeFileSync` + `fs.renameSync` (`L75-94`) |

### 3.2 Confirmed Data & Implementation Anomalies

#### A. `eeg_datasets.json` & `eeg-access.service.ts` Anomalies
1. **Silently Swallowed Write & Parse Errors:** `persistDatasetStore()` (`L69-84`) wraps `fs.writeFileSync` and `fs.renameSync` in an empty `catch {}` block, risking silent data loss under disk-full, EPERM, or Windows AV file-lock conditions; `ensureDefaultsSeeded()` (`L218-248`) clears `datasetStore` and silently falls back to defaults on any `JSON.parse` error.
2. **Test-Mode Persistence Bypass:** `isPersistenceEnabled()` (`L54-56`) disables disk persistence whenever `NODE_ENV === 'test'`, diverging test execution paths from production I/O semantics.
3. **Non-UUID Seed Identifiers & Username Fallback:** Seed records use synthetic owner/grantee IDs (`seed-owner-hoa`, `seed-owner-tuan`, `seed-dr-minh`, `seed-prof-lan`) that do not match PostgreSQL `User.id` UUIDs. Ownership (`isDataOwner`, `L264-266`) and consent (`hasActiveConsent`, `L292-299`) succeed only via mutable `username` fallback (`hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan`).
4. **Missing `actorUserId` & Silent History Truncation:** `EegAccessHistoryEntry` (`L17-25`) stores `actorUsername` and `actorDisplayName` without `actorUserId` FK. `capAccessHistory()` (`L58-62`) truncates `accessHistory.length = 100` (`MAX_ACCESS_HISTORY_ENTRIES = 100`), violating medical audit retention requirements.
5. **Missing Genesis Events (`rec-02`, `rec-03`):** `rec-01` contains `hist-01` (`DATASET_REGISTERED`), whereas `rec-02` (`L166-176`) and `rec-03` (`L203-213`) start directly with `CONSENT_GRANTED` (`hist-03`, `hist-04`) and have no `DATASET_REGISTERED` record.
6. **Date Format Drift:** Seed records store `date` as `"DD/MM/YYYY HH:mm"` (e.g., `"04/11/2026 09:15"`), whereas runtime `createPersonalDataset()` (`L341`) writes `new Date().toLocaleDateString('vi-VN')` (date-only string without time, locale-dependent).
7. **Read Endpoint Write Amplification:** `getDatasetByIdWithConsentCheck()` (`L394-431`) for `GET /api/eeg-datasets/:id` mutates `accessHistory` (`DATASET_ACCESSED`) and synchronously serializes and rewrites the entire `eeg_datasets.json` file on every professional view.
8. **TOCTOU & Multi-Process Drift:** Because `datasetStore` is in-memory and `await prisma.user.findUnique(...)` yields the event loop inside `grantDatasetConsent` (`L446`) and `revokeDatasetConsent` (`L521`), concurrent requests or multi-worker deployments can interleave stale reads and overwrite each other's `renameSync` outputs.

#### B. `communities.json` & `communities.service.ts` Anomalies
1. **No Timestamps:** `CommunityRecord` (`L10-24`) lacks `createdAt`, `updatedAt`, and membership `joinedAt` timestamps.
2. **Asymmetric Identity Mutation & Double-Count Risk:** `joinCommunity()` (`L315-316`) adds `user.username.toLowerCase()` to `memberUsernames` and deletes `user.id` from `memberUserIds`, while `toDto()` (`L243-246`) merges both sets into a single `Set<string>`. If a user ever appears in both sets (e.g., manual edit or partial migration), `membersCount` (`baseMembersCount + dynamicMembers`) double-counts that user.
3. **Ordering Drift vs. `buildDefaultCommunities()`:** Inspecting `communities.json` (`L53-69`) vs. `buildDefaultCommunities()` (`L147-161`) shows `comm-04` `memberUsernames` order differs (`["dr_minh", "hoa_health"]` on disk vs `["hoa_health", "dr_minh"]` in code defaults), reflecting prior runtime state mutations.
4. **Weak Deserialization Validation:** `ensureDefaultsSeeded()` (`L205-208`) only checks `item && typeof item.id === 'string'` before calling `deserializeCommunityRecord(item)`, without validating `category`, numeric counters, or boolean flags.
5. **Unverified Membership Gap Risk:** Migrated memberships in `isVerifiedOnly: true` boards (`comm-01`, `comm-02`, `comm-03`) are trusted from disk without re-validating `ProfessionalProfile.verificationStatus === 'VERIFIED'` at load time.

### 3.3 Cross-Store Coupling & Caller Inventory

| Layer | File Path & Lines | Coupling / Reference | Risk / Impact |
| :--- | :--- | :--- | :--- |
| **App Mount** | `server/src/app.ts:141-142` | Mounts `/api/eeg-datasets` and `/api/communities` | Shared `/api` session + CSRF middleware |
| **DataBank** | `server/src/modules/databank/databank.service.ts:119-121` | Calls `assertDatasetOwnershipForListing(datasetId, authorId)` | Reads JSON `Map`; `DataBankListing.datasetId` in Postgres has no FK |
| **qEEG Save** | `server/src/modules/qeeg/qeeg.routes.ts:427-441` | `POST /api/qeeg/save-to-platform` calls `createPersonalDataset` (JSON) then `createNeuralSample` (Postgres) | **Split-brain:** If Postgres fails after JSON write, orphan dataset remains |
| **Consultations** | `server/src/modules/consultations/consultations.service.ts:54,210` | Stores `datasetId String? @db.VarChar(80)` directly without checking `eeg-access.service.ts` | Allows dangling/unowned `datasetId` references |
| **Neural DB** | `server/src/modules/neural-db/neural-db.service.ts:109` | Exposes `row.datasetId` (`String? @db.VarChar(80)`) without FK or validation | Allows dangling `datasetId` references |
| **Prisma Seed** | `server/prisma/seed.ts:1082..1508` | Hardcodes `'rec-01'`, `'rec-02'`, `'rec-03'` in `NeuralTrainingSample` (4 rows), `DataBankListing` (3 rows), `ConsultationTicket` (3 rows) | Seed assumes `'rec-01..03'` exist in EEG store |
| **Web Client** | `client/src/api/endpoints.ts:387-432`, `types.ts`, `eegLabels.ts` | Typed REST client for `/api/eeg-datasets/*` and `/api/communities/*` | Requires exact JSON DTO shape compatibility |
| **Web Pages** | `EEGHubPage.tsx` (`FALLBACK_RECORDINGS`), `MyHealthPage.tsx`, `ProfessionalDashboardPage.tsx` (`rec-01/02` fallback), `ConsultationsPage.tsx`, `CommunitiesPage.tsx` (`FALLBACK_COMMUNITIES`), `SearchPage.tsx`, `DataBankMarketplacePanel.tsx`, `QeegStudioPanel.tsx` | Consumes dataset/community DTOs & `?datasetId=` query params | Hardcoded `rec-*` / `comm-*` IDs and lowercase categories must stay stable |
| **Test Harness** | `server/tests/helpers.ts:27-28` | `resetDatabase()` invokes `resetEegDatasetStore()` & `resetCommunityStore()` | Must truncate Postgres tables + reseed baseline communities |
| **Test Suites** | `unified_architecture.test.ts`, `full_system_verification.test.ts`, `verification.test.ts`, `phase3_eeg_integrity_and_consent.test.ts`, `unified_eeg_and_startup_pillars.test.ts` | Assert exact HTTP codes, error codes (`EEG_CONSENT_REQUIRED`, `DATA_OWNER_CONSENT_REQUIRED`, `ONLY_DATA_OWNER_CAN_MANAGE_CONSENT`), and counts | Zero breaking changes permitted on API contracts |

---

## 4. Task D — Application Compatibility, Transaction Boundaries & Repository Abstraction Design

### 4.1 End-to-End Dependency Map

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    UI["Web UI Pages<br/>(EEGHub, ProDashboard, MyHealth,<br/>Consultations, Communities, Search,<br/>DataBankPanel, QeegStudioPanel)"] --> API["Express Routers<br/>(eeg-access.routes.ts,<br/>communities.routes.ts, qeeg.routes.ts)"]

    API --> SvcEeg["eeg-access.service.ts"]
    API --> SvcComm["communities.service.ts"]
    API --> SvcDb["databank.service.ts"]
    API --> SvcCon["consultations.service.ts"]
    API --> SvcNdb["neural-db.service.ts"]

    SvcEeg --> RepoEeg["IEegDatasetRepository"]
    SvcComm --> RepoComm["ICommunityRepository"]
    SvcDb -->|"assertDatasetOwnershipForListing"| SvcEeg
    SvcCon -->|"Future FK/Check"| RepoEeg
    SvcNdb -->|"Transactional create"| RepoEeg

    RepoEeg -->|"json"| J1["JsonStateEegDatasetRepository"]
    RepoEeg -->|"shadow_verify"| S1["ShadowVerifyEegDatasetRepository"]
    RepoEeg -->|"postgres"| P1["PrismaEegDatasetRepository"]

    RepoComm -->|"json"| J2["JsonStateCommunityRepository"]
    RepoComm -->|"shadow_verify"| S2["ShadowVerifyCommunityRepository"]
    RepoComm -->|"postgres"| P2["PrismaCommunityRepository"]
```

### 4.2 Repository Abstraction & Feature-Flagged Runtime Modes

Control the storage backend via a Zod-validated environment variable in `server/src/config/env.ts`:

`STATE_STORE_BACKEND=json | shadow_verify | postgres` (default: `json` in Phase 5A–5B, `shadow_verify` in staging, `postgres` post-cutover).

1. **`JsonState*Repository`**: Encapsulates the existing `Map` + `server/storage/state/*.json` logic. Serves as the immutable pre-cutover baseline and emergency rollback target.
2. **`Prisma*Repository`**: Target PostgreSQL 16 implementation using `prisma.$transaction`, normalized tables (`EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, `ConsentPolicyVersion`, `Community`, `CommunityMember`), and strict DTO mapping.
3. **`ShadowVerify*Repository`**: Executes primary reads/writes against `JsonState*Repository` (or `Prisma*Repository` during reverse-shadow) and asynchronously/synchronously mirrors operations to the secondary store, logging structural diffs (`membersCount`, `consentedProfessionals.length`, `status`, error code parity) without breaking user responses.

#### Proposed TypeScript Repository Interfaces

```typescript
export type StateStoreBackend = 'json' | 'shadow_verify' | 'postgres';

export type EegConsentScope =
  | 'CLINICAL_REVIEW'
  | 'CONSULTATION'
  | 'RESEARCH_DEIDENTIFIED'
  | 'MARKETPLACE_LISTING'
  | 'AI_TRAINING';

export interface CreateDatasetParams {
  title: string;
  patientCode?: string;
  recordedAt?: Date;
  displayDate?: string;
  duration?: string;
  samplingRate?: string;
  channelsCount?: number;
  montage?: string;
  filter?: string;
  status?: 'ANALYZED' | 'REVIEW_PENDING' | 'RAW_RECORDING';
  clinicalNote?: string;
}

export interface AuditActorContext {
  actorUserId: string;
  actorUsername: string;
  actorDisplayName: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface IEegDatasetRepository {
  listByOwner(ownerId: string): Promise<EegDatasetRecord[]>;
  listAccessibleForProfessional(userId: string): Promise<EegDatasetRecord[]>;
  findById(datasetId: string): Promise<EegDatasetRecord | null>;
  assertOwnership(datasetId: string, actorUserId: string): Promise<void>;

  createWithGenesisAudit(
    params: CreateDatasetParams,
    actor: AuditActorContext,
    tx?: Prisma.TransactionClient,
  ): Promise<EegDatasetRecord>;

  recordDatasetAccess(
    datasetId: string,
    actor: AuditActorContext,
  ): Promise<EegDatasetRecord>;

  grantConsent(params: {
    datasetId: string;
    actor: AuditActorContext;
    granteeUserId: string;
    scope?: EegConsentScope;
    purpose?: string;
    policyVersionCode?: string;
  }): Promise<EegDatasetRecord>;

  revokeConsent(params: {
    datasetId: string;
    actor: AuditActorContext;
    granteeIdentifier: string;
    reason?: string;
  }): Promise<EegDatasetRecord>;

  resetStoreForTests(): Promise<void>;
}

export interface ICommunityRepository {
  listForUser(
    userId: string,
    query?: { category?: string; q?: string },
  ): Promise<CommunityItemDto[]>;

  join(communityId: string, userId: string): Promise<CommunityItemDto>;
  leave(communityId: string, userId: string): Promise<CommunityItemDto>;
  seedBaselineForTests(): Promise<void>;
}
```

### 4.3 Mandatory PostgreSQL Transaction Boundaries

All multi-step mutations MUST execute inside `prisma.$transaction(async (tx) => { ... }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })`, using PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) where concurrent state transitions compete:

| # | Operation / Endpoint | Tables & Locks Inside Single Transaction | Atomicity & Concurrency Guarantee |
| :--- | :--- | :--- | :--- |
| **1** | `createPersonalDataset` (`POST /api/eeg-datasets`) | 1. Verify `User` exists<br/>2. `INSERT INTO "EegDataset"`<br/>3. `INSERT INTO "EegAccessAuditLog"` (`action = 'DATASET_REGISTERED'`) | Zero datasets can ever exist without a genesis `DATASET_REGISTERED` audit row. |
| **2** | `POST /api/qeeg/save-to-platform` (`qeeg.routes.ts:423`) | 1. Verify `User` exists<br/>2. `INSERT INTO "EegDataset"`<br/>3. `INSERT INTO "EegAccessAuditLog"` (`DATASET_REGISTERED`)<br/>4. `INSERT INTO "NeuralTrainingSample"` (`datasetId = dataset.id`) | Eliminates current split-brain partial failure between JSON and PostgreSQL. |
| **3** | `grantDatasetConsent` (`POST /api/eeg-datasets/:id/consent`) | 1. `SELECT ... FROM "EegDataset" WHERE id = $1 FOR UPDATE` -> verify `ownerId === actorUserId`<br/>2. Verify target `User` has `ProfessionalProfile` (`verificationStatus = 'VERIFIED'`)<br/>3. Resolve active `ConsentPolicyVersion`<br/>4. Check/Insert `EegConsentGrant` (`status = 'ACTIVE'`) — guarded by partial unique indexes `uq_eeg_consent_active_grant` on `("datasetId", "granteeUserId", "scope") WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NOT NULL` and `uq_eeg_consent_active_broad_scope` on `("datasetId", "scope") WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NULL` (`P2002` handled idempotently)<br/>5. If newly granted, `INSERT INTO "EegAccessAuditLog"` (`CONSENT_GRANTED`) | Prevents TOCTOU race with `revokeDatasetConsent` and blocks duplicate active grants under concurrent requests. |
| **4** | `revokeDatasetConsent` (`DELETE /api/eeg-datasets/:id/consent/:professionalIdOrUsername`) | 1. `SELECT ... FROM "EegDataset" WHERE id = $1 FOR UPDATE` -> verify `ownerId === actorUserId`<br/>2. Resolve target grantee (`id` UUID or lowercased `username`)<br/>3. `UPDATE "EegConsentGrant" SET status = 'REVOKED', "revokedAt" = NOW(), "revokedByUserId" = $actor WHERE "datasetId" = $1 AND "granteeUserId" = $2 AND status = 'ACTIVE'`<br/>4. If `count > 0`, `INSERT INTO "EegAccessAuditLog"` (`CONSENT_REVOKED`) | Serialized with `grantDatasetConsent` via row lock on `EegDataset`; idempotent on repeated revoke calls. |
| **5** | `getDatasetByIdWithConsentCheck` (`GET /api/eeg-datasets/:id`) | 1. Fetch `EegDataset` + active `EegConsentGrant`s<br/>2. If owner -> return DTO (no `DATASET_ACCESSED` audit row, matching current `L402-405`)<br/>3. Verify `assertVerifiedProfessional(userId)` + active grant -> else throw `403 EEG_CONSENT_REQUIRED`<br/>4. Insert `EegAccessAuditLog` (`DATASET_ACCESSED`) inside short transaction (with optional 60s de-duplication window per `(datasetId, actorUserId)` under explicit policy if needed, or single append row without table rewrite) | Replaces full-file synchronous JSON rewrite with a single O(1) `INSERT`. |
| **6** | `joinCommunity` / `leaveCommunity` (`POST/DELETE /api/communities/:id/join`) | 1. Fetch `Community` (`404` if missing)<br/>2. If joining & `isVerifiedOnly`: call `assertVerifiedProfessional(userId)`<br/>3. Join: `INSERT INTO "CommunityMember" ... ON CONFLICT ("communityId", "userId") DO NOTHING`<br/>4. Leave: `DELETE FROM "CommunityMember" WHERE "communityId" = $1 AND "userId" = $2`<br/>5. Compute `membersCount = baseMembersCount + COUNT(*)` | Eliminates dual-set double-counting; idempotent under concurrent clicks. |

### 4.4 API DTO Compatibility Rules
- **Dataset DTO (`EegDatasetRecord`):** Preserve `id` (`rec-01`, `rec-02`, `rec-03`, `rec-<8hex>`), `ownerUsername`, `patientCode`, `date` (formatted consistently while retaining ISO `recordedAt` internally), `consentedProfessionals` (mapped from active `EegConsentGrant` joined to `User` + `VERIFIED` `ProfessionalProfile`), and `accessHistory` (mapped from `EegAccessAuditLog` ordered `occurredAt DESC`, default capped at `100` in the list DTO for payload parity while keeping **unbounded** rows in PostgreSQL and exposing paginated history for full audit inspection).
- **Community DTO (`CommunityItemDto`):** Preserve `id` (`comm-01..06`), lowercase `category` (`'clinical' | 'research' | 'patient' | 'general'` mapped from PostgreSQL enum `CLINICAL | RESEARCH | PATIENT | GENERAL`), `membersCount = baseMembersCount + COUNT(CommunityMember)`, and `isMember` boolean.

### 4.5 Test Harness Compatibility Plan (`server/tests/helpers.ts`)
Currently, `server/tests/helpers.ts:21-29` executes `TRUNCATE TABLE ... CASCADE` on all public tables except `_prisma_migrations`, then calls `resetEegDatasetStore()` and `resetCommunityStore()`. When `STATE_STORE_BACKEND=postgres`:
1. **Trigger vs. `TRUNCATE` Safety:** The immutability trigger on `EegAccessAuditLog` MUST be defined as `BEFORE UPDATE OR DELETE ... FOR EACH ROW` (never `BEFORE TRUNCATE`), so `TRUNCATE TABLE ... CASCADE` in `resetDatabase()` continues to execute in `<10 ms` without raising `IMMUTABLE_AUDIT_LOG`.
2. **Deterministic Baseline Seeding in `resetDatabase()`:** After `TRUNCATE ... CASCADE`, `resetDatabase()` invokes `seedBaselineMigrationState()` which inserts:
   - `ConsentPolicyVersion` (`versionCode: 'v1.0-legacy-json'`, `isActive: true`).
   - Baseline 6 `Community` rows (`comm-01..06` with exact `baseMembersCount`, `discussionsCount`, `activeProtocolsCount`, `isVerifiedOnly`).
   - Baseline 3 `EegDataset` rows (`rec-01..03`) ONLY if test users (`hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan`) are present or via an explicit test fixture helper so that `unified_architecture.test.ts`, `full_system_verification.test.ts`, `verification.test.ts`, `phase3_eeg_integrity_and_consent.test.ts`, and `unified_eeg_and_startup_pillars.test.ts` pass with zero test-code rewrites.

---

## 5. Task C — 12-Stage Safe Data Migration Procedure

Every stage below has a mandatory **Execution Action**, **Verification Criteria**, and **Exit Gate**. Migration MUST halt immediately if any exit gate fails.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    S1["1. Immutable Backup<br/>& Checksums"] --> S2["2. Zod Schema<br/>Validation"]
    S2 --> S3["3. Deterministic<br/>ID Mapping"]
    S3 --> S4["4. Duplicate<br/>Detection"]
    S4 --> S5["5. Orphan & Dangling<br/>Ref Detection"]
    S5 --> S6["6. Ownership &<br/>Verified Checks"]
    S6 --> S7["7. Staging Import<br/>& Promotion"]
    S7 --> S8["8. Count & Checksum<br/>Reconciliation"]
    S8 --> S9["9. Referential<br/>Integrity SQL"]
    S9 --> S10["10. Vitest + E2E<br/>App Validation"]
    S10 --> S11["11. Rollback<br/>Rehearsal"]
    S11 --> S12["12. Final Cutover<br/>& Archive"]
```

### Stage 1: Immutable Backup of JSON Files & PostgreSQL Snapshot
- **Action:** Freeze writes or enter maintenance window; copy `server/storage/state/eeg_datasets.json` and `server/storage/state/communities.json` into `server/storage/backups/<timestamp>/`; compute SHA-256 checksums (`sha256sum` / Node `crypto.createHash('sha256')`) and mark backups read-only (`chmod 444` / Windows ReadOnly attribute). Execute `pg_dump --format=custom --no-owner --file=pg_pre_phase5_<timestamp>.dump "$DATABASE_URL"`.
- **Verification Criteria:** Backup file sizes match live files (`4,976 B` and `4,064 B` on baseline); `pg_restore --list` succeeds on the `.dump` archive; SHA-256 manifest written to `backup_manifest.json`.
- **Exit Gate:** Both JSON checksums and `pg_dump` integrity verified; zero write activity after snapshot timestamp.

### Stage 2: Strict Zod / JSON Schema Validation (Fail-Fast)
- **Action:** Parse both backup JSON files through strict Zod schemas (`EegDatasetBackupSchema`, `CommunityBackupSchema`) rejecting unknown critical types, non-string IDs, negative counters, invalid `CommunityCategory` (`clinical|research|patient|general`), or invalid `status` (`ANALYZED|REVIEW_PENDING|RAW_RECORDING`). Zero silent coercion (`catch {}` prohibited).
- **Verification Criteria:** Exit code `0`; `0` schema validation errors; 100% of records parse cleanly.
- **Exit Gate:** Validation report confirms `3` valid EEG datasets and `6` valid communities (or exact live count at cutover).

### Stage 3: Deterministic Migration Mapping
- **Action:**
  1. Bootstrap `ConsentPolicyVersion` row (`versionCode = 'v1.0-legacy-json'`, `effectiveFrom = '2026-01-01T00:00:00.000Z'`, `isActive = true`).
  2. Build deterministic identity lookup map from PostgreSQL `User` (`SELECT id, LOWER(username) AS uname FROM "User"`):
     - Map `seed-owner-hoa` / `hoa_health` -> `User.id` (`hoa_health`)
     - Map `seed-owner-tuan` / `tuan_bme` -> `User.id` (`tuan_bme`)
     - Map `seed-dr-minh` / `dr_minh` -> `User.id` (`dr_minh`)
     - Map `seed-prof-lan` / `prof_lan` -> `User.id` (`prof_lan`)
  3. Normalize timestamps: parse `rec-*.date` (`"DD/MM/YYYY HH:mm"` or `DD/MM/YYYY`) into UTC `recordedAt` (`Asia/Ho_Chi_Minh` `+07:00` offset preserved) while retaining `displayDate` string for UI parity.
  4. Do **NOT** synthesize fake historical `DATASET_REGISTERED` rows into `EegAccessAuditLog` for `rec-02` and `rec-03`. Preserve the exact `4` legacy audit entries (`hist-01`..`hist-04`, preserving original `occurredAt` timestamps) and log `rec-02` and `rec-03` under `missingGenesisEvents` in `_migration_audit_report.json` for clinical/audit transparency without fabricating timestamps (while deriving `EegDataset.createdAt` from `recordedAt`).
  5. Parse `targetProfessional` string (`"BS. CKII Nguyễn Văn Minh (@dr_minh)"`) to extract `@username` -> `targetUserId` where resolvable.
- **Verification Criteria:** 100% of seed/runtime usernames resolve to valid PostgreSQL `User.id` UUIDs; 100% of `recordedAt` and `accessHistory[].timestamp` values parse to valid ISO-8601 `Date` instances.
- **Exit Gate:** Deterministic mapping table generated with zero unresolved timestamp parse errors.

### Stage 4: Duplicate Identifier Detection
- **Action:** Scan JSON payloads and target PostgreSQL tables for:
  - Duplicate `EegDataset.id` (`rec-*`)
  - Duplicate `accessHistory[].id` (`hist-*` -> `legacyEntryId`)
  - Duplicate `Community.id` (`comm-*`) or `Community.code` (`BRD-NEURO-01`, etc.)
  - Duplicate active `(datasetId, granteeUserId, scope)` in `consentedProfessionals` (or duplicate active broad-scope `(datasetId, scope)` where `granteeUserId IS NULL`)
  - Duplicate `(communityId, userId)` across `memberUsernames` and `memberUserIds` (deduplicate normalized `userId`)
- **Verification Criteria:** Duplicate report shows `0` conflicting dataset IDs, `0` conflicting `legacyEntryId` keys, `0` duplicate community codes, and `0` intra-dataset duplicate grants.
- **Exit Gate:** Zero unresolved key collisions.

### Stage 5: Orphan Record & Dangling Cross-Table Reference Detection
- **Action:**
  1. Check every `dataset.ownerUsername`/`ownerId`, every `consentedProfessionals[]` entry, every `accessHistory[].actorUsername`, and every `memberUsernames[]`/`memberUserIds[]` against PostgreSQL `User`.
  2. Scan PostgreSQL cross-store tables for dangling `datasetId` references:
     ```sql
     SELECT 'NeuralTrainingSample' AS tbl, id, "datasetId" FROM "NeuralTrainingSample" WHERE "datasetId" IS NOT NULL
     UNION ALL
     SELECT 'DataBankListing' AS tbl, id, "datasetId" FROM "DataBankListing" WHERE "datasetId" IS NOT NULL
     UNION ALL
     SELECT 'ConsultationTicket' AS tbl, id, "datasetId" FROM "ConsultationTicket" WHERE "datasetId" IS NOT NULL;
     ```
  3. Any unresolvable record is written to `stg_migration_quarantine` (and `quarantine_report.json`) with full raw payload and reason code—**NEVER silently dropped or coerced**.
- **Verification Criteria:** `stg_migration_quarantine` row count = `0` for clean seed/staging DB; any orphan found in production is documented with operator remediation ticket before promotion.
- **Exit Gate:** Zero unacknowledged orphans; quarantine disposition approved by Data Owner / Engineering Lead.

### Stage 6: Ownership & Relationship Verification
- **Action:**
  1. Verify every `EegDataset.ownerId` references an `ACTIVE` `User`.
  2. Verify every migrated `EegConsentGrant.granteeUserId` holds a `ProfessionalProfile` with `verificationStatus = 'VERIFIED'`. (If an unverified grantee exists from legacy data, quarantine/flag as `REVOKED` with audit note rather than granting unauthorized clinical access).
  3. Verify every member in `Community` where `isVerifiedOnly = true` (`comm-01`, `comm-02`, `comm-03`) holds a `VERIFIED` `ProfessionalProfile`.
- **Verification Criteria:** `100%` of active grants (`4/4` in baseline) and `100%` of verified-only community members (`3/3` in `comm-01`, `comm-02`) pass `VERIFIED` credential checks.
- **Exit Gate:** Zero unauthorized clinical grants or unverified members in restricted boards.

### Stage 7: Staging Table Import & Idempotent Production Promotion
- **Action:**
  1. Create temporary/staging tables: `stg_eeg_dataset`, `stg_eeg_consent_grant`, `stg_eeg_access_audit_log`, `stg_community`, `stg_community_member`, `stg_migration_quarantine`.
  2. Load transformed records into staging tables inside a **dry-run transaction** first (`ROLLBACK` at end to validate constraints), then commit staging load.
  3. Promote from staging to production tables inside a single ACID transaction using idempotent conflict guards:
     - `EegDataset`: `ON CONFLICT ("id") DO NOTHING`
     - `EegConsentGrant`: `ON CONFLICT DO NOTHING` against partial unique indexes `uq_eeg_consent_active_grant` on `("datasetId", "granteeUserId", "scope") WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NOT NULL` and `uq_eeg_consent_active_broad_scope` on `("datasetId", "scope") WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NULL`
     - `EegAccessAuditLog`: `ON CONFLICT ("legacyEntryId") DO NOTHING`
     - `Community`: `ON CONFLICT ("id") DO NOTHING`
     - `CommunityMember`: `ON CONFLICT ("communityId", "userId") DO NOTHING`
  4. Re-run promotion script a second time to verify idempotency (`0` additional rows inserted, `0` errors).
- **Verification Criteria:** Staging -> Production promotion commits cleanly; second idempotency run produces `+0` rows across all 5 tables.
- **Exit Gate:** Idempotent promotion verified twice with exit code `0`.

### Stage 8: Source vs. Destination Record Count & Checksum Reconciliation
- **Action:** Run automated reconciliation script comparing JSON source counts/hashes against PostgreSQL production tables.
- **Baseline Parity Table (Verified Against Current `server/storage/state/*.json`):**

| Entity | JSON Source Count | Expected PostgreSQL Target Count | Notes / Parity Rule |
| :--- | :--- | :--- | :--- |
| `EegDataset` | `3` (`rec-01..03`) | `3` | Exact `id`, `ownerId`, `patientCode`, `status` match |
| `EegConsentGrant` (`ACTIVE`) | `4` (`2` on `rec-01`, `1` on `rec-02`, `1` on `rec-03`) | `4` | `scope = 'CLINICAL_REVIEW'`, `policyVersionCode = 'v1.0-legacy-json'` |
| `EegAccessAuditLog` | `4` (`hist-01..04`) | `4` | Exact `4` legacy entries preserved (`legacyEntryId` matches `hist-01..04`); `0` fabricated rows; `rec-02` & `rec-03` logged under `missingGenesisEvents` in `_migration_audit_report.json`; `0` truncated rows |
| `Community` | `6` (`comm-01..06`) | `6` | Exact `code`, `category`, `baseMembersCount`, `isVerifiedOnly` match |
| `CommunityMember` | `6` (`2` in `comm-01`, `1` in `comm-02`, `2` in `comm-04`, `1` in `comm-06`) | `6` | `membersCount` DTO equals `baseMembersCount + COUNT(members)` |

- **Verification Criteria:** `source_count == target_count` (`4` -> `4` audit rows; zero fabricated genesis rows, with `rec-02` and `rec-03` recorded under `missingGenesisEvents` in `_migration_audit_report.json`) and per-record field checksums match `100%`.
- **Exit Gate:** Reconciliation script outputs `PARITY_OK` with zero discrepancies.

### Stage 9: Relationship & Referential Integrity Verification
- **Action:** Execute verification SQL queries across joined tables:
  ```sql
  -- 1. Verify all datasets join to valid User owners
  SELECT COUNT(*) AS missing_owners FROM "EegDataset" d
  LEFT JOIN "User" u ON u.id = d."ownerId" WHERE u.id IS NULL;

  -- 2. Verify all ACTIVE consent grants join to VERIFIED ProfessionalProfile
  SELECT COUNT(*) AS unverified_grants FROM "EegConsentGrant" g
  WHERE g.status = 'ACTIVE' AND NOT EXISTS (
    SELECT 1 FROM "ProfessionalProfile" p
    WHERE p."userId" = g."granteeUserId" AND p."verificationStatus" = 'VERIFIED'
  );

  -- 3. Verify zero dangling datasetId references across cross-store tables
  SELECT COUNT(*) AS dangling_refs FROM (
    SELECT "datasetId" FROM "NeuralTrainingSample" WHERE "datasetId" IS NOT NULL
    UNION ALL SELECT "datasetId" FROM "DataBankListing" WHERE "datasetId" IS NOT NULL
    UNION ALL SELECT "datasetId" FROM "ConsultationTicket" WHERE "datasetId" IS NOT NULL
  ) refs LEFT JOIN "EegDataset" d ON d.id = refs."datasetId"
  WHERE d.id IS NULL;

  -- 4. Verify EegAccessAuditLog immutability trigger blocks UPDATE/DELETE
  -- (Executed in a rolled-back test block expecting ERRCODE 'P0001' / custom exception)
  ```
- **Verification Criteria:** `missing_owners = 0`, `unverified_grants = 0`, `dangling_refs = 0`, immutability trigger blocks `UPDATE` and `DELETE` while allowing `INSERT`.
- **Exit Gate:** All SQL integrity assertions return `0` violations.

### Stage 10: Application-Level Validation (Automated & E2E)
- **Action:**
  1. Boot backend with `STATE_STORE_BACKEND=postgres` against test/staging DB.
  2. Run full server Vitest suite (`npm test` in `server/`, covering 78+ tests across all suites including `unified_architecture.test.ts`, `full_system_verification.test.ts`, `verification.test.ts`, `phase3_eeg_integrity_and_consent.test.ts`, `unified_eeg_and_startup_pillars.test.ts`) plus new Phase 5 repository parity & rollback tests.
  3. Run Playwright multi-viewport smoke verification across Web UI pages: `EEGHubPage` (My EEG Vault), `ProfessionalDashboardPage` (EEG Workspace), `ConsultationsPage`, `CommunitiesPage`, `DataBankMarketplacePanel`, `QeegStudioPanel`, and `SearchPage`.
- **Verification Criteria:** `100%` Vitest pass rate (`0` skipped/relaxed assertions); `0` console/5xx errors in Playwright smoke run.
- **Exit Gate:** Full automated & browser E2E green check.

### Stage 11: Rollback Procedure (Pre-Cutover & Post-Cutover)
- **Pre-Cutover Rollback (Stages 1–10):**
  - If failure occurs before switching `STATE_STORE_BACKEND=postgres`, abort cutover, keep `STATE_STORE_BACKEND=json`, and restore PostgreSQL from `pg_pre_phase5_<timestamp>.dump` (or roll back staging tables). **RTO < 5 min, RPO = 0.**
- **Post-Cutover Emergency Rollback (After `STATE_STORE_BACKEND=postgres` goes live):**
  1. **Stop/Freeze writes** briefly or switch `STATE_STORE_BACKEND=json` ONLY after running the **Reverse-Export Sync Tool** (`pg-to-json-export.ts`).
  2. `pg-to-json-export.ts` reads current `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, and `CommunityMember` from PostgreSQL and atomically writes updated `eeg_datasets.json` and `communities.json` so **zero post-cutover consents or datasets are lost**.
  3. Flip `STATE_STORE_BACKEND=json` and restart API processes.
- **Targets:** **RPO = 0** (when reverse-export runs) / **<= 1 min** (PITR WAL); **RTO <= 10 min**.
- **Exit Gate:** Rollback dry-run tested and timed in staging prior to Stage 12.

### Stage 12: Final Cutover Procedure & Decommissioning
- **Action:**
  1. Announce maintenance window (2–5 minutes) or enable read-only guard on EEG/Community mutation routes.
  2. Run Stage 1 backup + Stage 7 incremental delta sync + Stage 8 reconciliation.
  3. Set `STATE_STORE_BACKEND=postgres` in production environment configuration and rolling-restart Express API instances.
  4. Execute live smoke verification: `GET /api/eeg-datasets/my`, `GET /api/eeg-datasets/workspace`, `GET /api/communities`, `POST /api/qeeg/save-to-platform` (staging test account).
  5. Rename legacy JSON files to `eeg_datasets.json.archived.<timestamp>` and `communities.json.archived.<timestamp>` (read-only `chmod 444`) and retain for **30 days**.
  6. In a subsequent cleanup release (Phase 5D, after 30 days of zero-rollback stability), optionally activate deferred foreign keys on `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, and `DeviceRecordingSession.datasetId`, and remove `JsonState*Repository`.
- **Exit Gate:** Production health checks green, monitoring dashboards clean for 24h post-cutover.

---

## 6. Task E — EEG Raw Data Storage Strategy (PostgreSQL Metadata vs. Object Storage)

### 6.1 Empirical File Sizing Analysis
Measured directly from `qeeg_service/sample_data/ads1299_500hz_sample.csv`:
- **Observed Baseline:** `1,248,210 B` (`~1.25 MB`) for **30 seconds** at **8 channels, 500 Hz** -> empirical CSV throughput = **`41,607 B/s`** (`~2.50 MB/min`).
- **Binary Comparison:** 16-bit EDF+ = `8 ch * 500 Hz * 2 B = 8,000 B/s` (`+ minimal header`); 24-bit ADS1299 raw binary = `8 ch * 500 Hz * 3 B = 12,000 B/s`.

| Recording Duration (8 ch, 500 Hz) | Uncompressed CSV (`41.6 KB/s`) | EDF+ 16-bit Binary (`8.0 KB/s`) | 24-bit Raw Binary (`12.0 KB/s`) | Compression Savings (EDF+ vs CSV) |
| :--- | :--- | :--- | :--- | :--- |
| **30 seconds** *(measured baseline)* | `1.25 MB` (`1,248,210 B`) | `240 KB` | `360 KB` | `80.8%` smaller |
| **1 minute** | `2.50 MB` | `480 KB` | `720 KB` | `80.8%` smaller |
| **1 hour** *(clinical sleep/routine)* | `149.8 MB` | `28.8 MB` | `43.2 MB` | `80.8%` smaller |
| **24 hour Holter** *(ambulatory)* | `3.59 GB` | `691.2 MB` | `1.04 GB` | `80.8%` smaller |

### 6.2 Why PostgreSQL `bytea` / `TEXT` Is Unsuitable for Raw EEG Signals
1. **Current Upload/Memory Ceilings:** `server/src/config/env.ts:32` defaults `MAX_UPLOAD_MB` to `5` (Zod max `20` MB), `server/src/app.ts:93` caps `express.json` at `2mb`, and `server/src/middleware/uploadVerification.ts` uses `multer.memoryStorage()` semantics (buffering whole files into V8 heap). A single 1-hour CSV (`149.8 MB`) or 24-hour Holter (`3.59 GB`) would immediately exhaust Node.js heap (OOM) or fail request limits.
2. **PostgreSQL WAL, TOAST & Vacuum Bloat:** Storing 100+ MB blobs in PostgreSQL `bytea`/`TEXT` forces multi-chunk TOAST storage, inflates Write-Ahead Log (WAL) volume during writes/replications, degrades autovacuum efficiency, and turns `pg_dump` backups into multi-gigabyte multi-hour operations.
3. **Storage Cost Multiplier:** Managed PostgreSQL SSD storage (approx. \$0.115–\$0.25/GB-month + WAL/snapshot replicas) costs **7x–16x** more per GB than Object Storage (Cloudflare R2 \$0.015/GB-month with \$0 egress; AWS S3 Standard \$0.023/GB-month).

### 6.3 Honest Infrastructure Baseline
- Inspection of `server/package.json:21-45` confirms **zero S3, Cloudflare R2, or MinIO client SDKs** (`@aws-sdk/client-s3`, `minio`, etc.) are currently installed.
- The only existing private binary file storage pattern in the repository is `server/storage/verification_docs` (`PRIVATE_VERIFICATION_DIR` in `server/src/middleware/uploadVerification.ts:7`), served exclusively through authenticated/authorized Express routes (`verification.routes.ts:53-74,108-120`) with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`—never mounted via `express.static`.

### 6.4 Recommended Two-Stage Raw Storage Roadmap

#### Stage 1 — Near-Term / Staging: Private Local Disk Streaming (`server/storage/eeg_raw`)
- **Upload Path:** Dedicated `multer.diskStorage` (never `memoryStorage()`) streaming directly to `server/storage/eeg_raw/<datasetId>/<artifactId>.enc` while computing incremental **SHA-256** via Node `crypto.createHash('sha256')` transform stream.
- **Encryption at Rest:** Per-file AES-256-GCM envelope encryption using a 256-bit Data Encryption Key (DEK) wrapped by a server Master Key (`EEG_ARTIFACT_MASTER_KEY` env / KMS).
- **PostgreSQL Metadata (`EegRawArtifact`):** Store `id`, `datasetId` (FK), `uploadedById` (FK), `format` (`EegArtifactFormat`: `CSV` | `EDF_PLUS` | `BDF_PLUS`), `storageProvider` (`EegStorageProvider`: `LOCAL_PRIVATE` | `S3_COMPATIBLE`), `storageBucket`, `objectKey`, `originalFilename`, `mimeType`, `byteSize`, `sha256Checksum`, `encryptionAlgorithm` (`'AES-256-GCM'`), `kmsKeyVersion`, `retentionUntil`, `legalHold` (`Boolean`), `purgedAt`, `createdAt`.
- **Static Isolation:** `server/storage/eeg_raw` MUST **never** be mounted via `express.static`. Downloads stream exclusively through `GET /api/eeg-datasets/:id/artifacts/:artifactId` after verifying `EegDataset` ownership or `VERIFIED` professional + active `EegConsentGrant`, and atomically appending `DATASET_ACCESSED` to `EegAccessAuditLog`.

#### Stage 2 — Public Production: S3-Compatible Object Storage (Cloudflare R2 or AWS S3)
- **Adapter Swap:** Implement `S3ObjectArtifactStorage` behind the same `IArtifactStorage` interface (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`).
- **Direct Presigned Transfer:** Backend authorizes request via `EegConsentGrant`, records `EegAccessAuditLog`, and issues a **short-TTL (60–120s) presigned PUT/GET URL** scoped to exact `Content-Length` and `ChecksumSHA256`—offloading multi-hundred-MB transfers from the Express Node event loop.
- **Security & Archival Controls:**
  - **Format Policy:** Prefer **EDF+ (16-bit)** or **Zstandard-compressed 24-bit binary** for archival (`80.8%` footprint reduction vs CSV), retaining CSV export as an on-demand stream transform.
  - **Encryption:** TLS 1.3 in transit; Server-Side Encryption with KMS (SSE-KMS) or customer-managed envelope keys at rest.
  - **Retention, Legal Hold & Cryptographic Erasure:** Enforce object-lock / lifecycle rules matching `EegRawArtifact.retentionUntil` and `legalHold`; GDPR/patient erasure destroys both the object and its wrapped DEK.
  - **Backup & PITR Separation:** PostgreSQL handles Point-in-Time Recovery (PITR WAL) for metadata, consents, and audit logs; Object Storage handles **Object Versioning** + **Cross-Region Replication (CRR)** independently.

### 6.5 Monthly Storage Cost Estimate (1,000 Active Users x 1 Hour Recording / Month)

| Scenario (1,000 hrs/month cumulative growth) | Monthly Data Volume | 12-Month Cumulative Volume | Managed Postgres (`~$0.15/GB-mo`) | AWS S3 Standard (`$0.023/GB-mo`) | Cloudflare R2 (`$0.015/GB-mo`, `$0` egress) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EDF+ 16-bit (`28.8 MB/hr`)** | `28.8 GB/mo` | `345.6 GB` | `~$4.32/mo` -> `~$51.84/mo` *(excl. WAL/IOPS)* | `~$0.66/mo` -> `~$7.95/mo` *(+ egress)* | `~$0.43/mo` -> `~$5.18/mo` |
| **Uncompressed CSV (`149.8 MB/hr`)** | `149.8 GB/mo` | `1,797.6 GB` (`1.8 TB`) | `~$22.47/mo` -> `~$269.64/mo` *(excl. WAL/IOPS)* | `~$3.45/mo` -> `~$41.34/mo` *(+ egress)* | `~$2.25/mo` -> `~$26.96/mo` |

---

## 7. Execution Phasing Recommendation (Requires Explicit Approval Before Phase 5)

To eliminate blast radius, Phase 5 implementation MUST be executed in four gated sub-phases, **requiring explicit user approval before starting Phase 5A**:

| Sub-Phase | Scope of Work | Pre-Condition / Gate |
| :--- | :--- | :--- |
| **Phase 5A — Additive Schema & Policy Bootstrap** | Add `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, `ConsentPolicyVersion`, `Community`, `CommunityMember`, `EegRawArtifact` to `schema.prisma`; add immutability trigger SQL (`BEFORE UPDATE OR DELETE`); seed `'v1.0-legacy-json'` policy. Keep `datasetId String?` un-constrained temporarily. | User approval of Phase 4 design docs |
| **Phase 5B — Migration CLI & Dry-Run Verification** | Build `migrate-json-to-postgres.ts` implementing Stages 1–9 (backup, Zod validation, deterministic mapping, duplicate/orphan quarantine, staging import, idempotent promotion, count/FK verification) + `pg-to-json-export.ts` rollback script. | 100% parity on staging copy; `0` unresolved orphans |
| **Phase 5C — Repository Layer, Feature Flag & Test Parity** | Implement `IEegDatasetRepository`, `ICommunityRepository`, `JsonState*`, `ShadowVerify*`, `Prisma*`, `STATE_STORE_BACKEND` env flag, atomic `POST /api/qeeg/save-to-platform`, `resetDatabase()` test seeder, and Stage 1 local disk streaming for `EegRawArtifact`. | All 78+ Vitest tests + new parity tests + Playwright E2E pass under `postgres` mode |
| **Phase 5D — Cutover & Deferred Cross-Table FKs** | Execute Stage 12 cutover to `STATE_STORE_BACKEND=postgres`, archive legacy JSON files for 30 days, and in follow-up cleanup attach deferred FKs on `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, and `DeviceRecordingSession.datasetId`. | 24h–30d production stability & zero rollback triggers |
