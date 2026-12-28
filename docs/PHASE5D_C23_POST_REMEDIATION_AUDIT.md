# Phase 5D-C2.3 — Post-Remediation Read-Only Audit Report

> **Final Status:** **`APPROVED`**
>
> **Operational Note:** Phase 5D-C2.2 backup and archive artifacts remain on a single local drive (`D:\`) pending an off-host DR copy. **No** Phase 5D-D work, foreign-key activation, or PostgreSQL cutover (`STATE_STORE_BACKEND='postgres'`) has started.

**Document ID:** `NL-ARCH-P5DC23-AUD-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Audited Database:** `pbl4_web` (`PostgreSQL 16.14`, `public` schema, `default_transaction_read_only = on`)  
**Stage A Baseline JSON:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\phase5dc23_stageA_baseline.json`  
**Stage B Audit JSON:** `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\phase5dc23_stageB_audit.json`

---

## 1. Fresh Read-Only Post-Commit Audit Summary (`default_transaction_read_only = on`)

Following `COMMIT;` at `2026-12-26T04:37:11.285344+00:00`, a fresh read-only PostgreSQL session (`readOnlyEnforced: true`) audited `pbl4_web`, `pbl4_web_test`, C2.2 archive/backup files, and `server/storage/state/*.json`.

| Audit Criterion (Section 8) | Expected | Observed (`pbl4_web`) | Verdict |
| :--- | :--- | :--- | :--- |
| **Read-Only Audit Enforcement** | `default_transaction_read_only = on` | `readOnlyEnforced: true` | **PASS** |
| **Target Rows Existence** | `3/3` target UUIDs exist | `3/3` target rows present (`ORDER BY id`) | **PASS** |
| **Target `datasetId` Nullification** | `3/3` `datasetId IS NULL` | `3/3` `datasetId = null` | **PASS** |
| **`id`, `verifiedById`, `split` Preservation** | Unchanged (`verifiedById = null`, `split = 'TRAIN'`) | `3/3` unchanged (`0` diffs) | **PASS** |
| **22 Non-`datasetId` Columns Integrity** | `22/22` columns unchanged per row (`0` diffs) | `22/22` unchanged across all `3` rows (`unexpectedDiffCount = 0`) | **PASS** |
| **`NeuralTrainingSample` Total Rows** | `15` | `15` (`4` non-null + `11` null `datasetId`) | **PASS** |
| **Unrelated Rows Changed (`12` Rows)** | `0` rows changed (SHA-256 unchanged) | `0` changed (`cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`) | **PASS** |
| **Unrelated Tables Changed (`36` Public Tables)** | `0` tables changed (`diffCount = 0`) | `36/36` exact parity (`diffCount = 0`) | **PASS** |
| **Remaining Target Orphans** | `0` | `0` (`rec-01: 1`, `rec-02: 2`, `rec-03: 1`, `null: 11`) | **PASS** |
| **C2.2 Archive & Backup Integrity** | `5/5` files unchanged | `5/5` SHA-256s unchanged (`unchangedVsBaseline: true`) | **PASS** |

---

## 2. Detailed 23-Column Comparison & Per-Row Byte / SHA-256 Proof

### 2.1 Complete `23`-Column Schema Parity Matrix (`NeuralTrainingSample`)

Every target row has `23` columns (`changedColumnsCount = 1`, `unchangedColumnsVerifiedCount = 22`, `unexpectedDiffCount = 0`).

| # | Column Name | Target 1 (`4e5e8efd-...`) | Target 2 (`6f517cf1-...`) | Target 3 (`ecfecca8-...`) | Audit Status |
| ---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `id` | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | Unchanged |
| 2 | **`datasetId`** | **`rec-37783a0a` -> `null`** | **`rec-48ea768e` -> `null`** | **`rec-60c42a5e` -> `null`** | **Intended Remediation (`-10 B`/row)** |
| 3 | `uploaderId` | Unchanged | Unchanged | Unchanged | Unchanged |
| 4 | `subjectCode` | `NL-LPHA` | `NL-_LVO` | `SIM-VASC-01` | Unchanged |
| 5 | `clinicalCategory` | `SLEEP_COGNITIVE` | `VASCULAR_STROKE` | `VASCULAR_STROKE` | Unchanged |
| 6 | `groundTruthLabel` | `CONTROL` | `ISCHEMIC_STROKE` | `COGNITIVE_FATIGUE` | Unchanged |
| 7 | `split` | `TRAIN` | `TRAIN` | `TRAIN` | Unchanged |
| 8 | `samplingRateHz` | Unchanged | Unchanged | Unchanged | Unchanged |
| 9 | `channelsCount` | Unchanged | Unchanged | Unchanged | Unchanged |
| 10 | `montage` | Unchanged | Unchanged | Unchanged | Unchanged |
| 11 | `signalQualityScore` | Unchanged | Unchanged | Unchanged | Unchanged |
| 12 | `dar` | Unchanged | Unchanged | Unchanged | Unchanged |
| 13 | `bsi` | Unchanged | Unchanged | Unchanged | Unchanged |
| 14 | `tar` | Unchanged | Unchanged | Unchanged | Unchanged |
| 15 | `pri` | Unchanged | Unchanged | Unchanged | Unchanged |
| 16 | `wpli` | Unchanged | Unchanged | Unchanged | Unchanged |
| 17 | `tpaLockoutTriggered` | Unchanged | Unchanged | Unchanged | Unchanged |
| 18 | `spectralBandsJson` | `60 B` (`3ce43a16...`) | `60 B` (`7f184ea4...`) | `60 B` (`0f4297dd...`) | Unchanged |
| 19 | `featureVectorJson` | `704 B` (`a51318fd...`) | `587 B` (`67a49beb...`) | `704 B` (`73d8fb0c...`) | Unchanged |
| 20 | `waveformPreviewJson` | `78,409 B` (`357d4376...`) | `83,151 B` (`940e7b18...`) | `83,466 B` (`22cddf43...`) | Unchanged |
| 21 | `verifiedById` | `null` | `null` | `null` | Unchanged |
| 22 | `deidentifiedConfirmed` | Unchanged | Unchanged | Unchanged | Unchanged |
| 23 | `createdAt` | Unchanged | Unchanged | Unchanged | Unchanged |

### 2.2 Per-Row `row_to_json(s)::text` Byte Deltas (`-10 B`) & SHA-256 Transitions

In `row_to_json(s)::text`, replacing `"rec-xxxxxxxx"` (`14` ASCII characters including surrounding double quotes) with `null` (`4` ASCII characters) reduces each row payload by **exactly `-10 B`**:

| Target UUID | Pre-Stage B Bytes | Post-Stage B Bytes | Byte Delta | Pre-Stage B `row_to_json` SHA-256 | Post-Stage B `row_to_json` SHA-256 |
| :--- | ---: | ---: | ---: | :--- | :--- |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `79,854 B` | `79,844 B` | **`-10 B`** | `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` | `136dea84662aba94ade739d38d8befb667a7279f105dbada76d3a83b014a4477` |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `84,502 B` | `84,492 B` | **`-10 B`** | `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` | `57a3d6ce57ea3a2871298e4a976c1ca6225e60cbe58d29e03f2dd88720ca510e` |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `84,924 B` | `84,914 B` | **`-10 B`** | `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` | `e35a99c2808092b6b7ae548fc84639fd5e2ca665d299ecfe381b939a0b09221b` |

- **Combined `|`-Joined 3-Row SHA-256 (`ORDER BY s."id" ASC`):**
  - **Before Stage B:** `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`
  - **After Stage B:** `7dad5007a6a3954705ccf393fb966f7d58ce07e01e1033470bae854184498e04`

### 2.3 Exact `9` Sub-Field SHA-256 Digests (Unchanged Before & After Commit)

| Target UUID | `spectralBandsJson` (`60 B`) SHA-256 | `featureVectorJson` SHA-256 | `waveformPreviewJson` SHA-256 |
| :--- | :--- | :--- | :--- |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb` | `a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0` (`704 B`) | `357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd` (`78,409 B`) |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975` | `67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2` (`587 B`) | `940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13` (`83,151 B`) |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b` | `73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f` (`704 B`) | `22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef` (`83,466 B`) |

---

## 3. Unrelated `12`-Row `NeuralTrainingSample` Integrity Proof

All `12` non-target rows in `public."NeuralTrainingSample"` were verified via `string_agg(row_to_json(s)::text, '|' ORDER BY s."id")`:

- **Row Count:** `12` (`matchesBaseline: true`)
- **Stage A Baseline SHA-256:** `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`
- **Stage B Post-Commit SHA-256:** `cac523246f87b5cad83918aeece841e1b92fbf1ffda8645d2bf8d43eeccf50ab`
- **Verified Unrelated Row UUIDs (`12`):**
  1. `0dc44c18-6d3d-47f6-a88c-973e67e36a39`
  2. `14817ba7-01c3-4c36-8c5e-3e985bb29a8c`
  3. `2daec7d5-194f-487d-83fe-6fdb3f87f533`
  4. `47dba72a-df4c-4f2e-b0b8-50ad4cdd2c23`
  5. `7b1de7ba-ebcc-46f9-9b99-387b20e4b284`
  6. `81210ded-a771-4d66-87dd-d44ddde01d74`
  7. `a63009b4-283e-4d3a-8bc2-5f2f4833cd98`
  8. `b7f5d74e-dbed-4bb7-b1e1-779829208f03`
  9. `c94acf66-7e7d-4476-8b90-d704c73271f4`
  10. `caf1fb33-9940-4206-8f17-45afdd2d56c6`
  11. `d20614c5-2dea-4d67-82a0-b2cb99e541b2`
  12. `d63f636b-711a-4051-86f3-7bed8d22db22`

---

## 4. Complete `36/36` Public Table Row-Count Parity (`Stage A == Stage B`, `0` Diffs)

| # | Public Table | Stage A Rows | Stage B Rows | Diff | # | Public Table | Stage A Rows | Stage B Rows | Diff |
| ---: | :--- | ---: | ---: | ---: | ---: | :--- | ---: | ---: | ---: |
| 1 | `Comment` | `3` | `3` | `0` | 19 | `NeuralTrainingSample` | `15` | `15` | `0` |
| 2 | `ConsultationReply` | `2` | `2` | `0` | 20 | `Notification` | `21` | `21` | `0` |
| 3 | `ConsultationTicket` | `4` | `4` | `0` | 21 | `PaymentOrder` | `46` | `46` | `0` |
| 4 | `Contribution` | `2` | `2` | `0` | 22 | `PayoutRequest` | `0` | `0` | `0` |
| 5 | `ContributionReview` | `2` | `2` | `0` | 23 | `Post` | `4` | `4` | `0` |
| 6 | `Conversation` | `4` | `4` | `0` | 24 | `PostLike` | `9` | `9` | `0` |
| 7 | `ConversationParticipant` | `8` | `8` | `0` | 25 | `PostMedia` | `0` | `0` | `0` |
| 8 | `CreditTransaction` | `32` | `32` | `0` | 26 | `ProfessionalProfile` | `5` | `5` | `0` |
| 9 | `CreditWallet` | `7` | `7` | `0` | 27 | `Report` | `0` | `0` | `0` |
| 10 | `DataBankListing` | `5` | `5` | `0` | 28 | `RewardCatalog` | `5` | `5` | `0` |
| 11 | `DataBankPurchase` | `1` | `1` | `0` | 29 | `RewardRedemption` | `0` | `0` | `0` |
| 12 | `DeviceAlert` | `2` | `2` | `0` | 30 | `Session` | `63` | `63` | `0` |
| 13 | `DeviceRecordingSession` | `2` | `2` | `0` | 31 | `User` | `7` | `7` | `0` |
| 14 | `DeviceTelemetryLog` | `26` | `26` | `0` | 32 | `VerificationAuditLog` | `10` | `10` | `0` |
| 15 | `Follow` | `7` | `7` | `0` | 33 | `VerificationDocument` | `5` | `5` | `0` |
| 16 | `HardwareDevice` | `2` | `2` | `0` | 34 | `VerificationRequest` | `5` | `5` | `0` |
| 17 | `HealthCheckIn` | `9` | `9` | `0` | 35 | `WorkingPlanBlock` | `6` | `6` | `0` |
| 18 | `Message` | `3` | `3` | `0` | 36 | `_prisma_migrations` | `8` | `8` | `0` |

---

## 5. Orphan Distribution, Archive Preservation & Non-Target Asset Checks

### 5.1 Post-Remediation `datasetId` Distribution & Orphan Status

| `datasetId` Value | Post-Stage B Count | Status |
| :--- | ---: | :--- |
| `rec-01` | `1` | Seeded dataset intact |
| `rec-02` | `2` | Seeded dataset intact |
| `rec-03` | `1` | Seeded dataset intact |
| `null` (`datasetId IS NULL`) | `11` | `8` pre-existing + `3` remediated historical orphans |
| **Remaining Target Orphans (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`)** | **`0`** | `remainingTargetOrphans: 0` |
| **Total `NeuralTrainingSample` Rows** | **`15`** | `4` non-null + `11` null |

### 5.2 C2.2 Archive, Backup, JSON State & `pbl4_web_test` Preservation

| Asset | Size | Verified Post-Run SHA-256 (Lowercase) | Matches Baseline |
| :--- | ---: | :--- | :--- |
| [pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) | `294,876 B` | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` | `true` |
| [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) | `501,764 B` | `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687` | `true` |
| [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) | `2,256 B` | `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065` | `true` |
| [SHA256SUMS.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/SHA256SUMS.txt) | `342 B` | `f8f179f0c1d200b6622157c83890d4c23bfbfd4910884872d66f07b875d9a898` | `true` |
| [ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md) | `2,017 B` | `4526732dbdb1daffd668118bf6157180deb7dc428639d7d17b9f3ae07394f03e` | `true` |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976 B` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | `true` |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064 B` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | `true` |

- **`pbl4_web_test` Read-Only Verification:** `transaction_read_only = 'on'`, `prisma_migrations_count = 9`, `public_tables_count = 43`, `eeg_dataset_count = 0`, `community_count = 0` (completely untouched).

---

## 6. Final Verdict

**Final Status:** **`APPROVED`** *(C2.2 backups remain on a single local drive pending off-host DR copy; no Phase 5D-D, FK activation, or PostgreSQL cutover started.)*
