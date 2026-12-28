# NeuroLink V1.1 — API, Service & Data Architecture Map

**Target Repository**: `D:\Antigravity\Neurolink_V1.1`  
**Git Baseline**: `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`  
**Runtime Note**: Full-stack multi-service execution has been verified locally on `127.0.0.1` loopback (`DEP-4D`); **Docker/Caddy/VPS runtime is `NOT PERFORMED`** and **`PRODUCTION_READINESS = NOT APPROVED`**.

---

## 1. Component Responsibility Map

| Component | Path / Runtime | Primary Responsibility | Verified Current Constraints |
| :--- | :--- | :--- | :--- |
| **React SPA** | [`client/`](file:///D:/Antigravity/Neurolink_V1.1/client/package.json) (`:8080` Nginx in Compose) | React `19.3.1` + Vite `8.3.5` + Tailwind `4.3.3` + TanStack Query UI; built with `VITE_API_BASE_URL=/api` and `VITE_STATIC_HOST=""` for full-stack staging. | Landing-only GitHub Pages uses `VITE_STATIC_HOST=true`; `client/` has `0` React component tests beyond [`hardwareIntegration.test.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareIntegration.test.ts). |
| **Caddy Reverse Proxy** | [`Caddyfile`](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile) (`:80` / `:443`) | Edge TLS terminator, security headers, route-scoped SPA CSP, `35MB` API / `1MB` SPA body limits, zero-buffered SSE & WS proxying, edge `403` block on `/api/devices/ingest*`. | Not yet runtime-tested or validated via `caddy validate`; `/api/devices/gateway/verify-auth` relies on `x-nodered-secret` (no edge `403` rule yet). |
| **Express Backend API** | [`server/src/app.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts) (`:4000`) | Express `5.3.0` REST API, `pbl4_sid` cookie/CSRF/RBAC enforcement, Prisma ORM, `/ws/hardware` WS gateway, `/api/realtime/stream` SSE bus, local file serving, qEEG proxy/semaphore. | `CommandTracker`, `GatewayEpochTracker`, and `realtimeBus` are single-instance in-memory stores. |
| **PostgreSQL Database** | [`server/prisma/schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) (`:5432`) | PostgreSQL `16` relational store (`42` models, `33` enums, `9` migrations) for users, sessions, social graph, verification, fintech ledger, consultations, neural DB, devices, and Phase 5A governance tables. | Local dev DB `pbl4_web` remains at Migration #8; cross-table FKs to `EegDataset` remain commented out (`schema.prisma:1129-1134`). |
| **JSON State Store** | [`server/src/modules/state-store/`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) | Default active persistence backend (`STATE_STORE_BACKEND=json`) storing `eeg_datasets.json` and `communities.json` on disk via repository abstraction (`json` \| `shadow_verify` \| `postgres`). | **`F-001`**: [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) blocks `postgres` when `NODE_ENV=production`. |
| **FastAPI qEEG Service** | [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) (`:8001`) | Python `3.12` FastAPI signal processing (6-ch TI ADS1299, 19-electrode interpolation, biomarkers, 3-class stroke ML, ReportLab PDF export) guarded by `X-Qeeg-Internal-Token`. | [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L75) hardcodes `C:/Windows/Fonts/arial.ttf`, breaking Vietnamese PDF diacritics on Linux. |
| **TS DSP Fallback** | [`qeeg-dsp.engine.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts) | In-process TypeScript DSP fallback when Python qEEG circuit breaker/upstream fails (`QEEG_ALLOW_TS_FALLBACK=true`). | Disabled by default (`QEEG_ALLOW_TS_FALLBACK=false` in [`env.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L49)); pure DSP heuristics with zero ML weights; diverges from Python DSP. |
| **Node-RED Gateway** | [`node_red/`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) (`:1880`) | Node-RED `5.0.12` IoT visual gateway with baked read-only `settings.js` & `flows.json` (`0444`); bridges binary/JSON device frames to Express using `x-nodered-secret`. | Stateless image-baked config in Docker (`read_only: false` for `.config.*.json`); admin UI disabled in staging. |
| **File Storage vs `S3_COMPATIBLE`** | Local disk (`UPLOAD_DIR`, `server/storage/`) | Local disk only: post media in `server/uploads` (`/uploads/*`), private KYC docs in `server/storage/verification_docs` (`/api/verifications/:id/documents/:docId`), JSON state in `server/storage/state`. | `EegRawArtifact` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1243)) defines `EegStorageProvider { LOCAL_PRIVATE, S3_COMPATIBLE }`, but **zero S3/object-storage client code exists** in `server/src`. |
| **AI / ML Inference** | [`qeeg_service/models/`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/models/stroke_3class_production_model.joblib) | `stroke_3class_production_model.joblib` (`7,591` B) runs 3-class inference feeding a 5-class rule/heuristic triage layer. | Optional **94 MB N=1 bundle** (`hospital_grade_n1_3state_bundle.joblib`, `app.py:83`) is **absent**; 5-class triage is `UNVALIDATED_FOR_CLINICAL_TRIAGE`; **zero LLM** exists. |
| **ECG Functionality** | *None* | **`NOT_IMPLEMENTED`**: Zero ECG models, weights, ingestion endpoints, or UI exist. | Only CSS class `ecg-flow` in `LandingPage.tsx`/`AppShell.tsx` and fail-closed `UNSUPPORTED_MODALITY` rejection in `training-eligibility.policy.ts:8`. |

---

## 2. Complete API Mount & Service Endpoints Table

### 2.1 Pre-CSRF, Non-API & Realtime/WebSocket Express Mounts (`8` Mounts)

Mounted in [`server/src/app.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L117-L167) and [`server/src/index.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L56) **before** `app.use('/api', loadSession, csrfProtection)`:

| Mount Path | Source Line | Middleware / Protocol | Auth & CSRF Policy | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `/uploads` | [`app.ts:117`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L117) | `staticLimiter`, `express.static(UPLOAD_DIR)` | Public static; no CSRF | Serves uploaded avatar, cover, and post images. |
| `/clinical-workstation` | [`app.ts:119-126`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L119-L126) | `staticLimiter`, `buildWorkstationCsp` | Public static HTML; no CSRF | Serves standalone `qeeg_service/static/index.html` (SPA redirects `/clinical-workstation` to `/eeg-hub`). |
| `/api/devices/ingest` | [`app.ts:129`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L129) | `ingestLimiter`, `devicesIngestRouter` | `x-nodered-secret` or `x-device-key`; **before** `globalLimiter`, `loadSession`, `csrfProtection` | Internal Node-RED / device ingest (`telemetry`, `samples`, `alert`, `epoch`, `command-ack`, `heartbeat`); blocked `403` at Caddy edge. |
| `/api/health/live` | [`app.ts:133`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133) | `globalLimiter` | Public liveness (`200`); no CSRF | Container/process liveness probe (remains `200` if DB stops). |
| `/api/health/ready` | [`app.ts:137-150`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L137-L150) | `globalLimiter`, `probeDatabaseReady(2000)` | Public readiness (`200` / `503`); no CSRF | Compose dependency readiness probe enforcing live PostgreSQL connectivity. |
| `/api/health` | [`app.ts:152-164`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L152-L164) | `globalLimiter`, `probeDatabaseReady(2000)` | Public health (`200` / `503`); no CSRF | Combined API + DB health summary. |
| `/api/payments/webhook` | [`app.ts:167`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L167) | `globalLimiter`, `webhookLimiter`, `paymentsWebhookRouter` | `x-payment-signature` HMAC-SHA256; **before** `loadSession` & `csrfProtection` | Receives external bank-transfer webhook (`POST /api/payments/webhook/bank-transfer`). |
| `/ws/hardware` | [`index.ts:56`](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L56) | RFC 6455 WebSocket (`attachHardwareWebSocketServer`) | `x-device-key` or `Authorization: Bearer` + `evaluateWsUpgradeOrigin` (`?key=`/`?token=` disabled `401`) | Direct ESP32 / bridge binary (`197B`) and JSON telemetry WebSocket gateway. |

### 2.2 Protected Express `/api/*` Routers (`24` Mounted Routers)

All `24` routers below pass through `app.use('/api', loadSession, csrfProtection)` at [`server/src/app.ts:169-193`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L169-L193):

| # | Mount Path | Router (`app.ts` Line) | Implemented Endpoints |
| :-: | :--- | :--- | :--- |
| 1 | `/api/auth` | `authRouter` (`L170`) | `POST /register`, `POST /login`, `POST /logout`, `GET /me`, `POST /change-password` |
| 2 | `/api/users` | `usersRouter` (`L171`) | `POST/DELETE /:id/follow`, `GET /:id/posts`, `POST /me/professional`, `DELETE /me/professional/:type`, `PATCH /me`, `POST/DELETE /me/avatar`, `POST/DELETE /me/cover`, `GET /:idOrUsername` |
| 3 | `/api/posts` | `postsRouter` (`L172`) | `GET/POST /`, `GET/PATCH/DELETE /:id`, `POST/DELETE /:id/like`, `GET/POST /:id/comments`, `PATCH/DELETE /comments/:commentId` |
| 4 | `/api/search` | `searchRouter` (`L173`) | `GET /` (users, verified professionals, posts) |
| 5 | `/api/notifications` | `notificationsRouter` (`L174`) | `GET /`, `PATCH /:id/read`, `POST /read-all` |
| 6 | `/api/conversations` | `conversationsRouter` (`L175`) | `GET/POST /`, `GET /:id`, `GET/POST /:id/messages` |
| 7 | `/api/reports` | `reportsRouter` (`L176`) | `POST /` |
| 8 | `/api/verifications` | `verificationRouter` (`L177`) | `GET /my`, `POST /submit`, `GET /:id/documents/:docId` |
| 9 | `/api/admin/verifications` | `adminVerificationRouter` (`L178`) | `GET /requests`, `GET /requests/:id`, `POST /requests/:id/decision`, `GET /requests/:id/documents/:docId` |
| 10 | `/api/contributions` | `contributionsRouter` (`L179`) | `GET /eligible-posts`, `GET /my`, `GET /publications`, `GET /:id`, `POST /`, `PATCH /:id/resubmit`, `POST /:id/withdraw` |
| 11 | `/api/rewards` | `rewardsRouter` (`L180`) | `GET /wallet`, `GET /wallet/verify-integrity`, `GET /catalog`, `POST /redeem`, `GET /my-redemptions`, `POST /claim-onboarding-grant` |
| 12 | `/api/admin/rewards` | `adminRewardsRouter` (`L181`) | `GET /overview`, `GET/POST /catalog`, `PATCH /catalog/:id`, `GET /redemptions`, `POST /redemptions/:id/decision`, `GET /wallets`, `POST /wallets/:id/adjust`, `GET /contributions`, `POST /contributions/:id/claim`, `POST /contributions/:id/review` |
| 13 | `/api/payments` | `paymentsRouter` (`L182`) | `GET /packages`, `POST/GET /topup-orders`, `GET /topup-orders/:orderCode`, `POST /topup-orders/:orderCode/cancel`, `POST /topup-orders/:orderCode/simulate-paid`, `GET /receive-code`, `PATCH /bank-profile`, `POST /transfer`, `POST/GET /payout-requests`, `POST /payout-requests/:id/review` |
| 14 | `/api/realtime` | `realtimeRouter` (`L183`) | `GET /stream` (SSE realtime event bus), `GET /security-status` |
| 15 | `/api/devices` | `devicesRouter` (`L184`) | `POST /gateway/verify-auth`, `GET/POST /`, `PATCH/DELETE /:id`, `GET /:id/telemetry`, `GET /:id/diagnostics`, `GET /:id/commands/:commandId`, `POST /:id/command`, `POST /:id/simulate`, `POST /:id/alerts/:alertId/ack`, `POST /:id/sessions/capture`, `POST /:id/ble-sync` |
| 16 | `/api/eeg-datasets` | `eegDatasetsRouter` (`L185`) | `GET/POST /my`, `GET /workspace`, `GET /:id`, `POST /:id/consent`, `DELETE /:id/consent/:professionalIdOrUsername` |
| 17 | `/api/communities` | `communitiesRouter` (`L186`) | `GET /`, `POST/DELETE /:id/join` |
| 18 | `/api/qeeg` | `qeegRouter` (`L187`) | `GET /health`, `GET /cases`, `POST /analyze-case`, `POST /analyze-csv`, `GET /export-pdf-summary`, `POST /save-to-platform` |
| 19 | `/api/neural-db` | `neuralDbRouter` (`L188`) | `GET /stats`, `GET/POST /samples`, `GET /samples/:id`, `PATCH /samples/:id/verify`, `GET /export` |
| 20 | `/api/consultations` | `consultationsRouter` (`L189`) | `GET/POST /`, `POST /:id/claim`, `POST /:id/replies`, `POST /:id/accept/:replyId` |
| 21 | `/api/databank` | `databankRouter` (`L190`) | `GET/POST /`, `GET /:id`, `POST /:id/purchase` |
| 22 | `/api/self-service` | `selfServiceRouter` (`L191`) | `GET /overview`, `POST /check-ins`, `POST /work-plan`, `PATCH/DELETE /work-plan/:id` |
| 23 | `/api/community-insights` | `communityInsightsRouter` (`L192`) | `GET /spotlight` |
| 24 | `/api/admin` | `adminRouter` (`L193`) | `GET /reports`, `PATCH /reports/:id`, `GET /verifications`, `PATCH /verifications/:id` *(returns `410` disabled in production)* |

### 2.3 FastAPI qEEG Service Endpoints (`13` Endpoints) & Node-RED Gateway (`4` Tabs)

- **FastAPI `qeeg_service` (`:8001`, `13` endpoints)**:
  - **Token-Protected (`X-Qeeg-Internal-Token`, `10` endpoints)**: `GET /api/qeeg/health`, `GET /api/qeeg/cases`, `POST /api/qeeg/analyze-case`, `POST /api/qeeg/analyze-csv`, `GET /api/qeeg/export-pdf-summary`, `GET /api/status`, `GET /api/scenarios`, `POST /api/run-scenario`, `POST /api/upload`, `GET /api/export-pdf-summary`.
  - **Unauthenticated / Standalone Markers (`3` endpoints)**: `GET /api/health` (minimal healthcheck), `GET /api/auth/me`, `GET /` (serves `qeeg_service/static/index.html`).
- **Node-RED `node_red` (`:1880`, `4` flow tabs)**:
  - **Tabs**: `tab-esp32-gateway` (ESP32 Hardware Gateway), `tab-edge-ai-alerts` (Edge AI & Alert Router), `tab-qeeg-epoch` (qEEG Epoch Forwarder), `tab-esp32-simulator` (ESP32 Test Simulator).
  - **Inbound (`3`)**: `WS /ws/hardware` (197B binary `0xA5C211D3..0x5A` + JSON envelopes), `POST /device/command` (`x-nodered-secret`), `GET /gateway/status` (`x-nodered-secret`).
  - **Outbound to Express (`8`)**: `POST /api/devices/gateway/verify-auth`, `POST /api/devices/ingest/{telemetry,samples,heartbeat,command-ack,alert,epoch}`, `POST /api/qeeg/analyze-csv`.

---

## 3. Data Flow, Auth & Authorization Architecture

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
  subgraph BrowserFlow["Browser Session Flow"]
    Browser["Web Browser"]
    Caddy["Caddy Proxy (:443, X-Forwarded-For)"]
    CSRF["loadSession + csrfProtection (pbl4_sid, x-csrf-token, Origin)"]
    Guards["requireAuth + RBAC (USER/ADMIN) + VerificationStatus"]
  end

  subgraph DeviceFlow["Hardware & Gateway Flow"]
    Device["ESP32 / Bridge (WS_REQUIRE_ORIGIN=false)"]
    WS["Express /ws/hardware (x-device-code, x-device-key / Bearer)"]
    NodeRED["Node-RED (:1880) (x-nodered-secret)"]
  end

  subgraph InternalFlow["Backend Services & Webhooks"]
    Express["Express Core (trust proxy = 1)"]
    Qeeg["FastAPI qEEG (:8001) (X-Qeeg-Internal-Token)"]
    Webhook["Bank Webhook (/api/payments/webhook) (x-payment-signature HMAC)"]
  end

  Browser -->|"HTTPS Cookie pbl4_sid (httpOnly, secure: isProd, sameSite: lax)"| Caddy
  Caddy -->|"/api/* & /api/realtime/stream"| CSRF
  CSRF -->|"timingSafeEqual CSRF + isAllowedOrigin"| Guards
  Guards --> Express
  Device -->|"WSS /ws/hardware (blocks browser Cookie/unauth)"| Caddy
  Caddy --> WS
  WS --> Express
  Device -->|"WS :1880"| NodeRED
  NodeRED -->|"POST /api/devices/ingest/* & /api/qeeg/analyze-csv"| Express
  Express -->|"X-Qeeg-Internal-Token (hmac.compare_digest)"| Qeeg
  Webhook -->|"Pre-CSRF HMAC verify"| Express
```

- **Session Cookie (`pbl4_sid`)**: [`auth.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L15) sets `httpOnly: true`, `secure: isProduction`, `sameSite: 'lax'`. [`auth.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/auth.ts#L30-L50) looks up `SHA-256(token)` in `Session` and checks `expiresAt` and `User.status === 'ACTIVE'`.
- **CSRF & Origin**: [`csrf.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L94-L113) skips safe methods (`GET`/`HEAD`/`OPTIONS`), enforces `isAllowedOrigin` on mutating requests, and requires `timingSafeEqual(x-csrf-token, session.csrfToken)` (exempting `/api/auth/login` & `/api/auth/register`).
- **RBAC & `VerificationStatus` + `trust proxy`**: [`app.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L73) sets `trust proxy` to `1` in production (`false` otherwise). [`auth.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/auth.ts#L64-L74) enforces `requireAuth` (`401`) and `requireAdmin` (`403` if `role !== 'ADMIN'`). [`contributions.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/contributions/contributions.service.ts#L41-L58) and [`eeg-access.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L116-L120) enforce `ProfessionalProfile.verificationStatus === 'VERIFIED'`.
- **WebSocket Device Policy (`WS_REQUIRE_ORIGIN=false`)**: [`hardware.ws.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L543-L605) blocks invalid `Origin` headers, browser upgrades carrying `Cookie` or `Sec-Fetch-Site` without `Origin`, unauthenticated production upgrades (`403 WS_ORIGIN_REQUIRED`), and query-string `?key=`/`?token=` auth (`401 QUERY_KEY_AUTH_DISABLED`), while permitting headless devices sending `x-device-code` + `x-device-key` or `Authorization: Bearer`.

---

## 4. Internal vs External Service Boundaries, Ports & Protocols

| Zone / Network | Services Connected | Ports & Protocols | Exposure & Security Boundary |
| :--- | :--- | :--- | :--- |
| **Host Public Edge** | `proxy` ([`Caddyfile`](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile)) | `${PROXY_HTTP_PORT:-80}:80`, `${PROXY_HTTPS_PORT:-443}:443` (HTTPS/HTTP/WSS/SSE) | **Only** container publishing host `ports:` in [`docker-compose.yml`](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L283-L285). Loopback `:2020/healthz` for container healthcheck only. |
| **`proxy_net` (bridge)** | `proxy`, `client` (`:8080`), `server` (`:4000`) | HTTP/1.1, SSE, WS (internal container DNS) | `client` & `server` use `expose:` only; reachable externally exclusively via Caddy. |
| **`backend_net` (`internal: true`)** | `server` (`:4000`), `qeeg_service` (`:8001`), `node_red` (`:1880`) | HTTP/WS (`X-Qeeg-Internal-Token`, `x-nodered-secret`) | No external ingress/egress; `NEUROLINK_QEEG_URL=http://server:4000` routes Node-RED qEEG calls through Express to FastAPI. |
| **`data_net` (`internal: true`)** | `server` (`:4000`), `postgres` (`:5432`) | TCP/PostgreSQL wire protocol | Isolated from `proxy`, `client`, `qeeg_service`, and `node_red`. |

### Caddy Routing Precedence ([`Caddyfile`](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L94-L197))
1. `/api/devices/ingest*` -> **`respond "Forbidden" 403`** (blocks external calls; internal `node_red` posts to `http://server:4000` over `backend_net`).
2. `/api/realtime/stream` -> `reverse_proxy server:4000` (`flush_interval -1`, `read_timeout 0`, `write_timeout 0`).
3. `/ws/hardware` -> `reverse_proxy server:4000` (`flush_interval -1`, `read_timeout 0`, `write_timeout 0`).
4. `/api/*` -> `reverse_proxy server:4000` (`request_body max_size 35MB`, `read_timeout 90s`, `write_timeout 90s`).
5. `/clinical-workstation*` -> `reverse_proxy server:4000` (preserves Express `buildWorkstationCsp`).
6. `/uploads*` -> `reverse_proxy server:4000`.
7. `/*` (fallback) -> `reverse_proxy client:8080` (adds route-scoped SPA CSP, `request_body max_size 1MB`).

---

## 5. Stage 4 — Database & Data Architecture

### 5.1 Prisma Schema (`42` Models, `33` Enums)

| Domain Group | Count | Models ([`server/prisma/schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma)) | Key Constraints & Relations |
| :--- | :---: | :--- | :--- |
| **Accounts & Verification** | `6` | `User`, `Session`, `ProfessionalProfile`, `VerificationRequest`, `VerificationDocument`, `VerificationAuditLog` | `Session.tokenHash @unique`, `@@unique([userId, type])` on `ProfessionalProfile`, SQL CHECK `user_username_format` (`^[a-z0-9_]{3,30}$`). |
| **Social & Moderation** | `10` | `Post`, `PostMedia`, `Comment`, `PostLike`, `Follow`, `Conversation`, `ConversationParticipant`, `Message`, `Notification`, `Report` | `PostLike @@id([userId, postId])`, `Follow` CHECK `follow_no_self_follow`, `Conversation.directKey @unique`, `Notification.dedupeKey @unique`. |
| **Contributions, Rewards & Fintech** | `8` | `Contribution`, `ContributionReview`, `CreditWallet`, `CreditTransaction`, `PaymentOrder`, `PayoutRequest`, `RewardCatalog`, `RewardRedemption` | `CreditWallet` CHECK `credit_wallet_non_negative_buckets`; `CreditTransaction.idempotencyKey @unique`, `prevHash`/`txHash`, **immutable trigger `trg_immutable_credit_transaction`**; positive-amount CHECKs on `PaymentOrder`/`PayoutRequest`. |
| **Neural DB & Clinical Pillars** | `7` | `NeuralTrainingSample`, `DataBankListing`, `DataBankPurchase`, `ConsultationTicket`, `ConsultationReply`, `HealthCheckIn`, `WorkingPlanBlock` | `DataBankPurchase @@unique([listingId, buyerId])`; optional `datasetId` `VarChar(80)` with deferred FK back-relations (`schema.prisma:1129-1133`). |
| **Hardware IoT & Telemetry** | `4` | `HardwareDevice`, `DeviceTelemetryLog`, `DeviceAlert`, `DeviceRecordingSession` | `HardwareDevice.deviceCode @unique`, `apiKeyHash` (`VarChar(64)`); cascading deletes on telemetry/alerts/sessions. |
| **Phase 5A EEG Governance & Communities** | `7` | `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, `EegRawArtifact`, `Community`, `CommunityMember` | `ON DELETE RESTRICT` on `EegDataset`/`User`; partial unique index `uq_eeg_consent_active_broad_scope`; `7` CHECK constraints; **immutable trigger `trg_immutable_eeg_access_audit_log`** (`migration.sql:353-371`). |

### 5.2 Prisma Migrations (`9` Migrations)
1. `20261024121859_init`
2. `20261024121944_add_check_constraints`
3. `20261028074712_add_verification_system`
4. `20261031132027_add_contribution_and_rewards_module`
5. `20261117000000_unified_qeeg_neural_db_and_startup_pillars`
6. `20261118000000_add_user_cover_url`
7. `20261118100000_fintech_ledger_and_payments`
8. `20261119000000_hardware_devices_and_telemetry`
9. `20261225183000_add_eeg_governance_and_communities` *(applied in `Phase 5A` / `DEP-4D` isolated DBs; **not yet applied to local `pbl4_web`**)*

### 5.3 Repository Abstraction, `F-001` & JSON Stores
- **Active Backend**: `STATE_STORE_BACKEND=json` ([`state-store.config.ts:28`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L28)), supporting `json`, `shadow_verify`, and `postgres`.
- **`F-001` Guard**: [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) (SHA-256 `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`) requires `STATE_STORE_POSTGRES_OPT_IN=true` and **explicitly throws `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` when `NODE_ENV=production`**.
- **Runtime JSON Stores**: `server/storage/state/eeg_datasets.json` (`3` records, `4,976` bytes) and `server/storage/state/communities.json` (`6` records, `4,064` bytes).

### 5.4 Docker Persistence Volumes & Stateless Services (`6` Volumes, `0` Bind Mounts)

| Resource | Type | Target Path / Service | Persists Across Recreation |
| :--- | :--- | :--- | :---: |
| `postgres_data` | Named Volume | `/var/lib/postgresql/data` (`postgres`) | **Yes** |
| `server_uploads` | Named Volume | `/app/server/uploads` (`server`) | **Yes** |
| `server_state` | Named Volume | `/app/server/storage/state` (`server`) | **Yes** |
| `server_verification_docs` | Named Volume | `/app/server/storage/verification_docs` (`server`) | **Yes** |
| `caddy_data` | Named Volume | `/data` (`proxy`) | **Yes** (ACME certs / local CA) |
| `caddy_config` | Named Volume | `/config` (`proxy`) | **Yes** |
| `node_red` | Stateless Container | `/data/node_red` (`settings.js`, `flows.json` baked `0444`) | **No** (intentionally stateless so image rebuilds are never shadowed by stale flows) |
| `qeeg_service`, `client` | Stateless Read-Only | `read_only: true` + `tmpfs` (`/tmp`, `/var/cache/nginx`, `/var/run`) | **No** |

### 5.5 Known Data Integrity Risks & Backup Status
1. **JSON vs PG Split (`F-001`)**: `EegDataset` and `Community` default to JSON files in production while core tables reside in PostgreSQL; cross-table FKs in [`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1134) remain commented out, and `DeviceRecordingSession` lacks a `datasetId` column.
2. **Archived Historical Orphans**: `server/storage/backups/` contains 4 rehearsal/backup snapshots (`phase5b_20261226_rehearsal`, `phase5d_a_20261226`, `phase5d_a_native_20261226`, `phase5d_c2_2_20261226T041606Z`), archiving `3` historical orphan `NeuralTrainingSample` rows (`rec-37783a0a`, `rec-48ea768e`, `rec-60c42a5e`) nullified in `Phase 5D-C2.3`.
3. **ML Export Blocked in `json` Mode**: `GET /api/neural-db/export` fails closed (`CONSENT_METADATA_UNAVAILABLE`) whenever `STATE_STORE_BACKEND != postgres`.
4. **Orphaned Upload Media**: Post deletion leaves orphaned image files on local disk.
5. **Backup & PITR Gap (Production Blocker)**: Off-host automated encrypted backups, PostgreSQL WAL archiving / PITR, and verified restore drills are **not provisioned**.
