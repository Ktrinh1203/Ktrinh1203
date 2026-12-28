# Phase 5D-C2.1 — Rollback Plan (ML Training Eligibility Hardening)

> **Phase 5D-C2.1 Gate Status:** **`APPROVED WITH RESTRICTIONS`**
>
> **Zero-Database-Rollback Design:** Phase 5D-C2.1 made **zero** changes to [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma), database migrations (`server/prisma/migrations/*`), PostgreSQL `pbl4_web` records, `server/storage/state/*.json`, `client/`, or `mobile/`. Rolling back Phase 5D-C2.1 is **strictly code-level** (`0` schema, migration, DB record, JSON state, or mobile changes).

**Document ID:** `NL-ARCH-P5DC21-RBK-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Hardening Policy Target:** [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) (`nl-training-eligibility-v1`)

---

## 1. Pre-Rollback Risk Warning (Human Security Sign-Off Required)

> **CRITICAL TRAINING GOVERNANCE & PRIVACY WARNING:** Reverting Phase 5D-C2.1 immediately disables the `nl-training-eligibility-v1` gate on `GET /api/neural-db/export`, **re-opening ML training dataset exports to**:
> 1. **Unverified & self-verified samples** (`verifiedById === null` or `verifiedById === uploaderId`).
> 2. **`legacy_unspecified` & unknown-provenance rows** lacking a valid `engineSource` / `featureSchemaVersion` pair or missing linked dataset provenance.
> 3. **Mismatched category-label pairs & corrupted signal payloads** (invalid `spectralBandsJson`, non-80-length `featureVectorJson`, corrupted `waveformPreviewJson`, or invalid biomarkers).
> 4. **Unconsented, revoked, expired, or JSON-mode records** lacking an active PostgreSQL `AI_TRAINING` `EegConsentGrant`.
>
> **Authorization Gate:** Because rollback weakens PII/consent and ML dataset integrity boundaries, it **requires explicit human security sign-off** before execution. Only execute this rollback if a Phase 5D-C2.1 regression causes a critical failure that cannot be hotfixed forward.

---

## 2. Exact Code-Level Rollback Scope (Preserving All Phase 1–5D-C1 Hardening)

Do **not** run a blind `git checkout HEAD` across `server/`—doing so would destroy uncommitted Phase 1–5D-C1 hardening (including authentication on `/api/neural-db/*`, `assertAuthorizedDatasetReference`, `qeeg-save.service.ts`, and `state-store/` repositories). Revert **only** the Phase 5D-C2.1 artifacts below.

### 2.1 Remove `3` Added Code & Test Files

Delete only these three Phase 5D-C2.1 files:

1. [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts)
2. [phase5d_c21_training_eligibility.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_training_eligibility.test.ts)
3. [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts)

*(Preserve all Phase 5A–5D-C1 files: `qeeg-save.service.ts`, `state-store/*`, `phase5a_schema_migration.test.ts`, `phase5b_json_migration.test.ts`, `phase5c_repository_unit.test.ts`, `phase5c_postgres_isolated.spec.ts`, `phase5d_referential_integrity.test.ts`, `phase5d_c1_postgres_integrity.spec.ts`, and `vitest.isolated.config.ts`.)*

### 2.2 Revert Phase 5D-C2.1 Hunks in `4` Existing Files

| # | File Path | Exact Phase 5D-C2.1 Hunks to Revert | Phase 1–5D-C1 Hardening to **Preserve** |
| :--- | :--- | :--- | :--- |
| 1 | [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | Remove `IEegDatasetRepository` / `StateStoreBackend` imports (`L20-L21`) and `./training-eligibility.policy.js` import (`L24-L28`); remove `ExportNeuralDatasetDeps` (`L492-L497`) and `deps?: ExportNeuralDatasetDeps` (`L508`); inside `exportNeuralDataset`, remove the `resolveTrainingConsentContext` + `evaluateTrainingEligibility` filtering loop (`L542-L589`) so `rows` flow directly to `formatNeuralSample`, and remove `eligibilityMeta` from the CSV/JSONL return objects (`L623`, `L684`). | **Keep** `getStateStoreBundle` / `getStateStoreConfig` imports (`L16-L19`, used by `createNeuralSample` at `L425-L426`), `assertAuthorizedDatasetReference` (`L13`, `L413-L447`), `assertVerifiedProfessional` / role scoping (`L184-L308`, `L512-L531`), `formatNeuralSample` provenance parsing (`L109-L170`), and `hasMixedSchemas` / `distinctSchemas` export metadata (`L577-L578`, `L621-L622`, `L682-L683`). |
| 2 | [neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts) | Remove the `X-NeuroLink-Eligibility-*` and `X-NeuroLink-Exclusion-Summary` response header lines in `GET /export` (`L61-L67`). | **Keep** `requireAuth` (`L14`), `getAuth(req)` + `(auth.userId, auth.role, ...)` enforcement on `/stats`, `/samples`, `/samples/:id`, and `/export` (`L16-L60`), plus `X-NeuroLink-Mixed-Schemas` / `X-NeuroLink-Schemas` headers (`L68-L71`). |
| 3 | [phase3_eeg_integrity_and_consent.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase3_eeg_integrity_and_consent.test.ts) | In test `4.` (`L191-L213`), remove the Phase 5D-C2.1 `x-neurolink-eligibility-*` fail-closed `eligibleCount === '0'` assertions and restore the pre-5D-C2.1 mixed-schema export assertions (`X-NeuroLink-Mixed-Schemas: 'true'`, `X-NeuroLink-Schemas`, 2 exported CSV/JSONL rows). | **Keep** all Phase 3 CSV truncation, non-canonical channel drop, schema provenance tagging, and DataBank resale (`403 DATA_OWNER_CONSENT_REQUIRED`) tests (`L96-L190`, `L215-L253`). |
| 4 | [unified_eeg_and_startup_pillars.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts) | In the Neural DB export assertions (`L366-L381`), remove the `x-neurolink-eligibility-*` header assertions and restore the pre-5D-C2.1 CSV row (`L372-L376`, expecting `EPILEPTIFORM_SLOWING,3,TEST,true`) and JSONL payload (`labelId === 3`, `featureVector` length `80`) checks. | **Keep** all Phase 1–5D-C1 unauthenticated `401` checks, verified professional checks, wallet onboarding, consultation escrow, and DataBank tests. |

---

## 3. Configuration & Runtime Notes

- **Environment Variables:** Zero new environment variables were introduced by Phase 5D-C2.1; no `.env` edits or secret rotations are required for rollback.
- **State Store Backend (`STATE_STORE_BACKEND`):** Rollback requires **zero** change to `STATE_STORE_BACKEND` (`json`, `shadow_verify`, or `postgres`), `STATE_STORE_POSTGRES_OPT_IN`, or `DATABASE_URL`.
- **Compiled Artifacts:** After reverting the TypeScript files above, run `npm.cmd run build -w server` so `server/dist/modules/neural-db/training-eligibility.policy.js` is cleaned/rebuilt cleanly (if `dist/` is retained, delete stale `server/dist/modules/neural-db/training-eligibility.policy.*` before rebuilding).

---

## 4. Post-Rollback Verification Checklist

Run the following verification steps from `D:\Antigravity\Neurolink_V1.1` after executing the code-level rollback:

1. **TypeScript Typecheck (Server & Client):**
   - `npm.cmd run typecheck` — must exit `0` with zero missing-import errors referencing `training-eligibility.policy`.
2. **Production Builds:**
   - `npm.cmd run build -w server` — must exit `0`.
   - `npm.cmd run build -w client` — must exit `0`.
3. **Server Test Suite (`pbl4_web_test`):**
   - `npm.cmd test -w server` — all remaining Phase 1–5D-C1 test suites (including `phase3_eeg_integrity_and_consent.test.ts` and `unified_eeg_and_startup_pillars.test.ts`) must pass (`exit 0`).
4. **Verify `pbl4_web` Database Unchanged:**
   - Confirm zero schema/migration drift (`npx prisma migrate status` in `server/` shows no pending or rolled-back migrations) and `NeuralTrainingSample` / `EegConsentGrant` row counts in `pbl4_web` remain untouched.
5. **Verify JSON State Files SHA-256 Unchanged:**
   - Confirm hashes match the immutable baseline:
     - [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json): `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`
     - [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json): `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`

---

**Final Phase 5D-C2.1 Rollback Plan Status:** **`APPROVED WITH RESTRICTIONS`**
