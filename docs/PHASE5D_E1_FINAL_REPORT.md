# Phase 5D-E1 Remediation Design Final Report

> **PHASE 5D-E1 DECISION: `READY FOR REMEDIATION IMPLEMENTATION`**  
> **Critical Gate Notice:** This decision authorizes **starting the planned remediation sub-phases (`5D-E2A` through `5D-E2G`)** ONLY upon explicit user instruction. It is **NOT** readiness for PostgreSQL cutover (`STATE_STORE_BACKEND=postgres`), which remains **`NOT READY`** per [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md).

---

## 1. Decision Box & Status Rationale

| Allowed Phase 5D-E1 Gate Status | Meaning | Selected? |
| :--- | :--- | :---: |
| **`READY FOR REMEDIATION IMPLEMENTATION`** | **All P0 remediation designs (`F-001`–`F-011`), execution sequencing (`5D-E2A`–`5D-E2G`), binary acceptance criteria, and rollback plans are complete, evidence-grounded, and ready for user-approved implementation.** | **YES — SELECTED** |
| `READY WITH RESTRICTIONS` | Design incomplete in minor areas requiring remediation before coding starts. | No |
| `NOT READY` | Critical design or baseline ambiguity blocks remediation planning. | No |
| `BLOCKED` | Unresolvable external/data corruption impasse prevents remediation planning. | No |

### Why `READY FOR REMEDIATION IMPLEMENTATION` (While Cutover Remains `NOT READY`)

- **Remediation Design Is Complete & Bounded:** Every `CRITICAL` (`F-001`) and `HIGH` (`F-002`–`F-011`) blocker from [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) is mapped across 7 canonical workstreams (`WS-1`–`WS-7`) and 7 independently testable sub-phases (`5D-E2A`–`5D-E2G`) with objective Pass/Fail acceptance criteria (`AC-001-1`–`AC-011-5`) and fail-closed negative tests.
- **PostgreSQL Cutover Remains `NOT READY`:** On disk today, `F-001` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) remains intentionally active, `pbl4_web` remains at Migration #8 (`36` tables), and none of `5D-E2A`–`5D-E2G` have been executed.

---

## 2. Executive Baseline Summary (Verified Directly From Disk)

| Baseline Dimension | Verified State | Evidence / Verification Source |
| :--- | :--- | :--- |
| **Authoritative Transitional Store** | `STATE_STORE_BACKEND=json` default (`eeg_datasets.json`: 3 records; `communities.json`: 6 records) | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L28) |
| **PostgreSQL Runtime Status** | **STOPPED** (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`) | Live host process, PID, and port 5432 check |
| **`pbl4_web` Schema State** | `8` applied migrations, `36` tables (`35` models + `_prisma_migrations`); `0` Phase 5A tables | [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json) |
| **`pbl4_web_test` Schema State** | `9` applied migrations, `43` tables (`0` rows in `EegDataset` & `Community`) | [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md#L30) |
| **Migration #9 Index & Object Count** | `7` tables, `8` enums, **`24` indexes (`22` standard + `2` partial unique `WHERE`)**, `14` FKs, `8` `CHECK` constraints, `1` trigger (`trg_immutable_eeg_access_audit_log`); **`97` total indexes across 9 migrations** | Direct count of [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql) & all 9 migrations |
| **JSON State Integrity (`eeg_datasets.json`)** | `4,976` bytes — SHA-256: `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` (unchanged) | [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) |
| **JSON State Integrity (`communities.json`)** | `4,064` bytes — SHA-256: `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` (unchanged) | [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) |
| **Phase 5D-C2.3 Orphan Resolution** | `3` historical `NeuralTrainingSample` dataset orphans archived & nulled; `0` remaining against `rec-01..03` | [archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json) |
| **Phase 5D-D Cutover Gate** | **`NOT READY`** (`1 CRITICAL`, `10 HIGH`, `13 MEDIUM`, `4 LOW`, `2 INFORMATIONAL`) | [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md#L3) |

---

## 3. Epistemic Classification: Verified Facts vs. Assumptions vs. Proposed Designs

### 3.1 Verified Facts

1. **Production Lock & Shallow Guard (`F-001`, `F-004`):** [resolveStateStoreConfig](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` when `backend === 'postgres'` and `nodeEnv === 'production'`. `validateStateStoreStartup` (`L105-L137`) inspects only `pg_tables` against 6 `REQUIRED_PHASE5A_TABLES`, omitting `EegRawArtifact`, Mig #9 enums, partial unique indexes, `CHECK` constraints, and immutability triggers.
2. **Consent & De-identification Gaps (`F-002`, `F-010`):** [PrismaEegDatasetRepository.grantConsent](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L333-L395) hardcodes `scope: 'CLINICAL_REVIEW'`, `expiresAt: undefined`, and `v1.0-legacy-json`. `createWithTransaction` (`L257-L276`) never sets `deidentifiedAttested`, and [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868) sets `NeuralTrainingSample.deidentifiedConfirmed @default(true)`.
3. **Referential Integrity & Audit Cascade Risks (`F-005`, `F-006`):** `CreditWallet.user` and `CreditTransaction.wallet` use `onDelete: Cascade` while `trg_immutable_credit_transaction` blocks `DELETE` (`IMMUTABLE_LEDGER_VIOLATION`), and `actor`/`contribution`/`redemption` use `onDelete: SetNull`. `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` use `onDelete: Cascade`, and `professional.service.ts:74`, `moderation.service.ts:90`, and `posts.service.ts:223` invoke `.delete(...)` on ancestor rows.
4. **Client Silent Fallbacks (`F-007`):** `CommunitiesPage.tsx`, `EEGHubPage.tsx`, `ProfessionalDashboardPage.tsx`, `QeegStudioPanel.tsx`, and `RewardsPage.tsx` mask API errors/empty states with `FALLBACK_*` constants or numeric padding (`|| 2`, `?? 1`), while `PatientEegSummaryView.tsx` has zero `fetch` calls and defaults `deidentifiedConfirmed = false` yet hardcodes `RECOMMENDED_DOCTORS`. [ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx#L632-L660) demonstrates the existing `Spinner` / `Alert` / `EmptyState` pattern.
5. **Backup, Transport, Storage & CI/CD Gaps (`F-008`, `F-009`, `F-011`):** Runtime uses `embedded-postgres` (`devDependencies`), `#ssl = off`, `#wal_level = replica`, `#archive_mode = off`, local-only `D:\` dumps, plaintext local `verification_docs` written before `prisma.$transaction` with no cleanup (`verification.service.ts:127-250`), zero `EegRawArtifact` or S3 SDK usage, zero backend/DB CI workflows in `.github/workflows/`, and zero `Dockerfile*` or reverse-proxy configs. Existing npm scripts do NOT include `test:isolated`; isolated PG specs execute via `npx vitest run --config vitest.isolated.config.ts` ([vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts)).

### 3.2 Assumptions

1. **Managed/Dedicated PostgreSQL 16 Availability:** Remediation assumes an external or dedicated PostgreSQL 16 instance supporting TLS (`ssl = on`), `scram-sha-256`, and `archive_mode = on` will be provisioned prior to `5D-E2B` completion.
2. **S3-Compatible Object Store & KMS Availability:** `5D-E2F` assumes an S3-compatible bucket (AWS S3, Cloudflare R2, or MinIO) and envelope encryption key management choice will be confirmed prior to `5D-E2F` implementation.
3. **GitHub Actions Runner Capabilities:** `5D-E2A` assumes standard Linux GitHub-hosted runners (with Docker/PostgreSQL 16 service containers) are authorized for repository PRs.

### 3.3 Proposed Designs

1. **7 Sequenced Sub-Phases (`5D-E2A`–`5D-E2G`)** defined in [PHASE5D_E1_IMPLEMENTATION_ROADMAP.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_IMPLEMENTATION_ROADMAP.md), keeping `F-001` locked until `5D-E2G`.
2. **Objective Binary Acceptance Criteria (`AC-001-1`–`AC-011-5`) & Negative Fail-Closed Matrix** defined in [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md).

---

## 4. Recommended Implementation Sequence & External Decisions Required

### 4.1 Execution Sequence Summary

| Order | Sub-Phase | Workstream(s) | Findings | Gate Summary |
| :---: | :--- | :--- | :--- | :--- |
| **1** | `5D-E2A` | `WS-7` | `F-011` (Stage 1) | GitHub Actions CI (`typecheck`, `build`, `vitest run`, `prisma migrate deploy`, `vitest.isolated.config.ts`, `qeeg_service` smoke). |
| **2 (Parallel)** | `5D-E2B` | `WS-5`, `WS-6` (PG TLS) | `F-008`, `F-009` (PG TLS/SCRAM) | Dedicated PG 16, `ssl = on`, `scram-sha-256`, `archive_mode = on`, automated off-host backup + timed PITR drill. |
| **2 (Parallel)** | `5D-E2C` | `WS-3` | `F-005`, `F-006` | `ON DELETE RESTRICT` migrations + archival/soft-hide service paths preserving financial ledger & audit logs. |
| **2 (Parallel)** | `5D-E2E` | `WS-4` | `F-007` | Remove `FALLBACK_*` / fake KPI padding; add explicit loading/error/empty UI verified across 3 Playwright viewports. |
| **3** | `5D-E2D` | `WS-2` | `F-002`, `F-010` | Multi-scope `AI_TRAINING`/expiry consent + `deidentifiedAttested = true` + `NeuralTrainingSample.deidentifiedConfirmed @default(false)`. |
| **4** | `5D-E2F` | `WS-6` | `F-009` (At-Rest & `S3_COMPATIBLE`) | `EegRawArtifact` S3/AES-256-GCM driver + encrypted `verification_docs` + deterministic cleanup on tx failure. |
| **5** | `5D-E2G` | `WS-1`, `WS-3`, `WS-7` | `F-003`, `F-004`, `F-001`, `F-011` (Stage 2) | Mig #9 reconciliation, deep `validateStateStoreStartup`, controlled Phase 5D prod gate, Docker/reverse-proxy packaging. |

### 4.2 External Decisions Required Before `5D-E2B` & `5D-E2F`

| Decision Item | Required Before | Options to Confirm With User / Ops Team |
| :--- | :---: | :--- |
| **PostgreSQL 16 Production Hosting** | `5D-E2B` | Managed PG 16 (RDS / Supabase / Neon / Cloud SQL) vs. dedicated hardened PostgreSQL 16 host with WAL archiving. |
| **Off-Host Backup Target & Retention Policy** | `5D-E2B` | Target off-host bucket/region, retention schedule (e.g., 30d daily basebackups + continuous WAL), and alert sink. |
| **Object Storage Provider (`S3_COMPATIBLE`) & KMS** | `5D-E2F` | AWS S3 + KMS, Cloudflare R2 + envelope KMS, or self-hosted MinIO + managed master key rotation policy. |
| **Production Domain & TLS Termination Topology** | `5D-E2G` | Production hostname(s), TLS certificate provisioning (Caddy/Nginx/Cloudflare LB), and `CORS_ORIGINS` allowlist. |

---

## 5. Deliverable Index (All 6 Phase 5D-E1 Documents & Baseline Reference)

| # | Document | Part | Status | Link |
| :---: | :--- | :---: | :--- | :--- |
| **1** | Critical & High Findings Deep-Dive Analysis (`F-001`–`F-011`) | Part 1 of 2 | **Created** | [PHASE5D_E1_CRITICAL_HIGH_ANALYSIS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_CRITICAL_HIGH_ANALYSIS.md) |
| **2** | Consolidated Remediation Matrix (`F-001`–`F-011`) | Part 1 of 2 | **Created** | [PHASE5D_E1_REMEDIATION_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_REMEDIATION_MATRIX.md) |
| **3** | Dependency Graph & Execution Sequencing (`5D-E2A`–`5D-E2G`) | Part 1 of 2 | **Created** | [PHASE5D_E1_DEPENDENCY_GRAPH.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_DEPENDENCY_GRAPH.md) |
| **4** | Remediation Implementation Roadmap (`5D-E2A`–`5D-E2G`) | Part 2 of 2 | **Created** | [PHASE5D_E1_IMPLEMENTATION_ROADMAP.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_IMPLEMENTATION_ROADMAP.md) |
| **5** | Acceptance Criteria & Negative-Test Matrix (`AC-001`–`AC-011`) | Part 2 of 2 | **Created** | [PHASE5D_E1_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_ACCEPTANCE_CRITERIA.md) |
| **6** | Phase 5D-E1 Executive Final Report | Part 2 of 2 | **Created** | [PHASE5D_E1_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_FINAL_REPORT.md) |
| **Ref** | Phase 5D-D Risk Register (`F-001`–`F-030`) | Phase 5D-D | Verified Baseline | [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) |
| **Ref** | Phase 5D-D Cutover Strategy (Option 2 / 9 Steps) | Phase 5D-D | Verified Baseline | [PHASE5D_D_CUTOVER_STRATEGY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_CUTOVER_STRATEGY.md) |

---

## 6. Strict Read-Only & Safety Boundaries Attestation

1. **Zero Unauthorized Modifications:** No files were created, edited, or deleted in `server/`, `client/`, `mobile/`, `qeeg_service/`, `server/prisma/`, `server/storage/`, `.github/`, or any pre-existing documentation. Only the 3 new Phase 5D-E1 Part 2 planning documents were written under `D:\Antigravity\Neurolink_V1.1\docs\`.
2. **PostgreSQL Untouched:** PostgreSQL remained stopped throughout (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`); no migrations were created or applied, and `STATE_STORE_BACKEND` remains `json`.
3. **Safety Guards & ML Policy Preserved:** `F-001` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) and Phase 5D-C2.1 `training-eligibility.policy.ts` rules remain completely intact.
4. **Zero Secrets or PII Exposed:** No credentials, dev passwords, API keys, `DATABASE_URL` secrets, or patient PII were printed or logged.

---

## 7. Next Action / Stop Statement

**STOP — Awaiting Explicit User Authorization:** Phase 5D-E1 planning is complete. **Do NOT** execute `5D-E2A` or any subsequent remediation sub-phase until the user explicitly reviews and approves starting implementation (and confirms the external hosting/storage decisions for `5D-E2B` / `5D-E2F`).
