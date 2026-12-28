# Phase 5D-C1 Rollback Plan & Compensation Incident Playbook

> **[GATE_STATUS: APPROVED WITH RESTRICTIONS — DOCUMENTED LIMITATIONS REMAIN]**
>
> **Zero-Database-Rollback Design:** Because Phase 5D-C1 made **zero** changes to [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma), database migrations (`server/prisma/migrations/*`), `server/storage/state/*.json`, `client/`, or `mobile/`, rolling back Phase 5D-C1 is **strictly a code-level revert**. No `DROP TABLE`, `ALTER TABLE`, migration rollback, or JSON export/import is required.

**Document ID:** `NL-ARCH-P5DC1-RBK-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Related Report:** [PHASE5D_C1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_IMPLEMENTATION_REPORT.md)

---

## 1. Pre-Rollback Risk Warning

> **CRITICAL SECURITY & INTEGRITY WARNING:** Reverting Phase 5D-C1 immediately **re-opens** the unvalidated `datasetId` write paths documented in [PHASE5D_B_ORPHAN_INVESTIGATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_ORPHAN_INVESTIGATION.md#L148-L154):
> 1. `POST /api/neural-db/samples` will again accept arbitrary `datasetId` strings without existence or ownership verification.
> 2. `POST /api/consultations` will again accept arbitrary `datasetId` strings without existence or ownership verification.
> 3. `POST /api/qeeg/save-to-platform` will revert to non-atomic sequential calls (`createPersonalDataset` without `strictPersist` or compensation, and no single PG `$transaction`), allowing dangling `rec-*` datasets on retry or half-saved orphans on partial failure.

Only execute a code rollback if a Phase 5D-C1 change causes an unrecoverable production or staging regression that cannot be hotfixed forward.

---

## 2. Exact Code-Level Rollback Scope (Preserving Phases 1–5C)

### 2.1 Remove `3` Added Code/Test Files (+ Optional Phase 5D-C1 Docs)

Remove only the Phase 5D-C1 files (do **not** delete any Phase 5A, 5B, or 5C files):

1. [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts)
2. [phase5d_referential_integrity.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_referential_integrity.test.ts)
3. [phase5d_c1_postgres_integrity.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c1_postgres_integrity.spec.ts)

*(Keep Phase 5C files intact: `state-store.config.ts`, `state-store.registry.ts`, `community.repository.ts`, `json-community.repository.ts`, `prisma-community.repository.ts`, `vitest.isolated.config.ts`, `phase5c_repository_unit.test.ts`, and `phase5c_postgres_isolated.spec.ts`.)*

### 2.2 Revert Phase 5D-C1 Additions in `12` Modified Backend Files

*(Do **not** run a blind `git checkout HEAD` on `state-store/` or Phase 5C-modified files if Phase 5C is not yet committed; revert only the Phase 5D-C1 hunks listed below so Phase 1–5C behavior remains 100% intact.)*

| # | File Path | Phase 5D-C1 Hunks to Revert (Preserving Phase 1–5C Code) |
| :--- | :--- | :--- |
| 1 | [eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/eeg-dataset.repository.ts) | Remove `DATASET_ID_FORMAT_REGEX` (`L3`), `datasetIdSchema` (`L5-L10`), `strictPersist?: boolean` (`L71`), and `removeUnreferencedForCompensation?` (`L121-L124`) |
| 2 | [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts) | Revert `strictPersist` parameter in `enqueuePersist` (`L332-L371`) and `create()` RAM rollback (`L450-L455`); remove `removeUnreferencedForCompensation` (`L459-L482`) |
| 3 | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) | Remove `findByIdWithTransaction` (`L238-L251`); inline `create()` without `createWithTransaction` if reverting to exact Phase 5C shape |
| 4 | [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts) | Remove `ShadowVerifyingEegDatasetRepository.removeUnreferencedForCompensation` (`L564-L569`) |
| 5 | [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts) | Remove `DATASET_ID_FORMAT_REGEX`/`datasetIdSchema` re-export (`L22`), `DatasetReferencePolicy`, `AssertDatasetReferenceOptions`, `assertAuthorizedDatasetReference` (`L40-L127`), `preparePersonalDatasetCreateInput` (`L184-L220`), `strictPersist` opt (`L226-L233`), `compensateCreatedPersonalDataset` (`L239-L249`); restore standalone `assertDatasetOwnershipForListing` (`L133-L148`) |
| 6 | [neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts) | Remove `datasetIdSchema` import (`L2`) and restore `datasetId: z.string().trim().min(1).max(80).optional()` (`L22`) |
| 7 | [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | Remove `assertAuthorizedDatasetReference` (`L13`), `state-store.registry` import (`L16-L19`), `CreateNeuralSampleOptions` (`L345-L349`), and `requestedDatasetId` validation / `$transaction` wrapper (`L354-L444`); keep `findRecentDuplicateNeuralSample` (`L305-L343`) if needed by pre-5D-C1 callers or restore inline dedup |
| 8 | [consultations.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts) | Remove `datasetIdSchema` import (`L3`) and restore `datasetId: z.string().trim().min(1).max(80).optional()` (`L24`) |
| 9 | [consultations.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts) | Remove `assertAuthorizedDatasetReference` import (`L5`) and validation block inside `createConsultation` (`L163-L171`) |
| 10 | [databank.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.schemas.ts) | Remove `datasetIdSchema` import (`L3`) and restore `datasetId: z.string().trim().min(1).max(80).optional()` (`L11`) |
| 11 | [databank.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts) | Remove `state-store.registry` import (`L6-L9`) and PG `$transaction` wrapper (`L140-L153`), calling `assertDatasetOwnershipForListing(requestedDatasetId, authorId)` directly when `requestedDatasetId !== null` |
| 12 | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts) | Remove `qeeg-save.service.js` import (`L9-L12`), restore `saveToPlatformSchema` + `createPersonalDataset` + `createNeuralSample` inline handler at `POST /save-to-platform` (`L381-L386`) |

---

## 3. Post-Rollback Verification Checklist

Run the following verification checks after reverting the Phase 5D-C1 changes:

1. `npm.cmd run typecheck` — must exit `0`.
2. `npm.cmd run build -w server` and `npm.cmd run build -w client` — both must exit `0`.
3. `npm.cmd test -w server` (against `pbl4_web_test`) — all remaining `15/15` suites (Phase 1–5C) must pass (`exit 0`).
4. Isolated PostgreSQL check (`vitest.isolated.config.ts` on `phase5c_postgres_isolated.spec.ts` against a disposable DB) — `7/7` Phase 5C specs must pass (`exit 0`), then drop the disposable DB.
5. Verify `pbl4_web` remains untouched (`8` migrations, `36` tables, `15` `NeuralTrainingSample` rows, 3-row orphan SHA-256 `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`).
6. Verify [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) (`F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`) and [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) (`681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`) remain unchanged.

---

## 4. Incident Handling Playbook: `save_to_platform_compensation_failed`

In `json` or `shadow_verify` mode, if `createNeuralSample` fails **and** `compensateCreatedPersonalDataset` also fails (e.g., disk full `ENOSPC`, permission lock `EACCES`, or read-only filesystem), [qeeg-save.service.ts:L231-L243](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L231-L243) emits a PII-free structured log:

```json
{
  "event": "save_to_platform_compensation_failed",
  "datasetId": "rec-xxxxxxxx",
  "correlationId": "<x-request-id>",
  "errorName": "Error"
}
```

### Operator Remediation Steps (Zero Impact on Historical Orphans)

1. **Correlate & Diagnose Root Cause:** Use `correlationId` (`x-request-id`) and `errorName` from server logs to resolve the underlying host disk/filesystem or PostgreSQL connectivity fault first.
2. **Verify Zero Child References Before Cleanup (Read-Only):**
   - Check PostgreSQL (`NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket`) for any row referencing the logged `datasetId`:
     ```sql
     SELECT 'NeuralTrainingSample' AS tbl, COUNT(*) FROM "NeuralTrainingSample" WHERE "datasetId" = '<datasetId>'
     UNION ALL
     SELECT 'DataBankListing', COUNT(*) FROM "DataBankListing" WHERE "datasetId" = '<datasetId>'
     UNION ALL
     SELECT 'ConsultationTicket', COUNT(*) FROM "ConsultationTicket" WHERE "datasetId" = '<datasetId>';
     ```
   - Inspect the single matching object in [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) to confirm `consentedProfessionals` is `[]` and `accessHistory` contains only the initial `DATASET_REGISTERED` event.
3. **Safe Reconciliation:**
   - **If all 3 PG child counts are `0` and `consentedProfessionals` is `[]`:** Back up `eeg_datasets.json`, remove only that unreferenced `datasetId` entry from a staging copy (or via `compensateCreatedPersonalDataset(datasetId, ownerId)` in a maintenance script), and replace `eeg_datasets.json` atomically.
   - **Never Touch Historical Orphans:** Do **not** alter `rec-48ea768e`, `rec-60c42a5e`, `rec-37783a0a`, `rec-01`, `rec-02`, or `rec-03` during incident cleanup; those are governed strictly by the Phase 5D-B remediation gate.

---

**Final Phase 5D-C1 Gate:** **`APPROVED WITH RESTRICTIONS — DOCUMENTED LIMITATIONS REMAIN`**
