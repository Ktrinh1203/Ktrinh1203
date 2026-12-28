# Phase 5D-D Data Consistency & Cross-Store Parity Matrix (Scope B)

- **Phase:** `5D-D` (Pre-Cutover Deep Audit & Readiness Assessment)
- **Audit Date:** `2026-12-26`
- **Audit Mode:** `STRICTLY READ-ONLY` (PostgreSQL `pbl4_web` / `pbl4_web_test` stopped; zero SQL executed; zero source/state/backup files modified)
- **Scope Covered:** Scope B — JSON ↔ PostgreSQL Schema/Semantic Mapping, Non-Reversible Divergences, Timezone/Default/Casing Traps, Migration Skew (`pbl4_web` vs `pbl4_web_test`), and Post-C2.3 Target Row Distribution
- **Final Gate Decision:** **`NOT READY`**

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `NOT READY`**

Cross-store static inspection of [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json), [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma), all 9 migration SQL files, and Phase 5D backup/rehearsal catalogs establishes **6 canonical findings** in Scope B (**2 `HIGH`**, **2 `MEDIUM`**, **2 `INFORMATIONAL`**):

- **`F-003` (`HIGH`):** Live `pbl4_web` remains at **8 migrations / 36 tables** (all 7 Phase 5A tables absent), whereas `pbl4_web_test` has **9 migrations / 43 tables** (`0` rows in `EegDataset` and `Community`).
- **`F-010` (`HIGH`):** Asymmetric deidentification attestation defaults — `EegDataset.deidentifiedAttested` defaults to `false` and is never set by `PrismaEegDatasetRepository.createWithTransaction`, while `NeuralTrainingSample.deidentifiedConfirmed` has an unsafe `@default(true)` at the DB level.
- **`F-017` (`MEDIUM`):** All **93** datetime columns across 9 migrations are `TIMESTAMP(3)` (`timestamp without time zone`) with **0** `TIMESTAMPTZ` columns, while `postgresql.conf` sets `timezone = 'Asia/Bangkok'` (+07:00) and Prisma JS writes UTC — creating a 7-hour skew risk on SQL `CURRENT_TIMESTAMP` defaults.
- **`F-024` (`MEDIUM`):** Seven documented non-reversible or semantic divergences between JSON state files and PostgreSQL models (`seed-*` non-UUID IDs, missing `DATASET_REGISTERED` on `rec-02`/`rec-03`, `DD/MM/YYYY HH:mm` vs `vi-VN` date-only strings, `memberUserIds: []` / `memberUsernames` drift, static `baseMembersCount`, missing community timestamps, and `CommunityCategory` casing).
- **`F-029` (`INFORMATIONAL`):** `source_pbl4_web_catalog.json` records `User: 7` (count only), so exact presence of `hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan` in `pbl4_web` is inferred from `seed.ts` and staging `quarantined: 0`.
- **`F-030` (`INFORMATIONAL`):** Intentional legacy/polymorphic string IDs (`referenceId`, `providerTxId`, `legacyEntryId`), `seed.ts` intentionally skipping Phase 5A tables, and Phase 5D-C2.3 neutralization of 3 `NeuralTrainingSample` target orphans (`15` total -> `4` valid refs, `11` `NULL`, `0` remaining target orphans).

---

## 2. Verified Baseline Checksums (Disk-Verified on `2026-12-26`) [Verified Fact]

### 2.1 Active JSON State Files (`server/storage/state/`)

| File Path | Byte Size | Lowercase SHA-256 | Record Summary |
| :--- | ---: | :--- | :--- |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | `3` records (`rec-01`, `rec-02`, `rec-03`); `4` grants; `4` audit entries |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | `6` records (`comm-01`..`comm-06`); `6` `memberUsernames` refs; `0` `memberUserIds` |

### 2.2 Phase 5D-C2.2 Backup Bundle (`server/storage/backups/phase5d_c2_2_20261226T041606Z/`)

| Artifact Path (Relative to Backup Dir) | Byte Size | Lowercase SHA-256 |
| :--- | ---: | :--- |
| [archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json) | `1,918` | `b1938bef2d32a387deb26067c8384d55efcb60c1537ace88eceb09e13be7d560` |
| [historical_orphans/ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md) | `2,017` | `4526732dbdb1daffd668118bf6157180deb7dc428639d7d17b9f3ae07394f03e` |
| [historical_orphans/historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) | `501,764` | `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687` |
| [historical_orphans/manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) | `2,256` | `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065` |
| [historical_orphans/SHA256SUMS.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/SHA256SUMS.txt) | `342` | `f8f179f0c1d200b6622157c83890d4c23bfbfd4910884872d66f07b875d9a898` |
| [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) | `294,876` | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` |
| [pg_ctl_server.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_ctl_server.log) | `1,640` | `542332ecb40d32cb7e7f69244b8c431a19dbacf1f09bc28269a1e4e66a6ee53f` |
| [pg_restore_list.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_restore_list.txt) | `20,000` | `8b873fa5d4afadc419890a1dfdd5e45383428cfd7b2dabee861d2cafe55faa16` |
| [pg_restore_verbose.log](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pg_restore_verbose.log) | `19,280` | `3c4de0309e7fb155c8d897e9380e18523b8f0ba7027970a2a2e73aba5b90e768` |
| [restore_check_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_check_catalog.json) | `71,597` | `c2007d5a5f258d6566bc34e21285f02da3944ea3fd3c82bd8e89f74bec97105a` |
| [restore_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/restore_validation_report.json) | `5,118` | `02875c9cbca8a34f3b8bfbcf3c09dcbc26ec243a709a751d2c01cefdfbcb243d` |
| [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json) | `71,572` | `f05dc718f24e4f7af0d33f6979c55db2f193be32a5ae1687d6c21113efc3e661` |

---

## 3. Field-by-Field JSON ↔ PostgreSQL Mapping Matrices [Verified Fact]

### 3.1 `EegDataset` (`eeg_datasets.json` ↔ `schema.prisma:1100-1138`)

| JSON Field | JSON Sample / Format | PostgreSQL Column (`EegDataset`) | Mapping / Transformation | Parity & Semantic Divergence |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `"rec-01"` .. `"rec-03"` (`VarChar(80)`) | `id` (`@id @db.VarChar(80)`) | Direct 1:1 | Compatible; new records use `rec-<8-hex>` |
| `ownerId` | `"seed-owner-hoa"`, `"seed-owner-tuan"` | `ownerId` (`@db.Uuid`) | Resolved via `ownerUsername` -> `User.id` | **Non-reversible (`F-024`):** JSON uses synthetic `seed-*` strings; PG uses UUID |
| `ownerUsername` | `"hoa_health"`, `"tuan_bme"` | `owner.username` (via FK `ownerId`) | Joined from `User` | Compatible if username exists in `User` |
| `patientCode` | `"BN-****84 (Ẩn danh)"` | `patientCode` (`VarChar(80)`) | Direct 1:1 | Compatible |
| `title` | Vietnamese clinical title | `title` (`VarChar(200)`) | Direct 1:1 | Compatible |
| `date` | `"04/11/2026 09:15"` (`DD/MM/YYYY HH:mm`) | `displayDate` (`VarChar(40)`) + `recordedAt` (`TIMESTAMP(3)?`) | `mapDatasetRowToDomain` reads `row.displayDate` | **Format drift (`F-024`):** Seed uses `DD/MM/YYYY HH:mm`, whereas `eeg-access.service.ts:205` generates date-only `toLocaleDateString('vi-VN')` |
| `duration` | `"18 phút 42 giây"`, `"45 phút"` | `durationLabel` (`VarChar(60)`) + `durationSec` (`Float?`) | `parseDurationSec` (`L38-L55`) | Non-matching strings store `durationSec = null` |
| `samplingRate` | `"250 Hz"`, `"500 Hz"` | `samplingRateLabel` (`VarChar(40)`) + `samplingRateHz` (`Int?`) | `parseSamplingRateHz` (`L57-L62`) | Non-matching strings store `samplingRateHz = null` |
| `channelsCount` | `8`, `16` | `channelsCount` (`Int`) | Direct (`CHECK > 0`) | Compatible |
| `montage` | `"Hệ thống quốc tế 10-20..."` | `montage` (`VarChar(200)`) | Direct 1:1 | Compatible |
| `filter` | `"0.5 - 70 Hz..."` | `filterConfig` (`VarChar(160)`) | Direct 1:1 | Compatible |
| `status` | `ANALYZED`, `REVIEW_PENDING`, `RAW_RECORDING` | `status` (`EegDatasetStatus`) | Direct enum match | Compatible |
| `clinicalNote` | Clinical summary text | `clinicalNote` (`Text`) | Direct 1:1 | Compatible |
| *(Absent in JSON)* | *(N/A)* | `deidentifiedAttested` (`Boolean @default(false)`) | Never set in `createWithTransaction` (`L257-L276`) | **Defect (`F-010`):** Remains `false` even for attested qEEG platform saves |
| *(Absent in JSON)* | *(N/A)* | `sourceOrigin`, `deletedAt`, `createdAt`, `updatedAt` | Defaults `PLATFORM` / `null` / `now()` | JSON lacks soft-delete and audit timestamps (`TIMESTAMP(3)` UTC/Bangkok risk, `F-017`) |

### 3.2 `ConsentPolicyVersion` & `EegConsentGrant` (`consentedProfessionals[]` ↔ `schema.prisma:1140-1186`)

| JSON Field (`consentedProfessionals[]`) | JSON Sample / Format | PostgreSQL Table.Column | Mapping / Transformation | Parity & Semantic Divergence |
| :--- | :--- | :--- | :--- | :--- |
| `userId` | `"seed-dr-minh"`, `"seed-prof-lan"` | `EegConsentGrant.granteeUserId` (`@db.Uuid?`) | Resolved via `username` -> `User.id` | **Non-reversible (`F-024`):** JSON uses `seed-*`; PG uses UUID |
| `username` | `"dr_minh"`, `"prof_lan"` | `granteeUser.username` (via FK) | Joined from `User` | Compatible |
| `displayName` | `"BS. CKII Nguyễn Văn Minh"` | `granteeUser.displayName` (via FK) | Joined from `User` | Dynamic PG user rename changes returned `displayName` |
| `title` / `specialty` | `"Bác sĩ Chuyên khoa II..."` | `granteeTitleSnapshot` / `granteeSpecialtySnapshot` | Snapshot at grant or fallback to `VERIFIED` profile | Compatible |
| `grantedAt` | `"2026-11-04T09:20:00.000Z"` | `EegConsentGrant.grantedAt` (`TIMESTAMP(3)`) | ISO-8601 ↔ `Date` | `TIMESTAMP(3)` strips TZ offset (`F-017`) |
| *(Absent in JSON)* | *(N/A)* | `ConsentPolicyVersion` (`v1.0-legacy-json`) | Upserted by `ensureDefaultPolicyVersion` (`L156-L170`) | Synthetic SHA-256 policy anchor required by `EegConsentGrant.policyVersionId` |
| *(Absent in JSON)* | *(N/A)* | `scope`, `purpose`, `status`, `expiresAt`, `revokedAt`, `revokedByUserId`, `revocationReason` | `grantConsent` hardcodes `CLINICAL_REVIEW` & `expiresAt: null` | **Gap (`F-002`):** No API/repo write path for `AI_TRAINING` / `MARKETPLACE_LISTING` / `expiresAt` |

### 3.3 `EegAccessAuditLog` (`accessHistory[]` ↔ `schema.prisma:1188-1212`)

| JSON Field (`accessHistory[]`) | JSON Sample / Format | PostgreSQL Column (`EegAccessAuditLog`) | Mapping / Transformation | Parity & Semantic Divergence |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `"hist-01"`..`"hist-04"` | `legacyEntryId` (`@unique`) + `id` (`@db.Uuid`) | `log.legacyEntryId ?? log.id` | Reversible via `legacyEntryId` |
| `action` | `DATASET_REGISTERED`, `CONSENT_GRANTED` | `action` (`EegAuditAction`) | Filtered to 4 legacy actions (`L29-L34`) | **Genesis gap (`F-024`):** `rec-02` and `rec-03` in `eeg_datasets.json` lack `DATASET_REGISTERED` entries |
| `actorUsername` / `actorDisplayName` | `"hoa_health"` / `"Nguyễn Thanh Hoa"` | `actorUsernameSnapshot` / `actorDisplayNameSnapshot` + `actorUserId` | Resolved via username to UUID | Immutable snapshot preserved |
| `targetProfessional` | `"BS. CKII Nguyễn Văn Minh (@dr_minh)"` | `targetLabelSnapshot` + `targetUserId` + `consentGrantId` | Joined / snapshot | Secondary grants in batch `revokeConsent` lack `consentGrantId` log (`F-014`) |
| `timestamp` | `"2026-11-04T09:15:00.000Z"` | `occurredAt` (`TIMESTAMP(3)`) | ISO-8601 ↔ `Date` | Bounded to 100 entries in JSON vs unbounded in PG (`F-013`) |

### 3.4 `Community` & `CommunityMember` (`communities.json` ↔ `schema.prisma:1245-1279`)

| JSON Field | JSON Sample / Format | PostgreSQL Column | Mapping / Transformation | Parity & Semantic Divergence |
| :--- | :--- | :--- | :--- | :--- |
| `id`, `code`, `name`, `description` | `"comm-01"`, `"BRD-NEURO-01"`, etc. | `Community.id`, `code`, `name`, `description` | Direct 1:1 | Compatible |
| `category` | `"clinical"`, `"research"`, `"patient"`, `"general"` | `Community.category` (`CommunityCategory` enum) | Mapped via `DOMAIN_TO_PRISMA_CATEGORY` (`L13-L25`) | **Casing mismatch (`F-024`):** Lowercase in JSON/API vs UPPERCASE (`CLINICAL`, `RESEARCH`, `PATIENT`, `GENERAL`) in PG |
| `specialtyLabel`, `leadInstitution`, `isVerifiedOnly` | Strings / boolean | Same column names on `Community` | Direct 1:1 | Compatible |
| `baseMembersCount`, `discussionsCount`, `activeProtocolsCount` | `410`, `185`, `6` (synthetic) | Same column names (`CHECK >= 0`) | Direct 1:1 | **Synthetic baseline (`F-024`):** `baseMembersCount` is static seed padding alongside dynamic `CommunityMember` count |
| `memberUsernames` | `["dr_minh", "prof_lan"]` (`6` refs total) | `CommunityMember.userId` -> `User.username` | Joined via `COMMUNITY_INCLUDE` | **Structural drift (`F-024`):** JSON stores usernames; `communities.json` has `memberUserIds: []` across all 6 records; `JsonCommunityRepository.addMember` (`L434`) actively deletes `user.id` |
| *(Absent in JSON)* | *(N/A)* | `Community.createdAt`, `updatedAt`, `CommunityMember.joinedAt` | PG `now()` | **Missing timestamps (`F-024`):** JSON lacks creation/join timestamps |

---

## 4. Migration Skew & Post-C2.3 Data State (`pbl4_web` vs `pbl4_web_test`) [Verified Fact]

| Database / Artifact | Schema State | Applied Migrations | Table Count | Phase 5A Tables Present? | `NeuralTrainingSample` / Target State |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `pbl4_web` ([source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json)) | Pre-Phase-5A | `8` (latest `20261119000000_hardware_devices_and_telemetry`, `L1855`) | `36` (`35` models + `_prisma_migrations`) | **NO** (`0` of `7` Phase 5A tables) | `15` rows (`phase5dc23_stageB_audit.json:L73-L91`): `rec-01: 1`, `rec-02: 2`, `rec-03: 1`, `NULL: 11` (`8` baseline + `3` C2.3 remediated orphans `4e5e8efd...`, `6f517cf1...`, `ecfecca8...`), `0` remaining target orphans |
| `pbl4_web_test` (`phase5dc23_stageB_audit.json:L243-L259`, `pre_rehearsal_db_baselines.json:L8-L9,L82-L85`) | Phase 5A applied | `9` (includes `20261225183000_add_eeg_governance_and_communities`) | `43` (`42` models + `_prisma_migrations`) | **YES** (`EegDataset: 0`, `Community: 0` empty) | Unseeded Phase 5A tables; `seed.ts` skips Phase 5A |

- **Additional pre-Phase-5D `pbl4_web` child counts (`fk_readiness_report.json:L90-L129`, `source_pbl4_web_catalog.json:L22`):**
  - `DataBankListing`: `5` rows (`3` non-null `datasetId` matching `rec-01..03`, `2` `NULL`).
  - `ConsultationTicket`: `4` rows (`3` non-null `datasetId` matching `rec-01..03`, `1` `NULL`).
  - `DeviceRecordingSession`: `2` rows (`datasetId` column does not exist).
  - `HealthCheckIn`: `9` rows (`neuralSampleId` orphan/null counts **UNKNOWN** in static catalogs).

---

## 5. Canonical Finding Register (Scope B)

### `F-003` (`HIGH`) — `pbl4_web` (8/36) vs `pbl4_web_test` (9/43) Migration & Schema Skew
- **File path:** [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json#L4-L42), [20261225183000_add_eeg_governance_and_communities/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql)
- **Function/model/route/SQL object:** `_prisma_migrations`, Phase 5A tables (`EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `EegRawArtifact`, `Community`, `CommunityMember`)
- **Line numbers:** `source_pbl4_web_catalog.json:L4-L42,L1855`
- **Actual observed behavior:** `pbl4_web` only has 8 migrations (36 tables) and zero Phase 5A tables, whereas `schema.prisma` and `pbl4_web_test` have 9 migrations (43 tables). Running `shadow_verify` or `postgres` against `pbl4_web` today fails immediately on `validateStateStoreStartup`.
- **Risk classification:** `HIGH`
- **Recommended remediation:** Execute `prisma migrate deploy` on `pbl4_web` during the controlled cutover window after backup and preflight, followed by deterministic JSON-to-PG import and checksum reconciliation.

### `F-010` (`HIGH`) — `EegDataset.deidentifiedAttested` vs `NeuralTrainingSample.deidentifiedConfirmed` Default Divergence
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1117), [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L257-L276)
- **Function/model/route/SQL object:** `NeuralTrainingSample.deidentifiedConfirmed`, `EegDataset.deidentifiedAttested`, `PrismaEegDatasetRepository.createWithTransaction`
- **Line numbers:** `schema.prisma:L868,L1117`; `prisma-eeg-dataset.repository.ts:L257-L276`
- **Actual observed behavior:** `NeuralTrainingSample.deidentifiedConfirmed` defaults to `true` (fail-open if omitted in Prisma writes), whereas `EegDataset.deidentifiedAttested` defaults to `false` (fail-closed) and is never set to `true` by `createWithTransaction` even when `saveQeegAnalysisToPlatform` validates `deidentifiedConfirmed === true`.
- **Risk classification:** `HIGH`
- **Recommended remediation:** Pass attestation boolean + timestamp from `qeeg-save.service.ts` into `createWithTransaction`, and flip `NeuralTrainingSample.deidentifiedConfirmed` DB default to `false`.

### `F-017` (`MEDIUM`) — 93 `TIMESTAMP(3)` Columns / 0 `TIMESTAMPTZ` + `Asia/Bangkok` vs UTC Skew
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L608), [20261118100000_fintech_ledger_and_payments/migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L69-L70)
- **Function/model/route/SQL object:** All 93 datetime columns across all 9 migrations; PG `timezone` & `log_timezone`
- **Line numbers:** `postgresql.conf:L608,L722`; `migration #7:L69-L70,L89`
- **Actual observed behavior:** All 93 temporal columns are `TIMESTAMP(3)` (zone-naive) and 0 are `TIMESTAMPTZ`. PostgreSQL session timezone is `Asia/Bangkok` (+07:00), whereas Prisma Client serializes JS `Date` values in UTC. Any SQL-side `DEFAULT CURRENT_TIMESTAMP` or `now()` in triggers/raw SQL stores +07:00 wall-clock values alongside Prisma's UTC values.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Standardize PostgreSQL server/session `timezone = 'UTC'` immediately and plan a controlled migration of temporal columns to `TIMESTAMPTZ(3)`.

### `F-024` (`MEDIUM`) — Non-Reversible JSON ↔ PG Semantic & Format Divergences
- **File path:** [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json), [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json), [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L205), [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L433-L434), [prisma-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-community.repository.ts#L13-L25)
- **Function/model/route/SQL object:** `EegDataset`, `EegAccessAuditLog`, `Community`, `CommunityMember`, `CommunityCategory`
- **Line numbers:** `eeg_datasets.json:L4-L124`; `communities.json:L7-L100`; `eeg-access.service.ts:L205`; `json-community.repository.ts:L433-L434`; `prisma-community.repository.ts:L13-L25`
- **Actual observed behavior:** Seven structural mismatches prevent lossless round-trip parity: (1) synthetic `seed-*` IDs vs UUIDs; (2) missing `DATASET_REGISTERED` on `rec-02`/`rec-03`; (3) `"DD/MM/YYYY HH:mm"` seed dates vs `toLocaleDateString('vi-VN')` date-only strings; (4) `memberUserIds: []` + `memberUsernames` array vs UUID `CommunityMember` join table; (5) synthetic `baseMembersCount` offsets (`410..1238`); (6) missing `createdAt`/`updatedAt`/`joinedAt` in JSON; (7) lowercase JSON/domain `CommunityCategory` vs UPPERCASE PG enum.
- **Risk classification:** `MEDIUM`
- **Recommended remediation:** Treat PG as canonical post-cutover, synthesize `DATASET_REGISTERED` genesis logs during backfill (or document `rec-02`/`rec-03` exception), normalize `displayDate` format, and retire JSON state once cutover stabilizes.

### `F-029` (`INFORMATIONAL`) — `pbl4_web` `User` Usernames Inferred (Not Enumerated in Catalog)
- **File path:** [source_pbl4_web_catalog.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/source_pbl4_web_catalog.json#L36), [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts#L104-L183)
- **Function/model/route/SQL object:** `User` (`hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan`)
- **Line numbers:** `source_pbl4_web_catalog.json:L36`; `seed.ts:L104,L131,L158,L183`
- **Actual observed behavior:** `source_pbl4_web_catalog.json` lists `User: 7` (row count) without enumerating usernames. Presence of all 4 JSON-referenced usernames in `pbl4_web` is inferred from `seed.ts` (7 seeded users) and staging `reconciliation_report.json` (`quarantined: 0`).
- **Risk classification:** `INFORMATIONAL`
- **Recommended remediation:** Verify exact `SELECT username, id FROM "User"` at cutover preflight before importing `eeg_datasets.json` and `communities.json`.

### `F-030` (`INFORMATIONAL`) — Intentional Legacy/External String Refs, `seed.ts` Scope & C2.3 Remediation
- **File path:** [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L729), [seed.ts](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts)
- **Function/model/route/SQL object:** `CreditTransaction.referenceId`, `PaymentOrder.providerTxId`, `EegAccessAuditLog.legacyEntryId`, `NeuralTrainingSample`
- **Line numbers:** `schema.prisma:L729,L757,L1190`
- **Actual observed behavior:** `referenceId`, `providerTxId`, and `legacyEntryId` are intentional external/legacy string identifiers; `seed.ts` intentionally does not seed Phase 5A tables; Phase 5D-C2.3 remediated 3 target orphans in `NeuralTrainingSample` (`0` remaining target orphans).
- **Risk classification:** `INFORMATIONAL`
- **Recommended remediation:** No remediation needed for intentional external IDs; keep `seed.ts` aligned if Phase 5A automated seeding is added for dev/test.

---

## 6. Epistemic Summary (Verified Facts / Inferences / Unknowns / Recommendations)

| Category | Summary |
| :--- | :--- |
| **Verified Facts** | Disk SHA-256 hashes & byte sizes of both state JSONs and all 12 files in `phase5d_c2_2_20261226T041606Z`; all 93 `TIMESTAMP(3)` / 0 `TIMESTAMPTZ` columns; 8 vs 9 migration skew; 7 JSON↔PG semantic divergences; C2.3 `NeuralTrainingSample` counts (`15` total, `4` valid, `11` `NULL`, `0` orphans). |
| **Inferences** | `User` rows for `hoa_health`, `tuan_bme`, `dr_minh`, `prof_lan` exist in `pbl4_web` based on `User: 7` in `source_pbl4_web_catalog.json`, `seed.ts`, and `quarantined: 0` in Phase 5D-A staging reconciliation. |
| **Unknowns** | Live `User` UUIDs and `HealthCheckIn.neuralSampleId` distribution in `pbl4_web` (PostgreSQL stopped; absent from static catalog). |
| **Recommendations** | Fix `F-003` (apply migration #9 to `pbl4_web` during cutover), `F-010` (wire `deidentifiedAttested`), and `F-017` (set PG `timezone = 'UTC'`), and run live username preflight (`F-029`) prior to JSON backfill. |
