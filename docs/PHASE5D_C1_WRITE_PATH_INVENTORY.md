# Phase 5D-C1 Write Path Inventory & Referential Integrity Architecture

> **[GATE_STATUS: APPROVED WITH RESTRICTIONS — DOCUMENTED LIMITATIONS REMAIN]**
>
> This inventory catalogs **every** HTTP endpoint, service function, repository method, and script across `D:\Antigravity\Neurolink_V1.1\server` that writes or references `datasetId`, `EegDataset`, `NeuralTrainingSample`, `ConsultationTicket`, `DataBankListing`, `HealthCheckIn`, or `DeviceRecordingSession`.

**Document ID:** `NL-ARCH-P5DC1-INV-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Related Report:** [PHASE5D_C1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_IMPLEMENTATION_REPORT.md)

---

## 1. Complete Write-Path & Reference Inventory

| # | Surface (Endpoint / Service / Script) | Target Table / Store | `datasetId` / Relation Handling | Enforcement Policy & Lock Behavior | Phase 5D-C1 Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `POST /api/neural-db/samples` -> `createNeuralSample` ([neural-db.routes.ts:L40-L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L40-L45), [neural-db.service.ts:L351-L444](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.service.ts#L351-L444)) | `NeuralTrainingSample` (PG) | Optional `datasetIdSchema.nullable().optional()` ([neural-db.schemas.ts:L22](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L22)); `null`/omitted stored as `null` | `assertAuthorizedDatasetReference` (`OWNER_ONLY`) runs **before** 24h dedup and insert; in `postgres` mode wraps validation + insert in `prisma.$transaction` with `FOR SHARE` row lock | **HARDENED** |
| 2 | `POST /api/consultations` -> `createConsultation` ([consultations.routes.ts:L24-L29](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.routes.ts#L24-L29), [consultations.service.ts:L157-L257](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts#L157-L257)) | `ConsultationTicket` + `CreditWallet` + `CreditTransaction` (PG) | Optional `datasetIdSchema.nullable().optional()` ([consultations.schemas.ts:L24](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.schemas.ts#L24)); optional `neuralSampleId` UUID checked at `L179-L190` | `assertAuthorizedDatasetReference` (`OWNER_ONLY`, `tx`, `lockForShare: true`) executes inside `prisma.$transaction` **before** `lockWalletForUpdate` and escrow deduction (`L163-L171`) | **HARDENED** |
| 3 | `POST /api/databank` -> `createDataBankListing` ([databank.routes.ts:L29-L34](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.routes.ts#L29-L34), [databank.service.ts:L120-L165](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts#L120-L165)) | `DataBankListing` (PG) | Optional `datasetIdSchema.nullable().optional()` ([databank.schemas.ts:L11](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.schemas.ts#L11)) | Verified professional gate + `assertDatasetOwnershipForListing` (`OWNER_ONLY`, `DATA_OWNER_CONSENT_REQUIRED`). In `postgres` mode runs inside `prisma.$transaction` with `FOR SHARE` (`L144-L153`) | **HARDENED** |
| 4 | `POST /api/qeeg/save-to-platform` -> `saveQeegAnalysisToPlatform` ([qeeg.routes.ts:L381-L386](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L381-L386), [qeeg-save.service.ts:L101-L246](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L101-L246)) | `EegDataset` (JSON or PG) + `EegAccessAuditLog` (PG) + `NeuralTrainingSample` (PG) | Generates `rec-<uuid8>` and links `sample.datasetId = dataset.id` | 24h dedup pre-check (`L163-L197`); PG mode uses single atomic `db.$transaction` (`L200-L214`); JSON/`shadow_verify` uses `strictPersist: true` + idempotent `compensateCreatedPersonalDataset` (`L217-L245`) | **HARDENED** |
| 5 | `POST /api/eeg-datasets` -> `createPersonalDataset` ([eeg-access.routes.ts:L43-L48](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L43-L48), [eeg-access.service.ts:L226-L233](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L226-L233)) | `EegDataset` (via `IEegDatasetRepository`) | Creates parent `rec-<uuid8>` owned by `auth.userId`; zero initial consents | Delegates to `preparePersonalDatasetCreateInput` (`L184-L220`) and `getEegDatasetRepository().create(repoInput)`; supports `strictPersist` flag; `409 DATASET_ID_ALREADY_EXISTS` on JSON collision | **VERIFIED** |
| 6 | `assertDatasetOwnershipForListing` ([eeg-access.service.ts:L133-L148](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L133-L148)) | Read-only check against `IEegDatasetRepository` | Read-only ownership validation for `DataBankListing` | Delegates to `assertAuthorizedDatasetReference` (`OWNER_ONLY`, `errorCode: 'DATA_OWNER_CONSENT_REQUIRED'`, `lockForShare: Boolean(options?.tx)`); emits zero `DATASET_ACCESSED` logs | **HARDENED** |
| 7 | `POST /api/eeg-datasets/:id/consent` & `DELETE .../consent/:prof` ([eeg-access.routes.ts:L76-L98](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L76-L98), [eeg-access.service.ts:L316-L429](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L316-L429)) | `EegConsentGrant` + `EegAccessAuditLog` (PG or JSON) | Path param `datasetId` (`1..80` chars) | Enforces `isDataOwner` (`403 ONLY_DATA_OWNER_CAN_MANAGE_CONSENT`) and verified target professional; append-only audit logging | **VERIFIED (NO REGRESSION)** |
| 8 | `POST /api/self-service/check-ins` -> `addHealthCheckIn` ([self-service.service.ts:L25-L47](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/self-service/self-service.service.ts#L25-L47), [self-service.schemas.ts:L11-L20](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/self-service/self-service.schemas.ts#L11-L20)) | `HealthCheckIn` (PG) | Does **not** have a `datasetId` column ([schema.prisma:L961-L977](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L961-L977)); accepts optional `neuralSampleId` UUID | Checks `prisma.neuralTrainingSample.findUnique` (`404` if missing) before `healthCheckIn.create` | **NO `datasetId` COLUMN** |
| 9 | Hardware Ingest & Capture -> `DeviceRecordingSession` ([devices.service.ts:L676-L704, L1104-L1169](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L676)) | `DeviceRecordingSession` (PG) | Does **not** have a `datasetId` column yet ([schema.prisma:L1075-L1094](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1075-L1094)) | Owned by authenticated device/user (`deviceId` + `ownerId` FKs) | **DEFERRED TO SCHEMA FK PHASE** |
| 10 | `server/scripts/migrate-json-to-pg.ts` & `reconcile-json-vs-pg.ts` | `EegDataset`, `Community`, cross-table audit | Reads JSON -> PG idempotently; checks `crossTableOrphanDatasetIds` | CLI-only migration/audit tooling; not an HTTP write path; requires `--confirm-db` | **OUT OF BAND (CLI)** |
| 11 | `server/prisma/seed.ts` (`L1054-L1579`) | All dev/test seeded tables | Seeds `12` `NeuralTrainingSample` (`rec-01..03` + `NULL`), `5` `DataBankListing`, `4` `ConsultationTicket` | Dev/test seeding script only (`deleteMany` + `create`); must never run in production | **OUT OF BAND (SEED)** |

---

## 2. Six Referential Integrity Invariants & Per-Path Enforcement

| # | Invariant | System-Wide Enforcement Mechanism |
| :--- | :--- | :--- |
| 1 | **Referential Existence** | Every non-null `datasetId` written to `NeuralTrainingSample`, `ConsultationTicket`, or `DataBankListing` must match a live, non-soft-deleted (`deletedAt IS NULL` in PG) record returned by `IEegDatasetRepository.findById` / `findByIdWithTransaction`. |
| 2 | **Authorization & Anti-Enumeration** | Missing datasets, soft-deleted datasets, and unauthorized datasets produce the **exact same HTTP `403`** status, machine code (`DATASET_REFERENCE_FORBIDDEN` or `DATA_OWNER_CONSENT_REQUIRED`), and message so attackers cannot probe valid `rec-*` IDs. |
| 3 | **Ownership & Consent Policy** | Child creation (`NeuralTrainingSample`, `ConsultationTicket`, `DataBankListing`) enforces `OWNER_ONLY` via `isDataOwner(dataset, actor)` (`ownerId === actor.id \|\| ownerUsername === actor.username`). `assertAuthorizedDatasetReference` also supports `OWNER_OR_CONSENTED_VERIFIED_PRO` requiring `assertVerifiedProfessional` + `hasActiveConsent`. |
| 4 | **Persistence Consistency** | `saveQeegAnalysisToPlatform` never leaves a dangling dataset on 24h retry, runs inside one atomic `db.$transaction` in `postgres` mode (`0` rows across `3` tables on error), and uses `strictPersist: true` + RAM rollback + idempotent `removeUnreferencedForCompensation` in `json`/`shadow_verify` modes. In `postgres` mode, child writes acquire `FOR SHARE` row locks inside `$transaction` to serialize against concurrent soft-deletes. |
| 5 | **Backward Compatibility** | Existing response shapes (`{ sample }`, `{ ticket, remainingBalance }`, `{ listing }`, `{ dataset, sample }`) and Data Bank error code `DATA_OWNER_CONSENT_REQUIRED` remain unchanged. `client/src/api/client.ts` (`L107-L132`) falls back cleanly to `err.message` when `err.code` is absent from `FRIENDLY`, displaying the Vietnamese error verbatim. |
| 6 | **Nullability Preservation** | Omitting `datasetId` or passing `datasetId: null` continues to store `datasetId = null` with HTTP `201` across `POST /api/neural-db/samples`, `POST /api/consultations`, and `POST /api/databank` without invoking `IEegDatasetRepository`. |

---

## 3. Hardened Request & Persistence Flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    REQ["HTTP Request: samples / consultations / databank"] --> ZOD["Zod datasetIdSchema (nullable, optional)"]
    ZOD -->|"Malformed format"| E400["400 VALIDATION_ERROR"]
    ZOD -->|"null or omitted"| INS["Insert Child with datasetId = null"]
    ZOD -->|"Valid format"| MODE{"StateStore Mode"}

    MODE -->|"postgres"| TX["prisma.$transaction"]
    TX --> LOCK["findByIdWithTransaction: SELECT ... FOR SHARE"]
    LOCK --> AUTH1{"Owner Match?"}
    AUTH1 -->|"Missing, Deleted, or Not Owner"| E403A["403 Anti-Enumeration (Transaction Aborts)"]
    AUTH1 -->|"Authorized"| WR1["Insert Child Row and Commit Transaction"]

    MODE -->|"json or shadow_verify"| FIND["repo.findById (shadow_verify reads primary)"]
    FIND --> AUTH2{"Owner Match?"}
    AUTH2 -->|"Missing or Not Owner"| E403B["403 Anti-Enumeration (Zero Child Writes)"]
    AUTH2 -->|"Authorized"| WR2["Insert Child Row in PG"]

    SAVE["POST /api/qeeg/save-to-platform"] --> DEDUP["findRecentDuplicateNeuralSample (Before dataset create)"]
    DEDUP -->|"Live Owned Duplicate"| RET["201 Reuse Existing (deduplicated = true)"]
    DEDUP -->|"New or Null-Dup"| SMODE{"StateStore Mode"}
    SMODE -->|"postgres"| STX["Single Atomic $transaction: EegDataset + Audit + Sample"]
    SMODE -->|"json or shadow_verify"| STRICT["createPersonalDataset (strictPersist = true)"]
    STRICT -->|"Disk Error"| ABORT["RAM Rollback and Throw (Sample Never Called)"]
    STRICT -->|"Disk OK"| CSAMP["createNeuralSample (validatedDataset)"]
    CSAMP -->|"Sample Error"| COMP["compensateCreatedPersonalDataset; PII-Free Log if Comp Fails; Rethrow Sample Error"]
```

---

## 4. Error Code Matrix & Client Compatibility

| Error Condition | HTTP Status | Machine `error.code` | Response `error.message` / Behavior | Frontend `client.ts` Compatibility (`L107-L132`) |
| :--- | :--- | :--- | :--- | :--- |
| Malformed `datasetId` in HTTP body (e.g., `""`, `"   "`, `"../evil"`, `"rec 01"`, `>80` chars) | `400` | `VALIDATION_ERROR` | `"Invalid request data"` with Zod `details` path `"datasetId"` (`errorHandler.ts:L19-L28`) | `errorMessage()` joins `err.details.map(d => d.message)` (`L128-L130`) |
| Malformed `datasetId` passed directly to `assertAuthorizedDatasetReference` | `400` | `INVALID_DATASET_ID` | `"Mã bản ghi EEG (datasetId) không hợp lệ."` (`eeg-access.service.ts:L63`) | Falls back to `err.message` (`L131`) |
| Missing, soft-deleted, or unauthorized `datasetId` in Neural DB / Consultations | `403` | `DATASET_REFERENCE_FORBIDDEN` | `"Bản ghi EEG không tồn tại hoặc bạn không có quyền tham chiếu bản ghi này."` (`eeg-access.service.ts:L67-L70`) | Falls back to `err.message` (`L131`); identical across all 3 failure modes |
| Missing, soft-deleted, or unauthorized `datasetId` in Data Bank | `403` | `DATA_OWNER_CONSENT_REQUIRED` | `"Chỉ chủ sở hữu dữ liệu gốc (hoặc người có đồng thuận hợp lệ) mới được phép đăng bán/công bố bộ dữ liệu EEG này."` (`eeg-access.service.ts:L142-L144`) | Falls back to `err.message` (`L131`); preserves pre-existing Data Bank contract |
| Duplicate `datasetId` collision in `JsonEegDatasetRepository.create` | `409` | `DATASET_ID_ALREADY_EXISTS` | `"Mã bản ghi EEG đã tồn tại."` (`json-eeg-dataset.repository.ts:L419`) | Falls back to `err.message` (`L131`) |

---

**Final Phase 5D-C1 Gate:** **`APPROVED WITH RESTRICTIONS — DOCUMENTED LIMITATIONS REMAIN`**
