# Phase 5D-E3 Deployment Dependency Graph (`DEP-0` to `DEP-7` & `E3-001`–`E3-024`)

> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(readiness to begin deployment implementation planning ONLY — does NOT authorize backend deployment, PostgreSQL cutover, production data migration, public EEG/qEEG exposure, or production release).*  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1` (Audit Baseline: `ci/phase5d-e2a-quality-gates` @ `57fe702`; PostgreSQL **STOPPED**).

---

## 1. Staged Deployment Execution Graph (`DEP-0` -> `DEP-7`)

The 24 Phase 5D-E3 audit findings (`E3-001`–`E3-024`) map onto **8 sequenced deployment stages (`DEP-0` through `DEP-7`)**, cleanly separating independent hardening tracks from the critical production cutover path.

### 1.1 Stage-Level Critical Path & Parallel Tracks

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    DEP0["DEP-0 [CRITICAL PATH]\nRepo Sync & External Decisions\n(E3-022)"] --> DEP1["DEP-1 [CRITICAL PATH]\nInternal Service Isolation & Python\n(E3-002, E3-003, E3-007, E3-013)"]
    DEP0 --> DEP3["DEP-3 [PARALLEL UI TRACK]\nFrontend Same-Origin & Error States\n(E3-004, E3-005)"]
    DEP0 --> DEP4["DEP-4 [PARALLEL DATA TRACK]\nHardened PG 16, PITR & S3/KMS\n(E3-009, E3-010, E3-017, E3-019)"]
    DEP1 --> DEP2["DEP-2 [CRITICAL PATH]\nBackend Packaging, Proxy & Ops\n(E3-006, E3-014, E3-015, E3-020, E3-021)"]
    DEP4 --> DEP5["DEP-5 [CRITICAL PATH]\nSchema, Integrity & Consent\n(E3-008, E3-011, E3-012, E3-016, E3-018)"]
    DEP2 --> DEP6["DEP-6 [CRITICAL PATH]\nStaging Rehearsal, Soak & Multi-Key Gate\n(E3-001, E3-023, E3-024)"]
    DEP3 --> DEP6
    DEP5 --> DEP6
    DEP6 -.->|"Separate Explicit Approval Required"| DEP7["DEP-7 [OUTSIDE E3 SCOPE]\nControlled Prod Cutover & Monitoring"]
```

**Critical Path Analysis:**
- **Infrastructure & Governance Critical Path:** `DEP-0` (Repo sync & Model 3 hosting/PG/S3/KMS decisions) -> `DEP-4` (Managed/hardened PG 16, `hostssl`/`scram-sha-256`, WAL/PITR, S3/AES-256-GCM) -> `DEP-5` (Migration #9 on `pbl4_web`, `RESTRICT` FKs, `AI_TRAINING`/de-id fixes, deep startup guard, `UTC` alignment) -> `DEP-6` (Full Model 3 staging deploy, async `shadow_verify` soak, multi-key `F-001` gate) -> `DEP-7` (Controlled production cutover, outside E3).
- **Service Isolation & Packaging Path:** `DEP-0` -> `DEP-1` (Node-RED/FastAPI isolation, Python 3.11/3.12 packaging, `WORKSTATION_CSP` + WS `Origin` tightening) -> `DEP-2` (Docker/Compose/Caddy-Nginx TLS proxy, deep `/api/health`, awaited `server.close()`, `writeLimiter`, `sampleRingBuffers` eviction) -> `DEP-6`.
- **Frontend Track (Parallel after `DEP-0`):** `DEP-0` -> `DEP-3` (Remove `:1880`/`:4000` in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594), optional `VITE_API_BASE_URL`, remove 6 `FALLBACK_*` UI mocks while preserving clean GitHub Pages landing build) -> `DEP-6`.

---

## 2. Finding-Level Dependency Graph (`E3-001`–`E3-024`)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    E3022["E3-022\nRepo Sync & 404.html"] --> E3007["E3-007\nPython 3.11/3.12 Reqs"]
    E3022 --> E3009["E3-009\nManaged PG 16 & PITR"]
    E3022 --> E3004["E3-004\nSame-Origin & :1880/:4000"]
    E3007 --> E3003["E3-003\nFastAPI Auth & 127.0.0.1"]
    E3002["E3-002\nNode-RED Auth & Secrets"] --> E3006["E3-006\nDocker, Compose & TLS Proxy"]
    E3003 --> E3006
    E3013["E3-013\nCSP & WS Origin"] --> E3006
    E3006 --> E3014["E3-014\nHealth, Shutdown & Logs"]
    E3006 --> E3015["E3-015\nRate Limit & Sticky Streams"]
    E3006 --> E3020["E3-020\nEnv, RingBuffer & Orders"]
    E3006 --> E3021["E3-021\nDev Defaults & PG PATH"]
    E3004 --> E3005["E3-005\nRemove 6 UI Fallbacks"]
    E3009 --> E3010["E3-010\nSSL, S3/KMS & /uploads"]
    E3010 --> E3017["E3-017\nTx Upload Cleanup"]
    E3010 --> E3019["E3-019\nRetention & Erasure Worker"]
    E3009 --> E3012["E3-012\nRESTRICT FKs & Triggers"]
    E3012 --> E3011["E3-011\nConsent & De-id Plumbing"]
    E3011 --> E3016["E3-016\nRepo Parity & Async Shadow"]
    E3009 --> E3018["E3-018\nUTC Timezone & TIMESTAMPTZ"]
    E3016 --> E3008["E3-008\nMig #9 & Deep Startup Guard"]
    E3005 --> E3001["E3-001\nMulti-Key Prod PG Gate"]
    E3008 --> E3001
    E3014 --> E3001
    E3015 --> E3001
    E3017 --> E3001
    E3018 --> E3001
    E3019 --> E3001
    E3020 --> E3001
    E3021 --> E3001
```

---

## 3. Canonical Finding-to-Finding Dependency Matrix (`E3-001`–`E3-024`)

| Finding ID | Severity | Stage | Hard Blockers (Must Finish First) | Parallelizable With | Unblocks |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`E3-001`** | **CRITICAL** | `DEP-6` | `E3-002`..`E3-022` (all staging & P0 gates green) | None (final staging gate) | `DEP-7` eligibility (requires separate explicit approval) |
| **`E3-002`** | **CRITICAL** | `DEP-1` | `E3-022` (branch sync & Model 3 host topology) | `E3-003`, `E3-004`, `E3-009` | `E3-006` (Node-RED container/firewall profile), `E3-001` |
| **`E3-003`** | **CRITICAL** | `DEP-1` | `E3-007` (pinned Python 3.11/3.12 runtime) | `E3-002`, `E3-004`, `E3-009` | `E3-006` (internal qEEG container & proxy header), `E3-001` |
| **`E3-004`** | **HIGH** | `DEP-3` | `E3-022` (confirm Model 3 domain/API origin) | `E3-002`, `E3-003`, `E3-009` | `E3-005`, `E3-001` |
| **`E3-005`** | **HIGH** | `DEP-3` | `E3-004` (same-origin/API base contract) | `E3-002`, `E3-003`, `E3-009`, `E3-012` | `E3-001` (prevents outage masking in staging) |
| **`E3-006`** | **HIGH** | `DEP-2` | `E3-002`, `E3-003`, `E3-013` (internal service bindings) | `E3-004`, `E3-005`, `E3-009` | `E3-014`, `E3-015`, `E3-020`, `E3-021`, `E3-001` |
| **`E3-007`** | **HIGH** | `DEP-1` | `E3-022` | `E3-002`, `E3-004`, `E3-009` | `E3-003` (pinned FastAPI/ML build), `E3-006` |
| **`E3-008`** | **HIGH** | `DEP-5` | `E3-009`, `E3-010`, `E3-011`, `E3-012`, `E3-016` | `E3-004`, `E3-005`, `E3-006` | `E3-001` (verified Mig #9 + deep startup guard) |
| **`E3-009`** | **HIGH** | `DEP-4` | `E3-022` (PG host & backup bucket decisions) | `E3-002`, `E3-003`, `E3-004`, `E3-006` | `E3-010`, `E3-012`, `E3-018`, `E3-008`, `E3-001` |
| **`E3-010`** | **HIGH** | `DEP-4` | `E3-009` (PG 16 host + S3/KMS decision) | `E3-002`, `E3-003`, `E3-004` | `E3-017`, `E3-019`, `E3-008`, `E3-001` |
| **`E3-011`** | **HIGH** | `DEP-5` | `E3-012` (serial `schema.prisma` ownership) | `E3-004`, `E3-005`, `E3-010` | `E3-016`, `E3-008`, `E3-001` |
| **`E3-012`** | **HIGH** | `DEP-5` | `E3-009` (PG 16 migration test host) | `E3-002`, `E3-003`, `E3-004`, `E3-010` | `E3-011` (next migration), `E3-008`, `E3-001` |
| **`E3-013`** | **HIGH** | `DEP-1` | `E3-022` (allowed production origins) | `E3-002`, `E3-003`, `E3-004` | `E3-006` (proxy CSP & WSS `Origin`), `E3-001` |
| **`E3-014`** | **MEDIUM** | `DEP-2` | `E3-006` (container healthcheck & reverse proxy) | `E3-005`, `E3-010`, `E3-012` | `E3-001` (health probes & graceful drain) |
| **`E3-015`** | **MEDIUM** | `DEP-2` | `E3-006` (proxy routing & single-instance/sticky decision) | `E3-005`, `E3-010`, `E3-012` | `E3-001` (rate-limit & stream parity) |
| **`E3-016`** | **MEDIUM** | `DEP-5` | `E3-011` (shared `prisma-eeg-dataset.repository.ts`) | `E3-014`, `E3-015`, `E3-017` | `E3-008`, `E3-001` (clean `shadow_verify` soak) |
| **`E3-017`** | **MEDIUM** | `DEP-4` | `E3-010` (private/encrypted upload storage path) | `E3-012`, `E3-014`, `E3-015` | `E3-001` (zero orphan file leaks) |
| **`E3-018`** | **MEDIUM** | `DEP-5` | `E3-009` (PG 16 config `timezone = 'UTC'`) | `E3-011`, `E3-012`, `E3-014` | `E3-008`, `E3-001` |
| **`E3-019`** | **MEDIUM** | `DEP-4` | `E3-010` (S3/R2/MinIO `EegRawArtifact` driver) + retention policy decision | `E3-012`, `E3-014`, `E3-015` | `E3-001` (compliance retention enforcement) |
| **`E3-020`** | **MEDIUM** | `DEP-2` | `E3-006` (finalized container env keys) | `E3-005`, `E3-010`, `E3-012` | `E3-001` (runtime stability & complete `.env.example`) |
| **`E3-021`** | **LOW** | `DEP-2` | `E3-006` (containerized PG eliminates `pg-daemon.ts` in prod) | `E3-005`, `E3-010`, `E3-012` | `E3-001` (clean ops tooling) |
| **`E3-022`** | **LOW** | `DEP-0` | None (entry gate) | None (must reconcile first) | `DEP-1`, `DEP-3`, `DEP-4` |
| **`E3-023`** | **INFO** | `DEP-6` | Positive controls already active (`helmet`, `pbl4_sid`, CSRF, `env.ts:78-94`, anti-self-approval, fail-closed `AI_TRAINING`, zero silent fallback) | Regression-checked across `DEP-1`..`DEP-5` | Verified non-regression in `DEP-6` |
| **`E3-024`** | **INFO** | `DEP-6` | Deferred non-prod fallback & Phase 5D FK backlog (`F-012`–`F-030`, `DeviceRecordingSession.datasetId`, `HealthCheckIn.neuralSampleId`) | Baseline tracked through `DEP-5` | Re-verified in `DEP-6` before `DEP-7` |

---

## 4. Shared-File Conflict & Serial Ownership Matrix

| Shared File / Resource | Contending Stages & Findings | Conflict Risk | Mandatory Ownership / Serialization Rule |
| :--- | :--- | :--- | :--- |
| [server/src/app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts) | `DEP-1` (`E3-013` `WORKSTATION_CSP`) vs `DEP-2` (`E3-006` static path, `E3-014` `/api/health`, `E3-015` `writeLimiter`) vs `DEP-4` (`E3-010` `/uploads` scoping) | Overlapping middleware order edits between `globalLimiter`, `staticLimiter`, `helmet`, and `/uploads`. | **Sequence `DEP-1` -> `DEP-2` -> `DEP-4`:** `DEP-1` tightens `WORKSTATION_CSP` (`L43-51`); `DEP-2` updates `WORKSTATION_HTML_PATH` (`L42`), `/api/health` (`L125-127`), and `writeLimiter` mounts; `DEP-4` scopes `/uploads` (`L109`). |
| [server/src/config/env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) & [server/.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example) | `DEP-1` (`E3-003` `QEEG_INTERNAL_TOKEN`) vs `DEP-2` (`E3-020` `.env.example`) vs `DEP-4` (`E3-010` `DATABASE_URL` SSL + S3/KMS env) vs `DEP-6` (`E3-001` multi-key prod gate) | Merge conflicts in Zod `envSchema` and `.env.example` template drift. | Each stage adds only its domain keys; `DEP-2` reconciles `.env.example` baseline; `DEP-6` adds final `STATE_STORE_POSTGRES_PROD_APPROVED` + `APPROVAL_REF` last. |
| [server/src/index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts) & [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) | `DEP-2` (`E3-014` awaited `server.close()`, `E3-020` `PaymentOrder` timer) vs `DEP-4` (`E3-019` retention worker) vs `DEP-5` (`E3-008` deep `validateStateStoreStartup`) vs `DEP-6` (`E3-001` prod gate) | Competing `shutdown()` hooks, intervals, and startup validation logic. | `DEP-2` owns `shutdown()` first; `DEP-4` registers retention timer via modular worker; `DEP-5` owns `validateStateStoreStartup`; `DEP-6` owns `resolveStateStoreConfig` prod gate (`L78-82`). |
| [server/prisma/schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) & `server/prisma/migrations/` | `DEP-5` (`E3-012` `RESTRICT` FKs, `E3-011` `deidentifiedConfirmed`, `E3-008` Mig #9 on `pbl4_web`, `E3-018` `TIMESTAMPTZ` plan) | Out-of-order migrations break `prisma migrate deploy` checksums and shadow DB replay. | **Strict serial migration chain inside `DEP-5`:** (1) `E3-012` FK/trigger migration -> (2) `E3-011` `deidentifiedConfirmed @default(false)` migration -> (3) Mig #9 + E2 migrations deployed cleanly to staging/target clone. |
| [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts) & [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts) | `DEP-5` (`E3-011` `grantConsent`/`createWithTransaction` vs `E3-016` `FOR UPDATE`, `take` cap, async shadow) | Simultaneous signature edits to `IEegDatasetRepository` and `ShadowVerifying*` wrappers. | Co-locate `E3-011` and `E3-016` inside `DEP-5` as sequential commits on the `DEP-5` branch. |
| [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts) & [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) | `DEP-1` (`E3-003` `X-Internal-Token` + upload limits) vs `DEP-5` (`E3-016` `sfreq * 30.0` vs `15000` row truncation parity) | Desync between Express proxy payload limits/headers and FastAPI validation/truncation. | `DEP-1` locks down auth, bind host, CORS, and byte limits; `DEP-5` aligns truncation parity and `ALLOWED_CATEGORY_LABELS` validation. |
| [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) & [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) | `DEP-1` (`E3-002` auth/secrets) vs `DEP-2` (`E3-006` container env/URL) vs `DEP-2` (`E3-021` fallback removal) | Both `DEP-1` and `DEP-2` configure `neurolinkApiUrl` and secret handling. | `DEP-1` owns all auth (`adminAuth`, `httpNodeAuth`, `httpAdminRoot`, `uiHost`, `/device/command` auth, fallback removal); `DEP-2` consumes the hardened config in Compose. |

---

## 5. Parallelization Guide (Safe Concurrency Waves)

| Wave | Eligible Stages | Concurrency Mode | Entry Guard & Merge Order |
| :---: | :--- | :--- | :--- |
| **Wave 0** | `DEP-0` (Repo Sync & External Decisions) | **Serial Gate** | Must reconcile local `ci/phase5d-e2a-quality-gates` (`57fe702`) vs `main` (`99b3859`) vs remote `main`, and lock external choices (`HOST-01`..`HOST-05`) before code/infra branches diverge. |
| **Wave 1** | **Track A:** `DEP-1` (Service Isolation & Python)<br>**Track B:** `DEP-3` (Frontend Hardening)<br>**Track C:** `DEP-4` (PG 16, PITR, S3/KMS, Retention) | **3 Parallel Tracks** | Zero overlapping files between Track A (`node_red/`, `qeeg_service/`, `hardware.ws.ts`), Track B (`client/src/`), and Track C (`postgresql.conf`, backup scripts, S3 storage driver, `verification.service.ts`). *Serialize edits to `app.ts` and `env.ts` during PR merge (`DEP-1` first, then `DEP-4`).* |
| **Wave 2** | **Track A2:** `DEP-2` (Packaging, Proxy, Observability — after `DEP-1`)<br>**Track C2:** `DEP-5` (Schema, FKs, Consent, Parity — after `DEP-4` PG 16 ready) | **2 Parallel Tracks** | `DEP-2` packages the already-isolated Node-RED/FastAPI/Express services; `DEP-5` runs the serial Prisma migration chain and repository parity fixes against the `DEP-4` hardened PG 16 host. |
| **Wave 3** | `DEP-6` (Full Model 3 Staging Rehearsal, `shadow_verify` Soak & Multi-Key Prod Gate) | **Strictly Serial** | Requires `DEP-0`–`DEP-5` merged and all `DAC-*` unit/integration/isolated-PG/Playwright/DR checks green. |
| **Wave 4** | `DEP-7` (Controlled Production Cutover & Post-Launch Monitoring) | **Outside E3 — Blocked Pending Explicit User Approval** | Requires clean `DEP-6` sign-off + separate explicit user authorization for production deployment and PG cutover. |
