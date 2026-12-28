# Phase 5D-E1 Critical & High Findings Deep-Dive Analysis (`F-001`–`F-011`)

> **Remediation Readiness:** **`READY FOR REMEDIATION IMPLEMENTATION`**  
> **PostgreSQL Cutover Readiness:** **`NOT READY`** *(unchanged from [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md) — design and planning only; no source, schema, JSON state, backup, or database changes have been executed).*  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Scope:** 1 `CRITICAL` (`F-001`) and 10 `HIGH` (`F-002`–`F-011`) cutover blockers consolidated in [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md).

---

## 1. Executive Baseline & Epistemic Notice

This document separates all statements into three explicit epistemic categories:
- **Verified Fact:** Directly observed in repository files, migration SQL, TypeScript/TSX modules, configuration files, or live disk checksums during Phase 5D-E1 inspection.
- **Assumption:** Operational or external environment constraint not yet provisioned in the repository (e.g., target managed PostgreSQL 16 host, object-storage vendor, TLS certificate authority, retention budget).
- **Proposed Design:** Target architecture, code-level remediation contract, gate condition, testing plan, and rollback design proposed for Phase 5D-E2 implementation.

### 1.1 Verified Repository & Disk Baseline

| Dimension | Verified State | Evidence Source |
| :--- | :--- | :--- |
| **PostgreSQL Runtime** | Stopped (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`) | Live host verification |
| **Authoritative Runtime Store** | `STATE_STORE_BACKEND=json` default (`STATE_STORE_POSTGRES_OPT_IN=false`) | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L28-L39) |
| **`eeg_datasets.json`** | `4,976` bytes; SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) |
| **`communities.json`** | `4,064` bytes; SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) |
| **Local Backups Directory** | `4` sub-directories (`phase5b_20261226_rehearsal`, `phase5d_a_20261226`, `phase5d_a_native_20261226`, `phase5d_c2_2_20261226T041606Z`), `59` total files on `D:\` only | [backups](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups) |
| **Migration #9 Index Count** | `24` `CREATE [UNIQUE] INDEX` statements (`22` Prisma-generated standard/unique indexes + `2` companion partial unique `WHERE` indexes); `97` total across all `9` migrations | [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L175-L294) |
| **Phase 5D-C2.3 Baseline** | `3` historical `NeuralTrainingSample` dataset orphans archived & nulled; `0` remaining against `rec-01..03` | [archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json) |

### 1.2 Canonical Workstream & Sub-Phase Mapping

| Workstream | Title | Assigned Findings | Target Sub-Phase(s) |
| :--- | :--- | :--- | :--- |
| **`WS-1`** | Security & Persistence Activation | `F-001`, `F-004` | `5D-E2G` |
| **`WS-2`** | Consent & Data Governance | `F-002`, `F-010` | `5D-E2D` |
| **`WS-3`** | Database Schema & Referential Integrity | `F-003`, `F-005`, `F-006` | `5D-E2C` (`F-005`, `F-006`), `5D-E2G` (`F-003`) |
| **`WS-4`** | Frontend Reliability | `F-007` | `5D-E2E` |
| **`WS-5`** | Backup & Disaster Recovery | `F-008` | `5D-E2B` |
| **`WS-6`** | EEG Storage & Transport Security | `F-009` | `5D-E2B` (PG TLS/SCRAM), `5D-E2F` (At-rest & `EegRawArtifact`) |
| **`WS-7`** | CI/CD & Deployment Infrastructure | `F-011` | `5D-E2A` (Stage 1 CI), `5D-E2G` (Stage 2 Packaging) |

---

## 2. Priority 1 Deep-Dive: `F-001` — `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`

### 2.1 Verified Facts: Why `F-001` Was Introduced & What It Protects

1. **Exact Code Behavior ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88)):**
   `resolveStateStoreConfig(raw)` defaults `STATE_STORE_BACKEND` to `'json'` (`L28`). When `backend === 'postgres'`, it enforces three checks in order: requires `STATE_STORE_POSTGRES_OPT_IN === 'true'` (`L73-L77`), unconditionally throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` whenever `nodeEnv === 'production'` (`L78-L82`), and requires a non-empty `DATABASE_URL` (`L83-L87`).
2. **Module-Load & Boot Enforcement:**
   - [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L71-L94) evaluates `resolveStateStoreConfig(...)` during `loadEnv()` and additionally blocks default dev values for `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and `NODERED_INGEST_SECRET` in `production`.
   - [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L11-L17) runs `await validateStateStoreStartup(prisma, getStateStoreConfig())` before binding HTTP/WS listeners, exiting with code `1` on failure.
   - [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L68-L74) instantiates `PrismaEegDatasetRepository` and `PrismaCommunityRepository` directly in `postgres` mode with zero silent fallback to JSON.
3. **Rationale in Phase 5C Governance Docs:**
   As documented in [PHASE5C_ROLLBACK_AND_SWITCH_POLICY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5C_ROLLBACK_AND_SWITCH_POLICY.md#L19-L70) and [PHASE5C_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5C_IMPLEMENTATION_REPORT.md#L74-L78), `F-001` was intentionally engineered as a **hard safety interlock** to prevent:
   - **Accidental production cutover** before Migration #9 (`20261225183000_add_eeg_governance_and_communities`) is applied to `pbl4_web` and JSON backfill/reconciliation completes (`0` diffs).
   - **Split-brain state** between `server/storage/state/*.json` and PostgreSQL if an operator sets `STATE_STORE_BACKEND=postgres` prematurely or relies on stale JSON files.
   - **Revoked-consent re-exposure** if relational `REVOKED` grants in `EegConsentGrant` are bypassed or desynchronized from legacy JSON state.
   - **`EegAccessAuditLog` bypass** of the append-only immutability trigger (`trg_immutable_eeg_access_audit_log`) and `ConsentPolicyVersion` tracking.
4. **Existing Test Coverage ([phase5c_repository_unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_repository_unit.test.ts#L252-L370)):** Unit tests explicitly assert that `NODE_ENV=production` + `STATE_STORE_BACKEND=postgres` throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`.

### 2.2 Exact Pre-Conditions Required Before Relaxing (NOT Removing) `F-001`

`F-001` must **NOT** simply be deleted. Removing the production check without replacing it with an equivalent multi-factor fail-closed gate would turn a safe default lock into a silent misconfiguration hazard. Production activation may only be unlocked in `5D-E2G` after **all** prerequisite blockers are verified closed:
1. **CI Quality Gates (`F-011` / `5D-E2A`):** Backend, migration, and frontend CI workflows active and green with zero skipped tests.
2. **Backup, DR & Transport (`F-008`, `F-009` / `5D-E2B`):** Managed/dedicated PostgreSQL 16 provisioned with `ssl = on`, `scram-sha-256`, WAL archiving (`archive_mode = on`), automated off-host backups, and verified restore drill.
3. **Referential Integrity (`F-005`, `F-006` / `5D-E2C`):** Ledger and audit `ON DELETE RESTRICT` + immutability hardening applied.
4. **Consent & De-identification (`F-002`, `F-010` / `5D-E2D`):** `AI_TRAINING`/multi-scope/expiry consent write path implemented, `deidentifiedAttested` propagated, and `NeuralTrainingSample.deidentifiedConfirmed` defaulted to `false` (preserving Phase 5D-C2.1).
5. **Frontend Reliability (`F-007` / `5D-E2E`):** All 6 frontend modules stripped of silent clinical/community fallback masks so PG errors surface cleanly.
6. **Private Storage Hardening (`F-009` / `5D-E2F`):** Encrypted storage and write-after-tx cleanup for credential verification files and `EegRawArtifact` driver (or explicit runtime guard disabling unbacked artifact uploads until configured).
7. **Schema & Startup Verification (`F-003`, `F-004` / `5D-E2G`):** Migration #9 applied after verified backup, JSON→PG backfill reconciled (`0` mismatches), and deep `validateStateStoreStartup` checking `_prisma_migrations`, triggers, partial unique indexes, enums, and `CHECK` constraints.

### 2.3 Proposed Design: Controlled Multi-Key Production Activation Gate (`WS-1` / `5D-E2G`)

Rather than deleting the production block, replace the unconditional Phase 5C throw with a **default-locked, multi-key fail-closed Phase 5D gate** inside `resolveStateStoreConfig`, `loadEnv`, and `validateStateStoreStartup`:

| Gate Layer | Required Condition in `NODE_ENV=production` + `STATE_STORE_BACKEND=postgres` | Error Code on Failure |
| :--- | :--- | :--- |
| **1. Backend & Opt-In** | `STATE_STORE_BACKEND=postgres` AND `STATE_STORE_POSTGRES_OPT_IN=true` (unchanged default `'json'`) | `POSTGRES_BACKEND_OPT_IN_REQUIRED` |
| **2. Explicit Prod Approval Flag** | `STATE_STORE_POSTGRES_PROD_APPROVED=true` (boolean strict `'true'`/`'false'`, defaults to `'false'`) | `POSTGRES_PROD_APPROVAL_REQUIRED` |
| **3. Approval Audit Reference** | Non-empty `STATE_STORE_PROD_APPROVAL_REF` (e.g., signed release/cutover ticket ID, min 6 chars, non-placeholder) | `POSTGRES_PROD_APPROVAL_REF_REQUIRED` |
| **4. TLS `DATABASE_URL` Enforcement** | `DATABASE_URL` present AND contains TLS enforcement (`sslmode=require`, `sslmode=verify-ca`, or `sslmode=verify-full`; `disable`/`allow`/`prefer` rejected in production) | `POSTGRES_PROD_TLS_REQUIRED` |
| **5. Non-Default Runtime Secrets** | Existing `env.ts:78-94` production checks (`LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`) plus non-default DB password check (must not match dev default) | `PROD_SECRET_VALIDATION_FAILED` |
| **6. Deep Startup Guard (`F-004`)** | `validateStateStoreStartup` passes deep verification of `_prisma_migrations` (Mig #9), 7 Phase 5A tables, 8 enums, critical columns, 2 partial unique indexes, 8 Phase 5A `CHECK`s, and 2 immutability triggers (`trg_immutable_eeg_access_audit_log`, `trg_immutable_credit_transaction`) | `STATE_STORE_SCHEMA_INCOMPLETE` / `STATE_STORE_SCHEMA_MISSING` |
| **7. Zero Silent Fallback & Boot Audit** | `createStateStoreBundle` binds `Prisma*Repository` with zero JSON catch/fallback; `index.ts` emits a structured PII-free boot audit event (`state_store_prod_activated`, `approvalRef`, `verifiedSchemaVersion`, `tlsMode`) | Process aborts (`exit(1)`) on any guard failure |
| **8. Tested Rollback Path** | Operator runbook verified (`STATE_STORE_BACKEND=json`, `STATE_STORE_POSTGRES_PROD_APPROVED=false`, plus `export-pg-to-json.ts` tested in staging) | Cutover gate blocks promotion if rollback drill is unsigned |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Start["Boot: loadEnv & resolveStateStoreConfig"] --> CheckMode{"backend == postgres?"}
    CheckMode -- "No (json / shadow_verify)" --> NonPgBoot["Allow json or shadow_verify\n(if DATABASE_URL valid)"]
    CheckMode -- "Yes" --> CheckOptIn{"postgresOptIn == true?"}
    CheckOptIn -- "No" --> FailOptIn["FAIL CLOSED:\nPOSTGRES_BACKEND_OPT_IN_REQUIRED"]
    CheckOptIn -- "Yes" --> CheckEnv{"nodeEnv == production?"}
    CheckEnv -- "No (dev/test/staging)" --> DeepCheck["validateStateStoreStartup\n(Deep Schema/Trigger/Index Check)"]
    CheckEnv -- "Yes" --> CheckProdFlags{"PROD_APPROVED == true\nAND valid APPROVAL_REF?"}
    CheckProdFlags -- "No" --> FailProdGate["FAIL CLOSED:\nPOSTGRES_PROD_APPROVAL_REQUIRED"]
    CheckProdFlags -- "Yes" --> CheckTlsSecrets{"TLS sslmode >= require\nAND non-default secrets?"}
    CheckTlsSecrets -- "No" --> FailSecurity["FAIL CLOSED:\nPOSTGRES_PROD_TLS_REQUIRED"]
    CheckTlsSecrets -- "Yes" --> DeepCheck
    DeepCheck -- "Pass" --> BootSuccess["Bind Prisma Repositories\nZero JSON Fallback + Emit Boot Audit"]
    DeepCheck -- "Fail" --> FailSchema["FAIL CLOSED:\nexit(1) STATE_STORE_SCHEMA_INCOMPLETE"]
```

### 2.4 Objective Acceptance Criteria for `F-001`

1. Default configuration with unset env vars still resolves to `STATE_STORE_BACKEND=json` and `postgresProdApproved=false`.
2. In `NODE_ENV=production` with `STATE_STORE_BACKEND=postgres`:
   - Missing `STATE_STORE_POSTGRES_OPT_IN=true` throws `POSTGRES_BACKEND_OPT_IN_REQUIRED`.
   - Missing `STATE_STORE_POSTGRES_PROD_APPROVED=true` throws `POSTGRES_PROD_APPROVAL_REQUIRED`.
   - Missing/blank `STATE_STORE_PROD_APPROVAL_REF` throws `POSTGRES_PROD_APPROVAL_REF_REQUIRED`.
   - `DATABASE_URL` without `sslmode=require|verify-ca|verify-full` throws `POSTGRES_PROD_TLS_REQUIRED`.
   - Failure of any deep `validateStateStoreStartup` check throws and aborts `boot()` before `app.listen()`.
3. Only when all keys and deep DB checks pass does `boot()` start Express/WS in `postgres` mode, emit a structured boot audit entry without credentials/PII, and prohibit fallback to JSON repositories.
4. `server/tests/phase5c_repository_unit.test.ts` and `phase5c_postgres_isolated.spec.ts` are updated to cover all fail-closed rejection branches and the authorized pass branch with `0` skipped assertions.

---

## 3. Priority 2 Structured 10-Point Analyses (`F-002`–`F-011`)

### 3.1 `F-002` — Consent Management Hardcodes `CLINICAL_REVIEW` & Lacks `AI_TRAINING` / Expiry Write Path (`WS-2` / `5D-E2D`)

1. **Root Cause:** Phase 5C ported the flat Phase 5A JSON consent contract (`consentedProfessionals[]`) onto `IEegDatasetRepository.grantConsent` and `PrismaEegDatasetRepository.grantConsent`, hardcoding `scope: 'CLINICAL_REVIEW'`, static `purpose`, `expiresAt: undefined`, and `v1.0-legacy-json`, while `training-eligibility.policy.ts` requires `scope === 'AI_TRAINING'` and checks `expiresAt` in PostgreSQL mode.
2. **Affected Files & Functions:**
   - [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts#L12-L126) (`ConsentedProfessionalEntry`, `GrantEegConsentRepoInput`, `IEegDatasetRepository.grantConsent`, `revokeConsent`).
   - [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L64-L475) (`buildDatasetInclude` `L64-94`, `mapDatasetRowToDomain` `L100-118`, `grantConsent` `L333-395`, `revokeConsent` `L397-475`).
   - [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L503-L575) (`grantConsent`, `revokeConsent`).
   - [eeg-access.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L20-L99) (`grantConsentSchema`, `POST /:id/consent`, `DELETE /:id/consent/:professionalIdOrUsername`).
   - [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L316-L429) (`grantDatasetConsent`, `revokeDatasetConsent`).
   - [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L322-L448) (`evaluateTrainingEligibility`, `resolveTrainingConsentContext`).
   - [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L287-L331) (`uq_eeg_consent_active_grant`, `uq_eeg_consent_active_broad_scope`, `eeg_consent_grantee_required_for_named_scopes`, `eeg_consent_expiry_after_grant`).
   - [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L405-L412) & [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L419-L442) (existing caller passes `(datasetId, professionalUsernameOrId)`).
3. **Actual Observed Behavior:**
   - `grantConsent` hardcodes `scope: 'CLINICAL_REVIEW'` (`L349, L363`), `purpose: 'Clinical EEG review...'` (`L364`), `expiresAt: undefined`, and upserts `v1.0-legacy-json` (`L156-170, L343`).
   - `buildDatasetInclude` filters `status: 'ACTIVE'` and `expiresAt` without filtering `scope`, and `mapDatasetRowToDomain` deduplicates by `grantee.id`, collapsing multi-scope grants.
   - `eeg-access.service.ts:361` checks `hasActiveConsent(dataset, targetUser)` regardless of scope, blocking a second scope grant to the same clinician.
   - `revokeConsent` revokes all active grants for a `granteeUserId` without populating `revocationReason` and logs audit only for `activeGrants[0]`.
   - Broad scopes (`AI_TRAINING`, `RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`) have no route handler allowing `granteeUserId = null`.
4. **Potential Impact:** `exportNeuralDataset` fails closed (`CONSENT_NOT_GRANTED`) for all PG-created datasets because `AI_TRAINING` grants cannot be created through any API route or repository method. Multi-scope grants collide or silently lose scope granularity upon revocation.
5. **Required Remediation (Proposed Design):**
   - Extend `grantConsentSchema` (`POST /:id/consent`) with optional `scope` (default `'CLINICAL_REVIEW'` for 100% backward compatibility with `client/src/api/endpoints.ts`), `purpose`, `expiresAt` (validated strictly `> now`), and `policyVersionCode` (defaulting to active `ConsentPolicyVersion` rather than hardcoded `'v1.0-legacy-json'`).
   - Allow `granteeUserId = null` strictly when `scope` is in `('RESEARCH_DEIDENTIFIED', 'MARKETPLACE_LISTING', 'AI_TRAINING')` (matching DB `CHECK` constraint `eeg_consent_grantee_required_for_named_scopes`), skipping verified-professional lookup for broad grants while keeping it mandatory for `CLINICAL_REVIEW` and `CONSULTATION`.
   - Update `GrantEegConsentRepoInput`, `ConsentedProfessionalEntry`, and `EegDatasetRecord` DTOs to preserve `scope`, `expiresAt`, and `policyVersionCode`; remove `grantee.id`-only deduplication in `mapDatasetRowToDomain` and replace with `(granteeId ?? 'broad', scope)` keying.
   - Make `hasActiveConsent` / duplicate checks in `eeg-access.service.ts` and `PrismaEegDatasetRepository` scope-aware (locking `EegDataset` `FOR UPDATE` inside tx, addressing `F-014` concurrency simultaneously).
   - Add scope-filtered revocation (`DELETE /:id/consent/:target?scope=...`, plus broad-scope revocation path e.g. `target='broad'` or dedicated query parameter) that records `revocationReason` and emits one `EegAccessAuditLog` entry per revoked grant.
   - Keep Phase 5D-C2.1 `training-eligibility.policy.ts` strict fail-closed logic untouched.
6. **Dependencies:** Requires `5D-E2C` completion or coordination if touching shared governance tables; must precede `F-001` (`5D-E2G`) and `F-003` final cutover.
7. **Implementation Complexity:** `High` (touches repo interfaces, Prisma & JSON parity, Zod schemas, service rules, and multi-scope audit behavior).
8. **Testing Strategy:** Unit tests for backward-compatible default `CLINICAL_REVIEW`, broad `AI_TRAINING` grant with `granteeUserId = null`, expiry validation, scope-aware deduplication/revocation, and isolated PG integration tests verifying `uq_eeg_consent_active_grant`, `uq_eeg_consent_active_broad_scope`, and `exportNeuralDataset` passing when `AI_TRAINING` is granted and failing closed when expired/revoked.
9. **Rollback Strategy:** Default `scope: 'CLINICAL_REVIEW'` preserves existing UI behavior; reverting the PR restores Phase 5C consent behavior while leaving any already-written `EegConsentGrant` rows intact in PG (no destructive DDL required).
10. **Objective Acceptance Criteria:**
    - `POST /api/eeg-datasets/:id/consent` with `{ professionalUsernameOrId }` still succeeds identically (`scope='CLINICAL_REVIEW'`).
    - `POST /api/eeg-datasets/:id/consent` with `{ scope: 'AI_TRAINING', purpose: '...', expiresAt: ... }` (and omitted grantee) creates an `ACTIVE` `EegConsentGrant` with `granteeUserId = null`, active `ConsentPolicyVersion`, and `EegAccessAuditLog` (`CONSENT_GRANTED`).
    - `exportNeuralDataset` succeeds for an `AI_TRAINING`-consented, `deidentifiedAttested=true` dataset and fails closed (`CONSENT_NOT_GRANTED`) after expiry or scope-specific `DELETE` revocation.

---

### 3.2 `F-003` — Schema & Migration Drift Between `pbl4_web` (8/36) and `pbl4_web_test` (9/43) (`WS-3` / `5D-E2G`)

1. **Root Cause:** Phase 5A migration #9 (`20261225183000_add_eeg_governance_and_communities/migration.sql`) was applied to the Vitest database `pbl4_web_test` (`9` migrations, `43` tables) but intentionally withheld from `pbl4_web` (`8` migrations, `36` tables) pending backup, orphan remediation, and cutover governance.
2. **Affected Files & Functions:**
   - [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json#L4-L42) (`36` tables, latest `20261119000000_hardware_devices_and_telemetry`).
   - [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1100-L1279) & [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L1-L371).
   - [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L33-L61) (`assertSafeTargetDatabase` blocks `pbl4_web` and `pbl4_web_test` without explicit confirmation).
   - [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L13-L16) (`db:deploy` -> `prisma migrate deploy`).
3. **Actual Observed Behavior:**
   - `pbl4_web` has `8` applied migrations, `36` tables (`35` models + `_prisma_migrations`), and `0` Phase 5A tables.
   - `pbl4_web_test` has `9` applied migrations, `43` tables.
   - Direct inspection of Migration #9 `migration.sql` confirms it adds: `8` enums, `7` tables (`EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `EegRawArtifact`, `Community`, `CommunityMember`), `24` `CREATE [UNIQUE] INDEX` statements (`22` standard/unique + `2` partial unique `WHERE`), `14` foreign keys, `8` `CHECK` constraints, and `1` immutability trigger (`trg_immutable_eeg_access_audit_log`).
4. **Potential Impact:** Enabling `shadow_verify` or `postgres` against `pbl4_web` fails immediately with `STATE_STORE_SCHEMA_MISSING` (or runtime SQL errors if bypassed).
5. **Required Remediation (Proposed Design — Reconciliation Plan Only, Do NOT Apply Yet):**
   - **Never use `prisma db push`** (it bypasses `_prisma_migrations` and strips companion partial unique indexes, `CHECK` constraints, and PL/pgSQL triggers).
   - Sequence `5D-E2G` cutover strictly after `5D-E2B` (off-host backup verified) and all code/schema migrations (`5D-E2C`..`5D-E2F`) are merged:
     1. Take pre-migration full `pg_dump --format=custom` backup of `pbl4_web` + verify SHA-256 + test restore onto isolated scratch DB.
     2. Run `prisma migrate status` (read-only) to confirm exactly `8` applied migrations and pending #9 (plus any `5D-E2C`/`5D-E2D` additive migrations).
     3. Apply via `npm run db:deploy -w server` (`prisma migrate deploy`) inside the maintenance window.
     4. Verify `_prisma_migrations` checksums, `43` tables, `8` enums, `24` Mig #9 indexes (`97` total across 9 migrations, plus any new `5D-E2C`/`5D-E2D` migrations), `8` Mig #9 `CHECK`s, and `trg_immutable_eeg_access_audit_log`.
     5. Run `migrate-json-to-pg.ts --dry-run`, live import, and `reconcile-json-vs-pg.ts` (`0` mismatches) before any `postgres` switch.
6. **Dependencies:** Hard-blocked on `F-008` (`5D-E2B` off-host backup/restore verification), `F-005`/`F-006` (`5D-E2C`), and `F-010` (`5D-E2D` schema change) so all pending migrations deploy cleanly in order; blocks `F-004` verification on live target and `F-001` activation.
7. **Implementation Complexity:** `Medium` (operational execution and migration reconciliation runbook + dry-run validation; additive DDL itself already exists).
8. **Testing Strategy:** Execute full `prisma migrate deploy` + `migrate-json-to-pg.ts` + `reconcile-json-vs-pg.ts` against an isolated clone of the `pbl4_web_full.dump` baseline (`36` -> `43` tables) in CI/staging before touching `pbl4_web` or production PG.
9. **Rollback Strategy:** Before `postgres` activation, rollback is zero-risk by restoring the pre-migration custom `pg_dump` to a clean instance (or leaving `STATE_STORE_BACKEND=json` while preserving PG tables). Never run `TRUNCATE` or `DROP TABLE` on live data without verified backup.
10. **Objective Acceptance Criteria:**
    - `prisma migrate status` reports zero pending migrations (`9/9` plus Phase 5D-E2 migrations applied cleanly).
    - Target DB contains `43` tables (or `43 +` any new E2 tables), `0` failed records in `_prisma_migrations`, and `reconcile-json-vs-pg.ts` exits `0` with `mismatchCount: 0`.

---

### 3.3 `F-004` — Shallow `validateStateStoreStartup` Checks `pg_tables` Only (`WS-1` / `5D-E2G`)

1. **Root Cause:** `validateStateStoreStartup` was scoped in Phase 5C as a minimal smoke check over `REQUIRED_PHASE5A_TABLES` (`6` tables) using `pg_tables` only, omitting schema objects created in the companion SQL block of Migration #9 and Migration #7.
2. **Affected Files & Functions:**
   - [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L15-L22) (`REQUIRED_PHASE5A_TABLES`) and [`L105-L137`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L105-L137) (`validateStateStoreStartup`).
   - [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L11-L17) (`boot()`).
   - [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L3-L371) & Mig #7 [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L166-L192).
3. **Actual Observed Behavior:** Queries `SELECT tablename FROM pg_tables WHERE schemaname = 'public'` and verifies only `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, and `CommunityMember`. It skips:
   - `EegRawArtifact` and `_prisma_migrations` (plus verification that Migration #9 and required Phase 5D-E2 migrations succeeded with `finished_at IS NOT NULL` and `rolled_back_at IS NULL`).
   - All `8` Phase 5A PostgreSQL enums in `pg_type`.
   - Critical columns in `information_schema.columns` (e.g., `EegDataset.deidentifiedAttested`, `NeuralTrainingSample.deidentifiedConfirmed` default).
   - Both partial unique indexes in `pg_indexes` (`uq_eeg_consent_active_grant`, `uq_eeg_consent_active_broad_scope`).
   - All `8` Phase 5A `CHECK` constraints in `pg_constraint`.
   - Both immutability triggers in `pg_trigger` (`trg_immutable_eeg_access_audit_log`, `trg_immutable_credit_transaction`, ensuring `tgenabled <> 'D'`).
4. **Potential Impact:** A database initialized via `prisma db push` (or missing companion SQL triggers/partial indexes) passes `validateStateStoreStartup` and boots into `postgres` mode while silently lacking immutability and consent uniqueness guarantees.
5. **Required Remediation (Proposed Design):**
   - Expand `validateStateStoreStartup` to execute read-only catalog checks against:
     1. `_prisma_migrations`: confirm required migration names (`20261225183000_add_eeg_governance_and_communities` and Phase 5D-E2 migrations) have `finished_at IS NOT NULL AND rolled_back_at IS NULL`.
     2. `pg_tables`: all `7` Phase 5A tables including `EegRawArtifact`.
     3. `pg_type`: all `8` Phase 5A enum types.
     4. `information_schema.columns`: required governance columns (`deidentifiedAttested`, `deidentifiedConfirmed` default `'false'`).
     5. `pg_indexes`: `uq_eeg_consent_active_grant` and `uq_eeg_consent_active_broad_scope`.
     6. `pg_constraint`: all `8` Phase 5A `CHECK` constraints (`eeg_dataset_positive_dimensions`, `consent_policy_version_integrity`, `eeg_consent_no_self_grant`, `eeg_consent_grantee_required_for_named_scopes`, `eeg_consent_revoked_consistency`, `eeg_consent_expiry_after_grant`, `eeg_raw_artifact_positive_dimensions`, `community_non_negative_counts`).
     7. `pg_trigger`: `trg_immutable_eeg_access_audit_log` and `trg_immutable_credit_transaction` enabled (`tgenabled != 'D'`).
   - Return structured verification metadata (`verifiedTables`, `verifiedTriggers`, `verifiedIndexes`, `latestMigration`) without leaking credentials or PII.
6. **Dependencies:** Depends on `5D-E2C` and `5D-E2D` finalized migration names so the required migration list is exact; required prerequisite for `F-001`.
7. **Implementation Complexity:** `Medium` (read-only SQL introspection + unit/integration tests simulating missing trigger, missing partial index, and missing migration).
8. **Testing Strategy:** Unit tests mocking `$queryRawUnsafe` for each missing-object failure mode + isolated PG tests dropping a test trigger/index on a scratch schema to verify fail-closed `STATE_STORE_SCHEMA_INCOMPLETE` boot rejection.
9. **Rollback Strategy:** Purely additive read-only startup validation; reverting the PR restores table-only checks if a non-production test harness intentionally omits triggers, while production keeps the deep guard mandatory.
10. **Objective Acceptance Criteria:**
    - Removing any single partial unique index, immutability trigger, Phase 5A `CHECK` constraint, `EegRawArtifact`, or Migration #9 entry causes `validateStateStoreStartup` to throw a deterministic error code and abort `boot()`.
    - Fully migrated `pbl4_web_test` passes all 7 catalog checks in `< 50 ms`.

---

### 3.4 `F-005` — `CreditTransaction` `CASCADE`-vs-Trigger Deadlock & `SET NULL` Provenance Loss (`WS-3` / `5D-E2C`)

1. **Root Cause:** Migration #4 defined `CreditWallet.user` and `CreditTransaction.wallet` with `ON DELETE CASCADE` and `actor`/`contribution`/`redemption` with `ON DELETE SET NULL`. Migration #7 later added `trg_immutable_credit_transaction` (`BEFORE UPDATE OR DELETE`), creating a structural contradiction between cascading deletes and immutable ledger guarantees.
2. **Affected Files & Functions:**
   - [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L696-L745) (`CreditWallet.user` `L699`, `CreditTransaction.wallet` `L724`, `actor` `L735`, `contribution` `L739`, `redemption` `L741`) and `Post`/`Contribution` (`L652`).
   - Mig #4 [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261031132027_add_contribution_and_rewards_module/migration.sql#L191-L203) & Mig #7 [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L166-L192) (`trg_immutable_credit_transaction`).
   - [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L66) (`TRUNCATE TABLE "CreditTransaction", "CreditWallet" CASCADE`).
   - [moderation.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.service.ts#L90) & [posts.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/posts/posts.service.ts#L223) (`prisma.post.delete` cascades `Contribution` -> sets `CreditTransaction.contributionId = NULL`).
   - [ledger.crypto.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/ledger.crypto.ts#L355) (`tx.creditTransaction.update` setting initial `prevHash`/`txHash`).
3. **Actual Observed Behavior:**
   - Deleting any `User` or `CreditWallet` that has `CreditTransaction` rows attempts a `CASCADE` delete on `CreditTransaction`, triggering `IMMUTABLE_LEDGER_VIOLATION`.
   - Deleting a `Post` (`moderation.service.ts:90`, `posts.service.ts:223`) cascades to `Contribution` and executes `ON DELETE SET NULL` on `CreditTransaction.contributionId`, which bypasses the trigger's `UPDATE` guard (trigger only protects `amount`, `balanceAfter`, `type`, `walletId`, `createdAt`, `referenceId` and blocks changing non-null hashes) and erases financial provenance.
4. **Potential Impact:** Deadlocked user/wallet deletion paths, silent corruption/loss of audit provenance on rewarded contributions when moderated/deleted posts are purged, and inability to reconstruct why credits were issued.
5. **Required Remediation (Proposed Design):**
   - Update Prisma schema and add a forward SQL migration changing `CreditWallet.userId`, `CreditTransaction.walletId`, `CreditTransaction.actorId`, `CreditTransaction.contributionId`, and `CreditTransaction.redemptionId` to `ON DELETE RESTRICT` (no schema-level `CASCADE` or `SET NULL`).
   - Extend `trg_immutable_credit_transaction` (`BEFORE UPDATE OR DELETE`) to explicitly forbid mutating `actorId`, `contributionId`, and `redemptionId` once written.
   - Refactor `moderation.service.ts:90` and `posts.service.ts:223`: if a `Post` has a linked `Contribution` with `CreditTransaction` (or `ContributionReview`), **archive/withdraw** (`Contribution.status = WITHDRAWN`, soft-hide/archive `Post` instead of hard `prisma.post.delete`), or block hard deletion when financial/review provenance exists.
   - Keep `seed.ts:66` explicit `TRUNCATE ... CASCADE` restricted strictly to local dev/test seed scripts (never exposed in app services).
6. **Dependencies:** Must coordinate `schema.prisma` edits with `F-006` in `5D-E2C`; must precede `F-003`/`F-004` final migration list in `5D-E2G`.
7. **Implementation Complexity:** `Medium` (additive FK replacement migration + trigger update + `Post` moderation/delete guard refactor).
8. **Testing Strategy:** Isolated PG integration tests attempting `DELETE` on `User`, `CreditWallet`, `Contribution`, and `RewardRedemption` with ledger rows (asserting `RESTRICT` / trigger rejection), plus service tests for `moderation.service.ts` and `posts.service.ts` confirming `Post` archival preserves `Contribution` and `CreditTransaction.contributionId`.
9. **Rollback Strategy:** Reversible via a companion SQL migration restoring prior `ON DELETE` rules if needed prior to prod cutover (assuming no conflicting data mutations), though `RESTRICT` is strictly safer.
10. **Objective Acceptance Criteria:**
    - Zero `ON DELETE CASCADE` or `ON DELETE SET NULL` FKs remain on `CreditWallet` or `CreditTransaction`.
    - `trg_immutable_credit_transaction` rejects `UPDATE` on `actorId`, `contributionId`, and `redemptionId`.
    - Moderating or deleting a rewarded `Post` never nulls `CreditTransaction.contributionId`.

---

### 3.5 `F-006` — `VerificationAuditLog`, `ContributionReview`, `ConsultationReply` `ON DELETE CASCADE` (`WS-3` / `5D-E2C`)

1. **Root Cause:** Early migrations (#3, #4, #5) attached `ON DELETE CASCADE` to audit/clinical review child tables (`VerificationAuditLog`, `ContributionReview`, `ConsultationReply`) and lacked immutability triggers on `VerificationAuditLog`. Meanwhile, `professional.service.ts:74` (`prisma.professionalProfile.delete`), `moderation.service.ts:90`, and `posts.service.ts:223` (`prisma.post.delete`) execute hard deletes on parent entities.
2. **Affected Files & Functions:**
   - [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L445-L447) (`VerificationAuditLog.request`, `actor`), [`L674-L676`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L674-L676) (`ContributionReview.contribution`, `reviewer`), [`L946-L948`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L946-L948) (`ConsultationReply.ticket`, `responder`).
   - Mig #3 [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261028074712_add_verification_system/migration.sql#L94-L97), Mig #4 (`L185-L188`), Mig #5 (`L202-L203`).
   - [professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts#L74) (`prisma.professionalProfile.delete` -> cascades `VerificationRequest` -> cascades `VerificationAuditLog`!).
   - [moderation.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.service.ts#L90) & [posts.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/posts/posts.service.ts#L223) (`prisma.post.delete` -> cascades `Contribution` -> cascades `ContributionReview`).
   - Existing status fields: `User.status` (`AccountStatus`, `L297`), `VerificationRequest.status` (`REVOKED`/`REJECTED`, `L404`), `Contribution.status` (`WITHDRAWN`, `L654`), `ConsultationTicket.status` (`CANCELLED`, `L931`).
3. **Actual Observed Behavior:**
   - Deleting a `ProfessionalProfile` (`professional.service.ts:74`) silently wipes `VerificationRequest` and all `VerificationAuditLog` history.
   - Deleting a `Post` (`moderation.service.ts:90`, `posts.service.ts:223`) silently wipes `Contribution` and `ContributionReview` peer-review history.
   - Deleting a reviewer/responder `User` would cascade-destroy `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` across other users' records.
4. **Potential Impact:** Silent destruction of medical/professional credential verification audit trails, peer-review evidence, and clinical consultation replies—violating non-repudiation and compliance auditability.
5. **Required Remediation (Proposed Design):**
   - Change `VerificationAuditLog.requestId` & `actorId`, `ContributionReview.contributionId` & `reviewerId`, and `ConsultationReply.ticketId` & `responderId` FKs to `ON DELETE RESTRICT` in `schema.prisma` + forward SQL migration.
   - Add a `BEFORE UPDATE OR DELETE` immutability trigger on `VerificationAuditLog` (`trg_immutable_verification_audit_log`, matching `trg_immutable_eeg_access_audit_log` style).
   - Replace hard `prisma.professionalProfile.delete` at `professional.service.ts:74` with status-based revocation/deactivation (or block deletion when `VerificationRequest` / `VerificationAuditLog` records exist, preserving credential audit trail).
   - Coordinate `moderation.service.ts:90` and `posts.service.ts:223` with `F-005` so posts with `Contribution` / `ContributionReview` / `CreditTransaction` records are archived/withdrawn rather than hard-deleted.
6. **Dependencies:** Shares `schema.prisma` and `moderation.service.ts`/`posts.service.ts` with `F-005` (`5D-E2C`).
7. **Implementation Complexity:** `Medium` (FK constraints + trigger + `professional.service.ts` / `posts.service.ts` / `moderation.service.ts` refactor).
8. **Testing Strategy:** Isolated PG tests verifying `VerificationAuditLog` rejects `UPDATE`/`DELETE`, `User`/`VerificationRequest`/`Contribution`/`ConsultationTicket` deletion fails when child audit/review/reply rows exist, and `professional.service.ts` / `moderation.service.ts` preserve historical audit rows.
9. **Rollback Strategy:** Application-level archival flags can be toggled/reverted cleanly; DB `ON DELETE RESTRICT` rollback requires a reverse FK migration only if explicitly needed before cutover.
10. **Objective Acceptance Criteria:**
    - `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` have `ON DELETE RESTRICT` on all 6 parent FKs.
    - `trg_immutable_verification_audit_log` blocks `UPDATE` and `DELETE` on `VerificationAuditLog`.
    - No route or service in `server/src/` triggers cascading deletion of audit, review, or consultation evidence.

---

### 3.6 `F-007` — Frontend Silent Fallbacks & Hardcoded Clinical/Community Seed Data (`WS-4` / `5D-E2E`)

1. **Root Cause:** Six frontend modules were authored with demo-era `FALLBACK_*` / `RECOMMENDED_DOCTORS` constants and `initialData` / `.catch()` swallowers that render fabricated records whenever API calls fail or return empty arrays.
2. **Affected Files & Functions:**
   - [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx#L14-L138): `FALLBACK_COMMUNITIES` (`L14-105`, fake `isMember: true` at `L26, L71`), `useQuery` injects `initialData: { communities: FALLBACK_COMMUNITIES }` (`L114-119`), omits `isError`/`isLoading`, falls back at `L121, L138`.
   - [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L47-L340): `FALLBACK_RECORDINGS` (`L47-137`, `rec-01`/`rec-02`), state initialized to fallback (`L252-253`), `useEffect` `.catch(() => { // Retain fallback records when offline })` (`L323-325`), `selectedRec` falls back to `FALLBACK_RECORDINGS[0]!` (`L340`), zero `isError`/`isLoading` UI.
   - [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx#L25-L415): `CLINICAL_CONSULTATION_QUEUE` (`L25-56`), `RESEARCH_PROJECTS_LEDGER` (`L58-75`), zero `isError` checks across 6 `useQuery` calls (`L83-111`), KPI/list padding (`workspaceDatasets.length || 2` `L218`, `?? 1` `L225`, `|| 1` `L148`, `|| 30` `L149`, `|| 20` `L159`, concatenated fallback queue `L162`, inline `rec-01`/`rec-02` `L393-415`).
   - [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L118-L2274): `FALLBACK_CASES` (`L118-197`), `casesQuery` ignores `isError` and falls back to `FALLBACK_CASES` (`L1983-1989`), sample hydration `.catch(() => analyzeCaseMutation.mutate(...))` (`L2266-2274`) silently replaces failed patient sample fetch with demo case analysis. *(Note: signal-processing fallbacks `computeFallbackChannelQuality` `L445` and `buildFallbackPsdCurve` `L565` are deterministic local DSP computations, distinct from fake API records.)*
   - [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx#L60-L366): `FALLBACK_PACKAGES` (`L60-65`), `selectedPackageId` (`L216`), fallback at `L366`, 7 `useQuery` calls (`L298-342`) with zero `isError` handling.
   - [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx#L107-L123): Pure presentational component (no swallowed fetch; defaults `deidentifiedConfirmed = false` at `L456`), but always renders hardcoded `RECOMMENDED_DOCTORS` (`dr_minh`, `prof_lan`, `bs_noitru_khang`).
   - Clean reference & shared components: [ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx#L632-L660) (`isLoading` `<Spinner />`, `isError` `<Alert tone="error">`, empty `<EmptyState />`); [ui/index.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/index.tsx#L160-L195) (`Spinner`, `Alert`, `EmptyState`); [ErrorBoundary.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/ErrorBoundary.tsx#L17-L111).
3. **Actual Observed Behavior:** API outages (500/503), auth failures (401/403), or genuinely empty post-cutover tables silently display fabricated patient EEG records, fake community memberships, inflated KPI numbers, and hardcoded seed doctors.
4. **Potential Impact:** Clinicians and patients can mistake synthetic fallback data for live clinical state during PostgreSQL outages or post-cutover validation, masking cutover defects and violating clinical data integrity.
5. **Required Remediation (Proposed Design):**
   - Extract a reusable `ErrorBanner` / query-state wrapper in `client/src/components/ui/` reusing `Alert`, `Spinner`, and `EmptyState` (following `ConsultationsPage.tsx:632-660`).
   - Remove `FALLBACK_COMMUNITIES`, `FALLBACK_RECORDINGS`, `CLINICAL_CONSULTATION_QUEUE`, `RESEARCH_PROJECTS_LEDGER`, `FALLBACK_CASES` silent API fallback, `FALLBACK_PACKAGES`, inline `rec-01`/`rec-02`, and KPI `|| N` padding from production rendering (keep static demo assets strictly gated behind `VITE_STATIC_HOST === 'true'` if GitHub Pages static demo mode requires them, never active in live API builds).
   - Remove hardcoded `RECOMMENDED_DOCTORS` from `PatientEegSummaryView.tsx`; populate recommended verified clinicians from an API query (e.g., `GET /api/professionals` / verified directory) or show an explicit empty/unavailable state when none are returned.
   - Replace `QeegStudioPanel.tsx:2266-2274` silent `.catch()` swap to demo analysis with an explicit error banner and retry button.
   - Ensure every `useQuery` / `useEffect` fetch across all 6 modules renders explicit loading (`<Spinner />`), error (`<Alert tone="error">` + retry action), and genuine empty (`<EmptyState />`) states.
6. **Dependencies:** Independent of backend schema changes (`5D-E2E` can run in parallel with `5D-E2C`/`5D-E2D`, provided API error shapes & `/api/professionals` endpoint contract are verified); must complete before `5D-E2G` staging cutover check.
7. **Implementation Complexity:** `Medium` (6 TSX modules + shared `ErrorBanner` + Vitest/React Testing Library + Playwright verification across 3 viewports).
8. **Testing Strategy:** Component unit tests mocking HTTP 500/503 and empty `[]` responses for all 6 modules + live Playwright verification (375x812, 768x1024, 1440x900) against a stopped/erroring backend proving zero fake clinical/community rows appear.
9. **Rollback Strategy:** Git revert of client PRs restores prior UI bundles cleanly with zero DB impact; note that GitHub Pages static preview (`VITE_STATIC_HOST=true`) remains isolated via build-time flag.
10. **Objective Acceptance Criteria:**
    - Zero hardcoded clinical, community, package, or doctor arrays render in non-static production builds when API queries fail or return empty.
    - All 6 modules render visible `<Alert tone="error">` on 500/503 responses and `<EmptyState />` on empty lists, verified via automated tests and Playwright screenshots.

---

### 3.7 `F-008` — Backup Automation, Off-Host Replication, WAL/PITR & `embedded-postgres` Dependency (`WS-5` / `5D-E2B`)

1. **Root Cause:** Local development convenience (`embedded-postgres` in `devDependencies`, `pg-daemon.ts` launching a local single-drive cluster on `D:\`) has no production hosting, automated backup scheduler, off-host replication, or WAL archiving configured.
2. **Affected Files & Functions:**
   - [package.json](file:///D:/Antigravity/Neurolink_V1.1/package.json#L32) (`@embedded-postgres/windows-x64@16.14.0-beta.17`).
   - [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L7) (`db:start` -> `tsx scripts/pg-daemon.ts`) and [`L39`](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L39) (`"embedded-postgres": "^16.14.0-beta.17"` in `devDependencies`).
   - [pg-daemon.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/pg-daemon.ts#L6-L14) (local `data/db`, port `5432`, default dev credentials — values omitted per security rule).
   - [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L216-L323) (`#wal_level = replica`, `#archive_mode = off`, `#archive_command = ''`, `#max_wal_senders = 10`, `#wal_keep_size = 0`).
   - [PHASE4_DATABASE_MIGRATION_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_DATABASE_MIGRATION_PLAN.md#L448-L453) & [PHASE5D_A_NATIVE_BACKUP_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_NATIVE_BACKUP_VALIDATION.md#L32-L50).
3. **Actual Observed Behavior:**
   - Production-like runtime still invokes `embedded-postgres` (`16.14`), whereas host CLI tools are `16.16` in `C:\Program Files\PostgreSQL\16\bin` (not on `PATH`, see `F-028`).
   - All `4` backup directories (`59` files) sit solely on local `D:\Antigravity\Neurolink_V1.1\server\storage\backups\`.
   - WAL archiving and streaming replication are commented out / disabled (`archive_mode = off`).
   - While [PHASE4_DATABASE_MIGRATION_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_DATABASE_MIGRATION_PLAN.md#L448-L453) sets targets (`RTO < 5 min, RPO = 0` pre-cutover; `RPO <= 1 min` PITR / `RTO <= 10 min` post-cutover), **actual RPO/RTO on multi-GB clinical data is unverified** (the only timed drill was `~42s` on a `319,478`-byte seed dump in `PHASE5D_A_NATIVE_BACKUP_VALIDATION.md`).
4. **Potential Impact:** Single-disk failure, ransomware, or unrecoverable write error permanently destroys clinical records and immutable ledger history; undocumented RPO/RTO targets cannot be guaranteed.
5. **Required Remediation (Proposed Design):**
   - **External Infrastructure Decision Required:** Provision a dedicated or managed PostgreSQL 16 service for production (never `embedded-postgres` in `NODE_ENV=production`); retain `pg-daemon.ts` / `embedded-postgres` strictly for local dev/CI.
   - Enable `wal_level = replica`, `archive_mode = on`, and an off-host `archive_command` (e.g., encrypted WAL push to S3/R2/MinIO via `pgBackRest` or `wal-g`, or managed-PG continuous PITR).
   - Automate daily `pg_basebackup` / custom `pg_dump` with SHA-256 manifest + off-host replication + retention policy, plus automated periodic restore-verification into an ephemeral scratch database.
   - Run a timed restore drill and **measure** actual `RPO`/`RTO` empirically before making any SLA claim (do not claim `RPO <= 1 min` / `RTO <= 10 min` until measured on target hardware).
6. **Dependencies:** Requires external decision on managed PG 16 provider & backup storage bucket; shares PG configuration and off-host object store setup with `F-009` (`5D-E2B`); hard blocker for `F-003` (Migration #9 backup prerequisite) and `F-001`.
7. **Implementation Complexity:** `High` (requires external hosting/storage provisioning, WAL/PITR automation, and restore drill instrumentation).
8. **Testing Strategy:** Execute end-to-end backup, WAL segment shipping, off-host fetch, checksum verification, and point-in-time restore into an isolated PG 16 instance; record exact elapsed restore time and row-count/hash parity.
9. **Rollback Strategy:** Non-destructive infrastructure rollout; if backup/WAL pipeline fails validation, production remains on `STATE_STORE_BACKEND=json` (`F-001` locked) with zero live data impact.
10. **Objective Acceptance Criteria:**
    - Production runtime has zero dependency on `embedded-postgres` (`devDependencies` only).
    - `archive_mode = on` and off-host backup replication verified active with `0` failed archive runs.
    - Signed restore drill artifact confirms off-host dump + WAL PITR restore passes integrity checks with empirically measured duration.

---

### 3.8 `F-009` — PostgreSQL TLS, At-Rest Encryption, Verification File Leak & `EegRawArtifact` Object Storage (`WS-6` / `5D-E2B` & `5D-E2F`)

1. **Root Cause:** Local PG cluster config disables SSL and uses plaintext `password` auth in `pg_hba.conf`; private credential documents are written unencrypted to local disk before DB transactions complete; and `EegRawArtifact` (`schema.prisma:1214-1239`) has no implemented object-storage SDK, KMS envelope encryption, or service driver.
2. **Affected Files & Functions:**
   - [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L108) (`#ssl = off`) & [pg_hba.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/pg_hba.conf#L113-L122) (`password` auth method on `local`, `127.0.0.1/32`, `::1/128` — no `hostssl` or `scram-sha-256`).
   - [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100) (`PRIVATE_VERIFICATION_DIR` = `storage/verification_docs`, `fs.writeFileSync` unencrypted, no `chmod`, `createCipher` absent across `server/src/`).
   - [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L126-L250) (`validateAndSaveVerificationFile` called at `L127` *before* `prisma.$transaction` at `L142` with no rollback `fs.unlink` cleanup — overlaps `F-021`).
   - [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1239) (`EegRawArtifact` with `storageProvider`, `encryptionAlgorithm @default("AES-256-GCM")`, `kmsKeyVersion`), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L18-L53) (no S3/KMS/SSL vars), and [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L21-L31) (zero `@aws-sdk/*` or MinIO SDKs).
3. **Actual Observed Behavior:**
   - PG accepts unencrypted TCP connections and uses `password` auth method.
   - Sensitive clinician license/ID uploads sit unencrypted on local `D:\Antigravity\Neurolink_V1.1\server\storage\verification_docs\`, and failed transactions (`ALREADY_VERIFIED` or DB errors) leave orphan credential files behind.
   - `EegRawArtifact` has zero code references across `server/src/`.
4. **Potential Impact:** Credential/PII exposure in transit or on disk, orphan sensitive files on failed verification requests, and inability to store/purge raw EEG binaries (`EDF+`/`BDF+`/`CSV`) securely with `AES-256-GCM` & `legalHold` controls.
5. **Required Remediation (Split Across 2 Sub-Phases — Proposed Design):**
   - **Stage A (`5D-E2B` — PG Transport & Auth Hardening, P0 Cutover Blocker):**
     - Enable `ssl = on` with valid CA/server certificates in target PG 16; enforce `hostssl` and `scram-sha-256` in `pg_hba.conf`; require `sslmode=require|verify-full` in production `DATABASE_URL` (enforced by `F-001` gate).
     - Encrypt off-host backups at rest (SSE-KMS / client-side encryption).
   - **Stage B (`5D-E2F` — Verification File Hygiene & `EegRawArtifact` Driver, P1/Pre-Artifact Activation):**
     - Refactor `verification.service.ts:126-153` to validate `ALREADY_VERIFIED` inside pre-write guard/tx *before* persisting files, wrap `prisma.$transaction` in `try/catch` to `fs.unlink` newly written files on error, and encrypt stored verification artifacts (`AES-256-GCM` envelope or private SSE-encrypted bucket) with restricted permissions.
     - Implement an `IEegArtifactStorageDriver` supporting `S3_COMPATIBLE` (AWS SDK v3 `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`, compatible with S3/R2/MinIO) with server-side/envelope `AES-256-GCM`, SHA-256 verification, `kmsKeyVersion` tracking, and `legalHold`/`purgedAt` enforcement.
     - Until external S3/R2/MinIO credentials are provisioned, fail closed on `S3_COMPATIBLE` upload attempts (`ARTIFACT_STORAGE_NOT_CONFIGURED`) rather than falling back to unencrypted public `/uploads`.
6. **Dependencies:** Stage A pairs with `F-008` in `5D-E2B` and blocks `F-001`; Stage B (`5D-E2F`) depends on external S3/R2/MinIO & KMS decision and must be careful with `server/package.json` & `env.ts` edits (`WS-7`/`WS-1` coordination).
7. **Implementation Complexity:** `High` (TLS/SCRAM infrastructure + crypto envelope + S3 SDK integration + transactional file cleanup).
8. **Testing Strategy:** Stage A: TLS handshake + non-SSL rejection + `scram-sha-256` verification against PG 16. Stage B: Unit tests mocking `$transaction` failure to confirm zero orphan verification files remain on disk; MinIO/local S3 integration tests for encrypted upload, checksum mismatch rejection, presigned download, and `legalHold` purge block.
9. **Rollback Strategy:** Stage A: non-destructive PG config/credential rollover prior to cutover. Stage B: feature-flag `EegRawArtifact` uploads off (`ARTIFACT_STORAGE_NOT_CONFIGURED`) while keeping `verification.service.ts` cleanup active.
10. **Objective Acceptance Criteria:**
    - Non-TLS PG connections are rejected in production; `pg_hba.conf` uses `scram-sha-256` + `hostssl`.
    - Failed `submitVerificationRequest` calls leave `0` newly created files in `storage/verification_docs/`.
    - `EegRawArtifact` uploads compute SHA-256, record `encryptionAlgorithm` + `kmsKeyVersion`, and fail closed if object-storage configuration is absent.

---

### 3.9 `F-010` — De-identification Attestation Gap (`deidentifiedAttested = false` & Fail-Open `@default(true)`) (`WS-2` / `5D-E2D`)

1. **Root Cause:** Asymmetric defaults and dropped plumbing between QEEG save services, repository DTOs, and Prisma schema: `NeuralTrainingSample.deidentifiedConfirmed` defaults to `@default(true)` in DB (fail-open), while `EegDataset.deidentifiedAttested` defaults to `@default(false)` and is never populated by `PrismaEegDatasetRepository.createWithTransaction` or `qeeg-save.service.ts`.
2. **Affected Files & Functions:**
   - [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868) (`NeuralTrainingSample.deidentifiedConfirmed Boolean @default(true)`) & [`L1117-L1119`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1117-L1119) (`EegDataset.deidentifiedAttested`, `deidentifiedAttestedAt`, `deidentificationVerified`).
   - [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L257-L276) (`createWithTransaction`).
   - [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) (`CreateEegDatasetRepoInput`).
   - [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L37-L203) (`saveQeegAnalysisToPlatform`, `prepareDatasetInput`, `createDatasetInTx`).
   - [neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L51-L53) & [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L400).
   - [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L316-L319) (checks `candidate.deidentifiedConfirmed !== true`, not `EegDataset.deidentifiedAttested`).
   - [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L1228-L1247) (Phase 5B import omits `deidentifiedAttested`).
3. **Actual Observed Behavior:**
   - Even when a user checks the de-identification checkbox in UI (`QeegStudioPanel.tsx`, `PatientEegSummaryView.tsx`) and `saveQeegAnalysisToPlatform` validates `deidentifiedConfirmed === true`, the resulting `EegDataset` row in PG persists `deidentifiedAttested = false` and `deidentifiedAttestedAt = null`.
   - Conversely, any direct Prisma insert into `NeuralTrainingSample` omitting `deidentifiedConfirmed` silently writes `true` (fail-open).
4. **Potential Impact:** False audit state on `EegDataset` (`deidentifiedAttested = false` despite user attestation), potential training-eligibility bypass on direct `NeuralTrainingSample` inserts, and risk of weakening Phase 5D-C2.1 strict fail-closed training rules if not handled carefully.
5. **Required Remediation (Proposed Design — Preserving Phase 5D-C2.1):**
   - Add a Prisma migration changing `NeuralTrainingSample.deidentifiedConfirmed` DB default from `true` to `false` (`ALTER TABLE "NeuralTrainingSample" ALTER COLUMN "deidentifiedConfirmed" SET DEFAULT false`).
   - Extend `CreateEegDatasetRepoInput` (and `POST /api/eeg-datasets` schema if dataset creation allows attestation) with `deidentifiedAttested?: boolean` (default `false` fail-closed) and `deidentifiedAttestedAt?: Date | null`; update `PrismaEegDatasetRepository.createWithTransaction` to persist both explicitly when validated.
   - Update `qeeg-save.service.ts` (`prepareDatasetInput` / `createDatasetInTx`) to pass `deidentifiedAttested: true` and `deidentifiedAttestedAt: now` when `deidentifiedConfirmed === true` was attested.
   - **Preserve Phase 5D-C2.1 Fail-Closed Policy:** Update `training-eligibility.policy.ts` (`resolveTrainingConsentContext` / `evaluateTrainingEligibility`) so that when a `NeuralTrainingSample` links to an `EegDataset` (`datasetId !== null`), **both** `candidate.deidentifiedConfirmed === true` **and** `dataset.deidentifiedAttested === true` are required (`DEIDENTIFICATION_NOT_CONFIRMED` otherwise). Keep `json-migration.lib.ts` non-backfilling `deidentifiedAttested = false` for legacy unattested JSON records (never auto-attest legacy rows without explicit audit evidence).
6. **Dependencies:** Co-located in `5D-E2D` (`WS-2`) with `F-002`; schema edit coordinates with `5D-E2C`; blocks `F-001` (`5D-E2G`).
7. **Implementation Complexity:** `Medium` (1-column `ALTER DEFAULT` migration + repo/service DTO plumbing + policy cross-check).
8. **Testing Strategy:** Unit tests for `training-eligibility.policy.ts` (blocking when `deidentifiedConfirmed=true` but `dataset.deidentifiedAttested=false`, and when `deidentifiedConfirmed=false`); isolated PG test verifying direct `prisma.neuralTrainingSample.create` without `deidentifiedConfirmed` persists `false` and fails eligibility; `qeeg-save.service` integration test verifying `deidentifiedAttested=true` + timestamp.
9. **Rollback Strategy:** Reversible `ALTER COLUMN ... SET DEFAULT true` if emergency compatibility were ever needed (not recommended), while DTO fields are additive and backward-compatible.
10. **Objective Acceptance Criteria:**
    - `NeuralTrainingSample.deidentifiedConfirmed` schema and DB column default to `false`.
    - `saveQeegAnalysisToPlatform` with `deidentifiedConfirmed: true` persists `EegDataset.deidentifiedAttested = true` and non-null `deidentifiedAttestedAt`.
    - `evaluateTrainingEligibility` rejects (`DEIDENTIFICATION_NOT_CONFIRMED`) if either `NeuralTrainingSample.deidentifiedConfirmed !== true` or linked `EegDataset.deidentifiedAttested !== true`.

---

### 3.10 `F-011` — Missing Backend/DB CI Quality Gates & Production Deployment Packaging (`WS-7` / `5D-E2A` & `5D-E2G`)

1. **Root Cause:** Repository CI/CD covers only Android APK builds and static GitHub Pages client deployment (`VITE_STATIC_HOST='true'`), with no automated server/client/migration verification on PRs and no containerized/reverse-proxy production packaging.
2. **Affected Files & Functions:**
   - [`.github/workflows/`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows) (`build-android-apk.yml`, `deploy-pages.yml` only).
   - [package.json](file:///D:/Antigravity/Neurolink_V1.1/package.json#L19-L25) (`build`, `test`, `typecheck`), [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L9-L16) (`build`, `typecheck`, `test`, `db:deploy`, `db:generate`), [client/package.json](file:///D:/Antigravity/Neurolink_V1.1/client/package.json#L8-L10) (`build`, `typecheck`), [server/vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts) (requires `PHASE5C_ISOLATED_DATABASE_URL`; note `test:isolated` is NOT an npm script today).
   - [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L65-L127) (`trust proxy`, CORS, `/api/health` returning static `{ status: 'ok' }`), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L12-L47), [client/vite.config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/vite.config.ts#L53-L57) (dev proxy only).
   - [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L603-L604) & [share_public.bat](file:///D:/Antigravity/Neurolink_V1.1/share_public.bat) (dev-mode launchers only).
3. **Actual Observed Behavior:** Zero CI jobs execute `npm run typecheck`, `npm run build`, `npm test` (`vitest run`), `pytest`, or `prisma migrate deploy`. Zero `Dockerfile*`, `docker-compose*.yml`, `nginx*`, or `Caddyfile*` files exist.
4. **Potential Impact:** Type errors, broken Prisma migrations, failing tests, or regressions in consent/ledger invariants can merge silently; production lacks reproducible runtime images, TLS reverse-proxy routing (`/api`, `/ws/hardware`), and health probing.
5. **Required Remediation (Staged Lean Plan — Avoid Over-Engineering — Proposed Design):**
   - **Stage 1 (`5D-E2A` — CI Quality Gates Foundation, P0 Blocker):**
     - Add a single clean GitHub Actions PR/push workflow (e.g., `.github/workflows/ci-quality-gates.yml`) running on `pull_request` and `push` to `main`:
       1. `npm ci` + `npm run db:generate -w server`.
       2. `npm run typecheck` (covers server + client via root script) and `npm run build -w server` + `npm run build -w client`.
       3. `npm test -w server` (`vitest run`) + client unit tests (when added in `5D-E2E`) + `pytest` for `qeeg_service/` (if Python dependencies/tests exist).
       4. Ephemeral PostgreSQL 16 service container running `npm run db:deploy -w server` (`prisma migrate deploy`) + isolated PG Vitest suite (`npx vitest run --config server/vitest.isolated.config.ts` with `PHASE5C_ISOLATED_DATABASE_URL`, or add `"test:isolated"` script in `server/package.json`).
   - **Stage 2 (`5D-E2G` — Production Packaging & Runtime Readiness, P1/Cutover):**
     - Add minimal, auditable deployment packaging: multi-stage `Dockerfile` for `server` + static `client` build (or separate `server` + `Caddy`/`nginx` reverse proxy forwarding `/api` and `/ws/hardware` with TLS, preserving `app.set('trust proxy', 1)` in `NODE_ENV=production`) and a `docker-compose.prod.yml` template (using externalized env secrets, never hardcoded passwords).
     - Do NOT add Kubernetes/Helm/service-mesh complexity unless explicitly required.
     - Pair with `F-018` recommendation (DB-probing `/api/health` / `/api/ready` and awaited `server.close()` before `prisma.$disconnect()`) so container healthchecks accurately reflect PG state.
6. **Dependencies:** Stage 1 (`5D-E2A`) has zero upstream blockers and runs **first** so every subsequent sub-phase (`5D-E2B`..`5D-E2G`) is automatically gated by CI; Stage 2 (`5D-E2G`) depends on hosting/domain/TLS decisions and final code freezes.
7. **Implementation Complexity:** Stage 1: `Low` (`GitHub Actions YAML` using real scripts); Stage 2: `Medium` (Docker + reverse proxy + health probe integration).
8. **Testing Strategy:** Stage 1 verified directly via workflow run on GitHub Actions (or `act` / local equivalent command sequence exiting `0` with `0` skipped tests) against a real PG 16 instance. Stage 2 verified via `docker compose build` + container boot + `/api/health` and `/ws/hardware` smoke check.
9. **Rollback Strategy:** Adding `.github/workflows/ci-quality-gates.yml` and packaging files does not alter runtime behavior of existing local launchers (`start_unified_server.py`); reverting commits removes CI/container files cleanly.
10. **Objective Acceptance Criteria:**
    - Every PR / push to `main` executes `typecheck`, `build`, `vitest run`, and `prisma migrate deploy` + isolated PG tests against PG 16 with `0` skipped tests.
    - Reproducible production container + reverse-proxy configuration builds cleanly, terminates TLS or sits cleanly behind `trust proxy = 1`, and fails container healthchecks when PostgreSQL is unreachable.
