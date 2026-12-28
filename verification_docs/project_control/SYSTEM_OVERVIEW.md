# NeuroLink V1.1 — System Overview (Project Owner Control Document)

**Document Role**: Master Entry Point & Plain-Language System Summary  
**Target Repository**: `D:\Antigravity\Neurolink_V1.1`  
**Git Baseline**: `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`  
**Deployment Status**: `FULL STACK = NOT DEPLOYED` *(GitHub Pages deploys static landing-page showcase ONLY)*  
**Production Readiness**: `PRODUCTION_READINESS = NOT APPROVED`  

> [!IMPORTANT]
> **Notice on Gate Verdicts**: Throughout Phase 5D (`DEP-1` through `DEP-5E`), several phase gates carry the verdict `APPROVED WITH RESTRICTIONS`. **`APPROVED WITH RESTRICTIONS` does NOT mean production-ready.** It means a bounded engineering milestone passed local/static checks while explicit runtime, Docker, VPS, database-cutover, backup, and physical hardware blockers remain open. **DEP-6 and cloud/Azure deployment have NOT been started.**

---

## 1. Executive Summary (Plain Language for the Project Owner)

### NeuroLink hiện đang có gì? (What Exists Today)
- **Full-Stack Web Platform (Software Built Locally)**: A React 19 web client, an Express 5 backend API, a PostgreSQL 16 relational database (42 models across 9 Prisma migrations), a Python 3.12 FastAPI qEEG signal-processing & stroke-triage service, and a Node-RED 5.0.12 IoT gateway for simulated/bridged ESP32-ADS1299 hardware streams.
- **27 Domain Capabilities Cataloged**: Covers user auth & profiles, General vs. Verified Professional dual-mode switching, communities & social feed, posts/comments/likes/reports, 1-to-1 real-time messaging, clinical consultations with credit escrow, professional credential dossier review, personal EEG vault & consent controls, 5-step qEEG workstation & cortical topomap, Research Hub, Data Bank Marketplace, Neural Training Database, Credit Wallet & VietQR sandbox top-up, Hardware Device telemetry/simulator, Admin console, SSE real-time notifications, global search, bilingual landing page, and a preserved Capacitor Android mobile workspace.
- **Staging Container Blueprints (Static Only)**: `Caddyfile`, `docker-compose.yml`, `Dockerfile`s, `.env.staging.example`, and VPS deployment/backup runbooks (`DEP-5B`..`DEP-5E`) are written and statically checked.

### Chạy được gì? (What Actually Runs Today)
- **Local Multi-Process Software Loopback (`DEP-4D`)**: Verified running on `127.0.0.1` (`2026-12-27`) using PostgreSQL 16.14 + Express + FastAPI qEEG + Node-RED 5.0.12 + Playwright Chrome across Desktop (`1440x900`), Tablet (`768x1024`), and Mobile (`375x812`) with synthetic simulators (`hardware_simulator.mjs`, `eeg_replay.mjs`).
- **Landing-Page Static Showcase**: Live on GitHub Pages via [`.github/workflows/deploy-pages.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml) (`VITE_STATIC_HOST=true`), where login/registration and backend APIs are intentionally disabled.

### Chưa chạy được gì? (What Does NOT Run or Is Incomplete)
- **Full-Stack Cloud/VPS Hosting**: Zero Docker images have been built, zero containers have been started, and no VPS, public domain, DNS, or HTTPS TLS certificate is provisioned.
- **Physical EEG Hardware & Firmware**: `PHYSICAL_HIL = NOT PERFORMED` and `FIRMWARE_BUILD = DEFERRED` (`DEP-4A` `arduino-cli` failed on missing libraries; `DEP-4B` does not exist).
- **ECG & Generative AI**: **ECG** is `NOT_IMPLEMENTED` (zero models, weights, endpoints, or UI). **LLM/Generative AI** does not exist. The **qEEG AI** runs a 3-class model (`stroke_3class_production_model.joblib`, 7,591 B) feeding an uncalibrated 5-class heuristic layer (`UNVALIDATED_FOR_CLINICAL_TRIAGE`); the optional 94 MB N=1 bundle is absent.
- **Credential OCR**: [`ocr.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/ocr.service.ts) is a UTF-8 text/regex **stub**—it cannot read scanned images (PNG/JPEG/WebP) and routes them to manual review.
- **Production PostgreSQL Cutover (`F-001`)**: `EegDataset` governance and `Communities` still default to JSON files (`STATE_STORE_BACKEND=json`), and [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) explicitly **blocks** `STATE_STORE_BACKEND=postgres` when `NODE_ENV=production`.
- **Linux Vietnamese PDF Font**: [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L75) checks `C:/Windows/Fonts/arial.ttf` and falls back to Helvetica on Linux, breaking Vietnamese diacritics in server-generated ReportLab PDFs.

### Cần làm gì trước buổi demo web? (Action Before Web Demo)
1. **Review & Commit Local Changes**: Cleanly review and commit the `159` uncommitted items (`33` modified, `126` untracked) before any VPS clone or demo tag.
2. **Re-run Full Backend Test Suite**: Re-run `npm test -w server` and `vitest.isolated.config.ts` (last run `2026-12-26` in `E2A.2`, now stale against `DEP-1`..`DEP-5E` edits).
3. **Choose Demo Hosting Mode**: Either provision a staging VPS with domain/TLS and execute Docker Compose validation, **or** run the verified local isolated loopback stack over HTTPS/localhost with clean demo seed accounts.
4. **Enforce Honest Demo Script**: Clearly disclose simulated EEG/device feeds, uncalibrated AI heuristics, sandbox VietQR top-ups, manual OCR review fallback, and unavailable ECG.

---

## 2. Repository Baseline & Dirty Working Tree Warning

| Metric | Observed Value | Operational Implication |
| :--- | :--- | :--- |
| **Active Branch & HEAD** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Last commit is PR #1 (`ci/phase5d-e2a-quality-gates`). |
| **`git status --short` Total** | `159` items (`33` `M`, `126` `??`) | **CRITICAL**: All `DEP-1`..`DEP-5E` infra/code/doc work lives ONLY on the local Windows disk, NOT in Git `HEAD`. |
| **Staged Index (`git diff --cached`)** | Empty | Zero changes are staged. |
| **Before VPS `git clone`** | Review, secret-scan, and commit approved files | Cloning `main` from GitHub right now would **omit** `Caddyfile`, `docker-compose.yml`, all `Dockerfile`s, `.env.staging.example`, and `DEP-1`..`DEP-4C` fixes! |

---

## 3. Technology Stack & Exact Versions

| Layer | Technology & Exact Version | Source Reference |
| :--- | :--- | :--- |
| **Monorepo / Workspaces** | `pbl4-web` `0.1.0` (`server`, `client`, `mobile`), `concurrently ^10.0.6`, `playwright ^1.64.1` | [`package.json`](file:///D:/Antigravity/Neurolink_V1.1/package.json) |
| **Backend API** | Express `^5.3.0`, TypeScript `~5.9`, `tsx ^4.23.15`, Zod `^3.25.76`, Helmet `^8.3.0`, Multer `^2.5.0`, `bcryptjs ^3.0.3`, `express-rate-limit ^8.7.1`, `cookie-parser ^1.4.7`, `cors ^2.8.6` | [`server/package.json`](file:///D:/Antigravity/Neurolink_V1.1/server/package.json) |
| **ORM & Database** | Prisma `^6.19.3` (`@prisma/client ^6.19.3`), PostgreSQL `16-bookworm` (Docker) / `embedded-postgres ^16.14.0-beta.17` (devDependency) | [`server/package.json`](file:///D:/Antigravity/Neurolink_V1.1/server/package.json), [`docker-compose.yml`](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L23) |
| **Web Frontend** | React `^19.3.1`, React DOM `^19.3.1`, React Router `^7.18.4`, TanStack Query `^5.104.5`, Vite `^8.3.5`, Tailwind CSS `^4.3.3` (`@tailwindcss/vite`), `lucide-react ^1.61.0` | [`client/package.json`](file:///D:/Antigravity/Neurolink_V1.1/client/package.json) |
| **qEEG / ML Service** | Python `3.12`, FastAPI `0.115.12`, Uvicorn `0.34.0`, Pydantic `2.10.6`, `python-multipart 0.0.20`, NumPy `2.2.4`, Pandas `2.2.3`, SciPy `1.15.2`, `scikit-learn 1.8.0`, `joblib 1.4.2`, ReportLab `4.3.1` | [`qeeg_service/.python-version`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.python-version), [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt) |
| **IoT Gateway** | Node-RED `5.0.12` (pinned in [`node_red/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L16)) | [`node_red/package.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/package.json), [`node_red/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L16) |
| **Reverse Proxy & Web Server** | Caddy `2.9-alpine`, Nginx `nginxinc/nginx-unprivileged:1.27-alpine` | [`docker-compose.yml`](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L277), [`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L23) |
| **Docker Build Base Images** | `node:22-bookworm-slim` (`server`, `client` build), `python:3.12-slim-bookworm` (`qeeg_service`), `node:22-alpine` (`node_red`) | [`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L4), [`qeeg_service/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L4), [`node_red/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L2) |
| **Testing Tools** | Vitest `^5.0.5`, Supertest `^7.3.1`, Playwright `^1.64.1`, `pytest` (hardware/qEEG) | [`server/package.json`](file:///D:/Antigravity/Neurolink_V1.1/server/package.json), [`package.json`](file:///D:/Antigravity/Neurolink_V1.1/package.json) |
| **Mobile App (Deferred)** | Capacitor `^8.6.2` (`@capacitor/android`, `@capacitor/cli`, `@capacitor/core`), `@capacitor-community/bluetooth-le ^8.4.0` — preserved in `mobile/`, excluded from Docker builds via [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L34) | [`mobile/package.json`](file:///D:/Antigravity/Neurolink_V1.1/mobile/package.json), [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L34) |

---

## 4. High-Level System Architecture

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
    'nodeSpacing': 45,
    'rankSpacing': 60
  }
}}%%
flowchart LR
  subgraph External["External Clients & Edge"]
    Browser["Web Browser (React 19 SPA)"]
    ESP32["ESP32 Hardware / Simulator (WS 197B / JSON)"]
  end

  subgraph ProxyTier["proxy_net (Bridge)"]
    Caddy["Caddy 2.9 Proxy (:80 / :443 TLS)"]
    Nginx["Nginx Unprivileged (:8080 Static SPA)"]
    Express["Express 5 API & WS (:4000)"]
  end

  subgraph InternalCompute["backend_net (Internal Only)"]
    NodeRED["Node-RED 5.0.12 Gateway (:1880)"]
    Qeeg["FastAPI qEEG Service (:8001)"]
  end

  subgraph DataTier["data_net (Internal) & Local Disk"]
    PG["PostgreSQL 16 (42 Models, 9 Migrations)"]
    JsonStore["JSON State Store (eeg_datasets.json, communities.json)"]
    LocalDisk["Local Volumes (uploads, verification_docs)"]
  end

  Browser -->|"HTTPS / SSE /api/realtime/stream"| Caddy
  ESP32 -->|"WSS /ws/hardware (x-device-key)"| Caddy
  Caddy -->|"/* (SPA CSP)"| Nginx
  Caddy -->|"/api/*, /ws/hardware (blocks /api/devices/ingest*)"| Express
  Express -->|"WS /ws/hardware & REST"| NodeRED
  NodeRED -->|"x-nodered-secret -> /api/devices/ingest/*"| Express
  Express -->|"X-Qeeg-Internal-Token"| Qeeg
  Express -->|"Prisma ORM"| PG
  Express -->|"STATE_STORE_BACKEND=json (F-001)"| JsonStore
  Express -->|"Local Filesystem"| LocalDisk
```

---

## 5. Quick At-a-Glance Status Summary

| Dimension | Exact Observed State |
| :--- | :--- |
| **Domain Features (27 Total)** | **`17` `IMPLEMENTED`** / **`9` `PARTIALLY_IMPLEMENTED`** / **`1` `NOT_IMPLEMENTED`** (`FEAT-ECG-01`) |
| **Database Schema** | `42` Prisma models, `33` enums, `9` migrations, `2` immutable PL/pgSQL triggers (`CreditTransaction`, `EegAccessAuditLog`) |
| **Active State-Store Mode** | `STATE_STORE_BACKEND=json` (`eeg_datasets.json`: 3 records, 4,976 B; `communities.json`: 6 records, 4,064 B) |
| **Production PG Blocker (`F-001`)** | [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) blocks `STATE_STORE_BACKEND=postgres` when `NODE_ENV=production` |
| **Latest Local Loopback E2E** | `DEP-4D` (`2026-12-27`) — `SOFTWARE_E2E = PASS`, `SIMULATOR = USED`, 4 Playwright screenshots across 3 viewports |
| **Backend PG Test Suite Staleness** | `npm test -w server` (`134/134`) & `vitest.isolated.config.ts` (`18/18`) last ran `2026-12-26` (`E2A.2`); now `23` `*.test.ts` files on disk |
| **Hardware & Firmware** | `PHYSICAL_HIL = NOT PERFORMED`; `FIRMWARE_BUILD = DEFERRED` (`DEP-4B` missing) |
| **Cloud / Docker Deployment** | `FULL STACK = NOT DEPLOYED`; `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`; GitHub Pages = static landing showcase ONLY |
| **Final Production Gate** | **`PRODUCTION_READINESS = NOT APPROVED`** |

---

## 6. Guide to the Other 5 Project Owner Control Documents

1. **[`FEATURE_CATALOG.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/project_control/FEATURE_CATALOG.md)**: Complete inventory of all **27** features with independent `Implementation`, `Test`, `Runtime`, and `Deployed` status columns, plus a dedicated section on stubs, partial implementations, and absent features.
2. **[`IMPLEMENTATION_STATUS.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/project_control/IMPLEMENTATION_STATUS.md)**: Evidence audit across all **7 testing/runtime buckets** (unit, integration, E2E, static, local runtime, physical HIL, cloud/VPS) and full reconciliation of all **35 phases** (`Phase 4` through `DEP-5E`).
3. **[`API_AND_SERVICE_MAP.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/project_control/API_AND_SERVICE_MAP.md)**: Complete Express mount table (24 protected routers + 8 pre-CSRF/non-API mounts), 13 FastAPI endpoints, 4 Node-RED tabs, Auth/CSRF/WS/service-token flows, Docker network boundaries, and full Stage 4 Database & Data Architecture.
4. **[`DEPLOYMENT_AND_OPERATIONS.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/project_control/DEPLOYMENT_AND_OPERATIONS.md)**: Honest breakdown of GitHub Pages landing-only vs. unbuilt VPS Docker stack, 53-variable environment/secrets matrix, operational readiness gaps, and links to `DEP-5E` runbooks.
5. **[`KNOWN_ISSUES_AND_ROADMAP.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/project_control/KNOWN_ISSUES_AND_ROADMAP.md)**: Severity-ranked risk registry and web-focused `P0` / `P1` / `P2` Demo Priority Roadmap with effort estimates and verification methods.
