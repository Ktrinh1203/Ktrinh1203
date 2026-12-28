# Phase 5D-A — Data Reconciliation Report

**Document ID:** `NL-ARCH-P5D-A-RECON-001`  
**Target Staging Database:** `pbl4_web_phase5d_staging` (`PostgreSQL 16.14`, `UTF8` / `C`)  
**Policy Version Code:** `v1.0-legacy-json`  
**Primary Evidence Artifacts:**
- [reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/reconciliation_report.json) (`checkedAt: 2026-12-25T21:58:25.325Z`)
- [rollback_reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_reconciliation_report.json) (`checkedAt: 2026-12-25T22:03:36.000Z`)
- [rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/rollback_diff_report.json) (`exportedAt: 2026-12-25T22:03:41.819Z`)
- [fk_readiness_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/fk_readiness_report.json) (`checkedAt: 2026-12-25T21:58:37.043Z`)

---

## 1. Executive Reconciliation Summary

Both the **post-import reconciliation** (`2026-12-25T21:58:25.325Z`) and the **post-restore rollback reconciliation** (`2026-12-25T22:03:36.000Z`) against `pbl4_web_phase5d_staging` passed with zero discrepancies:

| Reconciliation Metric | Post-Import (`reconciliation_report.json`) | Post-Restore (`rollback_reconciliation_report.json`) |
| :--- | :--- | :--- |
| **`passed`** | `true` | `true` |
| **`mismatches`** | `[]` (`0` items) | `[]` (`0` items) |
| **`quarantineCounts`** | `dataset: 0`, `consent_grant: 0`, `audit_log: 0`, `community: 0`, `community_member: 0` | `dataset: 0`, `consent_grant: 0`, `audit_log: 0`, `community: 0`, `community_member: 0` |
| **`crossTableOrphanDatasetIds`** | `[]` (`0` orphans) | `[]` (`0` orphans) |
| **`scopeDistribution`** | Expected `CLINICAL_REVIEW: 4` / Actual `CLINICAL_REVIEW: 4` | Expected `CLINICAL_REVIEW: 4` / Actual `CLINICAL_REVIEW: 4` |

---

## 2. Six-Table Source-vs-Target Parity Matrix

Source files verified prior to and throughout reconciliation:
- `eeg_datasets.json`: `4,976 B`, SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`
- `communities.json`: `4,064 B`, SHA-256 `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`

| # | PostgreSQL Target Table | Source Total | Planned | Quarantined | Dedup Refs | Staging DB Count | Post-Restore DB Count | Accounting Matched |
| :-: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| 1 | `ConsentPolicyVersion` | `1` | `1` | `0` | N/A | `1` | `1` | `true` |
| 2 | `EegDataset` | `3` | `3` | `0` | N/A | `3` | `3` | `true` |
| 3 | `EegConsentGrant` | `4` | `4` | `0` | N/A | `4` | `4` | `true` |
| 4 | `EegAccessAuditLog` | `4` | `4` | `0` | N/A | `4` | `4` | `true` |
| 5 | `Community` | `6` | `6` | `0` | N/A | `6` | `6` | `true` |
| 6 | `CommunityMember` | `6` | `6` | `0` | `0` | `6` | `6` | `true` |

---

## 3. Record-Level Entity, Ownership, Consent & Timestamp Mapping

### 3.1 `EegDataset`, `EegConsentGrant` & `EegAccessAuditLog` Parity

All 3 legacy datasets (`rec-01`, `rec-02`, `rec-03`) reconciled with exact metadata, owner username resolution (replacing legacy synthetic `seed-*` `ownerId` / `granteeUserId` strings with canonical PostgreSQL `User` UUIDs), UTC timestamp preservation, `CLINICAL_REVIEW` scope normalization (`4/4`), and lossless audit history (`hist-01..04`):

| Dataset ID | Owner (`seed-*` -> PG UUID) | Anonymized Code | Channels / Rate / Status | Active Consents (`EegConsentGrant`) & `grantedAt` UTC | Audit History (`EegAccessAuditLog`) & `timestamp` UTC |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rec-01` | `hoa_health` (`seed-owner-hoa` -> `42a88437-b4f0-4d17-95e7-72babad3f32a`) | `BN-****84 (Ẩn danh)` | `8` ch / `250 Hz` / `ANALYZED` | `dr_minh` (`2026-11-04T09:20:00.000Z`, `CLINICAL_REVIEW`); `prof_lan` (`2026-11-04T09:25:00.000Z`, `CLINICAL_REVIEW`) | `hist-01` (`DATASET_REGISTERED`, `hoa_health`, `2026-11-04T09:15:00.000Z`); `hist-02` (`CONSENT_GRANTED`, `hoa_health`, `2026-11-04T09:20:00.000Z`) |
| `rec-02` | `hoa_health` (`seed-owner-hoa` -> `42a88437-b4f0-4d17-95e7-72babad3f32a`) | `BN-****29 (Ẩn danh)` | `16` ch / `500 Hz` / `REVIEW_PENDING` | `dr_minh` (`2026-10-31T22:45:00.000Z`, `CLINICAL_REVIEW`) | `hist-03` (`CONSENT_GRANTED`, `hoa_health`, `2026-10-31T22:45:00.000Z`) |
| `rec-03` | `tuan_bme` (`seed-owner-tuan` -> `d567701b-c9ca-4417-afe1-2301ffb9b7ba`) | `BN-****12 (Ẩn danh)` | `8` ch / `250 Hz` / `RAW_RECORDING` | `prof_lan` (`2026-10-28T14:25:00.000Z`, `CLINICAL_REVIEW`) | `hist-04` (`CONSENT_GRANTED`, `tuan_bme`, `2026-10-28T14:25:00.000Z`) |

- **Consent Scope Distribution:** `expected: { "CLINICAL_REVIEW": 4 }`, `actual: { "CLINICAL_REVIEW": 4 }` (all `4` grants reference `ConsentPolicyVersion` `v1.0-legacy-json`).
- **Resolved Grantee UUIDs:**
  - `dr_minh` (`seed-dr-minh` -> `b5cb96cc-b29b-4159-9d22-a0a050211f5f`)
  - `prof_lan` (`seed-prof-lan` -> `a98b8af8-1601-4e94-9925-6f255ffee938`)

### 3.2 `Community` & `CommunityMember` Parity

All `6` communities (`comm-01` through `comm-06`) and `6` membership rows reconciled `1:1` with `0` deduplicated or quarantined references:

| Community ID | Code | Category | Verified Only | Base Members | Migrated `CommunityMember` Usernames | Resolved Member User UUIDs |
| :--- | :--- | :--- | :---: | ---: | :--- | :--- |
| `comm-01` | `BRD-NEURO-01` | `clinical` | `true` | `410` | `dr_minh`, `prof_lan` | `a98b8af8-...ee938`, `b5cb96cc-...11f5f` |
| `comm-02` | `LAB-BCI-02` | `research` | `true` | `288` | `prof_lan` | `a98b8af8-...ee938` |
| `comm-03` | `BRD-PNES-03` | `clinical` | `true` | `178` | *(none)* | *(none)* |
| `comm-04` | `COM-CARE-04` | `patient` | `false` | `1,238` | `dr_minh`, `hoa_health` | `42a88437-...3f32a`, `b5cb96cc-...11f5f` |
| `comm-05` | `COM-SLEEP-05` | `general` | `false` | `890` | *(none)* | *(none)* |
| `comm-06` | `COM-BRAIN-06` | `general` | `false` | `649` | `tuan_bme` | `d567701b-...9b7ba` |

---

## 4. Non-Fabricated Genesis Warnings & Cross-Table FK Readiness

### 4.1 Preserved Non-Fatal Genesis Warnings (`2` Warnings, `0` Fabricated Events)

During dry-run, Apply Run 1, and Idempotency Run 2 ([run1/migration_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/run1/migration_report.json)), the planner emitted `2` non-fatal warnings and fabricated **0** synthetic audit rows:

| Warning Code | Entity Type | Source ID | Detail |
| :--- | :--- | :--- | :--- |
| `MISSING_GENESIS_REGISTRATION_EVENT` | `dataset` | `rec-02` | Dataset `"rec-02"` has no `DATASET_REGISTERED` entry in `accessHistory`; preserving history without fabrication |
| `MISSING_GENESIS_REGISTRATION_EVENT` | `dataset` | `rec-03` | Dataset `"rec-03"` has no `DATASET_REGISTERED` entry in `accessHistory`; preserving history without fabrication |

### 4.2 Cross-Table FK Readiness Comparison (`pbl4_web_phase5d_staging` vs Read-Only `pbl4_web`)

From [fk_readiness_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/fk_readiness_report.json) (`2026-12-25T21:58:37.043Z`):

| Table | Staging (`pbl4_web_phase5d_staging`) | Read-Only `pbl4_web` (Pre-5D-B Finding) |
| :--- | :--- | :--- |
| **`NeuralTrainingSample`** | `12` total / `4` non-null (`rec-01..03`), **`0` orphans (`fkReady: true`)** | `15` total / `7` non-null (`rec-01..03` + **`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`** = **3 orphan `datasetId` refs**) |
| **`DataBankListing`** | `5` total / `3` non-null (`rec-01..03`), **`0` orphans (`fkReady: true`)** | `5` total / `3` non-null (`rec-01..03`), `0` non-canonical IDs |
| **`ConsultationTicket`** | `4` total / `3` non-null (`rec-01..03`), **`0` orphans (`fkReady: true`)** | `4` total / `3` non-null (`rec-01..03`), `0` non-canonical IDs |
| **`DeviceRecordingSession`** | `2` total, `columnExists: false` (`datasetId` not added yet) | `2` total, `columnExists: false` (`datasetId` not added yet) |

> **Pre-5D-B Action Required:** The `3` orphan `datasetId` values (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) in `pbl4_web.NeuralTrainingSample` must be remediated before introducing a strict foreign key to `EegDataset.id` on `pbl4_web`.

---

## 5. Post-Restore Reconciliation & Reverse PG-to-JSON Export Parity

Following full drop, recreate, and logical restore (`neurolink-pg-logical-backup-v1`, SHA-256 `6CBFC423396D74F8DD699291D2A8AE84B2393C1A99617FDD90815B8FA52F88D8`) of `pbl4_web_phase5d_staging`:

1. **Post-Restore Reconciliation** ([rollback_reconciliation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_reconciliation_report.json)): Confirmed `passed: true`, `mismatches: []`, identical `1/3/4/4/6/6` row accounting, `CLINICAL_REVIEW: 4`, and `0` orphans.
2. **Reverse PG-to-JSON Export Parity** ([rollback_diff_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/rollback_export/rollback_diff_report.json)): Exported `3` datasets (`eeg_datasets.exported.json`) and `6` communities (`communities.exported.json`) with **`exactSemanticParity: true`** and **`diffs: []`**.
3. **Documented Semantic Transformations (`6` expected rules in `rollback_diff_report.json`):**
   - `NON_REVERSIBLE_ENRICHMENT`: `EegDataset.ownerId`, `EegConsentGrant.granteeUserId`, and `Community.memberUserIds` replace legacy `seed-*` or empty arrays with resolved PostgreSQL `User` UUIDs.
   - `NORMALIZATION`: `EegConsentGrant.scope` (`CLINICAL_REVIEW`), `EegConsentGrant.purpose`, and sorted/deduplicated `Community.memberUsernames` & `memberUserIds` are deterministically materialized.
   - `LOSSLESS`: All `EegDataset` scalar fields, `EegAccessAuditLog` history entries (`>100` supported without truncation), and `Community` metadata round-trip losslessly.
