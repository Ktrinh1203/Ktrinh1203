# Phase 5D-D Architecture & Application Integrity Audit (Scopes A & E)

- **Phase:** `5D-D` (Pre-Cutover Deep Audit & Readiness Assessment)
- **Audit Date:** `2026-12-26`
- **Audit Mode:** `STRICTLY READ-ONLY` (PostgreSQL `pbl4_web` / `pbl4_web_test` stopped; zero SQL executed; zero source/state files modified)
- **Scopes Covered:** Scope A (Runtime Architecture, State-Store Abstraction, Dual-Write/Shadow Verification & Client Fallbacks) & Scope E (HTTP Write-Path Integrity, Ownership/Consent Enforcement, Concurrency, Middleware, Lifecycle & Observability)
- **Final Gate Decision:** **`NOT READY`**

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `NOT READY`**

Static inspection of `server/src/`, `client/src/`, and runtime configuration establishes **15 canonical findings** within Scopes A & E (**1 `CRITICAL`**, **4 `HIGH`**, **9 `MEDIUM`**, **1 `LOW`**):

- **Hard Cutover Blocker (`CRITICAL`):** `F-001` — [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) unconditionally throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` when `STATE_STORE_BACKEND=postgres` and `NODE_ENV=production`.
- **Governance & Schema Gate Defects (`HIGH`):**
  - `F-002`: [PrismaEegDatasetRepository.grantConsent](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L333-L395) hardcodes `scope: 'CLINICAL_REVIEW'`, zero expiration (`expiresAt: null`), and legacy policy `v1.0-legacy-json`, leaving `AI_TRAINING`, `MARKETPLACE_LISTING`, `CONSULTATION`, and `RESEARCH_DEIDENTIFIED` with no API/repository write path in `postgres` mode.
  - `F-004`: [validateStateStoreStartup](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L105-L137) only checks `pg_tables` for 6 table names and does not verify `_prisma_migrations`, `trg_immutable_eeg_access_audit_log`, partial unique indexes, or `CHECK` constraints.
  - `F-007`: Six client modules (`CommunitiesPage.tsx`, `EEGHubPage.tsx`, `ProfessionalDashboardPage.tsx`, `QeegStudioPanel.tsx`, `RewardsPage.tsx`, `PatientEegSummaryView.tsx`) expose hardcoded fallback/seed data: the first 5 use silent hardcoded fallback datasets/arrays that mask API/DB outages (`rec-01`, `comm-01`, `hoa_health`), while `PatientEegSummaryView.tsx` has no swallowed API fetch (and defaults `deidentifiedConfirmed = false`) but always renders hardcoded `RECOMMENDED_DOCTORS` (`dr_minh`, `prof_lan`, `bs_noitru_khang`).
  - `F-010`: [PrismaEegDatasetRepository.createWithTransaction](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L257-L276) leaves `EegDataset.deidentifiedAttested` at its `false` default even when called from `saveQeegAnalysisToPlatform` (`deidentifiedConfirmed === true`), while `NeuralTrainingSample.deidentifiedConfirmed` carries an unsafe `@default(true)` in Prisma.

---

## 2. Current Runtime Architecture (Verified Static Topology)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Client["Web & Mobile Clients (React / Vite)"] --> Express["Express API (:4000) + CORS/CSRF/RateLimit"]
    Express --> StateCfg["state-store.registry.ts + state-store.config.ts"]
    StateCfg -->|"backend=json (default)"| JsonRepo["JsonEegDatasetRepository + JsonCommunityRepository"]
    StateCfg -->|"backend=shadow_verify"| ShadowRepo["ShadowVerifying*Repository (sync PG shadow read)"]
    StateCfg -->|"backend=postgres (blocked in prod)"| PgRepo["PrismaEegDatasetRepository + PrismaCommunityRepository"]
    JsonRepo --> JsonDisk["Local Disk: server/storage/state/*.json"]
    ShadowRepo --> JsonRepo
    ShadowRepo --> PgRepo
    PgRepo --> PG["PostgreSQL 16 (embedded-postgres / pbl4_web)"]
    Express --> PrismaCore["PrismaClient (35 pre-5A models)"]
    PrismaCore --> PG
    Express --> LocalFiles["Local Disk: uploads/ & storage/verification_docs/"]
    Express --> PyQeeg["FastAPI qEEG Service (:8001) + TS Fallback"]
    Express --> MemMaps["Process-Local Maps (WS Ring Buffers, SSE, qEEG Queue)"]
```

---

## 3. State-Store Layer, JSON Files & Process-Local Memory Audit (Scope A)

### 3.1 Disk-Persisted Domain State & Local Filesystem Dependencies [Verified Fact]

| Store / Path | Owner Module | Line Numbers | Persistence Mechanism | Cutover / Multi-Instance Risk |
| :--- | :--- | :--- | :--- | :--- |
| `server/storage/state/eeg_datasets.json` | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L18-L23) | `L18-L23`, `L231`, `L267`, `L312-L313`, `L347-L348` | `Map` loaded via `fs.readFileSync`; atomic temp write + `rename` | Single-host only; `strictPersist` omitted on access/consent mutations (`F-015`) |
| `server/storage/state/communities.json` | [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L29-L34) | `L29-L34`, `L242`, `L278`, `L321-L322`, `L356-L357` | `Map` loaded via `fs.readFileSync`; atomic temp write + `rename` | Single-host only; swallows write errors; `addMember` deletes `memberUserIds` (`F-015`) |
| `uploads/` (`env.UPLOAD_DIR`) | [upload.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L12-L33) & [fileSecurity.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/fileSecurity.ts#L268-L284) | `upload.ts:L12-L33`; `fileSecurity.ts:L268,L284` | `multer.diskStorage` + in-place `fs.readFileSync`/`writeFileSync` | Non-shared across instances; unencrypted local disk |
| `storage/verification_docs/` | [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100) & [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L126-L147) | `uploadVerification.ts:L7,L100`; `verification.service.ts:L126-L147,L402-L407` | `fs.writeFileSync` before DB tx; `fs.readFileSync` on view | Single-host disk; orphan files remain on disk if tx fails (`F-021`) |

### 3.2 Process-Local In-Memory State (`Map` / Module Globals) [Verified Fact]

| File | Symbol | Line Numbers | Bounds / Cleanup | Production / Scaling Impact |
| :--- | :--- | :--- | :--- | :--- |
| [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L42-L65) | `lastWaveformEmitMsByDevice`, `lastSamplesDbTouchMsByDevice`, `telemetryWriteCountByDevice` | `L42-L65` | Bounded LRU (`MAX_DEVICE_TRACKING_MAP_KEYS = 500`) | Process-local only; throttles do not coordinate across replicas |
| [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L11-L53) | `sampleRingBuffers`, `liveClientsByCode` | `L11`, `L30`, `L33`, `L51-L53` | 2,000 samples/device; key only deleted in `devices.service.ts:829` | Unbounded key growth over device lifecycle (`F-025`); single-process WS routing |
| [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L3-L44) | `streamsByUser` | `L3`, `L34`, `L44` | Max `5` SSE streams per user | Process-local; SSE events do not fan out across instances |
| [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L26-L153) | `pythonDownUntil`, `caseTsCache`, `activeQeegJobs`, `qeegWaitQueue` | `L26-L34`, `L83-L94`, `L105-L153` | 60s breaker, 32-entry LRU, 4 active / 12 queued | Process-local concurrency gate and circuit breaker |
| [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts#L15-L23) | `correlationStore`, `ShadowVerificationTelemetry` | `L15-L23`, `L381-L391` | Per-process telemetry counters; `maxLogsPerMinute = 50` | Telemetry resets on restart; not exported to `/api/health` or `/metrics` |
| [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L77-L111) | `defaultConfig`, `defaultBundle`, `testingBundleOverride` | `L77-L111` | Immutable singleton (`??=`) after first call | Cannot switch backend dynamically without restart (`F-019`) |

### 3.3 Repository Adapters & Shadow Verifier Assessment [Verified Fact]

1. **`state-store.config.ts` (`L24-L137`):**
   - Defaults to `backend = 'json'` (`L28`).
   - Requires `STATE_STORE_POSTGRES_OPT_IN=true` when `backend === 'postgres'` (`L72-L77`).
   - Hard-blocks `postgres` when `NODE_ENV === 'production'` (`L78-L82`, `F-001`).
   - `validateStateStoreStartup` (`L105-L137`) exits early for `'json'` and only verifies 6 table names in `pg_tables` for `'shadow_verify'` / `'postgres'`, ignoring migrations, triggers, partial unique indexes, and `CHECK` constraints (`F-004`).
2. **`PrismaEegDatasetRepository` (`prisma-eeg-dataset.repository.ts`):**
   - `buildDatasetInclude` (`L64-L94`) fetches **all** `accessAuditLogs` (`L90-L92`, no `take` cap vs JSON's `MAX_ACCESS_HISTORY_ENTRIES = 100`) and all active `consentGrants`; `listByOwner` (`L177-L188`) and `listAccessibleByProfessional` (`L190-L216`) are unpaginated (`F-013`).
   - `grantConsent` (`L333-L395`) hardcodes `scope: 'CLINICAL_REVIEW'`, `purpose`, `expiresAt: null`, and `v1.0-legacy-json` (`F-002`); runs check-then-insert (`L345-L369`) without locking the `EegDataset` row (`FOR UPDATE`), so concurrent calls hit `uq_eeg_consent_active_grant` (`P2002` -> 409) instead of returning idempotently (`F-014`).
   - `revokeConsent` (`L397-L475`) handles UUID vs case-insensitive username (`L408-L428`) and revokes multiple active grants via `updateMany` (`L438-L445`), **but** omits `revocationReason` and writes only a single `EegAccessAuditLog` referencing `activeGrants[0]` (`L447-L466`), leaving any secondary revoked grants without an audit `consentGrantId` link (`F-014`). Also omits `expiresAt` filter at `L412` and `deletedAt: null` on post-write `findUniqueOrThrow` (`L325`, `L389`, `L469`).
   - `createWithTransaction` (`L257-L276`) never sets `deidentifiedAttested: true`, leaving PG rows at `false` even on attested qEEG saves (`F-010`).
3. **`PrismaCommunityRepository` (`prisma-community.repository.ts`):**
   - `COMMUNITY_INCLUDE` (`L27-L33`) eagerly joins every `CommunityMember` + `User(id, username)` row on every `listAll`, `findById`, `addMember`, `removeMember` (`F-013`).
   - `addMember` (`L107-L138`) does not enforce `isVerifiedOnly`; enforcement occurs prior to the repository transaction in [communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts#L103-L116) (TOCTOU window, `F-014`). Lacks a `create` method on `ICommunityRepository`.
4. **`ShadowVerifying*Repository` (`shadow-verifier.ts`):**
   - Runs synchronous `await` shadow reads against PostgreSQL on `listByOwner` (`L499`), `listAccessibleByProfessional` (`L517`), `findById` (`L537`), `listAll` (`L590`), and `findById` (`L605`), doubling read latency (`F-019`). Exceptions are caught by `telemetry.recordShadowError` (`L442-L467`) and logged via bounded JSON (`50/min`).

---

## 4. Silent UI Fallback Audit (`client/src/`) [Verified Fact]

| Client File | Fallback / Mock Symbol | Line Numbers | Trigger Condition | User-Visible Impact |
| :--- | :--- | :--- | :--- | :--- |
| [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx#L14-L138) | `FALLBACK_COMMUNITIES` (`comm-01`..`comm-06`, `isMember: true`) | `L14-L105`, `L117`, `L121`, `L138` | `initialData` + `?? FALLBACK_COMMUNITIES`; `isError` ignored | Masks `GET /api/communities` failures; shows fake memberships (`F-007`) |
| [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L47-L340) | `FALLBACK_RECORDINGS` (`rec-01`, `rec-02`, `hoa_health`, `dr_minh`) | `L47-L137`, `L252-L253`, `L323-L325`, `L340`, `L984`, `L1003` | Initial state + `.catch(() => {})` swallows fetch errors | Masks 401/403/500/PG outages with fake patient codes & consents (`F-007`) |
| [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx#L25-L415) | `CLINICAL_CONSULTATION_QUEUE`, `RESEARCH_PROJECTS_LEDGER`, fallback counts `2`/`1`, fake `rec-01`/`rec-02` | `L25-L75`, `L162`, `L218`, `L225`, `L344-L371`, `L393-L415` | `isError` never checked (`L83-L111`); pads empty/failed queries | Renders fabricated clinical queues, metrics, and patient records (`F-007`) |
| [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L118) | `FALLBACK_CASES` | `L118+`, `L1989`, `L2779` | Empty/failed `casesQuery` | Masks `/api/qeeg/cases` outage (`F-007`) |
| [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx#L60) | `FALLBACK_PACKAGES` | `L60+`, `L216`, `L366` | Empty/failed `packagesData` | Masks `/api/payments/packages` outage (`F-007`) |
| [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx#L107-L123) | `RECOMMENDED_DOCTORS` (`dr_minh`, `prof_lan`, `bs_noitru_khang`) | `L107-L123` | Always rendered | Hardcoded seed professional usernames for one-click sharing (`F-007`) |
| [ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx#L634-L635) | *(None — clean reference)* | `L634-L635` | `ticketsQuery.isError` | Properly surfaces `<Alert tone="error">` without mock fallback |

---

## 5. HTTP Write-Path & Application Integrity Matrix (Scope E) [Verified Fact]

| Route / Service Entry | File & Lines | Validation & Ownership/Consent | Tx Boundary & Cross-Store Atomicity | Concurrency, Idempotency & Gaps |
| :--- | :--- | :--- | :--- | :--- |
| `POST /api/neural-db/samples` (`createNeuralSample`) | [neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L40-L45), [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L312-L451) | `datasetIdSchema` trims `datasetId`; `assertAuthorizedDatasetReference` (`OWNER_ONLY`) | PG mode: single `$transaction` + `FOR SHARE`. JSON/shadow: non-tx pre-check before PG insert | **Gaps (`F-016`, `F-020`):** Missing `ALLOWED_CATEGORY_LABELS` check; `findRecentDuplicateNeuralSample` (`L312-L350`) ignores `datasetId`; no `writeLimiter` |
| `PATCH /api/neural-db/samples/:id/verify` (`verifyNeuralSample`) | [neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L47-L53), [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L453-L482), [neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L68-L71) | `assertVerifiedProfessional` + non-self-verify (`L463`) | Non-transactional `findUnique` (`L460`) followed by `update` (`L471`) | **Gaps (`F-016`, `F-020`):** Missing `ALLOWED_CATEGORY_LABELS[existing.clinicalCategory]` validation; TOCTOU read-before-update; no `writeLimiter` |
| `POST /api/qeeg/save-to-platform` (`saveQeegAnalysisToPlatform`) | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L381-L386), [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L30-L246) | `deidentifiedConfirmed === true` (`L37`); duplicate check (`L163`) | PG mode: atomic `db.$transaction` (`L200-L214`). JSON/shadow: two-step write + `compensateDataset` (`L217-L245`) | **Gaps (`F-010`, `F-016`, `F-020`):** Missing `ALLOWED_CATEGORY_LABELS` check; PG `deidentifiedAttested` stays `false`; dup check outside tx; no `writeLimiter` |
| `POST /api/consultations` (`createConsultationTicket`) | [consultations.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.routes.ts#L24-L29), [consultations.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts#L157-L257) | `datasetIdSchema`; `assertAuthorizedDatasetReference` (`L164-L170`) | Wrapped in `prisma.$transaction`; PG locks `EegDataset` `FOR SHARE` | **Gap:** In `json`/`shadow_verify` mode, [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L87-L99) reads JSON without DB lock/FK; `/claim` & `/replies` lack `writeLimiter` (`F-020`) |
| `POST /api/databank` (`createDataBankListing`) | [databank.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.routes.ts#L29-L34), [databank.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts#L120-L165) | `datasetIdSchema`; `assertDatasetOwnershipForListing` | PG mode: `$transaction` + `FOR SHARE` (`L144-L153`). JSON/shadow: pre-tx check (`L155-L162`) | **Gaps (`F-020`):** TOCTOU in `json`/`shadow_verify` mode; no `writeLimiter` |
| `GET/POST/DELETE /api/eeg-datasets/:id[/consent...]` | [eeg-access.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L65-L99), [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L274-L429) | Owner or verified pro + active consent (`L282-L297`); owner-only consent (`L328`, `L400`) | Service reads `repo.findById` *before* repo opens `$transaction` | **Gaps (`F-014`, `F-020`, `F-022`):** `:id` skips `DATASET_ID_FORMAT_REGEX`; TOCTOU between `findById` and repo tx; no `FOR UPDATE` in `grantConsent`; no `writeLimiter` |
| `POST/DELETE /api/communities/:id/join` | [communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts#L98-L130) | `isVerifiedOnly` checked at `L109-L111` | `repo.addMember` opens separate `$transaction` (`L113`) | **Gaps (`F-014`, `F-020`):** TOCTOU if verification revoked concurrently; no `writeLimiter` |
| `POST /api/verifications` (`submitVerificationRequest`) | [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L126-L155) | Magic-byte validation (`uploadVerification.ts:87`) | Saves file to disk (`L127`) *before* `prisma.$transaction` (`L142`) | **Gaps (`F-020`, `F-021`):** Orphan files on disk if `ALREADY_VERIFIED` or tx fails; single-host disk; no `writeLimiter` |

---

## 6. Middleware, Health, Lifecycle & Transport Assessment (Scope E) [Verified Fact]

- **Health Check ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L125-L127)):** `GET /api/health` returns static `{ status: 'ok' }` with no PostgreSQL `SELECT 1` probe, no disk/storage check, and no `STATE_STORE_BACKEND` or `shadowTelemetry` status (`F-018`).
- **Shutdown & Lifecycle ([index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L11-L53)):** `shutdown` (`L39-L45`) calls `server.close()` without awaiting its completion callback before `await prisma.$disconnect()` and `process.exit(0)`, risking aborted in-flight HTTP requests (`F-018`).
- **Error Mapping ([errorHandler.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L36-L45)):** Maps `P2002` (409) and `P2025` (404), but fails to map `P2003` (FK constraint failure -> 500) or `PrismaClientInitializationError` (DB unavailable -> 500 instead of 503) (`F-018`).
- **Rate Limiting ([rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L26)):** Uses default process-local memory store (`express-rate-limit`), and `writeLimiter` (60/min) is only bound to `posts.routes.ts`, `messages.routes.ts`, and `users.routes.ts` (`F-020`).
- **CSRF ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L120-L132)):** `loadSession` + `csrfProtection` guard `/api/*` routes; `/api/devices/ingest` and `/api/payments/webhook` are intentionally mounted prior to CSRF with device-key/HMAC auth.
- **Logging & Metrics:** Request correlation ID (`x-request-id` / `randomUUID` via `AsyncLocalStorage` at `app.ts:L67-L70`), plain `console.log` HTTP logging (`L78`), `#logging_collector = off` in [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L462), and zero Prometheus/OTel/Sentry instrumentation (`F-018`).

---

## 7. Canonical Finding Register (Scopes A & E)

### `F-001` (`CRITICAL`) — Hard Production Block on PostgreSQL Backend
- **File path:** [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82)
- **Function/model/route/SQL object:** `resolveStateStoreConfig`
- **Line numbers:** `L72-L88` (block at `L78-L82`)
- **Actual observed behavior:** Throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` whenever `backend === 'postgres'` and `nodeEnv === 'production'`.
- **Risk classification:** `CRITICAL`
- **Recommended remediation:** Remove the Phase 5C production block only after all Phase 5D-D gate prerequisites pass, while retaining `STATE_STORE_POSTGRES_OPT_IN=true` and `DATABASE_URL` validation.

### `F-002` (`HIGH`) — `grantConsent` Hardcodes `CLINICAL_REVIEW` & Lacks Multi-Scope / Expiry Write Path
- **File path:** [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L333-L395) (cf. `training-eligibility.policy.ts:401-420`)
- **Function/model/route/SQL object:** `PrismaEegDatasetRepository.grantConsent` / `EegConsentGrant`
- **Line numbers:** `L349`, `L363-L366`
- **Actual observed behavior:** Unconditionally inserts `scope: 'CLINICAL_REVIEW'`, `purpose: 'Clinical EEG review authorized by data owner'`, `expiresAt: null` (omitted), and `v1.0-legacy-json`. There is no API or repository path to grant `AI_TRAINING`, `MARKETPLACE_LISTING`, `CONSULTATION`, or `RESEARCH_DEIDENTIFIED` consents, or set `expiresAt`.
- **Risk classification:** `HIGH`
- **Recommended remediation:** Extend `GrantEegConsentRepoInput` and `grantConsentSchema` to accept validated `scope`, `purpose`, `policyVersionCode`, and optional `expiresAt`, and update `hasActiveConsent` to enforce scope-specific authorization.

### `F-004` (`HIGH`) — Shallow Startup Schema Validation (`pg_tables` Only)
- **File path:** [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L105-L137)
- **Function/model/route/SQL object:** `validateStateStoreStartup`
- **Line numbers:** `L105-L137` (`L115-L126`)
- **Actual observed behavior:** Only checks `pg_tables` for the 6 `REQUIRED_PHASE5A_TABLES` names; does not check `EegRawArtifact`, `_prisma_migrations` (`20261225183000_add_eeg_governance_and_communities`), `trg_immutable_eeg_access_audit_log`, `uq_eeg_consent_active_grant`, `uq_eeg_consent_active_broad_scope`, or `CHECK` constraints.
- **Risk classification:** `HIGH`
- **Recommended remediation:** Query `_prisma_migrations`, `pg_trigger`, `pg_indexes`, and `pg_constraint` on startup (and fail closed if any required migration/trigger/constraint is missing).

### `F-007` (`HIGH`) — Silent UI Fallbacks Masking Backend & DB Outages
- **File path:** [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx#L14-L138), [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L47-L340), [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx#L25-L415), [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L118), [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx#L60), [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx#L107-L123)
- **Function/model/route/SQL object:** `FALLBACK_COMMUNITIES`, `FALLBACK_RECORDINGS`, `CLINICAL_CONSULTATION_QUEUE`, `RESEARCH_PROJECTS_LEDGER`, `FALLBACK_CASES`, `FALLBACK_PACKAGES`, `RECOMMENDED_DOCTORS`
- **Line numbers:** `CommunitiesPage.tsx:L14-L138`; `EEGHubPage.tsx:L47-L137,L252-L253,L323-L340,L984,L1003`; `ProfessionalDashboardPage.tsx:L25-L75,L162,L218,L225,L344-L371,L393-L415`; `QeegStudioPanel.tsx:L118+,L1989,L2779`; `RewardsPage.tsx:L60+,L216,L366`; `PatientEegSummaryView.tsx:L107-L123`
- **Actual observed behavior:** Errors from React Query or `fetch` are ignored or caught silently across 5 modules (`CommunitiesPage.tsx`, `EEGHubPage.tsx`, `ProfessionalDashboardPage.tsx`, `QeegStudioPanel.tsx`, `RewardsPage.tsx`), rendering fabricated patient records (`rec-01`, `hoa_health`), fake memberships (`comm-01`), and fake clinical queue counts (`2`, `1`), while `PatientEegSummaryView.tsx` (no API fetch/swallowed error; safely defaults `deidentifiedConfirmed = false`) always renders hardcoded seed doctor usernames (`RECOMMENDED_DOCTORS`: `dr_minh`, `prof_lan`, `bs_noitru_khang`).
- **Risk classification:** `HIGH`
- **Recommended remediation:** Remove all production silent fallback constants, render explicit error/empty states (matching `ConsultationsPage.tsx:L634-L635`), and fetch recommended professionals from a verified API endpoint.

### `F-010` (`HIGH`) — Asymmetric Deidentification Defaults & `deidentifiedAttested` Left `false`
- **File path:** [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L257-L276), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1117)
- **Function/model/route/SQL object:** `PrismaEegDatasetRepository.createWithTransaction`, `EegDataset.deidentifiedAttested`, `NeuralTrainingSample.deidentifiedConfirmed`
- **Line numbers:** `prisma-eeg-dataset.repository.ts:L257-L276`; `schema.prisma:L868,L1117`
- **Actual observed behavior:** `createWithTransaction` never populates `deidentifiedAttested` or `deidentifiedAttestedAt`, leaving `EegDataset.deidentifiedAttested = false` in PG even when saved via `saveQeegAnalysisToPlatform` (`deidentifiedConfirmed: true`). Conversely, `NeuralTrainingSample.deidentifiedConfirmed` has `@default(true)` in Prisma (fail-open).
- **Risk classification:** `HIGH`
- **Recommended remediation:** Propagate `deidentifiedAttested` and `deidentifiedAttestedAt` through `CreateEegDatasetRepoInput` into `createWithTransaction`, and change `NeuralTrainingSample.deidentifiedConfirmed` default to `false` in a future schema migration.

### `F-013` (`MEDIUM`) — Unbounded `accessAuditLogs` (>100 Mismatch) & Unbounded `members` / List Queries
- **File path:** [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L64-L94), [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts#L27-L33)
- **Function/model/route/SQL object:** `buildDatasetInclude`, `listByOwner`, `listAccessibleByProfessional`, `COMMUNITY_INCLUDE`
- **Line numbers:** `prisma-eeg-dataset.repository.ts:L64-L94,L177-L216`; `prisma-community.repository.ts:L27-L33,L90-L105`
- **Actual observed behavior:** `buildDatasetInclude` fetches unbounded `accessAuditLogs` (vs JSON's `MAX_ACCESS_HISTORY_ENTRIES = 100` cap at `json-eeg-dataset.repository.ts:16`), guaranteeing `AUDIT_HISTORY_MISMATCH` in `shadow_verify` once >100 logs accrue. `listByOwner`, `listAccessibleByProfessional`, and `COMMUNITY_INCLUDE` (`members` join) lack pagination or count aggregation.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Paginate dataset/community queries, cap inline `accessHistory` consistently across adapters (with separate paginated audit endpoint), and compute community member count/self-membership in SQL instead of loading all `CommunityMember` rows.

### `F-014` (`MEDIUM`) — Prisma Repository Concurrency, Audit Linking & `isVerifiedOnly` TOCTOU Gaps
- **File path:** [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L333-L475), [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts#L107-L138), [communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts#L103-L116)
- **Function/model/route/SQL object:** `grantConsent`, `revokeConsent`, `PrismaCommunityRepository.addMember`, `joinCommunity`
- **Line numbers:** `prisma-eeg-dataset.repository.ts:L325,L345-L369,L389,L412,L438-L469`; `prisma-community.repository.ts:L107-L138`; `communities.service.ts:L103-L116`
- **Actual observed behavior:** (1) `grantConsent` does not lock `EegDataset` `FOR UPDATE`, risking `P2002` 409 on concurrent duplicate grants; (2) `revokeConsent` omits `expiresAt` filter, drops `revocationReason`, and logs only `activeGrants[0]` when revoking multiple grants; (3) post-write `findUniqueOrThrow` omits `deletedAt: null`; (4) `isVerifiedOnly` is checked outside `PrismaCommunityRepository.addMember` tx, and `ICommunityRepository` lacks `create`.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Lock dataset `FOR UPDATE` inside `grantConsent`, log one `EegAccessAuditLog` per revoked grant with `revocationReason`, enforce `deletedAt: null` on re-reads, and validate `isVerifiedOnly` inside `addMember`'s transaction.

### `F-015` (`MEDIUM`) — JSON Adapter `strictPersist` Gaps & `memberUserIds` Deletion Bug
- **File path:** [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L332-L571), [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L341-L460)
- **Function/model/route/SQL object:** `JsonEegDatasetRepository.enqueuePersist`, `JsonCommunityRepository.enqueuePersist`, `JsonCommunityRepository.addMember`
- **Line numbers:** `json-eeg-dataset.repository.ts:L239,L332-L371,L451,L475,L499,L534,L571`; `json-community.repository.ts:L250,L341-L380,L433-L438,L456-L460`
- **Actual observed behavior:** `JsonEegDatasetRepository` only passes `strictPersist=true` on `create` (when requested) and compensation, swallowing disk write errors on `recordProfessionalAccess`, `grantConsent`, and `revokeConsent`. `JsonCommunityRepository` lacks `strictPersist` entirely and `addMember` actively calls `userIds.delete(user.id)` (`L434`) while storing only `memberUsernames`.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Keep JSON backend read-only/deprecated post-cutover; if retained pre-cutover, propagate `strictPersist` to all mutations and preserve `memberUserIds`.

### `F-016` (`MEDIUM`) — Missing `ALLOWED_CATEGORY_LABELS` Validation & Duplicate Check Scope Bug
- **File path:** [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L312-L482), [neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L25-L71), [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L30-L68)
- **Function/model/route/SQL object:** `findRecentDuplicateNeuralSample`, `createNeuralSample`, `verifyNeuralSample`, `saveToPlatformSchema`
- **Line numbers:** `neural-db.service.ts:L312-L371,L453-L482`; `neural-db.schemas.ts:L25,L60,L68-L71`; `qeeg-save.service.ts:L30-L68`
- **Actual observed behavior:** Neither creation (`POST /api/neural-db/samples`, `POST /api/qeeg/save-to-platform`) nor verification (`PATCH /api/neural-db/samples/:id/verify`) validates `ALLOWED_CATEGORY_LABELS[clinicalCategory].includes(groundTruthLabel)`. Additionally, `findRecentDuplicateNeuralSample` does not filter by `datasetId`, so a sample with `datasetId: null` or another `datasetId` suppresses linking a new sample to the requested `datasetId`.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Enforce `ALLOWED_CATEGORY_LABELS` validation in Zod/service on both create and verify paths, wrap `verifyNeuralSample` in a transaction, and include `datasetId` in duplicate detection.

### `F-018` (`MEDIUM`) — Shallow `/api/health`, Unawaited Shutdown, Unmapped Prisma Errors & Zero APM
- **File path:** [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L125-L127), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L39-L45), [errorHandler.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L36-L45), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L462)
- **Function/model/route/SQL object:** `GET /api/health`, `shutdown`, `errorHandler`, `logging_collector`
- **Line numbers:** `app.ts:L78,L125-L127`; `index.ts:L39-L45`; `errorHandler.ts:L36-L45`; `postgresql.conf:L462`
- **Actual observed behavior:** `/api/health` returns static `{ status: 'ok' }` without probing PostgreSQL; `shutdown` calls `server.close()` without awaiting callback before `prisma.$disconnect()`; `errorHandler` maps `P2002`/`P2025` but not `P2003` or `PrismaClientInitializationError`; `#logging_collector = off` and zero structured logger/metrics/alerting exist.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Add `/api/ready` (`SELECT 1` + backend/telemetry summary), promisify `server.close()` on shutdown, map `P2003` (400/409) and `PrismaClientInitializationError` (503), and enable structured JSON logging + metrics.

### `F-019` (`MEDIUM`) — Synchronous `shadow-verifier` Read Overhead & Static Singleton Registry
- **File path:** [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts#L495-L615), [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L77-L95)
- **Function/model/route/SQL object:** `ShadowVerifyingEegDatasetRepository`, `ShadowVerifyingCommunityRepository`, `getStateStoreConfig`, `getStateStoreBundle`
- **Line numbers:** `shadow-verifier.ts:L499,L517,L537,L590,L605`; `state-store.registry.ts:L77-L95`
- **Actual observed behavior:** Shadow PG reads are `await`ed inline on every read request, doubling tail latency; `defaultConfig` and `defaultBundle` cache once at first invocation and never re-read environment flags.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Bound shadow reads with a timeout or async background queue with sampling during `shadow_verify`, and document restart-required cutover semantics (or expose controlled reload in health/admin).

### `F-020` (`MEDIUM`) — Process-Local Rate Limiting & Missing `writeLimiter` Coverage
- **File path:** [rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L26) (and route files under `server/src/modules/`)
- **Function/model/route/SQL object:** `writeLimiter`, `createLimiter`
- **Line numbers:** `rateLimit.ts:L26`; applied only in `posts.routes.ts:L35,L106`, `messages.routes.ts:L54`, `users.routes.ts:L66,L89`
- **Actual observed behavior:** `express-rate-limit` stores counters in single-process memory, and `writeLimiter` is omitted on `eegDatasetsRouter`, `communitiesRouter`, `neuralDbRouter`, `databankRouter`, `qeegRouter` (`/save-to-platform`), `verificationRouter`, `contributionsRouter`, `selfServiceRouter`, and non-financial `consultationsRouter` mutations.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Apply `writeLimiter` (and tighter per-user limits on expensive endpoints like `/qeeg/save-to-platform` and `/verifications`) across all state-changing routers, and back with Redis before horizontal scaling.

### `F-021` (`MEDIUM`) — Pre-Transaction Verification Document Disk Write & Single-Host Storage
- **File path:** [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L126-L155), [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100)
- **Function/model/route/SQL object:** `submitVerificationRequest`, `validateAndSaveVerificationFile`
- **Line numbers:** `verification.service.ts:L126-L155,L402-L407`; `uploadVerification.ts:L7,L100`
- **Actual observed behavior:** Writes credential document bytes synchronously to local `storage/verification_docs` *before* `prisma.$transaction` checks `ALREADY_VERIFIED` or persists DB rows, leaving orphaned sensitive files on disk on rejection/rollback.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Check eligibility and duplicate/already-verified status inside DB tx before writing file (or clean up written files in `catch` block), and migrate storage to encrypted object storage.

### `F-022` (`MEDIUM`) — Loose `:id` Validation & Service-Level Pre-Tx TOCTOU in `eeg-access`
- **File path:** [eeg-access.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L65-L99), [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L274-L429)
- **Function/model/route/SQL object:** `GET /:id`, `POST /:id/consent`, `DELETE /:id/consent/:professionalIdOrUsername`, `getDatasetByIdWithConsentCheck`, `grantDatasetConsent`, `revokeDatasetConsent`
- **Line numbers:** `eeg-access.routes.ts:L67,L78,L95`; `eeg-access.service.ts:L276,L322,L361-L365,L394,L414-L418`
- **Actual observed behavior:** Route params validate `z.string().trim().min(1).max(80)` without `DATASET_ID_FORMAT_REGEX`, and service functions read `repo.findById` outside the repository transaction before calling `grantConsent`/`revokeConsent`/`recordProfessionalAccess`.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Validate `:id` with `datasetIdSchema` at the route boundary and perform ownership/consent state checks inside the repository's locked transaction.

### `F-025` (`LOW`) — Unbounded Device Keys in `sampleRingBuffers`
- **File path:** [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L11-L53) (cleanup at [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L829))
- **Function/model/route/SQL object:** `sampleRingBuffers`
- **Line numbers:** `hardware.ws.ts:L11,L30,L51-L53`; `devices.service.ts:L829`
- **Actual observed behavior:** Each device's ring buffer is capped at 2,000 samples, but `Map` keys per `deviceCode` are never evicted on WebSocket disconnect or TTL expiry (only on `deleteDevice`).
- **Risk classification:** `LOW`
- **Recommended remediation:** Evict stale `sampleRingBuffers` entries on idle TTL or disconnect after flush.

---

## 8. Epistemic Summary (Verified Facts / Inferences / Unknowns / Recommendations)

| Category | Summary |
| :--- | :--- |
| **Verified Facts** | All 15 findings (`F-001`, `F-002`, `F-004`, `F-007`, `F-010`, `F-013`–`F-016`, `F-018`–`F-022`, `F-025`), exact file paths, line numbers, Zod schemas, transaction boundaries, and client fallback arrays were verified directly in static source files. |
| **Inferences** | In `shadow_verify` mode, once any dataset exceeds 100 `EegAccessAuditLog` rows, `PrismaEegDatasetRepository`'s unbounded include will systematically diverge from `JsonEegDatasetRepository`'s 100-entry cap (`AUDIT_HISTORY_MISMATCH`). |
| **Unknowns** | Runtime latency of `shadow_verify` under production-scale dataset/community counts and live PG connection pool saturation under `FOR SHARE` / `FOR UPDATE` contention were not measured because PostgreSQL was kept stopped. |
| **Recommendations** | Keep `STATE_STORE_BACKEND=json` until: (1) `F-002`, `F-004`, `F-007`, `F-010`, `F-014`, `F-016`, `F-018`, `F-020`, `F-021`, `F-022` are remediated; (2) `F-001` prod block is removed only in the controlled cutover release; and (3) multi-instance shared state (Redis/object storage) is provisioned if scaling >1 API instance. |
