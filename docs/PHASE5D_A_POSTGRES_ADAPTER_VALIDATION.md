# Phase 5D-A PostgreSQL Adapter, Guard & Web Regression Validation

> **[GATE_STATUS: BLOCKED]**
>
> **Gate Classification Scope:** Phase 5D-A remains strictly **`[GATE_STATUS: BLOCKED]`** overall solely because:
> 1. Native PostgreSQL client binaries (`pg_dump.exe` / `psql.exe`) are unavailable on this Windows host, blocking literal execution of the Section 3 `pg_dump` physical backup gate (detailed in [PHASE5D_A_ROLLBACK_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_ROLLBACK_VALIDATION.md)).
> 2. Read-only `pbl4_web` contains **3 orphan `NeuralTrainingSample.datasetId` rows** (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) absent from `eeg_datasets.json`, creating a mandatory Pre-5D-B remediation blocker for `pbl4_web` (detailed in [PHASE5D_A_FOREIGN_KEY_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_FOREIGN_KEY_READINESS.md)).
>
> **Staging Functional Verdict:** **ALL** PostgreSQL adapter guards, startup schema checks, live HTTP API exercises, DB constraint rollbacks, no-silent-fallback proofs, and end-to-end Web UI regression checks against `pbl4_web_phase5d_staging` **PASSED 100%**.

**Document ID:** `NL-ARCH-P5DA-PGV-001`  
**Target Staging Database:** `pbl4_web_phase5d_staging` *(disposable staging database; dropped and verified absent post-rehearsal)*  
**Primary Evidence Artifacts:**
- [postgres_adapter_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/postgres_adapter_report.json) (`1,735 B`, SHA-256 `83A1DFACDB5E289EF917A6C6FD96B76D90B96A5A73D8015114DE4F059BB3914C`)
- [web_regression_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/web_regression_report.json) (`2,529 B`, SHA-256 `EB5A4986C47EA62D341CC4D1EBDA786BBFAE7D31CEBCBE0D1442F1ED0F56C571`)
- [final_isolation_proof.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/final_isolation_proof.json) (`463 B`, SHA-256 `D7C3CD7955DB688820BEFFA75F39083DEC54CA7E56F40455C45E049C18103BC0`)
- [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) (`L1-L137`)
- [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts) (`L1-L111`)

---

## 1. Approved Opt-In Configuration & Unweakened Phase 5C Guards

The staging adapter rehearsal ran under explicit non-production opt-in flags targeting only the isolated staging database (`pbl4_web_phase5d_staging`), while verifying that both Phase 5C safety guards in [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) remain intact and unweakened.

### 1.1 Approved Staging Runtime Environment

| Variable | Approved Staging Value | Purpose & Safety Boundary |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Permits staging opt-in while keeping `NODE_ENV=production` hard-blocked |
| `STATE_STORE_BACKEND` | `postgres` | Routes EEG governance and community repositories to `PrismaEegDatasetRepository` and `PrismaCommunityRepository` |
| `STATE_STORE_POSTGRES_OPT_IN` | `true` | Satisfies explicit Phase 5C opt-in requirement |
| `DATABASE_URL` | `postgresql://[REDACTED]@localhost:5432/pbl4_web_phase5d_staging` | Strictly targets disposable staging database; `pbl4_web` and `pbl4_web_test` untouched |

### 1.2 Live Guard Verification (`postgres_adapter_report.json`)

Executed at `2026-12-25T21:59:16.369Z` against [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L82):

| Guard Scenario | Config Input Tested | Expected Behavior | Observed Result |
| :--- | :--- | :--- | :--- |
| **Production Hard-Block** | `NODE_ENV=production`, `STATE_STORE_BACKEND=postgres`, `STATE_STORE_POSTGRES_OPT_IN=true` | Reject startup with `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` | `productionGuardBlocked: true` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) |
| **Missing Opt-In Block** | `NODE_ENV=development`, `STATE_STORE_BACKEND=postgres`, `STATE_STORE_POSTGRES_OPT_IN` unset/`false` | Reject startup with `POSTGRES_BACKEND_OPT_IN_REQUIRED` | `optInGuardBlocked: true` (`POSTGRES_BACKEND_OPT_IN_REQUIRED`) |

Zero guard conditions were weakened, bypassed, or conditionalized for staging.

---

## 2. Startup Validation Proof (`validateStateStoreStartup`)

Before serving requests, [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L12) invokes `validateStateStoreStartup(prisma, getStateStoreConfig())` ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L105-L137)), which queries `pg_tables` in the `public` schema and fails closed with `STATE_STORE_SCHEMA_MISSING` if any required table is absent.

| Check Field | Observed Value (`postgres_adapter_report.json:L9-L19`) | Status |
| :--- | :--- | :--- |
| `backend` | `postgres` | **VERIFIED** |
| `verifiedTables` (`6/6`) | `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `Community`, `CommunityMember` | **PASSED (6/6)** |

---

## 3. Live HTTP API & Service Exercises (`liveHttpExercises`)

At `2026-12-25T22:00:06.377Z`, live HTTP requests were executed against the running `postgres`-backed staging API server connected to `pbl4_web_phase5d_staging`.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
flowchart LR
    H["GET /api/health<br/>200 OK"] --> C["POST /api/eeg-datasets<br/>201 Created: rec-593c8331"]
    C --> D1["Unconsented Doctor GET<br/>403 EEG_CONSENT_REQUIRED"]
    D1 --> G["Grant Consent<br/>200 OK (ACTIVE)"]
    G --> D2["Consented Doctor GET<br/>200 OK + 1 DATASET_ACCESSED"]
    D2 --> R["Revoke Consent<br/>200 OK (1 REVOKED + 1 CONSENT_REVOKED)"]
    R --> D3["Post-Revoke Doctor GET<br/>403 EEG_CONSENT_REQUIRED"]
```

### 3.1 Full HTTP Exercise Evidence Matrix

| Exercise Step | Endpoint / Action | Observed HTTP Status / Code | PostgreSQL Persistence Proof | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **1. Server Health** | `GET /api/health` | `healthStatus: 200` | Server booted cleanly with `6/6` Phase 5A tables | **PASS** |
| **2. Dataset Creation** | `POST /api/eeg-datasets` | `201 Created` (`createdStagingDatasetId: "rec-593c8331"`) | Persisted in `EegDataset` on `pbl4_web_phase5d_staging` | **PASS** |
| **3. Unconsented Doctor Read** | Doctor `GET /api/eeg-datasets/rec-593c8331` | `403` (`EEG_CONSENT_REQUIRED`) | Access denied prior to consent grant | **PASS** |
| **4. Grant Consent** | Owner grants consent to doctor on `rec-593c8331` | `grantConsentStatus: 200` | `ACTIVE` row created in `EegConsentGrant` | **PASS** |
| **5. Consented Doctor Read** | Doctor `GET /api/eeg-datasets/rec-593c8331` | `consentedDoctorGetStatus: 200` | `pgDatasetAccessedRowsCount: 1` (`DATASET_ACCESSED` logged in `EegAccessAuditLog`) | **PASS** |
| **6. Revoke Consent** | Owner revokes doctor consent on `rec-593c8331` | `revokeConsentStatus: 200` | `pgRevokedConsentGrantsRetained: 1` (`REVOKED` status retained); `pgConsentRevokedAuditRowsAppended: 1` (`CONSENT_REVOKED` appended) | **PASS** |
| **7. Post-Revoke Doctor Read** | Doctor `GET /api/eeg-datasets/rec-593c8331` | `403` (`EEG_CONSENT_REQUIRED`) | Revocation enforced immediately on read | **PASS** |
| **8. Community Verified-Only Join** | `hoa_health` attempts to join `comm-01` | `communityComm01HoaJoinStatus: 403` | Unverified user blocked from verified-only community | **PASS** |
| **9. Community Leave & Rejoin** | `dr_minh` leaves then rejoins `comm-01` | Leave `200`, Rejoin `200` | `CommunityMember` row deleted and re-inserted cleanly | **PASS** |

---

## 4. Transaction Rollback on Intentional Constraint Failures

Both repository write paths execute inside Prisma transactions backed by PostgreSQL `CHECK` constraints defined in [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L296-L314). Intentional invalid inputs proved full atomic rollback with zero orphan dataset, grant, or audit rows.

| Intentional Failure Case | PostgreSQL Constraint Exercised | Rejected & Triggered | Orphan Rows Left in PostgreSQL | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Invalid `channelsCount: 0`** | `eeg_dataset_positive_dimensions` (`"channelsCount" > 0`) | `zeroChannelsRejected: true`, `zeroChannelsConstraintTriggered: true` | `zeroChannelsOrphanDatasets: 0`, `zeroChannelsOrphanAudits: 0` | **PASS** |
| **Self-Grant Consent** | `eeg_consent_no_self_grant` (`"granteeUserId" IS NULL OR "granteeUserId" <> "ownerId"`) | `selfGrantRejected: true`, `selfGrantConstraintTriggered: true` | `selfGrantOrphanGrants: 0`, `selfGrantOrphanAudits: 0` | **PASS** |

---

## 5. No-Silent-Fallback Proof (`noSilentFallback`)

Per [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L68-L74), `STATE_STORE_BACKEND=postgres` instantiates `PrismaEegDatasetRepository` and `PrismaCommunityRepository` directly with **no `try/catch` fallback** to JSON repositories.

| Metric (`postgres_adapter_report.json:L31-L36`) | Observed Value | Interpretation |
| :--- | :--- | :--- |
| `mode` | `postgres` | Explicit PostgreSQL runtime mode |
| `threwOnBrokenDb` | `true` | Broken database connection failed loudly instead of degrading |
| `errorName` | `PrismaClientInitializationError` | Standard Prisma initialization failure surfaced directly |
| `fellBackToJson` | `false` | Zero split-brain or silent JSON fallback occurred |

---

## 6. Web Regression Integration Summary (`web_regression_report.json`)

At `2026-12-25T22:01:15.368Z`, Playwright executed a full end-to-end browser regression suite at `1440x900` against the Vite frontend (`127.0.0.1:5173`) proxied to the live PostgreSQL-backed staging server (`:4000`, `pbl4_web_phase5d_staging`). Overall result: **`passed: true`**.

### 6.1 Global Telemetry & Expected Probes

| Telemetry Metric | Count | Details from `web_regression_report.json` |
| :--- | :--- | :--- |
| `consoleErrors` | `0` | `[]` |
| `pageErrors` | `0` | `[]` |
| `http5xx` | `0` | `[]` |
| `unexpected4xx` | `0` | `[]` |
| `expectedGuestAuthProbes` | `1` | `guest` probe to `GET /api/auth/me` returned `401` |
| `intentional403s` | `2` | `hoa_health` -> `/api/eeg-datasets/rec-03` (`403`); `dr_minh` -> `/api/eeg-datasets/rec-03` (`403`) |
| `expectedBrowserHttpConsoleLogs` | `3` | Expected browser network console logs matching the `1` `401` guest probe (`/eeg`) and `2` intentional `403` isolation probes (`/consultations`) |

### 6.2 Persona Verification Matrix

| Persona | Verified UI & Isolation Assertions | Status | Screenshot Evidence |
| :--- | :--- | :--- | :--- |
| **`guest`** | `landingLoaded: true`, `protectedEegRedirectedToLogin: true`, `finalUrl: "http://127.0.0.1:5173/login"` | **PASS** | `phase5d_a_guest_login.png` |
| **`hoa_health`** | `sessionPersistedOnReload: true`, `personalDatasetsRendered: { rec01: true, rec02: true }`, `communitiesLoaded: true`, `consultationsLoaded: true`, `crossUserRec03Status: 403`, `adminRedirectedTo: "/feed"` | **PASS** | `phase5d_a_user_eeg_pg.png` |
| **`dr_minh`** | `workspaceHasConsentedRec01: true`, `databankLoaded: true`, `communitiesLoaded: true`, `consultationsLoaded: true`, `unconsentedRec03Status: 403`, `unconsentedRec03Code: "EEG_CONSENT_REQUIRED"` | **PASS** | `phase5d_a_doctor_databank_pg.png` |
| **`admin`** | `adminPath: "/admin"`, `dashboardLoaded: true` | **PASS** | `phase5d_a_admin_dashboard_pg.png` |

### 6.3 Post-Rehearsal Environment Isolation Confirmation (`final_isolation_proof.json`)

After all staging adapter, Web regression, and rollback rehearsals completed (`verifiedAt: 2026-12-25T22:04:32.504Z`), `pbl4_web_phase5d_staging` was dropped cleanly (`stagingDbExists: false`), while production/dev `pbl4_web` remained untouched at `8` migrations / `36` public tables, `pbl4_web_test` remained clean at `9` migrations / `43` public tables (`EegDataset: 0`, `Community: 0`), and source JSON checksums matched pre-rehearsal baselines (`eeg_datasets.json` SHA-256 `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA`; `communities.json` SHA-256 `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E`).
