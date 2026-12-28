# Phase 5D-E2A.2 — Per-Commit File Manifests & Stage 2 Verification Ledger

**Status:** `AWAITING EXPLICIT APPROVAL FOR GIT MUTATIONS`
**Repository:** `D:\Antigravity\Neurolink_V1.1`
**Planned Branch:** `ci/phase5d-e2a-quality-gates`
**Git Mutation Guard:** NO `git add`, `git commit`, `git push`, `git checkout`, `git reset`, or `git stash` commands have been executed.
**Current Staged Index (`git diff --cached --name-only`):** Empty (`0` files staged).
**Tracked Sensitive Paths (`git ls-files` check):** `0`

---

## 1. Summary Table

| Scope / Commit | Breakdown | File Count | Status |
| :--- | :--- | ---: | :--- |
| **Commit 1** — Core Platform, Schema, Scripts, Tests, Client & qEEG | `58` server/prisma/scripts/tests + `16` `client/src` atomic unit + `1` `qeeg_service/app.py` | **75** | Planned (Unstaged) |
| **Commit 2** — CI Quality Gates & Phase 5B Migration Fixtures | `1` `.github/workflows/ci-quality-gates.yml` + `1` `server/tests/phase5b_json_migration.test.ts` + `2` `server/tests/fixtures/phase5b/*.json` | **4** | Planned (Unstaged) |
| **Commit 3** — Phase 5D-E2A / E2A.1 / E2A.2 Audit Docs | `8` E2A/E2A.1 reports + `1` `docs/PHASE5D_E2A2_PRECOMMIT_AUDIT.md` | **9** | Planned (Unstaged) |
| **Total Planned for Commits 1–3** | Sum of Commits 1 + 2 + 3 | **88** | Planned (`88` / `207`) |
| **Excluded Dirty Entries** | `Paper/` (`49`), `other docs/` (`65`), `node_red/*` (`2`), `NEUROLINK_CURRENT_SYSTEM_AUDIT.md` (`1`), `share_public.bat` (`1`), `start_unified_server.py` (`1`) | **119** | Excluded |
| **Total Working Tree Entries (`git status`)** | `88` planned + `119` excluded | **207** | Reconciled |

> **Note on this manifest file:** `docs/PHASE5D_E2A2_COMMIT_MANIFESTS.md` itself stays **OUT of Commit 3** (and out of all 3 commits) unless the user explicitly instructs to include it in Commit 3.

---

## 2. Client Compatibility, qEEG Service Diff & Secret Scan Summary

### 2.1 Client Compatibility (`16` `client/src` files = `COMPATIBLE`)

| Check Area | Status | Verification Detail |
| :--- | :---: | :--- |
| ErrorBoundary.tsx imports & mounts | `PASS` | ErrorBoundary imports Button and cn from ./index (verified in client/src/components/ui/index.tsx) and lucide-react; App.tsx, AppShell.tsx, and EEGHubPage.tsx import it with valid relative paths. |
| deidentifiedConfirmed (DataBank & qEEG Save) | `PASS` | DataBankMarketplacePanel enforces client-side checkbox gate without altering POST /api/databank payload (matches createDataBankListingSchema). QeegStudioPanel/PatientEegSummaryView default deidentifiedConfirmed=false and send it to POST /api/qeeg/save-to-platform where saveToPlatformSchema requires deidentifiedConfirmed===true. |
| grantConsent | `PASS` | eegDatasetsApi.grantConsent sends POST /api/eeg-datasets/:id/consent with { professionalUsernameOrId }, matching grantConsentSchema in eeg-access.routes.ts. |
| neural-db routes, schemaVersion & export headers | `PASS` | neuralDbApi.exportUrl passes format, clinicalCategory, split, schemaVersion to GET /api/neural-db/export; backend parses exportNeuralDbQuerySchema and sets X-NeuroLink-Eligibility-Policy, X-NeuroLink-Eligibility-Enforced, X-NeuroLink-Eligible-Count, X-NeuroLink-Excluded-Count, X-NeuroLink-Exclusion-Summary, X-NeuroLink-Mixed-Schemas, X-NeuroLink-Schemas. formatNeuralSample returns engineSource and featureSchemaVersion. |
| qeeg routes & DTO fields | `PASS` | QeegAnalysisResult engineSource, featureSchemaVersion, dataIntegrity, and channelMapping match both qeeg-dsp.engine.ts and qeeg.routes.ts (+ qeeg_service/app.py). saveToPlatformSchema accepts optional analysis.engineSource and analysis.featureSchemaVersion. |
| consultations, communities, auth, credit/payment, admin, realtime | `PASS` | ConsultationsPage restricts queue/all scopes to canAccessProfessionalMode (matching consultations.service.ts assertVerifiedProfessional). Wallet queryKey unified to ['my-wallet'] on GET /api/rewards/wallet. AdminPage error/retry handlers target existing adminApi and adminRewardsApi endpoints. api() adds 30s timeout -> REQUEST_TIMEOUT. |

### 2.2 qEEG Service Compatibility (`qeeg_service/app.py` = `SAFE_AND_COMPATIBLE`, `+104 / -15`)

- Defines PY_ENGINE_SOURCE='python_qeeg_service', PY_FEATURE_SCHEMA_VERSION='py_v1_6ch10_asym6_wpli6_glob8', and KNOWN_NON_CANONICAL_10_20.
- Enhances _parse_csv_eeg_detailed to track invalidTimestampCount, missingValueCount, physicalChannels, droppedChannels (filtering non-canonical/duplicate 10-20 channels instead of mis-mapping), and channelMapping.
- Adds engineSource, featureSchemaVersion, and channelMapping to POST /api/qeeg/analyze-case response; adds engineSource, featureSchemaVersion, dataIntegrity, and channelMapping to POST /api/qeeg/analyze-csv response.
- Zero secrets, zero breaking changes to existing fields, zero dependency on any excluded files.

### 2.3 Secret & PII Scan Summary (`36` pattern hits, `0` real secrets/PII = `PASS_ZERO_REAL_SECRETS`)

All 36 pattern matches across the 88 planned files were audited and confirmed to be synthetic test placeholders, local CI/throwaway database URI literals, demo account placeholders, or UI error message mappings. No raw secret values, passwords, or production credentials appear in the planned commits or this document.

| Commit | Pattern Kind | Classification | Hit Count |
| :---: | :--- | :--- | ---: |
| Commit 1 | `phone_vn_or_intl` | `DEMO_PLACEHOLDER_ACCOUNT_NO` | 1 |
| Commit 1 | `email` | `SYNTHETIC_OR_DEMO_EMAIL` | 2 |
| Commit 1 | `postgres_uri` | `SYNTHETIC_OR_LOCAL_PLACEHOLDER` | 8 |
| Commit 1 | `phone_vn_or_intl` | `SYNTHETIC_OR_PLACEHOLDER` | 2 |
| Commit 1 | `hardcoded_secret_assign` | `TEST_OR_DEV_PLACEHOLDER` | 9 |
| Commit 1 | `hardcoded_secret_assign` | `UI_ERROR_MESSAGE_MAP` | 1 |
| Commit 2 | `postgres_uri` | `SYNTHETIC_OR_LOCAL_PLACEHOLDER` | 13 |

---

## 3. Migration History, SQL Constraints, Foreign Keys, Indexes & Immutable Triggers

- **Migrations Applied (`_prisma_migrations`):** `9|9` (`9/9` chronological SQL migrations verified).
- **Tables & Primary Keys:** `43` public tables (`42` domain tables + `_prisma_migrations`); `42` domain PKs (`43` including `_prisma_migrations`).
- **Foreign Keys:** `78` (`78` static SQL count).
- **SQL CHECK Constraints:** `13` (`13` across migrations).
- **Indexes:** `97` explicit `CREATE [UNIQUE] INDEX` statements (`20` unique, `77` non-unique, `2` partial unique) / `140` total `pg_indexes` entries in isolated PostgreSQL, including partial unique indexes `uq_eeg_consent_active_broad_scope`, `uq_eeg_consent_active_grant`.
- **Immutable Audit/Ledger Triggers:** `2/2` (`trg_immutable_credit_transaction:CreditTransaction`, `trg_immutable_eeg_access_audit_log:EegAccessAuditLog`).
- **Phase 5A Governance & Community Tables Present:** `Community`, `CommunityMember`, `ConsentPolicyVersion`, `EegAccessAuditLog`, `EegConsentGrant`, `EegDataset`, `EegRawArtifact`.

### 3.1 Chronological Migration Ledger (9/9)

| # | Migration Directory | Bytes | PKs | FKs | Indexes (Unique / Partial) | CHECKs | Triggers | `migration.sql` SHA-256 (64-hex) |
| ---: | :--- | ---: | ---: | ---: | :---: | ---: | ---: | :--- |
| 1 | `20261024121859_init` | 13176 | 13 | 25 | 26 (6 / 0) | 0 | 0 | `fd046f1aca202a57df040e984ca883c51399c674f7448e89e2947af31dc666c6` |
| 2 | `20261024121944_add_check_constraints` | 348 | 0 | 0 | 0 (0 / 0) | 2 | 0 | `89cc35e920045de543bb785d3ca56bb53f30dcf4fc8111bc3ee4bff2ac7a987c` |
| 3 | `20261028074712_add_verification_system` | 4062 | 3 | 6 | 5 (0 / 0) | 0 | 0 | `f63b6758ef19c79646c5be25aa9878369d17babb6a84233a9c7b7045c88e15d1` |
| 4 | `20261031132027_add_contribution_and_rewards_module` | 8765 | 6 | 13 | 14 (2 / 0) | 0 | 0 | `cb2a4ef8009196a8be83cee7531b452a94ec696892db077fd6073a3b11fadb7b` |
| 5 | `20261117000000_unified_qeeg_neural_db_and_startup_pillars` | 9629 | 7 | 12 | 14 (1 / 0) | 0 | 0 | `30968034f43a6a0f6f98c4260c2bc04a5898d34286aef0f0287cd974af0338c8` |
| 6 | `20261118000000_add_user_cover_url` | 110 | 0 | 0 | 0 (0 / 0) | 0 | 0 | `a37390c723b07a9e3465fe10f625f92f318ed9ea16d477b1460def624ddeb1a5` |
| 7 | `20261118100000_fintech_ledger_and_payments` | 7744 | 2 | 3 | 7 (3 / 0) | 3 | 1 (`trg_immutable_credit_transaction`) | `b003d53f87c7b4bcc5ef2a25393f5cd1862d39da4145f9ab7fef3ba95c0809f4` |
| 8 | `20261119000000_hardware_devices_and_telemetry` | 5070 | 4 | 5 | 7 (1 / 0) | 0 | 0 | `0956a4419af95885b23c1b0bfba630888175610e8ceef13a6ca09606824f0469` |
| 9 | `20261225183000_add_eeg_governance_and_communities` | 14391 | 7 | 14 | 24 (7 / 2) | 8 | 1 (`trg_immutable_eeg_access_audit_log`) | `a12d406596d2cc2a840e926412fda808fc08f7f393fe8d1820b73f35c3b8f4d5` |

---

## 4. Local Validation Results & Isolation Proof

### 4.1 Build, Schema & Test Suite Execution

| Check / Gate | Exit Code | Result Summary |
| :--- | :---: | :--- |
| PostgreSQL Start (`pg_start`) | `0` | Started cleanly for isolated CI rehearsal |
| `npx prisma validate` | `0` | `server\prisma\schema.prisma` valid |
| `npx prisma generate` (`db_generate`) | `0` | Prisma client generated cleanly |
| Server Typecheck (`tsc --noEmit`) | `0` | Zero TypeScript errors |
| Server Build (`tsc -p tsconfig.build.json`) | `0` | Clean production build |
| Client Typecheck (`tsc -b`) | `0` | Zero TypeScript errors |
| Client Build (`vite build`) | `0` | Built cleanly (`800ms`) |
| Python Syntax (`py_compile` on `qeeg_service/app.py`) | `0` | Clean bytecode compile |
| `prisma migrate deploy` (isolated DB) | `0` | All 9 migrations applied cleanly |
| Vitest Isolated Postgres (`vitest.isolated.config.ts`) | `0` | **3 passed (3)**, **18 passed (18)** (`11.79s (tests 82%, import 15%, transform 3%)`) |
| Vitest Unit & Integration Suite | `0` | **17 passed (17)**, **134 passed (134)** (`107.60s (tests 86%, import 13%, transform 1%)`) |
| Negative Guard: `unset` DB URL | `1` | Failed closed (`rc=1`) as expected |
| Negative Guard: `pbl4_web` protected DB | `1` | Refused (`rc=1`) as expected |
| Negative Guard: `pbl4_web_test` protected DB | `1` | Refused (`rc=1`) as expected |
| PostgreSQL Stop (`pg_stop`) | `0` | Clean shutdown |

### 4.2 Database & Fixture State Invariance + Post-Run Cleanup

| Target / Metric | Before | After | Verdict |
| :--- | :--- | :--- | :--- |
| `pbl4_web` | migrations=`8`, public_tables=`36`, users=`7`, eeg_datasets=`None` | migrations=`8`, public_tables=`36`, users=`7`, eeg_datasets=`None` (extra: `7|4|109|64`) | Unchanged (`PASS`) |
| `pbl4_web_test` | migrations=`9`, public_tables=`43`, users=`1`, eeg_datasets=`0` | migrations=`9`, public_tables=`43`, users=`1`, eeg_datasets=`0` (extra: `1|0|0|0`) | Unchanged (`PASS`) |
| Throwaway CI DBs (`neurolink_ci_isolated_test`, `neurolink_ci_unit_test`) | Created transiently for isolated run | Remaining count = **`0`** | Dropped cleanly (`PASS`) |
| Post-Run Process & Socket State | — | `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False` | Stopped & clean (`PASS`) |
| JSON State & Phase 5B Fixture Hashes | Identical pre/post (`hashes_identical=True`) | Identical pre/post (`4/4` files) | Invariant (`PASS`) |

| State / Fixture File | Bytes | Pre/Post SHA-256 (64-hex) | Match |
| :--- | ---: | :--- | :---: |
| [server/storage/state/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | 4976 | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | `IDENTICAL` |
| [server/storage/state/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | 4064 | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | `IDENTICAL` |
| [server/tests/fixtures/phase5b/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/eeg_datasets.json) | 4637 | `3d4d5876cc9e8d1e4b3202e00ae160fd28dbc2b6cd8765c058913a79bd92d694` | `IDENTICAL` |
| [server/tests/fixtures/phase5b/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/communities.json) | 2983 | `4f4d3377733aa8436ee80e23b6dc4e2a2beeb456157d794bfc8afdb3e21978d5` | `IDENTICAL` |

---

## 5. Complete Per-Commit Manifests (88 Files Total)

### 5.1 Commit 1 Manifest (75 Files)

| # | `git_status` | File Path | Bytes | SHA-256 (64-hex) |
| ---: | :---: | :--- | ---: | :--- |
| 1 | `??` | [server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql) | 14391 | `a12d406596d2cc2a840e926412fda808fc08f7f393fe8d1820b73f35c3b8f4d5` |
| 2 | `M` | [server/prisma/schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) | 51284 | `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c` |
| 3 | `??` | [server/scripts/export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts) | 3219 | `be5a4c2a160f2257e0a3fa4f7ef3925a70438d50eca577b9c6399e5bef34e9ad` |
| 4 | `??` | [server/scripts/lib/json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts) | 81392 | `63346672f2e0b6f3ba9508ac152a20e9c9cf41503a6769a75ab5038c2afb69c9` |
| 5 | `??` | [server/scripts/migrate-json-to-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/migrate-json-to-pg.ts) | 4945 | `baab5d2752b762c01cc0a2f8164ca77b731481a298396a843482091e81814e89` |
| 6 | `??` | [server/scripts/reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) | 3380 | `b7501c6f89c827783a880f31b73732c11af5a4058e73b518dfba0b864d827445` |
| 7 | `M` | [server/src/app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts) | 7207 | `f979da6d1e777cc40b982252bb42a18f2d6ea1f5bcce8d20c1fad928f1f1f4ed` |
| 8 | `M` | [server/src/config/env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) | 4412 | `f956258469644e3758bba0f8285745cb5a1b2030ac8ee38650d2dc58c91d5814` |
| 9 | `M` | [server/src/index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts) | 1843 | `8d641868afb290e730357a663b425674c4e3759889a92f323732ff5fc592cbdd` |
| 10 | `M` | [server/src/middleware/csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts) | 4045 | `55bd787d4c801f4b5d72b5d02c42b392bc08a02ac8f42684d375863861b73f46` |
| 11 | `M` | [server/src/middleware/rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts) | 1700 | `7bc981abf9377772fa0da13a98f3704be2ad35438439b46ef2721d828ba5439a` |
| 12 | `M` | [server/src/modules/communities/communities.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.service.ts) | 3984 | `9d5d8a6759ded435deb87650c3a159bc52f2a61e82bfe5da82ec7c2a78bca724` |
| 13 | `M` | [server/src/modules/consultations/consultations.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.routes.ts) | 2214 | `0b1a13f0de820de3dd8f67e6f522613b441e8639ba438bb65c4668155eb805ec` |
| 14 | `M` | [server/src/modules/consultations/consultations.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts) | 1725 | `841f5feb766a89d748dc9a3cb74e1292ea6e8866bb3ed9680b4782b1f52a74ad` |
| 15 | `M` | [server/src/modules/consultations/consultations.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts) | 16285 | `20ff4c307fc39c51b1534a10dcf82342ee40c09ea09dd24abc35ebaa50f6768d` |
| 16 | `M` | [server/src/modules/contributions/contributions.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/contributions/contributions.service.ts) | 13511 | `a85ebdb4decc77015049eab2368e9db1cc3e7487cea51e34a7d329122aef4855` |
| 17 | `M` | [server/src/modules/databank/databank.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.routes.ts) | 1507 | `0de7c0a89fcde9f3ed5d549227620ef29cc44ddfa95d592604d13a23e4dbe550` |
| 18 | `M` | [server/src/modules/databank/databank.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.schemas.ts) | 1472 | `715dedb78b246e20b517c9018b8d47e6b5b63869debcaf4966ad6dfcace1a059` |
| 19 | `M` | [server/src/modules/databank/databank.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts) | 9530 | `142363e7d7035924cb0a8f76a0511e29d08d20358cc08da63d4c71a140bcf07d` |
| 20 | `M` | [server/src/modules/eeg/eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | 13984 | `7f5aa193e04900c58402540bfa65314dcfd0a65ee6c61afdced8d1d53533cf5c` |
| 21 | `M` | [server/src/modules/moderation/moderation.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.routes.ts) | 2373 | `7f3705a69d6ed08e0ea76a4b1a421b9f3e9a36bdf22f8d59104023148bb33093` |
| 22 | `M` | [server/src/modules/neural-db/neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts) | 2980 | `98768178ec824c6d4ce12fbf4ca66a2cc4678c0cc82a0ffed45480c9c3787c22` |
| 23 | `M` | [server/src/modules/neural-db/neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts) | 3157 | `30ec2b492325555907f8db4f30383fb266b71390b23be8279a173a5f5eb8ebd3` |
| 24 | `M` | [server/src/modules/neural-db/neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | 21456 | `eb261e6aec46814852511753c222f18c988a0578b0bc3b86342c6e9af4ef397a` |
| 25 | `??` | [server/src/modules/neural-db/training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) | 13556 | `42583ea78c93d2cf6018a41d894a48c55124b66f9a650d23e403385f76bffd14` |
| 26 | `M` | [server/src/modules/payments/payments.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.routes.ts) | 4764 | `e999216fa7ed834b3fe0b92f01996330408f211f30a818c4c9d9b537b08202f5` |
| 27 | `M` | [server/src/modules/payments/payments.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.service.ts) | 37160 | `28402d4878855f9145d3f4ad39d6a36552b9d7aa931a89db01d528ceafe5905e` |
| 28 | `M` | [server/src/modules/qeeg/qeeg-dsp.engine.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts) | 87710 | `a09a0c206618d3db221eef01fd1175a899f101612b521caa3ab7ab05afdbc1b1` |
| 29 | `??` | [server/src/modules/qeeg/qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts) | 9547 | `e4318daf74d5eba23098f6e52b25fab59c800ef5dd8248b3461ca9cb09651c55` |
| 30 | `M` | [server/src/modules/qeeg/qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts) | 12590 | `9b645e57f0cce37d991a53dcb86ac1103750d082865be9947f487f854dad6f45` |
| 31 | `M` | [server/src/modules/realtime/realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts) | 1369 | `36be7ff7806aa05ec7d689c8c5202a687d3b8fdcf3dada09cf65c0ac98acd88b` |
| 32 | `M` | [server/src/modules/rewards/rewards.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/rewards.routes.ts) | 1662 | `7dad5e9e7d515b8e5dd1b535d692e1dd725e123a49636e8cd0972809af27cbbf` |
| 33 | `M` | [server/src/modules/rewards/rewards.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/rewards.service.ts) | 20209 | `3f5c07c616814b5856b17c408d73b9afb289c7212df844a9e8735afb4b2121e8` |
| 34 | `M` | [server/src/modules/search/search.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/search/search.service.ts) | 3814 | `4a86f460b9a6986f28baada75e5b9cc48e0677e7f42635d4f93e4ee325b1e063` |
| 35 | `??` | [server/src/modules/state-store/community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/community.repository.ts) | 984 | `ba4320bc1c328a6520e0d88ecacae22e25baae4051b088dbd31658eb33ff8d71` |
| 36 | `??` | [server/src/modules/state-store/eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) | 3501 | `2fe8b17f8f92fbdf5f8ccd1fd87453b677a813eb76e33f010d2ca0d37ea0be8e` |
| 37 | `??` | [server/src/modules/state-store/json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts) | 15873 | `082c44f6279dc18a768ba4f95b0f2a2439868c73557dee1313b783ca29eb41d1` |
| 38 | `??` | [server/src/modules/state-store/json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) | 19580 | `daca5d28ce7c050b3e3f75d8fac6e1860bcbdf056e9e6377e20dc443fc91a054` |
| 39 | `??` | [server/src/modules/state-store/prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts) | 4687 | `0865056c7708064f3824983048359270d870c8b9e8d581a5a97c9216fae57754` |
| 40 | `??` | [server/src/modules/state-store/prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) | 15568 | `77c6dd1af9500c93904fffeff8a0a5eed0338a92149afecce1107eea4db421ac` |
| 41 | `??` | [server/src/modules/state-store/shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts) | 19116 | `417fb0403bd8707bb32c3d71cbe1e2db6fb9d72c06bc127da904314d1f17cb6c` |
| 42 | `??` | [server/src/modules/state-store/state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) | 4365 | `3cddecd3dcf002a540af36d848824e69373bbe09a4473c409276e387c38630c9` |
| 43 | `??` | [server/src/modules/state-store/state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts) | 3461 | `d2bfbf6bf03e9d83773b1f871ab02303d20022d39cd55e93a64ee9f64de9bc26` |
| 44 | `M` | [server/src/modules/users/professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts) | 6967 | `7311eb76eb7dbd50a67063cbace1f32f53a764a070c6791d64065c51d6c69371` |
| 45 | `M` | [server/src/modules/verification/verification.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.routes.ts) | 4696 | `843f37764a80918213081c0151a364ebcd1a25c4c1675b5edcca86252c609b3d` |
| 46 | `M` | [server/tests/discovery_and_moderation.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/discovery_and_moderation.test.ts) | 7798 | `25c763ee4af9e8305b388e670ad22c94c41ca42acb76ab4ef5f9477caf07e73e` |
| 47 | `M` | [server/tests/fintech_security_and_payments.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fintech_security_and_payments.test.ts) | 28589 | `5a269be77dc704be5a01324bf420c3d779de37449522b08c138c7f53feffec6a` |
| 48 | `??` | [server/tests/phase1_p0_security.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase1_p0_security.test.ts) | 15913 | `b122cc0c3ca425e61365aecdc2760e22973c838af870d5dafb786ad65b96130d` |
| 49 | `??` | [server/tests/phase3_eeg_integrity_and_consent.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase3_eeg_integrity_and_consent.test.ts) | 10145 | `da6b37a6dd6792d7bf0cef869489f0a74bccc5e90c049bc95b6776cffc7ee7d7` |
| 50 | `??` | [server/tests/phase5a_schema_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5a_schema_migration.test.ts) | 15562 | `cd72e35e2164ea001bcd2662fa471ddd36fbe87a7607995ccf4bae413515f600` |
| 51 | `??` | [server/tests/phase5c_postgres_isolated.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_postgres_isolated.spec.ts) | 36065 | `bf43e568e87d23a54616a9759d88c523293035e4573a729fd7e1fc1dacab9822` |
| 52 | `??` | [server/tests/phase5c_repository_unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_repository_unit.test.ts) | 38796 | `42aee1a320970f0e036b01309d9e481994153e2690ce4601fb599cd55c338987` |
| 53 | `??` | [server/tests/phase5d_c1_postgres_integrity.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c1_postgres_integrity.spec.ts) | 24404 | `0281332b5858241844ef72fe9d4c70c280dc6502ad21b55f6d8e20540df0cf7f` |
| 54 | `??` | [server/tests/phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts) | 29081 | `2be52d07c6e8eee4e92ebfe88f3c8e8905737325fb68f38d2ce910261a0bdce7` |
| 55 | `??` | [server/tests/phase5d_c21_training_eligibility.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_training_eligibility.test.ts) | 22920 | `a64065c3fa78d755f89be8a4308cd2dd6ccd98451269b38155816d3229e1b114` |
| 56 | `??` | [server/tests/phase5d_referential_integrity.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_referential_integrity.test.ts) | 50204 | `b237def2412c8deb85b4cae711a24df4d75f86d4a9df5e3bbed4955427cbc02a` |
| 57 | `M` | [server/tests/unified_eeg_and_startup_pillars.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts) | 34393 | `0088321a47264cce655678e80197079c2b1c6c65944408a1559f45c520f1be67` |
| 58 | `??` | [server/vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts) | 1152 | `11447348b7b1f6b51c272b33c326dd0593dc58295dd4e2c64f377f78114d7b2f` |
| 59 | `M` | [client/src/App.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/App.tsx) | 6038 | `29eaeb9e8f7b9b50ccf5bd88079a8759a9c538ca7261c867c53f9dfc761bc226` |
| 60 | `M` | [client/src/api/client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts) | 5094 | `c87ec029402fbec671e2664949997c26d731d36dae1ab1296e7d2f6559cff9eb` |
| 61 | `M` | [client/src/api/endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts) | 30718 | `a023d98ea13a3b0beaf0811933926303d419ae80253594e34dea6e49372de436` |
| 62 | `M` | [client/src/api/types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts) | 25735 | `c65f984641553c74723e03fcd56a4dfb5cb59d06fad25086bfa3e2bdebeca814` |
| 63 | `M` | [client/src/components/layout/AppShell.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx) | 24931 | `e8068422381b9d967e16c7f025baa3b4c9c4f7438ccb3b7209c1ebbc22810e2a` |
| 64 | `??` | [client/src/components/ui/ErrorBoundary.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/ui/ErrorBoundary.tsx) | 3522 | `8b0fea571efe468b6ae31122413d5a7879f073713aca0a24febaf19cdbbf875f` |
| 65 | `M` | [client/src/features/eeg/BrainWaveformViewer.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/BrainWaveformViewer.tsx) | 67471 | `7fa9967700c3e10b9f8f336e6048024bf1028d9f25e20a7eb684d3308a677c78` |
| 66 | `M` | [client/src/features/eeg/DataBankMarketplacePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/DataBankMarketplacePanel.tsx) | 38137 | `616a9d5ce0260c266384b84f18dbeabf03ca28cc56be4a039358c24b87e76349` |
| 67 | `M` | [client/src/features/eeg/NeuralDatabasePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/NeuralDatabasePanel.tsx) | 35290 | `0d042322df6b7f46635cb21661d14d1b1bd0027b8ff934097a06eeeca025366b` |
| 68 | `M` | [client/src/features/eeg/PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx) | 50333 | `c109a5e4061783d380df188ec5e0b9d1cd088e62b7fe006131a680aabbe15d9f` |
| 69 | `M` | [client/src/features/eeg/QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx) | 221762 | `ae3e0fa98f12549c19f383fd89c06f6532a62c1487488f2bacad5393f70381d7` |
| 70 | `M` | [client/src/features/realtime/useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts) | 3635 | `84d2af95bf26c3181d4e3e02035c3646b1b023f94114b89222fc1efef97648a5` |
| 71 | `M` | [client/src/pages/AdminPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx) | 87937 | `59ce281754a952030e5a71b1935cb91ed257c9a12d0ce553c65051815e2dc761` |
| 72 | `M` | [client/src/pages/ConsultationsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx) | 70153 | `fed6a56efb4c5935712f81831c9cc4a8e92d6aeddeb9ed07439a2ee6d18abd22` |
| 73 | `M` | [client/src/pages/EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx) | 48801 | `11b8776bd522fd02bedce0bbde3f77e3520ad0c44d427ec7dff8ebfdba39eb7a` |
| 74 | `M` | [client/src/pages/ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx) | 20724 | `ca76c28901395239a68b8cf6f80528b35fa1c314f7d531cdc84d8c4877d5adb5` |
| 75 | `M` | [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) | 117614 | `4ed776585563f6734852443e10d1329ed50a7ebaf7b326a3946108c9c6f4ad7b` |

### 5.2 Commit 2 Manifest (4 Files)

| # | `git_status` | File Path | Bytes | SHA-256 (64-hex) |
| ---: | :---: | :--- | ---: | :--- |
| 1 | `??` | [.github/workflows/ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) | 12586 | `653758448f382a7b15a54a6692bc291d321d193849415f210357bf283ec43446` |
| 2 | `??` | [server/tests/phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) | 32213 | `d4076f5ab04954a0ee058370a8fca0d2e445d89ade32eecb75df93f53d99bd66` |
| 3 | `??` | [server/tests/fixtures/phase5b/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/eeg_datasets.json) | 4637 | `3d4d5876cc9e8d1e4b3202e00ae160fd28dbc2b6cd8765c058913a79bd92d694` |
| 4 | `??` | [server/tests/fixtures/phase5b/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/communities.json) | 2983 | `4f4d3377733aa8436ee80e23b6dc4e2a2beeb456157d794bfc8afdb3e21978d5` |

### 5.3 Commit 3 Manifest (9 Files)

| # | `git_status` | File Path | Bytes | SHA-256 (64-hex) |
| ---: | :---: | :--- | ---: | :--- |
| 1 | `??` | [docs/PHASE5D_E2A_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_IMPLEMENTATION_REPORT.md) | 19147 | `599575b10b651c1ad7db5d8e69e0cc120efcb8aa3027492dd2b2fd72cdf267bb` |
| 2 | `??` | [docs/PHASE5D_E2A_CI_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_CI_VALIDATION.md) | 15406 | `2c7ddeb4f232091813e8ef143b7b061534919b43ad8db0d2fd7cce09b9fe21d7` |
| 3 | `??` | [docs/PHASE5D_E2A_DATABASE_ISOLATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_DATABASE_ISOLATION_REPORT.md) | 11678 | `9e641414651d8b033e33dafb4a41118aba65f6f4ebc54d4887bc307c8e5f7a29` |
| 4 | `??` | [docs/PHASE5D_E2A_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_ROLLBACK_PLAN.md) | 7616 | `766c9b4d8ad737ba5d3b7d43c1f5f29f9a421b117fb8473b4eeaa7e41f9e2476` |
| 5 | `??` | [docs/PHASE5D_E2A1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_IMPLEMENTATION_REPORT.md) | 10428 | `63364a4d836405f91a5754f4fb44b986c2f7db750cede985cc4e7ee95b985607` |
| 6 | `??` | [docs/PHASE5D_E2A1_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_TEST_VALIDATION.md) | 6681 | `5ee8c470cbc8351449f6824af1799f5d7865ebeeced9fecc1a7598581c3cd176` |
| 7 | `??` | [docs/PHASE5D_E2A1_DATABASE_ISOLATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_DATABASE_ISOLATION_REPORT.md) | 5089 | `787e032aeb3ec117403c9a798920512bee844bdcd33ea3f65b1aab4f952245cc` |
| 8 | `??` | [docs/PHASE5D_E2A1_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_ROLLBACK_PLAN.md) | 5085 | `1dfad0a30f4ef2c4bc47836c41bf4ff486d5f66b50dfe10724005bcbda9016ee` |
| 9 | `??` | [docs/PHASE5D_E2A2_PRECOMMIT_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A2_PRECOMMIT_AUDIT.md) | 38394 | `44af98e01b0ed78bfa2c655451f0abc57a00793220982f3cb13c84238aa52acc` |

> Reminder: `docs/PHASE5D_E2A2_COMMIT_MANIFESTS.md` is **NOT** in Commit 3 above; it stays excluded unless the user explicitly requests adding it to Commit 3.

---

## 6. Excluded Items Confirmation (119 Dirty Entries + Gitignored Paths)

| Category / Path | Dirty / Tracked Count | Disposition |
| :--- | ---: | :--- |
| `Paper/` | 49 | Excluded (manuscript/research assets) |
| `docs/` (non-E2A/E2A.1/E2A.2 audit docs) | 65 | Excluded (`PHASE5D_E2A2_COMMIT_MANIFESTS.md` also excluded by default) |
| `node_red/*` | 2 | Excluded (Node-RED local flows/config) |
| `NEUROLINK_CURRENT_SYSTEM_AUDIT.md` | 1 | Excluded (root working audit note) |
| `share_public.bat` | 1 | Excluded (local tunnel/launcher script) |
| `start_unified_server.py` | 1 | Excluded (local unified launcher) |
| `mobile/` | 0 | Excluded (`0` dirty entries) |
| `.env`, `server/.env`, `server/storage/*`, `server/data/*` | `0` tracked (`git_ls_files_sensitive_paths=0`) | Gitignored secrets/runtime storage/data — never staged |
| **Total Excluded Dirty Entries** | **119** | Reconciled (`88 + 119 = 207`) |

---

## 7. Proposed Commit Messages & Branch Command Plan (NOT EXECUTED, AWAITING APPROVAL)

The following git commands are **NOT EXECUTED** and await explicit user approval:

```powershell
# NOT EXECUTED - AWAITING APPROVAL
git checkout -b ci/phase5d-e2a-quality-gates

# Commit 1 (75 files): Core backend governance/state-store, Prisma migration, client UI, qEEG service, and test suites
# Stage exact 75 paths listed in Section 5.1, then:
git commit -m "feat(phase5d): add eeg governance, dual state-store, client safety gates, and postgres tests"

# Commit 2 (4 files): CI quality gates workflow and Phase 5B JSON migration fixtures
# Stage exact 4 paths listed in Section 5.2, then:
git commit -m "ci(phase5d-e2a): add PostgreSQL-isolated quality gates workflow and Phase 5B fixtures"

# Commit 3 (9 files): Phase 5D-E2A, E2A.1, and E2A.2 audit & validation documentation
# Stage exact 9 paths listed in Section 5.3, then:
git commit -m "docs(phase5d-e2a): add CI validation, DB isolation, rollback, and pre-commit audit reports"

# Push planned branch to remote
git push -u origin ci/phase5d-e2a-quality-gates
```

---

## 8. Approval Block

Before any git mutation is performed, please confirm:

1. **Branch, Commits & Push:** Approve creating `ci/phase5d-e2a-quality-gates`, executing the 3 commits (`75` + `4` + `9` = `88` files), and pushing to `origin`.
2. **Manifest File Disposition:** Confirm whether `docs/PHASE5D_E2A2_COMMIT_MANIFESTS.md` stays **excluded** (leaving Commit 3 at `9` files) or should **join Commit 3** (making Commit 3 `10` files).
3. **Stage 3 CI Log Inspection Method:** Because `gh` CLI is not installed (`gh_not_found`), confirm how you want Stage 3 CI workflow logs inspected after push (e.g., user-provided GitHub Actions UI log/URL, GitHub REST API with token, or browser subagent on the PR/Actions page).
