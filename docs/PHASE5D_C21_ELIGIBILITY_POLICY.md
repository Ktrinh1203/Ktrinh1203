# Phase 5D-C2.1 — ML Training Eligibility Policy

> **[GATE_STATUS: APPROVED WITH RESTRICTIONS]**
>
> **Policy Version:** `nl-training-eligibility-v1` (`TRAINING_ELIGIBILITY_POLICY_VERSION`)  
> **Enforcement Module:** [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts)  
> **Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
> **Execution Posture:** Pure fail-closed application-layer policy. **Zero** schema changes, **zero** migrations, **zero** production PostgreSQL cutover, and **zero** hardcoded record IDs or subject codes.

---

## 1. Purpose & Semantic Governance Boundaries

This policy governs which `NeuralTrainingSample` records may leave NeuroLink via `GET /api/neural-db/export` for downstream machine-learning model training. It replaces the pre-5D-C2.1 permissive export behavior (which omitted verification, consent, provenance, modality, and signal-integrity filtering) with a deterministic, fail-closed, non-short-circuiting evaluator (`evaluateTrainingEligibility` + `resolveTrainingConsentContext`).

### 1.1 Explicit Clinical & ML Semantic Distinctions

1. **Verification != Clinical Diagnosis:**  
   `verifiedById !== null` (set via `PATCH /api/neural-db/samples/:id/verify`) only attests that a second verified professional (`VERIFIED` `ProfessionalProfile`) reviewed the submitted sample metadata, ground-truth label, and split assignment. It is **not** a clinical diagnosis, medical clearance, or regulatory sign-off.
2. **Training Eligibility != Clinical Validity:**  
   Passing `evaluateTrainingEligibility` guarantees structural, provenance, consent-scope, and peer-verification hygiene for ML training export under `nl-training-eligibility-v1`. It does **not** prove prospective clinical efficacy, external generalization, or patient-outcome validity.
3. **Training Eligibility != Inference Eligibility:**  
   Real-time qEEG workstation inference (`/api/qeeg/analyze-case`, `/api/qeeg/analyze-csv`) is intentionally permissive toward lower-channel or fallback signals (attaching quality suppression flags such as `aiSuppressedByQuality`) so clinicians still receive diagnostic telemetry warnings. By contrast, **ML training export is strictly fail-closed**: incomplete vectors, unverified samples, unconsented datasets, legacy unversioned records, or unsupported modalities are unconditionally excluded.

---

## 2. Architecture & Fail-Closed Evaluation Flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    A["NeuralTrainingSample Candidate"] --> B["resolveTrainingConsentContext"]
    B --> C{"backend === 'postgres' AND datasetId != null?"}
    C -- "No (null datasetId or json/shadow_verify)" --> D["Consent: UNAVAILABLE (Fail Closed)"]
    C -- "Yes" --> E["Lookup EegDataset + EegConsentGrant (scope=AI_TRAINING)"]
    E --> F["evaluateTrainingEligibility (8 Rule Groups, No Short-Circuit)"]
    D --> F
    F --> G{"reasons.length === 0?"}
    G -- "Yes" --> H["Eligible Row (Eligible for Export + Schema Filter)"]
    G -- "No" --> I["Excluded Row (Aggregate 21 Exclusion Codes, Zero PII)"]
```

---

## 3. Complete Eligibility Decision Matrix (8 Rule Groups & 21 Exclusion Codes)

`evaluateTrainingEligibility` ([training-eligibility.policy.ts:L129-L356](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L129-L356)) evaluates **all 8 rule groups** without short-circuiting into a `Set<TrainingEligibilityExclusionCode>`, returning `{ eligible: reasons.length === 0, policyVersion, engineSource, featureSchemaVersion, reasons }`.

### 3.1 Rule Group Matrix

| Rule Group | Source Lines | Evaluated Inputs & Pass Condition | Emitted `TrainingEligibilityExclusionCode`(s) on Failure | Fail-Closed Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **1. Modality** | `L139-L143` | `modality = candidate.modality ?? 'EEG'`; must equal `'EEG'` | `UNSUPPORTED_MODALITY` | Any non-`'EEG'` modality (including `'ECG'`) is rejected |
| **2. Peer Clinical Verification** | `L145-L150` | `verifiedById` must be non-null/non-blank and `verifiedById !== uploaderId` | `UNVERIFIED_SAMPLE` (missing/blank); `SELF_VERIFIED_SAMPLE` (`verifiedById === uploaderId`) | Unverified and self-verified rows are never eligible |
| **3. Provenance** | `L152-L163` | Non-empty `montage` & `subjectCode`; if `datasetId !== null`, `opts.datasetExists` must not be `false` | `MISSING_PROVENANCE`; `MISSING_DATASET_PROVENANCE` (`datasetId !== null && datasetExists === false`) | Blank provenance or broken dataset reference fails closed |
| **4. Engine & Schema (`_meta`)** | `L165-L213` | `spectralBandsJson` must be valid JSON object with `_meta.engineSource` in `{'python_qeeg_service','ts_dsp_fallback'}` and `_meta.featureSchemaVersion` in `SUPPORTED_EEG_TRAINING_SCHEMAS`, with exact engine/schema pair match | `CORRUPTED_SIGNAL_JSON`, `INVALID_SPECTRAL_BANDS`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `INVALID_ENGINE_SOURCE`, `INCOMPATIBLE_SCHEMA_VERSION`, `INCOMPATIBLE_ENGINE_SCHEMA_PAIR` | Legacy rows (`legacy_unspecified` or missing `_meta`) fail closed |
| **5. Signal & Feature Integrity** | `L215-L306` | **5a:** `featureVectorJson` finite numeric array matching `schemaSpec.featureVectorLength` (`80`); **5b:** `delta,theta,alpha,beta >= 0` & sum `> 0`; **5c:** `dar,tar,pri >= 0`, `bsi,wpli in [0,1]`; **5d:** integer `samplingRateHz > 0`, integer `channelsCount >= 6`, `signalQualityScore in (0,1]`; **5e:** `waveformPreviewJson` valid `time`, `channels.length >= 6`, and `filtered[ch].length === time.length` for every channel | `CORRUPTED_SIGNAL_JSON`, `INCOMPLETE_FEATURE_VECTOR`, `INVALID_SPECTRAL_BANDS`, `INVALID_BIOMARKERS`, `INVALID_SIGNAL_METADATA`, `CORRUPTED_WAVEFORM_PREVIEW` | Any NaN, null, length mismatch, or missing channel fails closed |
| **6. Category <-> Label Matrix** | `L308-L314` | `(clinicalCategory, groundTruthLabel)` must exist in `ALLOWED_CATEGORY_LABELS` | `INVALID_CATEGORY_LABEL_PAIR` | Cross-domain label mismatches (e.g. `VASCULAR_STROKE` + `COGNITIVE_FATIGUE`) rejected |
| **7. De-identification Attestation** | `L316-L319` | `candidate.deidentifiedConfirmed === true` | `DEIDENTIFICATION_NOT_CONFIRMED` | Non-true boolean fails closed |
| **8. Consent Governance** | `L321-L346` | `consentContext` must be `{ status: 'ACTIVE', scope: 'AI_TRAINING', expiresAt }` with `expiresAt === null \|\| expiresAt > now` | `CONSENT_NOT_GRANTED`, `CONSENT_REVOKED`, `CONSENT_EXPIRED`, `CONSENT_METADATA_UNAVAILABLE` | `null` `datasetId`, `json`/`shadow_verify` mode, wrong scope, revoked, or expired grants all fail closed |

### 3.2 Complete Registry of All 21 `TrainingEligibilityExclusionCode` Values

Defined at [training-eligibility.policy.ts:L10-L31](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L10-L31):

| # | Exclusion Code | Rule Group | Trigger Condition |
| :--- | :--- | :--- | :--- |
| 1 | `UNVERIFIED_SAMPLE` | 2 (Verification) | `verifiedById` is `null`, empty, or whitespace |
| 2 | `SELF_VERIFIED_SAMPLE` | 2 (Verification) | `verifiedById === uploaderId` |
| 3 | `MISSING_PROVENANCE` | 3 & 4 (Provenance) | Blank `montage`/`subjectCode`, unparseable `spectralBandsJson`, or missing/`legacy_unspecified` `_meta.engineSource` |
| 4 | `INVALID_ENGINE_SOURCE` | 4 (Engine/Schema) | `_meta.engineSource` is non-empty and not in `{'python_qeeg_service', 'ts_dsp_fallback'}` |
| 5 | `MISSING_DATASET_PROVENANCE` | 3 (Provenance) | `datasetId !== null` and `opts?.datasetExists === false` |
| 6 | `MISSING_SCHEMA_VERSION` | 4 (Engine/Schema) | Unparseable `spectralBandsJson` or missing/`legacy_unspecified` `_meta.featureSchemaVersion` |
| 7 | `UNSUPPORTED_MODALITY` | 1 (Modality) | `candidate.modality ?? 'EEG'` is not `'EEG'` (e.g., `'ECG'`) |
| 8 | `INCOMPATIBLE_SCHEMA_VERSION` | 4 (Engine/Schema) | `_meta.featureSchemaVersion` is non-empty and not a key of `SUPPORTED_EEG_TRAINING_SCHEMAS` |
| 9 | `INCOMPATIBLE_ENGINE_SCHEMA_PAIR` | 4 (Engine/Schema) | `_meta.engineSource` does not match `SUPPORTED_EEG_TRAINING_SCHEMAS[schema].engineSource` |
| 10 | `CORRUPTED_SIGNAL_JSON` | 4 & 5a (Signal JSON) | `spectralBandsJson` is not a plain JSON object or `featureVectorJson` is not a JSON array |
| 11 | `INCOMPLETE_FEATURE_VECTOR` | 5a (Feature Vector) | Non-finite/non-numeric element or length mismatch (`!== 80` for canonical v1 schemas; `< 1` otherwise) |
| 12 | `INVALID_SPECTRAL_BANDS` | 4 & 5b (Spectral) | `spectralBandsJson` invalid, any of `delta/theta/alpha/beta` not finite `>= 0`, or sum `<= 0` |
| 13 | `INVALID_BIOMARKERS` | 5c (Biomarkers) | `dar`/`tar`/`pri` not finite `>= 0`, or `bsi`/`wpli` not finite in `[0, 1]` |
| 14 | `INVALID_SIGNAL_METADATA` | 5d (Metadata) | Non-integer or `<= 0` `samplingRateHz`, non-integer or `< minChannels` `channelsCount`, or `signalQualityScore` not in `(0, 1]` |
| 15 | `CORRUPTED_WAVEFORM_PREVIEW` | 5e (Waveform) | Invalid JSON object, empty/non-numeric `time`, `< minChannels` `channels`, or missing/length-mismatched `filtered[ch]` |
| 16 | `INVALID_CATEGORY_LABEL_PAIR` | 6 (Clinical Pair) | `(clinicalCategory, groundTruthLabel)` not permitted by `ALLOWED_CATEGORY_LABELS` |
| 17 | `DEIDENTIFICATION_NOT_CONFIRMED` | 7 (De-ID) | `deidentifiedConfirmed !== true` |
| 18 | `CONSENT_NOT_GRANTED` | 8 (Consent) | `consentContext.status === 'MISSING'` (missing `EegDataset` or zero `AI_TRAINING` grants) |
| 19 | `CONSENT_REVOKED` | 8 (Consent) | `consentContext.status === 'REVOKED'` (an `AI_TRAINING` grant with `status === 'REVOKED'` exists and no active grant supersedes) |
| 20 | `CONSENT_EXPIRED` | 8 (Consent) | `status === 'EXPIRED'`, or `'ACTIVE'` with `scope !== 'AI_TRAINING'`, or `expiresAt <= now` |
| 21 | `CONSENT_METADATA_UNAVAILABLE` | 8 (Consent) | `datasetId === null` (`NO_LINKED_DATASET_CONSENT_RECORD`) or non-`postgres` backend (`JSON_MODE_LACKS_AI_TRAINING_CONSENT_SCOPE`) |

---

## 4. Consent Resolution Semantics (`resolveTrainingConsentContext`)

`resolveTrainingConsentContext` ([training-eligibility.policy.ts:L358-L449](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L358-L449)) resolves dataset-level consent without touching shadow stores or falling back silently:

| Storage Context | Resolution Logic | Returned `ConsentEvaluationContext` | Policy Outcome |
| :--- | :--- | :--- | :--- |
| `sample.datasetId === null` | Immediate short-return (`L367-L374`) | `{ status: 'UNAVAILABLE', reason: 'NO_LINKED_DATASET_CONSENT_RECORD' }` | `CONSENT_METADATA_UNAVAILABLE` |
| `backend !== 'postgres'` (`json` or `shadow_verify`) | Checks `datasetRepo.findById` (`L376-L386`) for `datasetExists`; never queries PG consent tables | `{ status: 'UNAVAILABLE', reason: 'JSON_MODE_LACKS_AI_TRAINING_CONSENT_SCOPE' }` | `CONSENT_METADATA_UNAVAILABLE` (+ `MISSING_DATASET_PROVENANCE` if `!datasetExists`) |
| `postgres`: `EegDataset` missing or `deletedAt != null` | `findFirst({ where: { id, deletedAt: null } })` (`L389-L399`) | `{ status: 'MISSING' }` (`datasetExists: false`) | `CONSENT_NOT_GRANTED` + `MISSING_DATASET_PROVENANCE` |
| `postgres`: active `AI_TRAINING` grant (`expiresAt === null \|\| > now`) | `eegConsentGrant.findMany({ where: { datasetId, scope: 'AI_TRAINING' }, orderBy: { grantedAt: 'desc' } })` (`L401-L421`) | `{ status: 'ACTIVE', scope: 'AI_TRAINING', expiresAt }` | Eligible if Rules 1-7 also pass |
| `postgres`: any `REVOKED` grant (no active grant) | `grants.some(g => g.status === 'REVOKED')` (`L423-L428`) | `{ status: 'REVOKED' }` | `CONSENT_REVOKED` |
| `postgres`: `EXPIRED` or past-due `ACTIVE` (`expiresAt <= now`) | `L430-L443` | `{ status: 'EXPIRED' }` | `CONSENT_EXPIRED` |
| `postgres`: no `AI_TRAINING` grants (e.g., `CLINICAL_REVIEW` only) | Default fallback (`L445-L448`) | `{ status: 'MISSING' }` | `CONSENT_NOT_GRANTED` |

---

## 5. Available vs. Missing Metadata Audit

| Metadata Dimension | Current State in `NeuralTrainingSample` / Codebase | Governance Assessment & Policy Handling |
| :--- | :--- | :--- |
| **`verifiedById`** | Nullable UUID FK to `User` (`schema.prisma:L866-L867`), set by `PATCH /api/neural-db/samples/:id/verify` (`neural-db.service.ts:L453-L482`) | **Available.** Policy requires non-null `verifiedById` and `verifiedById !== uploaderId`. |
| **`deidentifiedConfirmed`** | Boolean (`@default(true)` at `schema.prisma:L868`), enforced `=== true` in `createNeuralSampleSchema` (`neural-db.schemas.ts:L51-L53`) | **Self-attested boolean only!** Does not constitute independent cryptographic/clinical de-identification proof (unlike `EegDataset.deidentificationVerified`). Policy still enforces `=== true` as baseline gate. |
| **`spectralBandsJson._meta`** | JSON-embedded `{ engineSource, featureSchemaVersion }` (`neural-db.service.ts:L394-L397`) | **Available for post-Phase 3 writes; missing on legacy/seeded rows.** Legacy rows default to `'legacy_unspecified'` and fail closed under `MISSING_SCHEMA_VERSION` / `MISSING_PROVENANCE`. |
| **`featureVectorJson`** | Text-serialized JSON array (`schema.prisma:L864`) | **Available.** Parsed and strictly validated for finite numbers and exact `80`-element length for v1 schemas. |
| **`waveformPreviewJson`** | Text-serialized `{ time, channels, filtered }` (`schema.prisma:L865`) | **Available.** Parsed and strictly validated for non-empty finite `time`, `>= 6` channels, and matching per-channel array lengths. |
| **`datasetId`** | Nullable `VarChar(80)` (`schema.prisma:L846`), no DB FK constraint in `pbl4_web` yet | **Available (optional).** Required for `AI_TRAINING` consent resolution; `null` fails closed with `CONSENT_METADATA_UNAVAILABLE`. |
| **`EegConsentGrant` (`AI_TRAINING`)** | Exists in Phase 5A PostgreSQL migrations (`9` migrations), **absent** in `json` / `shadow_verify` mode and in pre-cutover `pbl4_web` (`8` migrations) | **Missing in `json` mode & `pbl4_web`.** `resolveTrainingConsentContext` fails closed (`CONSENT_METADATA_UNAVAILABLE`) whenever backend !== `'postgres'`. |
| **Direct `consentGrantId` FK on `NeuralTrainingSample`** | **Missing.** Consent is resolved indirectly via `sample.datasetId -> EegConsentGrant` | **Gap documented for future schema.** Prevents point-in-time grant binding per sample. |
| **Independent De-identification Verification** | **Missing on `NeuralTrainingSample`.** (`EegDataset` has `deidentificationVerified`, `NeuralTrainingSample` does not) | **Gap documented for future schema.** Policy relies on self-attested `deidentifiedConfirmed`. |
| **ECG Modality Pipeline** | **Missing.** No ECG schema, DSP extractor, or dataset model exists | **Gap documented.** `ECG` explicitly rejected fail-closed (`UNSUPPORTED_MODALITY`). |

---

## 6. Modality Separation (`EEG` vs. `ECG`)

1. **Supported Modality (`EEG`):**  
   `SUPPORTED_EEG_TRAINING_SCHEMAS` ([training-eligibility.policy.ts:L44-L59](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L44-L59)) permits exactly two canonical 6-channel, 80-feature EEG schemas:
   - `py_v1_6ch10_asym6_wpli6_glob8` -> `engineSource: 'python_qeeg_service'`, `featureVectorLength: 80`, `minChannels: 6`
   - `ts_v1_6ch11_glob14` -> `engineSource: 'ts_dsp_fallback'`, `featureVectorLength: 80`, `minChannels: 6`
2. **Unsupported Modality (`ECG`):**  
   `TrainingModality = 'EEG' | 'ECG'` (`L8`) models `'ECG'` solely so any future or synthetic ECG candidate is rejected fail-closed with `UNSUPPORTED_MODALITY` (`L140-L143`).
3. **Codebase Verification of `ecg` Occurrences:**  
   Repository-wide search across `client/src/`, `mobile/src/`, `server/src/`, and `qeeg_service/` confirmed **zero** clinical ECG models, endpoints, or DSP pipelines. Exactly **`8` decorative UI/CSS line matches** exist across `client/src/`, `mobile/src/`, and `qeeg_service/static/index.html` (all SVG/CSS logo pulse animations), alongside **`2` policy type/fail-closed mentions** in [training-eligibility.policy.ts:L8, L42](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L8):
   - [client/src/index.css:L165](file:///D:/Antigravity/Neurolink_V1.1/client/src/index.css#L165) (`@keyframes ecg-flow`)
   - [client/src/components/layout/AppShell.tsx:L119](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx#L119) (`animate-[ecg-flow_750ms_cubic-bezier(0.16,1,0.3,1)]`)
   - [client/src/pages/LandingPage.tsx:L130](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx#L130) (`animate-[ecg-flow_750ms_cubic-bezier(0.16,1,0.3,1)]`)
   - [mobile/src/index.css:L110](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/index.css#L110) (`@keyframes ecg-flow`)
   - [mobile/src/components/ui.tsx:L78](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/components/ui.tsx#L78) (`animate-[ecg-flow_750ms_cubic-bezier(0.16,1,0.3,1)]`)
   - [qeeg_service/static/index.html:L120, L126, L913](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L120) (`3` matches: `.brand-ecg` CSS & inline `<svg class="brand-ecg">`)
   - [training-eligibility.policy.ts:L8, L42](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L8) (`2` policy-level mentions declaring `TrainingModality = 'EEG' | 'ECG'` and fail-closed exclusion)

---

## 7. Allowed `ClinicalCategory` <-> `NeuralLabel` Matrix

Defined in `ALLOWED_CATEGORY_LABELS` ([training-eligibility.policy.ts:L61-L68](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L61-L68)):

| `ClinicalCategory` | Allowed `NeuralLabel` Values | Disallowed Example Blocked by Rule 6 |
| :--- | :--- | :--- |
| `VASCULAR_STROKE` | `CONTROL`, `ISCHEMIC_STROKE`, `HEMORRHAGIC_STROKE` | `COGNITIVE_FATIGUE`, `EPILEPTIFORM_SLOWING` |
| `EPILEPSY_ICU` | `CONTROL`, `EPILEPTIFORM_SLOWING` | `ISCHEMIC_STROKE`, `HEMORRHAGIC_STROKE`, `COGNITIVE_FATIGUE` |
| `SLEEP_COGNITIVE` | `CONTROL`, `COGNITIVE_FATIGUE` | `ISCHEMIC_STROKE`, `EPILEPTIFORM_SLOWING` |
| `HARDWARE_BCI` | `CONTROL`, `COGNITIVE_FATIGUE` | `HEMORRHAGIC_STROKE`, `ISCHEMIC_STROKE`, `EPILEPTIFORM_SLOWING` |

---

## 8. Future Schema Proposal *(Section 11 Design-Only — NO Migration Performed)*

> **Non-Mutation Notice:** No Prisma schema changes or database migrations were executed in Phase 5D-C2.1. The following design captures the schema and endpoint hardening needed in a future migration phase:

1. **Direct Consent Binding on `NeuralTrainingSample`:**  
   Add `consentGrantId String? @db.Uuid` with FK `REFERENCES "EegConsentGrant"("id") ON DELETE RESTRICT` so each exported training row links immutably to the exact `AI_TRAINING` consent grant snapshot active at ingestion/curation time.
2. **Independent De-identification Verification Columns:**  
   Add `deidentificationVerifiedAt DateTime?` and `deidentificationVerifierId String? @db.Uuid` (`User` FK `ON DELETE SET NULL`), upgrading de-identification from a self-attested boolean (`deidentifiedConfirmed`) to an independently audited gate.
3. **First-Class Typed Provenance & Artifact Columns:**  
   Promote `_meta` JSON fields to indexed, check-constrained columns on `NeuralTrainingSample`:
   - `modality String @default("EEG") @db.VarChar(16)`
   - `engineSource String? @db.VarChar(40)`
   - `featureSchemaVersion String? @db.VarChar(80)`
   - `montageVersion String? @db.VarChar(40)`
   - `rawArtifactSha256 String? @db.VarChar(64)`
4. **Separate Audited Privileged Research-Export Endpoint:**  
   Introduce a dedicated research-export route/service (e.g., `POST /api/neural-db/research-exports` or audited manifest download) that records every export event into `EegAccessAuditLog` (or a dedicated `TrainingExportAuditLog`) with exporter `userId`, `policyVersion`, `schemaVersion`, `eligibleCount`, `excludedCount`, and an export payload SHA-256 manifest, while isolating exploratory/unconsented preview counts from ML training artifact generation.

---

## 9. Known Limitations & Final Gate

1. **Default `json` / `shadow_verify` Mode Yields 0 Eligible Rows:** Because `EegConsentGrant` (`AI_TRAINING` scope) lives only in PostgreSQL migrations and is absent in `json` mode, `GET /api/neural-db/export` intentionally fails closed (`eligibleCount = 0`) in default dev/JSON runtime until PostgreSQL cutover + `AI_TRAINING` grants are provisioned.
2. **Self-Attested De-identification Boolean:** `deidentifiedConfirmed` on `NeuralTrainingSample` remains self-attested by the uploader until the future schema migration in Section 8 adds independent de-identification verification fields.
3. **Pre-Cutover `pbl4_web` State:** `pbl4_web` (`8` migrations, `36` tables) has not yet executed Phase 5D-C2 orphan remediation or Phase 5D-D FK activation (`NeuralTrainingSample_datasetId_fkey`).

**Final Gate Status:** **`APPROVED WITH RESTRICTIONS`**
