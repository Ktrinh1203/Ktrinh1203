# Phase 5D-C1 Implementation Report: Prevent New Orphan Dataset References

> **[GATE_STATUS: APPROVED WITH RESTRICTIONS — DOCUMENTED LIMITATIONS REMAIN]**
>
> **Scope & Safety Confirmation:** Phase 5D-C1 hardens **all active backend write paths** that create or reference `EegDataset` (`datasetId`) at the application and repository layers without altering the Prisma schema, database migrations, existing JSON state snapshots, frontend/mobile clients, or the `3` historical orphan rows in `pbl4_web`. Production and development defaults remain `STATE_STORE_BACKEND=json`, and `NODE_ENV=production` remains locked out of `postgres` mode during Phase 5C/5D-C1.

**Document ID:** `NL-ARCH-P5DC1-IMPL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Companion Deliverables:**
- [PHASE5D_C1_WRITE_PATH_INVENTORY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_WRITE_PATH_INVENTORY.md)
- [PHASE5D_C1_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_TEST_VALIDATION.md)
- [PHASE5D_C1_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_ROLLBACK_PLAN.md)

---

## 1. Executive Confirmation Checklist (Phase 5D-C1 Boundary Audit)

| # | Mandatory Safety / Scope Invariant | Verified Observed State | Status |
| :--- | :--- | :--- | :--- |
| 1 | **Historical Orphans Unchanged** | `3` `NeuralTrainingSample` rows in `pbl4_web` (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) retain exact 3-row SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` | **CONFIRMED** |
| 2 | **Dev Database `pbl4_web` Untouched** | `8` `_prisma_migrations`, `36` `public` tables, `15` `NeuralTrainingSample`, `5` `DataBankListing`, `4` `ConsultationTicket` | **CONFIRMED** |
| 3 | **Zero Schema / Migration Changes** | Deferred `@relation` back-relations in [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1133) remain commented; `0` edits to `server/prisma/migrations/*`; `0` `prisma db push` executions | **CONFIRMED** |
| 4 | **No Production PostgreSQL Cutover** | `STATE_STORE_BACKEND` remains `json` by default; `postgres` remains blocked in `NODE_ENV=production` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) | **CONFIRMED** |
| 5 | **Original JSON State Files Unchanged** | [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`; [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) SHA-256 `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | **CONFIRMED** |
| 6 | **No Mobile / Client / Package Mutations** | Zero Phase 5D-C1 edits in `mobile/`, `client/`, or `server/package.json` | **CONFIRMED** |

---

## 2. Files Added (`3` Code/Test Files + `4` Docs)

| # | File Path | Total Lines | Responsibility & Key Exports |
| :--- | :--- | :--- | :--- |
| 1 | [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts) | `246` | Exports `saveToPlatformSchema` (`L30-L68`), `SaveToPlatformInput` (`L70`), `CompensationErrorLogEntry` (`L72-L77`), `SaveQeegToPlatformDeps` (`L79-L93`), `SaveQeegToPlatformResult` (`L95-L99`), and `saveQeegAnalysisToPlatform` (`L101-L246`) orchestrating 24h deduplication pre-check, atomic PG `$transaction`, and strict JSON persistence + compensation |
| 2 | [phase5d_referential_integrity.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_referential_integrity.test.ts) | `1,194` | `13` tests (`8` unit/repository tests at `L237-L779` + `5` real Supertest HTTP integration & boundary failure-injection tests at `L809-L1193`) running against `pbl4_web_test` and `os.tmpdir()` JSON stores |
| 3 | [phase5d_c1_postgres_integrity.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c1_postgres_integrity.spec.ts) | `617` | `6` isolated PostgreSQL integration tests (`L210-L616`) verifying HTTP endpoints, `FOR SHARE` row locking under concurrency, single-`$transaction` rollback, and zero silent fallback against `pbl4_web_phase5dc1_iso` |
| 4 | [PHASE5D_C1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_IMPLEMENTATION_REPORT.md) | — | Master Phase 5D-C1 implementation report (this document) |
| 5 | [PHASE5D_C1_WRITE_PATH_INVENTORY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_WRITE_PATH_INVENTORY.md) | — | Complete inventory of all `datasetId` write/reference surfaces, 6 invariants, flow diagram, and error matrix |
| 6 | [PHASE5D_C1_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_TEST_VALIDATION.md) | — | Full execution log, 16-file Vitest matrix, isolated PG verification, Playwright smoke check, and isolation proofs |
| 7 | [PHASE5D_C1_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_ROLLBACK_PLAN.md) | — | Zero-DB code rollback runbook and `save_to_platform_compensation_failed` incident playbook |

---

## 3. Files Modified (`12` Backend TypeScript Files)

*(All `12` modified files reside exclusively under `server/src/modules/` — covering the `state-store`, `eeg`, `neural-db`, `consultations`, `databank`, and `qeeg` modules.)*

| # | File Path | Total Lines | Exact Phase 5D-C1 Line Ranges & Modifications |
| :--- | :--- | :--- | :--- |
| 1 | [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) | `126` | Added `DATASET_ID_FORMAT_REGEX` (`L3`), `datasetIdSchema` (`L5-L10`), `CreateEegDatasetRepoInput.strictPersist?: boolean` (`L71`), and optional `IEegDatasetRepository.removeUnreferencedForCompensation` (`L121-L124`) |
| 2 | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) | `576` | Added `strictPersist = false` to `enqueuePersist` (`L332-L371`, throwing at `L363-L365`), `create()` RAM rollback (`L450-L455`), and idempotent `removeUnreferencedForCompensation` (`L459-L482`) |
| 3 | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) | `476` | Documented intentional omission of `removeUnreferencedForCompensation` (`L218-L220`), extracted `loadDatasetById` (`L222-L232`), added `findByIdWithTransaction` with `SELECT id FROM "EegDataset" ... FOR SHARE` (`L238-L251`), and extracted `createWithTransaction` (`L253-L296`) |
| 4 | [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts) | `629` | Added `ShadowVerifyingEegDatasetRepository.removeUnreferencedForCompensation` (`L564-L569`) delegating exclusively to `this.primary` (never shadow) |
| 5 | [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | `429` | Re-exported `DATASET_ID_FORMAT_REGEX` & `datasetIdSchema` (`L22`); added `DatasetReferencePolicy` (`L40`), `AssertDatasetReferenceOptions` (`L42-L51`), `assertAuthorizedDatasetReference` (`L58-L127`), refactored `assertDatasetOwnershipForListing` (`L133-L148`), extracted `preparePersonalDatasetCreateInput` (`L184-L220`), added `strictPersist` to `createPersonalDataset` (`L226-L233`), and added `compensateCreatedPersonalDataset` (`L239-L249`) |
| 6 | [neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts) | `78` | Imported `datasetIdSchema` (`L2`) and replaced loose string validation with `datasetId: datasetIdSchema.nullable().optional()` (`L22`) |
| 7 | [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | `609` | Imported `assertAuthorizedDatasetReference` (`L13`) & state-store helpers (`L16-L19`); exported `findRecentDuplicateNeuralSample` (`L305-L343`) & `CreateNeuralSampleOptions` (`L345-L349`); hardened `createNeuralSample` (`L351-L444`) to validate non-null `datasetId` with `FOR SHARE` in PG mode or repository check in JSON/shadow mode prior to dedup/insert |
| 8 | [consultations.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts) | `40` | Imported `datasetIdSchema` (`L3`) and tightened `createConsultationSchema.datasetId` to `datasetIdSchema.nullable().optional()` (`L24`) |
| 9 | [consultations.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts) | `496` | Imported `assertAuthorizedDatasetReference` (`L5`) and enforced `OWNER_ONLY` + `lockForShare: true` validation inside `createConsultation` `$transaction` (`L163-L171`) before escrow debit or ticket insert |
| 10 | [databank.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.schemas.ts) | `30` | Imported `datasetIdSchema` (`L3`) and tightened `createDataBankListingSchema.datasetId` to `datasetIdSchema.nullable().optional()` (`L11`) |
| 11 | [databank.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts) | `281` | Imported state-store helpers (`L6-L9`); updated `createDataBankListing` (`L140-L163`) to wrap `assertDatasetOwnershipForListing(..., { tx })` + `tx.dataBankListing.create` inside `prisma.$transaction` when `isPgMode` |
| 12 | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts) | `386` | Replaced inline dual-store calls in `POST /api/qeeg/save-to-platform` with `saveQeegAnalysisToPlatform(auth.userId, input)` (`L9-L12`, `L381-L386`) |

---

## 4. Files & Assets Explicitly NOT Modified

- **Prisma Schema & Migrations:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) (`1,279` lines; deferred back-relations at `L1129-L1133` remain commented) and all `9` migration directories under `server/prisma/migrations/`.
- **Production/Dev JSON Snapshots:** [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) and [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json).
- **Databases & Historical Orphans:** `pbl4_web` (including the `3` historical `NeuralTrainingSample` rows `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`) was not mutated; no `prisma db push` or PG cutover was performed.
- **Frontend & Dependencies:** `client/`, `mobile/`, and `server/package.json` contain zero Phase 5D-C1 edits.

---

## 5. Summary of Write-Path Inventory

All backend services and endpoints touching `datasetId`, `EegDataset`, `NeuralTrainingSample`, `ConsultationTicket`, `DataBankListing`, `HealthCheckIn`, and `DeviceRecordingSession` were audited:

1. **Hardened Child `datasetId` Write Paths (`3` HTTP endpoints):** `POST /api/neural-db/samples`, `POST /api/consultations`, and `POST /api/databank` enforce `datasetIdSchema` at Zod parsing (`400 VALIDATION_ERROR`) and `assertAuthorizedDatasetReference` (`OWNER_ONLY`) before any insert or wallet escrow.
2. **Hardened Atomic / Compensated Dual-Write Path (`1` HTTP endpoint):** `POST /api/qeeg/save-to-platform` delegates to `saveQeegAnalysisToPlatform`, eliminating dangling datasets on retry and preventing half-saved child/parent splits.
3. **Parent Dataset Write Paths:** `POST /api/eeg-datasets` (`createPersonalDataset`) and consent routes remain governed by `IEegDatasetRepository` without silent fallback.
4. **Non-`datasetId` Sibling Entities:** `HealthCheckIn` ([self-service.service.ts:L25-L47](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/self-service/self-service.service.ts#L25-L47)) references optional `neuralSampleId` (validated via `prisma.neuralTrainingSample.findUnique`), and `DeviceRecordingSession` ([devices.service.ts:L676, L1141](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L676)) has no `datasetId` column yet.

Full details and diagrams are documented in [PHASE5D_C1_WRITE_PATH_INVENTORY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_WRITE_PATH_INVENTORY.md).

---

## 6. Centralized Validation & Authorization Mechanism

1. **Strict Format Contract ([eeg-dataset.repository.ts:L3-L10](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts#L3-L10)):**
   - `DATASET_ID_FORMAT_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/`
   - `datasetIdSchema` trims input, enforces `1..80` characters, and rejects path traversal (`../`), spaces, quotes, leading punctuation, or SQL/delimiter characters.
   - HTTP schemas return `400 VALIDATION_ERROR`; direct service calls failing regex check inside `assertAuthorizedDatasetReference` (`L61-L64`) throw `400 INVALID_DATASET_ID`.
2. **Centralized Gate (`assertAuthorizedDatasetReference` at [eeg-access.service.ts:L58-L127](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L58-L127)):**
   - Supports two explicit policies (`DatasetReferencePolicy` at `L40`):
     - `'OWNER_ONLY'` (default for `createNeuralSample`, `createConsultation`, and `assertDatasetOwnershipForListing`).
     - `'OWNER_OR_CONSENTED_VERIFIED_PRO'` (verifies both `assertVerifiedProfessional` and `hasActiveConsent` for future shared-reference workflows).
   - **Anti-Enumeration (`403`):** Missing datasets, soft-deleted datasets (`deletedAt IS NOT NULL`), missing actor records, and unauthorized owner mismatches all return identical `403` status, error code, and message (`DATASET_REFERENCE_FORBIDDEN` for Neural DB/Consultations, or `DATA_OWNER_CONSENT_REQUIRED` when `assertDatasetOwnershipForListing` overrides `errorCode` at `L142-L144`).
   - **PostgreSQL Concurrency Guard (`FOR SHARE`):** When `tx` is active in PostgreSQL mode, `PrismaEegDatasetRepository.findByIdWithTransaction` (`L243-L249`) issues `SELECT id FROM "EegDataset" WHERE id = ${datasetId} AND "deletedAt" IS NULL FOR SHARE`, blocking concurrent soft-deletes (`deletedAt = NOW()`) until the child transaction commits.
   - **Clean Layering & Zero Silent Fallback:** Routes (`qeeg.routes.ts`, `neural-db.routes.ts`, `consultations.routes.ts`, `databank.routes.ts`) contain **zero** Prisma queries, and `postgres` mode never falls back to `JsonEegDatasetRepository` if PostgreSQL fails.

---

## 7. Failure-Handling & Cross-Store Consistency Strategy

1. **Pre-Creation 24h Deduplication (`saveQeegAnalysisToPlatform` at [qeeg-save.service.ts:L162-L197](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L162-L197)):**
   - Calls `findRecentDuplicateNeuralSample` **before** creating any `EegDataset`.
   - If the duplicate points to an active, owned `datasetId`, returns `{ dataset, sample, deduplicated: true }` without allocating a dangling `rec-*` record.
   - If the duplicate has `datasetId = null` or references a non-owned/missing historical orphan, sets `skipDedup: true` (`L196`) so a fresh linked pair (`sample.datasetId === dataset.id`) is created cleanly without mutating historical rows.
2. **PostgreSQL Mode (`backendMode === 'postgres'` at [qeeg-save.service.ts:L200-L214](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L200-L214)):**
   - Executes `preparePersonalDatasetCreateInput`, `createWithTransaction` (`EegDataset` + `EegAccessAuditLog`), and `createNeuralSample` inside a **single atomic `db.$transaction`**.
   - Any constraint failure (e.g., `eeg_dataset_positive_dimensions`) or sample error rolls back all `3` tables (`0` rows left). `PrismaEegDatasetRepository` omits `removeUnreferencedForCompensation` by design because `EegAccessAuditLog` enforces `onDelete: Restrict` + `trg_immutable_eeg_access_audit_log`.
3. **JSON / `shadow_verify` Mode ([qeeg-save.service.ts:L217-L245](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L217-L245)):**
   - Calls `createPersonalDataset(..., { strictPersist: true })`. If disk write fails, `JsonEegDatasetRepository.create` deletes the entry from RAM (`L453`) and aborts before `createNeuralSample` is ever invoked.
   - If `createNeuralSample` fails after strict JSON persistence succeeds, `compensateCreatedPersonalDataset` invokes `removeUnreferencedForCompensation` (idempotent, verifies `ownerId` and `consentedProfessionals.length === 0`, removes from RAM + disk, and restores RAM on persist failure).
   - If compensation itself throws, `saveQeegAnalysisToPlatform` emits a PII-free structured log (`event: 'save_to_platform_compensation_failed'`, `datasetId`, `correlationId`, `errorName`) and **rethrows the original `sampleErr` verbatim**.

---

## 8. Test Coverage & Verified Results Summary

All validation suites passed with exit code `0` after final code edits:
- **Typecheck & Builds:** `npm.cmd run typecheck` (`exit 0`), `npm.cmd run build -w server` (`exit 0`), `npm.cmd run build -w client` (`exit 0`, `2,031` modules in `1.96s`).
- **Full Backend Vitest (`pbl4_web_test`):** **`16/16` files, `126/126` tests PASS** (including `phase5d_referential_integrity.test.ts` `13/13`).
- **Isolated PostgreSQL (`pbl4_web_phase5dc1_iso`):** **`2/2` files, `13/13` tests PASS** (`phase5d_c1_postgres_integrity.spec.ts` `6/6` + `phase5c_postgres_isolated.spec.ts` `7/7`).
- **Live Web Playwright Smoke (`1440x900`, `json` backend):** `0` console errors, `0` page errors, `0` HTTP 4xx/5xx errors.

Full evidence and per-test mappings are recorded in [PHASE5D_C1_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_TEST_VALIDATION.md).

---

## 9. Known Limitations & Remaining Theoretical Orphan Paths

### 9.1 Known Limitations
1. **No Cross-Store 2PC in `json` / `shadow_verify` Mode:** While `saveQeegAnalysisToPlatform` uses `strictPersist: true` and idempotent compensation, JSON file writes and PostgreSQL `NeuralTrainingSample` inserts remain two separate commits without two-phase commit (2PC).
2. **External File Mutation TOCTOU Window (`json` mode):** Because `JsonEegDatasetRepository` reads into an in-memory `Map` and serializes writes via `persistQueue`, external out-of-process edits to `eeg_datasets.json` during runtime are not synchronized with child writes.
3. **`resetEegDatasetStore()` Test Helper ([eeg-access.service.ts:L29-L31](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L29-L31)):** Exposed for test isolation (`JsonEegDatasetRepository.resetForTesting()` resets to `rec-01..03`). `PrismaEegDatasetRepository` intentionally does not implement `resetForTesting()`, so calling it in `postgres` mode is a no-op, whereas calling it against a persistent JSON store would discard non-seed datasets.
4. **Strict `OWNER_ONLY` Without `ADMIN` Bypass:** `assertAuthorizedDatasetReference` enforces `OWNER_ONLY` on child creation (`neural-db`, `consultations`, `databank`) without an `ADMIN` override, meaning administrators cannot attach another user's `datasetId`.
5. **Production PostgreSQL Lockout Still Active:** `NODE_ENV=production` still rejects `STATE_STORE_BACKEND=postgres` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) pending historical orphan remediation and Migration #9 cutover.

### 9.2 Remaining Theoretical Orphan Creation Paths
1. **Hard Process Crash (`SIGKILL` / Power Loss) in `json` / `shadow_verify` Mode:** If the Node.js process is terminated abruptly *after* `createPersonalDataset` commits to `eeg_datasets.json` and *before* `createNeuralSample` (or compensation) completes, an unreferenced `EegDataset` (`dataset` without sample) can remain in JSON — or conversely, if an external crash occurs between uncompensated retries, a split state could occur.
2. **Direct Out-of-Band SQL / Script Writes:** Any manual SQL `INSERT`/`UPDATE`, Prisma script, or `seed.ts` execution bypassing service methods can still write an arbitrary string to `datasetId` until database-level Foreign Keys are enabled.
3. **Misuse of `resetEegDatasetStore()` in Non-Test JSON Mode:** Invoking `resetEegDatasetStore()` on a live JSON-backed process would wipe dynamically saved `rec-*` entries while leaving PostgreSQL `NeuralTrainingSample` / `ConsultationTicket` / `DataBankListing` rows intact.

---

## 10. Why Schema-Level Foreign Keys Remain Required

Application-level validation in Phase 5D-C1 eliminates **all normal API-driven orphan creation** (`POST /api/neural-db/samples`, `POST /api/consultations`, `POST /api/databank`, `POST /api/qeeg/save-to-platform`), but it cannot replace database-enforced ACID referential integrity. Schema-level Foreign Keys (`ON DELETE SET NULL ON UPDATE CASCADE` via `NOT VALID` -> `VALIDATE CONSTRAINT`) remain mandatory after resolving `pbl4_web`'s `3` historical orphans (`rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`), deploying Migration #9, and cutting over to `STATE_STORE_BACKEND=postgres`, because only PostgreSQL FK constraints guarantee:
- Protection against direct SQL, migrations, administrative scripts, and future modules bypassing service validators.
- Cross-process atomicity and isolation across multiple backend replicas without relying solely on application `FOR SHARE` discipline.
- Safe schema enforcement enabling the deferred Prisma `@relation` back-relations in [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1133).

---

**Final Phase 5D-C1 Gate:** **`APPROVED WITH RESTRICTIONS — DOCUMENTED LIMITATIONS REMAIN`**
