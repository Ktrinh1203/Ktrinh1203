# Phase 4 JSON-to-PostgreSQL Data Mapping & Contract Specification

> **STATUS: DESIGN SPECIFICATION ONLY — NO CODE OR DATA MUTATED**
>
> This document defines the exact field-by-field ETL transformation, exception/quarantine handling, and PostgreSQL-to-API DTO reverse mapping for migrating `server/storage/state/eeg_datasets.json` and `server/storage/state/communities.json` into the schema proposed in [PHASE4_PRISMA_SCHEMA_PROPOSAL.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_PRISMA_SCHEMA_PROPOSAL.md).

---

## 1. Migration & Dual-Contract Architecture Flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    J1["eeg_datasets.json (4,976 B, 3 recs)"] --> V1["Schema & Identity Validator"]
    J2["communities.json (4,064 B, 6 recs)"] --> V2["Schema & Member Reconciler"]

    V1 -->|Valid| PG1["PostgreSQL: EegDataset, EegConsentGrant, EegAccessAuditLog"]
    V1 -->|Anomaly| Q1["Quarantine Report / Review Queue"]

    V2 -->|Valid| PG2["PostgreSQL: Community, CommunityMember"]
    V2 -->|Anomaly| Q2["Quarantine Report / Review Queue"]

    PG1 --> DTO1["EegDatasetRecord DTO Serializer"]
    PG2 --> DTO2["CommunityItemDto Serializer"]

    DTO1 --> API1["/api/eeg-datasets/* & /api/qeeg/save-to-platform"]
    DTO2 --> API2["/api/communities/*"]
```

---

## 2. Store 1: `server/storage/state/eeg_datasets.json`

* **Verified Snapshot**: `4,976 bytes`, `3` top-level records (`rec-01`, `rec-02`, `rec-03`).
* **Source Service**: `server/src/modules/eeg/eeg-access.service.ts` (`L8-559`).

### 2.1 Top-Level `EegDatasetRecord` Field Mapping (15 Fields)

| # | JSON Field (`EegDatasetRecord`) | Observed JSON Example (`rec-01` / runtime) | Target Table.Column | Transformation & Normalization Rule |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `id` | `"rec-01"` / `"rec-<8hex>"` | `EegDataset.id` | Preserve verbatim (`VARCHAR(80)` PK). Must match `^[a-zA-Z0-9_-]{1,80}$`. |
| 2 | `ownerId` | `"seed-owner-hoa"` or User UUID | `EegDataset.ownerId` | If valid UUID & exists in `User.id`, use directly; if synthetic (`seed-owner-hoa`, `seed-owner-tuan`), resolve via `ownerUsername` -> `User.id`. |
| 3 | `ownerUsername` | `"hoa_health"`, `"tuan_bme"` | *(Lookup key only)* | Normalized `trim().toLowerCase()` to resolve `User.id` when `ownerId` is synthetic or stale. Not stored redundantly on `EegDataset` (joined from `User.username`). |
| 4 | `patientCode` | `"BN-****84 (Ẩn danh)"` | `EegDataset.patientCode` | Trim to `<= 80` chars; preserve masked string verbatim. |
| 5 | `title` | `"Ghi điện não đồ bề mặt: ..."` | `EegDataset.title` | Trim to `<= 200` chars. Reject/quarantine if empty. |
| 6 | `date` | `"04/11/2026 09:15"` or `"4/11/2026"` | `EegDataset.displayDate` + `EegDataset.recordedAt` | Always preserve raw string in `displayDate` (`VARCHAR(40)`). Parse `DD/MM/YYYY HH:mm` (ICT `+07:00` -> UTC) or `DD/MM/YYYY` (midnight ICT -> UTC) into `recordedAt`; set `null` if unparseable (do not abort). |
| 7 | `duration` | `"18 phút 42 giây"`, `"45 phút"` | `EegDataset.durationLabel` + `EegDataset.durationSec` | Store raw text in `durationLabel` (`VARCHAR(60)`). Extract numeric `durationSec` via regex (`(\d+)\s*phút`, `(\d+)\s*giây`), e.g., `18m42s` -> `1122.0`, `45m` -> `2700.0`, `12m10s` -> `730.0`; `null` if non-standard. |
| 8 | `samplingRate` | `"250 Hz"`, `"500 Hz"` | `EegDataset.samplingRateLabel` + `EegDataset.samplingRateHz` | Store raw text in `samplingRateLabel` (`VARCHAR(40)`). Parse integer Hz via `(\d+)\s*hz` (`250`, `500`); `null` if unparseable. |
| 9 | `channelsCount` | `8`, `16` | `EegDataset.channelsCount` | Integer `> 0` (`CHECK` constraint `eeg_dataset_positive_dimensions`). |
| 10 | `montage` | `"Hệ thống quốc tế 10-20 ..."` | `EegDataset.montage` | Trim to `VARCHAR(200)` (matching `createDatasetSchema` `max(200)` in `eeg-access.routes.ts:15` and `NeuralTrainingSample.montage` `@db.VarChar(200)`). |
| 11 | `filter` | `"Dải thông 0.5 - 70 Hz · ..."` | `EegDataset.filterConfig` | Trim to `VARCHAR(160)`. |
| 12 | `status` | `"ANALYZED"`, `"REVIEW_PENDING"`, `"RAW_RECORDING"` | `EegDataset.status` | Map exact enum `EegDatasetStatus`. Unknown value -> quarantine! |
| 13 | `clinicalNote` | `"Phát hiện sự giảm đồng bộ ..."` | `EegDataset.clinicalNote` | Preserve full text (`@db.Text`), default `""` if missing. |
| 14 | `consentedProfessionals[]` | Array of 0..N objects | `EegConsentGrant[]` | Normalize each entry into a row in `EegConsentGrant` (see §2.2). |
| 15 | `accessHistory[]` | Array of 0..N objects | `EegAccessAuditLog[]` | Normalize each entry into a row in `EegAccessAuditLog` (see §2.3). |

*Additional Backfill Defaults on `EegDataset`*:
* `deidentifiedAttested`: `true` if `patientCode` contains `****` or `Ẩn danh`, else `false` (for seeded `rec-01..03`, `true`).
* `deidentifiedAttestedAt`: set to `recordedAt ?? migrationBatchTimestamp` when `deidentifiedAttested = true`.
* `deidentificationVerified`: `false` (explicit admin verification not yet recorded in JSON).
* `sourceOrigin`: `'LEGACY_JSON_MIGRATION'` for backfilled rows (`'PLATFORM'` default for new runtime creations).
* `createdAt`: earliest timestamp across `accessHistory[].timestamp`, `consentedProfessionals[].grantedAt`, `recordedAt`, or `migrationBatchTimestamp`.
* `updatedAt`: latest timestamp across `accessHistory[].timestamp` or `createdAt`.
* `deletedAt`: `null`.

### 2.2 Nested `consentedProfessionals[]` Mapping (6 Fields -> `EegConsentGrant`)

Before inserting `EegConsentGrant` rows, the migration seeds a baseline `ConsentPolicyVersion` row:
* `versionCode = "v1.0-legacy-json"`
* `title = "NeuroLink Legacy Data-Owner Clinical Consent Policy (Migrated JSON)"`
* `summary = "Implicit baseline consent policy governing explicit professional access grants migrated from eeg_datasets.json."`
* `documentSha256 = sha256(title + ":" + summary)`
* `effectiveFrom = 2026-01-01T00:00:00.000Z`, `isActive = true`

| # | JSON Field | Observed Example | Target Column (`EegConsentGrant`) | Transformation Rule |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `userId` | `"seed-dr-minh"` | `granteeUserId` | If valid UUID present in `User.id`, use directly; if synthetic (`seed-dr-minh`, `seed-prof-lan`), resolve via `username` -> `User.id`. |
| 2 | `username` | `"dr_minh"`, `"prof_lan"` | *(Lookup key only)* | Lowercase lookup against `User.username`. |
| 3 | `displayName` | `"BS. CKII Nguyễn Văn Minh"` | *(Joined from `User.displayName`)* | Verify against resolved `User.displayName`; record discrepancy in migration log if drifted. |
| 4 | `title` | `"Bác sĩ Chuyên khoa II Thần kinh"` | `granteeTitleSnapshot` | Preserve snapshot verbatim (`VARCHAR(120)`). |
| 5 | `specialty` | `"Thần kinh học lâm sàng"` | `granteeSpecialtySnapshot` | Preserve snapshot verbatim (`VARCHAR(160)`). |
| 6 | `grantedAt` | `"2026-11-04T09:20:00.000Z"` | `grantedAt` & `createdAt` | Parse ISO-8601 UTC timestamp (`TIMESTAMP(3)`). |
| — | *(Derived)* | — | `datasetId`, `ownerId`, `policyVersionId`, `scope`, `status`, `purpose` | `datasetId = parent.id`; `ownerId = resolvedParentOwnerId`; `policyVersionId = v1.0-legacy-json.id`; `scope = 'CLINICAL_REVIEW'`; `status = 'ACTIVE'`; `purpose = 'Migrated explicit data-owner clinical access grant'`. |

### 2.3 Nested `accessHistory[]` Mapping (7 Fields -> `EegAccessAuditLog`)

**Critical Audit Observation**: JSON `accessHistory[]` entries do **NOT** contain `actorUserId` or `targetUserId`! Both must be resolved during ETL, while preserving immutable snapshot strings for historical accuracy.

| # | JSON Field | Observed Example | Target Column (`EegAccessAuditLog`) | Transformation Rule |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `id` | `"hist-01"` .. `"hist-04"` | `legacyEntryId` | Store in `legacyEntryId` (`UNIQUE VARCHAR(80)`) for idempotent `ON CONFLICT DO NOTHING` backfill; generate new UUID for `id`. |
| 2 | `action` | `"DATASET_REGISTERED"`, `"CONSENT_GRANTED"` | `action` | Map 1:1 to `EegAuditAction` (`DATASET_REGISTERED`, `CONSENT_GRANTED`, `CONSENT_REVOKED`, `DATASET_ACCESSED`). |
| 3 | `actorUsername` | `"hoa_health"`, `"tuan_bme"` | `actorUserId` + `actorUsernameSnapshot` | Store `actorUsername` verbatim in `actorUsernameSnapshot`. Resolve `actorUserId` via `User.findUnique({ where: { username: actorUsername.toLowerCase() } })` (`null` only if deleted/unresolvable user flagged in migration report). |
| 4 | `actorDisplayName` | `"Nguyễn Thanh Hoa"` | `actorDisplayNameSnapshot` | Store verbatim (`VARCHAR(160)`). |
| 5 | `targetProfessional` *(optional)* | `"BS. CKII Nguyễn Văn Minh (@dr_minh)"` | `targetLabelSnapshot` + `targetUserId` | Store raw string in `targetLabelSnapshot`. Extract `@username` using regex `\(@([a-z0-9_]+)\)` -> resolve `targetUserId` via `User.username` lookup. |
| 6 | `timestamp` | `"2026-11-04T09:15:00.000Z"` | `occurredAt` | Parse ISO-8601 UTC timestamp. |
| 7 | `note` | `"Tải lên bản ghi điện não đồ..."` | `note` | Preserve verbatim (`VARCHAR(1000)`). |
| — | *(Derived)* | — | `datasetId`, `consentGrantId`, `metadataJson` | `datasetId = parent.id`. For `CONSENT_GRANTED`, link `consentGrantId` if matching active grant exists for `(datasetId, targetUserId, CLINICAL_REVIEW)`. Store `{ "migratedFrom": "eeg_datasets.json", "legacyId": entry.id }` in `metadataJson`. |

### 2.4 Concrete Walkthrough: `rec-01`, `rec-02`, `rec-03`

| Record | Owner Resolution | Date & Metrics Parsing | Consented Grants Created | Audit Logs Created & Legacy Gaps |
| :--- | :--- | :--- | :--- | :--- |
| **`rec-01`** | `"seed-owner-hoa"` -> lookup `"hoa_health"` -> `User.id` (Hoa) | `"04/11/2026 09:15"` -> `recordedAt = 2026-11-04T02:15:00.000Z` (ICT->UTC), `displayDate = "04/11/2026 09:15"`; `durationSec = 1122.0`; `samplingRateHz = 250`; `status = ANALYZED` | 2 `ACTIVE` grants (`CLINICAL_REVIEW`): `seed-dr-minh` -> `dr_minh`, `seed-prof-lan` -> `prof_lan` | `hist-01` (`DATASET_REGISTERED`, actor `hoa_health`), `hist-02` (`CONSENT_GRANTED`, target `@dr_minh`, linked to `dr_minh` grant). *Note: `prof_lan` grant has no corresponding `hist-*` entry in JSON; do not fabricate an audit row, record migration note in `metadataJson` if desired.* |
| **`rec-02`** | `"seed-owner-hoa"` -> lookup `"hoa_health"` -> `User.id` (Hoa) | `"31/10/2026 22:40"` -> `recordedAt = 2026-10-31T15:40:00.000Z`, `displayDate = "31/10/2026 22:40"`; `durationSec = 2700.0`; `samplingRateHz = 500`; `status = REVIEW_PENDING` | 1 `ACTIVE` grant (`CLINICAL_REVIEW`): `seed-dr-minh` -> `dr_minh` | `hist-03` (`CONSENT_GRANTED`, target `@dr_minh`). **Gap**: Missing `DATASET_REGISTERED` entry in JSON (`rec-02` starts directly at `hist-03`). **Rule**: Do NOT synthesize a fake `DATASET_REGISTERED` row inside `EegAccessAuditLog`; preserve exact `hist-03` (`4` source -> `4` destination audit rows total), log `rec-02` under `missingGenesisEvents` in `_migration_audit_report.json` for clinical/audit transparency, and derive `EegDataset.createdAt` from `2026-10-31T15:40:00.000Z` (`recordedAt`). |
| **`rec-03`** | `"seed-owner-tuan"` -> lookup `"tuan_bme"` -> `User.id` (Tuan) | `"28/10/2026 14:20"` -> `recordedAt = 2026-10-28T07:20:00.000Z`, `displayDate = "28/10/2026 14:20"`; `durationSec = 730.0`; `samplingRateHz = 250`; `status = RAW_RECORDING` | 1 `ACTIVE` grant (`CLINICAL_REVIEW`): `seed-prof-lan` -> `prof_lan` | `hist-04` (`CONSENT_GRANTED`, target `@prof_lan`). **Gap**: Missing `DATASET_REGISTERED` entry in JSON (`rec-03` starts directly at `hist-04`). **Rule**: Do NOT synthesize a fake `DATASET_REGISTERED` row inside `EegAccessAuditLog`; preserve exact `hist-04`, log `rec-03` under `missingGenesisEvents` in `_migration_audit_report.json` for clinical/audit transparency, and derive `EegDataset.createdAt` from `recordedAt` (`2026-10-28T07:20:00.000Z`). |

*Mixed Date Format Note*: Seeded records (`rec-01..03`) use `"DD/MM/YYYY HH:mm"`, whereas runtime `createPersonalDataset()` (`eeg-access.service.ts:341`) calls `new Date().toLocaleDateString('vi-VN')`, yielding `"D/M/YYYY"` or `"DD/MM/YYYY"` without time. Both patterns MUST be supported by the ETL parser, while `displayDate` preserves the exact original string for UI parity.

### 2.5 Store 1 Invalid / Exceptional / Quarantine Handling Matrix

| # | Anomaly / Failure Mode | Detection Rule | Handling & Quarantine Policy |
| :-: | :--- | :--- | :--- |
| 1 | **Non-UUID synthetic IDs** (`seed-owner-hoa`, `seed-dr-minh`, `seed-prof-lan`, `seed-owner-tuan`) | `!isUuid(id)` | Expected for seeded JSON: resolve to real `User.id` via `ownerUsername` / `consentedProfessionals[].username`. Quarantine only if username lookup fails. |
| 2 | **Unresolvable owner username** | `User.findUnique(ownerUsername)` returns `null` | **HARD QUARANTINE**: Cannot violate `EegDataset.ownerId NOT NULL`. Write full record JSON to `quarantine/eeg_datasets_rejected.json` with reason `OWNER_USER_NOT_FOUND` and alert operator. |
| 3 | **Unresolvable grantee username** | `User.findUnique(grantee.username)` returns `null` | Quarantine only that `consentedProfessionals[]` element (`GRANTEE_USER_NOT_FOUND`); still migrate parent `EegDataset` so owner does not lose their clinical recording. |
| 4 | **Unverified grantee profile** | Target `User` has no `ProfessionalProfile` with `verificationStatus = 'VERIFIED'` | Migrate grant as `status = 'REVOKED'` (or quarantine grant for security review) with `revocationReason = 'MIGRATION_SECURITY_HOLD: Grantee lacks VERIFIED ProfessionalProfile'` and emit `SECURITY_REVIEW_REQUIRED` warning. Never grant active clinical access to an unverified user. |
| 5 | **Duplicate dataset `id` in JSON array** | Same `rec.id` appears `> 1` time | Deduplicate deterministically or fail fast in pre-flight check (`DUPLICATE_DATASET_ID`); quarantine secondary occurrence for manual diff inspection. |
| 6 | **Duplicate `hist-*` IDs (`accessHistory[].id`)** | Same `entry.id` across or within datasets | Check `legacyEntryId` uniqueness before insert: if identical payload, skip via `ON CONFLICT ("legacyEntryId") DO NOTHING`; if payload differs, quarantine conflicting entry (`DUPLICATE_LEGACY_AUDIT_ID`) and generate deterministic suffix only after operator review. |
| 7 | **Unparseable `date` strings** | Fails `DD/MM/YYYY[ HH:mm]` and ISO-8601 parsing | Keep raw value in `EegDataset.displayDate`, set `recordedAt = null`, log `WARN_UNPARSEABLE_DISPLAY_DATE` (non-blocking). |
| 8 | **Unknown `status` or `action` enum values** | Value not in `EegDatasetStatus` / `EegAuditAction` | **QUARANTINE** affected dataset or audit entry (`UNKNOWN_ENUM_VALUE`); never coerce silently to a permissive status. |
| 9 | **Malformed JSON file** | `JSON.parse()` throws or root is not an Array | **ABORT** migration batch immediately with non-zero exit code (`INVALID_JSON_SYNTAX`) before opening DB write transaction. |
| 10 | **`accessHistory.length > 100`** | Array exceeds legacy `MAX_ACCESS_HISTORY_ENTRIES = 100` (`eeg-access.service.ts:45, 58-62`) | **NEVER TRUNCATE!** Insert **100%** of `accessHistory[]` entries into `EegAccessAuditLog` to preserve full forensic audit trail; apply `TAKE 100` only at the API DTO projection layer (§4.1). |
| 11 | **Dangling `datasetId` in SQL tables** | `NeuralTrainingSample`, `DataBankListing`, or `ConsultationTicket` has `datasetId` not in `EegDataset` | Detected during Stage 7/8 pre-5D audit (`LEFT JOIN EegDataset WHERE EegDataset.id IS NULL`). Quarantine/report dangling IDs and block Phase 5D FK migration until resolved (either by creating archived stub or nulling approved orphan). |

---

## 3. Store 2: `server/storage/state/communities.json`

* **Verified Snapshot**: `4,064 bytes`, `6` community records (`comm-01` through `comm-06`).
* **Source Service**: `server/src/modules/communities/communities.service.ts` (`L8-341`).

### 3.1 Field-by-Field Mapping (All 13 JSON Keys)

| # | JSON Field | Observed Example (`comm-01`) | Target Table.Column | Transformation & Normalization Rule |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `id` | `"comm-01"` .. `"comm-06"` | `Community.id` | Preserve verbatim (`VARCHAR(80)` PK). |
| 2 | `code` | `"BRD-NEURO-01"` | `Community.code` | Trim, uppercase (`UNIQUE VARCHAR(40)`). |
| 3 | `name` | `"Hội Thần kinh học Lâm sàng..."` | `Community.name` | Trim (`VARCHAR(200)`). |
| 4 | `description` | `"Diễn đàn hội chẩn..."` | `Community.description` | Preserve full text (`@db.Text`). |
| 5 | `category` | `"clinical"`, `"research"`, `"patient"`, `"general"` | `Community.category` | Map lowercase JSON string to uppercase `CommunityCategory` enum: `'clinical' -> CLINICAL`, `'research' -> RESEARCH`, `'patient' -> PATIENT`, `'general' -> GENERAL`. |
| 6 | `specialtyLabel` | `"Thần kinh Lâm sàng · Video-EEG"` | `Community.specialtyLabel` | Trim (`VARCHAR(160)`). |
| 7 | `baseMembersCount` | `410`, `288`, `178`, `1238`, `890`, `649` | `Community.baseMembersCount` | Integer `>= 0` (`CHECK` constraint `community_non_negative_counts`). |
| 8 | `discussionsCount` | `185`, `94`, `62`, `420`, `230`, `115` | `Community.discussionsCount` | Integer `>= 0`. |
| 9 | `activeProtocolsCount` | `6`, `9`, `4`, `2`, `3`, `1` | `Community.activeProtocolsCount` | Integer `>= 0`. |
| 10 | `isVerifiedOnly` | `true` / `false` | `Community.isVerifiedOnly` | Strict boolean. |
| 11 | `leadInstitution` | `"BV Bạch Mai & ĐH Y Hà Nội"` | `Community.leadInstitution` | Trim (`VARCHAR(200)`). |
| 12 | `memberUsernames[]` | `["dr_minh", "prof_lan"]` | `CommunityMember` rows | Resolve each username (lowercased) to `User.id` -> merge into deduplicated `Set<userId>`. |
| 13 | `memberUserIds[]` | `[]` (or UUID array at runtime) | `CommunityMember` rows | Validate each UUID exists in `User.id` -> merge into the same deduplicated `Set<userId>`. |

### 3.2 Exact Member Reconciliation & Bug Elimination Analysis

In the legacy JSON service (`communities.service.ts:242-256, 315-316`):
* `toDto()` calculates `dynamicMembers = new Set([...memberUsernames, ...memberUserIds]).size` and `membersCount = baseMembersCount + dynamicMembers`.
* If a user appears in **both** `memberUsernames` (seeded username `"dr_minh"`) and `memberUserIds` (a UUID), `new Set([...])` double-counts that single user as 2 members! To work around this, `joinCommunity()` (`L315-316`) executes `rec.memberUsernames.add(user.username.toLowerCase()); rec.memberUserIds.delete(user.id);`, deleting the immutable `userId` in favor of a mutable `username` string—creating silent membership drift if a username ever changes or if legacy JSON was edited manually.
* **PostgreSQL Reconciliation Rule**:
  1. Resolve every username in `memberUsernames[]` -> `User.id`.
  2. Verify every UUID in `memberUserIds[]` -> `User.id`.
  3. Union both into a single deduplicated `Set<string>` of canonical `userId`s (`UNIQUE (communityId, userId)` on `CommunityMember`).
  4. Insert one `CommunityMember` row per `userId` with `role = 'MEMBER'` and `joinedAt = migrationBatchTimestamp`.
  5. Compute `membersCount = community.baseMembersCount + COUNT(CommunityMember WHERE communityId = community.id)`.

| Community ID | `code` | `category` -> Enum | `isVerifiedOnly` | `baseMembersCount` | Resolved `CommunityMember` Users | Final `membersCount` |
| :--- | :--- | :--- | :-: | :-: | :--- | :-: |
| `comm-01` | `BRD-NEURO-01` | `CLINICAL` | `true` | `410` | `dr_minh`, `prof_lan` (2 rows) | `412` |
| `comm-02` | `LAB-BCI-02` | `RESEARCH` | `true` | `288` | `prof_lan` (1 row) | `289` |
| `comm-03` | `BRD-PNES-03` | `CLINICAL` | `true` | `178` | `[]` (0 rows) | `178` |
| `comm-04` | `COM-CARE-04` | `PATIENT` | `false` | `1238` | `dr_minh`, `hoa_health` (2 rows) | `1240` |
| `comm-05` | `COM-SLEEP-05` | `GENERAL` | `false` | `890` | `[]` (0 rows) | `890` |
| `comm-06` | `COM-BRAIN-06` | `GENERAL` | `false` | `649` | `tuan_bme` (1 row) | `650` |

### 3.3 Store 2 Invalid / Exceptional / Quarantine Handling Matrix

| # | Anomaly / Failure Mode | Detection Rule | Handling & Quarantine Policy |
| :-: | :--- | :--- | :--- |
| 1 | **Unknown `category`** | Not in `['clinical', 'research', 'patient', 'general']` | **QUARANTINE** community object (`UNKNOWN_COMMUNITY_CATEGORY`); do not coerce. |
| 2 | **Negative counts** | `baseMembersCount < 0`, `discussionsCount < 0`, or `activeProtocolsCount < 0` | **QUARANTINE** (`NEGATIVE_COUNTER_VIOLATION`); prevented at DB layer by `community_non_negative_counts`. |
| 3 | **Duplicate `code`** | Two objects share the same `code` (case-insensitive) | Fail pre-flight validation (`DUPLICATE_COMMUNITY_CODE`) and quarantine duplicate entry. |
| 4 | **Unresolvable username in `memberUsernames`** | `User.findUnique(username)` returns `null` | Quarantine only that membership element (`MEMBER_USER_NOT_FOUND`), log warning, and migrate the `Community` row cleanly. |
| 5 | **Unverified user inside `isVerifiedOnly = true` community** | User has no `VERIFIED` `ProfessionalProfile` | **DO NOT SILENTLY DROP!** Flag for admin compliance review (`UNVERIFIED_MEMBER_IN_RESTRICTED_COMMUNITY`) in migration audit report; quarantine that `CommunityMember` insert pending admin decision so no silent data loss or silent security bypass occurs. |
| 6 | **Missing timestamps** (`createdAt`, `updatedAt`, `joinedAt`) | Always absent in `communities.json` | Set `createdAt`, `updatedAt`, and `joinedAt` deterministically to the migration batch UTC timestamp (`migrationBatchTimestamp`) and record `{ "timestampSource": "MIGRATION_BATCH_UTC", "sourceFile": "communities.json" }` in the migration execution log/metadata. |

---

## 4. API DTO Reverse-Mapping (PostgreSQL -> Legacy Web API Contracts)

To guarantee **100% backward compatibility** without modifying frontend components or breaking integration tests during Phase 4 cutover, the Nest/Express service layer MUST serialize PostgreSQL rows back into the exact TypeScript contracts defined in `client/src/api/types.ts:55-90, 639-654`.

### 4.1 `EegDatasetRecord` DTO Reverse-Mapping

**Endpoints Covered**:
* `GET /api/eeg-datasets/my` -> `{ datasets: EegDatasetRecord[] }`
* `GET /api/eeg-datasets/workspace` -> `{ datasets: EegDatasetRecord[] }`
* `GET /api/eeg-datasets/:id` -> `{ dataset: EegDatasetRecord }`
* `POST /api/eeg-datasets` -> `201 { dataset: EegDatasetRecord }`
* `POST /api/eeg-datasets/:id/consent` -> `{ dataset: EegDatasetRecord }`
* `DELETE /api/eeg-datasets/:id/consent/:professionalIdOrUsername` -> `{ dataset: EegDatasetRecord }`
* `POST /api/qeeg/save-to-platform` -> `201 { dataset: EegDatasetRecord, sample: NeuralTrainingSample }`

| Legacy DTO Field (`EegDatasetRecord`) | PostgreSQL Source Expression | Projection / Sorting / Edge Rules |
| :--- | :--- | :--- |
| `id` | `EegDataset.id` | Exact string (`rec-01`, `rec-<8hex>`). |
| `ownerId` | `EegDataset.ownerId` | Canonical `User.id` UUID. |
| `ownerUsername` | `EegDataset.owner.username` | Joined from `User`. |
| `patientCode` | `EegDataset.patientCode` | Verbatim masked string. |
| `title` | `EegDataset.title` | Verbatim string. |
| `date` | `EegDataset.displayDate` | Preserves `"DD/MM/YYYY HH:mm"` or `"D/M/YYYY"` expected by UI cards. |
| `duration` | `EegDataset.durationLabel` | Preserves localized duration string. |
| `samplingRate` | `EegDataset.samplingRateLabel` | Preserves `"250 Hz"`, `"500 Hz"`. |
| `channelsCount` | `EegDataset.channelsCount` | Integer. |
| `montage` | `EegDataset.montage` | Verbatim string. |
| `filter` | `EegDataset.filterConfig` | Mapped back to JSON key `filter`. |
| `status` | `EegDataset.status` | Map `RAW_RECORDING \| REVIEW_PENDING \| ANALYZED` (`ARCHIVED` filtered out of active lists unless explicitly requested). |
| `clinicalNote` | `EegDataset.clinicalNote` | Verbatim text. |
| `consentedProfessionals[]` | `EegConsentGrant` (`WHERE status = 'ACTIVE' AND (expiresAt IS NULL OR expiresAt > now()) AND granteeUserId IS NOT NULL`) | Project `{ userId: grant.granteeUserId, username: grant.granteeUser.username, displayName: grant.granteeUser.displayName, title: grant.granteeTitleSnapshot ?? profile.title, specialty: grant.granteeSpecialtySnapshot ?? profile.specialty, grantedAt: grant.grantedAt.toISOString() }` ordered by `grantedAt ASC`. |
| `accessHistory[]` | `EegAccessAuditLog` (`ORDER BY occurredAt DESC LIMIT 100`) | Project `{ id: log.legacyEntryId ?? log.id, action: log.action, actorUsername: log.actorUsernameSnapshot, actorDisplayName: log.actorDisplayNameSnapshot, ...(log.targetLabelSnapshot ? { targetProfessional: log.targetLabelSnapshot } : {}), timestamp: log.occurredAt.toISOString(), note: log.note }`. **Preserves legacy `MAX_ACCESS_HISTORY_ENTRIES = 100` API cap while keeping 100% of rows in PostgreSQL!** |

### 4.2 `CommunityItemDto` Reverse-Mapping

**Endpoints Covered**:
* `GET /api/communities` -> `{ communities: CommunityItem[] }` (supports `?category=` & `?q=`)
* `POST /api/communities/:id/join` -> `{ community: CommunityItem }`
* `DELETE /api/communities/:id/join` -> `{ community: CommunityItem }`

| Legacy DTO Field (`CommunityItemDto`) | PostgreSQL Source Expression | Projection / Semantics |
| :--- | :--- | :--- |
| `id` | `Community.id` | Exact string (`comm-01`..`comm-06`). |
| `code` | `Community.code` | Exact code (`BRD-NEURO-01`). |
| `name` | `Community.name` | Verbatim string. |
| `description` | `Community.description` | Verbatim string. |
| `category` | `Community.category.toLowerCase()` | Map `CLINICAL -> 'clinical'`, `RESEARCH -> 'research'`, `PATIENT -> 'patient'`, `GENERAL -> 'general'`. |
| `specialtyLabel` | `Community.specialtyLabel` | Verbatim string. |
| `membersCount` | `Community.baseMembersCount + _count.members` | Computed atomically from `CommunityMember` count (`comm-01 = 412`, `comm-02 = 289`, etc.). |
| `discussionsCount` | `Community.discussionsCount` | Integer. |
| `activeProtocolsCount` | `Community.activeProtocolsCount` | Integer. |
| `isMember` | `EXISTS(CommunityMember WHERE communityId = c.id AND userId = auth.userId)` | Boolean evaluated per authenticated viewer (`userId`), immune to username changes. |
| `isVerifiedOnly` | `Community.isVerifiedOnly` | Boolean; `POST /:id/join` enforces `assertVerifiedProfessional(auth.userId)` before inserting `CommunityMember`. |
| `leadInstitution` | `Community.leadInstitution` | Verbatim string. |

---

## 5. Client Consumer & Server Test Suite Compatibility Matrix

### 5.1 Frontend Consumers (`client/src/`)

| Client File | Endpoints / Types Consumed | Critical Fields Verified Against Reverse-Mapping |
| :--- | :--- | :--- |
| `client/src/pages/EEGHubPage.tsx` | `eegDatasetsApi.getMyDatasets()`, `getWorkspaceDatasets()`, `create()`, `grantConsent()`, `revokeConsent()` | `id`, `patientCode`, `title`, `date`, `duration`, `samplingRate`, `channelsCount`, `montage`, `filter`, `status`, `clinicalNote`, `consentedProfessionals[]`, `accessHistory[]` |
| `client/src/pages/MyHealthPage.tsx` | `eegDatasetsApi.getMyDatasets()` (`L90`) | `id`, `title`, `status`, `consentedProfessionals[]` count & summary cards |
| `client/src/pages/ProfessionalDashboardPage.tsx` | `eegDatasetsApi.getWorkspaceDatasets()` (`L95`) | `id`, `title`, `ownerUsername`, `status`, `consentedProfessionals[]` |
| `client/src/pages/ConsultationsPage.tsx` | `eegDatasetsApi.getMyDatasets()` (`L282`) | `id`, `patientCode`, `title` for consultation dataset selector |
| `client/src/features/eeg/DataBankMarketplacePanel.tsx` | `eegDatasetsApi.getMyDatasets()` (`L93, L594`) | `id`, `patientCode`, `title` + ownership check (`assertDatasetOwnershipForListing`) |
| `client/src/features/eeg/QeegStudioPanel.tsx` | `POST /api/qeeg/save-to-platform`, `eegDatasetsApi.grantConsent()` (`L2153, L2925, L2993`) | Returned `{ dataset, sample }` shape (`dataset.id`, `dataset.patientCode`, `dataset.consentedProfessionals`) |
| `client/src/pages/CommunitiesPage.tsx` | `communitiesApi.list()`, `join()`, `leave()` (`L116, L126, L128`) | All 12 `CommunityItem` keys (`id`, `code`, `name`, `description`, `category` lowercase, `specialtyLabel`, `membersCount`, `discussionsCount`, `activeProtocolsCount`, `isMember`, `isVerifiedOnly`, `leadInstitution`) |
| `client/src/pages/SearchPage.tsx` | `communitiesApi.list({ q })` (`L81`) | Case-insensitive filter across `name`, `description`, `specialtyLabel`, `code` + `CommunityItem` DTO |

### 5.2 Server Integration Test Suites (`server/tests/`)

| Test Suite | Endpoints & Invariants Tested | PostgreSQL Design Verification |
| :--- | :--- | :--- |
| `verification.test.ts` (`L627-734`) | `GET /api/eeg-datasets/workspace`, `POST /api/eeg-datasets`, `GET /:id`, `POST /:id/consent`, `DELETE /:id/consent/:target` | Unconsented verified doctor receives `403 EEG_CONSENT_REQUIRED`; consented doctor receives dataset & triggers `DATASET_ACCESSED` in `EegAccessAuditLog`; revocation flips `EegConsentGrant.status = 'REVOKED'` (`revokedAt != null`) so re-granting later succeeds cleanly under `uq_eeg_consent_active_grant` partial unique index. |
| `unified_architecture.test.ts` (`L46-71`) | `GET /api/communities`, `POST /:id/join`, `DELETE /:id/join` | Non-verified user rejected from `isVerifiedOnly = true` (`comm-01`), allowed in open (`comm-05`); verified doctor joins/leaves `comm-01` with accurate `membersCount` and `isMember`. |
| `unified_eeg_and_startup_pillars.test.ts` (`L265+`) | `GET /api/eeg-datasets/my` + `DataBankListing` / `ConsultationTicket` linkage | `EegDataset.id` matches `'rec-01'..'rec-03'` and `'rec-<8hex>'`; `assertDatasetOwnershipForListing` enforces owner check without writing a `DATASET_ACCESSED` audit row. |
| `phase3_eeg_integrity_and_consent.test.ts` (`L219+`) | `POST /api/eeg-datasets`, `POST /api/qeeg/save-to-platform`, consent lifecycle | `createPersonalDataset()` starts with `consentedProfessionals = []` and 1 `DATASET_REGISTERED` audit log; `TRUNCATE TABLE ... CASCADE` in `helpers.ts:26` resets all tables cleanly without triggering `trg_immutable_eeg_access_audit_log`. |
| `full_system_verification.test.ts` (`L241-379`) | End-to-end workspace, communities join, EEG creation, multi-professional consent & revocation | Preserves exact status codes (`200`, `201`, `403`), response envelope (`{ dataset }`, `{ datasets }`, `{ community }`, `{ communities }`), and `accessHistory` order (`ORDER BY occurredAt DESC`). |
