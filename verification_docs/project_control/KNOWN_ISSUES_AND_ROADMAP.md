# NeuroLink V1.1 — Known Issues Registry & Demo Priority Roadmap

**Target Repository**: `D:\Antigravity\Neurolink_V1.1`  
**Git Baseline**: `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`  

> [!IMPORTANT]
> **Explicit Boundary Notice**: **NO Azure preparation, NO DEP-6, and NO deployment have been started.** This document catalogs verified technical risks and provides a web-focused `P0` / `P1` / `P2` Demo Priority Roadmap (excluding firmware except where a web dependency exists).

---

## 1. Categorized Known Issues & Technical Risks Registry

### Critical Risks (`5`)
1. **`F-001` Production PostgreSQL Lockout**: [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) blocks `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production`. `EegDataset` and `Community` run on JSON files, cross-table FKs remain commented in [`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1134), `pbl4_web` local DB sits at Migration #8, and `GET /api/neural-db/export` fails closed (`CONSENT_METADATA_UNAVAILABLE`) in `json` mode.
2. **Uncommitted Working Tree (`159` Items)**: `33` modified and `126` untracked entries live only on local Windows disk (`git diff --cached` is empty). Cloning `HEAD` (`9ae97f7`) omits all `DEP-1`..`DEP-5E` infra, Caddy, Compose, Dockerfiles, and protocol fixes.
3. **Zero Docker / VPS Runtime Validation**: `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED` and `VPS_DEPLOYMENT = NOT PERFORMED`. `docker compose config`, `caddy validate`, `docker build`, and container healthchecks have never executed against real containers.
4. **Missing Domain, DNS & Public TLS**: No staging/production domain, DNS `A`/`AAAA`, or ACME `email` exists. Default `STAGING_SITE_ADDRESS=localhost` uses Caddy's untrusted internal CA; `auth.routes.ts:12` requires HTTPS for `secure` session cookies in `NODE_ENV=production`.
5. **Missing Off-Host Backup & PostgreSQL PITR**: Automated off-host encrypted backups, WAL archiving / Point-in-Time Recovery, and verified restore drills are absent (explicit production blocker in [`PHASE5D_DEP5E_BACKUP_AND_RESTORE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_BACKUP_AND_RESTORE.md)).

### High Risks (`8`)
6. **Linux Vietnamese PDF Font Defect**: [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L75) checks `C:/Windows/Fonts/arial.ttf`, falling back to `"Helvetica"` on Linux containers and breaking Vietnamese diacritics in server-generated ReportLab PDFs.
7. **`localStorage`-Only Clinical Annotations & Sign-Off**: [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L1993-L2031) saves physician interval annotations and clinical confirmation (`confirmedAt`/`confirmedBy`) only to browser `localStorage`, not PostgreSQL.
8. **Credential OCR Stub**: [`ocr.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/ocr.service.ts#L91-L163) has no Tesseract or raster OCR engine—it reads UTF-8 text or `OCR_TEXT_START...OCR_TEXT_END` markers and routes PNG/JPEG/WebP certificates to `MANUAL_REVIEW_REQUIRED`.
9. **ECG Functionality Absent (`NOT_IMPLEMENTED`)**: Zero ECG ML models, weights, endpoints, or UI exist (`FEAT-ECG-01`); `training-eligibility.policy.ts:8` explicitly rejects `'ECG'`.
10. **`GAP-01` Device Key Rotation Missing**: [`devices.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L152-L278) and [`HardwareDevicePanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx) have no `rotate-key` endpoint or UI.
11. **Stale PG Integration Test Baseline & Unexecuted Remote CI**: `npm test -w server` (`134/134` across `17` files) and `vitest.isolated.config.ts` (`18/18`) last ran `2026-12-26` (`E2A.2`), predating `DEP-1`..`DEP-5E` edits and the growth to `23` `*.test.ts` files on disk. [`ci-quality-gates.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) has `REMOTE CI RUN = NOT EXECUTED`.
12. **Uncalibrated 5-Class AI Heuristic & Missing 94 MB N=1 Bundle**: [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L83) references `hospital_grade_n1_3state_bundle.joblib`, which is absent from the repo; the 5-class triage layer outputs `EXPERIMENTAL_HEURISTIC_SCORE` (`UNVALIDATED_FOR_CLINICAL_TRIAGE`); zero LLM exists.
13. **`LEDGER_HMAC_SECRET` Rotation Policy Undefined**: Rotating `LEDGER_HMAC_SECRET` without key-versioning or re-signing invalidates historical `CreditTransaction` HMAC chain verification.

### Medium Risks (`6`)
14. **`MAX_UPLOAD_MB` vs Caddy `35MB` Coupling**: Raising `MAX_UPLOAD_MB` above `8MB` (up to `20MB`) exceeds Caddy's `35MB` `/api/*` cap ([`Caddyfile`](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L138)) unless updated together.
15. **`EegRawArtifact` & `S3_COMPATIBLE` Unimplemented**: Schema table exists ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1243)), but zero backend upload/S3 routes exist; personal EEG tab renders synthetic preview waves.
16. **Missing Secondary Workflows**: No post bookmarking (`FEAT-POST-01`), no consultation cancel/refund endpoint despite schema enum (`FEAT-CONS-01`), and no admin user search/suspension UI or `/api/realtime/security-status` panel (`FEAT-ADMIN-01`).
17. **Unpinned `@sha256` Digests & Missing Static Security Scanners**: Docker base tags lack `@sha256` digests; `lint` (`ESLint`), `Trivy`, `hadolint`, `yamllint`, and `nginx -t` are absent or unexecuted.
18. **Edge & Diagnostics Hardening Candidates**: `Caddyfile` does not edge-block `/api/devices/gateway/verify-auth` (relies on `x-nodered-secret`); `devices.service.ts:1203` echoes internal `NODERED_URL`; `/clinical-workstation` Express CSP allows `'unsafe-inline'`.
19. **Deferred Physical Hardware & Firmware**: `PHYSICAL_HIL = NOT PERFORMED` and `FIRMWARE_BUILD = DEFERRED` (`DEP-4A` `arduino-cli` failed on missing libraries; `DEP-4B` missing).

### Low Risks (`3`)
20. **`node_red/settings.js` CRLF Line Endings**: Harmless to Node.js inside Alpine container, minor normalization candidate.
21. **`DEP-5E` Gate Internal Wave 4 Text**: [`PHASE5D_DEP5E_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_FINAL_GATE.md#L94-L96) internally states Wave 4 pending (authored prior to Wave 4 recheck; preserved unmodified).
22. **Minor UX / Cleanup Technical Debt**: Orphaned post images left on disk after post delete; `NotificationsPage.getIcon` handles 7 of 9 enum values; hardcoded doctor quick-share usernames in `PatientEegSummaryView.tsx:107-123`; static demo projects in `ContributionsPage` / `ProfessionalDashboardPage`.

---

## 2. Stage 8 — Demo Priority Roadmap (`P0` / `P1` / `P2`, Web-Focused)

### `P0` — Must Work for Web Demo

#### `P0-1`: Clean Commit & Release Snapshot of Approved Web/Infra Changes
- **Current Status**: `159` uncommitted working-tree items (`33` `M`, `126` `??`); `HEAD` (`9ae97f7`) lacks `DEP-1`..`DEP-5E`.
- **Blocking Issue**: Any remote clone or clean demo checkout misses Dockerfiles, Caddy, Compose, `.env.staging.example`, and protocol fixes.
- **Required Action**: Audit all `159` items, exclude temporary/local artifacts, secret-scan staged files, and commit an approved demo/release commit on a clean branch/tag.
- **Estimated Effort**: `1–2 hours`
- **Verification Method**: `git status --short` clean on demo targets; `git check-ignore .env.staging` exit `0` and `.env.staging.example` exit `1`; secret scan `0` hits.

#### `P0-2`: Fresh Full-Stack Test & Build Sweep
- **Current Status**: `161/161` no-PG unit suite passed `2026-12-27`, **but** PG Vitest (`134/134`), isolated PG specs (`18/18`), and `qeeg_service` pytest (`22/22`) predate `DEP-1`..`DEP-5E` edits.
- **Blocking Issue**: Potential regressions across `23` `*.test.ts` server suites and `qeeg_service` remain unverified after recent fixes.
- **Required Action**: Start isolated test PG, run `npm test -w server`, `npx vitest run --config vitest.isolated.config.ts`, `npm run typecheck`, `npm run build`, and `pytest qeeg_service/tests/test_qeeg_service.py`.
- **Estimated Effort**: `1–2 hours`
- **Verification Method**: Zero failures and zero skips across all suites; `tsc` and `vite build` exit `0`.

#### `P0-3`: Demo-Host Deployment Decision & Live Stack Validation
- **Current Status**: `DEP-4D` loopback (`127.0.0.1`) passed `2026-12-27`; Docker/VPS validation is `NOT PERFORMED`.
- **Blocking Issue**: Must decide between provisioning a staging VPS with Docker/Caddy vs. running the isolated local loopback demo stack on a demo machine.
- **Required Action**: Either (a) provision staging VPS, run `caddy validate`, `docker compose config`, `docker compose --env-file .env.staging up -d --build`, manual `prisma migrate deploy`, and 10-point smoke test; **or** (b) execute a clean local loopback demo runbook (`DEP-4D` topology) with `hardware_simulator.mjs` / `eeg_replay.mjs`.
- **Estimated Effort**: `2–4 hours` (local loopback) or `4–8 hours` (fresh VPS + Docker)
- **Verification Method**: Live `/api/health/ready` (`200`), Playwright smoke across Desktop/Tablet/Mobile (`0` console/5xx errors), live SSE & `/ws/hardware` simulator telemetry visible in UI.

#### `P0-4`: HTTPS & `secure` Session Cookie Flow for Demo URL
- **Current Status**: [`auth.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L12) sets `secure: isProduction` (`true` in `NODE_ENV=production`).
- **Blocking Issue**: Browser logins fail silently over plain HTTP when `NODE_ENV=production`, or show untrusted cert warnings if using `localhost` internal CA without public DNS.
- **Required Action**: Provision real demo domain + DNS + Caddy ACME TLS (for VPS), or configure trusted local CA / `NODE_ENV=development` on `127.0.0.1` loopback for local-only demo; align `CORS_ORIGINS` identically.
- **Estimated Effort**: `1–2 hours`
- **Verification Method**: Login, reload `/feed`, and mutate state (`POST /api/posts` with `x-csrf-token`) over the exact demo URL with `pbl4_sid` persisted (`200`/`201`).

#### `P0-5`: Vietnamese PDF Export Font Verification for Demo
- **Current Status**: [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L75) uses Windows `arial.ttf`, falling back to `Helvetica` on Linux.
- **Blocking Issue**: Server-generated ReportLab PDFs lose Vietnamese accents on a Linux Docker VPS.
- **Required Action**: Bundle or install a Linux UTF-8 font (e.g. `fonts-dejavu-core` / `LiberationSans` / `NotoSans`) in `qeeg_service/Dockerfile` & `app.py` for Linux VPS demos, **or** verify client A4 HTML print-to-PDF export (`QeegStudioPanel.tsx`) if running local Windows/browser print.
- **Estimated Effort**: `1–2 hours`
- **Verification Method**: Download/print Vietnamese PDF on the target demo OS and visually inspect diacritics (`ă, â, đ, ê, ô, ơ, ư`) with zero tofu/garbled glyphs.

#### `P0-6`: Seeded Demo Accounts & Sample EEG Recordings *(No Passwords in Doc)*
- **Current Status**: [`server/prisma/seed.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/seed.ts) and curated cases + `ads1299_500hz_sample.csv` exist in repo; local `pbl4_web` is at Migration #8.
- **Blocking Issue**: Clean staging/demo databases start empty without seeded users, verified doctors/researchers, communities, or EEG recordings.
- **Required Action**: Run `prisma migrate deploy` + `npm run db:seed` against the demo database (using fresh non-default demo credentials managed strictly outside Git/docs), verify `eeg_datasets.json` & `communities.json`, and preload `eeg_replay.mjs` / `ads1299_500hz_sample.csv`.
- **Estimated Effort**: `1 hour`
- **Verification Method**: Demo login succeeds for General User, Verified Doctor, Verified Researcher, and Admin personas; `/eeg-hub` renders curated + replayed waveforms.

#### `P0-7`: Honest Demo Script & UI Capability Disclaimers
- **Current Status**: 9 features are partial/mocked (simulated EEG cases, uncalibrated 5-class AI heuristics, sandbox `simulate-paid`, OCR UTF-8 stub, absent ECG).
- **Blocking Issue**: Presenting synthetic/heuristic outputs as clinically validated or live-hardware measurements violates accuracy and medical software ethics.
- **Required Action**: Prepare a concise demo script and verify UI labels clearly state: (1) EEG hardware stream uses `hardware_simulator.mjs` / pre-recorded `ads1299_500hz_sample.csv`; (2) 5-class AI output is an unvalidated experimental heuristic (`UNVALIDATED_FOR_CLINICAL_TRIAGE`); (3) VietQR payment confirmation uses sandbox `simulate-paid`; (4) credential OCR falls back to manual review on images; (5) ECG is deferred / not implemented.
- **Estimated Effort**: `1 hour`
- **Verification Method**: Dry-run demo walkthrough confirming zero overstated claims across every slide/screen.

---

### `P1` — Important but Deferrable (Post-Demo Staging Hardening)
- **PostgreSQL Cutover Planning (`F-001`)**: Complete Phase 5D cutover checks, apply Migration #9 on target DB, validate `STATE_STORE_BACKEND=postgres`, and unlock `GET /api/neural-db/export`.
- **Server-Side Persistence of Physician Annotations & Sign-Off**: Migrate `localStorage` (`neurolink_eeg_review_<caseId>`) in `QeegStudioPanel.tsx` into PostgreSQL tables/columns.
- **`GAP-01` Device Key Rotation**: Implement `POST /api/devices/:id/rotate-key` and `HardwareDevicePanel.tsx` rotation flow.
- **Real Credential OCR Integration**: Replace `ocr.service.ts` UTF-8 stub with real image/PDF OCR (e.g. Tesseract/worker) for scanned certificates.
- **Off-Host Encrypted Backup & PITR**: Automate `pg_dump -Fc` + volume backups, WAL archiving/PITR, off-host replication, and tested restore drills.
- **Supply-Chain & Static Tooling**: Pin `@sha256` base digests, execute `Trivy` + `hadolint` + `yamllint` + remote `ci-quality-gates.yml`, and add `ESLint` `lint` scripts.
- **Edge & Upload Hardening**: Confirm `MAX_UPLOAD_MB` product cap (`<=8MB` vs raising Caddy `35MB`), add `/api/devices/gateway/verify-auth` `403` edge block in `Caddyfile`, strip `NODERED_URL` echo at `devices.service.ts:1203`, and normalize `node_red/settings.js` to LF.

### `P2` — Future Development (Long-Term Roadmap)
- **ECG Signal Processing & ML (`FEAT-ECG-01`)**: Implement ECG ingestion, DSP pipeline, and validated ECG ML model.
- **94 MB N=1 Model Bundle & Clinical Calibration**: Package/host `hospital_grade_n1_3state_bundle.joblib`, run prospective clinical validation, and calibrate 5-class probabilities.
- **`S3_COMPATIBLE` Object Storage Migration**: Implement `EegRawArtifact` upload/download routes with KMS-encrypted `S3_COMPATIBLE` storage and migrate avatar/post media off local disk.
- **Automated Outbound Banking & Payment Gateway API**: Replace `simulate-paid` and manual payout VietQR with real bank webhook/disbursement integration and `LEDGER_HMAC_SECRET` key-versioning.
- **Missing Secondary Features**: Post bookmarking, consultation cancel/refund endpoint, and Admin user search/suspension UI + security-status dashboard.
- **Mobile & Physical Hardware Resumption**: Resume `mobile/` Capacitor Android testing/release and execute `DEP-4B` ESP32 firmware build + 10-test physical HIL benchtop suite (including `wss://` TLS and IEC 60601-1 Type BF validation).
