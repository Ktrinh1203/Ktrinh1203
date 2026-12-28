# NeuroLink — Project Overview

[EEG 8 kênh · Tải và xem bản ghi](docs/EEG_REVIEW.md) · [Cấu hình M62-B đầy đủ trên server](docs/M62B_REVIEW.md)

Web và app dùng chung API trên server để đọc CSV 8 kênh. Máy chủ cần gói trọng số riêng của M62-B. Khi thiếu gói, chức năng này trả lỗi 503 và các chức năng qEEG khác vẫn hoạt động.

NeuroLink (`PBL4_Web`) is a full-stack healthcare and neuroscience platform combining a medical-oriented social network, a 5-step quantitative EEG (qEEG) workstation, a consent-governed EEG vault and neural training database, clinical consultation workflows, and an IoT hardware ingestion pipeline for TI ADS1299 / ESP32 acquisition devices.

| Metadata | Value |
|---|---|
| **Repository** | `Ktrinh1203/Ktrinh1203` (`https://github.com/Ktrinh1203/Ktrinh1203.git`) |
| **Active Branch** | `main` |
| **Baseline Commit** | `74d2d6f` (`74d2d6fe0e617d678bc28009c12a2b73d4f1264f`) |
| **Project Status** | `Active Development — Not Production Ready` (`PRODUCTION_READINESS = NOT APPROVED`) |
| **Static Showcase** | GitHub Pages (`LandingPage` showcase only; auth, API, DB, qEEG, and IoT are disabled) |

### How to Read This README
- **Human Developers & Researchers:** Start with [Section 3 (Core Features)](#3-core-features), [Section 5 (System Architecture)](#5-system-architecture), and [Section 11 (Local Development Setup)](#11-local-development-setup) or [Section 12 (One-Click Launcher)](#12-one-click-launcher).
- **AI Coding Agents (Antigravity / Codex):** Read [Section 9 (User Roles & Security)](#9-user-roles--security), [Section 13 (Testing & Verification)](#13-testing--verification), [Section 15 (Development Rules & Critical Constraints)](#15-development-rules--critical-constraints), and [Section 16 (Current Project Status)](#16-current-project-status) before proposing edits, migrations, or deployments. Treat status labels strictly—never conflate code presence on disk with physical HIL or production readiness.

---

## 2. Vision & Objectives

NeuroLink aims to unify six pillars inside a single consent-first neuroscience and clinical collaboration ecosystem:

1. **Healthcare-Oriented Social Interaction:** Structured academic and clinical discussions organized by neurological specialties, peer reactions, and moderated reporting.
2. **Professional Healthcare & Research Communities:** Verified medical practitioners and researchers collaborating across specialty communities, scholarly contributions, and peer spotlights.
3. **EEG / ECG Data Management & Sharing:** Consent-governed personal biosignal vaults with explicit, revocable attribute-based access control (ABAC) and immutable audit trails.
4. **EEG Analysis & Research Capabilities:** Quantitative 6-to-19 channel EEG analysis (DAR, TAR, BSI, PRI, wPLI, Alpha Peak, CUSUM), cortical topomap visualization, and de-identified ML training dataset curation (`NeuralTrainingSample`, 80-dim feature vectors).
5. **Hardware / IoT Integration:** Real-time EEG streaming, diagnostics, and command control from ESP32 + TI ADS1299 acquisition hardware through an isolated Node-RED gateway and direct RFC 6455 WebSocket ingestion.
6. **AI-Assisted Analysis & Future Intelligent Features:** Decision-support triage and automated biosignal intelligence behind strict human-in-the-loop (HITL) boundaries.

### Vision vs. Current Reality
- **Implemented & Verified (Software / Local):** Full-stack web SPA, Express 5 API, PostgreSQL 16 + JSON state store, Python FastAPI qEEG triage service (with experimental heuristics), isolated Node-RED 5.0.12 gateway, and simulator-driven end-to-end telemetry.
- **Implemented but Not Physically Verified:** ESP32 + ADS1299 firmware (`hardware/firmware/esp32_ads1299_bringup/`), Capacitor Android app (`mobile/`), and Docker/Caddy staging blueprints (`docker-compose.yml`, `Caddyfile`).
- **Planned / Deferred / Not Yet Implemented:** ECG ingestion/ML (`NOT_IMPLEMENTED`), generative AI / LLM services, real image OCR, production PostgreSQL cutover (`F-001`), `S3_COMPATIBLE` raw artifact storage, off-host encrypted backups with PITR, and public VPS deployment.

---

## 3. Core Features

| Domain | Feature Summary | Status | Key Implementation Notes & Caveats |
|---|---|---|---|
| **Auth & Profiles** | Session login/register, password change, avatar & cover media (`FEAT-AUTH-01/02`) | Implemented & verified (software/local) | `HttpOnly` `pbl4_sid` cookie + CSRF (`x-csrf-token`); media stored on local disk only. No email reset or OAuth SSO. |
| **Social Feed & Communities** | Specialty-filtered feed, posts, comments, likes, reports, follow, spotlight (`FEAT-SOCIAL-01/02`, `FEAT-POST-01`) | Implemented & verified (software/local) | Communities run on JSON store by default (`F-001`). Post bookmarking is not implemented. |
| **Messaging** | 1-to-1 conversations and real-time chat dock (`FEAT-MSG-01`) | Implemented & verified (software/local) | Backed by Express + SSE real-time notifications. |
| **Consultations & Escrow** | Remote qEEG Q&A queue, credit escrow, urgent 115 red-flag alerts, reply acceptance (`FEAT-CONS-01`) | Implemented (partial) | `ConsultationStatus.CANCELLED` and `CONSULTATION_REFUND` exist in Prisma, but no cancel/refund endpoint exists yet. |
| **Professional Verification** | Credential dossier submission & Admin verification FSM (`FEAT-VERIF-01/02`) | Implemented (partial / stub) | [`server/src/modules/verification/ocr.service.ts`](./server/src/modules/verification/ocr.service.ts) is a UTF-8/regex stub (`OCR_TEXT_START..END`); scanned raster images (PNG/JPEG/WebP) fall back to `MANUAL_REVIEW_REQUIRED`. |
| **EEG Health Hub & 5-Step Workspace** | Health check-ins, working plan blocks, 5-step qEEG analysis, topomap, PDF export (`FEAT-HEALTH-01/02`, `FEAT-QEEG-01/02`) | Implemented (partial) | Physician interval annotations and clinical sign-off (`confirmedAt`/`confirmedBy`) persist only in browser `localStorage`; Python PDF export uses Windows `arial.ttf` at [`qeeg_service/app.py`](./qeeg_service/app.py#L70-L75) and falls back to Helvetica on Linux. |
| **EEG Vault, Sharing & Consent** | Personal EEG dataset registry, ABAC consent grants, audit logs (`FEAT-EEG-VAULT-01`) | Implemented (partial) | `EegDataset` defaults to JSON store (`F-001`). `EegRawArtifact` schema exists, but zero upload/download/S3 routes are implemented; vault renders synthetic preview waves. |
| **Research Hub, Data Bank & Neural DB** | Research contributions, credit-gated Data Bank marketplace, 80-dim ML sample DB (`FEAT-RES-01/02/03`) | Implemented (partial) | `GET /api/neural-db/export` fails closed (`CONSENT_METADATA_UNAVAILABLE`) when `STATE_STORE_BACKEND=json`. |
| **Credits, Ledger & VietQR** | Wallet locking, HMAC-SHA256 hash-chained `CreditTransaction` ledger, VietQR top-up & payouts (`FEAT-PAY-01`) | Implemented (partial / sandbox) | Top-ups use webhook or sandbox `simulate-paid`; payouts generate a VietQR URL for manual admin transfer (`payoutEnabled = false` on ledger). |
| **Hardware Devices & Diagnostics** | Device registration, live telemetry, ACK/TTL commands, WS/HTTP ingest (`FEAT-DEV-01`) | Implemented (not physically verified) | Verified via simulator only (`PHYSICAL_HIL = NOT PERFORMED`). `GAP-01`: `rotate-key` endpoint and UI are missing. |
| **ECG** | ECG signal processing, ingestion, ML triage, UI (`FEAT-ECG-01`) | Planned / not yet implemented (`NOT_IMPLEMENTED`) | Zero ECG models, weights, APIs, or UI exist; only decorative CSS `ecg-flow` keyframes and fail-closed `UNSUPPORTED_MODALITY` rejection in [`training-eligibility.policy.ts`](./server/src/modules/neural-db/training-eligibility.policy.ts). |
| **Admin & Moderation** | Verification review, reports queue, rewards review (`FEAT-ADMIN-01`) | Implemented (partial) | Missing Admin user search/suspension UI and `/api/realtime/security-status` panel. |
| **Notifications & SSE** | Real-time notification feed and SSE bus (`FEAT-RT-01`) | Implemented & verified (software/local) | Uses an in-memory SSE event bus (`GET /api/realtime/stream`). |
| **Public Landing Showcase** | Bilingual landing page (`FEAT-LAND-01`) | Implemented & deployed (static only) | Deployed to GitHub Pages with `VITE_STATIC_HOST=true`; dynamic API/auth features are disabled. |

---

## 4. Target Users

| User Group | Intended Ecosystem Role | Frontend Persona (`ModeContext.tsx`) | Database Representation (`schema.prisma`) |
|---|---|---|---|
| **General Users** | Track brain health, log check-ins, manage EEG consent, request remote consultations | `GENERAL_USER` | `Role.USER` (no verified `ProfessionalProfile`) |
| **Doctors & Healthcare Professionals** | Verify CCHN/medical credentials, review qEEG cases, answer remote consultations, validate labels | `DOCTOR` / `HEALTHCARE_WORKER` | `Role.USER` + `ProfessionalProfile` (`HEALTHCARE_PROFESSIONAL`, `VERIFIED`) |
| **Researchers & Neuroscientists** | Verify ORCID/academic credentials, curate Data Bank datasets, verify & export Neural DB samples | `RESEARCHER` | `Role.USER` + `ProfessionalProfile` (`RESEARCHER`, `VERIFIED`) |
| **Research Students & Science Workers** | Participate in research communities, submit scholarly contributions, assist data curation | `RESEARCH_STUDENT` | `Role.USER` + `ProfessionalProfile` (`RESEARCHER`, `PENDING` or `VERIFIED`) |
| **Administrators** | Approve/reject verification dossiers, moderate reports, review reward & payout requests | Admin Workspace (`/admin`) | `Role.ADMIN` |

---

## 5. System Architecture

### Component Responsibilities

| Component | Path | Responsibility & Current State |
|---|---|---|
| **Web SPA** | [`client/`](./client/) | React 19 + Vite 8 + Tailwind v4 SPA (`19` page modules, `20` concrete/wildcard routes); proxies `/api`, `/uploads`, and `/ws/hardware` to Express in dev (`Caddyfile` proxies `/clinical-workstation*` to Express in staging). |
| **Express 5 API & WS** | [`server/`](./server/) | Modular REST API (`22` backend modules), session/CSRF/RBAC/ABAC enforcement, SSE real-time bus, and direct RFC 6455 hardware WebSocket server (`/ws/hardware`). |
| **PostgreSQL 16 + Prisma 6** | [`server/prisma/`](./server/prisma/) | Primary relational database (`42` models, `33` enums, `9` migrations). Local dev uses `embedded-postgres` (`pg-daemon.ts`). |
| **JSON State Store** | [`server/src/modules/state-store/`](./server/src/modules/state-store/) | Default runtime store (`STATE_STORE_BACKEND=json`) for `EegDataset` governance and `Community` records; blocks `postgres` mode in `NODE_ENV=production` (`F-001`). |
| **Python FastAPI qEEG & TS DSP** | [`qeeg_service/`](./qeeg_service/) | Python FastAPI service (`:8001`) running signal filtering, 6-to-19 channel interpolation, 80-dim feature extraction, stroke ML/heuristics, and ReportLab PDF export. Express includes a TS DSP fallback (`qeeg-dsp.engine.ts`, disabled by default via `QEEG_ALLOW_TS_FALLBACK=false`). |
| **Isolated Node-RED Gateway** | [`node_red/`](./node_red/) | Node-RED `5.0.12` installed outside root `node_modules` (`%LOCALAPPDATA%\NeuroLink\nodered-5.0.12` on Windows); runs 4 hardware/qEEG/simulator tabs on `:1880`. |
| **Local File Storage** | `server/uploads` / `UPLOAD_DIR` | Stores uploaded avatars, post media, and verification documents on local disk/volumes. `S3_COMPATIBLE` exists in `schema.prisma` (`EegRawArtifact`) but is unimplemented. |
| **Staging Proxy & Web Blueprints** | [`Caddyfile`](./Caddyfile), [`docker-compose.yml`](./docker-compose.yml) | Static Caddy `2.9-alpine` reverse proxy and Nginx `1.27-alpine` unprivileged SPA blueprints; prepared and statically checked, not built or deployed. |
| **Mobile Companion App** | [`mobile/`](./mobile/) | React 19 + Capacitor 8.6 Android shell with `@capacitor-community/bluetooth-le`; preserved on disk, excluded from Docker builds, deferred from web scope. |

### High-Level Platform Architecture

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f9fafb',
    'tertiaryColor': '#ffffff',
    'mainBkg': '#ffffff',
    'nodeTextColor': '#000000',
    'clusterBkg': '#f8fafc',
    'clusterBorder': '#94a3b8',
    'textColor': '#000000',
    'edgeLabelBackground': '#ffffff'
  },
  'flowchart': {
    'curve': 'basis',
    'nodeSpacing': 50,
    'rankSpacing': 60
  }
}}%%
flowchart LR
  subgraph UI["User Interfaces"]
    WebSPA["Web Browser - React 19 SPA (:5173)"]
    MobileApp["Mobile App - Capacitor Android (Deferred, :5174)"]
  end

  subgraph Edge["API & Gateway Layer"]
    ExpressAPI["Express 5 API, Auth & SSE (:4000)"]
  end

  subgraph Services["Compute & Storage Boundaries"]
    PG["PostgreSQL 16 + Prisma 6 (:5432)"]
    JsonStore["JSON State Store (Default F-001)"]
    QeegAPI["Python FastAPI qEEG Service (:8001)"]
    LocalFS["Local Disk Storage (Uploads & Docs)"]
    FutureAI["Future AI Service Boundary (To be confirmed)"]
  end

  WebSPA -->|"HTTP, Cookie + CSRF, SSE"| ExpressAPI
  MobileApp -.->|"REST + BLE Sync (Deferred)"| ExpressAPI
  ExpressAPI -->|"Prisma ORM"| PG
  ExpressAPI -->|"STATE_STORE_BACKEND=json"| JsonStore
  ExpressAPI -->|"X-Qeeg-Internal-Token"| QeegAPI
  ExpressAPI -->|"Read / Write Files"| LocalFS
  ExpressAPI -.->|"Planned Isolated RPC"| FutureAI
```

### Hardware & IoT Data Path

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f9fafb',
    'tertiaryColor': '#ffffff',
    'mainBkg': '#ffffff',
    'nodeTextColor': '#000000',
    'clusterBkg': '#f8fafc',
    'clusterBorder': '#94a3b8',
    'textColor': '#000000',
    'edgeLabelBackground': '#ffffff'
  },
  'flowchart': {
    'curve': 'basis',
    'nodeSpacing': 50,
    'rankSpacing': 60
  }
}}%%
flowchart LR
  Hardware["ESP32 + ADS1299 or DEP-4C Simulator"] -->|"WS 197B / JSON (/ws/hardware)"| NodeRED["Node-RED Gateway (5.0.12, :1880)"]
  Hardware -.->|"Direct RFC 6455 WS (x-device-key)"| ExpressIngest["Express API (:4000 verify-auth, ingest, WS, SSE)"]
  NodeRED -->|"HTTP POST + x-nodered-secret"| ExpressIngest
  ExpressIngest -->|"Epoch Analysis (X-Qeeg-Internal-Token)"| Processing["qEEG Service (:8001) / TS DSP & Storage"]
  ExpressIngest -->|"SSE /api/realtime/stream"| LiveUI["Web UI Telemetry & Alerts"]
```

*Verification note:* The Hardware & IoT data path is **software-verified via simulator** (`tools/dep4c/hardware_simulator.mjs`, `tools/dep4c/eeg_replay.mjs`); **physical HIL has not been performed**.

### Ports, Protocols & Health Endpoints

| Service / Endpoint | Default Port / Path | Protocol / Purpose |
|---|---|---|
| **Web Client (Vite Dev)** | `5173` (`http://localhost:5173`) | HTTP + Vite proxy to `:4000` |
| **Mobile Web Preview** | `5174` (`http://localhost:5174`) | HTTP (Capacitor / Vite preview) |
| **Express API & Direct Hardware WS** | `4000` (`http://127.0.0.1:4000`, `ws://127.0.0.1:4000/ws/hardware`) | REST JSON, SSE (`/api/realtime/stream`), RFC 6455 WS |
| **PostgreSQL 16** | `5432` (`127.0.0.1:5432`) | TCP PostgreSQL wire protocol |
| **Python FastAPI qEEG** | `8001` (`http://127.0.0.1:8001`) | Internal HTTP JSON / multipart (`X-Qeeg-Internal-Token`) |
| **Node-RED IoT Gateway** | `1880` (`http://127.0.0.1:1880`, `ws://127.0.0.1:1880/ws/hardware`) | HTTP (`GET /gateway/status`), WS (`/ws/hardware`) |
| **Docker Caddy Proxy (Blueprint)** | `:80`, `:443`, `:2020/healthz` | HTTPS / ACME TLS termination (not built or deployed) |
| **Health Endpoints** | `/api/health/live`, `/api/health/ready`, `/api/health`, `/gateway/status`, `/healthz` | Liveness, DB/dependency readiness, Node-RED gateway & Caddy health |

---

## 6. Technology Stack

All versions below are verified directly from workspace manifests, `qeeg_service/requirements.txt`, `node_red/Dockerfile`, and `docker-compose.yml`:

| Layer | Technology & Verified Version | Source |
|---|---|---|
| **Monorepo Tooling** | `pbl4-web` `0.1.0`, `concurrently ^10.0.6`, `playwright ^1.64.1`, Node.js `>= 20` (CI uses `22` / `20`) | [`package.json`](./package.json) |
| **Frontend (Web)** | React `^19.3.1`, React DOM `^19.3.1`, React Router `^7.18.4`, TanStack Query `^5.104.5`, Vite `^8.3.5`, Tailwind CSS `^4.3.3`, `lucide-react ^1.61.0`, TypeScript `~5.9` | [`client/package.json`](./client/package.json) |
| **Backend API** | Express `^5.3.0`, TypeScript `~5.9`, `tsx ^4.23.15`, Zod `^3.25.76`, Helmet `^8.3.0`, Multer `^2.5.0`, `bcryptjs ^3.0.3`, `express-rate-limit ^8.7.1`, `cookie-parser ^1.4.7`, `cors ^2.8.6` | [`server/package.json`](./server/package.json) |
| **Database & ORM** | Prisma `^6.19.3` (`@prisma/client ^6.19.3`), PostgreSQL `16` (`postgres:16-bookworm` in Compose; `embedded-postgres ^16.14.0-beta.17` devDependency) | [`server/package.json`](./server/package.json), [`docker-compose.yml`](./docker-compose.yml) |
| **qEEG Microservice** | Python `3.12` ([`qeeg_service/.python-version`](./qeeg_service/.python-version)), FastAPI `0.115.12`, Uvicorn `0.34.0`, Pydantic `2.10.6`, `python-multipart 0.0.20`, NumPy `2.2.4`, Pandas `2.2.3`, SciPy `1.15.2`, `scikit-learn 1.8.0`, `joblib 1.4.2`, ReportLab `4.3.1` | [`qeeg_service/requirements.txt`](./qeeg_service/requirements.txt) |
| **IoT Gateway** | Node-RED `5.0.12` (pinned in `node_red/Dockerfile` and isolated installer) | [`node_red/Dockerfile`](./node_red/Dockerfile) |
| **Container Blueprints** | `caddy:2.9-alpine`, `nginxinc/nginx-unprivileged:1.27-alpine`, `node:22-bookworm-slim`, `python:3.12-slim-bookworm`, `node:22-alpine` | [`docker-compose.yml`](./docker-compose.yml), `*/Dockerfile` |
| **Testing** | Vitest `^5.0.5`, Supertest `^7.3.1`, Playwright `^1.64.1`, `pytest`, Node built-in `node --test` | [`server/package.json`](./server/package.json), [`package.json`](./package.json) |
| **Mobile (Deferred)** | Capacitor `^8.6.2` (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`), `@capacitor-community/bluetooth-le ^8.4.0` | [`mobile/package.json`](./mobile/package.json) |

---

## 7. EEG/ECG & Hardware Integration

### EEG & qEEG Analysis Pipeline (`qeeg_service/`)
- **Signal Ingestion & Integrity:** Accepts 6-channel TI ADS1299 500 Hz CSV recordings (`F3`, `F4`, `C3`, `C4`, `O1`, `O2`) and curated scenarios across `VASCULAR_STROKE`, `EPILEPSY_ICU`, `SLEEP_COGNITIVE`, and `HARDWARE_BCI`, applying Butterworth + 50 Hz notch + CAR filtering and spherical spline 6-to-19 channel reconstruction.
- **ML Model & Heuristic Boundary:** [`qeeg_service/models/stroke_3class_production_model.joblib`](./qeeg_service/models/stroke_3class_production_model.joblib) (`7,591` bytes, `TwoStageHierarchicalStrokeClassifier`, 232 features, 3 classes: `Control_Mimic`, `Ischemic_Stroke`, `Hemorrhagic_Stroke`) is wrapped in an uncalibrated 5-class heuristic layer (`outputType='EXPERIMENTAL_HEURISTIC_SCORE'`, `isCalibratedProbability=false`, `validationStatus='UNVALIDATED_FOR_CLINICAL_TRIAGE'`). The optional 94 MB N=1 bundle (`hospital_grade_n1_3state_bundle.joblib`) is **absent** from the repository.
- **TypeScript Fallback & Workstation:** Express provides a TS DSP fallback ([`server/src/modules/qeeg/qeeg-dsp.engine.ts`](./server/src/modules/qeeg/qeeg-dsp.engine.ts)), disabled by default (`QEEG_ALLOW_TS_FALLBACK=false`). The advanced clinical workstation is served at `/clinical-workstation`.
- **Known Linux PDF Defect:** [`qeeg_service/app.py`](./qeeg_service/app.py#L70-L75) checks `C:/Windows/Fonts/arial.ttf` and falls back to `Helvetica` on Linux, breaking Vietnamese diacritics in ReportLab PDF exports on Linux hosts.

### ECG Status (`NOT_IMPLEMENTED`)
- Zero ECG ML models, weights, ingestion endpoints, or ECG analysis UI exist in the repository (`FEAT-ECG-01`).
- The codebase contains only decorative CSS `ecg-flow` animations and an explicit fail-closed `UNSUPPORTED_MODALITY` rejection for `'ECG'` in [`server/src/modules/neural-db/training-eligibility.policy.ts`](./server/src/modules/neural-db/training-eligibility.policy.ts).

### Node-RED 5.0.12 Isolated IoT Gateway (`node_red/`)
- Installed outside root `node_modules` via [`node_red/scripts/run-isolated-nodered.mjs`](./node_red/scripts/run-isolated-nodered.mjs).
- Preserves 4 visual flow tabs in [`node_red/flows.json`](./node_red/flows.json):
  1. `ESP32 Hardware Gateway`
  2. `Edge AI & Alert Router`
  3. `qEEG Epoch Forwarder`
  4. `ESP32 Test Simulator`
- **Security Defaults:** Admin Editor (`GET /red -> 404`) is disabled by default (`httpAdminRoot: false`). Gateway-to-API ingestion requires `x-nodered-secret`, and production startup requires `NODERED_CREDENTIAL_SECRET`.

### ESP32 + ADS1299 Hardware & Simulators
- **Firmware & Tools:** C++ firmware in [`hardware/firmware/esp32_ads1299_bringup/`](./hardware/firmware/esp32_ads1299_bringup/), Python serial/WS bridge in [`hardware/src/neurolink_bridge.py`](./hardware/src/neurolink_bridge.py), PC studio in [`hardware/src/pc_eeg_studio.py`](./hardware/src/pc_eeg_studio.py), diagnostics runner in [`hardware/src/hw_test_runner.py`](./hardware/src/hw_test_runner.py), and synthetic simulators in [`tools/dep4c/hardware_simulator.mjs`](./tools/dep4c/hardware_simulator.mjs) and [`tools/dep4c/eeg_replay.mjs`](./tools/dep4c/eeg_replay.mjs).
- **Explicit Hardware Verification Status:**
  - `SOFTWARE_E2E = PASS` *(verified using synthetic simulators)*
  - `PHYSICAL_HIL = NOT PERFORMED` *(no physical ESP32/ADS1299 hardware benchtop validation executed)*
  - `FIRMWARE_BUILD = DEFERRED` *(local `arduino-cli` build failed on missing `Adafruit_GFX.h` and `NimBLE-Arduino 2.x`)*

---

## 8. AI Integration Direction

### Intended Capabilities
Future AI phases aim to expand automated EEG artifact rejection, validated multi-class neurological decision support, clinical summarization for verified practitioners, and compliant training-dataset curation via `NeuralTrainingSample` (`80`-feature vectors) and `EegConsentGrant` (`AI_TRAINING` scope).

> **Clinical & Safety Disclaimer:** Experimental heuristic outputs (`EXPERIMENTAL_HEURISTIC_SCORE` / `UNVALIDATED_FOR_CLINICAL_TRIAGE`) are strictly decision-support research artifacts and **must never be presented or relied upon as a confirmed medical diagnosis**. No LLM or generative AI service is currently implemented.

### Mandatory AI Architectural & Governance Principles
1. **Isolated Service Boundary:** Run ML/AI inference in dedicated backend microservices behind internal HTTP/RPC contracts—never inside the Express request thread or browser bundle.
2. **Human-in-the-Loop (HITL) Clinical Authority:** Require verified clinician or researcher confirmation before AI outputs enter clinical consultation or training records.
3. **No Overstated Clinical Claims:** Tag all uncalibrated model outputs explicitly as experimental/unvalidated and enforce clinical safety holds (e.g., CT imaging check before thrombolysis).
4. **Consent-First Training Data (`AI_TRAINING`):** Require explicit `deidentifiedConfirmed === true` flags and active `EegConsentGrant` authorization before exporting any sample.
5. **Deterministic Feature Provenance:** Version feature schemas (`py_v1_6ch10_asym6_wpli6_glob8`, 80-dim vectors) and store checksums/provenance metadata.
6. **Fail-Closed Modality Guards:** Reject unsupported signal modalities (`ECG`, unverified formats) with explicit error codes (`UNSUPPORTED_MODALITY`) rather than coercing invalid inputs.
7. **Authenticated Internal Transport:** Protect AI service endpoints with shared internal service tokens (`X-Qeeg-Internal-Token`) over internal networks only.
8. **Graceful Degradation Without Fabrication:** Disable silent heuristic fallbacks in production (`QEEG_ALLOW_TS_FALLBACK=false`) and surface explicit unavailability errors when inference fails.
9. **Immutable Audit Logging:** Record every dataset export and evaluation access in `EegAccessAuditLog`.
10. **Deferred Model & Infrastructure Selection:** Specific future LLM/foundation model architectures, serving runtimes, weights, and GPU hardware remain **`To be confirmed`** pending clinical and engineering review.

---

## 9. User Roles & Security

### Prisma Schema Roles vs. Application Personas

| Layer | Exact Identifiers | Meaning & Enforcement |
|---|---|---|
| **Prisma `Role` Enum** | `USER`, `ADMIN` | **Only two database roles exist.** `ADMIN` unlocks `/api/admin/*` and verification/moderation queues. |
| **Prisma `ProfessionalType` Enum** | `HEALTHCARE_PROFESSIONAL`, `RESEARCHER` | Stored on `ProfessionalProfile`; paired with `VerificationStatus` (`UNVERIFIED`, `PENDING`, `VERIFIED`, `REJECTED`). |
| **Prisma `VerificationRequestStatus`** | `PENDING_REVIEW`, `IN_REVIEW`, `ADDITIONAL_INFO_REQUIRED`, `VERIFIED`, `REJECTED`, `REVOKED` | Tracks credential verification lifecycle across [`server/src/modules/verification/`](./server/src/modules/verification/). |
| **Frontend `LogicalAccountRole`** | `GENERAL_USER`, `DOCTOR`, `HEALTHCARE_WORKER`, `RESEARCHER`, `RESEARCH_STUDENT` | Derived client/UI persona in [`client/src/context/ModeContext.tsx`](./client/src/context/ModeContext.tsx) from `Role` + `ProfessionalProfile`; **not** a database `Role` enum. |

### Implemented Middleware & Security Controls
- **Auth Middleware ([`server/src/middleware/auth.ts`](./server/src/middleware/auth.ts)):** Exports `loadSession`, `requireAuth`, `requireAdmin`, and `getAuth`. *(Note: There is no generic `requireRole` middleware.)*
- **Session & CSRF:** Uses `HttpOnly`, `SameSite=Lax` cookie `pbl4_sid` (`secure: true` in `NODE_ENV=production`, requiring HTTPS). State-changing browser requests validate `x-csrf-token` and Origin (`CSRF_ORIGIN_REJECTED`, `CSRF_TOKEN_INVALID` in [`server/src/middleware/csrf.ts`](./server/src/middleware/csrf.ts)).
- **Professional Verification Guard:** `assertVerifiedProfessional` ([`server/src/modules/contributions/contributions.service.ts`](./server/src/modules/contributions/contributions.service.ts)) enforces `403 PROFESSIONAL_VERIFICATION_REQUIRED` for unverified users. Client route guards live in [`client/src/features/auth/guards.tsx`](./client/src/features/auth/guards.tsx) (`RequireAuth`, `GuestOnly`, `RequireAdmin`, `RequireVerifiedProfessional`).
- **EEG Consent ABAC ([`server/src/modules/eeg/eeg-access.service.ts`](./server/src/modules/eeg/eeg-access.service.ts)):** `assertAuthorizedDatasetReference` (`OWNER_ONLY` / `OWNER_OR_CONSENTED_VERIFIED_PRO` -> `403 DATASET_REFERENCE_FORBIDDEN`) and `assertDatasetOwnershipForListing` (`403 DATA_OWNER_CONSENT_REQUIRED`).
- **Hardware WS, qEEG & Node-RED Auth:** `/ws/hardware` authenticates via headers `x-device-code` and `x-device-key` (query-string tokens rejected; browser origin check controlled by `WS_REQUIRE_ORIGIN`), qEEG endpoints require `X-Qeeg-Internal-Token`, and Node-RED ingestion requires `x-nodered-secret`.

### Core Security Principles
- **Least Privilege & Approval Boundaries:** Users cannot self-assign `ADMIN` or `VERIFIED` professional status; credential approval requires Admin human-in-the-loop review.
- **Consent-First Medical Data:** De-identification and active consent grants gate EEG sharing, Data Bank listings, and Neural DB exports.
- **Zero Secret Leakage:** Never commit `.env`, `.env.staging`, `node_red/.env.local`, keys, tokens, or credentials to Git or logs.

---

## 10. Repository Structure

| Path | Description |
|---|---|
| [`client/`](./client/) | React 19 + Vite 8 + Tailwind CSS v4 frontend SPA (`src/pages/`, `src/features/`, `src/api/`, `src/context/`) |
| [`server/`](./server/) | Express 5 + Prisma 6.19 API (`src/modules/`, `src/middleware/`, `prisma/schema.prisma`, `prisma/seed.ts`, `tests/`) |
| [`qeeg_service/`](./qeeg_service/) | Python 3.12 FastAPI qEEG service (`app.py`, `models/`, `sample_data/`, `static/`, `tests/`) |
| [`node_red/`](./node_red/) | Isolated Node-RED 5.0.12 IoT gateway (`flows.json`, `settings.js`, `scripts/`, `tests/`, `.env.local.example`) |
| [`hardware/`](./hardware/) | ESP32 + ADS1299 C++ firmware (`firmware/esp32_ads1299_bringup/`), Python bridge/studio (`src/`), `tests/` |
| [`mobile/`](./mobile/) | Preserved/deferred React + Capacitor Android app (`.dockerignore` excluded; `0` tests) |
| [`tools/`](./tools/) | Simulators & helpers including [`tools/dep4c/hardware_simulator.mjs`](./tools/dep4c/hardware_simulator.mjs) and [`tools/dep4c/eeg_replay.mjs`](./tools/dep4c/eeg_replay.mjs) |
| [`scripts/`](./scripts/) | Launcher & repository utility scripts including [`scripts/neurolink-launcher.ps1`](./scripts/neurolink-launcher.ps1) |
| [`docs/`](./docs/) | Architecture, mental model, team guide, and Phase 4–5D engineering records (`PROJECT_CONTEXT.md`, `TEAM_GUIDE.md`, `MENTAL_MODEL.md`, `STARTUP_STRATEGY_BMC.md`) |
| [`verification_docs/`](./verification_docs/) | Verification gates (`phase5d/dep2a..dep5e/`) and canonical handover documents under [`verification_docs/project_control/`](./verification_docs/project_control/) |
| [`.github/`](./.github/) | CI/CD workflows: [`ci-quality-gates.yml`](./.github/workflows/ci-quality-gates.yml), [`deploy-pages.yml`](./.github/workflows/deploy-pages.yml), [`build-android-apk.yml`](./.github/workflows/build-android-apk.yml) |
| **Root Launchers & Blueprints** | [`NeuroLink.bat`](./NeuroLink.bat), [`start_unified_server.py`](./start_unified_server.py), [`start.bat`](./start.bat), [`start_mobile.bat`](./start_mobile.bat), [`share_public.bat`](./share_public.bat), [`docker-compose.yml`](./docker-compose.yml), [`Caddyfile`](./Caddyfile), [`.env.staging.example`](./.env.staging.example) |

**Project Control Handover Docs:** [`SYSTEM_OVERVIEW.md`](./verification_docs/project_control/SYSTEM_OVERVIEW.md) | [`FEATURE_CATALOG.md`](./verification_docs/project_control/FEATURE_CATALOG.md) | [`API_AND_SERVICE_MAP.md`](./verification_docs/project_control/API_AND_SERVICE_MAP.md) | [`IMPLEMENTATION_STATUS.md`](./verification_docs/project_control/IMPLEMENTATION_STATUS.md) | [`DEPLOYMENT_AND_OPERATIONS.md`](./verification_docs/project_control/DEPLOYMENT_AND_OPERATIONS.md) | [`KNOWN_ISSUES_AND_ROADMAP.md`](./verification_docs/project_control/KNOWN_ISSUES_AND_ROADMAP.md)

---

## 11. Local Development Setup

### Prerequisites
- **Node.js `>= 20`** and `npm` (required for `server`, `client`, `mobile`, and isolated `node_red`)
- **Python `3.12`** (optional for `qeeg_service` FastAPI and `hardware` Python tools/tests; TS DSP fallback exists in `server/` when `QEEG_ALLOW_TS_FALLBACK=true` in dev)
- **PostgreSQL 16:** Bundled automatically for local dev via `embedded-postgres` (`npm run db:start -w server`)

### Environment Templates (Important: No Root `.env.example`)
There is **no** root `.env.example`. Configure environment files from the three actual templates:
- [`server/.env.example`](./server/.env.example) -> copy to `server/.env` and replace any `CHANGE_ME` placeholder in `DATABASE_URL` and secrets
- [`node_red/.env.local.example`](./node_red/.env.local.example) -> auto-bootstrapped into `node_red/.env.local` by `npm run nodered:bootstrap`
- [`.env.staging.example`](./.env.staging.example) -> reference contract for future Docker/Caddy staging (53 variables)

### Manual Development Commands

```powershell
# 1. Install Node workspace dependencies & generate Prisma Client
npm ci
npm run db:generate -w server

# 2. Bootstrap & install isolated Node-RED 5.0.12 (stored outside repo root)
npm run nodered:bootstrap
npm run nodered:install

# 3. Start local PostgreSQL 16, apply migrations, and seed demo accounts
npm run db:start -w server
npm run db:deploy -w server
npm run db:seed -w server

# 4. Run full local dev stack (db + api + client + node-red; add :all to include mobile)
npm run dev
# Or run services individually:
npm run dev:server
npm run dev:client
npm run dev:mobile
npm run dev:nodered
npm run nodered:health
```

- **Local Seed Accounts:** `npm run db:seed -w server` executes [`server/prisma/seed.ts`](./server/prisma/seed.ts), creating local development accounts (`admin`, `dr_minh`, `prof_lan`, `bs_noitru_khang`, `hoa_health`, `tuan_bme`, `ktv_linh`). Inspect [`server/prisma/seed.ts`](./server/prisma/seed.ts) directly for local-only seed account details; never use dev seed credentials in staging or production.
- **Python Unified Orchestrator (Optional):** [`start_unified_server.py`](./start_unified_server.py) (also wrapped by [`start.bat`](./start.bat)) starts PostgreSQL, Prisma deploy/seed, Python qEEG (`:8001`), Express (`:4000`), Vite (`:5173`), and Node-RED (`:1880`). Supports `--preflight`, `--no-qeeg`, and `--no-nodered`.
- **Public Tunnel Warning:** [`share_public.bat`](./share_public.bat) invokes `localtunnel` on port `5173`; never expose internal development/demo data to untrusted parties.

---

## 12. One-Click Launcher

### QUICK START — WINDOWS

Double-click [`NeuroLink.bat`](./NeuroLink.bat) (wrapping [`scripts/neurolink-launcher.ps1`](./scripts/neurolink-launcher.ps1)) to open the 5-option interactive menu:

1. `[1] Start NeuroLink Web` — Starts PostgreSQL (`:5432`), Express API (`:4000`), and Web Client (`:5173`), then opens `http://localhost:5173`.
2. `[2] Start Node-RED Gateway` — Starts isolated Node-RED `5.0.12` (`:1880`) without touching root `node_modules`.
3. `[3] Start All Services` — Runs `npm run dev:all` (`:5432`, `:4000`, `:5173`, `:1880`, `:5174`).
4. `[4] Check System Requirements` — Verifies Node `>= 20`, `npm`, Python (optional), `node_modules/`, PostgreSQL, `.env` key presence (never prints values), Node-RED cache, and ports `5432, 4000, 5173, 1880, 5174` (Docker not required).
5. `[5] Exit`

Non-interactive CLI usage:

```powershell
.\NeuroLink.bat -Action Web -NoBrowser -NoPause
.\NeuroLink.bat -Action NodeRed -NoBrowser -NoPause
.\NeuroLink.bat -Action All -NoBrowser -NoPause
.\NeuroLink.bat -Action Check -NoPause
```

Supported flags: `-Action <Menu|Web|NodeRed|All|Check>`, `-NoBrowser`, `-NoPause`, `-TimeoutSec <int>` (alias `-HealthTimeoutSec`).

### First-Run Behavior, URLs & Troubleshooting
- **First-Run Automation:** Selecting `[1] Web` or `[3] All` automatically runs `npm ci` + `npm run db:generate -w server` when `node_modules/` or Prisma Client is missing/incomplete, plus `node node_red/scripts/bootstrap-nodered-env.mjs`.
- **Safe `CHANGE_ME` & DB Guards:** The launcher refuses to copy [`server/.env.example`](./server/.env.example) if `DATABASE_URL` contains a `CHANGE_ME` placeholder, never overwrites an existing `server/.env`, and stops safely if `server/data/db` is incomplete or locked by `postmaster.pid`.
- **Default URLs:** Web `http://localhost:5173` | API `http://127.0.0.1:4000` | Node-RED `http://localhost:1880` (`ws://127.0.0.1:1880/ws/hardware`) | Mobile `http://localhost:5174`.
- **Node-RED Admin Editor Disabled:** `GET /red` returns `404` by default for security; the launcher does not open `http://localhost:1880` in a browser when the Admin Editor is off.
- **Shutdown & Logs:** Press `Ctrl+C` in the launcher window to cleanly terminate child processes started by that session. Logs are written outside the repo to `%LOCALAPPDATA%\NeuroLink\root-launcher\logs\`.
- **Common Errors:** Port conflict exits cleanly with code `2` (prints port, PID, and process name without killing external processes); missing dependencies, invalid `DATABASE_URL`, or PostgreSQL initialization issues exit with code `1`.

---

## 13. Testing & Verification

### Verification Commands

| Scope | Command | Notes |
|---|---|---|
| **Server Integration + Unit** | `npm test -w server` | Runs [`server/vitest.config.ts`](./server/vitest.config.ts) (`23` `*.test.ts` files on disk) |
| **Isolated Server Unit Configs** | `npx --workspace=server vitest run -c vitest.dep1.config.ts` (and `dep2b`, `dep2c`, `dep2d1`, `dep3`, `dep4c`) | No-DB unit/contract suites inside `server/` |
| **Isolated PG Guard Specs** | `npx --workspace=server vitest run -c vitest.isolated.config.ts` | Requires isolated PostgreSQL test DB |
| **Client Unit Tests** | `npm test -w client` | Vitest (`hardwareIntegration.test.ts`) |
| **Node-RED Integration** | `npm run nodered:test` | `node --test node_red/tests/nodered_integration.test.mjs` |
| **Typecheck & Build** | `npm run typecheck` and `npm run build` | Covers `server` and `client` (`-w server`, `-w client` also available) |
| **qEEG Python Suite** | `python -m pytest qeeg_service/tests/test_qeeg_service.py` | FastAPI qEEG endpoint & triage tests |
| **Hardware Python Suite** | `npm run test:hardware` | `pytest hardware/tests -v` (mock/loopback only, **not** physical HIL) |

### CI Workflows
- [`.github/workflows/ci-quality-gates.yml`](./.github/workflows/ci-quality-gates.yml): Runs 5 jobs (`schema-and-static`, `backend-unit-and-integration`, `postgres-isolated-tests`, `qeeg-python-syntax`, `quality-gate-summary`) using Node `22`, Python `3.12`, and `postgres:16`.
- [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml): Builds and deploys the static `LandingPage` showcase to GitHub Pages using Node `20`, `VITE_BASE_PATH=/Ktrinh1203/`, and `VITE_STATIC_HOST=true`.

### Baseline Verification Snapshot (`74d2d6f`)
*Note: The figures below are historical/baseline results recorded prior to or at commit `74d2d6f` (see also [`IMPLEMENTATION_STATUS.md`](./verification_docs/project_control/IMPLEMENTATION_STATUS.md) for earlier `E2A.2` / `DEP-4C` / `DEP-4D` gate logs). Any subsequent code modifications require re-running the relevant test suites.*

- **Node-RED (`npm run nodered:test`):** `10/10` PASS
- **Server (`npm test -w server`):** `23/23` files / `259/259` PASS in local Phase 5D/5E pre-commit verification on isolated `pbl4_web_test` *(committed [`IMPLEMENTATION_STATUS.md`](./verification_docs/project_control/IMPLEMENTATION_STATUS.md) predates those runs and lists `17/17` / `134/134` at `E2A.2` plus `125/125` across `vitest.dep*.config.ts`: `dep1: 16`, `dep2b: 32`, `dep2c: 30`, `dep2d1: 20`, `dep3: 7`, `dep4c: 20`)*
- **Typecheck & Build (`server` & `client`):** PASS
- **Client Vitest (`npm test -w client`):** `12/12` PASS
- **Hardware (`npm run test:hardware`):** `24/24` (`test_v3_studio_and_bridge.py` fresh at `DEP-4C`) + `7` additional `hardware/tests/*.py` tests (`31/31` total with synthetic `NODERED_INGEST_SECRET` in local Phase 5D verification; mock/loopback only — `PHYSICAL_HIL = NOT PERFORMED`)
- **qEEG Python (`pytest qeeg_service/tests/test_qeeg_service.py`):** `22/22` PASS
- **Mobile (`mobile/`):** `0` automated tests
- **GitHub Actions:** `CI Quality Gates` and `Deploy Client to GitHub Pages` confirmed green by project owner at `4ed8cd6` prior to `74d2d6f` (check Actions UI for subsequent commits).

> **Mandatory Rule:** Every meaningful code change must be tested using the appropriate existing test commands before committing or claiming completion.

---

## 14. Deployment Direction

- **Current Readiness:** Verified only on local `127.0.0.1` loopback (`DEP-4D`) plus static GitHub Pages landing-page hosting (`VITE_STATIC_HOST=true`). Full-stack Docker images have **not** been built, started, or deployed (`DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`, `VPS_DEPLOYMENT = NOT PERFORMED`).
- **Prepared Static Blueprints:** [`docker-compose.yml`](./docker-compose.yml) (`6` services: `postgres`, `qeeg_service`, `server`, `node_red`, `client`, `proxy`; `3` networks; `proxy` exposes `:80`/`:443` only), [`Caddyfile`](./Caddyfile), `*/Dockerfile`, and [`.env.staging.example`](./.env.staging.example).
- **Required Future Production Components:** Target VPS/self-hosted host, PostgreSQL 16 with automated off-host encrypted backups & WAL/PITR, Express 5 API, Nginx/Caddy static frontend, Python qEEG service, isolated Node-RED gateway, future AI serving boundary, public domain + DNS + ACME HTTPS/TLS, externalized secret management, and centralized logging/monitoring/alerting.
- **Open Infrastructure Decision:** Final deployment platform (VPS / Docker / Raspberry Pi / dedicated GPU node) is **`To be confirmed`**.

---

## 15. Development Rules & Critical Constraints

### 10 Mandatory Engineering Rules
1. **Do Not Bypass `F-001` State-Store Guard:** [`server/src/modules/state-store/state-store.config.ts`](./server/src/modules/state-store/state-store.config.ts) enforces `STATE_STORE_BACKEND=json` by default and throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` if `STATE_STORE_BACKEND=postgres` is used with `NODE_ENV=production` (even when `STATE_STORE_POSTGRES_OPT_IN=true`). Do not bypass this guard without an authorized Phase 5D cutover.
2. **Database Migration Discipline:** Never hand-edit applied migration history or drop production/staging tables; validate schema changes with `npx prisma validate --schema=server/prisma/schema.prisma` and apply approved migrations via `npm run db:deploy -w server` (or `npx prisma migrate deploy --schema=server/prisma/schema.prisma`).
3. **Keep Node-RED Isolated:** Never add `node-red` to root `package.json` dependencies; install and run it strictly via [`node_red/scripts/run-isolated-nodered.mjs`](./node_red/scripts/run-isolated-nodered.mjs) with `httpAdminRoot: false` by default.
4. **Never Misrepresent Simulator Results as Physical Hardware:** Always distinguish synthetic simulator passes (`hardware_simulator.mjs`, `eeg_replay.mjs`) from `PHYSICAL_HIL` and `FIRMWARE_BUILD`.
5. **Respect Auth, CSRF & ABAC Boundaries:** Never weaken `loadSession`/`requireAuth`/`requireAdmin`, `x-csrf-token` validation, `assertVerifiedProfessional`, or `eeg-access.service.ts` consent checks.
6. **Fail Closed on Unsupported Modalities & Missing Secrets:** Preserve `UNSUPPORTED_MODALITY` rejections (`ECG`), `QEEG_INTERNAL_TOKEN` checks, and `env.ts` production secret checks.
7. **Never Commit Secrets or Runtime Artifacts:** Keep `.env`, `server/.env`, `.env.staging`, `node_red/.env.local`, `server/data/`, and `%LOCALAPPDATA%` logs untracked.
8. **Preserve Clinical & AI Disclaimers:** Never remove `EXPERIMENTAL_HEURISTIC_SCORE` / `UNVALIDATED_FOR_CLINICAL_TRIAGE` markers or thrombolysis safety locks.
9. **Test Before Claiming Done:** Run the relevant `typecheck`, `build`, `vitest`, `pytest`, and `nodered:test` suites after code edits.
10. **Keep Handover Docs Synchronized:** Update [`verification_docs/project_control/`](./verification_docs/project_control/) and `README.md` whenever endpoints, scripts, versions, or blockers change.

### AI Coding Agent Quick Checklist
- Verify `STATE_STORE_BACKEND` assumptions against [`state-store.config.ts`](./server/src/modules/state-store/state-store.config.ts).
- Check [`server/prisma/schema.prisma`](./server/prisma/schema.prisma) before referencing roles (`Role` only has `USER` and `ADMIN`).
- Never invent unimplemented features (`ECG`, real raster `OCR`, `GAP-01` `rotate-key`, `EegRawArtifact` uploads, or `S3_COMPATIBLE` storage).
- Re-run impacted tests after edits instead of citing baseline numbers as current proof.

---

## 16. Current Project Status

### Independent Status Matrix

| Dimension | Verdict | Details |
|---|---|---|
| **Implemented (Code on Disk)** | `26/27` domain features (`17` full, `9` partial, `1` not implemented) | Full web, API, qEEG, Node-RED, and static Docker/Caddy blueprints exist. |
| **Tested (Automated Suites)** | `Baseline PASS (74d2d6f)` / `Partial Coverage` | `server`, `client`, `nodered`, `qeeg_service`, and `hardware` suites passed at/before `74d2d6f`; `mobile/` has `0` tests; no ESLint script. |
| **Runtime Verified** | `Local Loopback + Simulator Only` | `DEP-4D` verified `127.0.0.1` multi-service stack with Playwright and simulators. |
| **Physically Verified** | `PHYSICAL_HIL = NOT PERFORMED` | `FIRMWARE_BUILD = DEFERRED` (missing Arduino libs; no benchtop ESP32/ADS1299 test). |
| **Deployed** | `Static Landing Only` | GitHub Pages serves `LandingPage`; `VPS_DEPLOYMENT = NOT PERFORMED`; `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`. |
| **Production Ready** | **`PRODUCTION_READINESS = NOT APPROVED`** | Blocked by `F-001`, untested Docker/Caddy runtime, missing off-host backup/PITR, uncalibrated AI heuristics, OCR stub, Linux PDF font defect, and `GAP-01`. |

### Open Decisions — To Be Confirmed by Project Owner
- **Final Hosting Platform & Domain/DNS:** Choice of VPS / Docker / Raspberry Pi / GPU host, public domain, DNS records, and ACME email (`To be confirmed`).
- **Backup RPO / RTO & Off-Host PITR:** Automated off-host encrypted backup target, WAL archiving schedule, and restore drill cadence (`To be confirmed`).
- **`F-001` PostgreSQL Cutover Timing:** Authorization to migrate `EegDataset` and `Community` off JSON and enable `STATE_STORE_BACKEND=postgres` (`To be confirmed`).
- **AI Model, Serving Stack & Hardware:** Future LLM/EEG model architectures, serving runtime, and GPU allocation (`To be confirmed`).
- **Product Upload Cap (`MAX_UPLOAD_MB`):** Alignment between Express upload limit (`8MB` default vs `20MB`) and Caddy `35MB` body limit (`To be confirmed`).
- **ECG Roadmap & Optional 94 MB N=1 Bundle:** Timeline for ECG implementation (`FEAT-ECG-01`) and availability/hosting of `hospital_grade_n1_3state_bundle.joblib` (`To be confirmed`).

---

## 17. Contribution & Git Workflow

- **Branching & Selective Staging:** Work on focused feature/fix branches; review `git status --short` and `git diff` carefully before staging specific files. **Never** run blind `git add .` or `git add -A` when untracked local artifacts, backup manifests, or runtime files exist in the working tree.
- **Zero Secrets & Clean Tree:** Never commit `.env`, `.env.staging`, `node_red/.env.local`, private keys, tokens, or local database dumps. Never force-push `main` or rewrite shared history.
- **Test Before Commit:** Run `npm run typecheck`, `npm run build`, `npm run nodered:test`, and the relevant `vitest` / `pytest` suites prior to opening a PR or committing.
- **Documentation Sync & PR Review:** Keep [`README.md`](./README.md) and [`verification_docs/project_control/`](./verification_docs/project_control/) aligned with any structural, API, schema, or operational change, and disclose any simulator/stub limitations in PR descriptions.
