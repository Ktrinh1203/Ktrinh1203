# Phase 5D-E1 Remediation Implementation Roadmap

> **Document Status:** DESIGN & PLANNING ONLY — Zero repository source, schema, migration, or state files have been modified.  
> **Scope:** Sequenced remediation blueprint for Phase 5D-D `CRITICAL` (`F-001`) and `HIGH` (`F-002`–`F-011`) blockers across Workstreams `WS-1`–`WS-7`.  
> **Cutover Gate Status:** PostgreSQL cutover remains **`NOT READY`**. Execution of any sub-phase (`5D-E2A`–`5D-E2G`) requires explicit user authorization.

---

## 1. Epistemic Classification Legend

Every statement in this roadmap is classified into one of three explicit categories:

| Classification | Meaning |
| :--- | :--- |
| **Verified Fact** | Directly observed in `D:\Antigravity\Neurolink_V1.1` source files, Prisma schema, SQL migrations, `package.json`, `docs/PHASE5D_*`, or live disk state (`PG_PROC=0`). |
| **Assumption** | Operational or environmental premise not encoded in the repository (e.g., chosen PostgreSQL 16 host, object storage vendor, or KMS provider). |
| **Proposed Design** | Planned architecture, code change, migration, workflow, or test strategy to be implemented in `5D-E2*` after approval. |

---

## 2. Canonical Workstream-to-Finding Alignment

| Workstream | Domain | Covered Findings | Primary Sub-Phase(s) |
| :--- | :--- | :--- | :--- |
| `WS-1` | Security & Persistence Activation | `F-001`, `F-004` | `5D-E2G` |
| `WS-2` | Consent & Data Governance | `F-002`, `F-010` | `5D-E2D` |
| `WS-3` | Database Schema & Referential Integrity | `F-003`, `F-005`, `F-006` | `5D-E2C`, `5D-E2G` |
| `WS-4` | Frontend Reliability | `F-007` | `5D-E2E` |
| `WS-5` | Backup & Disaster Recovery | `F-008` | `5D-E2B` |
| `WS-6` | EEG Storage & Transport Security | `F-009` | `5D-E2B` (PG TLS/SCRAM), `5D-E2F` (at-rest & `S3_COMPATIBLE`) |
| `WS-7` | CI/CD & Deployment Infrastructure | `F-011` | `5D-E2A` (Stage 1 CI), `5D-E2G` (Stage 2 packaging) |

---

## 3. Recommended Execution Sequence & Dependency Graph

**Proposed Design — Recommended Sequence:**
`5D-E2A` -> Parallel Track `{5D-E2B, 5D-E2C, 5D-E2E}` -> `5D-E2D` -> `5D-E2F` -> `5D-E2G`

### Sequencing Rationale

1. **`5D-E2A` First (CI/CD Quality Gates Foundation):** `.github/workflows/` currently runs only Android APK and static GitHub Pages builds ([build-android-apk.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/build-android-apk.yml), [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml)), with zero CI checks on `server/`, `client/` PRs, or Prisma migrations (**Verified Fact**). Establishing automated `typecheck`, `build`, `vitest run`, isolated PG specs, and `prisma migrate deploy` verification first ensures every subsequent sub-phase merges under objective automated gates.
2. **Parallel Track `{5D-E2B, 5D-E2C, 5D-E2E}` Second:**
   - **`5D-E2B`** provisions dedicated/managed PG 16, TLS (`ssl = on`), SCRAM-SHA-256, WAL archiving, and automated off-host backup/restore drills (`F-008`, `F-009` transport subset). It has zero coupling to Express application code.
   - **`5D-E2C`** resolves `CreditTransaction` cascade-vs-immutable-trigger deadlocks and audit-table `ON DELETE CASCADE` risks (`F-005`, `F-006`) via SQL migrations and service-layer archival paths.
   - **`5D-E2E`** removes silent `FALLBACK_*` / static array masking across 6 frontend modules (`F-007`) while remaining backward-compatible with existing API response schemas.
3. **`5D-E2D` Third (Consent & De-identification Governance):** Extends `grantConsent` and `POST /api/eeg-access/:id/consent` for multi-scope `AI_TRAINING`, expiry, and `ConsentPolicyVersion`, and fixes `deidentifiedAttested` / `deidentifiedConfirmed` fail-closed defaults (`F-002`, `F-010`). Running `5D-E2D` after `5D-E2C` avoids migration ordering conflicts on `schema.prisma`.
4. **`5D-E2F` Fourth (Encrypted Raw EEG & Credential Storage):** Implements `EegRawArtifact` (`S3_COMPATIBLE` + `AES-256-GCM`), encrypts verification documents at rest, and eliminates `verification.service.ts` pre-transaction orphan file leaks (`F-009` at-rest subset). Depends on external KMS/object-store decisions aligned during `5D-E2B` and consent rules finalized in `5D-E2D`.
5. **`5D-E2G` Last (Cutover Readiness Gate & Deployment Packaging):** Reconciles Migration #9 (`20261225183000_add_eeg_governance_and_communities`: 7 tables, 8 enums, 24 indexes [22 standard + 2 partial unique `WHERE`], 14 FKs, 8 `CHECK` constraints, 1 trigger) onto `pbl4_web`, upgrades `validateStateStoreStartup` (`F-004`), replaces `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` with the guarded Phase 5D activation gate (`F-001`), and adds production container/reverse-proxy packaging (`F-011` Stage 2).

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    E2A["5D-E2A: CI/CD Gates\n(F-011 Stage 1)"] --> E2B["5D-E2B: PG 16 DR & TLS\n(F-008, F-009 PG)"]
    E2A --> E2C["5D-E2C: FK & Audit Safety\n(F-005, F-006)"]
    E2A --> E2E["5D-E2E: Frontend Error States\n(F-007)"]

    E2C --> E2D["5D-E2D: Consent & De-ID\n(F-002, F-010)"]
    E2B --> E2F["5D-E2F: Encrypted Storage\n(F-009 At-Rest & S3)"]
    E2D --> E2F

    E2E --> E2G["5D-E2G: Mig #9, Guard & Gate\n(F-003, F-004, F-001, F-011 S2)"]
    E2F --> E2G
```

---

## 4. Detailed Sub-Phase Execution Cards (`5D-E2A` – `5D-E2G`)

### 4.1 Sub-Phase `5D-E2A` — CI/CD Quality Gates Foundation (`WS-7`)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-011` (Stage 1: Automated CI quality gates).<br>**Verified Facts:** Root [package.json](file:///D:/Antigravity/Neurolink_V1.1/package.json#L19-L25) defines `typecheck`, `build`, and `test`; [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L9-L16) defines `typecheck`, `build`, `test` (`vitest run`), `db:deploy` (`prisma migrate deploy`), `db:generate`. No `test:isolated` npm script exists; isolated PG specs use [vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts#L1-L41) with `PHASE5C_ISOLATED_DATABASE_URL`.<br>**Non-Goals:** Production Dockerfiles, reverse-proxy manifests, and deployment automation belong to `5D-E2G`; no real patient/EEG fixtures allowed. |
| **2. Dependencies** | **Prerequisite Sub-Phases:** None (entry sub-phase).<br>**External Decisions:** Confirm GitHub Actions runner PostgreSQL 16 service container settings and branch protection rules on `main`. |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Create `.github/workflows/ci-quality-gates.yml` (PR + `main` trigger: `server` & `client` typecheck/build, `vitest run`, ephemeral PG 16 `prisma migrate deploy`, isolated PG spec run, `qeeg_service` Python lint/smoke).<br>- Optionally update [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json) to add convenience script `"test:isolated": "vitest run --config vitest.isolated.config.ts"` (or invoke `npx vitest run --config vitest.isolated.config.ts` directly in CI). |
| **4. Tests** | - **CI Dry-Run:** Trigger PR workflow on a test branch executing `npm run typecheck`, `npm run build`, `npm run test -w server`, `npm run db:deploy -w server` against ephemeral PG 16, and `npx vitest run --config vitest.isolated.config.ts` targeting an isolated DB (neither `pbl4_web` nor `pbl4_web_test`).<br>- **Negative Gate Check:** Deliberate TypeScript/Vitest failure branch confirms workflow fails closed (non-zero exit). |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-011-1`, `AC-011-2`, `AC-011-3`. |
| **6. Rollback Plan** | Revert `.github/workflows/ci-quality-gates.yml` and any `package.json` script addition via `git revert`; existing Android and GitHub Pages workflows remain untouched. |
| **7. Completion Gate** | 2 consecutive green CI runs on PR + `main` with `0` skipped backend/isolated PG tests + independent review verifying no secrets or real EEG data in CI logs. |

---

### 4.2 Sub-Phase `5D-E2B` — Backup, Disaster Recovery & Managed PG 16 Transport (`WS-5`, `WS-6` Subset)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-008` (replace `embedded-postgres` dev runtime, enable WAL/PITR, automate off-host backups, prove timed restore) and `F-009` PG transport subset (enforce TLS `ssl = on`, `hostssl`, and `scram-sha-256` auth).<br>**Verified Facts:** [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L39) places `embedded-postgres` in `devDependencies`; [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L108) sets `#ssl = off`, `#wal_level = replica` (`L216`), `#archive_mode = off` (`L263`), `#archive_command = ''` (`L268`); `pg_hba.conf` uses plaintext `password` auth.<br>**Non-Goals:** At-rest file encryption and `EegRawArtifact` S3 driver (`5D-E2F`); modifying `pbl4_web` runtime flag (`5D-E2G`). |
| **2. Dependencies** | **Prerequisite Sub-Phases:** `5D-E2A` (CI checks for config/script tests).<br>**External Decisions:** User/Ops must decide managed vs dedicated PostgreSQL 16 hosting, off-host backup bucket/target, and retention window (e.g., 30-day basebackup + WAL retention). |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Create `docs/ops/PG16_HOSTING_AND_DR_RUNBOOK.md` (explicit PG 16 binary `PATH` handling for `F-028`, PITR restore steps).<br>- Create `server/scripts/backup-pg-offhost.ts` (or ops script) + retention/checksum manifest emitter.<br>- Update `server/src/config/env.ts` & `server/.env.example` (validate `sslmode=verify-full` / `PGSSLMODE` in `production`, document `DATABASE_URL` TLS params and externalized secrets).<br>- Update `server/data/db/postgresql.conf` & `pg_hba.conf` (for local hardened staging parity: `ssl = on`, `scram-sha-256`, `wal_level = replica`, `archive_mode = on`, `logging_collector = on`). |
| **4. Tests** | - **Backup/Restore & PITR Drill (`5D-E2B` Mandatory):** Execute scheduled custom-format `pg_dump` / `pg_basebackup` + WAL archive to off-host storage; restore into an isolated target DB and measure wall-clock RPO/RTO empirically.<br>- **Negative TLS/Auth Tests:** Verify non-SSL connection is rejected when `hostssl` is active, and invalid/non-verified cert fails under `sslmode=verify-full`. |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-008-1`, `AC-008-2`, `AC-008-3`, `AC-008-4`, `AC-009-1`, `AC-009-2`. |
| **6. Rollback Plan** | Keep `STATE_STORE_BACKEND=json` on existing host; decommission staging PG 16 replica/cron without altering `pbl4_web` data files or JSON state files. |
| **7. Completion Gate** | Signed empirical restore drill report with verified SHA-256 checksums, measured RPO/RTO table, passing TLS rejection test, and independent audit sign-off. |

---

### 4.3 Sub-Phase `5D-E2C` — Referential Actions & Audit Preservation (`WS-3`)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-005` (`CreditTransaction` cascade-vs-`trg_immutable_credit_transaction` deadlock and `SET NULL` provenance loss) and `F-006` (`VerificationAuditLog`, `ContributionReview`, `ConsultationReply` silent `ON DELETE CASCADE` destruction).<br>**Verified Facts:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L698-L745) defines `onDelete: Cascade` on `CreditWallet.user` and `CreditTransaction.wallet` despite `IMMUTABLE_LEDGER_VIOLATION` in Mig #7; `actor`, `contribution`, `redemption` use `SetNull`. [professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts#L74) calls `prisma.professionalProfile.delete`, cascading to `VerificationRequest` -> `VerificationAuditLog`; [moderation.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.service.ts#L90) and `posts.service.ts:223` call `prisma.post.delete`, cascading to `Contribution` -> `ContributionReview` and nulling `CreditTransaction.contributionId`.<br>**Non-Goals:** Migration #9 deployment (`5D-E2G`); deferred Phase 5D FK activation on `datasetId`/`neuralSampleId` (`F-012`, Cutover Step 9). |
| **2. Dependencies** | **Prerequisite Sub-Phases:** `5D-E2A` (CI migration + isolated PG test runner).<br>**External Decisions:** Confirm soft-delete / archival UX semantics for withdrawn professional profiles and moderated posts (retain archived tombstones vs hard delete block). |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Update [server/prisma/schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma): change `CreditWallet.user`, `CreditTransaction.wallet/actor/contribution/redemption`, `VerificationAuditLog.request/actor`, `ContributionReview.contribution/reviewer`, and `ConsultationReply.ticket/responder` to `onDelete: Restrict`; add archival `deletedAt` / `ARCHIVED` status support where needed.<br>- Create new versioned Prisma migration `server/prisma/migrations/<ts>_enforce_audit_and_ledger_restrict/` altering FKs via safe `DROP CONSTRAINT` + `ADD CONSTRAINT ... ON DELETE RESTRICT` (following `NOT VALID` -> `VALIDATE CONSTRAINT` where applicable).<br>- Update [professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts), [moderation.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.service.ts), and [posts.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/posts/posts.service.ts) to archive/soft-hide instead of hard-deleting entities with ledger/audit history. |
| **4. Tests** | - **Unit + Isolated PG Integration (`npx vitest run --config vitest.isolated.config.ts`):** Verify archival/soft-hide preserves `VerificationAuditLog`, `ContributionReview`, `ConsultationReply`, and `CreditTransaction.contributionId`; verify direct parent deletion fails cleanly (`P2003` / `Restrict`) rather than triggering `IMMUTABLE_LEDGER_VIOLATION` deadlock or cascading audit loss. |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-005-1`, `AC-005-2`, `AC-006-1`, `AC-006-2`. |
| **6. Rollback Plan** | Revert service archival commits and apply an explicit forward compensating migration restoring previous FK constraints if staging integration reveals regression; never use `prisma db push` or `TRUNCATE` outside seed scripts. |
| **7. Completion Gate** | 100% pass on unit + isolated PG negative deletion tests (`0` skipped), schema migration cleanly applied on isolated DB, and independent review sign-off. |

---

### 4.4 Sub-Phase `5D-E2D` — Consent Scope, Expiry & Fail-Closed De-identification (`WS-2`)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-002` (multi-scope `AI_TRAINING`, expiry, `ConsentPolicyVersion`, scope-aware revoke) and `F-010` (`EegDataset.deidentifiedAttested` propagation + `NeuralTrainingSample.deidentifiedConfirmed` fail-closed default).<br>**Verified Facts:** [PrismaEegDatasetRepository.grantConsent](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L333-L395) hardcodes `scope: 'CLINICAL_REVIEW'`, omits `expiresAt`, and defaults to `v1.0-legacy-json`; `createWithTransaction` (`L257-L276`) never sets `deidentifiedAttested`; [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868) sets `NeuralTrainingSample.deidentifiedConfirmed @default(true)`.<br>**Non-Goals:** Weakening [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) (strictly prohibited); changing `json` mode to allow `AI_TRAINING` export (must stay fail-closed). |
| **2. Dependencies** | **Prerequisite Sub-Phases:** `5D-E2A`, `5D-E2C` (clean Prisma migration sequence).<br>**External Decisions:** Confirm default `ConsentPolicyVersion` code/text for `AI_TRAINING` and maximum optional consent TTL policy. |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Update [server/src/modules/state-store/eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) (`GrantEegConsentRepoInput`, `RevokeEegConsentRepoInput`, `CreateEegDatasetRepoInput` to carry `scope`, `purpose`, `expiresAt`, `policyVersionCode`, `deidentifiedAttested`, `deidentifiedAttestedAt`).<br>- Update [server/src/modules/state-store/prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) (`grantConsent` with `FOR UPDATE` row lock + explicit scope/expiry/active policy version, scope-aware `revokeConsent` with `revocationReason`, `buildDatasetInclude` / `mapDatasetRowToDomain` preserving multi-scope grants, `createWithTransaction` persisting `deidentifiedAttested`).<br>- Update [server/src/modules/state-store/json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) (parity interface updates; `AI_TRAINING` export remains blocked in `json` mode).<br>- Update [server/src/modules/eeg/eeg-access.routes.ts#L20-L27](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L20-L27) (`grantConsentSchema`), [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts), [eeg-access.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts) (backward-compatible default `CLINICAL_REVIEW`; broad `AI_TRAINING` grants allow `granteeUserId = null`).<br>- Update [server/src/modules/qeeg/qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts) and [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) (also verify `EegDataset.deidentifiedAttested === true` when linked).<br>- Update [server/prisma/schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868) + new migration setting `NeuralTrainingSample.deidentifiedConfirmed @default(false)` (preserving `15` existing verified rows untouched via `ALTER COLUMN ... SET DEFAULT false`).<br>- Update [client/src/api/endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts) & [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx) for `AI_TRAINING` consent grant/expiry UI controls. |
| **4. Tests** | - **Unit Tests:** Verify `grantConsent` rejects invalid scope/expiry (`expiresAt <= grantedAt`), respects `eeg_consent_grantee_required_for_named_scopes`, and `NeuralTrainingSample` omits `deidentifiedConfirmed` -> fails closed (`DEIDENTIFICATION_NOT_CONFIRMED`).<br>- **Isolated PG End-to-End Test:** Create dataset via `saveQeegAnalysisToPlatform` (`deidentifiedAttested = true`) -> grant `AI_TRAINING` consent -> `exportNeuralDataset` succeeds; revoke or expire `AI_TRAINING` -> `exportNeuralDataset` fails closed (`CONSENT_REVOKED` / `CONSENT_EXPIRED`) while `CLINICAL_REVIEW` remains independent. |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-002-1`, `AC-002-2`, `AC-002-3`, `AC-002-4`, `AC-010-1`, `AC-010-2`, `AC-010-3`. |
| **6. Rollback Plan** | Revert `5D-E2D` PR; apply compensating `ALTER COLUMN "deidentifiedConfirmed" SET DEFAULT true` only if emergency schema rollback is required while remaining on `json` mode; `training-eligibility.policy.ts` invariants stay strict. |
| **7. Completion Gate** | 100% pass on unit + isolated PG end-to-end ML export/revocation/expiry tests (`0` skipped) + negative test matrix green + independent review sign-off. |

---

### 4.5 Sub-Phase `5D-E2E` — Frontend Reliability & Explicit Error/Empty/Degraded States (`WS-4`)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-007` across all 6 audited client modules: [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx), [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx), [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx), [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx), [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx), and [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx).<br>**Verified Facts:** `CommunitiesPage` uses `initialData: { communities: FALLBACK_COMMUNITIES }`; `EEGHubPage` swallows `fetchDatasetsDeduplicated` errors; `ProfessionalDashboardPage` fabricates fallback KPIs/queues (`|| 2`, `?? 1`, `CLINICAL_CONSULTATION_QUEUE`); `QeegStudioPanel` falls back to `FALLBACK_CASES`; `RewardsPage` checks `isError` on 0 of 7 queries; `PatientEegSummaryView` hardcodes `RECOMMENDED_DOCTORS` (even though it has zero `fetch` calls and defaults `deidentifiedConfirmed = false`). [ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx#L632-L660) already implements the clean `Spinner` / `Alert` / `EmptyState` reference pattern.<br>**Non-Goals:** Backend state-store switching (`5D-E2G`); modifying non-fallback signal DSP helpers unless required for explicit degraded-mode labeling. |
| **2. Dependencies** | **Prerequisite Sub-Phases:** `5D-E2A` (CI client `typecheck` + `build`).<br>**External Decisions:** Confirm whether `RECOMMENDED_DOCTORS` in `PatientEegSummaryView` should be sourced from a new verified-professionals API endpoint or replaced with an explicit directory link when API data is absent. |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Create shared UI helper `client/src/components/ui/QueryStatePanel.tsx` (or `ErrorBanner` wrapping `Spinner`, `Alert`, `EmptyState`, and retry callback in [client/src/components/ui/index.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/index.tsx)).<br>- Update [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx), [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx), [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx), [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx), [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx), and [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx) to remove `FALLBACK_*` / static fake clinical data / `|| 2` KPI padding and render explicit loading, retryable error, empty, and offline-demo-only (explicitly labeled if intentionally triggered) states. |
| **4. Tests** | - **Client Typecheck & Build:** `npm run typecheck -w client && npm run build -w client`.<br>- **Playwright 3-Viewport E2E & Fault Injection:** Test Mobile (`375x812`), Tablet (`768x1024`), and Desktop (`1440x900`) viewports with mocked API `500`/`503`/network-abort responses and `[]` empty responses across all 6 UI surfaces; capture screenshots and assert `0` console errors, `0` fallback clinical items rendered, and visible `Alert`/retry controls. |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-007-1`, `AC-007-2`, `AC-007-3`. |
| **6. Rollback Plan** | Revert frontend PR commits cleanly via `git revert`; zero database or backend state changes involved. |
| **7. Completion Gate** | Green `client` typecheck/build + Playwright 3-viewport screenshot inspection passing for all 6 modules under normal, empty, and 503 failure modes + independent review sign-off. |

---

### 4.6 Sub-Phase `5D-E2F` — Encrypted Raw EEG & Private Credential Storage (`WS-6`)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-009` at-rest / object storage / private credential storage (`EegRawArtifact` `S3_COMPATIBLE` + `AES-256-GCM` driver, encrypted `verification_docs`, and transactional cleanup of uploaded files on `verification.service.ts` transaction failures — coordinating with `F-021`).<br>**Verified Facts:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1239) defines `EegRawArtifact` with `storageProvider` (`LOCAL_PRIVATE` \| `S3_COMPATIBLE`), `encryptionAlgorithm`, `kmsKeyVersion`, `sha256Checksum`, `retentionUntil`, `legalHold`; `server/src/` has **0 references** to `EegRawArtifact`, `S3`, or `createCipher`; [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100) writes plaintext files to local disk before [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L127-L250) starts `prisma.$transaction`.<br>**Non-Goals:** Replacing general public avatar/post image `/uploads` unless scoped separately; running production cutover (`5D-E2G`). |
| **2. Dependencies** | **Prerequisite Sub-Phases:** `5D-E2B` (infra alignment), `5D-E2D` (consent & de-identification metadata finalized).<br>**External Decisions:** User/Ops must select `S3_COMPATIBLE` provider (AWS S3, Cloudflare R2, or self-hosted MinIO) and KMS / envelope encryption key management strategy. |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Update [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json) to add verified S3-compatible SDK (e.g., `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`).<br>- Create `server/src/lib/objectStorage.ts` & `server/src/lib/envelopeCrypto.ts` (`AES-256-GCM` envelope encryption + key-version metadata).<br>- Create `server/src/modules/eeg/eeg-artifact.service.ts` (manage `EegRawArtifact` upload, checksum, `kmsKeyVersion`, `retentionUntil`, authorized presigned/streamed download gated by consent).<br>- Update [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts) & [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts) (encrypt documents at rest before storage, write inside/after tx safety boundary with deterministic `unlink` cleanup on error, restrict file permissions).<br>- Update [server/src/config/env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) & `server/.env.example` (validate storage bucket, endpoint, and KMS/master key presence in `production`). |
| **4. Tests** | - **Unit & Crypto Tests:** Verify `AES-256-GCM` round-trip encryption/decryption, auth-tag tamper rejection, SHA-256 integrity check, and `kmsKeyVersion` tagging.<br>- **Negative Tests:** Verify raw bytes stored on disk/object store do not contain plaintext magic bytes/PII headers; verify failed `submitVerificationRequest` (`ALREADY_VERIFIED` or forced DB error) leaves `0` orphan files on disk/bucket; verify unauthorized user receives `403` on artifact download. |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-009-3`, `AC-009-4`, `AC-009-5`. |
| **6. Rollback Plan** | Revert `5D-E2F` PR; retain encrypted-at-rest wrapper for new uploads while keeping `EegRawArtifact` table unpopulated prior to cutover (`5D-E2G`); zero loss to existing `VerificationDocument` rows if backward-compatible decrypt reader supports legacy unencrypted flag during transition. |
| **7. Completion Gate** | 100% pass on unit + S3/MinIO integration + orphan cleanup negative tests (`0` skipped) + security review confirming zero plaintext secrets or unencrypted clinical/ID files. |

---

### 4.7 Sub-Phase `5D-E2G` — Migration #9 Reconciliation, Deep Startup Guard, Controlled Prod Activation Gate & Deployment Packaging (`WS-1`, `WS-3`, `WS-7`)

| Card Field | Specification |
| :--- | :--- |
| **1. Scope** | **Covers:** `F-003` (Migration #9 deployment & JSON reconciliation on target DB), `F-004` (deep `validateStateStoreStartup`), `F-001` (replace unconditional `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` with controlled Phase 5D activation gate), and `F-011` Stage 2 (production Dockerfile/Compose/reverse-proxy/health packaging).<br>**Verified Facts:** [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) hard-throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`; `validateStateStoreStartup` (`L105-L137`) checks only 6 table names in `pg_tables` (omits `EegRawArtifact`, 8 enums, 24 indexes incl. 2 partial unique `WHERE`, 8 `CHECK` constraints, and both immutability triggers); `pbl4_web` has `8` migrations / `36` tables vs `pbl4_web_test` `9` migrations / `43` tables.<br>**Non-Goals:** Removing `F-001` early before `5D-E2A`..`5D-E2F` pass; executing the live production cutover itself without separate Step 2–9 sign-off from [PHASE5D_D_CUTOVER_STRATEGY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_CUTOVER_STRATEGY.md). |
| **2. Dependencies** | **Prerequisite Sub-Phases:** ALL prior sub-phases (`5D-E2A`, `5D-E2B`, `5D-E2C`, `5D-E2D`, `5D-E2E`, `5D-E2F`) completed and signed off.<br>**External Decisions:** User/Ops must confirm production domain, TLS termination topology (reverse proxy vs platform LB), and exact cutover maintenance window. |
| **3. Expected Files** | *(Proposed Design — Planned Only, Not Executed)*<br>- Update [server/src/modules/state-store/state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts): expand `validateStateStoreStartup` to check all `7` Phase 5A tables (`+ EegRawArtifact`), `_prisma_migrations` (`20261225183000_add_eeg_governance_and_communities` finished), `pg_trigger` (`trg_immutable_eeg_access_audit_log`, `trg_immutable_credit_transaction`), `pg_indexes` (`uq_eeg_consent_active_grant`, `uq_eeg_consent_active_broad_scope`), and `pg_constraint` (`CHECK` constraints + `deidentifiedAttested` column); replace `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` with Phase 5D readiness gate (`STATE_STORE_POSTGRES_OPT_IN=true` + deep schema/TLS/secret checks).<br>- Update [server/src/app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L125-L127) & [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L42) (`/api/health` readiness probe + awaited `server.close()` drain, supporting `F-018`).<br>- Create deployment packaging: `server/Dockerfile`, `client/Dockerfile` (or unified static + Nginx/Caddy config), `docker-compose.prod.yml`, `deploy/nginx/neurolink.conf` (or `Caddyfile`).<br>- Update `server/tests/phase5c_repository_unit.test.ts` & `phase5c_postgres_isolated.spec.ts` to cover deep startup guard and Phase 5D production guard assertions. |
| **4. Tests** | - **Isolated PG & Staging Rehearsal:** Verify `validateStateStoreStartup` passes on full 9+ migration schema and fails closed if any trigger, partial unique index, `CHECK` constraint, or Mig #9 record is dropped; verify `NODE_ENV=production` + `STATE_STORE_BACKEND=postgres` STILL fails closed if `STATE_STORE_POSTGRES_OPT_IN !== 'true'` or DB TLS/schema checks fail.<br>- **Container & Reverse-Proxy Dry-Run:** Build production images, boot staging stack via reverse proxy, verify `/api/health`, `/api/*`, `/ws/hardware`, and full 9-step cutover rehearsal from [PHASE5D_D_CUTOVER_STRATEGY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_CUTOVER_STRATEGY.md). |
| **5. Acceptance Criteria** | Linked to [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md): `AC-001-1`, `AC-001-2`, `AC-003-1`, `AC-003-2`, `AC-004-1`, `AC-004-2`, `AC-011-4`, `AC-011-5`. |
| **6. Rollback Plan** | **Pre-cutover:** Revert `5D-E2G` PR; restore Step 2 verified `pg_dump` if Mig #9 was applied to `pbl4_web`; remain on `STATE_STORE_BACKEND=json`. **Post-cutover:** Freeze writes -> run `export-pg-to-json` -> verify JSON SHA-256 -> switch `STATE_STORE_BACKEND=json`. |
| **7. Completion Gate** | All `AC-001`..`AC-011` green, full staging cutover + rollback rehearsal report signed, zero `HIGH`/`CRITICAL` open blockers, and formal gate promotion review (`NOT READY` -> `READY WITH RESTRICTIONS` / Cutover Approval). |

---

## 5. Relationship to Deferred Phase 5D-D `MEDIUM` / `LOW` / `INFORMATIONAL` Findings (`F-012`–`F-030`)

Phase 5D-E1 designs the remediation plan strictly for the `1 CRITICAL` (`F-001`) and `10 HIGH` (`F-002`–`F-011`) blockers without expanding scope or inventing new findings. The remaining `19` items recorded in [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) remain tracked separately as follows:

| Risk Register Track | Findings | Planned Disposition |
| :--- | :--- | :--- |
| **Cutover P0 Operational/Parity Companions** | `F-013`, `F-014`, `F-016`, `F-018`, `F-019` | Must be resolved alongside `5D-E2D` / `5D-E2G` per [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md#L84) (e.g., async `shadow_verify`, row locking, bounded audit queries, `/api/health` DB probe) before flipping `STATE_STORE_BACKEND=postgres`. |
| **Cutover P1 Pre-FK Activation & Hygiene** | `F-012`, `F-017`, `F-020`, `F-021`, `F-022`, `F-027`, `F-028` | `F-021` (verification cleanup) aligns naturally with `5D-E2F`; `F-028` (PG binary `PATH` & `.env.example`) aligns with `5D-E2B`; `F-012` & `F-027` (`NOT VALID` -> `VALIDATE CONSTRAINT`) execute in Cutover Steps 8–9. |
| **P2 Post-Cutover / Low / Informational** | `F-015`, `F-023`, `F-024`, `F-025`, `F-026`, `F-029`, `F-030` | Tracked in [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) and [PHASE5D_D_CUTOVER_STRATEGY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_CUTOVER_STRATEGY.md); `F-029` & `F-030` are epistemic/baseline records requiring verification during Step 4 and Step 9 only. |
