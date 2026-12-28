# Phase 5B Data Reconciliation Report: JSON Source vs. Isolated PostgreSQL

> **RECONCILIATION RESULT: PASSED (`0` MISMATCHES, `0` QUARANTINED, `0` CROSS-TABLE ORPHANS)**
>
> Independent read-back verification executed by `server/scripts/reconcile-json-vs-pg.ts` against `pbl4_web_phase5b_rehearsal` confirmed 100% row-count, identifier, timestamp, enum, relationship, and accounting parity across all six Phase 5A governance and community tables.

**Document ID:** `NL-ARCH-P5B-REC-001`  
**Target Database:** `pbl4_web_phase5b_rehearsal` *(isolated disposable rehearsal DB)*  
**Primary Artifacts:**
- [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) (`L1-L107`)
- [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L1433-L1988) (`reconcileJsonVsPg`)
- [reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5b_20261226_rehearsal/reconciliation_report.json) (`1,390 B`, SHA-256 `20f334094ddf4755b5ed800feabf20fce216f24e3f83c6964297f2a5f01ce5f4`)
- [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L661-L709)

---

## 1. Reconciliation Objective & Methodology

To eliminate self-reporting bias from the migration writer (`executeJsonToPgMigration`), `reconcileJsonVsPg()` in [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L1473-L1988) performs an **independent read-back audit** via [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts):

1. Re-reads and Zod-validates `server/storage/state/eeg_datasets.json` and `server/storage/state/communities.json` directly from disk (`L1486`).
2. Loads `User` and verified `ProfessionalProfile` rows from PostgreSQL and rebuilds the deterministic expectation plan (`buildMigrationPlan`, `L1498-L1503`), including quarantine and deduplication accounting.
3. Queries all six live PostgreSQL tables independently via `Promise.all` (`L1514-L1525`).
4. Verifies field-by-field scalar equality, exact UTC ISO timestamp parity, consent scope distributions, per-community member username sets, computed `membersCount` parity, zero fabricated audit entries (`legacyEntryId IS NOT NULL`), cross-table `datasetId` referential integrity, and the mathematical accounting invariant (`dbCount + quarantined [+ deduplicated] = sourceTotal`).
5. Exits with code `0` if and only if `passed === true` (`mismatches.length === 0`); otherwise exits with code `1`.

---

## 2. Entity-by-Entity Reconciliation Matrix

Measured at `checkedAt: 2026-12-25T21:01:55.350Z` on `pbl4_web_phase5b_rehearsal`:

| PostgreSQL Model | Source Count | Planned | Quarantined | Deduplicated Refs | Live DB Count | Accounting Formula (`db + quarantined [+ dedup] = source`) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ConsentPolicyVersion` | `1` | `1` | `0` | N/A | `1` | `1 + 0 = 1` (`1 = 1`) | **MATCHED** |
| `EegDataset` | `3` | `3` | `0` | N/A | `3` | `3 + 0 = 3` (`3 = 3`) | **MATCHED** |
| `EegConsentGrant` | `4` | `4` | `0` | N/A | `4` | `4 + 0 = 4` (`4 = 4`) | **MATCHED** |
| `EegAccessAuditLog` | `4` | `4` | `0` | N/A | `4` | `4 + 0 = 4` (`4 = 4`) | **MATCHED** |
| `Community` | `6` | `6` | `0` | N/A | `6` | `6 + 0 = 6` (`6 = 6`) | **MATCHED** |
| `CommunityMember` | `6` | `6` | `0` | `0` | `6` | `6 + 0 + 0 = 6` (`6 = 6`) | **MATCHED** |

---

## 3. Identifier & Relationship Verification

*(Note: Protected PII fields `patientCode` and `clinicalNote` are verified programmatically inside `reconcileJsonVsPg()` at `L1581`, `L1593` and intentionally omitted from this document.)*

### 3.1 `EegDataset` Records (`3 / 3` Parity)

| Dataset ID | Resolved Owner Username | `displayDate` | `recordedAt` (UTC ISO) | `durationSec` | `samplingRateHz` | `channelsCount` | `status` | `sourceOrigin` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `rec-01` | `hoa_health` | `04/11/2026 09:15` | `2026-11-04T09:15:00.000Z` | `1122` | `250` | `8` | `ANALYZED` | `LEGACY_JSON` |
| `rec-02` | `hoa_health` | `31/10/2026 22:40` | `2026-10-31T22:40:00.000Z` | `2700` | `500` | `16` | `REVIEW_PENDING` | `LEGACY_JSON` |
| `rec-03` | `tuan_bme` | `28/10/2026 14:20` | `2026-10-28T14:20:00.000Z` | `730` | `250` | `8` | `RAW_RECORDING` | `LEGACY_JSON` |

- `montage`, `filterConfig`, `title`, `patientCode`, and `clinicalNote` all matched with `0` field mismatches (`L1579-L1604`).
- Legacy synthetic `ownerId` strings (`seed-owner-hoa`, `seed-owner-tuan`) resolved deterministically to the seeded PostgreSQL `User` UUIDs for `hoa_health` and `tuan_bme`.

### 3.2 `EegConsentGrant` Records & Scope Distribution (`4 / 4` Parity)

- **Scope Distribution (`reconciliation_report.json:L51-L58`):**
  - `expected`: `{ "CLINICAL_REVIEW": 4 }`
  - `actual`: `{ "CLINICAL_REVIEW": 4 }`
- **Baseline Policy Linkage:** All 4 grants link to `ConsentPolicyVersion` (`versionCode = 'v1.0-legacy-json'`).

| Dataset ID | Owner Username | Grantee Username *(Verified Professional)* | Scope | Status | `grantedAt` (UTC ISO) | `expiresAt` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `rec-01` | `hoa_health` | `dr_minh` | `CLINICAL_REVIEW` | `ACTIVE` | `2026-11-04T09:20:00.000Z` | `null` |
| `rec-01` | `hoa_health` | `prof_lan` | `CLINICAL_REVIEW` | `ACTIVE` | `2026-11-04T09:25:00.000Z` | `null` |
| `rec-02` | `hoa_health` | `dr_minh` | `CLINICAL_REVIEW` | `ACTIVE` | `2026-10-31T22:45:00.000Z` | `null` |
| `rec-03` | `tuan_bme` | `prof_lan` | `CLINICAL_REVIEW` | `ACTIVE` | `2026-10-28T14:25:00.000Z` | `null` |

### 3.3 `EegAccessAuditLog` Records & Non-Fabrication Proof (`4 / 4` Parity)

Every live `EegAccessAuditLog` row in `pbl4_web_phase5b_rehearsal` carried a non-null `legacyEntryId` (`L1690-L1698`), proving **zero** synthetic `DATASET_REGISTERED` rows were fabricated for `rec-02` or `rec-03`. Both missing-genesis cases remain explicitly logged as `MISSING_GENESIS_REGISTRATION_EVENT` warnings in the migration and quarantine reports.

| `legacyEntryId` | `datasetId` | `action` | `actorUsernameSnapshot` | Resolved Target Username | `occurredAt` (UTC ISO) | Linked Warning |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `hist-01` | `rec-01` | `DATASET_REGISTERED` | `hoa_health` | `null` | `2026-11-04T09:15:00.000Z` | None |
| `hist-02` | `rec-01` | `CONSENT_GRANTED` | `hoa_health` | `dr_minh` | `2026-11-04T09:20:00.000Z` | None |
| `hist-03` | `rec-02` | `CONSENT_GRANTED` | `hoa_health` | `dr_minh` | `2026-10-31T22:45:00.000Z` | `MISSING_GENESIS_REGISTRATION_EVENT` (`rec-02`) |
| `hist-04` | `rec-03` | `CONSENT_GRANTED` | `tuan_bme` | `prof_lan` | `2026-10-28T14:25:00.000Z` | `MISSING_GENESIS_REGISTRATION_EVENT` (`rec-03`) |

### 3.4 `Community` & `CommunityMember` Parity (`6 / 6` Communities, `6 / 6` Memberships)

| Community ID | `code` | Legacy `category` -> Prisma Enum | `isVerifiedOnly` | `baseMembersCount` | Dynamic `CommunityMember` Count | Effective `membersCount` | Resolved Member Usernames |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `comm-01` | `BRD-NEURO-01` | `clinical` -> `CLINICAL` | `true` | `410` | `2` | `412` | `dr_minh`, `prof_lan` |
| `comm-02` | `LAB-BCI-02` | `research` -> `RESEARCH` | `true` | `288` | `1` | `289` | `prof_lan` |
| `comm-03` | `BRD-PNES-03` | `clinical` -> `CLINICAL` | `true` | `178` | `0` | `178` | `[]` |
| `comm-04` | `COM-CARE-04` | `patient` -> `PATIENT` | `false` | `1238` | `2` | `1240` | `dr_minh`, `hoa_health` |
| `comm-05` | `COM-SLEEP-05` | `general` -> `GENERAL` | `false` | `890` | `0` | `890` | `[]` |
| `comm-06` | `COM-BRAIN-06` | `general` -> `GENERAL` | `false` | `649` | `1` | `650` | `tuan_bme` |

### 3.5 Cross-Table Referential Integrity Audit

`findCrossTableOrphanDatasetIds()` (`L1031-L1057`, invoked at `L1863-L1875`) scanned all non-null `datasetId` references across:
- `NeuralTrainingSample.datasetId`
- `DataBankListing.datasetId`
- `ConsultationTicket.datasetId`

**Observed Result:** `crossTableOrphanDatasetIds: []` (`0` orphan `datasetId` references across all seeded cross-table records).

---

## 4. Quarantine & Mismatch Summary

- **Rehearsal Quarantine Count (`quarantineCounts`):** `dataset: 0`, `consent_grant: 0`, `audit_log: 0`, `community: 0`, `community_member: 0` (total: `0`).
- **Rehearsal Mismatches (`mismatches`):** `[]` (`0` discrepancies).
- **Overall Reconciliation Verdict (`passed`):** `true` (CLI exit code `0`).
- **Fail-Closed Negative Verification:** Automated integration Test 12 in [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L692-L708) introduces a deliberate title mutation (`prisma.eegDataset.update` on `rec-01`) and confirms `reconcileJsonVsPg()` detects the discrepancy, sets `passed: false`, and populates `mismatches` (causing [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts#L97) to exit `1`). Additionally, Test 10 (`L413-L564`) verifies all quarantine detection rules on synthetic corrupted inputs.

---

## 5. Artifact Provenance

| Property | Verified Value |
| :--- | :--- |
| **Report File Path** | `server/storage/backups/phase5b_20261226_rehearsal/reconciliation_report.json` |
| **Target Database** | `pbl4_web_phase5b_rehearsal` |
| **Timestamp (`checkedAt`)** | `2026-12-25T21:01:55.350Z` |
| **File Size** | `1,390 B` |
| **SHA-256 Checksum** | `20f334094ddf4755b5ed800feabf20fce216f24e3f83c6964297f2a5f01ce5f4` |
| **Verification Outcome** | `passed: true`, `mismatches: []`, `crossTableOrphanDatasetIds: []` |
