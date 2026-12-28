# NeuroLink Web — Phase 2 Stabilization & Regression Report

> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Phase Executed:** Phase 2 — Web Application Stabilization  
> **Scope:** Web (`client/`) & shared backend APIs required by Web. **All uncommitted Phase 1 changes preserved; zero commits/pushes; zero `mobile/` edits; zero DB migrations; zero destructive actions.**  
> **Test Environment:** Local stack (`PostgreSQL 16 :5432`, `Express 5 :4000`, `Vite Web :5173`; Python qEEG `:8001` intentionally offline so TS fallback was exercised).

---

## 1. Routes & Workflows Tested (Live Playwright Audit)

Script: `verify_phase2_web.mjs` (non-destructive, zero mutations against `pbl4_web`).

### A. Guest Context (Unauthenticated)
- **Public routes (`200`, 0 console/page/HTTP errors):** `/`, `/login`, `/register`.
- **Protected route redirects (all redirected cleanly to `/login`):** `/feed`, `/eeg-hub`, `/consultations`, `/dashboard`, `/admin`. *(Note: expected single `401` on `GET /api/auth/me` when navigating directly to a protected route before redirect.)*
- **API security checks:**
  - `GET /api/qeeg/cases` → `401` (**PASS**)
  - `POST /api/qeeg/analyze-csv` → `401` (**PASS**)
  - `GET /api/qeeg/health` → `200`, `concurrency` omitted (**PASS**)
  - `GET /api/search?category=professionals` → `200`, 3 results, **0** non-verified, **0** sensitive fields (`licenseOrOrcidNumber`, `verificationNote`, `verifiedById`) (**PASS**)

### B. General User (`hoa_health`)
- **Auth & session persistence:** UI login → reload `/feed` → `GET /api/auth/me` `200` (`hoa_health`) → UI logout → redirected to `/login` & `GET /api/auth/me` `401` (**PASS**).
- **Routes visited (`200`, 0 console/page/HTTP `>=400` errors):** `/feed`, `/search`, `/communities`, `/my-health`, `/messages`, `/notifications`, `/contributions`, `/eeg-hub`, `/consultations`, `/rewards`, `/u/hoa_health`, `/settings`.
- **Role guards:** `/dashboard` → `/feed` (`0` errors); `/admin` → `/feed` (`0` errors).
- **Consultations UI:** Only **`Của tôi`** tab rendered (`Ca chờ đọc` & `Tất cả` hidden) (**PASS**).
- **Phase 1 API regressions:** `GET /api/neural-db/samples` `200` (3 samples, **0** foreign samples); `GET /stats` `403`; `GET /export?format=csv` `403`; `GET /consultations?scope=queue` `403`; `GET /consultations?scope=all` `403`; `GET /consultations` `200`; `GET /qeeg/cases` `200`; `GET /realtime/security-status` `403` (**ALL PASS**).

### C. Verified Professional (`dr_minh`)
- **Routes visited (`200`, 0 console/page/HTTP `>=400` errors):** `/dashboard`, `/eeg-hub`, `/clinical-workstation` (redirected to `/eeg-hub?view=workspace&fullscreen=1`), `/consultations`, `/communities`, `/messages`, `/notifications`, `/contributions`, `/rewards`, `/u/dr_minh`, `/settings`.
- **`/eeg-hub` tabs tested (all 0 errors):** `Đo & Đọc kết quả`, `Hồ sơ đã lưu`, `Thiết bị`, `Kho Dữ liệu`, `Mẫu chuẩn AI`.
- **Phase 1 API regressions:** `GET /api/qeeg/cases` `200`; `POST /api/qeeg/analyze-case` (`case_healthy_alpha` + CSRF token) `200`; `GET /neural-db/samples` `200`; `GET /neural-db/stats` `200`; `GET /consultations?scope=queue` `200`; `GET /consultations?scope=all` `200`; `GET /realtime/security-status` `403`; `GET /admin/verifications/requests` `403` (**ALL PASS**).
- **Logout:** Clean redirect to `/login`, `GET /api/auth/me` `401`.

### D. Admin (`admin`)
- **UI route & tabs (`200`, 0 console/page/HTTP `>=400` errors):** `/admin` across all 5 tabs (`Thẩm định`, `Đóng góp`, `Đổi quà`, `Ví Credit`, `Báo cáo`).
- **Phase 1 API regressions:** `GET /api/realtime/security-status` `200`; `GET /neural-db/stats` `200`; `GET /neural-db/samples` `200` (15 samples); `GET /neural-db/samples/:id` `200` (verifies new `ADMIN` bypass) (**ALL PASS**).
- **Logout:** Clean redirect to `/login`, `GET /api/auth/me` `401`.

---

## 2. Bugs Confirmed & Visual Observations

### Fixed in Phase 2
1. **Missing React `ErrorBoundary` (`F-17`):** Zero error boundaries existed in `client/src/` — added `ErrorBoundary.tsx` and mounted at root (`App.tsx`), layout (`AppShell.tsx`), and heavy hub panels (`EEGHubPage.tsx`).
2. **Wallet Query-Key Drift (`F-25`):** `ProfessionalDashboardPage.tsx` used `['rewards', 'wallet']` and `DataBankMarketplacePanel.tsx` used `['rewards-wallet', user?.id]` instead of canonical `['my-wallet']`, causing stale Credit badge counts after DataBank purchases.
3. **Silent API Failures in `AdminPage.tsx` (`F-25`):** All admin queries ignored `isError`/`error` — wired inline `<Alert tone="error">` banners with `"Thử lại"` actions.
4. **Missing SSE Error Handler (`F-25`):** `useRealtimeEvents.ts` lacked `es.onerror` and cleanup.
5. **No Default Fetch Timeout (`F-25`):** `client/src/api/client.ts` lacked `AbortController` timeout — added `30_000ms` default with friendly `REQUEST_TIMEOUT` error mapping.
6. **`ADMIN` Bypass Gap on `GET /api/neural-db/samples/:id`:** Added `ADMIN` bypass alongside owner/verified-pro check.

### Observed — Deferred to Phase 3 (Not Altered in Phase 2)
- **Visual/DSP observation on `phase2_doctor_qeeg.png`:** When Python `:8001` is offline and the TypeScript fallback processes `case_healthy_alpha`, the waveform viewer renders an amber segment marker whose label is truncated to `"Bất đối xứng năng l..."` across `C3/C4/O1/O2`. Per Phase 2 instructions, qEEG DSP logic was **not** altered and this is queued for **Phase 3 (EEG Data & Processing Safety)**.
- **Direct protected-route console `401`:** When an unauthenticated visitor navigates straight to `/feed`, `/eeg-hub`, etc. (bypassing `/`), `AuthContext` performs one `GET /api/auth/me` probe returning expected `401` before redirecting to `/login`.

---

## 3. Files Changed in Phase 2
- `client/src/components/ui/ErrorBoundary.tsx` *(new)*
- `client/src/App.tsx`
- `client/src/components/layout/AppShell.tsx`
- `client/src/pages/EEGHubPage.tsx`
- `client/src/pages/ProfessionalDashboardPage.tsx`
- `client/src/features/eeg/DataBankMarketplacePanel.tsx`
- `client/src/pages/AdminPage.tsx`
- `client/src/features/realtime/useRealtimeEvents.ts`
- `client/src/api/client.ts`
- `server/src/modules/neural-db/neural-db.service.ts`
- `server/src/modules/neural-db/neural-db.routes.ts`

*(Zero files modified under `mobile/`, `server/prisma/`, `qeeg-dsp.engine.ts`, or `qeeg_service/`.)*

---

## 4. Tests Executed & Results

| Command / Suite | Scope | Result | Exit Code |
| :--- | :--- | :--- | :---: |
| `npm.cmd run typecheck` | `server` + `client` TypeScript | **PASS** (0 errors) | `0` |
| `npm.cmd run build -w client` | Vite production bundle (`client/dist`) | **PASS** (`2031` modules, `928ms`) | `0` |
| `npm.cmd test -w server` | Full backend Vitest suite on `pbl4_web_test` | **PASS** — **11/11 files, 73/73 tests** (`60.41s`) | `0` |
| Live Playwright Web Audit | 4 personas, all Web routes, tabs, guards, API regressions | **PASS** — 0 unexpected console/page/HTTP errors | `0` |

### Visual Screenshot Evidence (Verified via `read_file`)
- `phase2_general_consultations.png` — General user sees only `Của tôi` tab and own ticket.
- `phase2_doctor_qeeg.png` — Doctor 5-tab qEEG reading workspace rendered cleanly (noted TS fallback amber annotation for Phase 3).
- `phase2_doctor_neural_db.png` — `Mẫu chuẩn AI` 15 clean rows, zero horizontal clipping.
- `phase2_admin.png` — 5 admin tabs on single row, KPI cards crisp, zero Credit pill.

---

## 5. Remaining Blockers Before Staging
1. **Phase 3 — EEG Data & Processing Safety:** Silent CSV truncation (`350k`/`120k`/`15k`/`30s`), `T3`/`T4` dropping/misassignment, Python↔TS `featureVector80` divergence, `deidentifiedConfirmed` default `true`, TS synthetic `case_ads1299_hardware`, raw EEG discard, and `case_healthy_alpha` amber marker under TS fallback.
2. **Phase 4 — Database & Persistence Safety Plan:** Flat JSON stores (`eeg_datasets.json`, `communities.json`), `100`-entry `accessHistory` cap, DataBank commercial resale consent gap, migration plan (non-destructive).
3. **Phase 5 & 6 — Staging Deployment Readiness:** Separate staging env vars, `Dockerfile`/TLS reverse proxy serving `client/dist`, durable PostgreSQL + backups, CI test workflow on `pull_request`, structured logging & deep `/api/health`.

---

## 6. Web Readiness Assessment

**Current Status: `BLOCKED` for public production; `READY WITH RESTRICTIONS` for controlled internal Phase 3–5 work.**

All core Web routes, authentication, session persistence, role guards, admin workflows, consultations, EEG Vault/Workspace UI, and Phase 1 P0 authorization protections are **stable and verified with zero regressions** across `73/73` automated tests and live browser walkthroughs. Public staging deployment should wait until **Phase 3** (EEG truncation/feature-vector safety), **Phase 4** (data-safety documentation), and **Phase 6** (container/TLS/env/backup staging setup) are completed.

*Stopping after Phase 2 — awaiting user review and approval before starting Phase 3.*
