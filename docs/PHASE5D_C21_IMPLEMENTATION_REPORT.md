# Phase 5D-C2.1 — ML Training Eligibility Hardening Implementation Report

> **[GATE_STATUS: APPROVED WITH RESTRICTIONS]**
>
> **Scope & Safety Confirmation:** Phase 5D-C2.1 enforces a pure, fail-closed, non-bypassable ML training eligibility gate (`nl-training-eligibility-v1`) on `GET /api/neural-db/export` without modifying `schema.prisma`, Prisma migrations, `pbl4_web`, `server/storage/state/*.json`, `client/`, `mobile/`, `qeeg_service/`, or `server/package.json`.

**Document ID:** `NL-ARCH-P5DC21-IMPL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Companion Deliverables:**
- [PHASE5D_C21_ELIGIBILITY_POLICY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_ELIGIBILITY_POLICY.md)
- [PHASE5D_C21_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_TEST_VALIDATION.md)
- [PHASE5D_C21_ML_INTEGRATION_CONTRACT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_ML_INTEGRATION_CONTRACT.md)
- [PHASE5D_C21_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_ROLLBACK_PLAN.md)

---

## 1. Files Created & Modified

### 1.1 Files Created (`3` Code/Test Files + `5` Documentation Deliverables)

| # | File Path | Total Lines | Responsibility & Key Exports |
| :--- | :--- | :--- | :--- |
| 1 | [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) | `449` | Exports `TRAINING_ELIGIBILITY_POLICY_VERSION` (`'nl-training-eligibility-v1'`), `TrainingModality`, `TrainingEligibilityExclusionCode` (`21` codes), `SupportedTrainingSchemaSpec`, `SUPPORTED_EEG_TRAINING_SCHEMAS`, `ALLOWED_CATEGORY_LABELS`, `ConsentEvaluationContext`, `TrainingEligibilityCandidate`, `TrainingEligibilityDecision`, `evaluateTrainingEligibility` (`L129-L356`), and `resolveTrainingConsentContext` (`L358-L449`) |
| 2 | [phase5d_c21_training_eligibility.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_training_eligibility.test.ts) | `604` | `8` tests (`7` unit/service tests covering both v1 EEG schemas, ECG fail-closed, all 21 exclusion codes without short-circuiting, consent context resolution across `null`/`json`/`shadow_verify`/`postgres`, and `exportNeuralDataset` filtering/headers + `1` Supertest HTTP non-bypassability test in JSON mode) |
| 3 | [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts) | `784` | `5` isolated PostgreSQL integration tests running against `pbl4_web_phase5dc21_iso` (`mixed-schema` & `schemaVersion` export, consent lifecycle failures, historical 4-record synthetic clone exclusion + Option 2 nullification simulation, `shadow_verify` zero-write & fail-closed, and auth/shape preservation) |
| 4 | [PHASE5D_C21_ELIGIBILITY_POLICY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_ELIGIBILITY_POLICY.md) | — | Policy specification, 8-group / 21-code matrix, metadata audit, modality separation, category-label matrix, and Section 11 future schema proposal |
| 5 | [PHASE5D_C21_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_IMPLEMENTATION_REPORT.md) | — | Implementation report (this document) |
| 6 | [PHASE5D_C21_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_TEST_VALIDATION.md) | — | Full test execution matrix, Section 8 test mapping, historical 4-record evidence, and DB/JSON/port isolation proofs |
| 7 | [PHASE5D_C21_ML_INTEGRATION_CONTRACT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_ML_INTEGRATION_CONTRACT.md) | — | Downstream ML dataset consumption contract, CSV/JSONL schema invariants, header contract, and fail-closed empty-export handling |
| 8 | [PHASE5D_C21_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_ROLLBACK_PLAN.md) | — | Zero-DB rollback runbook, verification steps, and incident response boundaries |

### 1.2 Files Modified (`2` Backend Module Files + `2` Existing Test Contract Updates)

| # | File Path | Total Lines | Exact Modifications & Rationale |
| :--- | :--- | :--- | :--- |
| 1 | [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts) | `686` | Imported `evaluateTrainingEligibility`, `resolveTrainingConsentContext`, `TRAINING_ELIGIBILITY_POLICY_VERSION` (`L24-L28`); exported `ExportNeuralDatasetDeps` (`L492-L497`); updated `exportNeuralDataset` (`L499-L686`) to require `requesterId`/`requesterRole` (`assertVerifiedProfessional` unless `ADMIN`), evaluate every sample via `resolveTrainingConsentContext` + `evaluateTrainingEligibility`, aggregate non-PII `exclusionCounts` & `exclusionSummary`, filter `eligibleRows` (applying `schemaVersion` after eligibility), and emit `eligibilityMeta` (`policyVersion`, `enforced: true`, `eligibleCount`, `excludedCount`, `exclusionSummary`) |
| 2 | [neural-db.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts) | `73` | Updated `GET /stats`, `GET /samples`, `GET /samples/:id` (`L16-L38`) to pass `auth.userId`/`auth.role`; updated `GET /export` (`L55-L73`) to pass `auth.userId`/`auth.role` and always emit `X-NeuroLink-Eligibility-Policy`, `X-NeuroLink-Eligibility-Enforced: true`, `X-NeuroLink-Eligible-Count`, `X-NeuroLink-Excluded-Count`, optional `X-NeuroLink-Exclusion-Summary`, and `X-NeuroLink-Mixed-Schemas` / `X-NeuroLink-Schemas` when `hasMixedSchemas === true` |
| 3 | [phase3_eeg_integrity_and_consent.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase3_eeg_integrity_and_consent.test.ts#L158-L215) | `253` | Updated Test `4` (`L160-L213`) to assert Phase 5D-C2.1 fail-closed export behavior in default JSON mode (while retaining full `engineSource`/`featureSchemaVersion` round-trip assertions on `POST /api/neural-db/samples` at `L174-L189`) |
| 4 | [unified_eeg_and_startup_pillars.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts#L355-L382) | `754` | Updated Neural DB export assertions (`L366-L382`) to assert fail-closed `eligibility-enforced: true`, `eligible-count: 0`, `excluded-count: 1`, CSV header integrity, and empty JSONL body for a JSON-mode sample lacking `_meta` and `AI_TRAINING` consent |

#### Before / After Explanation for Minimal Test Contract Updates (Zero Assertions Weakened)

1. **`phase3_eeg_integrity_and_consent.test.ts` Test `4` (`L160-L213`):**  
   - **Before:** Created two unverified samples (`pySampleRes` and `tsSampleRes`, no `datasetId`, no `verifiedById`, no `AI_TRAINING` consent grant) in default JSON mode and asserted `GET /api/neural-db/export?format=csv` returned both rows with `X-NeuroLink-Mixed-Schemas: true`.  
   - **After:** Retains identical `POST /api/neural-db/samples` round-trip assertions (`engineSource`, `featureSchemaVersion`), and updates export expectations at `L191-L213` to verify Phase 5D-C2.1 fail-closed exclusion (`x-neurolink-eligibility-enforced: true`, `eligible-count: 0`, `excluded-count: 2`, `mixed-schemas: undefined`, `1` CSV header line containing `tpa_lockout,engine_source,feature_schema_version`, `0` JSONL lines), while full eligible mixed-schema export with `AI_TRAINING` consent grants is verified in [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts#L189-L314).
2. **`unified_eeg_and_startup_pillars.test.ts` (`L355-L382`):**  
   - **Before:** Verified a sample lacking `_meta` (`engineSource`/`featureSchemaVersion`) and `AI_TRAINING` consent in JSON mode, then expected `GET /api/neural-db/export` to include that row in CSV and JSONL output.  
   - **After:** Keeps all `GET /stats`, `GET /samples?verifiedOnly=true`, and verification assertions (`L355-L364`) intact, and updates `L366-L382` to assert fail-closed exclusion (`eligible-count: 0`, `excluded-count: 1`, valid CSV header with `f79`, empty JSONL body). Zero assertions were removed or relaxed; pre-5D-C2.1 permissive-export expectations were replaced with stricter fail-closed security assertions.

---

## 2. Files & Assets Explicitly NOT Modified

| Asset / Directory | Confirmed State |
| :--- | :--- |
| [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) (`1,279` lines) | Unchanged (`0` edits) |
| `server/prisma/migrations/*` (`9` migration directories) | Unchanged (`0` edits) |
| `pbl4_web` PostgreSQL database | Untouched (`8` migrations, `36` public tables, `15` `NeuralTrainingSample` rows intact) |
| `server/storage/state/*.json` (`eeg_datasets.json`, `communities.json`) | Byte-for-byte identical SHA-256 checksums |
| `client/`, `mobile/`, `qeeg_service/`, `server/package.json` | Zero Phase 5D-C2.1 modifications |

---

## 3. Architecture Overview

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    A["GET /api/neural-db/export<br/>(requireAuth + exportNeuralDbQuerySchema)"] --> B["exportNeuralDataset<br/>(ADMIN or assertVerifiedProfessional)"]
    B --> C["Fetch NeuralTrainingSample rows<br/>(filtered by clinicalCategory / split)"]
    C --> D["resolveTrainingConsentContext<br/>(backend + datasetId -> ConsentEvaluationContext)"]
    D --> E["evaluateTrainingEligibility<br/>(8 Rule Groups, 21 Exclusion Codes)"]
    E --> F{"decision.eligible === true?"}
    F -- "Yes" --> G["formatNeuralSample +<br/>optional schemaVersion filter"]
    F -- "No" --> H["Increment excludedCount +<br/>exclusionCounts (sorted summary)"]
    G --> I["Build valid CSV (header + rows)<br/>or JSONL (lines or empty)"]
    H --> I
    I --> J["HTTP 200 + X-NeuroLink-* Headers<br/>(Policy, Enforced, Counts, Summary, Schemas)"]
```

---

## 4. Exact API Behavior & Non-Bypassability

### 4.1 Response Headers (`GET /api/neural-db/export`)

Implemented in [neural-db.routes.ts:L55-L73](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L55-L73) and [neural-db.service.ts:L577-L589](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L577-L589):

| HTTP Response Header | Condition | Exact Value / Format |
| :--- | :--- | :--- |
| `X-NeuroLink-Eligibility-Policy` | Always | `nl-training-eligibility-v1` |
| `X-NeuroLink-Eligibility-Enforced` | Always | `true` |
| `X-NeuroLink-Eligible-Count` | Always | Non-negative integer count of exported rows (after `schemaVersion` filter) |
| `X-NeuroLink-Excluded-Count` | Always | Non-negative integer count of policy-excluded rows |
| `X-NeuroLink-Exclusion-Summary` | When `excludedCount > 0` | Alphabetically sorted `CODE:COUNT` comma-separated pairs (e.g., `CONSENT_REVOKED:1,UNVERIFIED_SAMPLE:1`) |
| `X-NeuroLink-Mixed-Schemas` | When `distinctSchemas.length > 1` | `true` |
| `X-NeuroLink-Schemas` | When `distinctSchemas.length > 1` | Comma-separated `distinctSchemas` |

### 4.2 Non-Bypassability & Zero PII Guarantees

1. **Query & Body Bypass Strip:** `exportNeuralDbQuerySchema` ([neural-db.schemas.ts:L73-L78](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L73-L78)) parses only `{ format, clinicalCategory, split, schemaVersion }`. Any bypass parameters (`verifiedOnly=false`, `includeUnverified=true`, `skipConsentCheck=true`, `bypassEligibility=true`) in query string or request body are silently ignored and cannot disable eligibility enforcement.
2. **Authorization Gate:** Unauthenticated requests fail `requireAuth` (`401`), and general users fail `assertVerifiedProfessional` (`403 PROFESSIONAL_VERIFICATION_REQUIRED`).
3. **Zero PII in Headers:** Headers contain only policy version, boolean enforcement flag, aggregate integer counts, enum exclusion codes, and schema version strings (`subjectCode`, `email`, `patientCode`, `userId`, and `clinicalNote` are never placed in headers).
4. **Valid Empty Payloads:** When `eligibleCount === 0`, CSV exports still return a valid header row ending in `f79\n` (`1` line) and JSONL exports return `''` (`0` lines) with HTTP `200`, ensuring downstream parsers never crash on malformed empty bodies.

---

## 5. Backward Compatibility & Client Impact

1. **Preserved Endpoints (`0` Breaking Changes):**  
   `GET /api/neural-db/stats`, `GET /api/neural-db/samples`, `GET /api/neural-db/samples/:id`, `POST /api/neural-db/samples`, and `PATCH /api/neural-db/samples/:id/verify` preserve their exact request/response schemas and role scoping.
2. **Honest Client UI Impact Note (`NeuralDatabasePanel.tsx`):**  
   In [NeuralDatabasePanel.tsx:L269-L287](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/NeuralDatabasePanel.tsx#L269-L287) (wired to `neuralDbApi.exportUrl` at [endpoints.ts:L659-L668](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L659-L668)), the CSV (`Xuất bảng số liệu (.csv)`) and JSONL (`Xuất dữ liệu huấn luyện`) download buttons remain functional HTTP `200` links, **but now yield fail-closed `0` data rows in default `json` mode** (header-only CSV / empty JSONL) because `json` mode lacks PostgreSQL `EegConsentGrant` (`AI_TRAINING`) records. This is **intentional fail-closed security behavior** until Phase 5D PostgreSQL cutover and explicit `AI_TRAINING` consent grants are active.

---

## 6. Final Gate

**Final Gate Status:** **`APPROVED WITH RESTRICTIONS`**
