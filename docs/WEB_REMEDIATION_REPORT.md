# NeuroLink Web Remediation Report (Phase 1 + Phase 2)

> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Scope:** Web Application (`client/`) & Shared Backend (`server/`, `node_red/`, launchers) — **Mobile/APK source preserved untouched**  
> **Status:** Uncommitted working tree (awaiting review/approval before commit & Phase 3)  
> **Database Safety:** Zero Prisma schema changes, zero migrations run on `pbl4_web`, zero `prisma db push`, zero real user data modified.

---

## 1. Confirmed Audit Findings Addressed So Far

| Audit ID | Finding | Phase | Remediation Status |
| :--- | :--- | :---: | :--- |
| `F-04` | Production CORS/CSRF trusted wildcard tunnel domains (`trycloudflare`, `loca.lt`, `ngrok`, `pinggy`), `localhost`, and `x-forwarded-host` | Phase 1 | **Fixed** |
| `F-05` | `GET /api/consultations` defaulted to `scope='all'` leaking patient triage tickets; foreign `neuralSampleId` attach; replying over another clinician's `CLAIMED` ticket | Phase 1 | **Fixed** |
| `F-06` | Unauthenticated `GET /api/search?category=professionals` exposed unverified profiles, `licenseOrOrcidNumber`, and admin `verificationNote` | Phase 1 | **Fixed** |
| `F-07` | `GET /api/neural-db/{samples,stats,export}` lacked role/owner scoping; `PATCH /:id/verify` lacked anti-self-verification; `ADMIN` lacked bypass on `GET /samples/:id` | Phase 1 + 2 | **Fixed** |
| `F-08` | `POST /api/admin/rewards/redemptions/:id/decision` lacked FSM transition checks (`REJECT → FULFILL`) and anti-self-approval | Phase 1 | **Fixed** |
| `F-09` | Unauthenticated `/api/qeeg/*` compute/cases/export; `x-simulate-ocr-failure` active in prod; `GET /contributions/publications` leaked drafts; `GET /realtime/security-status` open to non-admins; `simulate-paid` ignored `ADMIN` check in prod | Phase 1 | **Fixed** |
| `F-10` | `/api/devices/ingest/*`, `/uploads`, `/clinical-workstation` bypassed `globalLimiter`; missing limiters on webhook/escrow/reward/databank/qEEG compute | Phase 1 | **Fixed** |
| `F-11` *(partial)* | Legacy `PATCH /api/admin/verifications/:id` bypassed `VerificationAuditLog` | Phase 1 | **Fixed** *(410 in prod, audited in non-prod; broader platform `AuditLog` deferred)* |
| `F-17` | Zero React `ErrorBoundary` components in `client/src/` | Phase 2 | **Fixed** |
| `F-18` *(partial)* | `start_unified_server.py` enabled public tunnel by default & printed demo password; `share_public.bat` hardcoded public IP; `node_red/settings.js` lacked prod guards | Phase 1 | **Fixed** *(Docker/TLS/S3/Backup/Observability deferred to Phase 6)* |
| `F-22` *(partial)* | `app.ts` HTTP logger printed unredacted query params (risking WS `apiKey` leakage) | Phase 1 | **Fixed** *(WS header-only auth, webhook timestamp, PNG/WebP/PDF hygiene deferred)* |
| `F-25` *(partial)* | Wallet query-key drift (`['my-wallet']` vs `['rewards','wallet']` vs `['rewards-wallet']`), silent API failures in `AdminPage`, missing SSE `onerror`, missing default fetch timeout | Phase 2 | **Fixed** *(modal focus trap & `prompt`/`alert` deferred)* |

---

## 2. Files Changed (Cumulative Phase 1 + Phase 2)

### Frontend (`client/`)
- `client/src/components/ui/ErrorBoundary.tsx` *(new)* — NeuroLink-styled Error Boundary with `resetKey`, `compact`, `label`, and retry/reload controls.
- `client/src/App.tsx` — Root `ErrorBoundary` wrapping `<Routes>`.
- `client/src/components/layout/AppShell.tsx` — Route-level `ErrorBoundary` wrapping `<Outlet />`.
- `client/src/pages/EEGHubPage.tsx` — Panel-level `ErrorBoundary` wrapping all 5 hub tabs (`qeeg`, `personal`, `device`, `databank`, `neural-db`).
- `client/src/pages/ConsultationsPage.tsx` — Hide `Tất cả` tab for general users; clamp `activeScope` away from `all`/`queue`.
- `client/src/pages/ProfessionalDashboardPage.tsx` — Unified wallet query key to `['my-wallet']`.
- `client/src/features/eeg/DataBankMarketplacePanel.tsx` — Unified wallet query key & invalidations to `['my-wallet']`.
- `client/src/pages/AdminPage.tsx` — Surfaced `isError`/`error`/`refetch` `<Alert tone="error">` banners on all admin queries.
- `client/src/features/realtime/useRealtimeEvents.ts` — Added `es.onerror` warning handler & cleanup.
- `client/src/api/client.ts` — Added default `30_000ms` `AbortController` timeout + friendly `REQUEST_TIMEOUT` `ApiError`.

### Backend (`server/`)
- `server/src/app.ts` — Request-aware `cors` delegate, `redactUrlForLog()`, mounted `staticLimiter` & `ingestLimiter`.
- `server/src/middleware/csrf.ts` — Restricted loopback, 7 tunnel suffixes, and untrusted `x-forwarded-host` strictly to `!isProduction`.
- `server/src/middleware/rateLimit.ts` — Added `ingestLimiter` (`1200/m`), `staticLimiter` (`300/m`), `qeegComputeLimiter` (`30/m`), `webhookLimiter` (`120/m`).
- `server/src/modules/neural-db/{neural-db.routes,neural-db.service}.ts` — Verified-pro/`ADMIN` guard on `/stats` & `/export`; owner-scoping on `/samples` for general users; anti-self-verification on `/verify`; `ADMIN` bypass on `GET /samples/:id`.
- `server/src/modules/consultations/{consultations.routes,consultations.schemas,consultations.service}.ts` — Default `scope='mine'`, verified-pro/`ADMIN` guard on `queue`/`all`, `neuralSampleId` ownership guard, `409 TICKET_CLAIMED_BY_OTHER`, `financialLimiter`.
- `server/src/modules/qeeg/qeeg.routes.ts` — `requireQeegAuthOrIngest` middleware, `qeegComputeLimiter`, admin-only `concurrency` internals on `/health`.
- `server/src/modules/search/search.service.ts` — `verificationStatus: 'VERIFIED'` filter + safe public `select` omitting `licenseOrOrcidNumber`, `verificationNote`, `verifiedById`.
- `server/src/modules/moderation/moderation.routes.ts` & `server/src/modules/users/professional.service.ts` — `410 LEGACY_ENDPOINT_DISABLED` in prod; transactional `VerificationAuditLog` (`ADMIN_LEGACY_PROFILE_OVERRIDE`) in non-prod.
- `server/src/modules/verification/verification.routes.ts` — Gated `x-simulate-ocr-failure` to `!production`.
- `server/src/modules/rewards/{rewards.routes,rewards.service}.ts` — Redemption FSM + optimistic concurrency + anti-self-approval + `financialLimiter`.
- `server/src/modules/contributions/contributions.service.ts` — `/publications` filtered strictly to `APPROVED`.
- `server/src/modules/databank/databank.routes.ts` — Attached `financialLimiter` on `POST /:id/purchase`.
- `server/src/modules/payments/{payments.routes,payments.service}.ts` — Attached `webhookLimiter`; required `ADMIN` role on `simulate-paid` in production.
- `server/src/modules/realtime/realtime.routes.ts` — Changed `GET /security-status` to `requireAdmin`.

### Node-RED, Launchers & Tests
- `node_red/flows.json` — Added `x-nodered-secret` header on Tab 3 `POST /api/qeeg/analyze-csv`.
- `node_red/settings.js` — Fail-fast missing secrets & restricted `httpNodeCors` in production.
- `start_unified_server.py` — Opt-in `--share` tunnel; demo password removed from stdout.
- `share_public.bat` — Removed hardcoded public IPv4; added security warning banner.
- `server/tests/{discovery_and_moderation,fintech_security_and_payments,unified_eeg_and_startup_pillars}.test.ts` — Updated assertions to match hardened contracts.
- `server/tests/phase1_p0_security.test.ts` *(new)* — 7 targeted P0 security regression tests.

---

## 3. Endpoints Changed (Security & Auth Summary)

| Endpoint | Previous Behavior | Hardened Behavior |
| :--- | :--- | :--- |
| `GET /api/neural-db/stats`, `GET /api/neural-db/export` | `requireAuth` only | Verified professional or `ADMIN` (`403` otherwise) |
| `GET /api/neural-db/samples` | All samples for any logged-in user | General users scoped to own `uploaderId`; verified pro/`ADMIN` see all |
| `GET /api/neural-db/samples/:id` | Owner or verified pro | Owner, verified pro, or `ADMIN` |
| `PATCH /api/neural-db/samples/:id/verify` | Self-verification allowed | Blocked with `403 SELF_VERIFICATION_PROHIBITED` |
| `GET /api/consultations` | Default `scope=all` open to any user | Default `scope=mine`; `queue`/`all` require verified pro or `ADMIN` (`403`) |
| `POST /api/consultations` | Any `neuralSampleId` attachable | Ownership check (`403` if foreign unless `ADMIN`) + `financialLimiter` |
| `POST /api/consultations/:id/replies` | Any pro could reply over claimed ticket | `409 TICKET_CLAIMED_BY_OTHER` if claimed by another clinician |
| `GET /api/qeeg/cases`, `POST /analyze-case`, `POST /analyze-csv`, `GET /export-pdf-summary` | Unauthenticated, no compute limiter | `requireQeegAuthOrIngest` (`401` if unauth/bad secret) + `qeegComputeLimiter` |
| `GET /api/qeeg/health` | Exposed queue internals publicly | `concurrency` included for `ADMIN` only |
| `GET /api/search?category=professionals` | Exposed unverified profiles, license & admin notes | `VERIFIED` only + safe public `select` |
| `PATCH /api/admin/verifications/:id` | Bypassed `VerificationAuditLog` | `410` in prod; transactional `VerificationAuditLog` in non-prod |
| `POST /api/verifications` | `x-simulate-ocr-failure` active in prod | Ignored when `NODE_ENV=production` |
| `POST /api/admin/rewards/redemptions/:id/decision` | No FSM or self-approval check | Strict FSM + optimistic lock + `403 SELF_APPROVAL_PROHIBITED` |
| `GET /api/contributions/publications` | Returned `SUBMITTED`/`UNDER_REVIEW` | `APPROVED` only |
| `GET /api/realtime/security-status` | `requireAuth` | `requireAdmin` (`403` for non-admin) |
| `POST /api/payments/topup-orders/:orderCode/simulate-paid` | Any user in prod if sandbox flag enabled | Requires `ENABLE_SANDBOX_PAYMENTS=true` **and** `ADMIN` in prod |
| `POST /api/payments/webhook/bank-transfer`, `/api/devices/ingest/*`, `/uploads`, `/clinical-workstation` | Unthrottled / pre-`globalLimiter` | Protected by `webhookLimiter`, `ingestLimiter`, `staticLimiter` |

---

## 4. Verification Results

| Check | Result | Exit Code |
| :--- | :--- | :---: |
| `npm.cmd run typecheck` (`server` + `client`) | **PASS** (0 errors) | `0` |
| `npm.cmd run build -w client` | **PASS** (`2031` modules, `928ms`) | `0` |
| `npm.cmd test -w server` (Vitest on `pbl4_web_test`) | **PASS** — **11/11 files, 73/73 tests** (`60.41s`) | `0` |
| Live Playwright Web Audit (`Guest`, `hoa_health`, `dr_minh`, `admin`) | **PASS** — all routes, tabs, guards, session flows & API regressions green | `0` |
| `node_red/flows.json` syntax & `start_unified_server.py` `py_compile` | **PASS** | `0` |

---

## 5. Known Limitations (Remaining for Phase 3–6)
- **EEG Data & DSP (`Phase 3`):** Silent CSV truncation (`350,000` chars Web / `120,000` DataBank / `15,000` rows TS / `30s` Python), raw EEG discard, `T3`/`T4` dropped/misassigned, `featureVector80` divergence between Python and TS fallback, pre-checked `deidentifiedConfirmed`, synthetic `case_ads1299_hardware` fallback in TS, and amber segment badge clipped on `case_healthy_alpha` under TS fallback (`phase2_doctor_qeeg.png`).
- **Database & Consent (`Phase 4`):** `eeg_datasets.json` & `communities.json` remain flat JSON outside PostgreSQL with `accessHistory` capped at `100` entries; `DataBankListing` resale consent check; missing FK indexes; raw-SQL constraint drift.
- **Staging/Production Infrastructure & CI (`Phase 5–6`):** No `Dockerfile`, TLS reverse proxy, object storage, `pg_dump`/PITR backups, structured logging (`pino`), Sentry, Redis, or GitHub Actions CI test workflow; `embedded-postgres` still in `devDependencies`; `qeeg_service/requirements.txt` missing.
- **Other Deferred Hardening:** `AdminPage` native `prompt`/`alert` & modal focus traps, `hardware/src/neurolink_bridge.py` optional ingest header for `/api/qeeg/analyze-csv`, `getNeuralSampleById` test case for `ADMIN`, broader platform `AuditLog`, MFA/reset password/email verification.

*Updated after Phase 2 verification. Phase 1 + Phase 2 remain uncommitted awaiting approval.*
