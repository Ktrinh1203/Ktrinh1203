# Phase 5D-E1 Remediation Acceptance Criteria & Verification Matrix

> **Document Status:** DESIGN & PLANNING ONLY — Zero repository source, schema, migration, or state files have been modified.  
> **Scope:** Objective, binary Pass/Fail acceptance criteria (`AC-001-1`–`AC-011-5`) and mandatory negative fail-closed tests for `F-001` through `F-011`.  
> **Cutover Gate Status:** PostgreSQL cutover remains **`NOT READY`**.

---

## 1. Global Non-Negotiable Rules

1. **NO weakening `F-001`:** The Phase 5C production guard (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` in [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82)) MUST NOT be removed, bypassed, or commented out until all P0 remediation sub-phases (`5D-E2A`–`5D-E2F`) pass their acceptance criteria and `5D-E2G` replaces it with a stricter deep readiness gate.
2. **NO weakening Phase 5D-C2.1 `training-eligibility.policy.ts`:** [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L316-L448) MUST remain strictly fail-closed (`scope === 'AI_TRAINING'`, `expiresAt === null || expiresAt > now`, `deidentifiedConfirmed === true`, and `ALLOWED_CATEGORY_LABELS` enforcement).
3. **NO `prisma db push`:** All schema changes MUST use versioned Prisma SQL migrations (`prisma migrate deploy` / `prisma migrate dev` in isolated dev) and safe two-step locking (`NOT VALID` -> `VALIDATE CONSTRAINT`) where applicable.
4. **NO RPO/RTO compliance claim without timed empirical drill:** Documented targets (`RPO <= 1 min`, `RTO <= 10 min`) cannot be marked compliant until measured in a timed off-host backup + WAL PITR restore drill (`F-008`).
5. **NO silent JSON fallback:** Under `STATE_STORE_BACKEND=postgres`, database outages or query failures MUST propagate errors and fail closed — never silently fall back to `eeg_datasets.json`, `communities.json`, or client `FALLBACK_*` arrays.
6. **NO real patient/EEG data in staging or CI:** All GitHub Actions CI jobs, isolated PG specs, and Playwright UI tests MUST use synthetic, de-identified test fixtures only.

---

## 2. Design Target vs. Empirically Verified Metric (`F-008` Epistemic Boundary)

| Metric Category | Design Target (Documented Expectation) | Current Empirically Verified Baseline | What Is Required to Claim Verification |
| :--- | :--- | :--- | :--- |
| **Pre-Cutover Rollback** | `RTO < 5 min`, `RPO = 0` ([PHASE4_DATABASE_MIGRATION_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_DATABASE_MIGRATION_PLAN.md#L448)) | Manual local custom dump (`pbl4_web_full.dump`: `294,876 B` in C2.2; `319,478 B` in 5D-A native check restored in ~42s locally) — **Verified Fact** on tiny seed DB only. | Automated off-host dump + timed restore check executed by scheduled job (`AC-008-2`). |
| **Post-Cutover PITR** | `RPO <= 1 min` (WAL PITR), `RTO <= 10 min` ([PHASE4_DATABASE_MIGRATION_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_DATABASE_MIGRATION_PLAN.md#L453)) | **NOT VERIFIED** — `#wal_level = replica`, `#archive_mode = off`, `#archive_command = ''` in [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L216-L268), zero off-host replication (**Verified Fact**). | Timed PITR drill under realistic synthetic dataset load proving target timestamp recovery (`AC-008-3`, `AC-008-4`). |

---

## 3. Binary Acceptance Criteria Matrix (`F-001` – `F-011`)

> **Verification Command Note (Verified Fact):** `test:isolated` does not exist as an npm script in [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L6-L17). Isolated PostgreSQL specs MUST be invoked as `npx vitest run --config vitest.isolated.config.ts` from `server/` with `PHASE5C_ISOLATED_DATABASE_URL` pointing to an isolated database (neither `pbl4_web` nor `pbl4_web_test`).

### `WS-1`: Security & Persistence Activation (`F-001`, `F-004`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-001-1` | `F-001` | `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` is replaced by a Phase 5D readiness gate ONLY after `5D-E2A`–`5D-E2F` pass, and `NODE_ENV=production` + `STATE_STORE_BACKEND=postgres` STILL rejects boot unless `STATE_STORE_POSTGRES_OPT_IN=true`, non-default secrets, TLS `DATABASE_URL`, and deep schema check pass. | `npm run test -w server` (`phase5c_repository_unit.test.ts` updated assertions) + `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `0` skipped tests; production boot without opt-in/TLS/secrets throws deterministic error. | `5D-E2G` |
| `AC-001-2` | `F-001` | In `STATE_STORE_BACKEND=postgres`, transient or hard PostgreSQL query failure propagates HTTP `503`/`500` and NEVER falls back to JSON files. | Isolated PG spec killing/blocking PG mid-request or mocking Prisma throw in unit test | `exit code 0`; response status `>= 500`; `json-eeg-dataset.repository` read count = `0`. | `5D-E2G` |
| `AC-004-1` | `F-004` | `validateStateStoreStartup` verifies all `7` Phase 5A tables (`+ EegRawArtifact`), Migration #9 in `_prisma_migrations` (`finished_at IS NOT NULL`), both immutability triggers (`trg_immutable_eeg_access_audit_log`, `trg_immutable_credit_transaction`), both partial unique consent indexes (`uq_eeg_consent_active_grant`, `uq_eeg_consent_active_broad_scope`), Mig #9 `CHECK` constraints, and `EegDataset.deidentifiedAttested` column. | `npm run test -w server` + `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `validateStateStoreStartup` resolves only when all schema invariants are present. | `5D-E2G` |
| `AC-004-2` | `F-004` | Dropping any required trigger, partial unique index, `CHECK` constraint, or Migration #9 row in an isolated test DB causes `validateStateStoreStartup` to throw `STATE_STORE_SCHEMA_MISSING` (or specific invariant error) and abort server startup. | Isolated PG negative test dropping each invariant inside an isolated DB / rollback fixture | `exit code 0` on negative test suite; server boot exits non-zero (`process.exit(1)` path) for each missing invariant. | `5D-E2G` |

### `WS-2`: Consent & Data Governance (`F-002`, `F-010`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-002-1` | `F-002` | `GrantEegConsentRepoInput`, `grantConsentSchema`, `grantDatasetConsent`, and `PrismaEegDatasetRepository.grantConsent` support explicit `scope` (`CLINICAL_REVIEW`, `RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING`, `CONSULTATION`), `purpose`, optional `expiresAt`, and active `ConsentPolicyVersion` lookup (with backward-compatible default `CLINICAL_REVIEW`). | `npm run typecheck -w server` + `npm run test -w server` | `exit code 0`; `0` type errors; unit tests pass for all 5 enum scopes. | `5D-E2D` |
| `AC-002-2` | `F-002` | Concurrent `grantConsent` calls on the same `(datasetId, granteeUserId, scope)` serialize via `EegDataset` `FOR UPDATE` row lock and return idempotently without `P2002` 409 errors, while distinct scopes on the same `(datasetId, granteeUserId)` coexist independently. | `npx vitest run --config vitest.isolated.config.ts` (`Promise.all` concurrent grant test) | `exit code 0`; `200`/`201` idempotent success; `1` active row per `(datasetId, granteeUserId, scope)`. | `5D-E2D` |
| `AC-002-3` | `F-002` | `revokeConsent` supports scope-targeted revocation with non-empty `revocationReason` without revoking unrelated scopes for the same grantee. | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; revoking `AI_TRAINING` leaves `CLINICAL_REVIEW` `ACTIVE`. | `5D-E2D` |
| `AC-002-4` | `F-002` | End-to-end PG flow (`saveQeegAnalysisToPlatform` -> `grantDatasetConsent(scope: 'AI_TRAINING')` -> `exportNeuralDataset`) succeeds when `ACTIVE` and unexpired, and fails closed (`CONSENT_NOT_GRANTED`, `CONSENT_REVOKED`, `CONSENT_EXPIRED`) otherwise. | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; export succeeds only for valid `AI_TRAINING` consent; fail-closed reasons match policy. | `5D-E2D` |
| `AC-010-1` | `F-010` | `PrismaEegDatasetRepository.createWithTransaction` and `qeeg-save.service.ts` persist `deidentifiedAttested = true` and non-null `deidentifiedAttestedAt` on `EegDataset` when user attestation is confirmed (and reject missing attestation). | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; queried PG `EegDataset.deidentifiedAttested === true` and `deidentifiedAttestedAt !== null`. | `5D-E2D` |
| `AC-010-2` | `F-010` | Prisma schema and SQL migration change `NeuralTrainingSample.deidentifiedConfirmed` default from `true` to `false` without mutating existing verified baseline rows. | Migration inspection + `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `pg_attrdef` shows default `false`; omitting `deidentifiedConfirmed` in direct Prisma create writes `false`. | `5D-E2D` |
| `AC-010-3` | `F-010` | `training-eligibility.policy.ts` rejects any sample whose `deidentifiedConfirmed !== true` OR whose linked `EegDataset.deidentifiedAttested !== true`. | `npm run test -w server` + `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `eligible: false` with `DEIDENTIFICATION_NOT_CONFIRMED`. | `5D-E2D` |

### `WS-3`: Database Schema & Referential Integrity (`F-003`, `F-005`, `F-006`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-003-1` | `F-003` | Migration #9 (`20261225183000_add_eeg_governance_and_communities`) applies cleanly via `prisma migrate deploy` on a clone/target DB at Migration #8 (`36` tables), resulting in `9` applied migrations, `43` public tables, `8` new enums, `24` new indexes (`22` standard + `2` partial unique `WHERE`), `14` FKs, `8` `CHECK` constraints, and `trg_immutable_eeg_access_audit_log`. | `npm run db:deploy -w server` + `psql` catalog verification query on isolated staging clone | `exit code 0`; exact catalog match (`43` tables, `97` total migration indexes across 9 migrations). | `5D-E2G` |
| `AC-003-2` | `F-003` | Idempotent JSON-to-PG import of `eeg_datasets.json` (`3` records) and `communities.json` (`6` records) followed by reconciliation produces `quarantined: 0` and `mismatches: []`. | `migrate-json-to-pg.ts` + `reconcile-json-vs-pg.ts` against staging/isolated clone | `exit code 0`; `quarantined === 0`; `mismatches.length === 0`. | `5D-E2G` |
| `AC-005-1` | `F-005` | `CreditWallet.userId` and `CreditTransaction.walletId/actorId/contributionId/redemptionId` use `ON DELETE RESTRICT` in `schema.prisma` and versioned SQL migration; attempting hard delete of referenced parent fails cleanly with FK `Restrict` (`P2003`) before triggering `IMMUTABLE_LEDGER_VIOLATION` or nulling provenance. | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `CreditTransaction` count and `contributionId`/`actorId`/`redemptionId` remain non-null and intact. | `5D-E2C` |
| `AC-005-2` | `F-005` | Moderation/post removal workflows archive/soft-hide (`HIDDEN`/`WITHDRAWN`) posts/contributions with ledger links instead of calling `prisma.post.delete`. | `npm run test -w server` + `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; moderated post status = `HIDDEN`; linked `CreditTransaction.contributionId` preserved. | `5D-E2C` |
| `AC-006-1` | `F-006` | `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` FKs use `ON DELETE RESTRICT` in `schema.prisma` and versioned SQL migration; parent deletion cannot cascade-destroy audit or review records. | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `pg_constraint.confdeltype = 'r'` (`RESTRICT`) on all 6 FKs; direct parent delete rejected. | `5D-E2C` |
| `AC-006-2` | `F-006` | `professional.service.ts` `deleteProfessionalProfile` transitions/archives rather than hard-deleting profiles with `VerificationRequest` / `VerificationAuditLog` history. | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; `VerificationAuditLog` row count unchanged before and after profile deactivation. | `5D-E2C` |

### `WS-4`: Frontend Reliability (`F-007`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-007-1` | `F-007` | Static `FALLBACK_COMMUNITIES`, `FALLBACK_RECORDINGS`, `FALLBACK_CASES`, `FALLBACK_PACKAGES`, `CLINICAL_CONSULTATION_QUEUE`, `RESEARCH_PROJECTS_LEDGER`, `RECOMMENDED_DOCTORS`, and numeric `|| 2` / `?? 1` KPI padding are removed from active runtime query fallbacks across all 6 audited client files. | `npm run typecheck -w client && npm run build -w client` + grep check confirming zero `FALLBACK_*` runtime data injection | `exit code 0`; `0` silent fallback substitutions in `CommunitiesPage`, `EEGHubPage`, `ProfessionalDashboardPage`, `QeegStudioPanel`, `RewardsPage`, `PatientEegSummaryView`. | `5D-E2E` |
| `AC-007-2` | `F-007` | Under simulated HTTP `500`/`503` or aborted network responses, all 5 query-backed pages/panels display explicit loading (`Spinner`), error (`Alert` with retry action), and empty (`EmptyState`) states instead of synthetic clinical or financial records. | Playwright E2E fault-injection test across `375x812`, `768x1024`, `1440x900` viewports + screenshot visual inspection | `0` uncaught exceptions; `0` fake items (`comm-01`, `rec-01`, fake KPIs) visible; error banner & retry button visible on all 3 viewports. | `5D-E2E` |
| `AC-007-3` | `F-007` | `PatientEegSummaryView` renders live verified-professional data or explicit unavailable/empty prompt (no hardcoded `RECOMMENDED_DOCTORS`) and keeps `deidentifiedConfirmed` defaulting to `false`. | Playwright component/page test + `npm run build -w client` | `exit code 0`; `deidentifiedConfirmed` unchecked on initial render; no static doctor list when directory query fails/empty. | `5D-E2E` |

### `WS-5`: Backup & Disaster Recovery (`F-008`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-008-1` | `F-008` | Production runtime configuration targets dedicated/managed PostgreSQL 16 (not `embedded-postgres` `devDependencies` / `pg-daemon.ts`). | Deployment config + `env.ts` validation test | `exit code 0`; production startup/compose does not invoke `pg-daemon.ts` or `embedded-postgres`. | `5D-E2B` |
| `AC-008-2` | `F-008` | Automated scheduled `pg_dump`/`pg_basebackup` runs without manual intervention, writes SHA-256 checksummed artifacts to off-host storage, and enforces documented retention. | Cron/scheduler execution log + off-host bucket/directory listing + `SHA256SUMS` verification | `exit code 0`; non-zero backup artifact + verified SHA-256 present on off-host target. | `5D-E2B` |
| `AC-008-3` | `F-008` | PostgreSQL `wal_level = replica`, `archive_mode = on`, and non-empty `archive_command` actively ship WAL segments to off-host archive storage. | `psql` query (`SHOW wal_level; SHOW archive_mode; SELECT archived_count, failed_count FROM pg_stat_archiver;`) | `wal_level = replica`, `archive_mode = on`, `archived_count >= 1`, `failed_count = 0`. | `5D-E2B` |
| `AC-008-4` | `F-008` | Timed end-to-end PITR restore drill under realistic synthetic clinical + ledger volume measures empirical RPO and RTO and validates 100% table/row/trigger/checksum parity. | Timed drill log (`restore_validation_report.json` + timestamped PITR recovery marker check) | `overallPassed === true`; `tableDiffCount === 0`; measured `RPO <= 1 min`, measured `RTO <= 10 min`. | `5D-E2B` |

### `WS-6`: EEG Storage & Transport Security (`F-009`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-009-1` | `F-009` | Production PostgreSQL enforces `ssl = on`, `pg_hba.conf` `hostssl` with `scram-sha-256` (zero plaintext `password` auth), and server `DATABASE_URL` enforces TLS (`sslmode=require` or `verify-full`). | `psql` TLS check (`SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid();`) + negative non-TLS connection attempt | TLS query returns `true`; non-SSL connection attempt rejected (`exit code != 0`). | `5D-E2B` |
| `AC-009-2` | `F-009` | `NODE_ENV=production` startup rejects `DATABASE_URL` lacking SSL (`sslmode=disable` or missing `sslmode` when required). | `npm run test -w server` (`env.ts` / config unit test) | `exit code 0`; config validation throws deterministic TLS error. | `5D-E2B` |
| `AC-009-3` | `F-009` | `EegRawArtifact` implements `S3_COMPATIBLE` storage driver with `AES-256-GCM` envelope encryption, `sha256Checksum`, `kmsKeyVersion`, and consent-gated retrieval. | `npm run test -w server` + MinIO/S3 integration test | `exit code 0`; raw object bytes differ from plaintext EEG payload; SHA-256 & decrypted round-trip match 100%; unauthorized `GET` returns `403`. | `5D-E2F` |
| `AC-009-4` | `F-009` | `verification_docs` uploads are encrypted at rest (`AES-256-GCM`) with restricted permissions and decrypted only through authorized admin endpoint (`getProtectedVerificationDocument`). | `npm run test -w server` + disk file inspection | Stored file on disk lacks plaintext PDF/PNG/JPEG magic headers; authorized admin download returns exact original SHA-256. | `5D-E2F` |
| `AC-009-5` | `F-009` | Failed `submitVerificationRequest` transactions (e.g., `ALREADY_VERIFIED` or DB error) clean up any uploaded/staged file (`0` orphan files left on disk/bucket). | `npx vitest run --config vitest.isolated.config.ts` | `exit code 0`; verification storage directory file count before == file count after failed request. | `5D-E2F` |

### `WS-7`: CI/CD & Deployment Infrastructure (`F-011`)

| AC ID | Finding | Criterion Statement (Binary Pass/Fail) | Evidence / Verification Command | Threshold / Expected Result | Gate Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AC-011-1` | `F-011` | GitHub Actions CI runs `npm run typecheck`, `npm run build`, and `npm run test -w server` (`vitest run`) automatically on every PR and push to `main`. | GitHub Actions run log for `.github/workflows/ci-quality-gates.yml` | Workflow conclusion `success`; `0` skipped test suites. | `5D-E2A` |
| `AC-011-2` | `F-011` | GitHub Actions CI spins up ephemeral PG 16, runs `npm run db:deploy -w server`, and executes `npx vitest run --config vitest.isolated.config.ts` against an isolated database. | GitHub Actions run log | `exit code 0`; all isolated PG specs pass against `9`-migration schema. | `5D-E2A` |
| `AC-011-3` | `F-011` | GitHub Actions CI executes `qeeg_service` Python syntax/dependency/smoke checks on PRs touching `qeeg_service/` or main CI. | GitHub Actions run log | `exit code 0`; `uvicorn` / FastAPI import & health test passes. | `5D-E2A` |
| `AC-011-4` | `F-011` | Production container packaging (`Dockerfile` / `docker-compose.prod.yml`) builds immutable `server` (`node dist/index.js`) and `client` static assets (NO `tsx watch`, NO `vite` dev server, NO `localtunnel`). | `docker compose -f docker-compose.prod.yml build` + container boot inspection | `exit code 0`; running containers serve compiled assets without dev watchers. | `5D-E2G` |
| `AC-011-5` | `F-011` | Production reverse proxy terminates TLS and routes `/api`, `/uploads` (or protected equivalents), `/ws/hardware`, and SPA routes with `/api/health` probing PostgreSQL connectivity. | Staging reverse-proxy smoke test (`curl -f https://.../api/health`) + DB-down `503` check | HTTP `200` (`db: ok`) when PG healthy; HTTP `503` when PG stopped. | `5D-E2G` |

---

## 4. Mandatory Negative-Test Matrix (Proving Fail-Closed Behavior)

| Finding | Negative Test Scenario | Expected Fail-Closed Outcome | Gate Phase |
| :--- | :--- | :--- | :--- |
| `F-001` | Boot Express with `NODE_ENV=production`, `STATE_STORE_BACKEND=postgres`, and missing `STATE_STORE_POSTGRES_OPT_IN` or non-TLS `DATABASE_URL` or default HMAC secrets. | Startup throws deterministic guard error and calls `process.exit(1)` before listening; zero JSON fallback. | `5D-E2G` |
| `F-002` | Call `exportNeuralDataset` on a dataset having only `CLINICAL_REVIEW` consent, OR an expired `AI_TRAINING` grant, OR a `REVOKED` `AI_TRAINING` grant. | Returns ineligible (`CONSENT_NOT_GRANTED`, `CONSENT_EXPIRED`, or `CONSENT_REVOKED`); zero samples exported. | `5D-E2D` |
| `F-004` | Remove `trg_immutable_eeg_access_audit_log` or `uq_eeg_consent_active_broad_scope` in an isolated PG DB and call `validateStateStoreStartup`. | Throws `STATE_STORE_SCHEMA_MISSING` / invariant error and aborts server boot. | `5D-E2G` |
| `F-005` | Attempt `prisma.creditWallet.delete` or `prisma.user.delete` on a user owning `CreditTransaction` rows. | Rejected by `ON DELETE RESTRICT` (`P2003`) without hitting `IMMUTABLE_LEDGER_VIOLATION` deadlock or losing `CreditTransaction` provenance. | `5D-E2C` |
| `F-006` | Attempt hard delete of `VerificationRequest`, `Contribution`, or `ConsultationTicket` with child audit/review/reply rows. | Rejected by `ON DELETE RESTRICT` (`P2003`); archival APIs transition status instead of deleting audit logs. | `5D-E2C` |
| `F-007` | Intercept `/api/communities`, `/api/eeg-access/*`, `/api/qeeg/cases`, `/api/wallet`, and dashboard queries with HTTP `503`. | All 5 data-fetching modules render `Alert` error UI + retry button; zero `FALLBACK_*` items or fake KPIs rendered. | `5D-E2E` |
| `F-009` | Connect to PG 16 without TLS; fetch `EegRawArtifact` without consent; fail `submitVerificationRequest` with `ALREADY_VERIFIED`. | Non-TLS PG rejected; unauthorized artifact returns `403`; `0` orphan verification files remain on disk. | `5D-E2B` / `5D-E2F` |
| `F-010` | Create `NeuralTrainingSample` omitting `deidentifiedConfirmed`, OR link sample to `EegDataset` with `deidentifiedAttested = false`. | `NeuralTrainingSample.deidentifiedConfirmed` defaults to `false`; `evaluateTrainingEligibility` rejects with `DEIDENTIFICATION_NOT_CONFIRMED`. | `5D-E2D` |
