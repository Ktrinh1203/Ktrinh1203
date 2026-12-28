# NeuroLink — Current System Architecture Audit

> **Audit Mode:** Strictly Read-Only (Zero code, dependency, schema, or database modifications performed)  
> **Audit Date:** 2026-12-25  
> **Audited Repository:** `D:\Antigravity\Neurolink_V1.1` *(Note: the IDE workspace `d:\Antigravity\PBL4_Web` holds an older partial snapshot lacking `mobile/`, `node_red/`, `qeeg_service/`, `hardware/`, and `.github/`; all evidence below pertains to the unified `Neurolink_V1.1` repository unless noted otherwise.)*  
> **Security Redaction Notice:** No secret values, passwords, tokens, API keys, webhook keys, personal emails/data, or raw IP addresses are included in this report.

---

## Status Legend

| Status | Definition |
| :--- | :--- |
| **READY** | Implementation verified with direct source evidence and suitable for its current scope. |
| **PARTIAL** | Implementation exists and operates, but has meaningful architectural, security, clinical, or operational limitations. |
| **MISSING** | No implementation found in the repository. |
| **NEEDS VERIFICATION** | Insufficient automated or runtime evidence to assert correctness (e.g., live hardware-in-the-loop). |

---

## A. Executive Summary

NeuroLink (`Neurolink_V1.1`) is a substantial, multi-runtime **full-stack prototype** built around an **Express 5 + TypeScript + Prisma 6 + PostgreSQL 16** modular monolith, two separate **React 19 + Vite 8 + Tailwind CSS v4** clients (`client/` desktop web and `mobile/` Capacitor Android app), a standalone **Python FastAPI qEEG service** (`qeeg_service/`), a **Node-RED v5 IoT gateway** (`node_red/`), and **ESP32 + TI ADS1299** Arduino firmware and Python bridge tools (`hardware/`).

Across its core social, session-auth, cryptographic credit ledger, VietQR payment, and 6-state credential verification workflows, the engineering quality is high—featuring opaque SHA-256 session cookies, CSRF `timingSafeEqual` verification, HMAC-chained immutable `CreditTransaction` records protected by a PostgreSQL trigger, magic-byte file checks, and solid Vitest integration tests (`server/tests/`).

However, **the current system is NOT yet ready for production public deployment or clinical/research-grade biomedical data governance**. The most significant architectural blockers are:

1. **Critical — Split Persistence & Non-Transactional Consent Governance:** Personal EEG datasets, patient-to-professional consent ACLs, and community memberships live in local flat JSON files (`server/storage/state/eeg_datasets.json`, `communities.json`) outside PostgreSQL, with `accessHistory` capped at 100 entries, honor-system `deidentifiedConfirmed` checkboxes (no automated PHI scrubber), and no IRB/ethics scope or expiration model.
2. **Critical — Missing Production Infrastructure, Backups & CI Test Gating:** Zero containerization (`Dockerfile`/`docker-compose`), reverse proxy (`Nginx`/`Caddy`), managed database, object storage (S3/R2), `pg_dump`/PITR backup scripts, or CI test workflows exist. GitHub Actions only builds a Debug Android APK (committing the binary to `main`) and a static GitHub Pages UI preview.
3. **High — Security & Authorization Gaps:** Unauthenticated `/api/qeeg/*` computation endpoints; overly broad authenticated reads/exports (`GET /api/neural-db/samples`, `GET /api/neural-db/export`, `GET /api/consultations` defaulting to `scope=all`); legacy `PATCH /api/admin/verifications/:id` bypassing `VerificationAuditLog`; wildcard dev tunnel origins (`*.trycloudflare.com`, `*.loca.lt`, `*.ngrok*`, `*.pinggy*`) trusted by CORS/CSRF even in `NODE_ENV=production`; un-rate-limited `/api/devices/ingest/*`; and cleartext HTTP LAN defaults in Capacitor Mobile.
4. **High — EEG Signal Integrity & Dual-Engine Divergence:** Raw uploaded CSVs are silently truncated at `350,000` characters on the client and discarded after in-memory processing (no raw EDF/BDF/FIF/CSV archive); 8-channel hardware streams drop `T3`/`T4` during 6-channel qEEG analysis; and the **Python FastAPI vs TypeScript fallback engines produce structurally incompatible 80-dimensional `featureVector80` vectors**, different filter orders, and different `wPLI` bands/pairs.
5. **High — Severe Frontend Monoliths & Zero Shared Package:** `QeegStudioPanel.tsx` (`4,868` lines) and `EegPage.tsx` (`4,995` lines) duplicate API clients, types, and UI logic with no shared `packages/` workspace and **zero React `ErrorBoundary` components**.

### High-Level Audit Scorecard

| Audit Domain | Overall Status | Highest Risk | Key Takeaway |
| :--- | :---: | :---: | :--- |
| Project Structure & Tech Stack | `PARTIAL` | `Medium` | Clean npm workspaces, but missing `qeeg_service/requirements.txt` and shared `packages/`. |
| Frontend (`client/`) | `PARTIAL` | `High` | Modern React 19/Vite 8 stack, but zero `ErrorBoundary` and `4,868`-line qEEG monolith. |
| Mobile (`mobile/`) | `PARTIAL` | `High` | Working BLE offline queue & Debug APK CI, but broken relative SSE path on native APK and cleartext HTTP default. |
| Backend (`server/`) | `PARTIAL` | `High` | Strong 2-tier modular routes/services (`21` modules), but single-process RAM/file state blocks scaling. |
| Database (`server/prisma/`) | `PARTIAL` | `High` | `35` models / `25` enums / `8` migrations, but raw SQL constraints/triggers invisible to `db push` and missing FK indexes. |
| Auth, Verification & Consent | `PARTIAL` | `Critical` | Strong session auth & 6-state credential review, but no ABAC, no MFA, and flat-JSON consent ACLs. |
| EEG Data & Processing Pipeline | `PARTIAL` | `High` | Rich prototype DSP/ML/hardware stack, but CSV-only, no raw archival, and Python↔TS `featureVector80` mismatch. |
| Infrastructure & Deployment | `MISSING` | `Critical` | Local Windows launchers & ephemeral tunnels only; zero Docker/TLS/proxy/IaC. |
| Security | `PARTIAL` | `High` | Strong foundations (CSRF, HMAC ledger, magic-bytes), undermined by tunnel CORS wildcards & IDOR gaps. |
| Storage, Backup & Monitoring | `MISSING` | `Critical` | Local disk only (`server/data/db`), zero backups/DR, zero structured logs/Sentry/metrics, shallow `/api/health`. |
| Testing & Quality | `PARTIAL` | `Critical` | Good server Vitest suite (`12` files), but zero CI tests, zero client/mobile unit tests, zero device/WS tests, zero ESLint/Prettier. |

---

## B. Existing System Architecture Diagram

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#334155', 'fontFamily': 'Inter, Arial, sans-serif' }, 'flowchart': { 'curve': 'basis', 'nodeSpacing': 36, 'rankSpacing': 52 }}}%%
graph LR
    classDef client fill:#ffffff,stroke:#111827,stroke-width:1.5px,color:#000000;
    classDef hw fill:#ffffff,stroke:#047857,stroke-width:1.6px,color:#000000;
    classDef core fill:#ffffff,stroke:#0f172a,stroke-width:2px,color:#000000;
    classDef store fill:#ffffff,stroke:#334155,stroke-width:1.5px,color:#000000;
    classDef warn fill:#ffffff,stroke:#b45309,stroke-width:1.6px,stroke-dasharray:5 3,color:#000000;

    subgraph Clients["Clients (Dual SPA)"]
        WEB["Web SPA (client/)<br/>React 19 · Vite :5173<br/>Same-origin /api proxy"]:::client
        MOB["Mobile / APK (mobile/)<br/>Capacitor 8 · Vite :5174<br/>BLE + IndexedDB Queue"]:::client
    end

    subgraph Edge["Hardware & IoT Layer"]
        ESP["ESP32 + TI ADS1299<br/>197B Binary · UART/WiFi/BLE<br/>hardware/firmware/"]:::hw
        NR["Node-RED v5 (:1880)<br/>4-Tab Visual Gateway<br/>node_red/flows.json"]:::hw
    end

    subgraph Gateway["Backend Monolith (server/ :4000)"]
        API["Express 5 Gateway<br/>21 Modules · Routes+Services<br/>Cookie Auth + CSRF + Limiters"]:::core
        WS["RFC 6455 WS (/ws/hardware)<br/>2,000-sample RAM Ring Buffer"]:::core
        SSE["SSE Bus (/api/realtime/stream)<br/>In-Memory Single-Process"]:::warn
        TSDSP["TS DSP Fallback Engine<br/>qeeg-dsp.engine.ts (2,273 L)"]:::warn
    end

    subgraph Compute["External / Optional Services"]
        PY["Python FastAPI qEEG (:8001)<br/>app.py · 3-Class ML + ReportLab<br/>Circuit Breaker 60s"]:::core
        VQR["img.vietqr.io<br/>External QR Image URL"]:::client
    end

    subgraph Storage["Local Persistence (Single Node)"]
        PG["PostgreSQL 16 (:5432)<br/>embedded-postgres · 35 Models<br/>server/data/db/ (~94 MB)"]:::store
        JSON["Flat JSON State Files<br/>eeg_datasets.json · communities.json<br/>server/storage/state/"]:::warn
        FS["Local Disk Files<br/>uploads/ · verification_docs/<br/>No Object Storage / Backup"]:::warn
    end

    WEB -->|"HTTP/Cookie/SSE"| API
    MOB -->|"CapacitorHttp LAN HTTP"| API
    MOB -.->|"Broken relative SSE on APK"| SSE
    ESP -->|"WS 197B + JSON"| NR
    ESP -->|"Direct WS 197B"| WS
    NR -->|"POST /api/devices/ingest/*"| API
    API -->|"HTTP Proxy (15s timeout)"| PY
    API -.->|"Fallback on outage"| TSDSP
    API -->|"Prisma ORM"| PG
    API -->|"Atomic renameSync"| JSON
    API -->|"fs read/write"| FS
    API -->|"EMVCo URL"| VQR
    WS --> SSE
    API --> SSE
```

*(Solid borders indicate primary active paths; dashed amber borders indicate single-node, fallback, or unhardened components.)*

---

## C. Technology Stack Inventory

### Workspace Layout (Filtered Top 2 Levels — `D:\Antigravity\Neurolink_V1.1`)
- **Root orchestration & metadata:** `package.json`, `package-lock.json`, `tsconfig.json` (references `./client` only), `DESIGN.md`, `PRODUCT.md`, `README.md`, `start_unified_server.py` (829 L), `start.bat` (107 L), `start_mobile.bat` (49 L), `share_public.bat` (19 L).
- **Workspaces (`package.json:6-10`):** `server/`, `client/`, `mobile/`. *(No shared `packages/` workspace.)*
- **Non-workspace subsystems:** `qeeg_service/`, `hardware/`, `node_red/`, `docs/`, `scripts/`, `releases/` (`NeuroLink-Mobile.apk`), `.github/workflows/`.
- **Untracked / transient root items:** `Paper/` (`??` in `git status`), `.pytest_cache/`, `__pycache__/`.

### Verified Versions & Dependencies

| Layer | Technology / Package | Declared Spec | Locked / Verified | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend & Mobile** | React / ReactDOM | `^19.3.1` | `19.3.1` | `client/package.json`, `mobile/package.json` |
| **Bundler** | Vite | `^8.3.5` | `8.3.5` | `client/package.json`, `mobile/package.json` |
| **Styling** | Tailwind CSS + `@tailwindcss/vite` | `^4.3.3` | `4.3.3` | `client/package.json`, `mobile/package.json` |
| **Language** | TypeScript | `~5.9` | `5.9.3` | `client/`, `mobile/`, `server/` |
| **Routing & State** | React Router / TanStack Query | `^7.18.4` / `^5.104.5` | `7.18.4` / `5.104.5` | `client/package.json`, `mobile/package.json` |
| **Icons** | Lucide React | `^1.61.0` | `1.61.0` | `client/package.json`, `mobile/package.json` |
| **Mobile Native** | Capacitor (`core`, `android`, `cli`) | `^8.6.2` | `8.6.2` | `mobile/package.json` |
| **Mobile BLE** | `@capacitor-community/bluetooth-le` | `^8.4.0` | `8.4.0` | `mobile/package.json` |
| **Backend API** | Express | `^5.3.0` | `5.3.0` | `server/package.json` |
| **ORM & DB** | Prisma / `@prisma/client` | `^6.19.3` | `6.19.3` | `server/package.json` |
| **Embedded DB** | `embedded-postgres` (`devDependency`) | `^16.14.0-beta.17` | PostgreSQL 16 | `server/package.json`, `server/data/db/` |
| **Validation & Sec.** | Zod / Helmet / `bcryptjs` / Multer | `^3.25.76` / `^8.3.0` / — / `^2.5.0` | `3.25.76` | `server/package.json`, `server/src/lib/crypto.ts` |
| **Testing** | Vitest / Playwright | `^5.0.5` / `^1.64.1` | `5.0.5` / `1.64.1` | `server/package.json`, root `package.json` |
| **qEEG ML/DSP** | FastAPI, Uvicorn, NumPy, Pandas, SciPy, scikit-learn, joblib, ReportLab | **UNPINNED** | Missing `requirements.txt` | `qeeg_service/app.py:25-39` |
| **Hardware Bridge** | `pyserial>=3.5`, `numpy>=1.24`, `scipy>=1.11`, `pytest>=8.0` | Pinned lower bounds | — | `hardware/requirements.txt` |
| **IoT Gateway** | Node-RED project `v0.0.1` | Core nodes only (no deps) | Global CLI expected | `node_red/package.json` |
| **Embedded Firmware** | Arduino C++ (ESP32-WROOM-32 + TI ADS1299) | No `platformio.ini` | `.ino` sketch (1,443 L) | `hardware/firmware/esp32_ads1299_bringup/` |

---

## D. Frontend Assessment (`client/` & `mobile/`)

### Component Assessment Matrix

| Component | Status | Risk | Evidence | Existing Behavior | Known Limitations | Dependencies |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- |
| **Web Routing & Guards (`client/`)** | `READY` | `Low` | `client/src/App.tsx`, `client/src/features/auth/guards.tsx`, `ModeContext.tsx` | 18 lazy-loaded routes + 1 redirect (`/clinical-workstation` → `/eeg-hub?view=workspace&fullscreen=1`). Enforces `RequireAuth`, `GuestOnly`, `RequireAdmin`, `RequireVerifiedProfessional`. `VITE_STATIC_HOST=true` disables auth for static GitHub Pages demo. | No `errorElement` or route-level error fallback. | React Router 7, `AuthContext` |
| **Web State & API Layer** | `READY` | `Low` | `client/src/main.tsx:11-21`, `client/src/api/client.ts`, `useRealtimeEvents.ts` | TanStack Query (`staleTime: 20s`, `gcTime: 120s`, `refetchOnWindowFocus: false`, skips 4xx retry). Relative `/api` calls with `credentials: 'include'` and in-memory `X-CSRF-Token`. SSE `/api/realtime/stream` invalidates queries and dispatches `neurolink:device-event`. | No `VITE_API_URL` env support (requires same-origin proxy in prod). Hardcoded `http://127.0.0.1:1880` Node-RED link in `HardwareDevicePanel.tsx:594,898`. | Express `/api`, Vite dev proxy |
| **Web Error Boundaries** | `MISSING` | `High` | Grep across `client/src/` & `mobile/src/` | Zero React `ErrorBoundary` (`componentDidCatch` / `getDerivedStateFromError`) implementations exist. | Uncaught render exceptions in SVG/canvas EEG panels crash the entire SPA tree. | React 19 |
| **Web Monolithic Feature Panels** | `PARTIAL` | `Medium` | `QeegStudioPanel.tsx` (4,868 L), `HardwareDevicePanel.tsx` (1,945 L), `RewardsPage.tsx` (1,825 L), `AdminPage.tsx` (1,787 L), `ConsultationsPage.tsx` (1,457+ L), `EEGHubPage.tsx` (1,087 L) | Complete feature UIs, including 5-tab clinical qEEG workstation, layperson `PatientEegSummaryView`, VietQR 3-min countdown modal, and 5-tab admin panel. | Oversized single-file components hinder maintainability, testing, and code review. Contains `FALLBACK_CASES`, `FALLBACK_RECORDINGS`, `FALLBACK_PACKAGES`, `FALLBACK_COMMUNITIES`, client-side demo stream generator, and `localStorage`-only draft physician notes (`neurolink_eeg_review_<caseId>`). | `endpoints.ts`, Tailwind v4 |
| **Web i18n & Design System** | `PARTIAL` | `Low` | `client/src/index.css`, `ui/index.tsx`, `LandingPage.tsx`, `landingContent.ts` | Dual-mode CSS tokens (`general`/`professional`), `:focus-visible`, `prefers-reduced-motion`, ARIA alerts. Landing page supports `vi`/`en`. | App interior is hardcoded Vietnamese with no i18n framework. | Tailwind CSS v4 |
| **Mobile App & Capacitor (`mobile/`)** | `PARTIAL` | `High` | `mobile/src/App.tsx`, `capacitor.config.ts`, `mobile/src/api/client.ts`, `LoginPage.tsx` | 12 pages, draggable pill dock (`MobileShell.tsx`), 5-tab physician qEEG (`EegPage.tsx`, 4,995 L), layperson summary, QR 3-min wallet, `nl_session_hint` cold-start guard, and `ADMIN` wallet hiding. Android SDK `24–36` (`vn.neurolink.eeg`, `v1.0`). | Defaults native API URL to hardcoded private LAN IPv4 (`<redacted-private-lan-ipv4>:4000`) over cleartext HTTP (`androidScheme: 'http'`, `cleartext: true`, `allowMixedContent: true`, `usesCleartextTraffic=true`). `QUICK_ACCOUNTS` embeds a demo credential in the client bundle (`LoginPage.tsx:9-13`). Missing Admin, Settings/Verification, Contributions, NeuralDB, DataBank, and NotFound views. | Capacitor 8, `CapacitorHttp` |
| **Mobile Native Cross-Origin Bugs** | `PARTIAL` | `High` | `mobile/src/hooks/useRealtimeEvents.ts:22`, `mobile/src/api/endpoints.ts:510`, `MobileShell.tsx:442-445` | Works via Vite proxy on `:5174` during browser dev. | `new EventSource('/api/realtime/stream')` and `neuralDbApi.exportUrl` use **relative paths**, bypassing `getServerBaseUrl()` — SSE realtime and CSV/JSONL export break inside native Android WebView (`http://localhost`). `desktopWebUrl` also points to `localhost:5173` on APK. | Capacitor WebView origin |
| **Mobile BLE & Offline Field Queue** | `READY` *(HW verify needed)* | `Medium` | `mobile/src/lib/bleProtocol.ts`, `offlineSyncQueue.ts`, `useBleFieldSync.ts`, `AndroidManifest.xml` | Capacitor BLE + Web Bluetooth GATT decoder, IndexedDB (`neurolink_ble_field_v1`) with `localStorage` fallback queue, Wi-Fi auto-flush. Includes `simulateOutdoorBleCapture` simulator. | Requires live verification on physical Android hardware + ADS1299 board. | `@capacitor-community/bluetooth-le` |
| **Mobile PWA & Code Sharing** | `PARTIAL` | `Medium` | `mobile/public/manifest.webmanifest`, `client/src/api/*` vs `mobile/src/api/*` | Installable manifest metadata present. | **No Service Worker** for offline app-shell caching. Zero shared `packages/` workspace — API types (`1,055` vs `960` L), endpoints (`738` vs `867` L), contexts, and ~4,900-line EEG panels are duplicated and drifting. | npm workspaces |

---

## E. Backend Assessment (`server/` & `qeeg_service/`)

### Architectural Pattern
- **2-Tier Modular Monolith (`Routes → Services → Prisma`):** Zero `*controller*` files exist and **zero** route files (`*.routes.ts`) import `prisma` directly. Input validation runs through Zod schemas (`*.schemas.ts`), domain rules reside in `*.service.ts` (largest: `devices.service.ts` 1,228 L, `payments.service.ts` 1,119 L).
- **Mount Order (`server/src/app.ts:92-144`):**
  1. Static `/uploads` (`express.static`, unauthenticated, pre-limiter) & `GET /clinical-workstation` (serves `qeeg_service/static/index.html` with custom CSP).
  2. `/api/devices/ingest` (**pre-`globalLimiter`, pre-`loadSession`, pre-`csrfProtection`**).
  3. `globalLimiter` → `GET /api/health` → `/api/payments/webhook` (pre-`loadSession`, pre-`csrfProtection`).
  4. `/api/*` protected by `loadSession` + `csrfProtection` across all 21 module routers.

### Inventory of All 21 Backend Modules (`server/src/modules/`)

| # | Module & Mount | Files (Main L) | Persistence | Status | Risk | Key Behavior & Limitations |
| :-: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `auth` (`/api/auth`) | routes (58), schemas (37), service (136) | PostgreSQL | `READY` | `Low` | Register (250 `PROMO` credits + HMAC ledger), login (dummy bcrypt timing protection), logout, `/me`, change-password. No MFA, email verify, reset password, or SSO. |
| 2 | `users` (`/api/users`) | routes (113), service (67), professional (141), experience (198) | PostgreSQL | `READY` | `Low` | Follow graph, profile/avatar/cover, professional profile CRUD. Logical role resolved via title/specialty regex heuristics. |
| 3 | `posts` (`/api/posts`) | routes (128), service (224), interactions (236) | PostgreSQL + disk | `READY` | `Low` | Feed, post CRUD (≤4 images), likes, comments. Deleting a post leaves orphaned image files on disk. |
| 4 | `search` (`/api/search`) | routes (19), service (120) | PostgreSQL | `PARTIAL` | `Medium` | Case-insensitive `contains` (`ILIKE`) across users/professionals/posts; full-table scan without GIN trigram indexes. |
| 5 | `notifications` (`/api/notifications`) | routes (28), service (70) | PostgreSQL | `READY` | `Low` | Deduplicated notifications (`dedupeKey`), mark read / read-all. |
| 6 | `messages` (`/api/conversations`) | routes (60), service (295) | PostgreSQL + SSE | `READY` | `Low` | 1-to-1 DMs (`directKey`), cursor pagination, participant checks. Single-process SSE fan-out only. |
| 7 | `moderation` (`/api/reports`, `/api/admin`) | routes (48), service (107) | PostgreSQL | `READY` | `Low` | User reporting + admin resolution. Includes **legacy `PATCH /api/admin/verifications/:id` bypassing `VerificationAuditLog`**. |
| 8 | `verification` (`/api/verifications`, `/api/admin/verifications`) | routes (127), service (439), ocr (310) | PostgreSQL + private disk | `PARTIAL` | `Medium` | 6-state credential review, SHA-256 integrity, Anti-Self-Approval, `VerificationAuditLog`. **Heuristic regex OCR only** (no Tesseract/cloud OCR for raster scans); `x-simulate-ocr-failure` header active in prod. |
| 9 | `contributions` (`/api/contributions`, `/api/admin/rewards/contributions`) | routes (104), service (449) | PostgreSQL | `READY` | `Low` | Verified-pro submission, peer review state machine, anti-self-review, idempotent HMAC credit reward. |
| 10 | `rewards` (`/api/rewards`, `/api/admin/rewards`) | routes (45+74), service (590), ledger.crypto (446) | PostgreSQL | `READY` | `Low` | Multi-bucket wallet (`promo→purchased→earned`), `FOR UPDATE` row locks, HMAC-SHA256 hash chain (`prevHash`/`txHash`/`headHash`), integrity verifier. |
| 11 | `payments` (`/api/payments`, `/api/payments/webhook`) | routes (119), service (1,119), vietqr (116) | PostgreSQL | `READY` | `Medium` | 180s QR TTL (`PAYMENT_ORDER_TTL_SECONDS`), deterministic lock order for P2P, promo credit anti-Sybil block, payout escrow, HMAC bank webhook. Hardcoded `TOPUP_PACKAGES`; external `img.vietqr.io`. |
| 12 | `realtime` (`/api/realtime`) | bus (169), routes (45) | **In-Memory RAM** | `PARTIAL` | `High` | SSE stream (`MAX_CONCURRENT_STREAMS_PER_USER=5`, 20s heartbeat) + `/security-status`. Single-process `Map` blocks horizontal scaling; drops events on disconnect. |
| 13 | `communities` (`/api/communities`) | routes (47), service (341) | **Flat JSON (`communities.json`)** | `PARTIAL` | `High` | 6 hardcoded default boards with static counts (`baseMembersCount`); join/leave only (no board discussion CRUD). Non-DB persistence. |
| 14 | `eeg` (`/api/eeg-datasets`) | routes (99), service (535) | **Flat JSON (`eeg_datasets.json`)** | `PARTIAL` | `High` | Personal dataset metadata, consent grant/revoke, `accessHistory` capped at 100 entries. 3 seed records (`rec-01..03`) use non-UUID IDs matched via username fallback. No raw EEG file storage. |
| 15 | `databank` (`/api/databank`) | routes (40), service (254) | PostgreSQL | `READY` | `Medium` | Marketplace with atomic purchase + 100% author royalty (`payloadCsv` redacted if unpurchased). Stores inline `payloadCsvJson` (`@db.Text`); unvalidated soft `datasetId` with no patient consent check. |
| 16 | `neural-db` (`/api/neural-db`) | routes (56), service (423) | PostgreSQL | `READY` | `Medium` | 5-label training samples, 24h dedupe, verified-pro labeling, CSV/JSONL export. `list` caps at `100` (no cursor); `export` loads all rows into RAM; **`list`/`stats`/`export` lack verified-pro gating**. |
| 17 | `consultations` (`/api/consultations`) | routes (57), service (464) | PostgreSQL | `PARTIAL` | `Medium` | Bounty escrow → claim → reply → accept payout; hardcoded urgent keyword regex + biomarker rules. `CANCELLED` enum exists with **no cancel/refund API**; `GET /` defaults to `scope=all` for any user. |
| 18 | `self-service` (`/api/self-service`) | routes (48), service (94) | PostgreSQL | `READY` | `Low` | Personal `HealthCheckIn` & `WorkingPlanBlock` CRUD. Soft `neuralSampleId` checked only in app layer. |
| 19 | `community-insights` (`/api/community-insights`) | routes (9), service (106) | PostgreSQL | `READY` | `Low` | Public `/spotlight` aggregation; loads all verified users into JS memory with hardcoded weights. |
| 20 | `qeeg` (`/api/qeeg`) | routes (420), dsp engine (2,273) | Proxy `:8001` + TS RAM | `PARTIAL` | `High` | Semaphore (`4` jobs, queue `12`), 15s timeout, 60s circuit breaker, TS DSP fallback. `/analyze-case`, `/analyze-csv`, `/export-pdf-summary` have **no `requireAuth`**; `/save-to-platform` splits writes across JSON + Postgres non-transactionally. |
| 21 | `devices` (`/api/devices`, `/ingest`, `/ws/hardware`) | routes (206), service (1,228), hardware.ws (550) | PostgreSQL + **RAM Ring Buffer** | `PARTIAL` | `Medium` | RFC 6455 WS 197B binary decoder, `2,000`-sample ring buffer, telemetry pruning (`500`/device), HTTP command relay fallback to Node-RED `:1880`. Single-process WS map; non-prod unauthenticated fallback; `/ingest/*` bypasses `globalLimiter`. |

### Middleware (`server/src/middleware/`), Libs (`server/src/lib/`) & `qeeg_service/`
- **Middleware (6 files):** `auth.ts` (79 L, DB lookup per request, no Redis cache), `csrf.ts` (93 L, wildcard tunnel origins active in prod), `errorHandler.ts` (60 L, missing `P2003`/`P2034` mappings), `rateLimit.ts` (32 L, in-memory only: 600/m global, 60/m write, 15/m financial, 20/15m auth), `upload.ts` (69 L, writes disk before magic-byte guard), `uploadVerification.ts` (129 L, memory buffer + UUID disk write + SHA-256).
- **Libs (4 files):** `crypto.ts` (20 L, bcrypt + randomToken + sha256), `errors.ts` (24 L), `fileSecurity.ts` (305 L, magic-bytes + head/tail polyglot scan + JPEG APP1/COM stripping only), `prisma.ts` (6 L).
- **Standalone qEEG Service (`qeeg_service/`):** FastAPI `app.py` (2,590 L) + 4 pipeline modules (`hospital_grade_n1_pipeline.py` 2,921 L, `domain_adaptation_calibrator.py` 805 L, `domain_adapted_hierarchical_bundle.py` 515 L, `montage_normalizer.py` 479 L) + `static/index.html` (2,238 L). **Status: `PARTIAL` | Risk: `High`** — missing `requirements.txt`, permissive `CORSMiddleware allow_origins=["*"]`, hardcoded Windows font path (`C:/Windows/Fonts/arial*.ttf`), and hardcoded external fallback model path (`D:\PRJ_Personal\...`).

---

## F. Database and Data Model Assessment (`server/prisma/`)

- **Status:** `PARTIAL` | **Risk Level:** `High`
- **Evidence:** `server/prisma/schema.prisma` (1,025 L), `server/prisma/migrations/` (8 folders), `server/prisma/seed.ts` (2,002 L), `server/scripts/pg-daemon.ts` (91 L).

### Schema Inventory: **35 Models** & **25 Enums**
- **Accounts & Auth (2):** `User`, `Session`
- **Professional Verification (4):** `ProfessionalProfile`, `VerificationRequest`, `VerificationDocument`, `VerificationAuditLog`
- **Social Content & Graph (5):** `Post`, `PostMedia`, `Comment`, `PostLike`, `Follow`
- **Direct Messaging (3):** `Conversation`, `ConversationParticipant`, `Message`
- **Notifications & Moderation (2):** `Notification`, `Report`
- **Contributions, Rewards & FinTech (8):** `Contribution`, `ContributionReview`, `CreditWallet`, `CreditTransaction`, `PaymentOrder`, `PayoutRequest`, `RewardCatalog`, `RewardRedemption`
- **qEEG Neural DB & Startup Pillars (7):** `NeuralTrainingSample`, `DataBankListing`, `DataBankPurchase`, `ConsultationTicket`, `ConsultationReply`, `HealthCheckIn`, `WorkingPlanBlock`
- **Hardware IoT (4):** `HardwareDevice`, `DeviceTelemetryLog`, `DeviceAlert`, `DeviceRecordingSession`

### Key Data Integrity, Indexing & Drift Findings
1. **Raw SQL Drift Risk (`High`):** `5` PostgreSQL `CHECK` constraints (`follow_no_self_follow`, `user_username_format`, `credit_wallet_non_negative_buckets`, `payment_order_positive_amounts`, `payout_request_positive_amounts`) and `1` PL/pgSQL immutability trigger (`trg_immutable_credit_transaction` blocking `DELETE`/`UPDATE` on `CreditTransaction`) exist **only inside raw SQL migrations** (`20261024121944`, `20261118100000`). Running `prisma db push` silently drops all financial & username DB guards.
2. **Domain Data Missing from PostgreSQL (`Critical/High`):** Zero relational tables for `Community`, `CommunityMember`, `EegDataset`, `RecordingFile` (raw EDF/CSV object pointer), `DataAccessGrant`/`ConsentRecord`, `DatasetVersion`, `Institution`/`Organization`, or platform-wide `AuditEvent`.
3. **Soft String References / Missing FKs (`Medium`):** `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, and `ConsultationTicket.datasetId` point softly to JSON IDs; `ConsultationTicket.acceptedReplyId` and `HealthCheckIn.neuralSampleId` lack DB foreign keys; `CreditTransaction.referenceId` is polymorphic.
4. **Cascade-Delete Audit Loss Risk (`Medium`):** `VerificationAuditLog.actor` and `ContributionReview.reviewer` use `onDelete: Cascade` (deleting a reviewer wipes audit/review history; other reviewer relations properly use `SetNull`).
5. **Missing `@@index` on FKs / Filters (`Medium`):** Unindexed columns include `VerificationRequest.reviewerId`, `VerificationAuditLog.actorId`, `Contribution.currentReviewerId`, `CreditTransaction.{actorId,contributionId,redemptionId,referenceId}`, `PayoutRequest.reviewedById`, `RewardRedemption.{rewardId,reviewerId}`, `Report.{targetUserId,postId,commentId,resolvedById}`, `NeuralTrainingSample.{verifiedById,datasetId}`, `ConsultationTicket.{neuralSampleId,acceptedReplyId,datasetId}`, `HealthCheckIn.neuralSampleId`, and `ProfessionalProfile.verifiedById`. `CreditWallet.userId` has a redundant `@@index` alongside `@unique`.
6. **Field Types & Inline Blobs (`Medium`):** Monetary/credit fields cleanly use integer `Int` (`scoreOverall` uses `Decimal(3,2)`). Timestamps use `TIMESTAMP(3)` without explicit timezone (`TIMESTAMPTZ`). JSON payloads inconsistently use `Json?` vs `@db.Text`; `DataBankListing.payloadCsvJson` and `NeuralTrainingSample.waveformPreviewJson` store multi-KB payloads inline; **no `pgvector` support** for 80-dim embeddings.
7. **Embedded PostgreSQL Lifecycle (`High`):** `server/scripts/pg-daemon.ts` relies on `embedded-postgres` listed under `devDependencies` (breaks under `npm install --omit=dev`), binds port `5432` with hardcoded dev credentials, and stores the cluster on single-node disk at `server/data/db/`.
8. **Migrations History:** 8 sequential PostgreSQL migrations (`20261024121859_init` through `20261119000000_hardware_devices_and_telemetry`); `seed.ts` (2,002 L) hashes 7 demo accounts with bcrypt cost `10` (vs default `12` in `lib/crypto.ts`) and uses `TRUNCATE ... CASCADE` to bypass the ledger trigger.

---

## G. Authentication, Authorization and Security Assessment

### Control-by-Control Summary

| Control Area | Status | Risk | Evidence | Key Findings & Limitations |
| :--- | :---: | :---: | :--- | :--- |
| **Session Auth & Password Hashing** | `PARTIAL` | `Medium` | `lib/crypto.ts`, `middleware/auth.ts`, `auth.routes.ts`, `auth.service.ts` | Opaque 32B `pbl4_sid` cookie (`httpOnly`, `sameSite: 'lax'`, `secure: isProduction`), SHA-256 `Session.tokenHash`, per-session `csrfToken`, bcrypt (default 12), dummy-hash timing equalization, fixed 7-day TTL, hourly expired cleanup, revokes old session on login and sibling sessions on password change. **Missing:** MFA/2FA, email verification, forgot-password/reset, OAuth/SSO, per-account lockout. |
| **RBAC / ABAC** | `PARTIAL` | `High` | `schema.prisma:18-39`, `contributions.service.ts:41-58`, `experience.resolver.ts` | Only `Role` (`USER`/`ADMIN`) + binary `assertVerifiedProfessional()` gate. Backend does **not** differentiate `DOCTOR` vs `HEALTHCARE_WORKER` vs `RESEARCHER` vs `RESEARCH_STUDENT` (e.g., a verified researcher can claim stroke triage consultations; a tech can verify ML ground truth). Zero institutional/multi-tenant roles. |
| **Credential Verification Workflow** | `READY` *(core)* / `PARTIAL` *(OCR)* | `Medium` | `verification.routes.ts`, `verification.service.ts`, `ocr.service.ts`, `moderation.routes.ts:42-47` | Deterministic 6-state lifecycle, Anti-Self-Approval, private UUID storage with live SHA-256 tamper check, `nosniff` + `no-store` + sandbox CSP, `VerificationAuditLog`. **Flaws:** heuristic regex OCR only; `x-simulate-ocr-failure` header active in prod; legacy `PATCH /api/admin/verifications/:id` updates status without `VerificationAuditLog`. |
| **Consent & Data Governance** | `PARTIAL` | `Critical` | `eeg-access.service.ts`, `neural-db.schemas.ts:48-50`, `databank.service.ts:115-138` | Basic ACL grant/revoke (`consentedProfessionals`) in JSON file + honor-system `deidentifiedConfirmed` boolean. **Critical gaps:** JSON store (non-ACID), `accessHistory` capped at 100 entries (silent audit loss), username-based fallback matching on seed IDs, no automated PHI scrubber, `DataBankListing` never verifies patient resale consent, no consent expiry/scopes/IRB tracking/GDPR erasure workflow. |
| **Secrets Management** | `PARTIAL` | `High` | `env.ts:10-12,57-73`, `pg-daemon.ts`, `node_red/settings.js` | `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and `NODERED_INGEST_SECRET` throw in Express if left default in `NODE_ENV=production`. **Gaps:** `node_red/settings.js` and `pg-daemon.ts` have unguarded hardcoded dev defaults; no KMS/Vault/Secrets Manager; `PAYMENT_ORDER_TTL_SECONDS` bypasses `env.ts` Zod schema; `server/.env.example` omits 12 of 21 env vars. |
| **CORS, CSRF & CSP** | `PARTIAL` | `High` | `csrf.ts:46-59`, `app.ts:41-49,69-89`, `node_red/settings.js:27-30`, `qeeg_service/app.py:228-234` | CSRF checks Origin + `timingSafeEqual` `x-csrf-token`; Helmet enabled globally. **High-Risk Bug:** `csrf.ts:isAllowedOrigin()` does **NOT** check `NODE_ENV`, so `*.trycloudflare.com`, `*.loca.lt`, `*.ngrok*`, `*.pinggy*` pass `cors({ credentials: true })` even in production! Sub-services (`:1880`, `:8001`) allow `origin: '*'`. CSP only covers `/clinical-workstation` (and allows `'unsafe-inline'`/`'unsafe-eval'` + external CDNs). |
| **Pre-Limiter & Webhook/WS Security** | `PARTIAL` | `Medium` | `app.ts:104-116`, `devices.routes.ts`, `hardware.ws.ts:199-257,325`, `payments.service.ts:331-362` | No `GET /api/devices/ingest` exists (POST only, `x-nodered-secret` or SHA-256 `x-device-key`). Webhook verifies HMAC-SHA256 via `timingSafeEqual` + idempotent `PAID`/`providerTxId`. **Gaps:** `/api/devices/ingest/*` bypasses `globalLimiter`; bank webhook lacks timestamp replay window and accepts re-serialized `JSON.stringify(body)` fallback; `hardware.ws.ts` trusts `x-forwarded-for` unconditionally with no WS upgrade/frame rate limiter. |
| **IDOR & Access Control** | `PARTIAL` | `High` | `neural-db.routes.ts:16-56`, `consultations.routes.ts:16-21`, `qeeg.routes.ts:248-379` | Good ownership checks on `posts`, `messages`, `payments`, `devices`, `self-service`. **3 Exposure Gaps:** (1) `GET /api/neural-db/{samples,stats,export}` require only `requireAuth` (any unverified user can bulk-export CSV/JSONL); (2) `GET /api/consultations` defaults to `scope=all` (any user can read patients' triage tickets); (3) `/api/qeeg/{cases,analyze-case,analyze-csv,export-pdf-summary}` require **no auth**. |
| **Audit Logging** | `PARTIAL` | `High` | `VerificationAuditLog`, `CreditTransaction` | Strong immutable verification audit & HMAC-chained financial ledger. **Missing:** Auth events (login/fail/logout/password change), moderation actions, admin reward/wallet adjustments, payment webhook events, `neural-db/export` downloads, and device command/delete logs. |
| **File Upload & Static Security** | `PARTIAL` | `Medium` | `app.ts:93`, `upload.ts`, `uploadVerification.ts`, `fileSecurity.ts` | Magic-bytes, head/tail polyglot scan, JPEG APP1/COM strip, private UUID `verification_docs/`. **Gaps:** `/uploads` is public & pre-limiter; `upload.ts` writes disk before magic-byte validation; PNG/WebP metadata not stripped; verification PDFs only verify 4-byte `%PDF` prefix without JS/embedded-action sanitization. |
| **Frontend XSS & Token Storage** | `READY` | `Low` | `client/src/`, `mobile/src/` | Zero `dangerouslySetInnerHTML` or `.innerHTML =`; printable HTML reports escape fields via `escapeHtml()`; session cookies `httpOnly`, CSRF in memory only. Cleartext `http://` LAN default in Capacitor remains a transport risk. |

---

## H. EEG Data and Processing Pipeline Assessment

- **Overall Status:** `PARTIAL` | **Risk Level:** `High`

### End-to-End Trace & Evidence

| Pipeline Stage | Status | Risk | Evidence | Behavior & Critical Gaps |
| :--- | :---: | :---: | :--- | :--- |
| **1. CSV Upload & Format Support** | `PARTIAL` | `High` | `QeegStudioPanel.tsx:2362-2379`, `EegPage.tsx:2685-2691`, `qeeg.routes.ts:202-208,307-328` | **CSV/TXT only** — zero support for `.edf`, `.bdf`, `.fif`, `.mat`, or `.xdf` (`pyedflib`/`mne` absent). Web & Mobile **silently `.slice(0, 350_000)`** chars client-side before POSTing JSON (`2mb` body limit); Python truncates at `30s` (`sfreq * 30`), TS at `15,000` rows. |
| **2. Hardware Binary/HTTP/BLE Ingest** | `READY` *(proto)* / `PARTIAL` *(prod)* | `Medium` | `hardware.ws.ts`, `devices.service.ts`, `bleProtocol.ts`, `node_red/flows.json` | Decodes 197B ESP32 ADS1299 frames (`[0xA5,0xC2,0x11,0xD3]` + 48×float32 LE + `[0x5A]`) over WS `:4000/ws/hardware` or Node-RED `:1880/ws/hardware`, plus 250 SPS BLE GATT (`4f9a0001..0004`). HTTP ingest (`/telemetry`, `/samples`, `/alert`, `/epoch`) lacks `globalLimiter`; non-prod unauthenticated fallback targets `NL-HOLTER-01`. |
| **3. Metadata, Montage & Signal Quality Gate** | `PARTIAL` | `High` | `app.py:375-430,569-724`, `qeeg-dsp.engine.ts:222-345,464-511` | Dynamic sampling rate detection (`CSV_TIMESTAMP` → param → `500 Hz` fallback). Canonical 6-ch slots `F3,F4,C3,C4,O1,O2` (**drops `T3`/`T4`** from 8-ch hardware streams); `physicalReference` always `null`; `impedanceKOhm` always `null` (binary `loff_p` only). Real signal-quality gate suppresses AI output (`aiSuppressedByQuality`) on poor segments (`<4` ch, `<2.0s`, or `≥2` dropout/saturated ch). Synthetic/demo cases carry explicit disclaimers (`isCalibratedProbability: false`). |
| **4. Raw EEG Persistence & Archival** | `PARTIAL` | `High` | `qeeg.routes.ts:381-420`, `eeg-access.service.ts`, `devices.service.ts:322-326,535`, `neural-db.schemas.ts` | **Raw uploaded CSVs are discarded after RAM analysis.** Only truncated previews persist: `NeuralTrainingSample.waveformPreviewJson` (`1,000`–`2,000` pts; schema cap inconsistency between `qeeg.routes.ts` 2,000 vs `neural-db.schemas.ts` 1,000), `DeviceRecordingSession.csvSummary` (`≤120` rows / `16 KB`), `hardware.ws.ts` RAM ring buffer (`2,000` samples), and metadata-only `eeg_datasets.json`. Prevents future signal replay or re-filtering. |
| **5. Python qEEG ML vs TS Fallback Engine** | `PARTIAL` | `High` | `qeeg_service/app.py:742-755,1352-1396,1524-1672`, `qeeg-dsp.engine.ts:659,1508-1640`, `hospital_grade_n1_benchmark_results.json` | Circuit breaker (15s timeout, 60s cooldown, semaphore `4`/queue `12`). **5 verified algorithmic divergences between Python and TS fallback:** (1) 4th-order Butterworth (`0.45*fs`) vs 2nd-order Biquad (`0.42*fs`); (2) `wPLI` band `1–13 Hz` (7 pairs) vs `1–30 Hz` (5 pairs); (3) **incompatible `featureVector80` layouts** (Python includes `spectral_entropy`, pairwise `wPLI`, `ap_alpha_grad`; TS includes `pri`, Hjorth `activity`, no pairwise `wPLI`); (4) Perrin 1989 spline vs Gaussian topomap & CUSUM `3.5` vs `3.2`; (5) hierarchical 3-class joblib ML + heuristics vs pure heuristics. Model benchmark shows 5-fold CV `0.793` dropping to LODO `0.451–0.486` (`0.0` class-1 recall on TUH corpus). |
| **6. PDF Report Export** | `PARTIAL` | `Medium` | `qeeg.routes.ts:330-379`, `app.py:69-74`, `QeegStudioPanel.tsx:952-1150` | Backend `/export-pdf-summary` only supports 6 built-in demo IDs (404 on uploaded CSVs); Python ReportLab depends on Windows `C:/Windows/Fonts/arial*.ttf`; TS fallback strips Vietnamese diacritics. Web & Mobile use client-side HTML + `window.print()` with SVG waveforms instead. |
| **7. Node-RED & Hardware Firmware** | `READY` *(proto)* / `NEEDS VERIFICATION` *(HIL)* | `Medium` | `node_red/flows.json` (839 L), `hardware/firmware/esp32_ads1299_bringup/` | Clean 4-tab Node-RED flow (zero 3rd-party deps), real Arduino ESP32 + ADS1299 firmware (`DRDY` ISR, SD Holter `.BIN`, NimBLE, Wi-Fi WS, TinyML), and Python bridge (`neurolink_bridge.py`). Clear separation from built-in synthetic simulators (except TS fallback synthesizes `case_ads1299_hardware`). Missing `platformio.ini` reproducible firmware build manifest. |

---

## I. Infrastructure and Deployment Assessment

| Area | Status | Risk | Evidence | Current State & Limitations |
| :--- | :---: | :---: | :--- | :--- |
| **Containerization / Reverse Proxy / IaC** | `MISSING` | `Critical` | Repo-wide search | Zero `Dockerfile`, `docker-compose*`, `nginx*`, `Caddyfile`, `traefik*`, `kubernetes/`, `terraform/`, `render.yaml`, `fly.toml`, `vercel.json`, `netlify.toml`, or `railway*`. |
| **Domain, DNS & TLS** | `MISSING` | `Critical` | `start_unified_server.py`, `share_public.bat`, `capacitor.config.ts` | Ephemeral quick tunnels (`*.trycloudflare.com`, `localtunnel --subdomain neurolink-eeg`) and static GitHub Pages only. Plain HTTP `:4000` (`ws://`); Express does not serve `client/dist`. |
| **Port Topology** | `READY` *(dev)* / `PARTIAL` *(prod)* | `Medium` | `env.ts`, `vite.config.ts`, `settings.js`, `app.py` | `5432` (PG16), `4000` (Express/WS/SSE), `5173` (Web Vite), `5174` (Mobile Vite), `4173` (preview CORS), `8001` (FastAPI qEEG), `1880` (Node-RED), `COM11` (`921600` bps UART; `COM10` guarded). |
| **Environment Variables** | `PARTIAL` | `High` | `server/.env.example`, `env.ts`, `payments.service.ts:46`, `node_red/settings.js` | No `.env` tracked in git (`git ls-files "*env*"` clean). However, `server/.env.example` documents only 9 of 21 server vars; zero `.env.example` in `client/`, `mobile/`, `qeeg_service/`, `node_red/`. |
| **Dev Launcher Safety** | `PARTIAL` | `High` | `start_unified_server.py:483-489`, `share_public.bat:14` | Public tunnel sharing is **opt-out** (enabled by default in `start_unified_server.py`), exposing dev server + printed seeded account credentials to the internet. `share_public.bat` prints a hardcoded public IPv4 (`<redacted-public-ipv4>`). |
| **Storage Footprint (Local Disk)** | `PARTIAL` | `High` | Filesystem inspection | `server/data/db/` (1,999 files, ~94.35 MB), `server/uploads/` (60 files, ~4.2 KB), `server/storage/verification_docs/` (317 files, ~48.4 KB), `server/storage/state/` (2 JSON files, ~9.0 KB), `qeeg_service/` (12 files, ~1.72 MB). Single-node disk only; missing external `94 MB` N1 model bundle fallback (`D:\PRJ_Personal\...`). |
| **Object Storage, Backup & DR** | `MISSING` | `Critical` | Repo-wide search | Zero S3/R2/GCS/MinIO integration; zero `pg_dump`/`pg_basebackup`/`pg_restore` scripts; zero WAL archiving/PITR; zero RPO/RTO or restore testing. |
| **Logging, Metrics, Tracing & Health** | `MISSING` *(obs.)* / `PARTIAL` *(health)* | `High` | `app.ts:58-67,109-111`, `errorHandler.ts:58`, `realtime.routes.ts` | Plain `console.log`/`console.error` only; zero `pino`/`winston`/`morgan`, correlation IDs, Sentry, Prometheus, OpenTelemetry, or uptime alerting. `GET /api/health` returns static `{ status: 'ok' }` without checking DB `SELECT 1`. |
| **Horizontal Scaling / Distributed State** | `MISSING` | `High` | `rateLimit.ts`, `realtime.bus.ts`, `hardware.ws.ts`, `qeeg.routes.ts`, JSON stores | All rate limits, SSE streams, WS ring buffers, qEEG semaphore/cache, and `eeg_datasets`/`communities` state live in single-process RAM/disk (no Redis or message broker). |
| **CI/CD Automation** | `PARTIAL` | `Critical` | `.github/workflows/build-android-apk.yml`, `deploy-pages.yml` | Builds **Debug** APK (commits binary to `main` + updates `latest` release) and static GitHub Pages. **Zero PR checks, zero test CI, zero Docker builds, zero SAST/SCA/secret scans.** |

---

## J. Testing and Quality Assessment

| Layer | Status | Risk | Files & Line Counts | Covered Scope | Critical Gaps |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **Backend (`server/tests/`)** | `PARTIAL` | `High` | 12 files (`3,763` L): `auth`, `social`, `messaging`, `discovery_and_moderation`, `verification` (737 L), `contributions_and_rewards`, `fintech_security_and_payments` (623 L), `unified_eeg_and_startup_pillars` (749 L), `unified_architecture`, `full_system_verification` (455 L), `globalSetup`, `helpers` | Vitest 5 + Supertest against real PostgreSQL (`TEST_DATABASE_URL`): auth, CSRF, verification/OCR, HMAC wallets/VietQR, Neural DB, Data Bank, consent ACL, TS qEEG DSP. | **0 tests** for `/api/devices/*`, `/api/devices/ingest/*`, `/ws/hardware`, `ble-sync`, or `captureSession`. No coverage tool or threshold. |
| **qEEG Python (`qeeg_service/tests/`)** | `PARTIAL` | `High` | 2 files (`736` L): `test_qeeg_service.py` (496 L), `verify_filter_ablation.py` (240 L) | FastAPI `TestClient` tests, 6 cases, CSV upload, suppression gate, ReportLab PDF, filter ablation. | **0 Python-vs-TS parity tests**; not wired into root `npm test` or CI; no automated PhysioNet/TUH benchmark regression test. |
| **Hardware (`hardware/tests/`)** | `PARTIAL` | `Medium` | 5 files (`761` L): `test_main`, `test_parser`, `test_protocol_and_dsp`, `test_v3_studio_and_bridge` (593 L), `__init__` | Pytest framing, Holter `.BIN`, SOS filters, mocked Serial/WS/HTTP bridge. | No C++ firmware unit tests or compile check; no HIL CI. |
| **Web Frontend (`client/`)** | `MISSING` | `High` | 0 unit/E2E tests (only ad-hoc screenshot scripts in `scripts/`) | `tsc -b` + Vite build only. | **0** Vitest/RTL component tests; **0** automated Playwright E2E specs. |
| **Mobile (`mobile/`)** | `PARTIAL` | `High` | 0 unit tests; 2 ad-hoc Playwright scripts: `verify_mobile.mjs` (833 L), `verify_toolbar_motion.mjs` (376 L) | End-to-end UI, overflow, and bottom-dock rAF checks run manually. | **0** unit tests (`bleProtocol.ts`, `offlineSyncQueue.ts`); not wired into CI. |
| **Linting, Formatting, Load & CI** | `MISSING` | `Critical` | Root + workspace `package.json`, `.github/workflows/` | Only `hardware/pyproject.toml` configures `ruff`. | **0** ESLint/Prettier across TS/React; **0** coverage reporting; **0** `k6`/`autocannon`/`locust` load tests; **0** automated tests running in GitHub Actions (no `pull_request` trigger). |

---

## K. Technical Debt and Architectural Risks

1. **Dual-Engine Silent Data Corruption (`High`):** Writing `featureVector80` into `NeuralTrainingSample` from either Python (`app.py`) or TS fallback (`qeeg-dsp.engine.ts`) silently mixes incompatible feature schemas in the same ML training table with no `engineVersion`/`featureSchemaVersion` constraint enforced on export.
2. **Flat-JSON Core Domain State (`Critical`):** `eeg_datasets.json` and `communities.json` split transactional domain data outside PostgreSQL, prevent multi-instance deployment, lack FK integrity, and truncate clinical access audit history at 100 entries.
3. **Production Tunnel Origin Bypass (`High`):** `csrf.ts:isAllowedOrigin()` trusts ephemeral public tunnel suffixes unconditionally regardless of `NODE_ENV`.
4. **Over-Exposed Read/Export/Compute Endpoints (`High`):** Unverified users can bulk-export `NeuralTrainingSample` CSV/JSONL and read all patients' `ConsultationTicket` records; unauthenticated callers can trigger CPU-heavy `/api/qeeg/analyze-csv` jobs.
5. **No Raw Signal Retention or Standard Formats (`High`):** Discarding CSV text after in-memory analysis and silently truncating at `350 KB` makes longitudinal biomedical research, re-processing, and clinical traceability impossible.
6. **Extreme UI Monoliths & Drift (`Medium–High`):** Three ~1,800–5,000-line files on Web and one `4,995`-line file on Mobile duplicate API types/clients and lack `ErrorBoundary` safety nets.
7. **Raw SQL Constraint Drift (`High`):** `prisma db push` loses 5 CHECK constraints and the immutable `CreditTransaction` trigger.
8. **Debug APK & Untracked Workspace Artifacts (`Medium`):** CI commits binary Debug APKs directly into `main` history; `Paper/` sits untracked at repo root; Windows-specific font and model paths break Linux/Docker portability.
9. **GDPR vs Immutable Ledger Tension (`Medium`):** `trg_immutable_credit_transaction` prevents `DELETE`/`UPDATE` while `User` deletion cascades (`onDelete: Cascade`) to `CreditTransaction` — creating conflicting retention vs erasure semantics.

---

## L. Missing Capabilities for a Biomedical Social & Research Ecosystem

To evolve safely toward the long-term target (healthcare/neuroscience community + networking + EEG sharing + signal processing + research dataset management + consent-aware governance), the following core capabilities are currently **MISSING**:

1. **Consent-Aware Data Governance Ledger:** Normalized PostgreSQL consent records with granular purposes (clinical review vs. academic research vs. AI training vs. commercial licensing), time-bound expiry, withdrawal propagation, minor/proxy consent, and immutable append-only access auditing (no 100-entry cap).
2. **Automated De-identification & Privacy Pipeline:** Server-side PHI/PII detection & scrubbing (names, IDs, dates, EDF/BDF headers, free-text clinical notes), pseudonymized subject-ID mapping vaulted separately, and IRB/ethics protocol approval tracking.
3. **Research Dataset Management & FAIR Metadata:** First-class `Dataset`, `DatasetVersion`, `RecordingFile` (referencing immutable S3/R2 object storage), BIDS-EEG / EDF+ / BDF / FIF / XDF ingestion, persistent checksums (SHA-256), provenance (`engineVersion`, `featureSchemaVersion`, filter/montage params), cohort filtering, and Data Use Agreements (DUAs).
4. **Institutional Multi-Tenancy & Fine-Grained ABAC:** `Institution`/`Lab`/`Hospital` entities, scoped roles (`DOCTOR`, `TECHNICIAN`, `RESEARCHER`, `PI`, `IRB_REVIEWER`, `INSTITUTION_ADMIN`), policy-based access control distinguishing specialty and study membership, and `Account`/MFA/SSO readiness (OIDC/ORCID OAuth).
5. **Real Community Spaces & Scientific Networking:** Persistent DB-backed communities, moderated discussion threads, protocol sharing, citation/DOI linking, and full-text / trigram search.
6. **Clinical-Grade Validation & Reproducibility:** Containerized pinned Python ML/DSP environment, external multi-center validation regression tests (PhysioNet/TUH), standardized PDF/HTML clinical report generation from real uploaded recordings (Linux-safe fonts), and clear separation between research scores and regulated clinical claims.
7. **Enterprise Operations & Compliance Readiness:** TLS ingress, object storage with versioning/encryption, automated encrypted backups + PITR + restore drills, structured audit/observability stack, Redis-backed distributed state, and mandatory PR CI security & test gates.

---

## M. Recommended Next Steps (Prioritized — Do Not Implement Yet)

### P0 — Immediate Blockers (Security, Data Integrity & Governance)
1. **Fix Authorization & CORS/CSRF Holes:**
   - Gate `csrf.ts:isAllowedOrigin()` wildcard tunnel suffixes to `NODE_ENV !== 'production'`.
   - Restrict `GET /api/neural-db/{samples,stats,export}` to verified professionals/admins (or owner-only); default `GET /api/consultations` to `scope=mine` for general users; require auth + tighter limits on `/api/qeeg/analyze-csv`; disable `x-simulate-ocr-failure` in production; remove/audit-log legacy `PATCH /api/admin/verifications/:id`.
   - Add rate limiting to `/api/devices/ingest/*` and `/ws/hardware`, webhook timestamp replay validation, and strict prod secret guards in `node_red/settings.js`.
2. **Stop Feature-Vector Pollution:** Tag every `NeuralTrainingSample` with `engineSource` + `featureSchemaVersion` and block mixing incompatible TS-fallback vectors with Python ML vectors during dataset export.
3. **Establish Automated CI Testing Gate:** Add `.github/workflows/ci.yml` running on `pull_request` + `main` (`npm run typecheck`, `typecheck:mobile`, `npm test` against Postgres service, `pytest qeeg_service/tests`, `pytest hardware/tests`, `npm audit`).

### P1 — Production Foundation & Reliability
4. **Build Reproducible Container & Ingress Setup:** Pin `qeeg_service/requirements.txt` (remove hardcoded Windows font and `D:\PRJ_Personal\...` paths), create `Dockerfile`s + `docker-compose.yml` (Express, PostgreSQL, Python qEEG, Node-RED, Caddy/Nginx TLS reverse proxy), serve `client/dist`, switch Mobile APK defaults to `https://` (`cleartext: false`), and fix native Capacitor relative SSE/export URLs.
5. **Storage, Backup & Observability Baseline:** Move `embedded-postgres` out of runtime dependencies into managed/container PostgreSQL; add object storage (S3/R2) for `uploads/`, `verification_docs/`, and **raw EEG recordings**; automate encrypted `pg_dump`/PITR + restore verification; upgrade `/api/health` to check DB `SELECT 1`; add `pino` structured logs, request correlation IDs, Sentry, and Redis for rate limits/SSE.
6. **Migrate Flat JSON Stores to PostgreSQL:** Replace `eeg_datasets.json` and `communities.json` with normalized `EegDataset`, `RecordingFile`, `ConsentRecord`, `AccessAuditEvent`, `Community`, and `CommunityMember` tables; add missing FK indexes; change `VerificationAuditLog.actor` and `ContributionReview.reviewer` from `Cascade` to `SetNull`/restrict; eliminate raw-SQL drift documentation gaps.

### P2 — Biomedical Ecosystem Readiness & Maintainability
7. **Implement Consent-Aware Governance & BIDS/EDF+ Pipeline:** Add scoped/expiring consents, DataBank resale-consent enforcement, automated PHI/header scrubber, EDF+/BDF ingestion, remove silent `350 KB` client truncation via streaming multipart upload to object storage, and add a real raster OCR engine (e.g., Tesseract/cloud OCR) for credential verification.
8. **Introduce Fine-Grained ABAC, Multi-Tenancy & Auth Hardening:** Separate `DOCTOR`, `TECHNICIAN`, `RESEARCHER`, `INSTITUTION_ADMIN` capabilities; add `Institution`/study scopes, MFA/TOTP, email verification, password reset, and ORCID/OIDC sign-in; expand immutable audit logging across auth, admin, export, and hardware events.
9. **Refactor Monoliths & Raise Test Coverage:** Extract shared `packages/contracts/` (API types/clients/validation) between `client/` and `mobile/`; split `QeegStudioPanel.tsx`, `EegPage.tsx`, `HardwareDevicePanel.tsx`, `RewardsPage.tsx`, and `AdminPage.tsx`; add React `ErrorBoundary` wrappers, ESLint/Prettier, server device/WS tests, Python↔TS parity tests, frontend RTL/Playwright E2E tests, and load tests (`k6`).
10. **Clean Release & Repo Hygiene:** Move `releases/NeuroLink-Mobile.apk` out of git history (keep in GitHub Releases only with proper release keystore signing), expand `.env.example` across all services, default `start_unified_server.py` tunnels to opt-in, and decide tracking policy for `Paper/`.

---

*End of Read-Only Architecture Audit. No application source files, dependencies, or databases were modified.*
