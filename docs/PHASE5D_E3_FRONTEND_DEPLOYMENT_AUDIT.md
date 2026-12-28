# Phase 5D-E3 Frontend Deployment Audit (Workstream A)

> **Phase:** `5D-E3` (Deployment Readiness & Hosting Architecture Audit — Read-Only)  
> **Scope:** Workstream A — Frontend Build, Routing, GitHub Pages Static Host, API/Auth Coupling, & Mock/Fallback Audit  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (branch `ci/phase5d-e2a-quality-gates` @ `57fe702`; local `main` @ `99b3859`)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(readiness to begin deployment implementation planning ONLY — does NOT authorize deployment, PG cutover, prod data migration, public EEG/qEEG exposure, or prod release!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

Static inspection of the Vite/React frontend (`client/`) and GitHub Pages workflow confirms that the current build is cleanly configured for a **marketing/landing static preview** on GitHub Pages (`VITE_BASE_PATH=/Ktrinh1203/`, `VITE_STATIC_HOST=true`), but **cannot serve as the production full-stack application host**:

- **Static-Host Functional Boundary:** When `VITE_STATIC_HOST === 'true'`, `AuthContext` skips `/api/auth/me` and blocks `login()`/`register()`. Because all authenticated product routes in [App.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/App.tsx#L97-L138) sit behind `<RequireAuth>`, only `/`, `/login`, and `/register` render on GitHub Pages; all authenticated paths redirect to `/login` ([guards.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/guards.tsx#L12)).
- **Same-Origin API & Real-Time Coupling:** [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L38-L46) builds `/api/*` against `window.location.origin` with `credentials: 'include'` and `X-CSRF-Token`, with zero `VITE_API_BASE_URL` support ([vite-env.d.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/vite-env.d.ts#L3-L5)).
- **Hardcoded Local Ports & Silent Fallbacks:** [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594-L900) hardcodes `:1880` and `:4000`, while 6 client modules (`F-007`) silently fall back to hardcoded sample arrays (`FALLBACK_*`, `RECOMMENDED_DOCTORS`) when backend requests fail or return empty.
- **Branch/SPA Parity:** Local `client/public/` omits a `404.html` SPA fallback (generated only inside CI [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L41-L42)), and local branch `ci/phase5d-e2a-quality-gates` (`57fe702`) diverges from local `main` (`99b3859`).

---

## 2. Build, Base Path, & SPA Routing Audit

| Subsystem | Inspected Artifact | Observed Configuration | Production Readiness Notes |
| :--- | :--- | :--- | :--- |
| **GitHub Pages Workflow** | [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L4-L61) | Triggers on `push` to `main` (`L4-5`) & `workflow_dispatch` (`L6`); runs `npm ci` + `npm run build -w client` (`L31,37`) with `VITE_BASE_PATH: /Ktrinh1203/` (`L35`) and `VITE_STATIC_HOST: 'true'` (`L36`); runs `cp client/dist/index.html client/dist/404.html` + `.nojekyll` (`L41-42`); deploys via `deploy-pages@v4` (`L61`). | Suitable for `/Ktrinh1203/` static landing demo only; `VITE_BASE_PATH` must be `/` for dedicated full-app root domain hosting. |
| **Vite Configuration** | [vite.config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/vite.config.ts#L8-L57) | `base: process.env.VITE_BASE_PATH || '/'` (`L8`); default `outDir: 'dist'`; dev proxy (`L53-57`) forwards `/api`, `/uploads`, and `/ws/hardware` (`ws: true`) to `http://127.0.0.1:4000` (`changeOrigin: false`). | Dev proxy works locally only; production requires a reverse proxy (Caddy/Nginx/Cloud LB) on the same origin. |
| **HTML & Static Assets** | [index.html](file:///D:/Antigravity/Neurolink_V1.1/client/index.html#L5-L18) & `client/public/` | `index.html:5` uses `%BASE_URL%favicon.svg`, `:18` loads `/src/main.tsx`. `client/public/` contains `favicon.svg`, `logo*.png/svg`, and `landing/`. | `client/public/` has no `404.html` or `_redirects` in repo (created only in CI step). |
| **Router & Route Guards** | [main.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/main.tsx#L23-L29) & [App.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/App.tsx#L79-L138) | Uses `BrowserRouter` (`basename` from `import.meta.env.BASE_URL`), not `HashRouter`. Public routes: `/`, `/login` (`GuestOnly`), `/register` (`GuestOnly`). Protected `<AppShell />` routes require `<RequireAuth>`; `/dashboard` adds `RequireVerifiedProfessional`; `/admin` adds `RequireAdmin`; `/clinical-workstation` redirects to `/eeg-hub?view=workspace&fullscreen=1`. | Non-Pages static hosts (or subpath deployments without server fallback) will 404 on deep links unless SPA rewrite rules are configured. |

---

## 3. API Client, Auth, CSRF, & Hardcoded Origin Analysis

| Mechanism | Source Location | Observed Implementation | Production Constraint |
| :--- | :--- | :--- | :--- |
| **Base URL Construction** | [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L38-L46), [vite-env.d.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/vite-env.d.ts#L3-L5) | `buildUrl` executes `new URL('/api' + path, window.location.origin)`. `vite-env.d.ts` defines only `VITE_STATIC_HOST`; no `VITE_API_BASE_URL` exists. | Frontend and Express backend MUST share the same origin (`https://app.example.com`) unless explicit cross-origin API configuration + `SameSite=None` cookies are engineered (not recommended). |
| **Direct Root-Relative Links** | [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L578-L667) | Builds root-relative `/api/qeeg/export-pdf-summary` (`L578`) and `/api/neural-db/export` (`L667`). | Breaks if deployed under a subpath without root `/api` proxy or configurable API base URL. |
| **Cookies, CSRF, & 401 Handling** | [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L48-L79), [AuthContext.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L96-L101), [main.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/main.tsx#L18) | `credentials: 'include'` (`client.ts:79`), `X-CSRF-Token` injected on non-GET (`client.ts:61`), 30s request timeout (`client.ts:48`). On `401` from `/auth/me`, clears `nl_session_hint` and auth state; React Query disables retries on `4xx`. | No refresh-token flow (DB-backed sliding/TTL session cookie). Requires HTTPS + same-origin or aligned `CORS_ORIGINS` + `Host`. |
| **SSE & Hardcoded IoT Endpoints** | [useRealtimeEvents.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L43), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594-L900) | SSE connects to `/api/realtime/stream`. `HardwareDevicePanel.tsx` hardcodes `http://127.0.0.1:1880` (`L594`) fallback and `${wsProtocol}://${hostName}:4000${wsPath}` (`L893,897-900`). | `:4000` and `:1880` fail behind standard HTTPS port `443` reverse proxies and violate browser mixed-content/firewall boundaries. |

---

## 4. Static-Fallback & 10-Feature Parity Matrix (GitHub Pages vs. Full Stack)

When `VITE_STATIC_HOST === 'true'` ([AuthContext.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L56-L132), [LoginPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L8-L64), [RegisterPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RegisterPage.tsx#L8-L99)), `/auth/me` is skipped and authentication is disabled. Six UI modules also carry silent fallback datasets (`F-007`).

| # | Core Feature Area | GitHub Pages (`VITE_STATIC_HOST=true`) | Full Stack (Same-Origin Express + PG + Services) | Primary Blocking Mechanism / Fallback Reference |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **General UI** (`/`, `/feed`, `/my-health`, `/messages`, `/rewards`) | `Partial / Simulated` (Landing `/` renders; `/feed`, `/my-health`, `/messages`, `/rewards` blocked) | `Implemented` | [guards.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/guards.tsx#L12) (`RequireAuth` redirects to `/login`); [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx#L60) (`FALLBACK_PACKAGES`) |
| **2** | **Professional UI** (`/dashboard`, `/moderation`) | `Static-Fallback Only` (blocked) | `Implemented` | `RequireAuth` + `RequireVerifiedProfessional`; [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx#L25-L58) |
| **3** | **Auth & Verification** (`/login`, `/register`, `/verification`) | `Static-Fallback Only` (blocked with static-preview notice) | `Implemented` | [AuthContext.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L56-L132), [LoginPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L8-L64), [RegisterPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RegisterPage.tsx#L8-L99) |
| **4** | **Community** (`/communities`) | `Static-Fallback Only` (blocked) | `Implemented` | `RequireAuth`; [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx#L14) (`FALLBACK_COMMUNITIES`) |
| **5** | **EEG Vault** (`/eeg-hub`) | `Static-Fallback Only` (blocked) | `Implemented` | `RequireAuth`; [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L47) (`FALLBACK_RECORDINGS`), [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx#L107) (`RECOMMENDED_DOCTORS`) |
| **6** | **Consent Sharing** (`/eeg-hub` consent workflows) | `Static-Fallback Only` (blocked) | `Implemented` *(subject to `F-002` scope restriction in PG)* | `RequireAuth`; server-side `EegConsentGrant` enforcement |
| **7** | **EEG Workspace** (`/eeg-hub?view=workspace`) | `Static-Fallback Only` (blocked) | `Implemented` | `RequireAuth` + backend dataset/consent APIs |
| **8** | **Research Hub** (`/neural-db`, `/research`) | `Static-Fallback Only` (blocked) | `Implemented` | `RequireAuth`; gated by `training-eligibility.policy.ts` |
| **9** | **qEEG Integration** (analysis & PDF export) | `Static-Fallback Only` (blocked) | `Implemented` *(Python service + TS DSP fallback)* | `RequireAuth`; [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L118) (`FALLBACK_CASES`) |
| **10** | **IoT Device Monitoring** (hardware panel & telemetry) | `Static-Fallback Only` (blocked) | `Implemented` + `Partial / Simulated` *(ESP32 WS / Node-RED / SSE + built-in `simulate`)* | `RequireAuth`; [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594-L900) (`:1880` / `:4000` hardcode) |

---

## 5. Detailed Findings (Workstream A)

### Finding E3-004

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-004` |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L35-L42), [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L38-L46), [endpoints.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L578-L667), [vite-env.d.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/vite-env.d.ts#L3-L5), [AuthContext.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L56-L132), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594-L900) |
| **Current behavior** | GitHub Pages builds with `VITE_BASE_PATH=/Ktrinh1203/` and `VITE_STATIC_HOST=true`, restricting Pages to `/`, `/login`, and `/register`. `client.ts` hardcodes `window.location.origin` with zero `VITE_API_BASE_URL` support. `HardwareDevicePanel.tsx` hardcodes `http://127.0.0.1:1880` fallback and `:4000` in constructed WebSocket URLs. |
| **Production impact** | GitHub Pages cannot host the authenticated clinical/EEG platform. Even when moved to a full-stack host behind HTTPS port `443`, `HardwareDevicePanel` breaks WebSocket/Node-RED connectivity by targeting `:4000` and `127.0.0.1:1880`, and any split-origin deployment fails cookie/CSRF validation without explicit API base routing. |
| **Recommended remediation** | Keep GitHub Pages strictly as the public static landing showcase (`VITE_STATIC_HOST=true`). Deploy the full React SPA (`VITE_BASE_PATH=/`, `VITE_STATIC_HOST=false`) on the same origin behind the production reverse proxy. Replace `:4000` in `HardwareDevicePanel.tsx` with `window.location.host` (no hardcoded `:4000`) and remove/gate `127.0.0.1:1880` behind `import.meta.env.DEV` (or server-proxied device telemetry). Optionally add `VITE_API_BASE_URL` fallback to `''` for future split-origin support if ever needed. |
| **Dependencies** | Hosting architecture decision (`Model 3` recommended in `PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md`); reverse proxy WebSocket upgrade on `/ws/hardware`; Node-RED isolation (`E3-002`). |
| **Acceptance criteria** | Full-app production build uses `VITE_BASE_PATH=/` and `VITE_STATIC_HOST=false`; WebSocket hardware panel connects over `wss://<host>/ws/hardware` without port `:4000`; zero `127.0.0.1:1880` calls emitted in production builds; GitHub Pages landing demo remains intact at `/Ktrinh1203/`. |

### Finding E3-005

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-005` *(tracks Phase 5D `F-007`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [CommunitiesPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx#L14-L138), [EEGHubPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L47-L340), [ProfessionalDashboardPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx#L25-L415), [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L118-L2274), [RewardsPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx#L60-L366), [PatientEegSummaryView.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx#L107-L123) |
| **Current behavior** | Six frontend modules silently substitute hardcoded mock arrays (`FALLBACK_COMMUNITIES`, `FALLBACK_RECORDINGS`, `FALLBACK_CASES`, `FALLBACK_PACKAGES`, `RECOMMENDED_DOCTORS`) or pad KPI displays when API queries error or return empty results. |
| **Production impact** | Clinicians and patients can be misled by fabricated EEG recordings, qEEG cases, doctor recommendations, or community/reward records during API outages or empty states—masking real database/network failures in production. |
| **Recommended remediation** | Implement Phase 5D-E2E remediation (`F-007`): gate demo mock data strictly behind `VITE_STATIC_HOST === 'true'` (or remove from live mode), and render explicit loading (`<Spinner />`), error (`<Alert tone="error">` with retry), and empty (`<EmptyState />`) components across all 6 modules. |
| **Dependencies** | Phase 5D-E2A CI quality gates (`vitest` / component tests); blocks `E3-001` (`F-001`) production PostgreSQL cutover sign-off. |
| **Acceptance criteria** | Zero silent fallback mock records rendered when `VITE_STATIC_HOST !== 'true'`; all 6 modules pass React component tests for HTTP 500 and empty `[]` responses plus 3-viewport (`375`, `768`, `1440`) Playwright visual verification. |

### Finding E3-022

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-022` |
| **Severity** | `LOW` |
| **Evidence (file:line)** | [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L4-L42), [main.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/main.tsx#L23-L29), `client/public/` (directory contents) |
| **Current behavior** | Local workspace is checked out on `ci/phase5d-e2a-quality-gates` (`57fe7020`) while local `main` sits at `99b38597` (even though remote `main` has merged updates reported by user). Additionally, `client/public/` contains no `404.html` or `_redirects` file; SPA 404 fallback is generated only inside GitHub Actions (`cp client/dist/index.html client/dist/404.html`). |
| **Production impact** | Deploying `client/dist` built outside the GitHub Actions Pages job to another static host (e.g., Cloudflare Pages / S3 static website) without manual `try_files` or `404.html` will return HTTP 404 on deep links such as `/login` or `/eeg-hub`. Local branch divergence can also confuse release tagging if `main` is not synced before deployment planning. |
| **Recommended remediation** | Sync local `main` with remote before release planning (read-only audit did not modify git refs). Ensure production reverse proxy (`Nginx`/`Caddy`) serves `/index.html` fallback for SPA routes, and optionally add a CI artifact check or `_redirects`/reverse-proxy template for non-Pages static deployments. |
| **Dependencies** | Hosting architecture selection (`Workstream G`); reverse proxy configuration (`E3-006`). |
| **Acceptance criteria** | Direct HTTP `GET` requests to deep SPA routes (`/login`, `/eeg-hub`) return HTTP 200 with `index.html` on the target full-app host; local deployment branch aligns with target release commit SHA prior to build. |
