# Phase 5C Implementation Report: Repository Abstraction & Feature-Flagged Persistence Switch

> **STATUS: PHASE 5C COMPLETE — VERIFIED ON ISOLATED POSTGRESQL & LIVE WEB REGRESSION**
>
> Phase 5C decoupled `eeg-access.service.ts` and `communities.service.ts` from direct `fs`/JSON storage by introducing domain repository interfaces, JSON adapters, Prisma/PostgreSQL adapters, shadow verification wrappers, and a fail-closed feature-flag registry. Production/dev defaults remain `STATE_STORE_BACKEND=json`, with zero mutations to `pbl4_web`, `pbl4_web_test`, `server/storage/state/*.json`, `schema.prisma`, API contracts, or frontend code.

**Document ID:** `NL-ARCH-P5C-IMPL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Architecture Reference:** [PHASE5C_REPOSITORY_ARCHITECTURE.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5C_REPOSITORY_ARCHITECTURE.md)

---

## 1. Executive Summary & Strict Scope Boundary Audit

| # | Safety Boundary / Scope Mandate | Phase 5C Observed State | Verdict |
| :--- | :--- | :--- | :--- |
| 1 | **Default Runtime Persistence (`json`)** | `resolveStateStoreConfig` defaults `STATE_STORE_BACKEND` to `'json'` and `STATE_STORE_POSTGRES_OPT_IN` to `false` | **PASS** |
| 2 | **Dev Database `pbl4_web` Untouched** | Verified `8` `_prisma_migrations` rows and `36` `public` tables before and after Phase 5C | **PASS** |
| 3 | **Test Database `pbl4_web_test` Untouched by Isolated/Playwright Runs** | Verified `9` `_prisma_migrations`, `43` `public` tables, `EegDataset=0`, `Community=0`; full Vitest suite ran cleanly on `pbl4_web_test` | **PASS** |
| 4 | **Original JSON State Files Unchanged** | `eeg_datasets.json` (`4,976 B`) and `communities.json` (`4,064 B`) SHA-256 checksums identical before and after all runs | **PASS** |
| 5 | **Prisma Schema & Migrations Untouched** | Zero edits to `server/prisma/schema.prisma` or `server/prisma/migrations/*` | **PASS** |
| 6 | **No API Contract or Frontend Changes** | Zero changes to `client/`, `mobile/`, route paths, HTTP status codes, or response DTO shapes | **PASS** |
| 7 | **Zero Prisma Leakage Beyond Adapters** | Services import only domain DTOs & repository interfaces from `modules/state-store/` | **PASS** |
| 8 | **Authorization Kept in Services** | `assertVerifiedProfessional`, ownership checks, and consent gates remain solely in `eeg-access.service.ts` and `communities.service.ts` | **PASS** |
| 9 | **Fail-Closed Startup & Zero Silent Fallback** | `validateStateStoreStartup` checks 6 Phase 5A tables; `postgres` mode throws DB errors rather than falling back to JSON | **PASS** |
| 10 | **Production Guardrail Active** | `STATE_STORE_BACKEND=postgres` throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` when `NODE_ENV=production` | **PASS** |
| 11 | **Shadow Verification Non-Mutating** | `ShadowVerifying*Repository` writes only to JSON primary, clones read snapshots, and redacts PII/clinical notes from bounded logs | **PASS** |
| 12 | **Isolated Test DB Lifecycle** | Disposable `pbl4_web_phase5c_iso` created (`UTF8`/`C`), migrated (9 migrations), tested, Playwright-verified, and dropped | **PASS** |

---

## 2. Complete Inventory of Created & Modified Files

### 2.1 Created Files (`12` Files — `4,700` Total Lines)

| # | File Path | Exact Lines | Responsibility |
| :--- | :--- | :--- | :--- |
| 1 | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) | `137` | Parses & validates `STATE_STORE_BACKEND`, `STATE_STORE_POSTGRES_OPT_IN`, `STATE_STORE_SHADOW_LOG_LIMIT`, and executes `validateStateStoreStartup` against `REQUIRED_PHASE5A_TABLES` (`6` tables) |
| 2 | [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) | `104` | Defines `IEegDatasetRepository` port and domain DTOs (`EegDatasetRecord`, `ConsentedProfessionalEntry`, `EegAccessHistoryEntry`, `CreateEegDatasetRepoInput`, etc.) |
| 3 | [community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/community.repository.ts) | `33` | Defines `ICommunityRepository` port, `CommunityCategory`, and `CommunityDomainRecord` |
| 4 | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) | `542` | File-backed `Map` persistence for `eeg_datasets.json` with serialized `persistQueue`, atomic temp-file rename, `100`-entry history cap, and `onMalformedRecord` diagnostics |
| 5 | [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts) | `464` | File-backed `Map` persistence for `communities.json` with serialized `persistQueue`, atomic temp-file rename, category/search filtering, and `onMalformedRecord` diagnostics |
| 6 | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) | `445` | Transactional PostgreSQL implementation of `IEegDatasetRepository` over `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, and append-only `EegAccessAuditLog` |
| 7 | [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts) | `164` | Transactional PostgreSQL implementation of `ICommunityRepository` over `Community` and `CommunityMember` |
| 8 | [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts) | `622` | `AsyncLocalStorage` correlation ID helpers, normalized comparators across all 9 `ShadowMismatchCategory` values, bounded PII-free `ShadowVerificationTelemetry`, and `ShadowVerifying*Repository` wrappers |
| 9 | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts) | `111` | `createStateStoreBundle`, lazy singleton getters (`getEegDatasetRepository`, `getCommunityRepository`, `getShadowTelemetry`), and `setStateStoreBundleForTesting` override |
| 10 | [vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts) | `41` | Isolated Vitest configuration targeting `tests/**/*.spec.ts`; hard-blocks empty URLs, `pbl4_web`, and `pbl4_web_test` |
| 11 | [phase5c_repository_unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_repository_unit.test.ts) | `1,084` | `15` unit/API tests covering config validation, startup schema checks, zero silent fallback, JSON contract/concurrency/malformed handling, shadow mismatch matrix, PII redaction, and Express `shadow_verify` regression |
| 12 | [phase5c_postgres_isolated.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_postgres_isolated.spec.ts) | `953` | `7` live PostgreSQL integration tests executed strictly against `pbl4_web_phase5c_iso` |

### 2.2 Modified Files (`5` Files — `756` Total Lines)

| # | File Path | Exact Lines | Specific Phase 5C Modifications |
| :--- | :--- | :--- | :--- |
| 1 | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) | `104` | Added optional `STATE_STORE_BACKEND`, `STATE_STORE_POSTGRES_OPT_IN`, `STATE_STORE_SHADOW_LOG_LIMIT` to `envSchema` (`L50-L52`) and validated them via `resolveStateStoreConfig()` inside `loadEnv()` (`L71-L77`, `L97-L99`) |
| 2 | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts) | `162` | Added `runWithCorrelationId(req.header('x-request-id') \|\| randomUUID(), () => next())` middleware (`L67-L70`) to propagate request correlation IDs to shadow telemetry |
| 3 | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts) | `53` | Added `await validateStateStoreStartup(prisma, getStateStoreConfig())` before binding HTTP/WS listeners (`L12-L17`), failing closed if Phase 5A tables are missing when `backend !== 'json'` |
| 4 | [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | `298` | Replaced in-module JSON `Map`/file persistence with `getEegDatasetRepository()` calls while retaining all ownership, verified-professional, and consent-enforcement business rules |
| 5 | [communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts) | `139` | Replaced in-module JSON `Map`/file persistence with `getCommunityRepository()` calls while preserving `CommunityItemDto` mapping and `isVerifiedOnly` verification gates |

---

## 3. Pre-Implementation Codebase Findings & Deliberate Non-Breaking Decisions

1. **Intentional Omission of Unused Route Operations:** Inspection of [eeg-access.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts) and [communities.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.routes.ts) confirmed that the platform currently exposes:
   - EEG Routes: `GET /my`, `POST /`, `GET /workspace`, `GET /:id`, `POST /:id/consent`, `DELETE /:id/consent/:professionalIdOrUsername` (no `PATCH` or `DELETE` dataset routes).
   - Community Routes: `GET /`, `POST /:id/join`, `DELETE /:id/join` (no `POST /` community creation or `GET /:id` detail route).
   - Accordingly, `IEegDatasetRepository` and `ICommunityRepository` expose only the methods actively consumed by services and cross-module helpers (`assertDatasetOwnershipForListing`), avoiding dead-code mutation surfaces.
2. **Legacy Synthetic `seed-*` IDs & `memberUserIds: []` Compatibility:** Default seeded records in `eeg_datasets.json` use synthetic `seed-owner-hoa`, `seed-dr-minh`, `seed-prof-lan`, and `seed-owner-tuan` identifiers, while `communities.json` stores `memberUsernames` with `memberUserIds: []`. Both `Json*Repository` and `eeg-access.service.ts` / `communities.service.ts` preserve dual matching (`id` OR `username`) so seeded data works seamlessly in `json` mode while `Prisma*Repository` resolves relational UUIDs seamlessly in `postgres` and `shadow_verify` modes.
3. **Preserved `User` Lookup Boundary:** Application services still query `prisma.user` for authentication/actor context (`getMyPersonalDatasets`, `createPersonalDataset`, `grantDatasetConsent`, `listCommunities`, `joinCommunity`, `leaveCommunity`), isolating user-identity resolution from dataset/community storage.

---

## 4. Security, Privacy & Fail-Closed Guarantees

1. **No Silent Fallback from PostgreSQL to JSON:** In `STATE_STORE_BACKEND=postgres`, `state-store.registry.ts` returns `PrismaEegDatasetRepository` and `PrismaCommunityRepository` directly. Any database outage or query exception propagates to the Express error handler rather than serving stale JSON data.
2. **Production Opt-In Lockout:** Even if `STATE_STORE_POSTGRES_OPT_IN=true` is set, `resolveStateStoreConfig` throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` whenever `NODE_ENV=production` during Phase 5C.
3. **PII-Free Shadow Telemetry:** `ShadowVerificationTelemetry` logs only operation names, entity IDs, `ShadowMismatchCategory` codes, field names, sanitized error class names (`err.name`), and `x-request-id` correlation IDs. Sensitive fields (`clinicalNote`, `patientCode`, audit `note` prose, emails, and passwords) are excluded from `ShadowMismatch` details and verified absent via sentinel assertions in `phase5c_repository_unit.test.ts` (`L926-L976`).
4. **Atomic JSON Persistence Under Concurrency:** `JsonEegDatasetRepository` and `JsonCommunityRepository` chain writes onto `this.persistQueue` and write via unique `.tmp` files followed by `rename`, preventing partial-write JSON corruption and stale `.tmp` accumulation.
