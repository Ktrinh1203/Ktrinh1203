# Phase 5B JSON Data Migration Implementation Report

> **GATE STATUS: PHASE 5B REHEARSAL COMPLETE — STOP BEFORE PHASE 5C**
>
> All Phase 5B ETL tooling, immutable backup verification, dry-run/live/idempotency rehearsal runs, reconciliation checks, and rollback export validations were executed **exclusively** against an isolated disposable PostgreSQL database (`pbl4_web_phase5b_rehearsal`) and the automated test database (`pbl4_web_test`). **Zero edits** were made to `pbl4_web`, `server/storage/state/eeg_datasets.json`, `server/storage/state/communities.json`, runtime persistence services, `mobile/`, or deferred Phase 5D cross-table foreign keys.

**Document ID:** `NL-ARCH-P5B-IMPL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Rehearsal Artifact Root:** `server/storage/backups/phase5b_20261226_rehearsal/`  
**Primary Source Files:**
- [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts) (`L1-L2416`)
- [migrate-json-to-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/migrate-json-to-pg.ts) (`L1-L154`)
- [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) (`L1-L107`)
- [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts) (`L1-L108`)
- [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) (`L1-L795`)
- **Companion Reports:** [PHASE5B_DATA_RECONCILIATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5B_DATA_RECONCILIATION_REPORT.md), [PHASE5B_ROLLBACK_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5B_ROLLBACK_VALIDATION.md)

---

## 1. Executive Summary & Gate Status

Phase 5B delivers and validates the deterministic, idempotent, fail-closed JSON-to-PostgreSQL data migration pipeline bridging the legacy file-backed state stores (`eeg_datasets.json` and `communities.json`) into the six Phase 5A relational models (`ConsentPolicyVersion`, `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, and `CommunityMember`).

| Scope Dimension | Phase 5B Rehearsal Mandate | Observed Verification State | Gate Status |
| :--- | :--- | :--- | :--- |
| **Target Rehearsal Database** | Isolated disposable DB (`pbl4_web_phase5b_rehearsal`) | PostgreSQL 16.14, UTF-8 / `C`, 9 migrations via `prisma migrate deploy`, seeded via `prisma/seed.ts`, dropped cleanly post-rehearsal | **PASS** |
| **Primary Development DB (`pbl4_web`)** | Zero schema or row mutations; hard-blocked in guard | Verified read-only before, mid-rehearsal, and after: `8` `_prisma_migrations` rows, `36` `public` tables | **PASS** |
| **Automated Test DB (`pbl4_web_test`)** | Hard-blocked from CLI tools; used only by Vitest | CLI child-process test confirmed refusal (`FORBIDDEN_TARGET_DATABASE`); `9` migrations / `43` tables; `0` rows touched by rehearsal CLI | **PASS** |
| **Legacy JSON State Files** | Zero modifications to active runtime files | `eeg_datasets.json` (`4,976 B`) and `communities.json` (`4,064 B`) share identical SHA-256 checksums before, in backup, and after all runs | **PASS** |
| **Runtime Persistence & Feature Flags** | Keep JSON `Map` stores active; no Phase 5C cutover | `eeg-access.service.ts` and `communities.service.ts` remain on JSON persistence; `MAX_ACCESS_HISTORY_ENTRIES = 100` untouched | **PASS** |
| **`mobile/` & Phase 5D FKs** | Zero edits to `mobile/` or deferred cross-table FKs | `mobile/` untouched; `NeuralTrainingSample`, `DataBankListing`, `ConsultationTicket` `datasetId` columns remain soft references | **PASS** |

---

## 2. Preflight & Immutable Backup Evidence

### 2.1 Source JSON & Immutable Backup Integrity

Before executing any dry-run or database write, `createImmutableJsonBackup()` in [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L94-L159) copied both active state files into `server/storage/backups/phase5b_20261226_rehearsal/backup/` using `fs.constants.COPYFILE_EXCL`, verified byte counts and SHA-256 digests against the source files, applied `0o444` read-only permissions, and wrote [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/backup/backup_manifest.json) with `flag: 'wx'` and `0o444`.

| File / Artifact | Byte Size | SHA-256 Checksum (Pre-Rehearsal, Backup & Post-Rehearsal) | Permissions / State |
| :--- | :--- | :--- | :--- |
| `server/storage/state/eeg_datasets.json` | `4,976 B` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Active runtime file; untouched |
| `.../backup/eeg_datasets.json` | `4,976 B` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Immutable copy (`0o444`, `COPYFILE_EXCL`) |
| `server/storage/state/communities.json` | `4,064 B` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Active runtime file; untouched |
| `.../backup/communities.json` | `4,064 B` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Immutable copy (`0o444`, `COPYFILE_EXCL`) |
| `.../backup/backup_manifest.json` | `1,042 B` | `8ec43e2bdcb75b77a603175c8f34399e00e1f280e71d4cb26280f5bdf60f1c98` | Immutable manifest (`createdAt`: `2026-12-25T21:01:37.733Z`) |

### 2.2 Isolated Database Topology & Non-Interference Proof

| Database Instance | Engine / Encoding | Migration State | Before / Mid / After State |
| :--- | :--- | :--- | :--- |
| `pbl4_web_phase5b_rehearsal` | PostgreSQL `16.14`, `UTF-8` / `C` | `9` migrations applied via `prisma migrate deploy` (including `20261225183000_add_eeg_governance_and_communities`) | Seeded with `prisma/seed.ts`; executed Dry-Run, Run 1, Run 2, Reconciliation, Rollback Export; dropped cleanly post-rehearsal |
| `pbl4_web` *(Development)* | PostgreSQL `16.14` | `8` applied migrations | Read-only verification before, mid-run, and after: `8` `_prisma_migrations` rows and `36` `public` tables throughout |
| `pbl4_web_test` *(Test Suite)* | PostgreSQL `16.14` | `9` applied migrations (`43` `public` tables) | `0` rows touched by rehearsal CLI; used exclusively by Vitest (`allowTestDbForUnitTests: true` in unit tests only) |

---

## 3. Migration Tooling Architecture

Five TypeScript modules implement the Phase 5B migration, verification, rollback, and automated test suite.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    JSON["Legacy JSON Stores<br/>(eeg_datasets.json, communities.json)"] -->|"1. COPYFILE_EXCL + 0o444"| BKP["Immutable Backup<br/>(backup_manifest.json)"]
    JSON -->|"2. Zod Schema Validation"| LIB["json-migration.lib.ts<br/>(Safety Guard + Planner)"]
    PG_USR["PostgreSQL User &<br/>ProfessionalProfile Lookup"] -->|"3. Resolve Actors & Grantees"| LIB
    LIB -->|"4. Dry-Run / $transaction"| MIG["migrate-json-to-pg.ts<br/>(Idempotent Executor)"]
    MIG -->|"Writes 6 Tables"| PG_TGT["Isolated PostgreSQL<br/>(pbl4_web_phase5b_rehearsal)"]
    PG_TGT -->|"5. Read-Back Parity"| REC["reconcile-json-vs-pg.ts<br/>(reconciliation_report.json)"]
    PG_TGT -->|"6. Reverse Export"| EXP["export-pg-to-json.ts<br/>(rollback_diff_report.json)"]
```

### 3.1 Deliverable Files & Responsibilities

| # | File Path | Lines | Primary Exports / CLI Flags | Core Responsibilities |
| :--- | :--- | :--- | :--- | :--- |
| 1 | [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts) | `2,416` | `assertSafeTargetDatabase`, `createImmutableJsonBackup`, `validateRawJsonStores`, `buildMigrationPlan`, `executeJsonToPgMigration`, `reconcileJsonVsPg`, `exportPgToJsonAndValidate` | Safety guards, SHA-256 backup creation, strict Zod schemas, deterministic normalizers, quarantine/warning collector, 30s transactional executor, independent reconciler, protected-path rollback exporter |
| 2 | [migrate-json-to-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/migrate-json-to-pg.ts) | `154` | `--dry-run`, `--confirm-db`, `--backup-dir`, `--report-dir`, `--eeg-file`, `--communities-file` | CLI entrypoint for backup + dry-run/live migration; writes `migration_report.json` and `quarantine_report.json`; never passes `allowTestDbForUnitTests` |
| 3 | [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) | `107` | `--report-file`, `--eeg-file`, `--communities-file` | Independent read-back verification across all 6 target tables and cross-table `datasetId` references; exits `0` iff `passed === true` |
| 4 | [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts) | `108` | `--output-dir` *(required)*, `--eeg-file`, `--communities-file` | Exports PostgreSQL rows back to legacy JSON format into non-protected output directory and validates `exactSemanticParity`; exits `0` iff `true` |
| 5 | [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) | `795` | Vitest suite (`14` test cases) | Unit, quarantine, DB integration (including 105-entry zero-truncation check), reconciliation tampering, rollback guard, and CLI child-process safety checks |

### 3.2 Fail-Closed Safety Guards, Transactions & PII Redaction

- **Database Safety Guard (`L19-L61`):** `extractDatabaseName()` parses `DATABASE_URL` via `new URL()` without logging or exposing credentials. `assertSafeTargetDatabase()` unconditionally throws `FORBIDDEN_TARGET_DATABASE` when the target DB is `pbl4_web` (case-insensitive), throws `FORBIDDEN_TARGET_DATABASE` for `pbl4_web_test` whenever invoked from CLI (`allowTestDbForUnitTests !== true`), and requires an exact `--confirm-db <dbName>` match whenever `dryRun === false` (`DB_CONFIRMATION_MISMATCH`).
- **Live Fail-Closed Guard Proofs:** Verified against `pbl4_web` (rejected), `pbl4_web_test` from CLI (rejected in Test 14 at [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L773-L793)), and missing/mismatched `--confirm-db` on live runs (rejected at [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L159-L172)).
- **Strict Zod Validation & PII-Redacted Error Reporting (`L165-L325`):** `validateRawJsonStores()` validates every dataset, consent entry, audit log, and community against strict Zod schemas. Validation errors emit only `{ store, index, recordId, issues: [{ path, message }] }` — `clinicalNote` and `patientCode` values are never included in schema errors, quarantine records, or structured console summaries (verified at [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L276-L278)).
- **Atomic Transaction Boundary (`L1186-L1413`):** All live writes execute inside a single `prisma.$transaction(..., { timeout: 30_000 })` block in strict parent-before-child order: `ConsentPolicyVersion` -> `EegDataset` -> `EegConsentGrant` -> `EegAccessAuditLog` -> `Community` -> `CommunityMember`.
- **Duplicate & Quarantine Collector (`L446-L983`):** Rather than silently dropping malformed/orphan records or aborting healthy records, `buildMigrationPlan()` isolates anomalies into `quarantine[]` across `16` explicit `QuarantineReason` codes (including cascade quarantine for orphan consents/audits/members under duplicate or unresolved parents) and `2` non-fatal `MigrationWarningCode` values (`MISSING_GENESIS_REGISTRATION_EVENT`, `UNRESOLVED_AUDIT_ACTOR`).

---

## 4. Source-to-Target Mapping & Special Cases

### 4.1 Model-Level Mapping Matrix

| Source JSON Structure | Target PostgreSQL Model | Primary / Unique Key Strategy | Transformation & Special-Case Rules |
| :--- | :--- | :--- | :--- |
| Baseline Policy Constant | `ConsentPolicyVersion` | `versionCode = 'v1.0-legacy-json'` (`@unique`) | Upserted idempotently (`L1194-L1205`) with deterministic `documentSha256` via `sha256String(...)` (`L334-L343`) and `effectiveFrom = 2026-01-01T00:00:00.000Z` |
| `eeg_datasets.json[]` | `EegDataset` | Preserves `id` (`rec-01`, `rec-02`, `rec-03`) | Resolves synthetic `seed-owner-*` `ownerId` via case-insensitive `ownerUsername` lookup in `User` (`L588-L598`, `L650`); sets `sourceOrigin = 'LEGACY_JSON'`; inserts missing only |
| `consentedProfessionals[]` | `EegConsentGrant` | Active composite key `(datasetId, granteeUserId \| 'BROAD', scope)` | Defaults omitted `scope` to `CLINICAL_REVIEW`; preserves broad scopes (`RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING`) when grantee identifiers are absent; enforces verified `ProfessionalProfile` (`VERIFIED`) & blocks self-grants |
| `accessHistory[]` | `EegAccessAuditLog` | Preserves `id` (`hist-01`..`hist-04`) in `legacyEntryId` (`@unique`) | Preserves **100%** of entries without any 100-entry truncation (`L813`); resolves optional `targetProfessional` `(@username)` to `targetUserId` (`L407-L411`); links `consentGrantId` on `CONSENT_GRANTED`; preserves unresolved actors with `actorUserId = null` + `UNRESOLVED_AUDIT_ACTOR` warning |
| `communities.json[]` | `Community` | Preserves `id` (`comm-01`..`comm-06`) & unique `code` | Maps lowercase `category` (`clinical`, `research`, `patient`, `general`) to Prisma `CommunityCategory` enum (`CLINICAL`, `RESEARCH`, `PATIENT`, `GENERAL`) via `mapCommunityCategory()` (`L413-L429`) |
| `memberUsernames[]` + `memberUserIds[]` | `CommunityMember` | Composite unique `(communityId, userId)` | Resolves both arrays against `User`; deduplicates overlapping references (`deduplicatedMemberRefs` counter, `L933-L936`); enforces `isVerifiedOnly` check (`UNVERIFIED_MEMBER_IN_RESTRICTED_COMMUNITY`); assigns `role = 'MEMBER'` |

### 4.2 Critical Edge-Case Policies Verified in Rehearsal

1. **Strict UTC Display Date Parsing (`parseLegacyDisplayDateUtc`, `L345-L379`):** Only exact `DD/MM/YYYY HH:mm` strings with valid calendar bounds (e.g., rejecting `31/02/2026`) map to UTC `Date` (`recordedAt`). Date-only strings without time (`DD/MM/YYYY`) yield `recordedAt = null` while preserving `displayDate` verbatim — never fabricating `00:00` timestamps.
2. **Vietnamese Duration & Sampling Rate Parsing (`L381-L405`):** `parseDurationSec()` converts `<m> phút [<s> giây]` and `<s> giây` into numeric seconds (`18 phút 42 giây` -> `1122`, `45 phút` -> `2700`, `12 phút 10 giây` -> `730`); `parseSamplingRateHz()` extracts integer Hz (`250 Hz` -> `250`, `500 Hz` -> `500`). Unparseable strings yield `null` rather than failing or guessing.
3. **Zero Fabrication of Missing Genesis Audit Events (`L680-L687`):** In `eeg_datasets.json`, `rec-02` and `rec-03` contain only `CONSENT_GRANTED` entries (`hist-03`, `hist-04`) and lack a `DATASET_REGISTERED` genesis entry. The planner emits `MISSING_GENESIS_REGISTRATION_EVENT` warnings for `rec-02` and `rec-03` and inserts **zero** synthetic audit rows.
4. **Broad vs. Named Grantee Consent (`L713-L810`):** Named grants resolve `granteeUserId` and verify `isVerifiedProfessional === true`; broad consents (`RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING` without `userId`/`username`) store `granteeUserId = null` with deduplication key `${ds.id}::BROAD::${scope}`.

---

## 5. Rehearsal Execution Evidence (Dry-Run -> Run 1 -> Run 2 Idempotency)

All three migration CLI stages ran sequentially against `pbl4_web_phase5b_rehearsal` after immutable backup creation.

### 5.1 Stage Execution Commands & Results

| Stage | CLI Invocation (Credentials Redacted) | Exit Code | `dryRun` | Planned / Inserted / Skipped (`Policy / DS / Grant / Audit / Comm / Member`) | Warnings / Quarantine |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Dry-Run + Backup** | `npx tsx server/scripts/migrate-json-to-pg.ts --dry-run --backup-dir server/storage/backups/phase5b_20261226_rehearsal/backup --report-dir server/storage/backups/phase5b_20261226_rehearsal/dryrun` | `0` | `true` | Planned: `1 / 3 / 4 / 4 / 6 / 6`; Inserted: `0 / 0 / 0 / 0 / 0 / 0`; Skipped: `0` | `2` warnings (`rec-02`, `rec-03`); `0` quarantined |
| **Run 1 (Live Insert)** | `npx tsx server/scripts/migrate-json-to-pg.ts --confirm-db pbl4_web_phase5b_rehearsal --report-dir server/storage/backups/phase5b_20261226_rehearsal/run1` | `0` | `false` | Planned: `1 / 3 / 4 / 4 / 6 / 6`; **Inserted: `1 / 3 / 4 / 4 / 6 / 6`**; Skipped: `0` | `2` warnings (`rec-02`, `rec-03`); `0` quarantined |
| **Run 2 (Idempotency)** | `npx tsx server/scripts/migrate-json-to-pg.ts --confirm-db pbl4_web_phase5b_rehearsal --report-dir server/storage/backups/phase5b_20261226_rehearsal/run2` | `0` | `false` | Planned: `1 / 3 / 4 / 4 / 6 / 6`; **Inserted: `0 / 0 / 0 / 0 / 0 / 0`**; **Skipped: `1 / 3 / 4 / 4 / 6 / 6`** | `2` warnings (`rec-02`, `rec-03`); `0` quarantined |

### 5.2 Rehearsal Report Artifacts & Checksums

| Stage | Artifact File | Executed At (UTC) | Bytes | SHA-256 Checksum |
| :--- | :--- | :--- | :--- | :--- |
| **Dry-Run** | [dryrun/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/dryrun/migration_report.json) | `2026-12-25T21:01:38.092Z` | `2,004 B` | `74b4c71a23ac637aad4a287aaafceac1fd95fa67837d8e91070efc636ca1c70c` |
| **Dry-Run** | [dryrun/quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/dryrun/quarantine_report.json) | `2026-12-25T21:01:38.092Z` | `740 B` | `899cec67ef2fb7d8ed5c3041790c24089b569d83ae495d5d8d125c5403d50ade` |
| **Run 1** | [run1/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/run1/migration_report.json) | `2026-12-25T21:01:43.539Z` | `2,005 B` | `fb0906ede304981107c4e47094d5537923d92f75cdee7f691dae9a0a0acbca27` |
| **Run 1** | [run1/quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/run1/quarantine_report.json) | `2026-12-25T21:01:43.539Z` | `741 B` | `73053609ec67f88a39152e827bef0943d94c8b035adcbb808aa1dd212c0c3324` |
| **Run 2** | [run2/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/run2/migration_report.json) | `2026-12-25T21:01:48.850Z` | `2,005 B` | `eed1fe642121a4871be62e177bf422bd0489e740244fc8941b66fc03d61fe77b` |
| **Run 2** | [run2/quarantine_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/run2/quarantine_report.json) | `2026-12-25T21:01:48.850Z` | `741 B` | `c7c39d3cb198b7c10230cf163ce21369b2a6f4b30ea454e3a09c31c90b4f4833` |

---

## 6. Automated Test Suite & Typecheck Evidence

### 6.1 Workspace & Standalone Typecheck

| Check Command | Scope | Exit Code | Result |
| :--- | :--- | :--- | :--- |
| `npm.cmd run typecheck` | Full workspace (`server` + `client`) | `0` | Zero TypeScript errors |
| `npx tsc --noEmit` *(standalone CLI / scripts check)* | `server/scripts/*.ts` & `server/scripts/lib/*.ts` | `0` | Zero TypeScript errors |
| `npm.cmd test -w server` | Full server Vitest suite against `pbl4_web_test` | `0` | **14/14 test files PASS, 98/98 tests PASS** (`0` failed, `0` skipped) |

### 6.2 Phase 5B Test Suite Breakdown ([phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts))

All **14** test cases in `server/tests/phase5b_json_migration.test.ts` passed (`14/14`), extending the existing 13-file / 84-test server baseline to **14/14 files, 98/98 tests**:

| Test # | Line Range | Group | Verified Behavior & Assertions | Outcome |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `L113-L129` | 1. DB Safety & Backup | `extractDatabaseName()` parsing and unconditional rejection of `pbl4_web` (case-insensitive) | **PASS** |
| **2** | `L131-L147` | 1. DB Safety & Backup | Rejects `pbl4_web_test` unless `allowTestDbForUnitTests: true` is explicitly passed | **PASS** |
| **3** | `L149-L181` | 1. DB Safety & Backup | Allows `dryRun` on staging DB without `confirmDb`; requires exact `confirmDb` when `dryRun: false` | **PASS** |
| **4** | `L183-L212` | 1. DB Safety & Backup | Creates `0o444` backup with SHA-256 verification and fails closed on second run (`COPYFILE_EXCL`) | **PASS** |
| **5** | `L219-L227` | 2. Strict Zod Validation | Validates live repository `eeg_datasets.json` (`>=3`) and `communities.json` (`>=6`) with `0` `schemaErrors` | **PASS** |
| **6** | `L229-L279` | 2. Strict Zod Validation | Catches invalid `channelsCount`, ISO `grantedAt`, `status`, negative count, and unknown category without leaking `clinicalNote` or `patientCode` | **PASS** |
| **7** | `L286-L293` | 3. Mapping & Normalization | Strict UTC `DD/MM/YYYY HH:mm` parsing; returns `null` for date-only (`04/11/2026`) and invalid dates (`31/02/2026`) | **PASS** |
| **8** | `L295-L318` | 3. Mapping & Normalization | Vietnamese duration (`18 phút 42 giây` -> `1122`), Hz (`250 Hz` -> `250`), `(@username)` extraction, bidirectional category mapping | **PASS** |
| **9** | `L320-L406` | 3. Mapping & Normalization | Named vs broad consent preservation, `MISSING_GENESIS_REGISTRATION_EVENT` warning without fabrication, and `memberUsernames`+`memberUserIds` deduplication | **PASS** |
| **10** | `L413-L564` | 4. Quarantine | Exercises duplicate IDs/codes, unresolved owners + cascades, invalid/unverified/self grantees, duplicate grants/audits, unverified restricted members, and null-actor warning | **PASS** |
| **11** | `L571-L658` | 5. DB Execution & 105-Entry Audit | Dry-run `0` writes, Run 1 inserts `107` audit rows (`105` on `rec-01` proving **zero 100-entry truncation**), Run 2 inserts `0` / skips all (`1/3/4/107/6/6`) | **PASS** |
| **12** | `L665-L708` | 6. Reconciliation | `reconcileJsonVsPg()` passes with `0` mismatches post-migration and fails closed (`passed: false`) when `rec-01.title` is tampered in PostgreSQL | **PASS** |
| **13** | `L715-L766` | 7. Rollback Export | Refuses `storage/state` (`ROLLBACK_OUTPUT_PROTECTED_PATH`), exports with `exactSemanticParity: true`, and preserves original JSON SHA-256 digests | **PASS** |
| **14** | `L773-L793` | CLI Safety Guard | Child-process execution of `reconcile-json-vs-pg.ts` via `tsx.cmd` against `pbl4_web_test` fails closed | **PASS** |

---

## 7. Strict Scope Restrictions Audit & Unresolved Risks (Pre-5C Gate)

> **EXPLICIT GATE DECISION: STOP BEFORE PHASE 5C**
>
> Phase 5B is limited strictly to tooling, tests, and isolated rehearsal validation. Do **not** proceed to Phase 5C cutover (`prisma migrate deploy` on `pbl4_web`, `STATE_STORE_BACKEND` repository switch, or live JSON backfill) until all pre-5C approvals and risk mitigations below are signed off.

### 7.1 Scope Compliance Audit

| Restriction | Verification Evidence | Compliance |
| :--- | :--- | :--- |
| No mutations to `pbl4_web` | Read-only check confirmed `8` migrations / `36` tables before, mid, and after | **PASS** |
| No edits to `eeg_datasets.json` or `communities.json` | SHA-256 checksums identical pre-rehearsal and post-rehearsal | **PASS** |
| No runtime service switch (`eeg-access.service.ts`, `communities.service.ts`) | Both services untouched; still backed by `Map` + `server/storage/state/*.json` | **PASS** |
| No edits to `mobile/` or Phase 5D FKs | `git status` confirms zero changes in `mobile/` and deferred back-relations remain commented in `schema.prisma` | **PASS** |
| No secrets, credentials, or raw PII exposed | Redacted across all logs, test assertions, rehearsal JSON reports, and documentation | **PASS** |

### 7.2 Unresolved Risks Entering Phase 5C Gate

1. **`pbl4_web` Still on Migration #8:** The development database (`pbl4_web`) does not yet have migration `20261225183000_add_eeg_governance_and_communities` deployed (`8` vs `9` migrations). Phase 5C requires explicit authorization before running `prisma migrate deploy` on `pbl4_web`.
2. **Runtime Still Reads Legacy JSON (`MAX_ACCESS_HISTORY_ENTRIES = 100`):** Until Phase 5C replaces the JSON `Map` store in `eeg-access.service.ts` (`L45`, `L58-L60`) and `communities.service.ts` with PostgreSQL repositories, runtime mutations continue writing to JSON files and truncating in-memory `accessHistory` above 100 entries.
3. **Missing Historical Genesis Events on `rec-02` & `rec-03`:** Both legacy records lack `DATASET_REGISTERED` entries in `accessHistory`. Phase 5B preserved this honestly (`MISSING_GENESIS_REGISTRATION_EVENT`); any future audit-timeline UI must tolerate datasets whose earliest log entry is `CONSENT_GRANTED`.
4. **Synthetic `seed-*` Identifiers in Legacy JSON:** Legacy `ownerId` (`seed-owner-hoa`, `seed-owner-tuan`) and grantee `userId` (`seed-dr-minh`, `seed-prof-lan`) strings are not UUIDs and depend on matching `User.username` rows in PostgreSQL before cutover ETL runs.
5. **Absence of Production S3/KMS for Raw EEG Artifacts:** `EegRawArtifact` metadata exists in PostgreSQL (`schema.prisma:L1214-L1243`), but production object storage (`S3_COMPATIBLE`) and KMS key rotation/encryption drivers for binary `.edf`/`.bdf`/`.csv` waveforms are not yet provisioned.
