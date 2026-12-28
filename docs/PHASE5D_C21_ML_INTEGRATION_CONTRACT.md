# Phase 5D-C2.1 — ML Integration Contract (EEG & Future ECG Inference)

> **STATUS BANNER: `DESIGN ONLY — ML MODEL INTEGRATION PENDING`**
>
> - **Phase 5D-C2.1 Gate Status:** **`APPROVED WITH RESTRICTIONS`**
> - **ECG ML Model Availability:** ECG ML model weights and training/inference artifacts are **NOT available** in this repository (currently held on another team member's computer). Zero ECG signal processing modules exist in `D:\Antigravity\Neurolink_V1.1`: across `client/src/`, `mobile/src/`, and `qeeg_service/static/index.html`, all `8` decorative UI/CSS `ecg` line matches ([client/src/index.css](file:///D:/Antigravity/Neurolink_V1.1/client/src/index.css#L165), [client/src/components/layout/AppShell.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx#L119), [client/src/pages/LandingPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx#L130), [mobile/src/index.css](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/index.css#L110), [mobile/src/components/ui.tsx](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/components/ui.tsx#L78), and [qeeg_service/static/index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L120-L126) `L120,L126,L913`) are purely `.brand-ecg` / `@keyframes ecg-flow` animations, plus `2` fail-closed policy type mentions in [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L8-L42) (`L8,L42`) referencing `'ECG'` solely to reject `UNSUPPORTED_MODALITY`.
> - **Existing qEEG Bundle Status:** In [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1971-L1983), `modelMetadata` explicitly declares `outputType: "EXPERIMENTAL_HEURISTIC_SCORE"`, `isCalibratedProbability: false`, and `validationStatus: "UNVALIDATED_FOR_CLINICAL_TRIAGE"`, while `_classify_clinical_triage` ([qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1579-L1640)) combines optional `DomainAdaptedHierarchicalBundle` outputs with quantitative DSP heuristics and signal-quality suppression.
> - **Scope Constraint:** This document specifies a **proposed future interface** (`POST /internal/ml/v1/infer`). **Zero inference endpoints, ECG pipelines, or model weight loaders are implemented in Phase 5D-C2.1.**

**Document ID:** `NL-ARCH-P5DC21-MLC-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Policy Reference:** [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) (`nl-training-eligibility-v1`)

---

## 1. Clean Separation: Training Eligibility vs. Inference Eligibility

NeuroLink strictly decouples **offline dataset curation for ML training** from **online runtime scoring for single-recording triage/preview**. Conflating these two gates risks leaking unconsented/unverified patient records into model training or feeding incompatible feature schemas into runtime inference.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#111827', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    A["Stored NeuralTrainingSample + EegConsentGrant"] --> B["Training Eligibility Gate<br/>(nl-training-eligibility-v1)"]
    B -->|Eligible: Peer Verified + PG AI_TRAINING Consent + Valid v1 Schema| C["GET /api/neural-db/export<br/>(CSV / JSONL Training Corpus)"]
    B -->|Ineligible: Missing Consent / Unverified / ECG / Corrupted| D["Excluded with Reason Codes<br/>(Fail-Closed)"]

    E["Live / Uploaded Signal<br/>(EEG or Future ECG)"] --> F["Inference Eligibility Gate<br/>(Proposed Runtime Contract)"]
    F -->|Quality Pass + Modality & Schema Pin + SHA-256 Model Ready| G["POST /internal/ml/v1/infer<br/>(Prediction + ScoreType + Disclaimer)"]
    F -->|Quality Fail / Pending Weights / Schema Mismatch| H["Fail-Closed Envelope<br/>(prediction: null, ML_INTEGRATION_PENDING)"]
```

| Dimension | Training Eligibility (`nl-training-eligibility-v1`) | Inference Eligibility (Future `POST /internal/ml/v1/infer`) |
| :--- | :--- | :--- |
| **Implementation Status** | **Implemented & Enforced** in [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts) & [neural-db.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L552-L589) | **Design Only** (Future contract; current qEEG uses [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) heuristic/DSP triage) |
| **Primary Question** | May this stored sample be exported to train or fine-tune ML weights? | May this incoming signal be scored by a loaded, checksum-verified ML model? |
| **Peer Verification** | Required (`verifiedById !== null` and `verifiedById !== uploaderId`) | Not required at capture time; inference occurs pre-verification |
| **Consent Scope** | Mandatory active `AI_TRAINING` grant in PostgreSQL (`EegConsentGrant`); JSON/shadow modes fail closed (`CONSENT_METADATA_UNAVAILABLE`) | Governed by user session / clinical analysis authorization (`requireAuth`), not `AI_TRAINING` export grant |
| **De-identification** | Mandatory `deidentifiedConfirmed === true` | Session-scoped processing; no PII embedded in inference envelope |
| **Supported Modalities** | `'EEG'` only (`'ECG'` fails closed with `UNSUPPORTED_MODALITY`) | `'EEG'` or `'ECG'` (only after modality model artifact is registered & verified) |
| **Signal & Schema Gate** | Exact `engineSource` + `featureSchemaVersion` pair (`py_v1_6ch10_asym6_wpli6_glob8` or `ts_v1_6ch11_glob14`), 80 finite features, valid `spectralBandsJson`, `waveformPreviewJson`, `ALLOWED_CATEGORY_LABELS` | Signal quality gate (e.g., `aiSuppressedByQuality`), exact `inputSchemaVersion`, `samplingRateHz`, `channelConfig`, `preprocessingPipelineVersion`, and startup `modelArtifactSha256` verification |
| **Output & Safety Labeling** | Curated CSV/JSONL with `X-NeuroLink-Eligibility-*` audit headers | Mandatory `scoreType`, `validationStatus`, and non-diagnostic clinical disclaimer |

---

## 2. Standardized Future Inference Service Interface (Design Only)

> **NOT IMPLEMENTED:** Neither Node/Express nor `qeeg_service` exposes `/internal/ml/v1/infer`. This interface defines the exact boundary contract required before integrating external ML weights (EEG v2+ or teammate ECG models).

### 2.1 Endpoint & Transport Security

- **Proposed Route:** `POST /internal/ml/v1/infer`
- **Network Exposure:** Internal service-to-service network only (Node API gateway to Python ML worker); never directly exposed to public browsers or mobile clients.
- **Authentication:** Mandatory internal service bearer/HMAC token (`X-NeuroLink-Internal-Auth`) plus `X-Request-Id` correlation header matching `requestId`.

### 2.2 Request Envelope (`MlInferRequestV1`)

| Field | Type | Required | Constraints & Semantics |
| :--- | :--- | :--- | :--- |
| `requestId` | `string` (UUIDv4) | Yes | End-to-end idempotency & audit correlation ID (never contains patient PII) |
| `modality` | `'EEG' \| 'ECG'` | Yes | Explicit physiological signal domain; server rejects cross-modality routing |
| `inputSchemaVersion` | `string` | Yes | Pinned schema identifier (e.g., `'py_v1_6ch10_asym6_wpli6_glob8'` for EEG; future `'ecg_v1_...'` for ECG) |
| `samplingRateHz` | `number` | Yes | Positive finite integer/float (e.g., `500` for TI ADS1299 EEG); must match model spec or explicit resampler policy |
| `channelConfig` | `object` | Yes | `{ names: string[], order: string[], reference: string, montage: string, droppedChannels: string[] }` |
| `preprocessingPipelineVersion` | `string` | Yes | Immutable DSP version tag (e.g., `'car_butter4_0.5_45hz_notch50_v1'` matching [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1959-L1969)) |
| `signalPayloadRef` | `string \| number[][]` | Yes | Ephemeral object/shared-memory reference URI or bounded numeric matrix `[samples][channels]` capped to maximum supported duration (e.g., `<= 30s` / `15,000` rows) |
| `requestedModelId` | `string` | No | Optional explicit model registry key; when omitted, router selects the active verified model pinned to `(modality, inputSchemaVersion)` |

#### Example Request Payload (EEG — Design Illustration Only)

```json
{
  "requestId": "7f3c9d12-4a8e-4c2b-9e11-8b2a5f6c1d90",
  "modality": "EEG",
  "inputSchemaVersion": "py_v1_6ch10_asym6_wpli6_glob8",
  "samplingRateHz": 500,
  "channelConfig": {
    "names": ["F3", "F4", "C3", "C4", "O1", "O2"],
    "order": ["F3", "F4", "C3", "C4", "O1", "O2"],
    "reference": "CAR",
    "montage": "10-20 (6ch TI ADS1299)",
    "droppedChannels": []
  },
  "preprocessingPipelineVersion": "car_butter4_0.5_45hz_notch50_v1",
  "signalPayloadRef": "mem://qeeg-staging/7f3c9d12-4a8e-4c2b-9e11-8b2a5f6c1d90",
  "requestedModelId": "eeg-triage-hierarchical-v1"
}
```

### 2.3 Response Envelope (`MlInferResponseV1`)

| Field | Type | Nullable | Constraints & Semantics |
| :--- | :--- | :--- | :--- |
| `requestId` | `string` | No | Echoed from `MlInferRequestV1.requestId` |
| `status` | `enum` | No | `'OK' \| 'ML_INTEGRATION_PENDING' \| 'REJECTED_QUALITY' \| 'UNSUPPORTED_SCHEMA' \| 'TIMEOUT' \| 'UNAVAILABLE'` |
| `modelId` | `string \| null` | Yes | Registry identifier of executed model, or `null` when pending/unavailable |
| `modelVersion` | `string \| null` | Yes | Strict semver (`MAJOR.MINOR.PATCH`), or `null` when pending/unavailable |
| `modelArtifactSha256` | `string \| null` | Yes | Lowercase 64-hex SHA-256 digest verified on worker startup; `null` if unverified/pending |
| `inputSchemaVersion` | `string` | No | Echoed/validated input schema version |
| `preprocessingPipelineVersion` | `string` | No | Actual preprocessing pipeline version applied |
| `outputSchemaVersion` | `string \| null` | Yes | Output payload schema version (e.g., `'nl-infer-out-v1'`), or `null` when non-`OK` |
| `prediction` | `object \| null` | Yes | **MUST be `null` whenever `status !== 'OK'`.** Contains `{ label, classScores, nonDiagnosticNotice }` when `status === 'OK'` |
| `confidenceScore` | `number \| null` | Yes | **MUST be `null` whenever `status !== 'OK'`.** Scalar in `[0, 1]` when `status === 'OK'` |
| `scoreType` | `enum` | No | `'CALIBRATED_PROBABILITY' \| 'UNCALIBRATED_SCORE' \| 'EXPERIMENTAL_HEURISTIC_SCORE'` |
| `validationStatus` | `string` | No | Explicit clinical readiness state (e.g., `'UNVALIDATED_FOR_CLINICAL_TRIAGE'` until formal clinical validation clears) |
| `inferenceTimestampUtc` | `string` | No | ISO-8601 UTC timestamp (`YYYY-MM-DDTHH:mm:ss.sssZ`) |
| `latencyMs` | `number` | No | Non-negative server-side execution duration in milliseconds |
| `warnings` | `string[]` | No | Non-fatal diagnostic flags (e.g., `["NOTCH_50HZ_APPLIED"]`); empty array when none |
| `error` | `object` | Optional | Present when `status !== 'OK'`: `{ code: string, message: string, retryable: boolean }` |

#### Example Non-OK Response (`ML_INTEGRATION_PENDING` for ECG)

```json
{
  "requestId": "a1b2c3d4-0000-4000-8000-000000000001",
  "status": "ML_INTEGRATION_PENDING",
  "modelId": null,
  "modelVersion": null,
  "modelArtifactSha256": null,
  "inputSchemaVersion": "ecg_v1_pending",
  "preprocessingPipelineVersion": "pending_ecg_spec",
  "outputSchemaVersion": null,
  "prediction": null,
  "confidenceScore": null,
  "scoreType": "EXPERIMENTAL_HEURISTIC_SCORE",
  "validationStatus": "UNVALIDATED_FOR_CLINICAL_TRIAGE",
  "inferenceTimestampUtc": "2026-12-26T04:00:00.000Z",
  "latencyMs": 1.2,
  "warnings": ["ECG_MODEL_WEIGHTS_NOT_PROVISIONED"],
  "error": {
    "code": "ECG_MODEL_NOT_DEPLOYED",
    "message": "ECG ML artifact is pending teammate delivery and SHA-256 verification.",
    "retryable": false
  }
}
```

---

## 3. Versioning & Compatibility Rules

1. **Semantic Model Versioning (`MAJOR.MINOR.PATCH`):**
   - `MAJOR` increments on any breaking change to `inputSchemaVersion`, `outputSchemaVersion`, class taxonomy, or `channelConfig` requirements.
   - `MINOR` increments on backward-compatible weight retraining within the same `inputSchemaVersion` and `preprocessingPipelineVersion`.
   - `PATCH` increments on runtime/serialization fixes that preserve weight behavior and output distribution.
2. **Immutable Startup Checksum Verification (`modelArtifactSha256`):**
   - Every deployable model artifact (`.joblib`, `.onnx`, `.pt`, `.safetensors`) MUST have a pinned SHA-256 digest in a signed model manifest.
   - On worker startup, the service computes the SHA-256 of the artifact file on disk. If the file is missing or the digest mismatches, the model MUST NOT load into active memory; all requests targeting it fail closed with `status: 'ML_INTEGRATION_PENDING'` or `'UNAVAILABLE'` (`prediction: null`, `confidenceScore: null`).
3. **Strict `modality` + `inputSchemaVersion` + `preprocessingPipelineVersion` Pinning:**
   - **Zero Cross-Modality Mixing:** Requests with `modality: 'ECG'` MUST NEVER be routed to an `'EEG'` model (or vice versa).
   - **Zero Cross-Engine Schema Mixing:** Features or signals produced under `ts_v1_6ch11_glob14` (`ts_dsp_fallback`) MUST NEVER be fed into a model expecting `py_v1_6ch10_asym6_wpli6_glob8` (`python_qeeg_service`), mirroring the training boundary in [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L44-L59).
   - **Channel Order, Montage & Reference Enforcement:** `channelConfig.order`, `channelConfig.reference`, and `samplingRateHz` must match the model's registered specification; missing mandatory channels or mismatched references return `UNSUPPORTED_SCHEMA` or `REJECTED_QUALITY` rather than silently permuting channels.
4. **Honest Score Type Governance:**
   - Until a held-out calibration audit (reliability diagram, ECE, Brier score) passes clinical review, `scoreType` MUST remain `'EXPERIMENTAL_HEURISTIC_SCORE'` or `'UNCALIBRATED_SCORE'` and `validationStatus` MUST remain `'UNVALIDATED_FOR_CLINICAL_TRIAGE'`, consistent with [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1971-L1983).

---

## 4. Timeout, Retry, Circuit-Breaker & Error Taxonomy

Timeouts align with the existing gateway bounds in [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L28-L29) (`PYTHON_PROBE_TIMEOUT_MS = 1200`, `PYTHON_UPSTREAM_TIMEOUT_MS = 15000`).

| Status Code | Trigger Condition | Retry Policy (Gateway) | Circuit Breaker Impact | UI / API Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `OK` | Quality pass, schema match, SHA-256 verified model inference succeeded | None | Resets failure counter | Render prediction with `scoreType`, `validationStatus`, and non-diagnostic banner |
| `ML_INTEGRATION_PENDING` | Requested modality/model (e.g., ECG) has no provisioned verified weights | **0 retries** (`retryable: false`) | Does **not** trip infra breaker (expected unprovisioned state) | `prediction: null`, `confidenceScore: null`; render **`ML Integration Pending`** badge |
| `REJECTED_QUALITY` | Signal failed quality gate (e.g., flatline, clipping, excessive artifact, `< 4` clean channels) | **0 retries** (`retryable: false`) | Does **not** trip breaker | `prediction: null`, `confidenceScore: null`; prompt electrode/lead re-acquisition |
| `UNSUPPORTED_SCHEMA` | `modality`, `inputSchemaVersion`, `channelConfig`, or `preprocessingPipelineVersion` mismatch | **0 retries** (`retryable: false`) | Does **not** trip breaker | `prediction: null`, `confidenceScore: null`; log schema mismatch alert |
| `TIMEOUT` | Inference exceeded `15,000 ms` (or health probe exceeded `1,200 ms`) | **Max 1** idempotent retry only if total budget permits; else abort | Increments failure counter; **opens circuit** after `5` consecutive timeouts for `30 s` cooldown | `prediction: null`, `confidenceScore: null`; render **`Model Timeout / Unavailable`** badge |
| `UNAVAILABLE` | Worker unreachable, circuit open, or artifact checksum verification failed | **Max 1** retry with `200 ms` jitter only on transient `ECONNRESET`/`503` (never on checksum mismatch) | Increments failure counter; **opens circuit** after `5` failures for `30 s` cooldown | `prediction: null`, `confidenceScore: null`; render **`Model Unavailable`** badge |

> **Fail-Closed Non-Fabrication Rule:** When the ML service returns `ML_INTEGRATION_PENDING`, `REJECTED_QUALITY`, `UNSUPPORTED_SCHEMA`, `TIMEOUT`, or `UNAVAILABLE`, the API gateway and UI **MUST NEVER fabricate synthetic ML predictions, random probabilities, or fake clinical triage labels**. If standalone DSP biomarkers (e.g., DAR/BSI/TAR in EEG) are shown independently, they must be labeled strictly as `EXPERIMENTAL_HEURISTIC_SCORE` / `UNVALIDATED_FOR_CLINICAL_TRIAGE`.

---

## 5. Integration Dependencies Checklist (Pre-Implementation Gate)

Before moving any ML integration from `DESIGN ONLY` to implementation, every item below must be delivered and signed off:

| # | Dependency | Required Artifact / Verification Criteria | Owner | Current Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Model Weights & SHA-256 Manifest** | Exact serialized weights file + verified 64-hex `modelArtifactSha256` + license/provenance record | Teammate ML Owner | **Pending** (ECG weights on teammate machine) |
| 2 | **ECG Signal Schema Spec** | Formal `ecg_v1_*` schema: lead count/names, `samplingRateHz`, duration limits, bandpass/notch filters, quality thresholds | ML + Biomedical Lead | **Pending** (zero ECG signal modules in repo) |
| 3 | **Preprocessing Parity Spec** | Cross-language deterministic parity test vectors verifying TypeScript vs. Python feature extraction within floating-point tolerance | Backend + ML Eng | **Pending** (`py_v1` vs `ts_v1` currently separated) |
| 4 | **Calibration & Clinical Disclaimer** | Calibration metrics (ECE, Brier, held-out confusion matrix) + legal/clinical non-diagnostic copy matching [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1971-L1983) | Clinical Advisor + ML | **Pending** (`UNVALIDATED_FOR_CLINICAL_TRIAGE`) |
| 5 | **Internal Auth & Network Isolation** | Service-to-service token rotation (`X-NeuroLink-Internal-Auth`), loopback/VPC firewalling, zero unauthenticated `/internal/ml/*` access | Security / Backend | **Pending** |
| 6 | **Container & Runtime Resource Sizing** | Memory footprint benchmark, CPU/GPU worker concurrency limits, startup warm-up probe (`<= 1,200 ms`), bounded request payload caps | Platform / DevOps | **Pending** |

---

**Final Phase 5D-C2.1 Contract Status:** **`DESIGN ONLY — ML MODEL INTEGRATION PENDING`** | **Phase 5D-C2.1 Gate:** **`APPROVED WITH RESTRICTIONS`**
