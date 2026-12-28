# Phase 5B Rollback Validation Report: PostgreSQL-to-JSON Reverse Export & Parity Audit

> **ROLLBACK EXPORT VALIDATION: PASSED (`exactSemanticParity: true`, `diffs: []`)**
>
> Reverse-export execution via `server/scripts/export-pg-to-json.ts` against `pbl4_web_phase5b_rehearsal` reconstructed schema-valid legacy JSON payloads into an isolated backup directory with **zero semantic differences** (`diffs: []`), **zero writes** to `server/storage/state/`, and **identical** pre/post SHA-256 checksums on both original repository JSON files.

**Document ID:** `NL-ARCH-P5B-RBK-001`  
**Target Database:** `pbl4_web_phase5b_rehearsal` *(isolated disposable rehearsal DB)*  
**Primary Artifacts:**
- [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts) (`L1-L108`)
- [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L1990-L2416) (`assertSafeRollbackOutputDir`, `exportPgToJsonAndValidate`)
- [rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/rollback_diff_report.json) (`2,433 B`)
- [eeg_datasets.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/eeg_datasets.exported.json) (`5,576 B`)
- [communities.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/communities.exported.json) (`4,357 B`)
- [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L711-L767)

---

## 1. Rollback Validation Objective & Guardrails

The Phase 5B rollback exporter proves that data migrated into PostgreSQL can be deterministically serialized back into the legacy JSON format consumed by `eeg-access.service.ts` and `communities.service.ts`, enabling a safe non-destructive emergency fallback if Phase 5C cutover ever needs to revert to `STATE_STORE_BACKEND=json`.

| Guardrail | Implementation Location | Enforcement & Rehearsal Proof |
| :--- | :--- | :--- |
| **Database Target Isolation** | [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts#L68-L72) | Calls `assertSafeTargetDatabase({ databaseUrl, dryRun: true })` without `allowTestDbForUnitTests`, blocking both `pbl4_web` and `pbl4_web_test`; executed solely against `pbl4_web_phase5b_rehearsal` |
| **Protected Output Path Blocker** | [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L2029-L2048) | `assertSafeRollbackOutputDir()` throws `ROLLBACK_OUTPUT_PROTECTED_PATH` if `--output-dir` targets or lies inside `storage/state` or the source file directories (verified by Test 13 at `L736-L745`) |
| **Original State File Immutability** | [rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/rollback_diff_report.json#L44-L47) | `eeg_datasets.json` (`f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`) and `communities.json` (`681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) verified unchanged before and after export |

---

## 2. Export Execution & Artifact Checksums

- **Command Executed (credentials redacted):**
  `npx tsx server/scripts/export-pg-to-json.ts --output-dir server/storage/backups/phase5b_20261226_rehearsal/rollback_export`
- **Exit Code:** `0` (`exactSemanticParity: true`, `diffCount: 0`, `exportedAt: 2026-12-25T21:02:01.418Z`)

| Output Artifact | Byte Size | SHA-256 Checksum | Purpose |
| :--- | :--- | :--- | :--- |
| [eeg_datasets.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/eeg_datasets.exported.json) | `5,576 B` | `b33678855834973dc17d3b8447f6bf28d610ac00e5aceea1a624d6a01363f65e` | Reverse-exported `3` datasets, `4` active grants, and `4` audit entries |
| [communities.exported.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/communities.exported.json) | `4,357 B` | `91011c4f28764433b6fbc544c79136577bb784fcb84dbfaf50a0738d16acba95` | Reverse-exported `6` communities and `6` resolved member links |
| [rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/rollback_export/rollback_diff_report.json) | `2,433 B` | `0b6a46e2bb410411830637b3cac7a62c1e01567af2e5609980e272d6eb61ffb1` | Parity verdict (`exactSemanticParity: true`), `diffs: []`, and `6` documented transformations |

---

## 3. Normalized Source vs. Exported Data Parity Matrix

`exportPgToJsonAndValidate()` (`L2162-L2350`) compares the exported JSON structures against the normalized `buildMigrationPlan()` baseline across every record, nested consent, audit event, and community membership set.

| Domain / Entity | Count Verified | Fields & Sets Compared | Semantic Diffs (`diffs`) | Parity Status |
| :--- | :--- | :--- | :--- | :--- |
| **Datasets (`EegDataset`)** | `3` (`rec-01`, `rec-02`, `rec-03`) | `id`, `ownerId` (resolved UUID), `ownerUsername`, `patientCode`, `title`, `date` (`displayDate`), `duration`, `samplingRate`, `channelsCount`, `montage`, `filter`, `status`, `clinicalNote` | `0` | **EXACT PARITY** |
| **Consents (`EegConsentGrant` -> `consentedProfessionals`)** | `4` (`ACTIVE`) | `userId` (resolved UUID), `username`, `scope` (`CLINICAL_REVIEW`), `grantedAt` (UTC ISO), `expiresAt`, `title`, `specialty` | `0` | **EXACT PARITY** |
| **Access History (`EegAccessAuditLog` -> `accessHistory`)** | `4` (`hist-01`..`hist-04`) | `id` (`legacyEntryId`), `action`, `actorUsername`, `actorDisplayName`, `targetProfessional`, `timestamp` (UTC ISO), `note` | `0` | **EXACT PARITY** |
| **Communities (`Community`)** | `6` (`comm-01`..`comm-06`) | `id`, `code`, `name`, `description`, `category` (unmapped lowercase), `specialtyLabel`, `baseMembersCount`, `discussionsCount`, `activeProtocolsCount`, `isVerifiedOnly`, `leadInstitution` | `0` | **EXACT PARITY** |
| **Memberships (`CommunityMember`)** | `6` | Sorted `memberUsernames` and sorted `memberUserIds` (resolved UUIDs) per community | `0` | **EXACT PARITY** |

---

## 4. Complete Catalog of Lossless vs. Non-Reversible / Lossy Transformations

### 4.1 Verbatim Documented Transformations (`rollback_diff_report.json:L7-L38`)

| # | Field / Scope | Category | Verbatim Description from `rollback_diff_report.json` |
| :--- | :--- | :--- | :--- |
| 1 | `EegDataset.ownerId` | `NON_REVERSIBLE_ENRICHMENT` | Legacy synthetic `"seed-*"` `ownerId` is replaced by the resolved PostgreSQL `User` UUID. |
| 2 | `EegConsentGrant.granteeUserId` | `NON_REVERSIBLE_ENRICHMENT` | Legacy synthetic `"seed-*"` grantee `userId` is replaced by the resolved PostgreSQL `User` UUID. |
| 3 | `EegConsentGrant.scope & purpose` | `NORMALIZATION` | Default scope `CLINICAL_REVIEW` and normalized `purpose` are explicitly materialized on export. |
| 4 | `Community.memberUserIds` | `NON_REVERSIBLE_ENRICHMENT` | Legacy empty `memberUserIds` arrays are enriched with real PostgreSQL `User` UUIDs of resolved members. |
| 5 | `Community.memberUsernames & memberUserIds` | `NORMALIZATION` | Arrays are deduplicated and sorted lexicographically for deterministic parity comparison. |
| 6 | `EegDataset` scalar fields, `EegAccessAuditLog` history, `Community` metadata | `LOSSLESS` | All display strings, clinical notes, timestamps, and >100 audit history entries round-trip losslessly. |

**Why `"seed-*"` Strings Are Intentionally Replaced:** Legacy strings (`seed-owner-hoa`, `seed-owner-tuan`, `seed-dr-minh`, `seed-prof-lan`) were pre-database placeholder identifiers that do not match PostgreSQL `@db.Uuid` primary keys in `"User"`. Replacing them with real resolved `User.id` UUIDs ensures exported JSON references actual relational user accounts (which `eeg-access.service.ts` and `communities.service.ts` accept cleanly because `ownerId`, `userId`, and `memberUserIds` are typed as `string`).

### 4.2 Relational Metadata Lost on Permanent Rollback to Legacy Flat JSON

While legacy-compatible fields round-trip with `exactSemanticParity: true`, rolling back **permanently** to the flat legacy JSON format discards PostgreSQL-only governance metadata that has no representation in `eeg_datasets.json` or `communities.json`:

| Relational Entity / Column | Lost on Permanent Flat-JSON Rollback | Operational Impact |
| :--- | :--- | :--- |
| `ConsentPolicyVersion` | `versionCode`, `documentSha256`, `effectiveFrom`, `supersededAt`, `isActive` | Consent grants lose cryptographic policy version binding |
| `EegConsentGrant` Lifecycle Fields | Non-`ACTIVE` grants (`REVOKED`, `EXPIRED`), `revokedAt`, `revokedByUserId`, `revocationReason`, and multi-scope grants per grantee | Only `status = 'ACTIVE'` grants are exported (`L2088`); historical revoked/expired grant records and revocation provenance stay in PostgreSQL only |
| `EegAccessAuditLog` Forensic Columns | `actorUserId` UUID, `targetUserId` UUID, `consentGrantId` FK, `ipAddress`, `userAgent`, `metadataJson` | Only human-readable snapshot strings (`actorUsernameSnapshot`, `actorDisplayNameSnapshot`, `targetLabelSnapshot`) survive in flat JSON |
| `EegDataset` Governance Flags & Artifacts | `deidentifiedAttested`, `deidentifiedAttestedAt`, `deidentificationVerified`, `deletedAt`, and linked `EegRawArtifact` rows | De-identification attestation timestamps, soft-delete state, and encrypted raw waveform metadata cannot be stored in `eeg_datasets.json` |
| `Community` & `CommunityMember` Metadata | `Community.createdAt`, `Community.updatedAt`, `CommunityMember.role` (`MEMBER` / `MODERATOR` / `LEAD`), `CommunityMember.joinedAt` | All exported members collapse to untyped membership arrays (`memberUsernames`, `memberUserIds`) without role differentiation or join timestamps |
| **Legacy `100`-Entry Runtime Cap** | `eeg-access.service.ts` enforces `MAX_ACCESS_HISTORY_ENTRIES = 100` (`L45`, `L58-L60`) | Although `export-pg-to-json.ts` exports `>100` audit entries losslessly, once `eeg-access.service.ts` loads and mutates a dataset in JSON mode it will truncate `accessHistory` back to `100` entries |

---

## 5. Operational Rollback Runbook & Limitations

### 5.1 Phase 5C Emergency Fallback Procedure (Non-Destructive)

If an incident occurs after Phase 5C switches runtime persistence to PostgreSQL:

1. **Freeze Writes & Flip Feature Flag:** Set `STATE_STORE_BACKEND=json` (and restart the server process) so `eeg-access.service.ts` and `communities.service.ts` revert to file-backed `Map` persistence without dropping any PostgreSQL tables or audit triggers.
2. **Generate Fresh Verified Export:** Run `npx tsx server/scripts/export-pg-to-json.ts --output-dir <timestamped-staging-dir>` against the live database and confirm exit code `0` (`exactSemanticParity: true` or review documented `diffs` if post-cutover relational features were used).
3. **Verify Exported Files Before Staging:** Inspect `eeg_datasets.exported.json`, `communities.exported.json`, and `rollback_diff_report.json` in the staging directory.
4. **Atomic Operator Promotion:** Only after halting server writes, copy the verified exported JSON files into `server/storage/state/eeg_datasets.json` and `server/storage/state/communities.json` (preserving the pre-cutover immutable backup in `server/storage/backups/`).
5. **Preserve PostgreSQL Data:** **Do not** run `DROP TABLE` or `TRUNCATE` on `pbl4_web`; keeping the PostgreSQL rows intact preserves `EegAccessAuditLog` immutability (`trg_immutable_eeg_access_audit_log`), revoked consent history, and `EegRawArtifact` metadata for forward recovery.

### 5.2 Conditions Where Rollback Becomes Lossy

Once Phase 5C/5D introduces active writes to PostgreSQL-only capabilities—specifically **broad consent grants** (`RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING`), **revoked/expired consent audit trails**, **community moderator/lead roles**, **`>100` audit history entries** mutated under legacy JSON runtime, or **raw EEG artifact uploads (`EegRawArtifact`)**—a flat-JSON fallback degrades or drops those relational attributes as cataloged in Section 4.2. Under those conditions, emergency rollback should be treated as a temporary read/continuity bridge while PostgreSQL is repaired for forward recovery.
