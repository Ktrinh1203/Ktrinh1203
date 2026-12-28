# NeuroLink Web — Comprehensive Technical System Audit

> **Document Path:** `docs/NEUROLINK_WEB_SYSTEM_AUDIT.md`  
> **Repository Audited:** `D:\Antigravity\Neurolink_V1.1` (Git `HEAD`: `99b3859`)  
> **Audit Date:** 2026-12-25  
> **Audit Mode:** **Strictly Read-Only** — zero source code, database records, schemas, configurations, or dependencies were modified.  
> **Scope Focus:** **Web Application (`client/`) & Shared Backend / Database / qEEG / Node-RED / Infrastructure.** Mobile/APK (`mobile/`) development and UI investigation are intentionally deferred and preserved untouched.  
> **Redaction Policy:** Secret values, passwords, tokens, API keys, webhook keys, emails, personal data, and non-loopback IP addresses are intentionally redacted.

---

## 1. Executive Summary

NeuroLink is a feature-rich biomedical social, clinical triage, and qEEG research prototype combining a **React 19 + Vite 8 + Tailwind CSS v4** desktop web SPA (`client/`), an **Express 5 + TypeScript + Prisma 6 + PostgreSQL 16** modular monolith (`server/`), an optional **Python FastAPI qEEG/ML microservice** (`qeeg_service/`), a **Node-RED v5 IoT gateway** (`node_red/`), and **ESP32 + TI ADS1299** firmware/bridge assets (`hardware/`).

**Core strengths verified in code:**
- Clean **2-tier modular backend** (`routes → services → prisma`): zero controllers, zero direct Prisma imports inside `*.routes.ts`, strict TypeScript compilation passing with zero errors on both `server` (`SERVER_TSC=0`) and `client` (`CLIENT_TSC=0`).
- Solid **session & FinTech foundations**: opaque 32-byte SHA-256-hashed `httpOnly` cookie sessions (`pbl4_sid`), per-session `timingSafeEqual` CSRF tokens, `bcryptjs` with dummy-hash timing equalization, deterministic `SELECT ... FOR UPDATE` wallet locking, HMAC-SHA256 hash-chained immutable `CreditTransaction` records enforced by a PostgreSQL trigger, and magic-byte upload inspection.
- Passing Python qEEG (`17/17`) and hardware protocol (`31/31`) test suites verified during this audit, alongside explicit clinical non-validation disclaimers (`isCalibratedProbability: false`, `validationStatus: 'UNVALIDATED_FOR_CLINICAL_TRIAGE'`).

**Why the system is NOT yet ready for public Web release:**
This audit confirmed **14 of 15 preliminary findings** (plus **13+ newly discovered defects** not in the preliminary list), spanning:
- **Critical privacy & authorization defects:** unauthenticated `GET /api/search?category=professionals` exposing unverified profiles/license numbers/admin notes; `GET /api/consultations` defaulting to `scope='all'` exposing all patients' triage tickets to any basic `USER`; `GET /api/neural-db/{samples,export}` lacking verified-pro/owner gating; `PATCH /api/neural-db/samples/:id/verify` allowing self-verification; `POST /api/admin/rewards/redemptions/:id/decision` lacking FSM/anti-self-approval guards.
- **Critical consent, governance & data-integrity defects:** flat JSON persistence for `eeg_datasets.json` & `communities.json`; silent `accessHistory` truncation at `100` entries; pre-checked `deidentifiedConfirmed = true` with zero automated PHI scrubbing; raw EEG CSVs silently sliced (`350,000` chars Web / `120,000` DataBank / `15,000` rows TS / `30s` Python) and discarded without archival or SHA-256 checksums.
- **Critical qEEG Dual-Engine incompatibility:** Python (`:8001`) and TypeScript fallback (`qeeg-dsp.engine.ts`) produce **incompatible `featureVector80` layouts starting at index 7**, different filter orders/cutoffs, different `wPLI` bands/pairs, and fake sine-wave synthesis for `case_ads1299_hardware` in TS while labeling it `'HARDWARE_SAMPLE_CSV'`; `T3`/`T4` are dropped (or potentially misassigned!) in 8→6 channel mapping; `.joblib` model unpickles with `scikit-learn` version mismatch (`1.8.0` vs `1.9.1`).
- **Critical production infrastructure & CI gaps:** zero Docker, reverse proxy, TLS, object storage, `pg_dump`/PITR backups, structured logging, Sentry, or Redis; `csrf.ts` permits wildcard tunnel domains even in `NODE_ENV=production`; `start_unified_server.py` enables public tunneling by default and prints seeded demo credentials; GitHub Actions executes **zero automated tests** and has **no `pull_request` trigger**.

---

## 2. Current System Architecture

### 2.1 High-Level Web & Shared Infrastructure Diagram

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#334155', 'fontFamily': 'Inter, Arial, sans-serif' }, 'flowchart': { 'curve': 'basis', 'nodeSpacing': 34, 'rankSpacing': 52 }}}%%
graph LR
    classDef ui fill:#ffffff,stroke:#111827,stroke-width:1.5px,color:#000000;
    classDef core fill:#ffffff,stroke:#0f172a,stroke-width:2px,color:#000000;
    classDef edge fill:#ffffff,stroke:#047857,stroke-width:1.6px,color:#000000;
    classDef store fill:#ffffff,stroke:#334155,stroke-width:1.5px,color:#000000;
    classDef risk fill:#ffffff,stroke:#b45309,stroke-width:1.6px,stroke-dasharray:5 3,color:#000000;

    subgraph WebLayer["Web Client (client/)"]
        SPA["React 19 SPA (:5173)<br/>18 Lazy Routes · No ErrorBoundary<br/>Vite Dev Proxy -> :4000"]:::ui
        GHP["GitHub Pages Static Demo<br/>VITE_STATIC_HOST=true (No API)"]:::ui
    end

    subgraph Backend["Shared Backend Monolith (server/ :4000)"]
        PRE["Pre-Limiter / Pre-CSRF Mounts<br/>/uploads · /clinical-workstation<br/>/api/devices/ingest/*"]:::risk
        API["Express 5 API Gateway<br/>21 Modules · Routes -> Services<br/>Cookie Auth + CSRF + MemoryStore Limiter"]:::core
        SSE["SSE Realtime Bus<br/>In-Memory Map (Single Process)"]:::risk
        WS["Hardware WS (/ws/hardware)<br/>RFC 6455 · 2,000-sample RAM Buffer"]:::core
        TSDSP["TS DSP Fallback Engine<br/>qeeg-dsp.engine.ts (2,273 L)"]:::risk
    end

    subgraph External["Compute & Edge Services"]
        PY["Python FastAPI qEEG (:8001)<br/>app.py · joblib 3-class + ReportLab<br/>Circuit Breaker 60s"]:::edge
        NR["Node-RED v5 (:1880)<br/>4 Tabs · origin:'*' · No prod guard"]:::risk
        ESP["ESP32 + TI ADS1299<br/>197B Binary / 8-ch Stream"]:::edge
        VQR["img.vietqr.io<br/>External QR Image API"]:::ui
    end

    subgraph Persistence["Local Persistence (Single Node — No Backup)"]
        PG["PostgreSQL 16 (:5432)<br/>embedded-postgres · 35 Models<br/>server/data/db/ (~94.35 MB)"]:::store
        JSON["Flat JSON Files<br/>eeg_datasets.json · communities.json<br/>server/storage/state/"]:::risk
        DISK["Local Disk Files<br/>uploads/ · verification_docs/"]:::risk
    end

    SPA -->|"HTTP + Cookie + CSRF"| API
    SPA -->|"EventSource SSE"| SSE
    SPA -->|"CSV JSON <=350KB"| API
    ESP -->|"WS 197B + JSON"| NR
    ESP -->|"Direct WS 197B"| WS
    NR -->|"POST /api/devices/ingest/*"| PRE
    PRE --> API
    API -->|"HTTP Proxy (15s)"| PY
    API -.->|"Fallback (divergent schema)"| TSDSP
    API -->|"Prisma ORM"| PG
    API -->|"Atomic renameSync (no lock)"| JSON
    API -->|"fs read/write"| DISK
    API -->|"VietQR URL"| VQR
    WS --> SSE
```

*(Note: `mobile/` exists as a sibling workspace in `D:\Antigravity\Neurolink_V1.1` sharing `server/` APIs, deferred per scope and omitted from UI auditing.)*

### 2.2 Workspace Structure & Service Boundaries
- **Active Repository:** `D:\Antigravity\Neurolink_V1.1` (workspace `d:\Antigravity\PBL4_Web` is an older partial snapshot lacking `qeeg_service/`, `node_red/`, `hardware/`, `.github/`, and `mobile/`).
- **Monorepo Workspaces (`package.json:6-10`):** `server`, `client`, `mobile`. **No shared `packages/` directory** exists for DTO types, API clients, schemas, or role classification logic.
- **Root `tsconfig.json`:** References `./client` only, omitting `server`.
- **Non-workspace directories:** `qeeg_service/` (missing `requirements.txt`), `hardware/` (`requirements.txt` present, `platformio.ini` absent), `node_red/` (core nodes only), `docs/`, `scripts/`, `releases/`, `.github/workflows/`, untracked `Paper/`.
- **Data Flow Boundaries:**
  - `client/` communicates over relative `/api/*` using Vite's dev proxy (`client/vite.config.ts:53-57`) to keep cookies first-party; Express (`server/src/app.ts`) does **not** serve `client/dist`.
  - `server/` proxies qEEG to FastAPI (`127.0.0.1:8001`) with a 60s circuit breaker falling back to `qeeg-dsp.engine.ts`.
  - `server/` writes relational data to PostgreSQL (`:5432`), EEG vault/community ACLs to local JSON files (`server/storage/state/`), and media/credentials to local disk (`uploads/`, `storage/verification_docs/`).

---

## 3. Frontend Audit (`client/`)

- **TypeScript Verification:** `D:\Antigravity\Neurolink_V1.1\node_modules\.bin\tsc.cmd -p tsconfig.app.json --noEmit` → **`CLIENT_TSC=0`** (0 errors).
- **Structure & Coupling:** 50 `.ts`/`.tsx` files under `client/src/`.
  - `App.tsx:11-57` lazy-loads 18 pages; `AppShell.tsx:42-52` duplicates 9 dynamic imports in `ROUTE_PRELOADERS`.
  - Cross-page coupling: `AdminPage.tsx:41-44` and `ProfessionalDashboardPage.tsx:20-23` import `CONTRIBUTION_CATEGORY_LABELS` and `CONTRIBUTION_STATUS_META` from `ContributionsPage.tsx`.
  - Duplicated logic vs backend: `ModeContext.tsx:22-165` duplicates `server/src/modules/users/experience.resolver.ts:48-198`; `client/src/api/types.ts` (960 lines via `Measure-Object -Line`; 1,041 raw) mirrors backend DTOs without shared contracts.
- **Routing, Auth & Role-Based UI:**
  - Public: `/`, `/login` (`GuestOnly`), `/register` (`GuestOnly`).
  - Authenticated (`RequireAuth → AppShell`): `/feed`, `/dashboard` (`RequireVerifiedProfessional`), `/search`, `/communities`, `/my-health`, `/messages`, `/notifications`, `/contributions`, `/eeg-hub`, `/eeg`, `/clinical-workstation` (redirects to `/eeg-hub?view=workspace&fullscreen=1`), `/consultations`, `/rewards`, `/u/:username`, `/settings`, `/admin` (`RequireAdmin`), `*` (`NotFoundPage`).
  - `ModeContext.tsx:207-243` locks unverified accounts to `'general'` and defaults verified professionals to `'professional'` with preview toggle.
  - `AppShell.tsx:241, 456` hides `Ví Credit` menu & header pill for `ADMIN`, though `/rewards` remains directly routable (`App.tsx:122`); `AppShell.tsx:391-405` gives `ADMIN` the general narrow-viewport bottom nav without `/admin`.
  - `EEGHubPage.tsx:281-304` clamps specialist tabs (`databank`, `neural-db`) when `!isProfessional`.
  - `VITE_STATIC_HOST=true` skips `/api/auth/me` and disables login/register submission for GitHub Pages.
- **Oversized Components (`Measure-Object -Line`):** **30 of 50 files under `client/src/` exceed 300 lines.** Top 12:
  1. `features/eeg/QeegStudioPanel.tsx` — **4,620** lines
  2. `features/eeg/HardwareDevicePanel.tsx` — **1,809** lines
  3. `pages/RewardsPage.tsx` — **1,709** lines
  4. `pages/AdminPage.tsx` — **1,689** lines
  5. `features/eeg/BrainWaveformViewer.tsx` — **1,612** lines
  6. `pages/ConsultationsPage.tsx` — **1,457** lines
  7. `features/eeg/PatientEegSummaryView.tsx` — **1,056** lines
  8. `pages/EEGHubPage.tsx` — **1,034** lines
  9. `pages/MyHealthPage.tsx` — **1,019** lines
  10. `api/types.ts` — **960** lines
  11. `pages/SettingsPage.tsx` — **917** lines
  12. `features/eeg/CorticalTopomap2D.tsx` — **911** lines
- **Error Boundaries:** **0 occurrences** of `ErrorBoundary`, `componentDidCatch`, `getDerivedStateFromError`, or `errorElement` across `client/src/` (only `<Suspense>` loading fallbacks exist).
- **State, API Client & Realtime:**
  - `QueryClient` (`main.tsx:11-21`): `staleTime: 20_000`, `gcTime: 120_000`, `refetchOnWindowFocus: false`, skips retries on 4xx `ApiError`.
  - **Wallet query-key drift:** `['my-wallet']` (`AppShell.tsx:330`, `ConsultationsPage.tsx:267`, `RewardsPage.tsx:299`) vs `['rewards', 'wallet']` (`ProfessionalDashboardPage.tsx:84`) vs `['rewards-wallet', user?.id]` (`DataBankMarketplacePanel.tsx:80`). DataBank mutations only invalidate `['rewards-wallet']`, leaving the topbar Credit pill stale.
  - **No fetch timeout:** `0` matches for `AbortController`, `AbortSignal`, or `timeout` in `client/src/` (`client.ts:24-117`).
  - **SSE (`useRealtimeEvents.ts:33-98`):** Clean listener teardown & `es.close()`, but **no `es.onerror` handler** and no reconnect/offline status surfaced to the user.
- **Forms, Loading, Empty & Error States:**
  - `LoginPage`, `RegisterPage`, `RewardsPage`, and `ConsultationsPage` implement client validation and loading/empty/error UI.
  - `AdminPage.tsx:665-711` **silently ignores `isError`/`error` on all 5 queries** (showing empty states on API failures) and uses browser-native `prompt()` (`:1196`) and `alert()` (`:1726, 1747`); `SettingsPage.tsx:507` uses `confirm()`.
  - `EEGHubPage.tsx:251, 322-324` initializes `recordings` with `FALLBACK_RECORDINGS` and swallows fetch errors in `.catch(() => {})`.
  - `QeegStudioPanel.tsx:2362-2379` performs no file size/empty validation before calling `file.text().slice(0, 350_000)`.
- **Performance & Re-rendering:**
  - Good memoization on `PhysicianReviewPanel` (`QeegStudioPanel.tsx:1382`, 400ms debounced `localStorage`), `BrainWaveformViewer` (`:1709`), and `CorticalTopomap2D` (`:972`, 256×256 IDW runs only for `INTERPOLATED_ESTIMATE`).
  - `RewardsPage.tsx:410-413` ticks `setCountdownTick` every 1s while any order is `PENDING`, re-rendering the entire 1,709-line component tree (`EmbeddedQrCode.tsx:146-186` also runs a 1s timer + 4s poll).
  - `PatientEegSummaryView`, `NeuralDatabasePanel`, `DataBankMarketplacePanel`, and `AdminPage` are not memoized.
- **Accessibility & Responsive:**
  - **Zero modal focus trapping** (`0` hits for `inert`, `FocusTrap`, `focus-trap`, `createPortal`).
  - Modals in `AdminPage.tsx:1449-1640` and `NeuralDatabasePanel.tsx:520-668` lack `role="dialog"`, `aria-modal="true"`, and `Escape` close handling; `AdminPage` form labels lack `htmlFor`/`id` bindings.
  - `CorticalTopomap2D.tsx:239-362` electrode markers are click-only without keyboard focus/activation.
  - `window.open('', '_blank', 'width=960,height=840')` (`QeegStudioPanel.tsx:1262`) escapes HTML via `escapeHtml()` properly but omits `noopener,noreferrer`.
- **QR & Sandbox UI:** `EmbeddedQrCode.tsx:595-607` properly gates the sandbox payment button behind server-returned `sandboxEnabled`; 180s countdown uses server clock offset and locks UI at `remainingSeconds <= 0`.
- **Hardcoded Endpoints:** `HardwareDevicePanel.tsx:594, 897-900` hardcodes fallback `http://127.0.0.1:1880` and port `:4000` (Node-RED card gated to `isProfessional`).

---

## 4. Backend & API Audit (`server/`)

- **TypeScript Verification:** `npx tsc -p tsconfig.json --noEmit` in `server/` → **`SERVER_TSC=0`** (0 errors).
- **Architecture & Layering:** 21 module folders under `server/src/modules/`, **0 controller directories**, **0 direct `prisma` imports inside `*.routes.ts`**. Minor layering leak: `qeeg.routes.ts:132-420` embeds proxy/semaphore/orchestration logic directly in the router (no `qeeg.service.ts`), and `users.routes.ts:11-12` imports post services directly.
- **Middleware Mount Order (`server/src/app.ts:51-146`):**
  1. `disable('x-powered-by')` (`:54`), `trust proxy` (`1` in prod, `false` otherwise, `:56`), `console.log` HTTP logger (`:58-67`), `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` (`:69`), `cors` via `isAllowedOrigin` (`:70-81`), `express.json({ limit: '2mb' })` capturing `rawBody` (`:82-89`), `cookieParser()` (`:90`).
  2. **Pre-`globalLimiter` mounts:** `express.static('/uploads')` (`:93`), `GET /clinical-workstation` (`:95-102`), `/api/devices/ingest` (`:105`, also pre-auth & pre-CSRF).
  3. `globalLimiter` (`:107`) → `GET /api/health` (`:109-111`) → `/api/payments/webhook` (`:114`, pre-auth & pre-CSRF).
  4. `loadSession, csrfProtection` (`:116`) → 24 route mounts (`:117-140`) → `notFoundHandler` (`:142`) → `errorHandler` (`:143`).
- **Request Validation Gaps (Zod):** At least **10 routes bypass Zod** for query/body params: `notifications.routes.ts:12` (`Number(req.query.limit)`), `moderation.routes.ts:24` (`as any`), `verification.routes.ts:81-82` (`as any`), `contributions.routes.ts:81-82` (`as any`), `rewards.routes.ts:23`, `admin-rewards.routes.ts:48, 63` (repeated query keys produce `string[]` → Prisma 500), `payments.routes.ts:25-29, 108`, `devices.routes.ts:142-143`, `neural-db.routes.ts:23`, `qeeg.routes.ts:331-334`.
- **Error Handling (`errorHandler.ts:11-60`):** Express 5 async forwarding works cleanly; maps `AppError`, `ZodError`, `MulterError`, `P2002` (409), `P2025` (404), JSON parse/size errors (400/413). Stack traces are suppressed from HTTP responses. **Missing mappings:** `P2003` (FK constraint), `P2023` (invalid UUID), `P2000` (value too long), and `PrismaClientValidationError` fall through to `500 INTERNAL_ERROR`.
- **API Response & Pagination Consistency:** Error envelope is standardized (`{ error: { code, message, details? } }`). Success envelopes are **inconsistent** (`{ items }` in 4 endpoints, resource-named objects in most, flat JSON in 7+). Only `posts` and `messages` implement cursor pagination (`nextCursor`, `hasMore`); other list endpoints cap at `take: 30..100` with no cursor/total.
- **Realtime SSE (`realtime.bus.ts`, `realtime.routes.ts`):** `MAX_CONCURRENT_STREAMS_PER_USER = 5`, 20s heartbeat, **no global connection cap**, single-process `Map` only. `GET /api/realtime/security-status` (`:32-45`) requires only `requireAuth` and leaks internal hardening tags plus active connection counts.
- **Environment Config Bypass:** `payments.service.ts:46, 63`, `eeg-access.service.ts:55`, and `communities.service.ts:56` read `process.env.*` directly outside `server/src/config/env.ts`; `PAYMENT_ORDER_TTL_SECONDS` is undocumented in both `env.ts` and `server/.env.example`.

---

## 5. Database & ORM Audit (`server/prisma/`)

- **Engine & Lifecycle:** PostgreSQL 16 via `embedded-postgres` (`^16.14.0-beta.17`) listed in **`devDependencies`** (`server/package.json:39`) — production installs (`npm install --omit=dev`) cannot run `db:start`. `pg-daemon.ts:10-11` hardcodes dev superuser credentials and stores the cluster at `server/data/db/` (1,999 files, ~94.35 MB). Probe on audit run: `127.0.0.1:5432` `LISTENING=False`.
- **Schema Totals (`schema.prisma`, 1,025 lines):** **35 models**, **25 enums**, **32 UUID PKs**, **3 composite PKs** (`PostLike`, `Follow`, `ConversationParticipant`), **70 `DateTime` columns** (all timezone-naive `TIMESTAMP(3)` — zero `@db.Timestamptz`).
- **Migrations (`server/prisma/migrations/`):** 8 chronological migrations (`20261024121859_init` → `20261119000000_hardware_devices_and_telemetry`).
- **Raw SQL Drift Risk:** **5 `CHECK` constraints** (`follow_no_self_follow`, `user_username_format`, `credit_wallet_non_negative_buckets`, `payment_order_positive_amounts`, `payout_request_positive_amounts`) and **1 PL/pgSQL trigger** (`trg_immutable_credit_transaction` blocking `UPDATE`/`DELETE` on `CreditTransaction`) live exclusively in raw SQL migrations (`20261024121944`, `20261118100000`). Running `prisma db push` silently omits all 6 database guards.
- **Dangerous `onDelete: Cascade` & Trigger Deadlock:**
  - `VerificationAuditLog.actor` (`schema.prisma:378`) and `ContributionReview.reviewer` (`:607`) use `Cascade` — deleting a reviewer destroys immutable verification audit/review records.
  - `User → CreditWallet → CreditTransaction` (`:630, 655`) use `Cascade`, which **deadlocks** against `trg_immutable_credit_transaction` (`RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION'`) on any `user.delete` with financial history.
- **Soft String FKs (No DB FK Constraint):** `NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, `ConsultationTicket.acceptedReplyId`, `HealthCheckIn.neuralSampleId`, `CreditTransaction.referenceId`.
- **Indexing Gaps:** **21 unindexed foreign keys** (`ProfessionalProfile.verifiedById`, `VerificationRequest.reviewerId`, `VerificationAuditLog.actorId`, `Message.senderId`, `Notification.{actorId,postId,commentId,conversationId}`, `Report.{postId,commentId,targetUserId,resolvedById}`, `Contribution.currentReviewerId`, `CreditTransaction.{actorId,contributionId,redemptionId}`, `PayoutRequest.reviewedById`, `RewardRedemption.{rewardId,reviewerId}`, `NeuralTrainingSample.verifiedById`, `ConsultationTicket.neuralSampleId`), **plus** unindexed `HardwareDevice.apiKeyHash` (queried on every device HTTP/WS auth!). Redundant B-tree index on `CreditWallet.userId` (`@unique` + `@@index`). Zero `pg_trgm` GIN indexes for `ILIKE` search (`search.service.ts`, `databank.service.ts`, `rewards.service.ts`, `payments.service.ts`).
- **JSON Persistence Outside PostgreSQL:** `eeg_datasets.json` (`4,976 B`) and `communities.json` (`4,064 B`) under `server/storage/state/` persist in-memory `Map`s via unique temp filenames (`${pid}.${randomUUID().slice(0,8)}.tmp` + `renameSync`) — no mutex lock around read-modify-write and silent `catch` swallows disk errors. `POST /api/qeeg/save-to-platform` performs a **non-transactional split write** to JSON + PostgreSQL.
- **Transactions, Locking & Race Conditions:**
  - FinTech wallet locking (`ledger.crypto.ts:63-118`, `payments.service.ts`) is strong: deterministic UUID-sorted `SELECT ... FOR UPDATE` + `idempotencyKey`.
  - **Confirmed TOCTOU races:** `consultations.service.ts:289-463` (`replyToConsultation`, `acceptConsultationReply` read ticket without `FOR UPDATE`, allowing dual `isAccepted=true`), `contributions.service.ts:326-449` (`adminReviewContribution` reads outside `$transaction`), `verification.service.ts:297-377` (`adminReviewVerificationRequest` reads outside `$transaction`; `submitVerificationRequest` writes files before DB tx with no rollback cleanup), `neural-db.service.ts:230-291` (24h dedup check outside tx without unique index).
  - Zero `P2034` / `40P01` retry wrappers; all `$transaction` calls use default `READ COMMITTED`.
- **Query Performance & Bloat:**
  - **Unbounded `findMany` (no `take`):** `neural-db.service.ts:329` (`exportNeuralDataset`), `community-insights.service.ts:4-49` (loads all verified users/posts/listings into JS RAM), `contributions.service.ts:99,235,281`, `verification.service.ts:257,271`, `rewards.service.ts:245,262,320,450`, `moderation.service.ts:43`, `posts/interactions.service.ts:66`, `messages.service.ts:64`, `self-service.service.ts:16`.
  - **Redacted Blob Over-fetch:** `databank.service.ts:68-85` fetches `payloadCsvJson` (up to `1.8 MB`/row!) for up to 60 listings even when `hasAccess === false` and `formatListing` returns `null`.
  - **Seed Bcrypt Mismatch:** `seed.ts:23` hardcodes cost `10` vs `env.BCRYPT_ROUNDS` default `12`.

---

## 6. Authentication & Security Audit

- **Authentication:** Opaque 32-byte URL-safe `pbl4_sid` cookie (`httpOnly`, `sameSite: 'lax'`, `secure: isProduction`), SHA-256 `Session.tokenHash` in DB, 7-day fixed TTL (`lastUsedAt` throttled every 5m), dummy bcrypt timing protection, old session revoked on login, sibling sessions revoked on password change, hourly cleanup timer. **Missing:** MFA/2FA, email verification (new accounts immediately active with 250 starter credits), forgot/reset password, OAuth/SSO, per-account lockout, user session list/revoke-all endpoint.
- **RBAC / ABAC:** Only `Role` (`USER`/`ADMIN`) + binary `assertVerifiedProfessional()` (`contributions.service.ts:41-58`). Backend fails to distinguish `DOCTOR` vs `HEALTHCARE_WORKER` vs `RESEARCHER` vs `RESEARCH_STUDENT` — verified researchers/students can claim clinical consultations and verify stroke labels in `neural-db`. Zero institutional/multi-tenant roles.
- **CORS / CSRF / CSP:**
  - `csrf.ts:25-65` unconditionally trusts `localhost`, `127.0.0.1`, `x-forwarded-host`, and 7 public tunnel suffixes (`.trycloudflare.com`, `.loca.lt`, `.ngrok-free.app`, `.ngrok.app`, `.ngrok.io`, `.pinggy.io`, `.pinggy.link`) **without checking `NODE_ENV`**, exposing `Access-Control-Allow-Credentials: true` in production (`app.ts:70-81`).
  - `qeeg_service/app.py:228-234` sets `allow_origins=["*"]` with `allow_credentials=True`; `node_red/settings.js:27-30` sets `origin: '*'` with zero auth on `httpNodeAuth`/`adminAuth`.
  - CSP exists only on `/clinical-workstation` (`app.ts:41-49`) and allows `'unsafe-inline'`, `'unsafe-eval'`, external CDNs, and `localhost:*` `connect-src`.
- **Rate Limiting:** `/uploads`, `/clinical-workstation`, `/api/devices/ingest/*`, and `/ws/hardware` bypass `globalLimiter` (`app.ts:93-107`). Credit/payment/compute/upload routes (`webhook`, `redeem`, `claim-onboarding-grant`, `consultations`, `databank`, `qeeg`, `verifications`, `neural-db`) lack route-specific `financialLimiter`/`writeLimiter`. Single-process `MemoryStore` only.
- **Verification & OCR:** Core 6-state workflow + anti-self-approval + private UUID storage + live SHA-256 tamper check are well built. However: legacy `PATCH /api/admin/verifications/:id` (`moderation.routes.ts:42-48`) skips `VerificationAuditLog`/`VerificationRequest`; `x-simulate-ocr-failure: true` header (`verification.routes.ts:37`) works in production; OCR (`ocr.service.ts:91-163`) is UTF-8 regex-only (no raster engine for scanned images/PDFs).
- **Secrets & Leakage:** Express `env.ts:57-73` blocks default `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and `NODERED_INGEST_SECRET` in `production`, **but** `node_red/settings.js:23-24,64-65` and `pg-daemon.ts:10-11` have unguarded hardcoded defaults. `devices.service.ts:794` places raw `apiKey` in WS query string `?key=...` (logged by `app.ts:63` `req.originalUrl`). `GET /api/devices` leaks `NODERED_URL`; `GET /api/realtime/security-status` leaks internal hardening tags & connection stats.
- **File Uploads:** `upload.ts:24` writes unvalidated bytes to disk before magic-byte check; `fileSecurity.ts` strips EXIF/COM only for JPEG (not PNG/WebP/APP13); `uploadVerification.ts` skips EXIF stripping and only checks 4-byte `%PDF` prefix; `/uploads` is publicly served without auth or rate limits.
- **Audit Trails:** Strong for `VerificationAuditLog` (excluding legacy bypass) and `CreditTransaction` HMAC chain. **Absent** for auth events (login/fail/logout/password change), admin reward edits (`void adminId;` at `rewards.service.ts:272-317`), moderation deletions, rejected webhooks, `neural-db/export`, and device commands/deletes.
- **Frontend XSS:** Clean — zero `dangerouslySetInnerHTML`/`.innerHTML =`; `httpOnly` cookie session + in-memory CSRF token.

---

## 7. EEG Data Management Audit (10-Stage Lifecycle)

| Lifecycle Stage | Current Status | Key Evidence & Verified Behavior | Critical Limitations |
| :--- | :---: | :--- | :--- |
| **1. Upload** | `PARTIAL` | `QeegStudioPanel.tsx:2362-2378`, `DataBankMarketplacePanel.tsx:192-193`, `qeeg.routes.ts:204,307` | **CSV/TXT only**; silent `.slice(0, 350_000)` (qEEG) and `.slice(0, 120_000)` (DataBank); zero EDF/BDF/FIF/MAT/XDF support. |
| **2. File Validation** | `PARTIAL` | `qeeg.routes.ts:202-208`, `app.py:2439`, `qeeg-dsp.engine.ts:2078` | Checks string length/filename only; no schema header validation or size error prior to truncation; `DataBank` accepts arbitrary `payloadCsv` text. |
| **3. Metadata Extraction** | `PARTIAL` | `app.py:375-430`, `qeeg-dsp.engine.ts:222-345` | Dynamic `CSV_TIMESTAMP` sampling-rate detection (50–4000 Hz, fallback 500 Hz); `physicalReference` always `null`; `impedanceKOhm` always `null` (binary `loff_p` only). |
| **4. Storage** | `PARTIAL` | `qeeg.routes.ts:381-420`, `devices.service.ts:322-326`, `hardware.ws.ts:11` | **Raw CSVs are discarded after RAM analysis.** Only truncated previews persist (`1,000–2,000` pts in `NeuralTrainingSample`; `≤120` rows/`16 KB` in `DeviceRecordingSession`; `2,000`-sample RAM ring buffer). Zero object storage. |
| **5. Dataset Management** | `PARTIAL` | `eeg-access.service.ts:46-84`, `neural-db.service.ts` | Metadata/ACL stored in `eeg_datasets.json` (outside Postgres); `save-to-platform` performs non-transactional dual-write; `waveformPreview` cap mismatch (`2,000` vs `1,000`). |
| **6. Sharing & Permissions** | `PARTIAL` | `eeg-access.service.ts:264-275,357-404` | Owner grants/revokes `consentedProfessionals` (requires `VERIFIED`), **but** `isDataOwner`/`hasActiveConsent` fall back to mutable `username`; no sub-role distinction (`DOCTOR` vs `RESEARCHER`). |
| **7. Consent Verification** | `PARTIAL` | `eeg-access.service.ts:8-15`, `databank.service.ts:115-138` | Binary grant/revoke only: **zero** expiration, versioning, purpose/scope, revocation reason, or IRB ID. `DataBankListing` **never verifies patient resale consent** on `datasetId`. |
| **8. Access History** | `PARTIAL` | `eeg-access.service.ts:45,58-67,396-404` | Stored in JSON and **hard-capped at `MAX_ACCESS_HISTORY_ENTRIES = 100`** (`capAccessHistory`), silently evicting oldest registrations/grants/revocations. |
| **9. Download & Export** | `PARTIAL` | `neural-db.routes.ts:50-56`, `qeeg.routes.ts:330-379`, `QeegStudioPanel.tsx:952-1276` | `GET /api/neural-db/export` (CSV/JSONL) lacks verified-pro gating & audit logging; backend `/export-pdf-summary` returns **404 for `csv:*` uploads** (Web uses client-side HTML `window.print()`). |
| **10. Deletion & Retention** | `MISSING` | `eeg-access.routes.ts`, `neural-db.routes.ts`, `databank.routes.ts` | **Zero deletion endpoints** for `EegDataset`, `NeuralTrainingSample`, `DataBankListing`, `DeviceRecordingSession`, or user account erasure; zero retention policies. Only `DeviceTelemetryLog` auto-prunes (`500`/device). |

**Checksums & De-identification:** `VerificationDocument.sha256Hash` exists for credential PDFs, **but zero SHA-256 checksums exist for EEG recordings**. `deidentifiedConfirmed` is pre-checked `true` in Web UI (`QeegStudioPanel.tsx:1944, 2057, 2111, 2877`) and accepted as an honor-system boolean backend-side with zero automated PHI scrubbing or EDF header stripping.

---

## 8. EEG Processing & qEEG Audit (`qeeg_service/` vs `qeeg-dsp.engine.ts`)

> **Clinical Validation Notice:** Both engines explicitly label outputs as unvalidated experimental/heuristic scores (`isCalibratedProbability: false`, `validationStatus: 'UNVALIDATED_FOR_CLINICAL_TRIAGE'`). Outputs **must not** be represented as clinically validated diagnostics.

### 8.1 Verified Python vs TypeScript Algorithmic Comparison

| Dimension | Python FastAPI (`qeeg_service/app.py`) | TypeScript Fallback (`qeeg-dsp.engine.ts`) | Impact |
| :--- | :--- | :--- | :--- |
| **DC Removal** | Once per channel before HP (`:401`) | Re-centered inside every biquad stage (`:451-453`) | Minor amplitude/offset drift |
| **High-Pass Filter** | 0.5 Hz, **4th-order Butterworth** `filtfilt` (eff. 8th, `:405-407`) | `min(0.5, 0.1*fs)`, **2nd-order Biquad** fwd-bwd (eff. 4th, `:389-401,475`) | Different low-freq rolloff & Delta power |
| **Notch 50 Hz** | `iirnotch` (`Q=30`), guard `sfreq > 105` (`:411-413`) | Biquad notch (`Q=30`), guard `sfreq > 110` (`:478-479`; quality gate `:1033` uses `105`) | Inconsistent near 106–110 Hz |
| **Low-Pass Filter** | `min(45, 0.45*fs)`, 4th-order Butterworth (`:415-418`) | `min(45, 0.42*fs)`, 2nd-order Biquad (`:476-477`) | Different Beta/Gamma attenuation |
| **Welch PSD** | `scipy.signal.welch`, `nperseg=1000` @500Hz (`df=0.5 Hz`, `:1159-1168`) | Custom Radix-2 FFT, `nfft=512` @500Hz (`df≈0.98 Hz`, `:567-645`) | ~2× coarser frequency resolution in TS |
| **wPLI Band & Pairs** | **`1.0–13.0 Hz`**, **7 pairs** (`F3-F4,C3-C4,O1-O2,F3-C3,F4-C4,C3-O1,C4-O2`, `:742-755`) | **`1.0–30.0 Hz`**, **5 pairs** (`F3-F4,C3-C4,O1-O2,F3-O1,F4-O2`, `:659,1508-1514`) | Completely non-comparable connectivity values |
| **CUSUM Alarm** | `bsi > 0.15 \|\| dar > 3.5` (not true CUSUM, `:1896-1899`) | `bsi > 0.15 \|\| dar > 3.2 \|\| tpaLockout` (`:1791-1792`) | Divergent alert triggers |
| **Topomap** | Perrin 1989 Spherical Spline in time domain → PSD (`:1419-1509`) | Geodesic Gaussian `exp(-dist²/0.45)` on scalar metrics (`:817-887`) | Divergent scalp maps |
| **Quality Gate** | Saturation: raw `\|x-med\|>400` (`:1000`) | Saturation: filtered `ptpEp>800` (`:1144`); UI adds extra rule (`QeegStudioPanel.tsx:2476`) | Edge-case suppression mismatch |
| **Classification** | `TwoStageHierarchicalStrokeClassifier` joblib + heuristics + `case_id` overrides (`:1524-1671`) | Fixed `explicitCase` scores + threshold heuristics (`:1673-1709`) | Divergent scores/labels |
| **`case_ads1299_hardware`** | Real CSV `ads1299_500hz_sample.csv` (`:541-556`) | **Synthetic sine wave** tagged `'HARDWARE_SAMPLE_CSV'` (`:780-792`) | Misleading provenance on fallback |
| **PDF Export** | ReportLab + Windows `arial.ttf` (404 on `csv:*`, `:69-74,2472`) | ASCII PDF 1.4 stripping Vietnamese (404 on `csv:*`, `:2200-2273`) | Unusable on Linux/uploaded CSVs |

*(A third causal `sosfilt` 4th-order Butterworth implementation also exists in `hardware/src/dsp_filters.py:13-82`.)*

### 8.2 Exact `featureVector80` Schema Incompatibility
Both engines emit length-80 arrays saved into the **same** PostgreSQL `NeuralTrainingSample.featureVectorJson` column without an enforced `featureSchemaVersion`:
- **Indices `0..59` (Py) vs `0..65` (TS):** Python stores `6ch × 10` (`rel_delta..gamma, dar, tar, mobility, complexity, spectral_entropy`; `app.py:1354-1366`). TS stores `6ch × 11` (`relDelta..Gamma, dar, tar, pri, hjorth.activity, mobility, complexity`; `qeeg-dsp.engine.ts:1609-1623`). **Misalignment begins at index 7** (`F4` starts at index `10` in Python vs `11` in TS).
- **Indices `60..65`:** Python = 3 homologous asymmetry pairs (`abs_delta_asym`, `signed_dar_asym`); TS = still `O2` channel features!
- **Indices `66..71`:** Python = 6 pairwise `wPLI` values; TS = global scalars (`meanDar..alphaPeakHz`).
- **Indices `72..79`:** Python = 8 globals ending with `ap_alpha_grad`; TS = `signalQualityScore`, `bsiPairs[0..2].bsi`, `bandPowers.{delta..beta}`.
- **UI Mislabeling:** `NeuralDatabasePanel.tsx:38-43` hardcodes the Python grouping labels (`F01–F60`, `F61–F66`, `F67–F72`, `F73–F80`), misinterpreting any sample saved during TS fallback.

### 8.3 `T3`/`T4` Channel Dropping & Misassignment
- `devices.service.ts:37`, `node_red/flows.json:527`, and `hardware/src/protocol_codec.py:23` define 8-channel hardware streams (`F3,F4,C3,C4,O1,O2,T3,T4`).
- Both `app.py:88,673-699` and `qeeg-dsp.engine.ts:222,2128-2182` only allocate **6 slots** (`F3,F4,C3,C4,O1,O2`). When all 6 primary leads are present, **`T3` and `T4` are silently dropped**; worse, if a primary lead is absent, `zip(remaining_cols, open_slots)` / sequential fill can **misassign `T3`/`T4` into that missing slot**.

### 8.4 Model Benchmark & Dependency Evidence
- `qeeg_service/results/hospital_grade_n1_benchmark_results.json` (`winner_paradigm = "X2"`):
  - **5-fold CV (`X2`):** `oof_bacc_3state = 0.7931`, `oof_acc_3state = 0.7943`, `oof_macro_f1 = 0.7920`.
  - **Blind UCLH (N=28 zero-calib, `X2`):** `bacc_3state = 0.8167`, `is_recall = 1.0` (`10/10`), `ich_recall = 0.625` (`5/8`).
  - **Multicenter LODO (6 centers):** `X2` drops to **`mean_lodo_bacc = 0.4513`**, `mean_lodo_acc = 0.3793` (TUH `0.2651`, Figshare `0.3617`, HEFMI `0.4279`, ds007801 `0.4844`, PhysioNet `0.5000`, ds004504 `0.6689`); `X3` reports `mean_lodo_bacc = 0.4864` (TUH class-1 recall `0.0`).
- **Missing N1 Bundle & Dead Reference:** Both `qeeg_service/models/hospital_grade_n1_3state_bundle.joblib` and external Windows path `D:\PRJ_Personal\...` (`app.py:82-83`) are absent; `state.n1_model` is never invoked in `_classify_clinical_triage`.
- **Missing `requirements.txt` & Version Skew:** `stroke_3class_production_model.joblib` was pickled on `scikit-learn 1.8.0` while `.venv` runs `1.9.1` (`InconsistentVersionWarning` observed during `pytest`).
- **Concurrency & Circuit Breaker (`qeeg.routes.ts:25-30, 54-191`):** Semaphore `4` concurrent / `12` queued (429 when full), `15s` upstream timeout, `1.2s` probe, `60s` cooldown, 32-entry LRU cache (minor bug: `cacheKey` includes unused `fastScore`).

---

## 9. Testing & Quality Assurance Audit

### 9.1 Non-Destructive Test Execution Results (This Audit)

| Command / Check | Result | Exit | Notes / Environmental Limits |
| :--- | :---: | :---: | :--- |
| `client`: `tsc.cmd -p tsconfig.app.json --noEmit` | **PASS** (0 errors) | `0` | Strictly non-destructive (`--noEmit`). |
| `server`: `npx tsc -p tsconfig.json --noEmit` | **PASS** (0 errors) | `0` | Strictly non-destructive (`--noEmit`). |
| `.venv\Scripts\python.exe -m pytest qeeg_service\tests -q` | **17 passed, 3 warnings** (`245.69s`) | `0` | Pure `TestClient` (`QEEG_DISABLE_N1_BG=1`); warnings: Starlette `httpx` deprecation + `sklearn 1.8.0 → 1.9.1` `InconsistentVersionWarning`. |
| `.venv\Scripts\python.exe -m pytest hardware\tests -q` | **31 passed** (`17.20s`) | `0` | Pure unit/mock/localhost HTTP tests; no COM/DB access. |
| `server`: `npm.cmd test -w server` (Vitest) | **NOT RUN** | — | PostgreSQL `127.0.0.1:5432` was **DOWN** (not started per read-only rules). Verified `vitest.config.ts`/`globalSetup.ts` strictly target `TEST_DATABASE_URL` (`pbl4_web_test`). |

### 9.2 Inventory & Coverage Gaps
- **Backend (`server/tests/`, 12 files):** Covers auth, social, messaging, discovery/moderation, verification/OCR, contributions/rewards, fintech/VietQR HMAC, Neural DB, Data Bank, consent ACL, TS qEEG DSP. **ZERO tests** for `/api/devices/*`, `/api/devices/ingest/*`, `/ws/hardware`, `ble-sync`, or `captureRecordingSession`.
- **qEEG (`qeeg_service/tests/`, 2 files):** `test_qeeg_service.py` (17 tests) + standalone `verify_filter_ablation.py`. **ZERO Python-vs-TS parity tests**; **ZERO automated PhysioNet/TUH regression tests**.
- **Hardware (`hardware/tests/`, 5 files):** 31 pytest tests; **ZERO C++ firmware compile/unit tests**.
- **Web Frontend (`client/`):** **0 unit, component, or Playwright E2E tests** (only ad-hoc screenshot scripts under `scripts/`).
- **QA Tooling:** **0** ESLint/Prettier across JS/TS (`hardware/pyproject.toml` has `ruff` only), **0** coverage reporting (`@vitest/coverage-v8` only transitive in lockfile), **0** load/perf scripts (`k6`/`autocannon`/`locust`).
- **CI/CD (`.github/workflows/`):** Only `deploy-pages.yml` and `build-android-apk.yml` (`push: main` / `workflow_dispatch`). **ZERO `pull_request` triggers, ZERO `vitest`/`pytest`/`server+client typecheck`, ZERO `npm audit`/SAST/CodeQL/secret scans.**

---

## 10. Infrastructure & Deployment Audit

- **Production Readiness:** **NOT READY** for public internet release.
- **Missing Pillars (Verified Absent):**
  - Zero `Dockerfile`, `docker-compose*`, `nginx*`, `Caddyfile`, `traefik*`, Terraform/K8s/PaaS manifests.
  - Zero TLS/HTTPS termination or custom domain/DNS configuration (only ephemeral tunnels & static GitHub Pages).
  - Zero Object Storage (S3/Cloudflare R2/GCS/MinIO); local disk holds `server/data/db` (~94.35 MB, 1,999 files), `server/uploads` (60 files, ~4.2 KB), `server/storage/verification_docs` (317 files, ~48.4 KB), `server/storage/state` (2 JSON files, ~9.0 KB).
  - Zero `pg_dump`, WAL archiving, PITR, backup schedules, restore drills, or DR documentation (RPO/RTO undefined).
  - Zero structured logging (`pino`/`winston`/`morgan`), request correlation IDs, Sentry, Prometheus/OTel metrics, uptime alerting, or Redis distributed store.
  - Shallow `GET /api/health` (`app.ts:109-111`) returns static `{ status: 'ok' }` with no PostgreSQL `SELECT 1` or disk check.
- **Launcher & Node-RED Risks:**
  - `start_unified_server.py:537-541, 738-786, 483-488` enables public tunneling **by default** (`not args.no_share`), runs dev servers (`tsx watch`, `vite`), and prints seeded account usernames + shared password to stdout.
  - `share_public.bat:14, 18` commits a hardcoded public IPv4 (`<redacted-public-ipv4>`) into tracked git source.
  - `node_red/settings.js:23-30, 64-65` exposes `httpNodeCors: origin: '*'`, zero `httpNodeAuth`/`adminAuth`, and unguarded default secrets.
- **Env Documentation Gap:** `server/.env.example` documents only 9 of 21 server env vars; zero `.env.example` files in `client/`, `qeeg_service/`, or `node_red/`.

---

## 11. Verified Findings with Evidence

### 11.1 Direct Verification of the 15 Preliminary Findings

| Prelim # | Preliminary Claim | Verdict | Finding ID | Severity |
| :-: | :--- | :---: | :---: | :---: |
| 1 | EEG datasets & community data stored in JSON files instead of PostgreSQL | **Confirmed** | `F-01` | `High` |
| 2 | Access history may be truncated | **Confirmed** | `F-02` | `High` |
| 3 | Consent and de-identification mechanisms may be insufficient | **Confirmed** | `F-03` | `Critical` |
| 4 | Production CORS/CSRF may allow tunneling domains | **Confirmed** | `F-04` | `High` |
| 5 | Sensitive API endpoints may lack sufficient authorization | **Confirmed** | `F-05`–`F-09` | `Critical`/`High` |
| 6 | Some routes may bypass rate limiting | **Confirmed** | `F-10` | `High` |
| 7 | Admin verification changes may bypass audit logging | **Confirmed** | `F-11` | `High` |
| 8 | Python and TypeScript DSP implementations may produce inconsistent results | **Confirmed** | `F-12` | `Critical` |
| 9 | CSV uploads may be silently truncated | **Confirmed** | `F-13` | `High` |
| 10 | Raw EEG data may be discarded after processing | **Confirmed** | `F-14` | `High` |
| 11 | `T3`/`T4` channels may be removed during channel mapping | **Confirmed** | `F-15` | `High` |
| 12 | React components may be excessively large | **Confirmed** | `F-16` | `High` |
| 13 | Error Boundaries may be missing | **Confirmed** | `F-17` | `High` |
| 14 | Backup and recovery infrastructure may be incomplete | **Confirmed** | `F-18` | `Critical` |
| 15 | CI/CD may not execute automated tests | **Confirmed** | `F-19` | `Critical` |

### 11.2 Detailed Finding Register (With New Findings Discovered During Audit)

- **`F-01` | Persistence | `High` | `Confirmed` — Flat JSON Stores for EEG Vault & Communities (Non-Transactional Dual-Write)**
  - **Affected:** EEG Vault, Consent ACL, Communities, `POST /api/qeeg/save-to-platform`
  - **Evidence:** `server/src/modules/eeg/eeg-access.service.ts:46-84,218-252` (`eeg_datasets.json`, 4,976 B); `server/src/modules/communities/communities.service.ts:47-94,225-227` (`communities.json`, 4,064 B); `server/src/modules/qeeg/qeeg.routes.ts:381-420`.
  - **Explanation:** In-memory `Map`s persisted via `pid+uuid` temp file + `renameSync` (unique temp names, so no temp collision — **nuance vs preliminary note**), but **no mutex lock**, silent `catch` swallows write failures, disabled in `NODE_ENV=test`, non-UUID seed IDs, and `save-to-platform` dual-writes JSON + Postgres without rollback.
  - **Impact:** Split-brain on multi-instance scale, lost writes on disk errors, orphan records if DB insert fails.
  - **Remediation:** Migrate to normalized PostgreSQL tables inside a single `prisma.$transaction`.

- **`F-02` | Governance / Audit | `High` | `Confirmed` — Silent Truncation of EEG Access History**
  - **Affected:** EEG Sharing & Access History (`GET /api/eeg-datasets/*`, `EEGHubPage.tsx:1021-1065`)
  - **Evidence:** `eeg-access.service.ts:45` (`MAX_ACCESS_HISTORY_ENTRIES = 100`), `:58-67` (`capAccessHistory`, `appendAccessHistory`), `:396-404`.
  - **Explanation:** Every non-owner `GET /:id` prepends `DATASET_ACCESSED` and truncates `accessHistory.length = 100`, silently discarding oldest `DATASET_REGISTERED`, `CONSENT_GRANTED`, and `CONSENT_REVOKED` entries with no pagination or UI warning.
  - **Impact:** Compliance failure and irreversible loss of consent provenance.
  - **Remediation:** Move to append-only PostgreSQL `EegAccessAuditLog` protected by immutability trigger with cursor pagination.

- **`F-03` | Governance / Privacy | `Critical` | `Confirmed` — Insufficient Consent, De-identification & Commercial Resale Controls**
  - **Affected:** EEG Vault, Neural DB, Data Bank
  - **Evidence:** `eeg-access.service.ts:8-15,264-275`; `QeegStudioPanel.tsx:1944,2057,2111,2877`; `neural-db.schemas.ts:22,48-50`; `databank.schemas.ts:10,26`; `databank.service.ts:115-138`.
  - **Explanation:** `ConsentedProfessionalEntry` lacks `expiresAt`, `version`, `scope`, `purpose`, `irbApprovalId`; `isDataOwner`/`hasActiveConsent` match mutable `username`; `deidentifiedConfirmed` is **pre-checked `true`** in Web UI and unverified server-side (zero PHI scrubber/EDF header stripping); `DataBankListing` never verifies patient consent for `datasetId` resale or CSV PHI safety.
  - **Impact:** Unauthorized PHI leakage, non-consented commercial resale, regulatory non-compliance.
  - **Remediation:** UUID-only ACLs, scoped/expiring versioned consent ledger, default-`false` explicit opt-in, automated PHI scrubber, and resale-consent gate.

- **`F-04` | Security (CORS/CSRF) | `High` | `Confirmed` — Tunnel Wildcards Trusted in Production CORS/CSRF**
  - **Affected:** Express CORS/CSRF (`app.ts:70-81`), `qeeg_service/app.py:228-234`, `node_red/settings.js:27-30`
  - **Evidence:** `server/src/middleware/csrf.ts:25-65` (`isAllowedOrigin`).
  - **Explanation & Repro:** No `NODE_ENV === 'production'` check exists; `.trycloudflare.com`, `.loca.lt`, `.ngrok-free.app`, `.ngrok.app`, `.ngrok.io`, `.pinggy.io`, `.pinggy.link`, `localhost`, `127.0.0.1`, and `x-forwarded-host` are unconditionally trusted. Sending `Origin: https://evil.trycloudflare.com` returns `Access-Control-Allow-Credentials: true` and bypasses Origin CSRF checks on `/api/auth/login` (Login CSRF). Sub-services allow `origin: '*'`.
  - **Remediation:** Gate tunnel/loopback wildcards and `x-forwarded-host` strictly to `!isProduction`; tighten CORS on `:8001` and `:1880`.

- **`F-05` | Authorization (IDOR) | `Critical` | `Confirmed` — Mass Patient Consultation Leak (`scope='all'` Default)**
  - **Affected:** `GET /api/consultations`
  - **Evidence:** `consultations.routes.ts:16-21`, `consultations.schemas.ts:13`, `consultations.service.ts:118-149,231-360`.
  - **Explanation & Repro:** Any basic authenticated `USER` calling `GET /api/consultations` (default `scope='all'`) receives up to 80 other patients' tickets including `symptomSummary`, `urgentRedFlag`, biomarkers, and replies. Furthermore, `POST /claim` and `POST /replies` allow non-clinician `RESEARCHER`/`RESEARCH_STUDENT` profiles, and `replyToConsultation` allows replying to another clinician's `CLAIMED` ticket. Also missing cancel/refund endpoint (`lockedCredits` stranded).
  - **Remediation:** Default `GET /` to `scope='mine'`, gate `queue`/`all` strictly to verified `DOCTOR`/clinicians, lock ticket claims to assignee, and add cancel/refund endpoint.

- **`F-06` | Authorization | `High` | `Confirmed` — Unauthenticated Professional Credential & Admin Note Leak**
  - **Affected:** `GET /api/search?category=professionals`
  - **Evidence:** `search.routes.ts:15-18`, `search.service.ts:48-82`.
  - **Explanation:** Public route (no `requireAuth`) queries `ProfessionalProfile` without `verificationStatus: 'VERIFIED'` filter and without restricted `select`, exposing `UNVERIFIED`/`PENDING`/`REJECTED` profiles, `licenseOrOrcidNumber`, and internal admin `verificationNote`.
  - **Impact:** Public enumeration of applicant license numbers and rejection reasons.
  - **Remediation:** Filter `verificationStatus: 'VERIFIED'` and project only public profile fields.

- **`F-07` | Authorization (IDOR) | `High` | `Confirmed` — Neural DB Bulk Export, Listing & Self-Verification Bypass**
  - **Affected:** `GET /api/neural-db/{samples,export}`, `POST /api/neural-db/samples`, `PATCH /api/neural-db/samples/:id/verify`
  - **Evidence:** `neural-db.routes.ts:14,21-56`, `neural-db.service.ts:185-214,222-224,293-314,324-423`.
  - **Explanation:** Unlike `GET /samples/:id` (owner or verified pro), `GET /samples` and `GET /export` require only `requireAuth` — any basic `USER` can dump the entire dataset (CSV/JSONL). `PATCH /:id/verify` omits self-verification check (`uploaderId === verifierId`) and allows researchers/students to verify stroke labels.
  - **Remediation:** Gate list/export to verified pros/owners/approved DUAs, enforce anti-self-verification and clinical specialty roles, add export audit logs.

- **`F-08` | Business Logic / Auth | `High` | `Confirmed` — Admin Redemption Double-Benefit (`REJECT` → `FULFILL`) & No Anti-Self-Approval**
  - **Affected:** `POST /api/admin/rewards/redemptions/:id/decision`
  - **Evidence:** `rewards.service.ts:345-447`.
  - **Explanation:** `adminReviewRedemption` lacks state-machine transition validation and `redemption.userId === adminId` guard. Rejecting refunds credits (`:370-410`), and subsequently marking `FULFILL` succeeds without re-debiting credits.
  - **Remediation:** Enforce valid terminal states (`PENDING → APPROVED/FULFILLED/REJECTED` only), optimistic `where: { status }`, and anti-self-approval.

- **`F-09` | Authorization / Exposure | `High` | `Confirmed` — Unauthenticated qEEG Compute, Production OCR Failure Header & Draft Contribution Leak**
  - **Affected:** `/api/qeeg/*`, `POST /api/verifications`, `GET /api/contributions/publications`, `POST /api/payments/topup-orders/:orderCode/simulate-paid`
  - **Evidence:** `qeeg.routes.ts:248-379` (no `requireAuth`); `verification.routes.ts:37` + `ocr.service.ts:180-182` (`x-simulate-ocr-failure: true` unguarded in prod); `contributions.service.ts:245-272` (`SUBMITTED`/`UNDER_REVIEW` + reviews leaked); `payments.service.ts:59-64` (`_userRole` ignored when sandbox enabled).
  - **Remediation:** Require auth + quotas on `/api/qeeg/*`; gate `x-simulate-ocr-failure` to `NODE_ENV === 'test'`; filter `publications` to published states only; restrict `simulate-paid` to `ADMIN`/non-prod.

- **`F-10` | Security (Availability) | `High` | `Confirmed` — Rate Limiting Bypasses & Missing Route-Specific Limiters**
  - **Affected:** `/uploads`, `/clinical-workstation`, `/api/devices/ingest/*`, `/ws/hardware`, financial/upload/compute endpoints
  - **Evidence:** `app.ts:93-107`, `rateLimit.ts:11-32`, `payments.routes.ts:22`, `rewards.routes.ts:28,41`, `consultations.routes.ts:23-45`, `databank.routes.ts:28,35`, `qeeg.routes.ts:285-381`, `verification.routes.ts:30`.
  - **Explanation:** Pre-limiter mounts bypass `globalLimiter` completely; FinTech/escrow/qEEG/upload routes lack `financialLimiter`/`writeLimiter`; `MemoryStore` is single-process only.
  - **Remediation:** Add dedicated ingest/static/WS rate limiters, attach route-specific limiters to all mutations/compute, adopt Redis store.

- **`F-11` | Audit Logging | `High` | `Confirmed` — Legacy Admin Verification Bypass & Missing Platform Audit Trails**
  - **Affected:** `PATCH /api/admin/verifications/:id`, Auth, Rewards, Moderation, Payments Webhook, Neural DB Export, Devices
  - **Evidence:** `moderation.routes.ts:42-48` → `professional.service.ts:78-119` (no `VerificationAuditLog`, no `VerificationRequest` update); `rewards.service.ts:272-317` (`void adminId;`); `auth.service.ts`, `moderation.service.ts:69-107`, `payments.service.ts:364-570`, `neural-db.service.ts:324-423`, `devices.service.ts:764-923`.
  - **Remediation:** Remove/redirect legacy endpoint through `verification.service.ts` and introduce an append-only platform `AuditLog` table.

- **`F-12` | EEG Signal Integrity | `Critical` | `Confirmed` — Python vs TypeScript DSP & `featureVector80` Incompatibility**
  - **Affected:** Dual qEEG engine, `NeuralTrainingSample`, `NeuralDatabasePanel.tsx:38-43`, `case_ads1299_hardware`
  - **Evidence:** `qeeg_service/app.py:401-424,733-795,1159-1396,1419-1671,1896-1899` vs `qeeg-dsp.engine.ts:389-509,567-680,780-792,817-887,1414-1792`.
  - **Explanation:** Incompatible `featureVector80` starting at index **7**, different filter orders/cutoffs, `wPLI` band (`1–13 Hz` 7 pairs vs `1–30 Hz` 5 pairs), Welch bin width (`0.5` vs `0.98 Hz`), CUSUM cutoff (`3.5` vs `3.2`), topomap algorithm, and synthetic sine fallback for `case_ads1299_hardware`.
  - **Impact:** Silent ML training dataset corruption during Python `:8001` outages; inconsistent triage metrics.
  - **Remediation:** Make Python single authoritative engine (or achieve bit-for-bit parity), add `engineSource` + `featureSchemaVersion` columns, block mixed exports.

- **`F-13` | EEG Data Integrity | `High` | `Confirmed` — Silent CSV Truncation & No Clinical Format Support**
  - **Affected:** Web CSV upload, DataBank CSV upload, Server/Python/TS parsers
  - **Evidence:** `QeegStudioPanel.tsx:2365-2366` (`350_000` chars), `DataBankMarketplacePanel.tsx:192-193` (`120_000` chars), `qeeg-dsp.engine.ts:2078` (`15_000` rows), `app.py:2439-2441` (`sfreq * 30.0`), `app.ts:84` (`2mb` JSON). Zero EDF/BDF/FIF/MAT/XDF parsers.
  - **Impact:** Long recordings silently lose tail data mid-line without notifying users or physicians.
  - **Remediation:** Replace silent slicing with explicit validation/rejection, streaming multipart upload, and EDF+/BDF parser (`pyedflib`/MNE).

- **`F-14` | EEG Storage Lifecycle | `High` | `Confirmed` — Raw EEG Discarded, Schema Cap Mismatch & Zero Checksums/Deletion**
  - **Affected:** `POST /api/qeeg/analyze-csv`, `save-to-platform`, `NeuralTrainingSample`, `DeviceRecordingSession`
  - **Evidence:** `qeeg.routes.ts:240-244` (`2,000` pts) vs `neural-db.schemas.ts:43-47` (`1,000` pts); `devices.service.ts:322-326` (`120` rows/`16 KB`); `hardware.ws.ts:11` (`2,000` RAM samples). Zero SHA-256 on EEG data; zero deletion/retention endpoints.
  - **Remediation:** Archive immutable raw EEG files in object storage with SHA-256 provenance, unify caps, add deletion/retention APIs.

- **`F-15` | EEG Signal Mapping | `High` | `Confirmed` — Silent `T3`/`T4` Channel Dropping & Slot Misassignment Risk**
  - **Affected:** 8-channel hardware streams (`devices.service.ts:37`, `node_red/flows.json:527`) entering qEEG
  - **Evidence:** `app.py:88,673-699`, `qeeg-dsp.engine.ts:222,2128-2182` (`ACTIVE_HARDWARE_CHANNELS` = 6 slots `F3,F4,C3,C4,O1,O2`).
  - **Impact:** Temporal electrodes `T3`/`T4` are dropped—or worse, misassigned into a missing primary channel slot.
  - **Remediation:** Expand canonical montage mapping to preserve `T3`/`T4` explicitly with strict name-based binding (no blind positional overwrite).

- **`F-16` | Frontend Maintainability | `High` | `Confirmed` — Oversized Monolithic React Components (30 Files > 300 Lines)**
  - **Evidence:** `QeegStudioPanel.tsx` (`4,620` L), `HardwareDevicePanel.tsx` (`1,809` L), `RewardsPage.tsx` (`1,709` L), `AdminPage.tsx` (`1,689` L), `BrainWaveformViewer.tsx` (`1,612` L), `ConsultationsPage.tsx` (`1,457` L), etc.
  - **Remediation:** Decompose into focused domain modules/hooks + shared `packages/contracts/`.

- **`F-17` | Frontend Resilience | `High` | `Confirmed` — Zero React Error Boundaries**
  - **Evidence:** `0` matches for `ErrorBoundary|componentDidCatch|getDerivedStateFromError|errorElement` across `client/src/`.
  - **Remediation:** Add root and route/panel-level Error Boundaries around complex EEG visualizations.

- **`F-18` | Infrastructure / Operations | `Critical` | `Confirmed` — Missing Containers, TLS Proxy, Object Storage, Backups, DR & Observability**
  - **Evidence:** Absent `Dockerfile`, `docker-compose`, `nginx`/`Caddyfile`, S3/R2, `pg_dump`/PITR, `pino`/Sentry/OTel/Redis; static `/api/health` (`app.ts:109-111`); `embedded-postgres` in `devDependencies`; `start_unified_server.py` default-on public tunnel printing demo creds; hardcoded public IP in `share_public.bat:14`; missing `qeeg_service/requirements.txt`; `sklearn 1.8.0` vs `1.9.1` mismatch.
  - **Remediation:** Build containerized deployment stack, TLS proxy, object storage, automated backups + restore drill, deep healthcheck, structured logging + alerts, opt-in tunnels.

- **`F-19` | QA / CI/CD | `Critical` | `Confirmed` — Zero Automated Tests in CI, Zero Frontend/Device Tests & Zero Linting**
  - **Evidence:** `.github/workflows/{deploy-pages,build-android-apk}.yml` lack `pull_request` trigger and skip `vitest`/`pytest`/`server+client typecheck`/SAST. `0` tests in `client/`, `0` device/WS tests in `server/tests/`, `0` Python↔TS parity tests, `0` ESLint/Prettier/coverage/load tests.
  - **Remediation:** Add PR CI gate running typecheck, lint, Vitest (ephemeral Postgres), pytest, `npm audit`, and add device/WS/parity/E2E specs.

- **`F-20` | Database Integrity | `High` | `Confirmed` — Raw SQL Drift, Cascade Audit Wipe & Trigger Deadlock**
  - **Evidence:** `schema.prisma:378,607,630,655`; migrations `20261024121944`, `20261118100000` (5 CHECKs + `trg_immutable_credit_transaction`).
  - **Impact:** `db push` loses financial guards; deleting a reviewer deletes immutable audit/review rows; deleting a user with ledger history fails at runtime.
  - **Remediation:** Enforce `migrate deploy` only; switch audit actor FKs to `Restrict`/`SetNull`; implement anonymization instead of hard user delete.

- **`F-21` | Database Concurrency | `High` | `Confirmed` — TOCTOU Races in Consultations, Contributions, Verification & Neural DB**
  - **Evidence:** `consultations.service.ts:289-463`, `contributions.service.ts:326-449`, `verification.service.ts:297-377`, `neural-db.service.ts:230-291`.
  - **Remediation:** Wrap state reads + transitions inside `$transaction` with `FOR UPDATE` or optimistic status `where` clauses; clean up disk files on tx rollback.

- **`F-22` | Security (Secrets / WS / Files) | `High` | `Confirmed` — Raw `apiKey` in WS Query URL, Node-RED Defaults, Webhook Replay & File Gaps**
  - **Evidence:** `devices.service.ts:794` (`?key=...` logged by `app.ts:63`); `hardware.ws.ts:324-327` (unconditional `x-forwarded-for`); `node_red/settings.js:23-24,64-65` (unguarded defaults); `payments.service.ts:341-362` (no webhook timestamp window + `JSON.stringify` fallback); `upload.ts:24` (disk before magic-bytes); `uploadVerification.ts:56-58` (4-byte `%PDF` only, no EXIF strip); `fileSecurity.ts` (JPEG-only EXIF strip).
  - **Remediation:** Move WS device auth to headers only, mask query params in logs, add webhook timestamp HMAC, buffer/validate uploads in memory, strip PNG/WebP/verification metadata, add production guards to `node_red/settings.js`.

- **`F-23` | Verification OCR | `Medium` | `Confirmed` — Heuristic UTF-8 Regex OCR Only**
  - **Evidence:** `server/src/modules/verification/ocr.service.ts:91-163,266,283`.
  - **Remediation:** Integrate real OCR engine (Tesseract/cloud OCR) or explicitly treat raster uploads as manual-review queue.

- **`F-24` | Database Performance | `Medium` | `Confirmed` — 21 Unindexed FKs, Unindexed `apiKeyHash`, Unbounded `findMany` & Over-Fetched Blobs**
  - **Evidence:** `schema.prisma` (21 FKs + `HardwareDevice.apiKeyHash`; redundant `CreditWallet.userId`); `databank.service.ts:68-85` (loads 1.8 MB `payloadCsvJson` even when redacted); `community-insights.service.ts:4-49`; `neural-db.service.ts:329`; zero `pg_trgm` GIN indexes; 70 naive `TIMESTAMP(3)` columns.
  - **Remediation:** Add targeted indexes, `select` projections excluding `payloadCsvJson` in list views, cursor pagination, `pg_trgm` indexes, and migrate timestamps to `TIMESTAMPTZ`.

- **`F-25` | Frontend Correctness & UX | `Medium` | `Confirmed` — Wallet Cache Drift, Missing Fetch Timeout/SSE Errors, `AdminPage` Silent Errors & A11y**
  - **Evidence:** `DataBankMarketplacePanel.tsx:80` vs `AppShell.tsx:330` vs `ProfessionalDashboardPage.tsx:84`; `client/src/api/client.ts` (no `AbortSignal.timeout`); `useRealtimeEvents.ts` (no `es.onerror`); `AdminPage.tsx:665-711,1196,1726,1747` (ignored `isError`, `prompt`/`alert`, missing ARIA dialog/focus trap); `QeegStudioPanel.tsx:1262` (missing `noopener,noreferrer`).
  - **Remediation:** Centralize query key factory, add default fetch timeout, surface SSE status, wire `AdminPage` error UI + accessible modal dialogs.

- **`F-26` | Validation & Error Handling | `Medium` | `Confirmed` — Missing Zod Validation on 10 Routes, Unmapped Prisma Codes & `process.env` Bypass**
  - **Evidence:** `notifications.routes.ts:12`, `moderation.routes.ts:24`, `verification.routes.ts:81-82`, `contributions.routes.ts:81-82`, `rewards.routes.ts:23`, `admin-rewards.routes.ts:48,63`, `payments.routes.ts:25-29,108`, `devices.routes.ts:142-143`, `neural-db.routes.ts:23`, `qeeg.routes.ts:331-334`; `errorHandler.ts` (missing `P2003`/`P2023`/`P2000`); `payments.service.ts:46,63`.
  - **Remediation:** Apply strict Zod query schemas across all routes, handle remaining Prisma errors cleanly, centralize all env reads in `env.ts` and `.env.example`.

---

## 12. Production Risks & Blockers

**Hard Blockers (Must resolve before ANY public Web launch):**
1. **`F-05`, `F-06`, `F-07`, `F-08`, `F-09`** — Unauthorized access to patient consultations, unverified professional licenses/notes, bulk Neural DB exports, double-benefit redemption flaw, and unauthenticated qEEG compute.
2. **`F-04`** — Production CORS/CSRF allowing attacker-controlled public tunnel origins with credentials.
3. **`F-03` & `F-02` & `F-01`** — Flat-JSON consent store, truncated audit trail (`100` cap), pre-checked `deidentifiedConfirmed`, and non-consented DataBank resale path.
4. **`F-18`** — Zero TLS reverse proxy, zero containers, zero backup/PITR/restore, zero monitoring, `embedded-postgres` in `devDependencies`, and default-on public dev tunnels.
5. **`F-12`** — Mixed incompatible `featureVector80` arrays in `NeuralTrainingSample` and synthetic `case_ads1299_hardware` provenance mismatch.
6. **`F-19`** — Zero automated CI tests gating `main`.

---

## 13. Overall System Health Assessment

| Dimension | Health Rating | Summary |
| :--- | :---: | :--- |
| **Core Web App UX & Visual Architecture** | **Good (7/10)** | Modern React 19 UI, clean Dual-Mode design system, working lazy routes, memoized waveform/topomap viewers; held back by mega-components, missing Error Boundaries, and `AdminPage` UX gaps. |
| **Core Auth & FinTech Ledger Engineering** | **Strong Foundation (7.5/10)** | Opaque hashed sessions, CSRF tokens, deterministic locking, HMAC-chained immutable ledger, VietQR TTL. Needs MFA/reset, redemption FSM fix, and replay timestamp. |
| **API Authorization & Data Privacy** | **Weak (3.5/10)** | Multiple high/critical access-control oversights (`consultations`, `search`, `neural-db`, `qeeg`, legacy verify) and flat-JSON consent governance. |
| **EEG Data & qEEG Reliability** | **Prototype (4/10)** | Promising DSP/hardware integration, but CSV truncation, dropped `T3`/`T4`, no raw archive, and incompatible Python↔TS `featureVector80` prevent research/clinical trust. |
| **Database & Persistence Integrity** | **Fair (5.5/10)** | Well-modeled 35-table relational core, undermined by flat JSON sidecars, unindexed FKs, TOCTOU races, and raw-SQL drift risk. |
| **Testing, CI/CD & Production Ops** | **Weak (3/10)** | Good local server/Python/hardware tests, zero CI automation, zero frontend tests, zero production deployment/backup/observability stack. |

---

## 14. Items Requiring Further Investigation

1. **PostgreSQL Server Vitest Suite:** Could not run during this audit because `127.0.0.1:5432` was stopped. Execute `npm.cmd test -w server` against `pbl4_web_test` once PostgreSQL is started to confirm current pass/fail counts.
2. **Physical Hardware-in-the-Loop (HIL):** Verify live ESP32 + TI ADS1299 streaming over `/ws/hardware`, Node-RED `:1880`, and UART `COM11` @ `921600` bps, including packet loss, `loff_p` lead-off reliability, and battery telemetry accuracy.
3. **Production `stroke_3class_production_model.joblib` Reproducibility:** Determine whether the model should be re-trained under `scikit-learn 1.9.1` or pinned to `1.8.0` in a new `qeeg_service/requirements.txt`, and clarify fate of the absent `94 MB` `hospital_grade_n1_3state_bundle.joblib`.
4. **GDPR / Vietnam Decree 13/2023 Compliance Alignment:** Legal/privacy review reconciling `trg_immutable_credit_transaction` retention requirements with user right-to-erasure/anonymization workflows.
5. **External Model Generalization (LODO `0.451`):** Multicenter benchmark shows strong site shift on TUH/Figshare/HEFMI; confirm product positioning keeps all qEEG outputs explicitly labeled as experimental research aids.
6. **Repository Hygiene (`Paper/` & `releases/NeuroLink-Mobile.apk`):** Decide whether untracked `Paper/` belongs in a separate repo and whether binary APKs should be removed from git history.

---

## Executive Closing Lists

### Top 10 Most Important Findings
1. **`F-05` (`Critical`)** — `GET /api/consultations` defaults to `scope='all'`, exposing all patients' triage tickets to any logged-in user.
2. **`F-03` (`Critical`)** — Consent lacks expiry/scopes/IRB, `deidentifiedConfirmed` is pre-checked `true`, zero PHI scrubber, DataBank allows resale without owner consent.
3. **`F-12` (`Critical`)** — Python vs TS fallback write incompatible `featureVector80` arrays into the same `NeuralTrainingSample` table; TS fakes `case_ads1299_hardware`.
4. **`F-18` (`Critical`)** — No Docker, TLS reverse proxy, object storage, `pg_dump`/PITR backups, monitoring, or Redis; default-on public dev tunnel.
5. **`F-19` (`Critical`)** — Zero automated CI tests, no `pull_request` workflow, zero Web frontend tests, zero ESLint/Prettier.
6. **`F-04` (`High`)** — `csrf.ts:isAllowedOrigin()` trusts wildcard public tunnel domains with `credentials: true` even in production.
7. **`F-06` (`High`)** — Unauthenticated `GET /api/search?category=professionals` leaks unverified license numbers and admin verification notes.
8. **`F-07` (`High`)** — `GET /api/neural-db/{samples,export}` bypass verified-pro/owner gating; `PATCH /:id/verify` permits self-verification.
9. **`F-01` & `F-02` (`High`)** — Flat JSON `eeg_datasets.json` / `communities.json` outside Postgres with silent `accessHistory` truncation at 100 entries.
10. **`F-13`, `F-14`, `F-15` (`High`)** — Silent CSV truncation (`350 KB` / `120 KB` / `15k` rows / `30s`), discarded raw EEG, no checksums, and dropped/misassigned `T3`/`T4`.

### All Critical and High Severity Issues
- **Critical:** `F-03`, `F-05`, `F-12`, `F-18`, `F-19`
- **High:** `F-01`, `F-02`, `F-04`, `F-06`, `F-07`, `F-08`, `F-09`, `F-10`, `F-11`, `F-13`, `F-14`, `F-15`, `F-16`, `F-17`, `F-20`, `F-21`, `F-22`

### Features Ready for Web Release *(after P0 infra/security hardening)*
- Cookie-based authentication (`login`/`register`/`logout`/`change-password`, opaque SHA-256 sessions).
- Core social feed, posts, comments, likes, follows, 1-to-1 DMs, and deduplicated notifications.
- Multi-bucket HMAC-chained `CreditWallet` & `CreditTransaction` ledger + VietQR 3-minute countdown (`sandbox` disabled in prod).
- Core 6-state credential verification dossier UI & private UUID download integrity check (after disabling `x-simulate-ocr-failure` & legacy bypass).
- Personal `self-service` health check-ins and work-plan blocks.

### Features Requiring Further Validation
- Python qEEG ML classification (`stroke_3class_production_model.joblib`, `LODO 0.451–0.486`, sklearn version drift).
- Live ESP32 + TI ADS1299 hardware streaming, WebSocket `/ws/hardware`, Node-RED `:1880` gateway, and clinical PDF generation on Linux.
- Heuristic credential OCR (`ocr.service.ts`) on real scanned hospital licenses/degrees.
- `server/tests/` Vitest suite against a running `pbl4_web_test` PostgreSQL instance.

### Features That Should NOT Be Publicly Exposed Yet
- `GET /api/consultations` (`scope='all'` / `queue`), `GET /api/search?category=professionals`, `GET /api/neural-db/{samples,export}`, and unauthenticated `/api/qeeg/analyze-csv`.
- `DataBank` commercial resale of user-uploaded EEG records (no patient consent verification or PHI scrubbing).
- `POST /api/payments/topup-orders/:orderCode/simulate-paid` (keep strictly disabled in production).
- Legacy `PATCH /api/admin/verifications/:id` and `x-simulate-ocr-failure` header.
- Node-RED `:1880` editor/HTTP endpoints, Python FastAPI `:8001`, PostgreSQL `:5432`, and `start_unified_server.py` public tunnels.
- Any clinical diagnostic/triage claims derived from automated qEEG outputs.

### Recommended Next Steps (Audit Only — Not Implemented)
1. **Immediate Security & Privacy Patch Sprint:** Close `F-04`–`F-11` and `F-22` (CORS tunnel gate, `consultations`/`search`/`neural-db`/`qeeg` auth, redemption FSM, remove legacy verify bypass, add rate limiters, mask WS query key, add Zod schemas).
2. **Data Integrity & CI Gate Sprint:** Fix `F-12`, `F-13`, `F-15`, `F-19` (tag `engineSource`+`featureSchemaVersion`, align Python↔TS DSP, preserve `T3`/`T4`, eliminate silent CSV slicing, add `pull_request` CI running typecheck + Vitest + pytest + `npm audit`, pin `qeeg_service/requirements.txt`).
3. **Production Web Foundation Sprint:** Fix `F-18`, `F-01`, `F-02`, `F-20`, `F-21` (Dockerfile + Caddy/Nginx TLS + managed Postgres + S3/R2 object storage for raw EEG/uploads/docs + automated `pg_dump`/PITR + structured logging/Sentry/Redis + deep `/api/health`; migrate JSON stores into PostgreSQL with append-only consent & audit tables).
4. **Biomedical Governance & Maintainability Sprint:** Fix `F-03`, `F-14`, `F-16`, `F-17`, `F-23`–`F-25` (scoped/expiring consent + IRB + automated PHI scrubber + EDF+/BIDS ingestion, Error Boundaries, wallet query-key unification, `AdminPage` error/ARIA fixes, split mega-components, add frontend/device/parity tests).

---
*End of Read-Only Web System Audit.*
