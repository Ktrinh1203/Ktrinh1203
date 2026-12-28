# Phase 5D-E3 Database, Storage, qEEG, & IoT Audit (Workstreams C, D & E)

> **Phase:** `5D-E3` (Deployment Readiness & Hosting Architecture Audit — Read-Only)  
> **Scope:** Workstream C (PostgreSQL & Persistence), Workstream D (EEG Storage & FastAPI qEEG), & Workstream E (Node-RED & IoT)  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (`PG_PROC=0`, `TCP 127.0.0.1:5432 = False`, zero writes performed)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(readiness to begin deployment implementation planning ONLY — does NOT authorize deployment, PG cutover, prod data migration, public EEG/qEEG exposure, or prod release!)*

---

## 1. Executive Summary & Disk-Verified Baseline

**Gate Verdict: `READY WITH RESTRICTIONS`**

Read-only disk verification confirms the PostgreSQL daemon is stopped (`PG_PROC=0`, `TCP 127.0.0.1:5432 = False`), active JSON state files remain untouched, and Migration #9 contains the full Phase 5A governance constraints. However, **three `CRITICAL` blockers (`E3-001`, `E3-002`, `E3-003`)** plus **seven `HIGH` structural/data/storage findings** strictly prohibit production deployment or PG cutover until remediated:

### Disk-Verified Baseline Checksums & Migration #9 Counts

| Artifact / Check | Verified Value on Disk | Notes |
| :--- | :--- | :--- |
| **`eeg_datasets.json`** | `4,976` B \| SHA-256: `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Matches Phase 5D baseline (`0` drift) |
| **`communities.json`** | `4,064` B \| SHA-256: `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Matches Phase 5D baseline (`0` drift) |
| **PostgreSQL Runtime** | `PG_PROC = 0`, `TCP 127.0.0.1:5432 = False`, `postmaster.pid = False` | Database offline; read-only audit preserved |
| **Migration #9 (`20261225183000_add_eeg_governance_and_communities/migration.sql`)** | **`24` Indexes** (`22` standard/unique `L181-238` + `2` partial unique `L287-293`), **`8` `CHECK` constraints** (`L296-349`), **`14` `FOREIGN KEY`s** (`L241-280`), **`1` Trigger** (`L368`) | Directly verified via `Select-String` on `migration.sql` (`371` lines) |

---

## 2. Workstream C — PostgreSQL & Persistence Audit

- **Schema & Migrations (`server/prisma/schema.prisma`, `9` migrations):** `1,279` lines, `42` models, `33` enums. Live `pbl4_web` remains at `8` migrations / `36` tables (`0/7` Phase 5A tables), whereas `pbl4_web_test` has `9` migrations / `43` tables (`0` rows in `EegDataset`/`Community`). Soft-ref fields without FKs exist at `DataBankListing.datasetId` (`L882`), `ConsultationTicket.datasetId` (`L923`), and `HealthCheckIn.neuralSampleId` (`L965`).
- **State-Store Adapters (`server/src/modules/state-store/`):**
  - `state-store.config.ts:78-82` hard-blocks `STATE_STORE_BACKEND=postgres` in `production` (`F-001` / `E3-001`), while `validateStateStoreStartup` (`L105-137`) checks only 6 tables (`REQUIRED_PHASE5A_TABLES` omits `EegRawArtifact`) and ignores triggers, partial indexes, enums, `CHECK`s, and `_prisma_migrations`.
  - `state-store.registry.ts:68-74` provides zero silent fallback to JSON when `'postgres'` mode is active.
  - `prisma-eeg-dataset.repository.ts` hardcodes `CLINICAL_REVIEW`, no `expiresAt`, and `v1.0-legacy-json` (`L156-170,343-363`), omits `deidentifiedAttested` (`L253-296`), and loads `accessAuditLogs` unbounded (`L90-92` vs JSON cap `100`).
  - `json-eeg-dataset.repository.ts` & `json-community.repository.ts` default `strictPersist = false` on several write paths and execute sync `fs.readFileSync`/`fs.writeFileSync`; `shadow-verifier.ts` runs PG shadow reads inline on request paths.
- **PostgreSQL Engine, Config, & Backups (`server/data/db/`, `server/storage/`):**
  - `postgresql.conf`: `#ssl = off` (`L108`), `#wal_level = replica` (`L216`), `#archive_mode = off` (`L263`), `#logging_collector = off` (`L462`) are commented out defaults; active `timezone = 'Asia/Bangkok'` (`L722`) and `log_timezone = 'Asia/Bangkok'` (`L608`) conflict with `93` `TIMESTAMP(3)` (zero `TIMESTAMPTZ`) UTC Prisma writes.
  - `pg_hba.conf:113-122` uses `password` auth instead of `scram-sha-256`.
  - Embedded PG `16.14` (`devDependencies`) vs installed `16.16` (not on `PATH`); zero scheduled backups, zero WAL/PITR, and `server/storage/backups/` (`59` files, `3.10 MB`) sits unencrypted on local disk.

---

## 3. Workstream D — EEG Storage & FastAPI qEEG Audit

- **FastAPI Packaging & Runtime (`qeeg_service/`):** `app.py` (`2,679` lines), `src/` (4 pipeline modules), `models/stroke_3class_production_model.joblib` (`7,591` B; optional `hospital_grade_n1_3state_bundle.joblib` missing locally with external `D:\PRJ_Personal\...` fallback at `app.py:82-83`), `results/hospital_grade_n1_benchmark_results.json` (`96,113` B, read-only), `sample_data/ads1299_500hz_sample.csv` (`1.25 MB`), `static/index.html` (`87,841` B). **Missing:** `requirements.txt`, `pyproject.toml`, `Dockerfile`, `.python-version`. Host `Python 3.15.2` has only `numpy==2.5.5` installed (`fastapi`, `uvicorn`, `pydantic`, `pandas`, `scipy`, `scikit-learn`, `joblib`, `reportlab`, `python-multipart` all missing; `3.15` risks `joblib` pickle ABI incompatibility).
- **FastAPI Security & Limits (`qeeg_service/app.py`):** `CORSMiddleware` sets `allow_origins=["*"]` with `allow_credentials=True` (`L236-242`). Zero authentication on any endpoint (`L2424-2672`). `POST /api/upload` calls `await file.read()` with no size limit (`L2636-2647`); `/api/qeeg/analyze-csv` accepts unbounded `csvText` (`L2408,2483-2547`) and truncates at `int(sfreq * 30.0)` rows (`L2506-2516`) vs Express TS DSP fallback's `15,000` rows (`qeeg-dsp.engine.ts:2121`). Binds `0.0.0.0:8001` (`L2678-2679`).
- **Express Proxy & File Uploads:** `qeeg.routes.ts:133-194` calls `QEEG_SERVICE_URL` (`15s` timeout, `60s` circuit breaker) **without an internal auth header**. `app.ts:109` exposes `/uploads` publicly without `requireAuth`; `posts.routes.ts:37-49` and `verification.service.ts:126-142` write files to disk before DB transaction completion (leaking orphans on rollback). `EegRawArtifact` (`schema.prisma:1214-1243`) has `0` code references and `0` S3/KMS SDKs in `server/package.json`.

---

## 4. Workstream E — Node-RED, IoT, & Target Isolated Network Topology

- **Node-RED (`node_red/settings.js` & `flows.json`):** `adminAuth`, `httpNodeAuth`, `httpAdminRoot`, `uiHost`, and `https` are **all absent** — exposing unauthenticated editor RCE (Function nodes) and unauthenticated `POST /device/command` (WS broadcast to ESP32 clients) on `0.0.0.0:1880` over plaintext HTTP/WS. Four Function nodes (`fn-decode-esp32`, `fn-eval-alerts`, `fn-wrap-epoch`, `fn-sim-generator`) embed hardcoded dev fallback strings for `ingestSecret`, and `settings.js` carries dev secret fallbacks (`L39-40,80-81`).
- **Express Hardware Ingestion (`devices.service.ts` & `hardware.ws.ts`):** Prod mode enforces `NODERED_INGEST_SECRET` (`timingSafeStringEqual`) and `nldev_*` SHA-256 `apiKeyHash`, disabling unauthenticated fallback (`devices.service.ts:217`, `hardware.ws.ts:227,244`). However, `/ws/hardware` lacks `Origin` validation, `wifiSetCommand` embeds raw `apiKey` in WS query strings (`devices.service.ts:794`), `sampleRingBuffers` has unbounded Map keys, and `DeviceRecordingSession` lacks an `EegDataset` FK (`schema.prisma:1133`).

### Target Isolated Network Topology (Mandatory Production Isolation)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    PublicUser["Public Users & Clinicians (HTTPS)"] -->|"TLS 443 (/ , /api , /ws/hardware)"| ReverseProxy["Reverse Proxy (TLS Termination)"]
    ESP32["ESP32 / Holter Hardware"] -->|"WSS + X-Device-Key"| ReverseProxy
    ReverseProxy -->|"Static Bundle"| StaticSPA["React SPA (dist/)"]
    ReverseProxy -->|"HTTP / WS Internal"| ExpressAPI["Express API + WS (:4000 Private)"]

    subgraph PrivateInternal["Private Internal VPC / Subnet (No Public Exposure)"]
        ExpressAPI -->|"TLS + SCRAM-SHA-256"| PG16[("PostgreSQL 16 (:5432 Private)")]
        ExpressAPI -->|"Internal Service Token (:8001)"| FastAPI["FastAPI qEEG (:8001 127.0.0.1/Private)"]
        ExpressAPI -->|"SSE-KMS / Private Bucket"| ObjectStore["Private Object Storage (S3/R2/MinIO)"]
    end

    subgraph ManagementPlane["Admin VPN / WireGuard Only (Blocked from Public Web)"]
        OpsAdmin["Ops / IoT Engineer (VPN)"] -->|"VPN + adminAuth + TLS"| NodeRED["Node-RED Gateway (:1880 127.0.0.1/Mgmt)"]
        NodeRED -->|"HTTPS/Internal + X-NodeRed-Secret"| ExpressAPI
    end
```

---

## 5. Detailed Findings (Workstreams C, D & E)

### Finding E3-001

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-001` *(tracks Phase 5D `F-001`)* |
| **Severity** | `CRITICAL` |
| **Evidence (file:line)** | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L50-L94), [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L11-L17) |
| **Current behavior** | `validateStateStoreStartup` unconditionally throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` when `STATE_STORE_BACKEND=postgres` and `NODE_ENV=production`. Default backend remains `'json'`. |
| **Production impact** | Production deployment cannot run on PostgreSQL for EEG datasets and communities until Phase 5D remediation gates pass, while running `'json'` in multi-instance or persistent prod violates ACID, audit immutability triggers, and `AI_TRAINING` consent policies. |
| **Recommended remediation** | Keep the Phase 5C block intact until all blocking Phase 5D prerequisites (`F-002`–`F-011`) pass, then replace it with a multi-key production gate (`STATE_STORE_POSTGRES_PROD_APPROVED=true` + approval reference + PG TLS check + deep schema validation). |
| **Dependencies** | Hard-blocked by `E3-005` (`F-007`), `E3-008` (`F-003`/`F-004`), `E3-009` (`F-008`), `E3-010` (`F-009`), `E3-011` (`F-002`/`F-010`), `E3-012` (`F-005`/`F-006`). |
| **Acceptance criteria** | Multi-key production gate boots cleanly on hardened PG 16 when all checks pass, and fails closed (`exit 1`) on missing approval flags, unencrypted PG connection, or schema drift. |

### Finding E3-002

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-002` |
| **Severity** | `CRITICAL` |
| **Evidence (file:line)** | [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L11-L84), [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) (`45` items; `fn-build-cmd`, `fn-decode-esp32`, `fn-eval-alerts`, `fn-wrap-epoch`, `fn-sim-generator`, `POST /device/command`) |
| **Current behavior** | Node-RED omits `adminAuth`, `httpNodeAuth`, `httpAdminRoot`, `uiHost`, and `https`, binding an unauthenticated editor (remote code execution via Function nodes) and an unauthenticated `POST /device/command` WS broadcast endpoint on `0.0.0.0:1880` over plaintext HTTP/WS. Four Function nodes and `settings.js` also contain hardcoded dev fallback secret literals. |
| **Production impact** | Any network attacker reaching port `1880` gains arbitrary JavaScript execution on the host via the Node-RED Flow Editor, can read `ingestSecret`, and can inject unauthenticated commands to connected ESP32 medical/EEG hardware clients. |
| **Recommended remediation** | Never expose Node-RED to the public internet. Bind `uiHost: '127.0.0.1'` (or private management subnet), set `httpAdminRoot: false` in production (or enforce `adminAuth` behind WireGuard/VPN + TLS), enforce `httpNodeAuth` and shared-secret verification on `POST /device/command`, remove all hardcoded dev secret fallbacks from `flows.json` and `settings.js`, and place a TLS reverse proxy in front of any remote WS hardware endpoint. |
| **Dependencies** | Hosting network firewall / VPN isolation (`Workstream G`), Express device ingest secret (`env.ts:86-93`). |
| **Acceptance criteria** | Port `1880` unreachable from public internet (`nmap`/external probe closed); unauthenticated `GET /` and `POST /device/command` return `401` or `404`; `flows.json` contains zero hardcoded secret strings (`grep` clean). |

### Finding E3-003

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-003` |
| **Severity** | `CRITICAL` |
| **Evidence (file:line)** | [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L236-L242), [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2408-L2679), [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L133-L194) |
| **Current behavior** | FastAPI `qeeg_service` binds `0.0.0.0:8001` (`L2678-2679`), sets `CORSMiddleware` to `allow_origins=["*"]` with `allow_credentials=True` (`L236-242`), enforces zero authentication across all `/api/qeeg/*` and legacy `/api/*` endpoints (`L2424-2672`), reads unbounded file uploads via `await file.read()` (`L2636-2647`), and accepts unbounded `csvText` payloads (`L2408`). Meanwhile, Express `qeeg.routes.ts` proxies to `QEEG_SERVICE_URL` with no internal service auth header. |
| **Production impact** | Public exposure of port `8001` allows unauthenticated EEG/qEEG compute abuse, memory exhaustion (OOM DoS) via huge uploads or `csvText` strings, and invalid wildcard+credentials CORS exposure. |
| **Recommended remediation** | Bind Uvicorn to `127.0.0.1` (or private internal network only, blocked from external ingress); enforce a mandatory internal shared secret / mTLS token (`X-Internal-Service-Token`) validated on all FastAPI endpoints except `/api/qeeg/health`, sent by `qeeg.routes.ts`; remove wildcard `allow_origins=["*"]` with `allow_credentials=True`; enforce explicit byte-size caps on `POST /api/upload` (`<= MAX_UPLOAD_MB`) and `csvText` (`<= 1,800,000` chars). |
| **Dependencies** | `E3-007` (Python packaging), `E3-006` (network/proxy isolation). |
| **Acceptance criteria** | FastAPI rejects requests lacking internal service token with `401`/`403`; uploads and `csvText` above configured byte caps return `413`; port `8001` is inaccessible externally; CORS config passes strict non-wildcard validation. |

### Finding E3-007

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-007` |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L82-L83), `qeeg_service/` (missing `requirements.txt`, `pyproject.toml`, `Dockerfile`, `.python-version`), host environment (`Python 3.15.2`, only `numpy==2.5.5`) |
| **Current behavior** | `qeeg_service/` lacks `requirements.txt`, `pyproject.toml`, `Dockerfile`, and `.python-version`. The active host Python is `3.15.2` with only `numpy==2.5.5` installed (`fastapi`, `uvicorn`, `pydantic`, `pandas`, `scipy`, `scikit-learn`, `joblib`, `reportlab`, `python-multipart` all missing), and `app.py:82-83` falls back to an external developer path `D:\PRJ_Personal\...` for the optional N1 model bundle. |
| **Production impact** | `qeeg_service` cannot boot reproducibly on a new host or container, Python `3.15` lacks prebuilt wheels for key scientific packages and risks `joblib` pickle ABI deserialization failures, and external `D:\PRJ_Personal\...` references fail on Linux/cloud hosts. |
| **Recommended remediation** | Pin Python `3.11` or `3.12` via `.python-version` and `qeeg_service/Dockerfile`, create pinned `qeeg_service/requirements.txt` matching the trained `scikit-learn`/`joblib` model ABI (`stroke_3class_production_model.joblib`), remove the `D:\PRJ_Personal\...` fallback path in favor of an explicit env var (`QEEG_N1_BUNDLE_PATH`), and run `pytest qeeg_service/tests/` inside the built environment. |
| **Dependencies** | `E3-006` (containerization), `E3-003` (FastAPI hardening). |
| **Acceptance criteria** | `qeeg_service` builds cleanly in a pinned Python `3.11`/`3.12` container from `requirements.txt` with zero host-specific paths, and `test_qeeg_service.py` passes `100%` without falling back to TS DSP. |

### Finding E3-008

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-008` *(tracks Phase 5D `F-003` & `F-004`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L181-L371), [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L15-L137), [PHASE5D_D_DATA_CONSISTENCY_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_DATA_CONSISTENCY_MATRIX.md#L17) |
| **Current behavior** | Live `pbl4_web` remains at `8` migrations / `36` tables (`0/7` Phase 5A tables), whereas `pbl4_web_test` has `9` migrations / `43` tables (with Migration #9 containing `24` indexes, `8` CHECK constraints, `14` FKs, `1` trigger). Meanwhile, `validateStateStoreStartup` only queries `pg_tables` for `6` tables (omitting `EegRawArtifact`) and performs zero checks on `_prisma_migrations`, enums, partial unique indexes, `CHECK` constraints, or immutability triggers. |
| **Production impact** | Starting the server against an unmigrated or drifted database (such as `pbl4_web` today or a partially restored backup) passes shallow table checks or fails unpredictably at runtime without enforcing consent uniqueness or audit immutability. |
| **Recommended remediation** | Take pre-migration backup (`E3-009`), apply all migrations cleanly via `prisma migrate deploy` + `migrate-json-to-pg.ts` + `reconcile-json-vs-pg.ts` (`F-003`), and expand `validateStateStoreStartup` (`F-004`) to assert `_prisma_migrations`, all `7` Phase 5A tables (including `EegRawArtifact`), `8` enums, `2` partial unique indexes, `8` `CHECK` constraints, and immutability triggers. |
| **Dependencies** | `E3-009` (`F-008` backup/PG 16), `E3-012` (`F-005`/`F-006` migrations); blocks `E3-001` (`F-001`). |
| **Acceptance criteria** | Target PG database has all migrations applied (`0` pending), `reconcile-json-vs-pg.ts` reports `mismatchCount: 0`, and negative startup tests confirm `exit(1)` if any trigger, partial index, or `CHECK` constraint is missing. |

### Finding E3-009

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-009` *(tracks Phase 5D `F-008`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L39-L42), [pg-daemon.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/pg-daemon.ts#L6-L14), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L216-L268) |
| **Current behavior** | Persistence relies on `embedded-postgres` (`16.14`, `devDependencies`), manual local dumps in `server/storage/backups/`, `#wal_level = replica` and `#archive_mode = off` (commented defaults), zero automated backup scheduler, zero off-host backup replication, and installed PG `16.16` CLI binaries absent from `PATH`. |
| **Production impact** | Single-disk failure or host corruption causes irreversible loss of clinical/user/ledger data with zero Point-In-Time Recovery (PITR) and unverified RPO/RTO under production load. |
| **Recommended remediation** | Provision dedicated/managed PostgreSQL 16 (`DEC-EXT-01`), enable continuous WAL archiving (`archive_mode = on`, `wal_level = replica`) and automated encrypted off-host backups (`DEC-EXT-02`/`DEC-EXT-03`), and execute a timed end-to-end restore drill into an isolated PG 16 instance. |
| **Dependencies** | Owner hosting decision (`DEC-EXT-01`, `DEC-EXT-02`, `DEC-EXT-03`); blocks `E3-008` and `E3-001`. |
| **Acceptance criteria** | Managed/dedicated PG 16 live with PITR enabled, off-host encrypted backup running on schedule, and documented restore verification drill passing row/checksum parity. |

### Finding E3-010

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-010` *(tracks Phase 5D `F-009`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L108), [pg_hba.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/pg_hba.conf#L113-L122), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L109), [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1243) |
| **Current behavior** | PostgreSQL has `#ssl = off` and `pg_hba.conf` set to `password` (instead of `scram-sha-256`). `verification_docs/` (`401` files, `60,991` B) and `backups/` (`59` files, `3.10 MB`) are stored unencrypted on local disk. `/uploads` is mounted publicly (`app.ts:109`) without auth. `EegRawArtifact` (`LOCAL_PRIVATE`/`S3_COMPATIBLE`, `AES-256-GCM`, `kmsKeyVersion`) has `0` references in `server/src/` and `0` `@aws-sdk/*` or `minio` packages in `server/package.json`. |
| **Production impact** | Unencrypted DB transport/auth, unencrypted PII/credential documents and DB backups at rest, and inability to store raw EEG waveform artifacts securely in private object storage. |
| **Recommended remediation** | Stage A: Enforce PG TLS (`ssl = on` / `sslmode=verify-full`) and `scram-sha-256`. Stage B: Implement encrypted private object storage (`S3`/`R2`/`MinIO` + SSE-KMS / `AES-256-GCM`) for `EegRawArtifact`, verification docs, and encrypted off-host backups; audit and restrict any non-public content out of `/uploads`. |
| **Dependencies** | `DEC-EXT-01` (PG TLS) & `DEC-EXT-02` (S3/KMS provider); Stage A blocks `E3-001`. |
| **Acceptance criteria** | PG rejects non-TLS and legacy `password` auth; backups and verification docs are encrypted at rest; `EegRawArtifact` storage driver passes integration tests and fails closed when unconfigured. |

### Finding E3-011

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-011` *(tracks Phase 5D `F-002` & `F-010`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L156-L363), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868-L1119), [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L316-L449) |
| **Current behavior** | `grantConsent` hardcodes `CLINICAL_REVIEW`, leaves `expiresAt` unset, and pins `v1.0-legacy-json`, providing no PG write path for `AI_TRAINING` or grant expiration. Additionally, `createWithTransaction` omits `deidentifiedAttested` (leaving DB default `false`), whereas `NeuralTrainingSample.deidentifiedConfirmed` unsafely defaults to `@default(true)` in `schema.prisma:868`. |
| **Production impact** | In PostgreSQL mode, consent scope/expiry governance cannot function properly (`AI_TRAINING` exports permanently blocked or unable to record explicit scoped consent), and raw SQL inserts into `NeuralTrainingSample` default to falsely asserting de-identification. |
| **Recommended remediation** | Implement Phase 5D-E2D: add explicit `scope`, `expiresAt`, and `policyVersionCode` support to `grantConsent`/`revokeConsent` DTOs and routes (`F-002`), change `NeuralTrainingSample.deidentifiedConfirmed` DB default to `@default(false)` via migration, and require explicit `deidentifiedAttested=true` on attested QEEG dataset saves (`F-010`). |
| **Dependencies** | Sequenced after `E3-012` (`5D-E2C` `schema.prisma` changes); blocks `E3-001` (`F-001`). |
| **Acceptance criteria** | `AI_TRAINING` grant/expiry/revoke flows pass isolated PG integration tests; `NeuralTrainingSample.deidentifiedConfirmed` DB default is `false`; `exportNeuralDataset` enforces both flags and fails closed on expired/revoked consent. |

### Finding E3-012

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-012` *(tracks Phase 5D `F-005` & `F-006`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L401-L948), Mig #7 [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L166-L192), [professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts#L74), [posts.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/posts/posts.service.ts#L223) |
| **Current behavior** | `CreditWallet`/`CreditTransaction` FKs use `ON DELETE CASCADE` (`schema.prisma:699,724`) which deadlocks against `trg_immutable_credit_transaction`, while `actor`/`contribution`/`redemption` FKs use `SET NULL` (`L735-741`). Simultaneously, `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` use `ON DELETE CASCADE` with no immutability triggers (`deleteProfessionalProfile` at `professional.service.ts:74` wipes verification audit history). |
| **Production impact** | User/wallet deletion triggers a runtime Postgres exception deadlock on ledger transactions, post/profile deletions silently erase compliance audit trails, and `SET NULL` destroys financial provenance. |
| **Recommended remediation** | Implement Phase 5D-E2C: alter all 5 `CreditWallet`/`CreditTransaction` FKs and all 6 audit-trail parent FKs to `ON DELETE RESTRICT`, add `trg_immutable_verification_audit_log`, and convert destructive delete flows (`professional.service.ts:74`, `posts.service.ts:223`, `moderation.service.ts:90`) to status-based deactivation/archival. |
| **Dependencies** | Serialized before `E3-011` on `schema.prisma`; blocks `E3-008` and `E3-001`. |
| **Acceptance criteria** | Isolated PG tests verify `ON DELETE RESTRICT` across ledger and audit tables, `trg_immutable_verification_audit_log` blocks `UPDATE`/`DELETE`, and moderation/profile workflows preserve 100% audit history. |

### Finding E3-016

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-016` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L90-L92), [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L16-L571), [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L278-L460), [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts#L397-L610), [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2506-L2516), [qeeg-dsp.engine.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L2121) |
| **Current behavior** | `buildDatasetInclude` loads `accessAuditLogs` unbounded (vs JSON cap `100`); `strictPersist` defaults `false` on `recordProfessionalAccess`, `grantConsent`, `revokeConsent`, and all `JsonCommunityRepository` writes; `ensureSeeded()` executes sync `fs.readFileSync`/`fs.writeFileSync`; `shadow-verifier` performs shadow PG reads inline on live requests; Python qEEG truncates CSVs at `int(sfreq * 30.0)` rows vs TS DSP fallback's `15,000` rows. |
| **Production impact** | Datasets with high audit volume bloat API payloads; JSON mode can silently drop writes on disk errors and block the Node event loop; Python vs TS fallback produces divergent PSD/feature metrics on long recordings at sampling rates != `500 Hz`. |
| **Recommended remediation** | Paginate/bound `accessAuditLogs` in `PrismaEegDatasetRepository` (`take: 100` or cursor endpoint); default `strictPersist = true` across state-store writes and convert JSON seeding to async I/O (or retire JSON primary in PG cutover); align Python and TS qEEG row truncation window (`sfreq * 30.0` or explicit limit). |
| **Dependencies** | `E3-001` (PG cutover), `E3-007` (qEEG parity). |
| **Acceptance criteria** | `accessAuditLogs` query bounded in unit tests; zero silent persistence swallowing in state-store tests; Python and TS qEEG engines agree on truncation bounds across `250 Hz` and `500 Hz` fixtures. |

### Finding E3-017

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-017` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L126-L142), [posts.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/posts/posts.routes.ts#L37-L49), [upload.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L24-L39) |
| **Current behavior** | Both `verification.service.ts` (for credential docs) and `posts.routes.ts` (`multer` `diskStorage` before service/DB validation) write files to local single-host disk **before** the database transaction commits, with no `catch`/rollback unlink handler. |
| **Production impact** | Failed DB transactions or validation errors leave orphaned PII/media files stranded on disk indefinitely, exhausting single-host volume space and violating clean erasure invariants. |
| **Recommended remediation** | Wrap post-write DB transactions with deterministic `try/catch` unlink cleanup for newly written files (or write to object storage / disk only after transaction preconditions pass, paired with an orphan-reconciliation sweep). |
| **Dependencies** | `E3-010` (`F-009` Stage B private storage driver). |
| **Acceptance criteria** | Forced `$transaction` failure tests in `verification.service` and `posts.routes` leave `0` newly created orphan files on disk. |

### Finding E3-018

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-018` *(tracks Phase 5D `F-017`)* |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) (`93` `DateTime` columns across `9` migrations -> `TIMESTAMP(3)` / `0` `TIMESTAMPTZ`), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L608), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L722) |
| **Current behavior** | All `93` datetime columns across all `9` migrations use `TIMESTAMP(3)` (`timestamp without time zone`) with `0` `TIMESTAMPTZ` columns, while `postgresql.conf` sets `timezone = 'Asia/Bangkok'` and `log_timezone = 'Asia/Bangkok'` (+07:00) even though Prisma JS writes UTC timestamps. |
| **Production impact** | Any SQL `CURRENT_TIMESTAMP` / `now()` default or manual SQL comparison executes in `+07:00` while Prisma reads/writes UTC, introducing a silent 7-hour skew on session expiry, consent expiry, and audit timestamps. |
| **Recommended remediation** | Enforce `timezone = 'UTC'` and `log_timezone = 'UTC'` in production PostgreSQL configuration immediately, and plan a forward migration converting critical governance/ledger columns (`Session`, `EegConsentGrant`, `EegAccessAuditLog`, `CreditTransaction`) to `TIMESTAMPTZ` (`@db.Timestamptz(3)`). |
| **Dependencies** | `E3-009` (production PG parameter group / config). |
| **Acceptance criteria** | Production PG `SHOW TIMEZONE;` returns `UTC`; SQL `CURRENT_TIMESTAMP` and Prisma `new Date()` agree within `< 1s` in integration tests. |

### Finding E3-021

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-021` |
| **Severity** | `LOW` |
| **Evidence (file:line)** | [pg-daemon.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/pg-daemon.ts#L8-L14), [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L39-L81), host tool check (`C:\Program Files\PostgreSQL\16\bin` not on `PATH`) |
| **Current behavior** | Developer convenience scripts `pg-daemon.ts` and `node_red/settings.js` contain hardcoded development credential fallback strings for non-production local runs, and PG 16.16 CLI tools are absent from default `PATH` on the dev host. |
| **Production impact** | Low direct production impact because `pg-daemon.ts` is dev-only and `settings.js` rejects missing secrets when `NODE_ENV=production`, but leaves static secret-scanner noise and requires explicit binary paths during local maintenance drills. |
| **Recommended remediation** | Replace static literal fallback strings in `pg-daemon.ts` with local `.env`/generated ephemeral credentials or explicit `DEV_PG_PASSWORD` env var, ensure prod Node-RED reads secrets strictly from environment/vault, and document explicit PG binary paths in ops runbooks. |
| **Dependencies** | None (`E3-002` covers Node-RED production secret enforcement). |
| **Acceptance criteria** | Static secret scans on `server/scripts/` and `node_red/` report zero hardcoded password/token literals; local dev launchers continue working via `.env`. |

### Finding E3-024

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-024` |
| **Severity** | `INFORMATIONAL` |
| **Evidence (file:line)** | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L217-L222), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L227-L256), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L882-L1133), [PHASE5D_D_RISK_REGISTER.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_RISK_REGISTER.md) (`F-012`–`F-030`) |
| **Current behavior** | Non-production mode intentionally permits unauthenticated fallback to `NL-HOLTER-01` (`isProduction` disables this); `DeviceRecordingSession` (`schema.prisma:1075-1094`) lacks an `EegDataset` FK (`L1133` deferred); `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, and `HealthCheckIn.neuralSampleId` remain soft-ref string/UUID fields (exact `HealthCheckIn.neuralSampleId` orphan count in live `pbl4_web` is **`UNKNOWN`** while PG is offline); remaining Phase 5D items `F-012`–`F-030` are tracked in `PHASE5D_D_RISK_REGISTER.md`. |
| **Production impact** | Informational tracking item for pre-cutover readiness: confirms non-prod device fallback is properly guarded off in `NODE_ENV=production`, while highlighting deferred schema FKs and `HealthCheckIn.neuralSampleId` verification required once live DB inspection is authorized. |
| **Recommended remediation** | Keep `isProduction` device auth guards verified in CI, inspect `HealthCheckIn.neuralSampleId` orphan count during authorized Phase 5D pre-cutover DB maintenance, and schedule `DeviceRecordingSession -> EegDataset` FK alignment in post-cutover Phase 5D backlog. |
| **Dependencies** | Authorized maintenance window against `pbl4_web`. |
| **Acceptance criteria** | `HealthCheckIn.neuralSampleId` orphan count recorded as `0` (or archived) before FK hardening; CI confirms `NODE_ENV=production` rejects unauthenticated device ingest and WS upgrades. |
