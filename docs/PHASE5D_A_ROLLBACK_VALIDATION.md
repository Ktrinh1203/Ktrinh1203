# Phase 5D-A Rollback, Drop-and-Restore & Export Parity Validation

> **[GATE_STATUS: BLOCKED]**
>
> **Strict Gate Classification:** Phase 5D-A is classified as **`[GATE_STATUS: BLOCKED]`** strictly because:
> 1. **Missing Native PostgreSQL Client Binaries on Windows Host:** Neither `pg_dump.exe` nor `psql.exe` is installed on this Windows host, preventing literal execution of the Section 3 `pg_dump` physical backup/restore gate until re-run on a host with PostgreSQL 16 client tools.
> 2. **Pre-5D-B `pbl4_web` Orphan Blocker:** Read-only `pbl4_web` contains 3 orphan `NeuralTrainingSample.datasetId` rows (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) not present in `eeg_datasets.json` (see [PHASE5D_A_FOREIGN_KEY_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_FOREIGN_KEY_READINESS.md)).
>
> **Staging Logical Rollback Verdict:** **ALL** staging logical backup, `DROP DATABASE` + `CREATE DATABASE`, `prisma migrate deploy` (`9/9`), transactional `166`-row restore (`triggersDisabled: false`), `43/43` table count parity, immutable trigger survival, post-restore reconciliation (`passed: true`), and PG-to-JSON export parity (`exactSemanticParity: true`) checks **PASSED 100%**.

**Document ID:** `NL-ARCH-P5DA-RBK-001`  
**Target Staging Database:** `pbl4_web_phase5d_staging`  
**Primary Evidence Artifacts:**
- [rollback_rehearsal_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_rehearsal_report.json) (`8,434 B`, SHA-256 `2B0CEA64BFBA910A3CBBBA3F1A41E9C7995606B06DE85AE535C5A5417363E12F`)
- [rollback_reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_reconciliation_report.json) (`1,388 B`, SHA-256 `764AD47A2A845BDD0D379984A0D44954EB5F1074BF11EC261C505DF5C0008FC8`)
- [rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/rollback_diff_report.json) (`2,399 B`, SHA-256 `C1CEEB41E6A386ECD72F8E64CCB2A951555CCEF299D1EF5070C03997EF1FF2CF`)
- [staging_post_import_backup.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/staging_post_import_backup.json) (`1,722,963 B`, SHA-256 `6CBFC423396D74F8DD699291D2A8AE84B2393C1A99617FDD90815B8FA52F88D8`)
- [staging_post_import_backup.json.sha256](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/staging_post_import_backup.json.sha256) (`98 B`, SHA-256 `D237D0C2CA2316090D9EEA332AB3089DD8634D57E9D861DFA63248BF3096C7B5`)
- [eeg_datasets.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/eeg_datasets.exported.json) (`5,576 B`, SHA-256 `284D7819770B4C9179926092FCB3E5ACB4B62CD2059D68ECF5B676C94B781F93`)
- [communities.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/communities.exported.json) (`4,357 B`, SHA-256 `249494B04DCD0552C18AE939E84F4D3863D778932F65E797878587A6FC1F2C83`)

---

## 1. Honest Host Tooling Audit & Literal `pg_dump` Gate Blocker

### 1.1 Why Section 3 Literal `pg_dump` Gate Is `BLOCKED`

| Host Tool | Check on Windows Host | Impact on Phase 5D-A Gate |
| :--- | :--- | :--- |
| **`pg_dump.exe`** | Absent (`Get-Command pg_dump` returned no executable) | Cannot capture a native PostgreSQL binary custom-format dump (`-Fc`) on this host |
| **`psql.exe`** | Absent (`Get-Command psql` returned no executable) | Cannot execute native `psql` SQL restore/inspection scripts on this host |

Because the Section 3 cutover checklist explicitly requires native `pg_dump` execution before production cutover, **this gate cannot be marked `APPROVED` solely from a Node/Prisma logical backup**, and remains **`[GATE_STATUS: BLOCKED]`** until executed on a host or container with PostgreSQL 16 client tools (`pg_dump`, `pg_restore`, `psql`) installed.

### 1.2 Documented Native `pg_dump` / `pg_restore` / `psql` Commands for Client-Enabled Hosts

Run these exact commands (with operator credentials supplied via `PGPASSWORD` or `.pgpass`, never hardcoded) on a Linux or Windows host equipped with PostgreSQL 16 client utilities:

```bash
# 1. Capture compressed custom-format physical+logical backup + SHA-256
pg_dump --format=custom --no-owner --no-privileges --verbose \
  --dbname="postgresql://<USER>@localhost:5432/pbl4_web" \
  --file="pbl4_web_pre_cutover.dump"
sha256sum pbl4_web_pre_cutover.dump > pbl4_web_pre_cutover.dump.sha256

# 2. Verify backup archive integrity before any cutover or restore
sha256sum --check pbl4_web_pre_cutover.dump.sha256
pg_restore --list pbl4_web_pre_cutover.dump > /dev/null

# 3. Clean drop-and-restore into a staging or recovery database
psql --dbname="postgresql://<USER>@localhost:5432/postgres" \
  -c "DROP DATABASE IF EXISTS pbl4_web_restore_verify;" \
  -c "CREATE DATABASE pbl4_web_restore_verify WITH ENCODING 'UTF8';"

pg_restore --no-owner --no-privileges --exit-on-error \
  --dbname="postgresql://<USER>@localhost:5432/pbl4_web_restore_verify" \
  "pbl4_web_pre_cutover.dump"

# 4. Verify table & trigger parity via psql
psql --dbname="postgresql://<USER>@localhost:5432/pbl4_web_restore_verify" \
  -c "SELECT count(*) AS public_tables FROM pg_tables WHERE schemaname = 'public';" \
  -c "SELECT tgname, tgrelid::regclass FROM pg_trigger WHERE NOT tgisinternal;"
```

---

## 2. Real Logical Drop-and-Restore Rehearsal Proof (`pbl4_web_phase5d_staging`)

While native `pg_dump.exe` was unavailable, a complete destructive `DROP DATABASE` + `CREATE DATABASE` + schema re-migration + SHA-256-verified logical restore rehearsal was executed against `pbl4_web_phase5d_staging` (`executedAt: 2026-12-25T22:04:19.487Z`).

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    B["1. Backup Snapshot<br/>staging_post_import_backup.json<br/>1,722,963 B / 43 tables / 175 rows"] --> D["2. Destructive Reset<br/>DROP + CREATE DATABASE<br/>pbl4_web_phase5d_staging"]
    D --> M["3. Schema Redeploy<br/>prisma migrate deploy<br/>9/9 migrations applied"]
    M --> R["4. Transactional Restore<br/>SHA-256 verified / 42 tables<br/>166 data rows / triggersDisabled: false"]
    R --> V["5. Post-Restore Audits<br/>43/43 counts match / 2 triggers block<br/>reconcile-json-vs-pg: 0 mismatches"]
```

### 2.1 Backup, Reset & Restore Summary

| Stage | Metric / Artifact | Observed Value (`rollback_rehearsal_report.json`) | Verdict |
| :--- | :--- | :--- | :--- |
| **Backup File** | `staging_post_import_backup.json` | `1,722,963 B`, SHA-256 `6CBFC423396D74F8DD699291D2A8AE84B2393C1A99617FDD90815B8FA52F88D8` (`backupSha256Verified: true`) | **VERIFIED** |
| **Backup Scope** | Total tables & rows captured | `43` public tables / `175` total rows (`166` data rows + `9` `_prisma_migrations` rows) | **VERIFIED** |
| **Schema Redeploy** | `prisma migrate deploy` & `migrate status` | `9/9` migrations deployed and up to date | **PASS** |
| **Transactional Restore** | `restore` summary | `restoredTablesCount: 42`, `restoredRowsTotal: 166`, `triggersDisabled: false` | **PASS** |
| **Table Count Parity** | `verification` (`2026-12-25T22:03:30.162Z`) | `expectedPublicTableCount: 43`, `actualPublicTableCount: 43`, `all43TablesRowCountsMatch: true`, `countMismatches: []` | **PASS** |

### 2.2 Complete 43-Table Post-Restore Row Count Verification

Every table in `public` matched exact pre-drop counts (`166` data rows + `9` `_prisma_migrations` = `175` total rows):

| Public Table | Restored / Live Rows | Public Table | Restored / Live Rows |
| :--- | :--- | :--- | :--- |
| `Comment` | `3` | `Notification` | `0` |
| `Community` | `6` | `PaymentOrder` | `0` |
| `CommunityMember` | `6` | `PayoutRequest` | `0` |
| `ConsentPolicyVersion` | `1` | `Post` | `4` |
| `ConsultationReply` | `2` | `PostLike` | `9` |
| `ConsultationTicket` | `4` | `PostMedia` | `0` |
| `Contribution` | `2` | `ProfessionalProfile` | `5` |
| `ContributionReview` | `2` | `Report` | `0` |
| `Conversation` | `1` | `RewardCatalog` | `5` |
| `ConversationParticipant` | `2` | `RewardRedemption` | `0` |
| `CreditTransaction` | `15` | `Session` | `0` |
| `CreditWallet` | `7` | `User` | `7` |
| `DataBankListing` | `5` | `VerificationAuditLog` | `10` |
| `DataBankPurchase` | `1` | `VerificationDocument` | `5` |
| `DeviceAlert` | `2` | `VerificationRequest` | `5` |
| `DeviceRecordingSession` | `2` | `WorkingPlanBlock` | `7` |
| `DeviceTelemetryLog` | `5` | `_prisma_migrations` *(schema history)* | `9` |
| `EegAccessAuditLog` | `4` | `EegConsentGrant` | `4` |
| `EegDataset` | `3` | `EegRawArtifact` | `0` |
| `Follow` | `7` | `HardwareDevice` | `2` |
| `HealthCheckIn` | `9` | `Message` | `2` |
| `NeuralTrainingSample` | `12` | **Total (`43` public tables)** | **`175`** (`166` data + `9` migrations) |

### 2.3 Immutable Trigger Survival Verification (`triggerTests`)

Because restore executed with `triggersDisabled: false`, both PostgreSQL immutability triggers were probed after restore with live `UPDATE` and `DELETE` attempts:

| Trigger Name | Row Present | `UPDATE` Rejected & Exact PostgreSQL Error | `DELETE` Rejected & Exact PostgreSQL Error |
| :--- | :--- | :--- | :--- |
| **`trg_immutable_eeg_access_audit_log`** | `true` | `true`: `IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows are strictly append-only and cannot be updated` | `true`: `IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows cannot be deleted` |
| **`trg_immutable_credit_transaction`** | `true` | `true`: `IMMUTABLE_LEDGER_VIOLATION: CreditTransaction financial and cryptographic fields cannot be mutated` | `true`: `IMMUTABLE_LEDGER_VIOLATION: CreditTransaction rows cannot be deleted` |

### 2.4 Post-Restore Reconciliation (`reconcile-json-vs-pg.ts`)

At `2026-12-25T22:03:36.000Z`, [rollback_reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_reconciliation_report.json) confirmed **`passed: true`**, **`mismatches: []`**, **`crossTableOrphanDatasetIds: []`**, and `scopeDistribution` `{ expected: { CLINICAL_REVIEW: 4 }, actual: { CLINICAL_REVIEW: 4 } }`:

| Domain | `sourceTotal` | `planned` | `quarantined` | `dbCount` | `accountingMatched` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `policyVersions` | `1` | `1` | `0` | `1` | `true` |
| `datasets` | `3` | `3` | `0` | `3` | `true` |
| `consentGrants` | `4` | `4` | `0` | `4` | `true` |
| `auditLogs` | `4` | `4` | `0` | `4` | `true` |
| `communities` | `6` | `6` | `0` | `6` | `true` |
| `communityMembers` | `6` | `6` | `0` | `6` *(dedup `0`)* | `true` |

---

## 3. PostgreSQL-to-JSON Export Validation (`export-pg-to-json.ts`)

At `2026-12-25T22:03:41.819Z`, `export-pg-to-json.ts` exported the restored `pbl4_web_phase5d_staging` state into [rollback_export](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/rollback_diff_report.json) without touching `server/storage/state/`.

| File Role | Path / Artifact | Byte Size | SHA-256 Checksum | Parity / Integrity |
| :--- | :--- | :--- | :--- | :--- |
| **Exported Datasets** | [eeg_datasets.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/eeg_datasets.exported.json) | `5,576 B` | `284D7819770B4C9179926092FCB3E5ACB4B62CD2059D68ECF5B676C94B781F93` | `3` datasets (`diffs: []`) |
| **Exported Communities** | [communities.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/communities.exported.json) | `4,357 B` | `249494B04DCD0552C18AE939E84F4D3863D778932F65E797878587A6FC1F2C83` | `6` communities (`diffs: []`) |
| **Parity Report** | [rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/rollback_diff_report.json) | `2,399 B` | `C1CEEB41E6A386ECD72F8E64CCB2A951555CCEF299D1EF5070C03997EF1FF2CF` | `exactSemanticParity: true`, `diffCount: 0` |
| **Original Source Datasets** | `server/storage/state/eeg_datasets.json` | `4,976 B` | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | **Unchanged** pre/post rehearsal |
| **Original Source Communities** | `server/storage/state/communities.json` | `4,064 B` | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | **Unchanged** pre/post rehearsal |

---

## 4. Documented Rollback Limitations & Deterministic Transformations

### 4.1 Verbatim Export Transformations (`rollback_diff_report.json:L7-L38`)

| Field / Scope | Category | Transformation Behavior |
| :--- | :--- | :--- |
| `EegDataset.ownerId` | `NON_REVERSIBLE_ENRICHMENT` | Legacy synthetic `"seed-*"` `ownerId` is replaced by the resolved PostgreSQL `User` UUID. |
| `EegConsentGrant.granteeUserId` | `NON_REVERSIBLE_ENRICHMENT` | Legacy synthetic `"seed-*"` grantee `userId` is replaced by the resolved PostgreSQL `User` UUID. |
| `EegConsentGrant.scope & purpose` | `NORMALIZATION` | Default scope `CLINICAL_REVIEW` and normalized `purpose` are explicitly materialized on export. |
| `Community.memberUserIds` | `NON_REVERSIBLE_ENRICHMENT` | Legacy empty `memberUserIds` arrays are enriched with real PostgreSQL `User` UUIDs of resolved members. |
| `Community.memberUsernames & memberUserIds` | `NORMALIZATION` | Arrays are deduplicated and sorted lexicographically for deterministic parity comparison. |
| `EegDataset` scalar fields, `EegAccessAuditLog` history, `Community` metadata | `LOSSLESS` | All display strings, clinical notes, timestamps, and `>100` audit history entries round-trip losslessly on export. |

### 4.2 Relational Metadata Lost on Permanent Flat-JSON Rollback

Consistent with [PHASE5C_ROLLBACK_AND_SWITCH_POLICY.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5C_ROLLBACK_AND_SWITCH_POLICY.md#L89-L100) and [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1140-L1279), if an emergency rollback permanently replaces PostgreSQL runtime with flat `eeg_datasets.json` / `communities.json`, the following expanded relational metadata cannot be represented in flat JSON and remains only in PostgreSQL:

| Relational Entity / Column | What Is Lost or Degraded in Flat JSON |
| :--- | :--- |
| **`ConsentPolicyVersion`** | Policy `versionCode`, `documentSha256`, `effectiveFrom`, `supersededAt`, and `isActive` cryptographic policy bindings |
| **`EegConsentGrant` History & Scopes** | `REVOKED` / `EXPIRED` grant history, `revokedAt`, `revokedByUserId`, `revocationReason`, `expiresAt`, and multi-scope grants (`RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING`) — only `ACTIVE` grants export |
| **`EegAccessAuditLog` Forensics & `100`-Entry Runtime Cap** | `actorUserId`, `targetUserId`, `consentGrantId` FKs, `ipAddress`, `userAgent`, and `metadataJson`; additionally, while export preserves `>100` entries, any subsequent write in `JsonEegDatasetRepository` enforces the legacy `100`-entry `accessHistory` cap |
| **`CommunityMember` Roles & Timestamps** | `CommunityMember.role` (`MEMBER` / `MODERATOR` / `LEAD`) and `joinedAt` collapse into untyped membership string arrays |
| **`EegDataset` Governance & `EegRawArtifact`** | `deidentifiedAttested`, `deidentifiedAttestedAt`, `deidentificationVerified`, `deletedAt`, and encrypted raw artifact rows stay in PostgreSQL only |
