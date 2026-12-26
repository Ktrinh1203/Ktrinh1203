# Phase 5D-E2A.2 Pre-Commit Audit & Staging Plan

> **Phase:** `5D-E2A.2` (Stage 1 Pre-Commit Audit — Strictly Read-Only on Git)  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Stage 1 Status:** **`AWAITING EXPLICIT APPROVAL — NO STAGING/COMMIT/PUSH EXECUTED`**  
> **Option A Warning:** **`BLOCKED`** — Attempting to stage and push only [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml), [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts), and [server/tests/fixtures/phase5b/](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/) (Option A) is **guaranteed to fail** in remote GitHub Actions due to missing untracked/modified transitive dependencies on `main` (`99b3859`).

---

## 1. Executive Summary & Gate Readiness

This audit inventories all `206` dirty entries (`52 M`, `154 ??`) in `D:\Antigravity\Neurolink_V1.1`, traces transitive build and test dependencies against [.github/workflows/ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml), verifies that synthetic Phase 5B test fixtures contain zero private runtime data, audits workflow security hardening, and defines a clean **Option B** 2-commit staging plan for user approval before any `git add` / `git commit` / `git push` occurs.

| Dimension | Finding | Status |
| --- | --- | --- |
| **Git Mutation Guard (Stage 1)** | `0` staging, commit, push, checkout, reset, or stash actions run; `git diff --cached --name-only` is empty | **VERIFIED CLEAN** |
| **Option A (E2A + E2A.1 Files Only)** | Missing `server/prisma/schema.prisma` (`M`), `9`th migration (`??`), `4` `server/scripts/*` (`??`), `11` `server/src/*` (`??`), `28` `server/src/*` (`M`), `1` `vitest.isolated.config.ts` (`??`), and `9` other `server/tests/*` (`??`) | **`BLOCKED` (Guaranteed CI Failure)** |
| **Option B (2-Commit Plan)** | Commit 1 establishes the Phase 1–5D backend/schema/test baseline; Commit 2 layers the E2A/E2A.1 CI workflow + fixture-isolated migration test cleanly on top | **RECOMMENDED (Awaiting Approval)** |
| **Runtime Secrets & State Exclusion** | `.env`, `server/.env`, `server/storage/*`, and `server/data/*` all confirmed gitignored (`0` tracked) | **VERIFIED SAFE** |
| **Remote Verification Tooling** | `gh` CLI is not installed locally (`gh_not_found`); Stage 3 observation requires `gh` setup, user-shared run URL/logs, or browser inspection | **ACTION / CHOICE REQUIRED** |

---

## 2. Git Baseline & Environment Verification

All baseline checks were executed read-only against `D:\Antigravity\Neurolink_V1.1` with PostgreSQL stopped.

| Baseline Check | Observed Result | Notes |
| --- | --- | --- |
| Active branch (`git branch --show-current`) | `main` | Local working branch |
| `HEAD` commit (`git rev-parse --short HEAD`) | `99b3859` | `perf(mobile): lazy-mount qEEG waveform with SVG fallback, suppress cold 401, and hide admin wallet` |
| Staged index (`git diff --cached --name-only`) | `<EMPTY>` (`0` files) | Zero files staged |
| Remote `origin` (`git remote -v`, creds redacted) | `https://github.com/Ktrinh1203/Ktrinh1203.git` | Fetch & push URLs match; no embedded credentials present |
| Total `git status --short --untracked-files=all` | `206` entries | `52 M` (modified tracked) + `154 ??` (untracked) |
| GitHub CLI (`gh`) | `gh_not_found` | Not available on `PATH` |
| Local PostgreSQL (`PG_PROC`, `POSTMASTER_PID`, `TCP_5432`) | `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False` | Confirmed completely stopped |

---

## 3. Categorized Inventory of All 206 `git status` Entries

### 3.1 Modified Tracked Files (`52 M`)

#### A. `server/src/*` (`28 M` — Phase 1–5D Backend & Security Work)

Inspection of `git diff` confirms all `28` modified backend files belong to Phase 1–5D security, qEEG/EEG integrity, and Phase 5C/5D state-store/referential-integrity work (`0` unrelated backend edits):

| File | Diff Stat (`+`/`-`) | Classification & Verified Scope |
| --- | --- | --- |
| [server/src/app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts) | `+30 / -14` | Phase 1–5C: imports `runWithCorrelationId` from `??` `shadow-verifier.ts`, adds `ingestLimiter` & `staticLimiter`, tightens CSP/CORS |
| [server/src/config/env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) | `+28 / -2` | Phase 5C: imports `resolveStateStoreConfig` & `StateStoreBackend` from `??` `state-store.config.ts` |
| [server/src/index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts) | `+40 / -24` | Phase 5C: imports `validateStateStoreStartup` & `getStateStoreConfig` from `??` `state-store/*` |
| [server/src/middleware/csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts) | `+45 / -25` | Phase 1 P0 security: hardened `isAllowedOriginHost`, `safeEqual`, production origin checks (tested by `??` `phase1_p0_security.test.ts`) |
| [server/src/middleware/rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts) | `+12 / -0` | Phase 1–3 security: exports `ingestLimiter`, `staticLimiter`, `qeegComputeLimiter`, `webhookLimiter` |
| [server/src/modules/communities/communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts) | `+38 / -240` | Phase 5C: delegates to `??` `getCommunityRepository()` & `community.repository.ts` |
| [server/src/modules/consultations/consultations.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.routes.ts) | `+5 / -4` | Phase 1/5D: `financialLimiter` & hardened ticket routing |
| [server/src/modules/consultations/consultations.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts) | `+3 / -2` | Phase 5D-C1: imports `datasetIdSchema` from `??` `eeg-dataset.repository.ts` |
| [server/src/modules/consultations/consultations.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts) | `+37 / -5` | Phase 5D-C1: calls `assertAuthorizedDatasetReference` (tested by `??` `phase5d_referential_integrity.test.ts`) |
| [server/src/modules/contributions/contributions.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/contributions/contributions.service.ts) | `+1 / -1` | Phase 1–2 security: restricts `listPublicContributions()` to `status: 'APPROVED'` |
| [server/src/modules/databank/databank.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.routes.ts) | `+2 / -1` | Phase 1–2 security: applies `financialLimiter` to purchase endpoint |
| [server/src/modules/databank/databank.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.schemas.ts) | `+2 / -1` | Phase 5D-C1: imports `datasetIdSchema` from `??` `eeg-dataset.repository.ts` |
| [server/src/modules/databank/databank.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts) | `+42 / -15` | Phase 5D-C1: imports `assertDatasetOwnershipForListing` & `??` `state-store.registry.ts` |
| [server/src/modules/eeg/eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | `+230 / -336` | Phase 5C/5D-C1: repository abstraction (`??` `state-store/*`), `assertAuthorizedDatasetReference`, `preparePersonalDatasetCreateInput` |
| [server/src/modules/moderation/moderation.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.routes.ts) | `+13 / -1` | Phase 1–2 security: disables legacy verification override in production (`410`) and forwards audit metadata |
| [server/src/modules/neural-db/neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts) | `+22 / -5` | Phase 5D-C2.1: updated neural DB stats/eligibility route handling |
| [server/src/modules/neural-db/neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts) | `+5 / -1` | Phase 5D-C1: imports `datasetIdSchema` from `??` `eeg-dataset.repository.ts` |
| [server/src/modules/neural-db/neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | `+330 / -67` | Phase 5D-C1/C2.1: imports `??` `state-store/*` & `??` `training-eligibility.policy.ts` |
| [server/src/modules/payments/payments.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.routes.ts) | `+2 / -2` | Phase 1–2 security: adds `webhookLimiter` to bank-transfer webhook |
| [server/src/modules/payments/payments.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.service.ts) | `+5 / -2` | Phase 1–2 security: restricts production sandbox topup to `ADMIN` |
| [server/src/modules/qeeg/qeeg-dsp.engine.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts) | `+135 / -10` | Phase 3 qEEG integrity: `TS_ENGINE_SOURCE`, `TS_FEATURE_SCHEMA_VERSION`, DSP hardening (tested by `??` `phase3_eeg_integrity_and_consent.test.ts`) |
| [server/src/modules/qeeg/qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts) | `+55 / -89` | Phase 3 & 5D-C1: imports `qeegComputeLimiter` and `??` `qeeg-save.service.ts` |
| [server/src/modules/realtime/realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts) | `+2 / -2` | Phase 1 P0 security: restricts `/security-status` to `requireAdmin` |
| [server/src/modules/rewards/rewards.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/rewards.routes.ts) | `+3 / -2` | Phase 1–2 security: applies `financialLimiter` to `/redeem` & `/claim-onboarding-grant` |
| [server/src/modules/rewards/rewards.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/rewards.service.ts) | `+66 / -21` | Phase 1–2 security: enforces `ALLOWED_REDEMPTION_TRANSITIONS`, blocks self-approval, atomic conditional update |
| [server/src/modules/search/search.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/search/search.service.ts) | `+14 / -2` | Phase 1–2 security: restricts professional search to `VERIFIED` profiles with explicit field `select` |
| [server/src/modules/users/professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts) | `+87 / -19` | Phase 1–2 security: transactional legacy override audit trail via `VerificationRequest` |
| [server/src/modules/verification/verification.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.routes.ts) | `+3 / -1` | Phase 1–2 security: environment-gated `simulateOcrFailure` guard |

#### B. `server/prisma/schema.prisma` (`1 M`) & `server/tests/*` (`3 M`)

| File | Diff Stat (`+`/`-`) | Classification & Verified Scope |
| --- | --- | --- |
| [server/prisma/schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) | `+254 / -0` | Phase 5A/5D: defines `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, `CommunityMember`, and governance FK/eligibility fields |
| [server/tests/discovery_and_moderation.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/discovery_and_moderation.test.ts) | `+24 / -5` | Phase 1–2: aligned with verified-only search & approved contributions behavior |
| [server/tests/fintech_security_and_payments.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fintech_security_and_payments.test.ts) | `+2 / -2` | Phase 1–2: aligned with `ADMIN`-only sandbox topup & fintech hardening |
| [server/tests/unified_eeg_and_startup_pillars.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts) | `+47 / -36` | Phase 3/5D: aligned with EEG consent/referential integrity & qEEG save flow |

#### C. `client/src/*` (`15 M` — Frontend Phase 1–5D UI & ErrorBoundary Integration)

Total across `15` modified client files: `+759 / -136`. Note that `App.tsx`, `AppShell.tsx`, and `EEGHubPage.tsx` directly import `??` [ErrorBoundary.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/ErrorBoundary.tsx).

| File | Diff Stat (`+`/`-`) | Notes |
| --- | --- | --- |
| [client/src/App.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/App.tsx) | `+8 / -3` | Imports `??` `ErrorBoundary` and wraps top-level routes |
| [client/src/api/client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts) | `+27 / -6` | Enhanced `ApiError` extraction & friendly error mapping |
| [client/src/api/endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts) | `+7 / -1` | Updated `qeegApi` & `neuralDbApi` endpoints |
| [client/src/api/types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts) | `+22 / -1` | Extended `QeegAnalysisResult` & `NeuralTrainingSampleItem` DTOs |
| [client/src/components/layout/AppShell.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx) | `+9 / -3` | Imports `??` `ErrorBoundary` around page `<Outlet />` |
| [client/src/features/eeg/BrainWaveformViewer.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/BrainWaveformViewer.tsx) | `+72 / -13` | Waveform viewer hardening |
| [client/src/features/eeg/DataBankMarketplacePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/DataBankMarketplacePanel.tsx) | `+71 / -10` | DataBank listing/dataset ownership alignment |
| [client/src/features/eeg/NeuralDatabasePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/NeuralDatabasePanel.tsx) | `+124 / -25` | Neural DB governance & eligibility UI |
| [client/src/features/eeg/PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx) | `+81 / -0` | Layperson EEG summary view updates |
| [client/src/features/eeg/QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx) | `+128 / -22` | qEEG studio DSP/save integration |
| [client/src/features/realtime/useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts) | `+6 / -0` | Realtime event hook updates |
| [client/src/pages/AdminPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx) | `+166 / -43` | Admin panel security/verification/redemption updates |
| [client/src/pages/ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx) | `+29 / -10` | Consultation dataset linking updates |
| [client/src/pages/EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx) | `+4 / -1` | Imports `??` `ErrorBoundary` around EEG workspace tabs |
| [client/src/pages/ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx) | `+2 / -1` | Minor dashboard update |

#### D. Root & Non-Node Runtime Files (`5 M`)

| File | Diff Stat (`+`/`-`) | Classification & Verified Scope |
| --- | --- | --- |
| [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) | `+104 / -15` | qEEG CSV parser (`_parse_csv_eeg_detailed`) & endpoint updates; compiled by `qeeg-python-syntax` CI job |
| [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) | `+1 / -1` | Security hardening: reads `ingestSecret` from global context (outside CI scope) |
| [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) | `+17 / -1` | Security hardening: fail-closed production secret check & CORS restriction (outside CI scope) |
| [share_public.bat](file:///D:/Antigravity/Neurolink_V1.1/share_public.bat) | `+5 / -2` | Security hardening: removes hardcoded IP and adds public tunnel security warning (outside CI scope) |
| [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py) | `+22 / -13` | Security hardening: disables `--share` by default and redacts demo password from stdout (outside CI scope) |

---

### 3.2 Untracked Files (`154 ??`)

#### A. CI, Vitest Config, Migration, Scripts, Server Source, Tests, Fixtures & Client UI (`31 ??`)

| Group (Count) | Exact Paths |
| --- | --- |
| `.github/workflows/` (`1`) | [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) |
| `server/` Vitest Config (`1`) | [vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts) |
| `server/prisma/migrations/` (`1`) | [20261225183000_add_eeg_governance_and_communities/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql) |
| `server/scripts/` (`4`) | [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts), [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts), [migrate-json-to-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/migrate-json-to-pg.ts), [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) |
| `server/src/` (`11`) | [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts), [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts), [community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/community.repository.ts), [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts), [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts), [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts), [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts), [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts), [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts), [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts), [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts) |
| `server/tests/` (`10`) | [phase1_p0_security.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase1_p0_security.test.ts), [phase3_eeg_integrity_and_consent.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase3_eeg_integrity_and_consent.test.ts), [phase5a_schema_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5a_schema_migration.test.ts), [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts), [phase5c_postgres_isolated.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_postgres_isolated.spec.ts), [phase5c_repository_unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_repository_unit.test.ts), [phase5d_c1_postgres_integrity.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c1_postgres_integrity.spec.ts), [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts), [phase5d_c21_training_eligibility.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_training_eligibility.test.ts), [phase5d_referential_integrity.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_referential_integrity.test.ts) |
| `server/tests/fixtures/phase5b/` (`2`) | [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/communities.json), [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/eeg_datasets.json) |
| `client/src/` (`1`) | [ErrorBoundary.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/ErrorBoundary.tsx) |

#### B. Documentation, Paper Assets & Root Audit (`123 ??`)

| Group | Count | Summary |
| --- | --- | --- |
| `docs/PHASE5D_E2A*` (E2A & E2A.1 Reports) | `8` | [PHASE5D_E2A_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_IMPLEMENTATION_REPORT.md), [PHASE5D_E2A_CI_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_CI_VALIDATION.md), [PHASE5D_E2A_DATABASE_ISOLATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_DATABASE_ISOLATION_REPORT.md), [PHASE5D_E2A_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_ROLLBACK_PLAN.md), [PHASE5D_E2A1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_IMPLEMENTATION_REPORT.md), [PHASE5D_E2A1_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_TEST_VALIDATION.md), [PHASE5D_E2A1_DATABASE_ISOLATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_DATABASE_ISOLATION_REPORT.md), [PHASE5D_E2A1_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_ROLLBACK_PLAN.md) |
| Earlier `docs/` (excluding `PHASE5D_E2A*`) | `65` | `PHASE5D_*` (`46` earlier: A/B/C1/C2/C2.1/C2.2/C2.3/D/E1), `PHASE5C_*` (`4`), `PHASE5B_*` (`3`), `PHASE5A_*` (`2`), `PHASE4_*` (`4`), `PHASE3_*` (`1`), `EEG_*` (`2`), `NEUROLINK_WEB_SYSTEM_AUDIT.md` (`1`), `WEB_PHASE2_REPORT.md` (`1`), `WEB_REMEDIATION_REPORT.md` (`1`) — *(total `docs/` = `73`; note this new audit adds `1` more when written)* |
| `Paper/` | `49` | IEEE manuscript PDFs, LaTeX revisions, web/hardware figures (`Exclude`) |
| Root audit | `1` | `NEUROLINK_CURRENT_SYSTEM_AUDIT.md` (`Exclude`) |

**Count Reconciliation:** `52 M` (`28 + 3 + 1 + 15 + 5`) + `154 ??` (`1 + 1 + 1 + 4 + 11 + 10 + 2 + 1 + 73 + 49 + 1`) = **`206`** entries.

---

## 4. Critical Transitive Dependency Analysis (Option A vs. Option B)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
  A1["Option A: E2A + E2A.1 Files Only"] --> A2["schema-and-static (missing 9th migration & schema.prisma)"]
  A1 --> A3["backend-unit-and-integration (ERR_MODULE_NOT_FOUND: json-migration.lib.ts)"]
  A1 --> A4["postgres-isolated-tests (missing vitest.isolated.config.ts & 3 .spec.ts)"]
  A2 --> AF["RESULT: BLOCKED / GUARANTEED CI FAILURE"]
  A3 --> AF
  A4 --> AF
  B1["Option B Commit 1: Phase 1-5D Baseline"] --> B2["Option B Commit 2: E2A + E2A.1 CI & Fixtures"]
  B2 --> B3["All 4 CI Gates Have Complete Code, Schema & Fixtures"]
  B3 --> BP["RESULT: READY FOR REMOTE CI EXECUTION"]
```

### 4.1 Why Option A Fails Immediately on GitHub Actions

Committing only `.github/workflows/ci-quality-gates.yml`, `server/tests/phase5b_json_migration.test.ts`, and `server/tests/fixtures/phase5b/*` on top of `99b3859` leaves `HEAD` missing critical runtime and test dependencies:

1. **Missing Migration Scripts (`ERR_MODULE_NOT_FOUND`):** [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) directly imports `../scripts/lib/json-migration.lib.js` and executes child processes against `server/scripts/migrate-json-to-pg.ts`, `server/scripts/export-pg-to-json.ts`, and `server/scripts/reconcile-json-vs-pg.ts` — all `4` files are currently `??`.
2. **Missing Phase 5A Schema & 9th Migration:** `schema.prisma` (`M`) and `server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql` (`??`) are absent on `99b3859`, so `db:generate` and `db:deploy` would lack `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, and `CommunityMember`.
3. **Missing Isolated PG Suite Config & Specs:** `postgres-isolated-tests` executes `npx vitest run --config vitest.isolated.config.ts`, which fails immediately because `server/vitest.isolated.config.ts` (`??`) and all `3` `.spec.ts` files (`??`) are absent on `99b3859`.
4. **Cross-File `M server/src/*` -> `?? server/src/*` Dependencies:** Tracked modified files (`app.ts`, `env.ts`, `index.ts`, `communities.service.ts`, `consultations.schemas.ts`, `databank.schemas.ts`, `databank.service.ts`, `eeg-access.service.ts`, `neural-db.schemas.ts`, `neural-db.service.ts`, `qeeg.routes.ts`) directly import the `11` untracked `??` modules under `state-store/*`, `training-eligibility.policy.ts`, and `qeeg-save.service.ts`. All `28 M server/src/*` + `11 ?? server/src/*` + `1 M schema.prisma` + `1 ?? migration.sql` + `4 ?? server/scripts/*` + `3 M server/tests/*` + `9` other `?? server/tests/*` + `1 ?? vitest.isolated.config.ts` must ship together as a coherent Phase 1–5D baseline (**Option B Commit 1**).
5. **Client `ErrorBoundary.tsx` Coupling:** `M` [App.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/App.tsx), [AppShell.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx), and [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx) import `??` [ErrorBoundary.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/ErrorBoundary.tsx). On `99b3859`, `client` builds cleanly as-is if all `15 M client/src/*` + `1 ?? ErrorBoundary.tsx` are deferred together, OR if all `16` are included atomically — never commit `client/src/` partially without `ErrorBoundary.tsx`.

### 4.2 Existing Workflow Trigger Warning (`deploy-pages.yml` vs. `build-android-apk.yml`) & Branch Strategy

| Workflow File | Trigger | Impact of Direct Push to `main` vs. Feature Branch + PR |
| --- | --- | --- |
| [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml) | `on: push: branches: ['main']`, `workflow_dispatch` | **WARNING:** Any direct push to `main` automatically triggers **Deploy Client to GitHub Pages** (`npm run build -w client` + live Pages deployment). Pushing to a feature branch and opening a PR avoids deploying Pages until PR merge. |
| [build-android-apk.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/build-android-apk.yml) | `on: push: branches: ['main']` with `paths: ['mobile/**', '.github/workflows/build-android-apk.yml']` | Path-filtered to `mobile/**`; unaffected by server/client/CI commits. |
| [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) | `on: pull_request: branches: [main]`, `push: branches: [main]`, `workflow_dispatch` | Runs automatically on **both** PRs targeting `main` and direct pushes to `main`. |

> [!TIP]
> **Recommended Branch Strategy:** Create a dedicated feature branch (e.g., `ci/phase5d-e2a-quality-gates`) and open a Pull Request against `main` rather than pushing directly to `main`. This runs all `ci-quality-gates.yml` checks on `pull_request` **without** prematurely triggering `deploy-pages.yml` until you merge.

---

## 5. Synthetic-Only Fixture Verification (`0` Runtime Data Leakage)

Read-only set-intersection verification compared [server/tests/fixtures/phase5b/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/eeg_datasets.json) (`3` records) and [server/tests/fixtures/phase5b/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/communities.json) (`6` records) against gitignored local files under `server/storage/state/` **without printing any runtime JSON values**.

| Fixture File | Checked Fields | Set Overlap with Runtime State | Verification Notes |
| --- | --- | --- | --- |
| `eeg_datasets.json` (8 EEG fields) | `ownerId`, `patientCode`, `title`, `date`, `clinicalNote`, `consentedProfessionals[].userId`, `consentedProfessionals[].grantedAt`, `consentedProfessionals[].purpose` | **`0` / `0` / `0` / `0` / `0` / `0` / `0` / `0`** | Zero overlap across all 8 fields (and `accessHistory[].timestamp` = `0`, `accessHistory[].note` = `0`) |
| `eeg_datasets.json` (`accessHistory[].id`) | `accessHistory[].id` (`hist-syn-01`..`04`) | **`0`** | Distinct synthetic audit IDs |
| `communities.json` (4 community fields) | `code`, `name`, `description`, `leadInstitution` | **`0` / `0` / `0` / `0`** | All 6 names start with `Synthetic Fixture` (`RT_COM_ANY_NAME_SYNTHETIC: False`) |
| Intentional schema/seed references | `id` (`rec-01..03`, `comm-01..06`) & public [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts) demo handles (`hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan`) | Shared only with tracked `seed.ts` demo handles | Required so Prisma user foreign-key lookups resolve deterministically against `seed.ts` / test users; zero real patient/runtime data |

---

## 6. Explicit Exclusion Table (Never Stage or Commit)

| Path / Pattern | Exclusion Mechanism | Tracked in Git (`git ls-files`) | Reason |
| --- | --- | --- | --- |
| `.env` | `.gitignore:7` (`.env`) | `0` | Local environment secrets / DB credentials |
| `server/.env` | `.gitignore:7` (`.env`) | `0` | Local backend secrets / DB credentials |
| `server/storage/` & `server/storage/backups/` | `.gitignore:14-15` (`storage/`) | `0` | Runtime state, DB dumps, backups |
| `server/storage/state/*.json` | `.gitignore:15` (`storage/`) | `0` | Runtime JSON stores (`eeg_datasets.json`, `communities.json`) |
| `server/storage/verification_docs/*.pdf` | `.gitignore:15` (`storage/`) | `0` | Verification PDF uploads & test artifacts |
| `server/data/` | `.gitignore:20` (`data/`) | `0` | Runtime data directory |
| `Paper/` (`49 ??`) | Untracked (exclude from `git add`) | `0` | Academic manuscript PDFs/TeX/figures unrelated to CI |
| `NEUROLINK_CURRENT_SYSTEM_AUDIT.md` (`1 ??`) | Untracked (exclude from `git add`) | `0` | Standalone root audit report outside CI scope |
| `node_red/flows.json`, `node_red/settings.js`, `share_public.bat`, `start_unified_server.py` (`4 M`) | Modified tracked (exclude from Commit 1+2 unless requested) | `4` | Local gateway/launcher hardening outside GitHub Actions CI scope |

---

## 7. `.github/workflows/ci-quality-gates.yml` Security & Hardening Review

Direct inspection of [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) (`343` lines) confirms all supply-chain and database isolation controls are properly hardened:

| Security / Hardening Control | Observed Implementation | Verdict |
| --- | --- | --- |
| Token least privilege | `permissions: contents: read` at workflow root ([L10-11](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L10-L11)); no `write` scopes | **PASS** |
| Triggers | `pull_request: branches: [main]`, `push: branches: [main]`, `workflow_dispatch` ([L3-8](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L3-L8)) | **PASS** |
| Concurrency control | `group: ci-quality-gates-${{ github.ref }}`, `cancel-in-progress: true` ([L13-15](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L13-L15)) | **PASS** |
| DAG dependencies (`needs:`) | `backend-unit-and-integration` & `postgres-isolated-tests` require `schema-and-static`; `quality-gate-summary` requires all `4` jobs (`if: always()`, fail-closed exit `1` if any `!= "success"`) | **PASS** |
| Ephemeral PG teardown | Both PG jobs run `if: always()` cleanup (`pg_terminate_backend` + `DROP DATABASE` + `COUNT(*) = 0` assertion) | **PASS** |
| Loopback-only PG binding | Both `postgres:16` services bind strictly to `'127.0.0.1:5432:5432'` with ephemeral placeholder credentials (`0` repo secrets) | **PASS** |
| Expression injection prevention | `0` `${{ ... }}` expressions inside any `run:` script; `needs.*.result` passed via `env:` (`RES_*`) in `quality-gate-summary` ([L314-318](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L314-L318)) | **PASS** |

---

## 8. Exact Proposed Staging & Commit File List (Option B)

### 8.1 Commit 1 — Prerequisite Phase 1–5D Backend, Schema, Scripts & Test Baseline (`58` files, or `59` with `qeeg_service/app.py`)

| Group | Count | Exact Files |
| --- | --- | --- |
| `M server/prisma/schema.prisma` | `1` | [server/prisma/schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) |
| `?? server/prisma/migrations/` | `1` | [20261225183000_add_eeg_governance_and_communities/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql) |
| `?? server/scripts/` | `4` | `export-pg-to-json.ts`, `lib/json-migration.lib.ts`, `migrate-json-to-pg.ts`, `reconcile-json-vs-pg.ts` |
| `M server/src/*` | `28` | All `28` modified files listed in Section 3.1.A (`app.ts`, `config/env.ts`, `index.ts`, `middleware/{csrf,rateLimit}.ts`, `modules/{communities,consultations,contributions,databank,eeg,moderation,neural-db,payments,qeeg,realtime,rewards,search,users,verification}/*`) |
| `?? server/src/*` | `11` | `modules/neural-db/training-eligibility.policy.ts`, `modules/qeeg/qeeg-save.service.ts`, all `9` files in `modules/state-store/*` |
| `M server/tests/*` | `3` | `discovery_and_moderation.test.ts`, `fintech_security_and_payments.test.ts`, `unified_eeg_and_startup_pillars.test.ts` |
| `?? server/tests/*` (excl. `phase5b_json_migration.test.ts` & `fixtures/`) | `9` | `phase1_p0_security.test.ts`, `phase3_eeg_integrity_and_consent.test.ts`, `phase5a_schema_migration.test.ts`, `phase5c_postgres_isolated.spec.ts`, `phase5c_repository_unit.test.ts`, `phase5d_c1_postgres_integrity.spec.ts`, `phase5d_c21_postgres_eligibility.spec.ts`, `phase5d_c21_training_eligibility.test.ts`, `phase5d_referential_integrity.test.ts` |
| `?? server/vitest.isolated.config.ts` | `1` | [server/vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts) |
| `M qeeg_service/app.py` *(or defer)* | `1` | [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) *(optional; compiles cleanly under `qeeg-python-syntax` either way)* |

*(Note: `1 + 1 + 4 + 28 + 11 + 3 + 9 + 1 = 58` files excluding `qeeg_service/app.py`, or `59` including it.)*

### 8.2 Commit 2 — Scoped Phase 5D-E2A / E2A.1 CI Quality Gates & Synthetic Fixtures (`4` files)

| Group | Count | Exact Files |
| --- | --- | --- |
| `?? .github/workflows/` | `1` | [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) |
| `?? server/tests/phase5b_json_migration.test.ts` | `1` | [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) |
| `?? server/tests/fixtures/phase5b/` | `2` | [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/communities.json), [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/eeg_datasets.json) |

### 8.3 Optional Separate Decision Items (Not Required for CI Commit 1+2 Unless Approved)

| Decision Group | Files | Recommendation |
| --- | --- | --- |
| **Client UI + ErrorBoundary** | `15 M client/src/*` + `1 ?? client/src/components/ui/ErrorBoundary.tsx` (`16` total) | **All-or-nothing atomic unit:** either include in Commit 1 (recommended if shipping full web parity) or leave all `16` uncommitted for a separate PR. Never split `ErrorBoundary.tsx` from `App.tsx`/`AppShell.tsx`/`EEGHubPage.tsx`. |
| **Docs (`docs/`)** | `8` `PHASE5D_E2A*` (+ this audit) vs. `65` earlier `docs/*.md` | Include the `PHASE5D_E2A*` docs (or all `74` `docs/*.md`) in Commit 2 or a dedicated docs commit, or keep local-only. |
| **Python & Local Gateway Hardening** | `qeeg_service/app.py` (`1 M`), `node_red/*` (`2 M`), `share_public.bat` (`1 M`), `start_unified_server.py` (`1 M`) | `qeeg_service/app.py` can join Commit 1 or stay separate; `node_red/*`, `share_public.bat`, `start_unified_server.py` are best kept in a separate infra-hardening commit (or local). |

---

## 9. Remote Verification Tooling Notice (`gh_not_found`)

GitHub CLI (`gh`) is **not installed** in the local environment (`gh_not_found`). Once commits are pushed in Stage 2, Stage 3 verification of remote GitHub Actions runs (`schema-and-static`, `backend-unit-and-integration`, `postgres-isolated-tests`, `qeeg-python-syntax`, `quality-gate-summary`) can proceed via one of three paths:

1. **Install & Authenticate `gh` CLI:** e.g. `winget install GitHub.cli` + `gh auth login`, enabling automated `gh run watch` and `gh run view --log-failed`.
2. **User Shares Run URL / Job Logs:** You push or authorize push, open `https://github.com/Ktrinh1203/Ktrinh1203/actions`, and paste the run status/logs here for analysis.
3. **Browser Subagent Inspection:** If the repository or Actions page is accessible in an authenticated browser session, the browser subagent can inspect the Actions workflow run UI directly.

---

## 10. STOP & Request Explicit Approval Before Stage 2

> [!IMPORTANT]
> **Stage 1 Complete — No `git add`, `git commit`, or `git push` has been executed.** Please confirm your decisions on the 5 items below before Stage 2 runs:
>
> 1. **Commit Plan:** Approve **Option B** (Commit 1: Phase 1–5D backend/schema/scripts/tests baseline; Commit 2: E2A/E2A.1 `ci-quality-gates.yml` + `phase5b_json_migration.test.ts` + synthetic fixtures)?
> 2. **Branch & Push Target:** Create feature branch `ci/phase5d-e2a-quality-gates` + open PR against `main` *(avoids triggering `deploy-pages.yml` prematurely)*, OR commit/push directly to `main`?
> 3. **Client (`15 M + 1 ??`) & `qeeg_service/app.py` (`1 M`):** Include all `16` `client/src/` files and `qeeg_service/app.py` in Commit 1, or leave them out for a separate commit?
> 4. **Docs (`docs/`):** Include `PHASE5D_E2A*` docs (or all `docs/*.md`) in Commit 2 / a docs commit, or leave `docs/` uncommitted locally?
> 5. **Stage 3 Remote Observation:** Confirm whether you want to install/auth `gh`, share the GitHub Actions run URL/logs manually, or use browser inspection after push.
