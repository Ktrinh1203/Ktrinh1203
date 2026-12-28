# Phase 5D-C2.1 — ML Training Eligibility Test Validation Report

> **[GATE_STATUS: APPROVED WITH RESTRICTIONS]**
>
> **Validation Summary:** TypeScript checks, production `server` and `client` builds (`2,031` modules, `819ms`), all `17/17` backend Vitest files (`134/134` tests against `pbl4_web_test` in `64.96s`), all `3/3` isolated PostgreSQL specs (`18/18` tests against `pbl4_web_phase5dc21_iso` in `33.33s`), and the live Web Playwright smoke suite (`1440x900`) passed with **exit code `0`** and **zero** mutations to `pbl4_web` or `server/storage/state/*.json`.

**Document ID:** `NL-ARCH-P5DC21-VAL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Test Suites:** [phase5d_c21_training_eligibility.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_training_eligibility.test.ts), [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts), [vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts)

---

## 1. Full Verification Results Matrix

| # | Command / Verification Target | Environment / Database | Exit Code | Result & Timing | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `npm.cmd run typecheck` | Workspace (`server` + `client`) | `0` | **PASS** | Zero TypeScript errors |
| 2 | `npm.cmd run build -w server` | `server` (`tsc`) | `0` | **PASS** | Clean production JS emit |
| 3 | `npm.cmd run build -w client` | `client` (`vite build`) | `0` | **PASS** (`2,031` modules, `819ms`) | Zero client build errors |
| 4 | Isolated PG (`vitest.isolated.config.ts`) | `pbl4_web_phase5dc21_iso` | `0` | **3/3 files, 18/18 tests PASS** (`33.33s`) | `phase5d_c21_postgres_eligibility.spec.ts` (`5/5`), `phase5d_c1_postgres_integrity.spec.ts` (`6/6`), `phase5c_postgres_isolated.spec.ts` (`7/7`) |
| 5 | Full Backend Vitest (`npm.cmd test -w server`) | `pbl4_web_test` | `0` | **17/17 files, 134/134 tests PASS** (`64.96s`) | Includes `phase5d_c21_training_eligibility.test.ts` (`8/8`) + all 16 existing suites |
| 6 | Live Web Playwright Smoke (`1440x900`) | `STATE_STORE_BACKEND=json`, `:4000` -> `pbl4_web_phase5dc21_iso`, `:5173` | `0` | **PASS** (`0` console/page/4xx/5xx errors) | `dr_minh` `/eeg?tab=neural-db` rendered `12` seeded samples (`Tổng: 12`, `Duyệt: 9/12`); `?format=csv` & `?format=csv&verifiedOnly=false` both `200`, `x-neurolink-eligibility-enforced: true`, `eligible-count: 0`, `excluded-count: 12`, `lineCount: 1` |

---

## 2. Full Backend Vitest Breakdown (`17/17` Files, `134/134` Tests PASS)

| # | Test File (`server/tests/`) | Test Count | Status | Scope Covered |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `auth.test.ts` | `14` | **PASS** | Authentication, sessions, password & CSRF flows |
| 2 | `contributions_and_rewards.test.ts` | `7` | **PASS** | Contributions review & credit reward workflows |
| 3 | `discovery_and_moderation.test.ts` | `4` | **PASS** | Search, discovery, reporting & moderation |
| 4 | `fintech_security_and_payments.test.ts` | `10` | **PASS** | Credit ledger hash-chain, VietQR topups & payout locking |
| 5 | `full_system_verification.test.ts` | `2` | **PASS** | End-to-end platform smoke flows |
| 6 | `messaging.test.ts` | `3` | **PASS** | Direct conversations & messaging |
| 7 | `phase1_p0_security.test.ts` | `7` | **PASS** | Phase 1 P0 security & authorization controls |
| 8 | `phase3_eeg_integrity_and_consent.test.ts` | `5` | **PASS** | EEG dataset integrity, `_meta` round-trip & fail-closed JSON-mode export |
| 9 | `phase5a_schema_migration.test.ts` | `6` | **PASS** | Phase 5A schema tables, CHECK constraints & audit triggers |
| 10 | `phase5b_json_migration.test.ts` | `14` | **PASS** | JSON-to-PG backfill, reconciliation & rollback safety |
| 11 | `phase5c_repository_unit.test.ts` | `15` | **PASS** | Repository contracts, config flags & shadow verification |
| 12 | [phase5d_c21_training_eligibility.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_training_eligibility.test.ts) | `8` | **PASS** | Phase 5D-C2.1 eligibility policy (`7` unit/service tests + `1` HTTP JSON-mode non-bypassability test) |
| 13 | `phase5d_referential_integrity.test.ts` | `13` | **PASS** | Phase 5D-C1 unit, repo, HTTP integration & failure injection |
| 14 | `social.test.ts` | `7` | **PASS** | Posts, comments, likes, follows & notifications |
| 15 | `unified_architecture.test.ts` | `1` | **PASS** | Unified server routing & architecture smoke |
| 16 | `unified_eeg_and_startup_pillars.test.ts` | `6` | **PASS** | qEEG workstation, Neural DB fail-closed export, Consultations, Data Bank & Self-Service |
| 17 | `verification.test.ts` | `12` | **PASS** | Professional credential verification state machine |
| — | **Total (`17` files)** | **`134`** | **PASS (`100%`)** | **`64.96s`, zero failures, zero skipped assertions** |

---

## 3. Isolated PostgreSQL Suite Breakdown (`3/3` Files, `18/18` Tests PASS)

| # | Spec File (`server/tests/`) | Test Count | Status | Verified Scope |
| :--- | :--- | :--- | :--- | :--- |
| 1 | [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts) | `5` | **PASS** | Mixed-schema & `schemaVersion` export with `AI_TRAINING` grants; consent lifecycle failures; historical 4-record clone exclusion + Option 2 nullification; `shadow_verify` zero-write fail-closed; auth & `/stats`/`/samples` preservation |
| 2 | `phase5d_c1_postgres_integrity.spec.ts` | `6` | **PASS** | Phase 5D-C1 HTTP enforcement, `$transaction` rollback, `FOR SHARE` concurrency, zero silent fallback |
| 3 | `phase5c_postgres_isolated.spec.ts` | `7` | **PASS** | Phase 5C startup validation, parity, immutable audit trigger, CHECK rollbacks, `shadow_verify` |
| — | **Total (`3` files)** | **`18`** | **PASS (`100%`)** | **`33.33s` against `pbl4_web_phase5dc21_iso`** |

---

## 4. Section 8 Required Test Case Mapping (`12/12` Cases Covered)

| # | Required Section 8 Test Case | Verified Test Location(s) | Observed Verified Outcome |
| :--- | :--- | :--- | :--- |
| **1** | **Canonical v1 EEG Acceptance (`py` + `ts`)** | `phase5d_c21_training_eligibility.test.ts` (`L65-L101`); `phase5d_c21_postgres_eligibility.spec.ts` Test `1` (`L189-L314`) | Both `py_v1_6ch10_asym6_wpli6_glob8` (`python_qeeg_service`) and `ts_v1_6ch11_glob14` (`ts_dsp_fallback`) accepted with `eligible: true`, `reasons: []` when peer-verified & `AI_TRAINING`-consented |
| **2** | **Unsupported Modality (`ECG`) Rejection** | `phase5d_c21_training_eligibility.test.ts` (`L103-L111`, `L115`, `L138`) | `modality: 'ECG'` fails closed with `UNSUPPORTED_MODALITY` |
| **3** | **Non-Short-Circuiting Multi-Reason Collection** | `phase5d_c21_training_eligibility.test.ts` (`L113-L154`) | Single broken candidate emits all `14` concurrent failure codes across modality, verification, provenance, schema, signal, label, de-id, and consent |
| **4** | **Self-Verification, Engine/Schema Pair & Signal Integrity** | `phase5d_c21_training_eligibility.test.ts` (`L156-L307`) | Rejects `SELF_VERIFIED_SAMPLE`, `INVALID_ENGINE_SOURCE`, `INCOMPATIBLE_SCHEMA_VERSION`, `INCOMPATIBLE_ENGINE_SCHEMA_PAIR`, `INCOMPLETE_FEATURE_VECTOR` (short/81-len/non-numeric), and `CORRUPTED_WAVEFORM_PREVIEW` (missing channel/length mismatch) |
| **5** | **`ALLOWED_CATEGORY_LABELS` Matrix Enforcement** | `phase5d_c21_training_eligibility.test.ts` (`L309-L324`) | Accepts all `9` valid category/label combinations across `4` categories and rejects `HARDWARE_BCI` + `HEMORRHAGIC_STROKE` (`INVALID_CATEGORY_LABEL_PAIR`) |
| **6** | **Consent Context Resolution (`null` / `json` / `shadow_verify` / `postgres`)** | `phase5d_c21_training_eligibility.test.ts` (`L326-L407`) | Returns `UNAVAILABLE` for `datasetId: null`, `json`, and `shadow_verify`; distinguishes `ACTIVE`, `REVOKED`, `EXPIRED` (explicit + past `expiresAt`), and `MISSING` in `postgres` |
| **7** | **Mixed-Schema & `schemaVersion`-Filtered Export + Headers** | `phase5d_c21_training_eligibility.test.ts` (`L409-L530`); `phase5d_c21_postgres_eligibility.spec.ts` Test `1` (`L276-L314`) | Unfiltered PG export emits `X-NeuroLink-Mixed-Schemas: true` & `X-NeuroLink-Schemas`; `?schemaVersion=ts_v1_6ch11_glob14` narrows to `1` eligible row and omits `X-NeuroLink-Mixed-Schemas`; excluded PII absent from body |
| **8** | **Consent Lifecycle Failures (`CLINICAL_REVIEW`, `REVOKED`, `EXPIRED`, `null`)** | `phase5d_c21_postgres_eligibility.spec.ts` Test `2` (`L316-L406`) | `eligible-count: 0`, `excluded-count: 4`, `exclusion-summary: CONSENT_EXPIRED:1,CONSENT_METADATA_UNAVAILABLE:1,CONSENT_NOT_GRANTED:1,CONSENT_REVOKED:1` |
| **9** | **Historical 4-Record Exclusion & Option 2 Nullification** | `phase5d_c21_postgres_eligibility.spec.ts` Test `3` (`L408-L570`) | Synthetic clones of the `3` Phase 5D-B orphans + `ADS1299-FTG-12` yield `eligible-count: 0`, `excluded-count: 4` both before and after `datasetId = NULL` |
| **10** | **`shadow_verify` Zero-Write & Fail-Closed Export** | `phase5d_c21_postgres_eligibility.spec.ts` Test `4` (`L572-L664`) | Even with an `ACTIVE` `AI_TRAINING` row in shadow PG, `shadow_verify` fails closed (`eligible-count: 0`, `CONSENT_METADATA_UNAVAILABLE:1`) with `0` writes to `EegDataset`, `EegConsentGrant`, `EegAccessAuditLog` |
| **11** | **Non-Bypassable HTTP Export & Auth / Shape Preservation** | `phase5d_c21_training_eligibility.test.ts` (`L537-L603`); `phase5d_c21_postgres_eligibility.spec.ts` Test `5` (`L666-L783`) | `verifiedOnly=false` / `includeUnverified=true` / `skipConsentCheck=true` / `bypassEligibility=true` ignored; general users get `403`; self-verify gets `403 SELF_VERIFICATION_PROHIBITED`; `/stats` & `/samples` shapes unchanged |
| **12** | **Live Web UI + Export Playwright Smoke (`1440x900`)** | Live `STATE_STORE_BACKEND=json` (`:4000` + `:5173`) | `dr_minh` rendered `12` seeded samples (`Tổng: 12`, `Duyệt: 9/12`); `?format=csv` & `?format=csv&verifiedOnly=false` both `200`, `eligible-count: 0`, `excluded-count: 12`, `lineCount: 1`, `0` console/page/4xx/5xx errors |

---

## 5. Historical 4-Record Exclusion & Immutability Evidence

### 5.1 Synthetic-Clone Regression Proof (No Hardcoding in Production Policy)

`training-eligibility.policy.ts` contains **zero** hardcoded record UUIDs, dataset IDs, or `subjectCode` strings. Instead, [phase5d_c21_postgres_eligibility.spec.ts:L408-L570](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts#L408-L570) inserts isolated synthetic clones into `pbl4_web_phase5dc21_iso` matching the exact metadata/label shapes of all `4` historical unverified `TRAIN` records:

| Record / `subjectCode` | Sample UUID (Isolated Clone) | Pre-Nullification Exclusion Codes | Post-Option-2 (`datasetId = NULL`) Exclusion Codes |
| :--- | :--- | :--- | :--- |
| `NL-_LVO` (`rec-48ea768e`) | `6f517cf1-9c6b-4272-892e-9b4e886634ad` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `CONSENT_NOT_GRANTED` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `CONSENT_METADATA_UNAVAILABLE` |
| `SIM-VASC-01` (`rec-60c42a5e`) | `ecfecca8-2cd0-4b31-bf01-3c832c56ed3d` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `INVALID_CATEGORY_LABEL_PAIR`, `CONSENT_NOT_GRANTED` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `INVALID_CATEGORY_LABEL_PAIR`, `CONSENT_METADATA_UNAVAILABLE` |
| `NL-LPHA` (`rec-37783a0a`) | `4e5e8efd-0036-491f-95dd-7fe0f32e205e` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `CONSENT_NOT_GRANTED` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `CONSENT_METADATA_UNAVAILABLE` |
| `ADS1299-FTG-12` (`datasetId: null`) | *(auto UUID)* | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `CONSENT_METADATA_UNAVAILABLE` | `UNVERIFIED_SAMPLE`, `MISSING_PROVENANCE`, `MISSING_SCHEMA_VERSION`, `CONSENT_METADATA_UNAVAILABLE` |

### 5.2 Database, JSON & Process Isolation Proofs (Before == After)

| Asset / Check | Verified Before & After State |
| :--- | :--- |
| **`pbl4_web` (Read-Only Dev DB)** | `_prisma_migrations=8`, `public_tables=36`, `NeuralTrainingSample=15`, `DataBankListing=5`, `ConsultationTicket=4` |
| **3-Orphan-Row SHA-256 (`pbl4_web`)** | `123e5176a34ca7fb763988ed37313a599f9b76490d0bdcf5d33b30b03cefb10b` (unchanged) |
| **`ADS1299-FTG-12` SHA-256 (`pbl4_web`)** | `eab59d326802e9b7c88407b5bcfac5c5c4418e305be97413d3737545b706df93` (unchanged) |
| **PostgreSQL User Databases** | `remaining_user_dbs={pbl4_web,pbl4_web_test}` (`pbl4_web_phase5dc21_iso` cleaned up) |
| **`eeg_datasets.json` SHA-256** | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` (`4,976 B`, unchanged) |
| **`communities.json` SHA-256** | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` (`4,064 B`, unchanged) |
| **Ports & Processes Post-Run** | TCP `5432` / `4000` / `5173` **closed**; `postgres_count=0`; `postmaster_pid=False` |

---

## 6. Final Gate

**Final Gate Status:** **`APPROVED WITH RESTRICTIONS`**
