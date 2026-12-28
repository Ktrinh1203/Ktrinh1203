# Phase 5D-C2.2 — Historical Orphan Archive Manifest (`NeuralTrainingSample`)

> **Gate Status:** **`APPROVED`**
>
> **Immutability & Scope Disclosure:** All 3 historical orphan `NeuralTrainingSample` rows (`4e5e8efd-0036-491f-95dd-7fe0f32e205e`, `6f517cf1-9c6b-4272-892e-9b4e886634ad`, `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d`) are losslessly archived across all 23 columns in `historical_orphans.json` and cryptographically verified against live `pbl4_web`. **Windows `IsReadOnly=True` (`0o444`) is NOT cryptographic WORM immutability** (a local administrator or privileged process can clear the flag), and the archive currently resides on a single local drive pending an off-host copy for DR. **Do NOT begin Phase 5D-C2.3.**

**Document ID:** `NL-ARCH-P5DC22-ARC-001`  
**Archive Directory:** [historical_orphans](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans)  
**Machine Validation Report:** [archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json)  
**Archive Timestamp (UTC):** `2026-12-26T04:16:16.388128+00:00` (`archiveVersion: "1.0"`, `archiveFormat: "lossless-json"`)

---

## 1. Archived Record Identities & Metadata (`3` Rows, `ORDER BY id ASC`)

| Field | Record 1 | Record 2 | Record 3 |
| :--- | :--- | :--- | :--- |
| **`id` (UUID)** | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` |
| **Original `datasetId`** | `rec-37783a0a` | `rec-48ea768e` | `rec-60c42a5e` |
| **`uploaderId` (UUID)** | `58b0d568-c59f-4a2e-8f6d-6348bdf06085` | `5280a3aa-d1fa-4a5c-94a0-41ae2fe7e503` | `58b0d568-c59f-4a2e-8f6d-6348bdf06085` |
| **`subjectCode`** | `NL-LPHA` | `NL-_LVO` | `SIM-VASC-01` |
| **`clinicalCategory`** | `SLEEP_COGNITIVE` | `VASCULAR_STROKE` | `VASCULAR_STROKE` |
| **`groundTruthLabel`** | `CONTROL` | `ISCHEMIC_STROKE` | `COGNITIVE_FATIGUE` |
| **`split` / `samplingRateHz` / `channelsCount`** | `TRAIN` / `500` / `6` | `TRAIN` / `500` / `6` | `TRAIN` / `500` / `6` |
| **`signalQualityScore` / `tpaLockoutTriggered` / `deidentifiedConfirmed`** | `0.977` / `false` / `true` | `0.985` / `false` / `true` | `0.99` / `false` / `true` |
| **`dar` / `bsi` / `tar` / `pri` / `wpli`** | `0.049` / `0.012` / `0.004` / `0.044` / `0.654` | `11.47` / `0.3901` / `1.031` / `11.177` / `0.5385` | `4.841` / `0.257` / `0.581` / `5.354` / `0.801` |
| **`verifiedById`** | `null` | `null` | `null` |
| **`createdAt` (`TIMESTAMP(3)`)** | `2026-12-08T03:50:00.375` | `2026-12-05T03:57:59.601` | `2026-12-08T03:48:24.839` |
| **Columns Preserved** | `23` | `23` | `23` |
| **`byteForByteMatchLivePbl4Web`** | `true` | `true` | `true` |

---

## 2. Lossless `23`-Column Preservation & Intentional CSV Omission

### 2.1 Why `historical_orphans.csv` Was Intentionally Omitted

Per [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) (`csvOmittedReason`) and [ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md):

> CSV was omitted in favor of lossless JSON (`historical_orphans.json`, `501,764 B`) to preserve ~83 KB nested JSON text columns (`waveformPreviewJson`, `featureVectorJson`, `spectralBandsJson`), exact `NULL` distinctions (`verifiedById = null`), and verbatim `row_to_json(s)::text` payloads without CSV quoting or escaping ambiguity.

### 2.2 Complete `23`-Column Set Preserved per Record (`parsedColumns` + `rawRowToJsonText`)

1. `id` (`uuid`)
2. `datasetId` (`character varying(80)`)
3. `uploaderId` (`uuid`)
4. `subjectCode` (`character varying(60)`)
5. `clinicalCategory` (`ClinicalCategory`)
6. `groundTruthLabel` (`NeuralLabel`)
7. `split` (`DatasetSplit`)
8. `samplingRateHz` (`integer`)
9. `channelsCount` (`integer`)
10. `montage` (`character varying(200)`)
11. `signalQualityScore` (`double precision`)
12. `dar` (`double precision`)
13. `bsi` (`double precision`)
14. `tar` (`double precision`)
15. `pri` (`double precision`)
16. `wpli` (`double precision`)
17. `tpaLockoutTriggered` (`boolean`)
18. `spectralBandsJson` (`text`)
19. `featureVectorJson` (`text`)
20. `waveformPreviewJson` (`text`)
21. `verifiedById` (`uuid`, `null`)
22. `deidentifiedConfirmed` (`boolean`)
23. `createdAt` (`timestamp(3) without time zone`)

---

## 3. Per-Record `row_to_json`, Sub-Field & Combined SHA-256 Fingerprints

### 3.1 Per-Record `row_to_json(s)::text` & Sub-Field SHA-256 Checksums

| Record (`id` / `originalDatasetId`) | Metric | Byte Size | Full 64-Char SHA-256 Digest |
| :--- | :--- | ---: | :--- |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` (`rec-37783a0a`) | `row_to_json(s)::text` | `79,854 B` | `c25551765d03ef4b8e073d33bc633a218da88c27f3d03553ce6fcdc045ab93af` |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` (`rec-37783a0a`) | `spectralBandsJson` | `60 B` | `3ce43a166db649b8113fa2a17b14f6155381ad040ab7b52168d2808e040f01fb` |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` (`rec-37783a0a`) | `featureVectorJson` | `704 B` | `a51318fde7de1e28bf44eaa96e2090cf7ba8ef6cf2ab2b39337dd29a3568afe0` |
| `4e5e8efd-0036-491f-95dd-7fe0f32e205e` (`rec-37783a0a`) | `waveformPreviewJson` | `78,409 B` | `357d4376b86918ac98c5c0bfb88b14c15558ce64da22a73af5a8365f42914ebd` |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` (`rec-48ea768e`) | `row_to_json(s)::text` | `84,502 B` | `f3c3312bbeeefde146c363344f87411b03b302b03d7254b6a5754c2ba0681b3f` |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` (`rec-48ea768e`) | `spectralBandsJson` | `60 B` | `7f184ea4f98d636f4d7daf8eceed0ecc0fdbb6a294cb186b3b0d314b7f443975` |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` (`rec-48ea768e`) | `featureVectorJson` | `587 B` | `67a49beb1f2aed6f9bfd7f3522fda91993c2139f7c1d8447a54b174949c9f4b2` |
| `6f517cf1-9c6b-4272-892e-9b4e886634ad` (`rec-48ea768e`) | `waveformPreviewJson` | `83,151 B` | `940e7b1826f1eb9d864a85bef69922cbb0ee2488efc173532aa32c048aa40f13` |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` (`rec-60c42a5e`) | `row_to_json(s)::text` | `84,924 B` | `f44da78c5a77ba46253f159bae4f46514f4990fc8cf0230c0d31ce53760e45ca` |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` (`rec-60c42a5e`) | `spectralBandsJson` | `60 B` | `0f4297ddc635271be76bb597cbbb08a46115f435eebd2db36ca1dd65da58da7b` |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` (`rec-60c42a5e`) | `featureVectorJson` | `704 B` | `73d8fb0c1917be7cd1459422cdce1d306532a243639b340e5af63524eca3685f` |
| `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` (`rec-60c42a5e`) | `waveformPreviewJson` | `83,466 B` | `22cddf437126c6ed2b71eaa9689513b591337f3a309278839875f37a1592a0ef` |

- **Combined `|`-Joined 3-Row Fingerprint (`ORDER BY id ASC`):**  
  `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`

---

## 4. Archive File Checksums & `archive_validation_report.json`

### 4.1 Complete Archive File Inventory (`IsReadOnly=True` on All Listed Archive Files)

| File (Relative to `historical_orphans/`) | Bytes | `IsReadOnly` | Full 64-Char SHA-256 Digest | `archive_validation_report.json` Match |
| :--- | ---: | :--- | :--- | :--- |
| [historical_orphans.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/historical_orphans.json) | `501,764 B` | `True` | `546fb20c43fb92a070dc8a1c15cb4b5062e9583f9f2e4fcf1cba8d11295c5687` | `true` |
| [manifest.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/manifest.json) | `2,256 B` | `True` | `f55586cc981163006c785d389d0f19f34b60c1d4b407b9a0d472c454f34c7065` | `true` |
| [ARCHIVE_README.md](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/ARCHIVE_README.md) | `2,017 B` | `True` | `4526732dbdb1daffd668118bf6157180deb7dc428639d7d17b9f3ae07394f03e` | `true` |
| [SHA256SUMS.txt](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/historical_orphans/SHA256SUMS.txt) | `342 B` | `True` | `f8f179f0c1d200b6622157c83890d4c23bfbfd4910884872d66f07b875d9a898` | *(checksum index file)* |
| [../pbl4_web_full.dump](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/pbl4_web_full.dump) | `294,876 B` | `True` | `1b92bb004fa9175b2f770d927522373aa4b2d6323c4b25e195e6b0ce07ccc57a` | `true` |

### 4.2 Round-Trip Validation Summary ([archive_validation_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_c2_2_20261226T041606Z/archive_validation_report.json))

- **`passed`:** `true`
- **`validatedAtUtc`:** `2026-12-26T04:16:16.766722+00:00`
- **`checksumVerifications`:** `4/4` matched (`match: true`)
- **`roundTripRecords`:** `3/3` matched live `pbl4_web` (`keys: 23`, `byteForByteMatchLivePbl4Web: true`)
- **`combinedThreeRowSha256`:** `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b`

### 4.3 Security & Storage Notice

Windows `IsReadOnly=True` (`0o444`) protects archived files only against accidental unprivileged overwrites; it is **not** cryptographic WORM immutability. Cryptographic integrity relies on validating the SHA-256 checksums recorded above against `SHA256SUMS.txt` and `manifest.json`. Because all artifacts currently sit on a single local drive (`D:\`), replicate this directory off-host before Phase 5D-C2.3 execution.

---

## 5. Final Gate

**Final Status:** **`APPROVED`**
