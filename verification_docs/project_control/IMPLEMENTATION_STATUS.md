# NeuroLink V1.1 — Implementation, Testing & Phase 5 Reconciliation Status

**Purpose**: Distinguish code existence from verified testing, live local execution, deployment, and production readiness, and reconcile all **35** Phase 4 / Phase 5 / DEP phases chronologically.

---

## 1. Strict Separation Matrix

| Dimension | Current Verdict | Ground Truth Summary |
| :--- | :--- | :--- |
| **Implemented (Code on Disk)** | `26/27` (`17` full, `9` partial, `1` not implemented) | Full web, backend, qEEG, Node-RED, and Docker Compose/Caddy configs exist in working tree (`159` uncommitted items). |
| **Tested (Automated Suites)** | `PARTIALLY_TESTED` *(Mixed freshness)* | `161/161` no-DB unit/contract + hardware pytest fresh in `DEP-4C`/`DEP-5D` (`2026-12-27`), **but** `17` PG-backed Vitest suites (`134/134`) + `3` isolated specs (`18/18`) are **STALE** since `2026-12-26` (`E2A.2`), `qeeg_service` pytest (`22/22`) last ran `2026-12-27` in `DEP-1`, `mobile/` has `0` tests, and `lint`/Trivy/`hadolint` do not exist/run. |
| **Runtime Verified (Live Execution)** | `RUNTIME_VERIFIED` *(Local Loopback + Simulator Only)* | `DEP-4D` (`2026-12-27`) verified PG 16.14 + Express + FastAPI + Node-RED + Playwright across 3 viewports using simulators; **zero** Docker/Caddy runtime verification, **zero** physical hardware HIL. |
| **Deployed (Public Host)** | `NOT_DEPLOYED` *(Full Stack)* / `DEPLOYED` *(Landing Page Only)* | GitHub Pages serves static `LandingPage` only (`VITE_STATIC_HOST=true`). Zero containers built or deployed to any VPS. |
| **Production-Ready** | **`NOT APPROVED`** | Blocked by `F-001`, uncommitted tree, zero Docker/VPS validation, missing off-host backup + PITR, uncalibrated AI heuristics, OCR stub, Linux PDF font defect, `GAP-01`, `PHYSICAL_HIL = NOT PERFORMED`. |

---

## 2. Stage 5 — Test & Runtime Evidence Breakdown (All 7 Buckets)

### Bucket 1: Unit Tests
- **Latest Fresh Results (`2026-12-27`)**:
  - `DEP-5D` ([`PHASE5D_DEP5D_STATIC_VALIDATION.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_STATIC_VALIDATION.md)):
    - [`client/vitest.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/vitest.config.ts) (`hardwareIntegration.test.ts`): **`12/12` PASS** (`0` failed, `0` skipped)
    - [`server/vitest.dep1.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep1.config.ts) (`dep1_security.unit.test.ts`): **`16/16` PASS** (`0` failed, `0` skipped)
  - `DEP-4C` ([`PHASE5D_DEP4C_TEST_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4c/PHASE5D_DEP4C_TEST_REPORT.md), referenced unmodified in `DEP-4D`): **`161/161` PASS**:
    - Client (`12`) + Server no-PG `dep1` (`16`) + `dep2b` (`32`, 21 `it` + `it.each`) + `dep2c` (`30`, 24 `it` + `it.each`) + `dep2d1` (`20`) + `dep3` (`7`) + `dep4c` (`20`) + `hardware/tests/test_v3_studio_and_bridge.py` (`24/24` with ephemeral `NODERED_INGEST_SECRET`; `22/24` intentionally fail-closed without it).
  - `DEP-1` ([`PHASE5D_DEP1_TEST_EVIDENCE.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP1_TEST_EVIDENCE.md)):
    - [`qeeg_service/tests/test_qeeg_service.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/tests/test_qeeg_service.py): **`22/22` PASS** (`15` `def test_*` + parametrize expansions; 3 warnings from local Python 3.15.2 / `scikit-learn 1.9.1` vs pinned `1.8.0`).
- **Gaps**:
  - `mobile/` has `0` unit tests; `client/` has `0` React UI/component tests beyond `hardwareIntegration.test.ts`.
  - `hardware/tests/test_main.py` (`1`), `test_parser.py` (`2`), and `test_protocol_and_dsp.py` (`4`) were not included in `DEP-2D.1..4D` pytest runs.
  - `qeeg_service/tests/test_qeeg_service.py` was not re-run in `DEP-2..DEP-5E` and never ran inside Python 3.12 (`scikit-learn==1.8.0`). `verify_filter_ablation.py` has no Phase 5D execution record.

### Bucket 2: Integration Tests (PostgreSQL & Multi-Service)
- **Recorded Vitest PG Runs — STALE**:
  - `npm test -w server` ([`vitest.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.config.ts)): **`17/17` files, `134/134` PASS** last run in **`Phase 5D-E2A / E2A.1 / E2A.2` (`2026-12-26`)** ([`PHASE5D_E2A1_TEST_VALIDATION.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_TEST_VALIDATION.md)). **Current disk state has `23` `*.test.ts` files** (`17` original + `6` `dep*.unit.test.ts`), and all `DEP-1..DEP-5E` phases kept PG stopped and explicitly **did NOT run** `npm test -w server`.
  - `npx vitest run --config vitest.isolated.config.ts`: **`3/3` `*.spec.ts` files, `18/18` PASS** (`7 + 6 + 5`) + `3/3` negative DB guard rejections, last run in **`E2A.2` (`2026-12-26`)** ([`PHASE5D_E2A2_COMMIT_MANIFESTS.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A2_COMMIT_MANIFESTS.md)). **STALE** across all `DEP-1..DEP-5E` edits. Note: `vitest.isolated.config.ts` and `vitest.dep*.config.ts` are not wired into `server/package.json` scripts.
- **Fresh Loopback Integration (`2026-12-27`)**:
  - `DEP-4D` ([`PHASE5D_DEP4D_E2E_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4d/PHASE5D_DEP4D_E2E_REPORT.md)): Non-Vitest loopback integration across PG + Express + Node-RED + FastAPI qEEG passed Scopes A, B, C, E (`DEP-2D.1` 10/10 defect fixes, `DEP-4C` simulator/replay).
- **Gaps**: Live Express boot under `STATE_STORE_BACKEND=postgres` not re-tested after `DEP-2D.1..5E` (last tested Phase 5D-A `2026-12-25`); Node-RED Tab 4 (`tab-esp32-simulator`) inject triggers not run live against `:4000`; `GAP-01` (`rotate-key`) missing; remote GitHub Actions CI (`ci-quality-gates.yml`) `NOT EXECUTED`.

### Bucket 3: E2E Tests
- **`DEP-4D` (`2026-12-27`)** ([`PHASE5D_DEP4D_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4d/PHASE5D_DEP4D_FINAL_GATE.md)): `SOFTWARE_E2E = PASS`, `SIMULATOR = USED`. Scopes A (`6/6`), B (`6/6`), C (`4/4`), D (Playwright `1440x900`, `768x1024`, `375x812`, 0 console/page/HTTP errors, 0 px overflow, 4 screenshots), E (`6/6` failure/recovery), F (hygiene/cleanup).
- **`DEP-3` (`2026-12-27`)** ([`PHASE5D_DEP3_TEST_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep3/PHASE5D_DEP3_TEST_REPORT.md)): `10/10` scenarios (`SIM-DEP3.A` simulator) + 3 post-polish mock screenshots.
- **Earlier Flows (Pre-DEP-1)**: Phase 5C / 5D-A Web Playwright regression (`2026-12-25..26`); Mobile UI screenshots (`2026-11-24`).
- **Gaps**: All DEP-3/4D E2E runs used synthetic simulators; full social, VietQR, verification upload, DataBank, Consultation escrow, and Mobile (`:5174`) E2E flows were NOT re-run post-DEP; zero E2E tests ran behind Docker + Caddy TLS.

### Bucket 4: Static Checks
- **Passed (`2026-12-26..27`)**:
  - `npm run typecheck -w server & -w client`: **PASS** (`DEP-5D`)
  - `npm run build -w server & -w client` + `client/dist` secret scan (`31` files, `0` leaks) + `npm ci --dry-run` + `npx prisma validate`: **PASS** (`DEP-5B`)
  - Custom offline Python validators (`validate_dep5c.py`, `validate_dep5d.py`, `dep5e_validation.json`): Caddyfile syntax/redaction, Compose DAG/networks/ports/volumes, `53/53` env parity, `0` secret literals, `.dockerignore` (`199/199` & `11/11`), `580/580` imports, `git check-ignore`: **PASS** (`DEP-5C..5E`)
  - `python -m py_compile` (`qeeg_service`, `neurolink_bridge.py`): **PASS** (`E2A / DEP-2D.1 / DEP-5B`)
  - `.github/workflows/ci-quality-gates.yml` local YAML + `21/21` `bash -n`: **PASS locally** (`REMOTE CI RUN = NOT EXECUTED`)
- **Failed / Not Executed / Missing**:
  - `arduino-cli 1.5.1` preprocess (`DEP-4A`): **FAIL** (exit 1: `Adafruit_GFX.h` and `NimBLE-Arduino 2.x` missing)
  - `lint` scripts (`ESLint`): **NOT PRESENT** in root, `server`, `client`, or `mobile`
  - `typecheck:mobile` & `build:mobile`: Not re-verified in `DEP-1..5E`
  - `caddy validate`, `caddy adapt`, `docker compose config`, `docker build`, `yamllint`, `actionlint`, `hadolint`, `nginx -t`, `trivy`, remote `ci-quality-gates.yml`: **NOT EXECUTED**
  - Open static defects: `qeeg_service/app.py:70-75` hardcoded Windows font path; unpinned base image tags (no `@sha256`).

### Bucket 5: Live Local Runtime Verification
- **Latest Full-Stack Run (`DEP-4D`, `2026-12-27T17:08:40Z..17:12:16Z`)**: Isolated loopback on `127.0.0.1` (PG 16.14 `:15432`, 43 tables, 9 migrations; FastAPI `:18001`; Express `:14000`, `STATE_STORE_BACKEND` unset/`json`; Node-RED 5.0.12 `:11880`; static/SSE proxy `:15173`) + Playwright Chrome + `hardware_simulator.mjs` + `eeg_replay.mjs`. Verified `/api/health/live` (200 during PG stop), `/api/health/ready` (503 -> 200 auto-recovery), SSE auto-recovery (`404 COMMAND_LOST_AFTER_RESTART`), FastAPI outage recovery, clean teardown (`PG_PROC=0`, `LISTEN_COUNT=0`, `SECRET_LEAKS_IN_LOGS=0`).
- **Gaps**: Zero live runtime tests of Docker, Caddy, Nginx client, `STATE_STORE_BACKEND=postgres` on `pbl4_web` (still at Migration #8), `mobile/` (`:5174`), `start_unified_server.py`, or Linux PDF export.

### Bucket 6: Physical Hardware Tests
- **Status**: **`PHYSICAL_HIL = NOT PERFORMED`**, **`FIRMWARE_BUILD = DEFERRED`**.
- **Observed Workstation State (`DEP-4A`)**: Zero physical ESP32/ADS1299 hardware connected (`COM3/4/7/8/9/10` are Bluetooth BTHENUM; `COM10` blocked). `arduino-cli` failed. Firmware `wss://` TLS, 197B CRC/sequence counter, `4001` loop fix, 10 physical HIL tests, 50 Hz CMRR, IEC 60601-1 Type BF (<10 µA DC leakage), and KiCad/Gerber/BOM archival are all unperformed.

### Bucket 7: Cloud / VPS / Docker Deployment Tests
- **GitHub Pages (`.github/workflows/deploy-pages.yml`)**: `DEPLOYED_STATIC_SHOWCASE_ONLY` (`VITE_STATIC_HOST=true`, `VITE_BASE_PATH=/Ktrinh1203/`, `LandingPage` only; auth/API blocked).
- **Full-Stack VPS & Docker**: **`NOT DEPLOYED`**, `CURRENT_PC_DOCKER_INSTALLATION = NOT REQUIRED`, `VPS_DOCKER_INSTALLATION = DEFERRED`, `VPS_DEPLOYMENT = NOT PERFORMED`, `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`, `PRODUCTION_READINESS = NOT APPROVED`. Zero Docker images built, zero containers started, zero VPS/DNS/TLS provisioned, no off-host backup/PITR.

---

## 3. Stage 6 — Complete Phase 5 Reconciliation (All 35 Phases / Subphases)

**Directory Audit**: Root `*PHASE*.md` / `*DEP*.md` = **`0`** (all Phase 4..DEP-1 reports live in `docs/`; all `DEP-2A..5E` reports live in `verification_docs/phase5d/`, totaling **`14` subdirectories / `111` files**). `verification_docs/phase5d/dep4b/` is **NOT FOUND** (`FIRMWARE_BUILD = DEFERRED`).

| # | Phase | Date (UTC) | Objective & Key Output | Gate Result | Key Remaining Restrictions / Notes |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `Phase 4` | 2026-12-25 | Design-only DB migration plan (4 docs) | `STRICTLY DESIGN-ONLY ARTIFACT` | Runtime dual-store split persisted ([`PHASE4_DATABASE_MIGRATION_PLAN.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE4_DATABASE_MIGRATION_PLAN.md)) |
| 2 | `Phase 5A` | 2026-12-25 | Migration #9 (`7` models, `8` enums, triggers) on isolated DB | `ALL PHASE 5A VALIDATION GATES PASSED` | `pbl4_web` left at Migration #8; FKs commented ([`PHASE5A_MIGRATION_VALIDATION.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5A_MIGRATION_VALIDATION.md)) |
| 3 | `Phase 5B` | 2026-12-25 | JSON-to-PG ETL, reconciler, rollback scripts (14 tests) | `PHASE 5B REHEARSAL COMPLETE` | Runtime still on JSON store ([`PHASE5B_JSON_MIGRATION_IMPLEMENTATION_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5B_JSON_MIGRATION_IMPLEMENTATION_REPORT.md)) |
| 4 | `Phase 5C` | 2026-12-25 | Repository abstraction (`state-store/`), `json`/`shadow_verify`/`postgres` | `PHASE 5C COMPLETE` | Default `json`; `F-001` blocks prod PG ([`PHASE5C_TEST_VALIDATION.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5C_TEST_VALIDATION.md)) |
| 5 | `Phase 5D-A` | 2026-12-25 | Isolated staging PG rehearsal & native backup/restore | `[GATE_STATUS: BLOCKED]` *(partial)* | Discovered 3 orphan `NeuralTrainingSample` rows in `pbl4_web` ([`PHASE5D_A_STAGING_REHEARSAL_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_A_STAGING_REHEARSAL_REPORT.md)) |
| 6 | `Phase 5D-B` | 2026-12-25 | Forensic audit of 3 orphan `datasetId` rows | `INVESTIGATION_COMPLETE` | 3 orphans + 3 unguarded write paths open ([`PHASE5D_B_ORPHAN_INVESTIGATION.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_B_ORPHAN_INVESTIGATION.md)) |
| 7 | `Phase 5D-C1` | 2026-12-26 | Harden active `datasetId` write paths (`qeeg-save.service.ts`) | `APPROVED WITH RESTRICTIONS` | No cross-store 2PC in `json` mode; F-001 active ([`PHASE5D_C1_IMPLEMENTATION_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C1_IMPLEMENTATION_REPORT.md)) |
| 8 | `Phase 5D-C2` | 2026-12-26 | Read-only preflight for orphan remediation | `READY WITH RESTRICTIONS` | Export eligibility deferred to C2.1 ([`PHASE5D_C2_PREFLIGHT_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C2_PREFLIGHT_REPORT.md)) |
| 9 | `Phase 5D-C2.1` | 2026-12-26 | Fail-closed `nl-training-eligibility-v1` on `/neural-db/export` | `APPROVED WITH RESTRICTIONS` | Yields 0 eligible rows in `json` mode ([`PHASE5D_C21_IMPLEMENTATION_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C21_IMPLEMENTATION_REPORT.md)) |
| 10 | `Phase 5D-C2.2` | 2026-12-26 | `pg_dump` backup + lossless archive of 3 orphan rows | `APPROVED` | Local drive `D:\` only; off-host DR pending ([`PHASE5D_C22_IMPLEMENTATION_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C22_IMPLEMENTATION_REPORT.md)) |
| 11 | `Phase 5D-C2.3` | 2026-12-26 | Set `datasetId = NULL` on 3 orphan rows in `pbl4_web` | `APPROVED` | 0 orphans remain; PG cutover not started ([`PHASE5D_C23_POST_REMEDIATION_AUDIT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_C23_POST_REMEDIATION_AUDIT.md)) |
| 12 | `Phase 5D-D` | 2026-12-26 | Risk register `F-001..F-030` & FK readiness review | `NOT READY` | 30 findings (`F-001` CRITICAL, 10 HIGH) block PG cutover ([`PHASE5D_D_FINAL_GATE_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md)) |
| 13 | `Phase 5D-E1` | 2026-12-26 | Remediation roadmap `5D-E2A..E2G` for `F-001..F-011` | `READY FOR REMEDIATION IMPLEMENTATION` | `5D-E2B..E2G` not executed ([`PHASE5D_E1_FINAL_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E1_FINAL_REPORT.md)) |
| 14 | `Phase 5D-E2A` | 2026-12-26..27 | 5-job GitHub Actions `.github/workflows/ci-quality-gates.yml` | `APPROVED WITH RESTRICTIONS` | Remote CI not executed ([`PHASE5D_E2A_IMPLEMENTATION_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_IMPLEMENTATION_REPORT.md)) |
| 15 | `Phase 5D-E2A.1` | 2026-12-26..27 | Synthetic Phase 5B test fixtures (`server/tests/fixtures/phase5b/`) | `APPROVED` | Remote CI not executed ([`PHASE5D_E2A1_IMPLEMENTATION_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_IMPLEMENTATION_REPORT.md)) |
| 16 | `Phase 5D-E2A.2` | 2026-12-26..27 | Pre-commit audit & Option B commit manifests (88 files) | `AWAITING EXPLICIT APPROVAL` *(partial)* | No commit/push executed; last run of `npm test -w server` (`134/134`) & isolated specs (`18/18`) ([`PHASE5D_E2A2_PRECOMMIT_AUDIT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A2_PRECOMMIT_AUDIT.md)) |
| 17 | `Phase 5D-E3` | 2026-12-26 | Production deployment readiness audit (`E3-001..E3-024`) | `READY WITH RESTRICTIONS` | 3 CRITICAL (`E3-001..003`) + 10 HIGH blockers open ([`PHASE5D_E3_FINAL_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FINAL_REPORT.md)) |
| 18 | `DEP-0` | 2026-12-26 | Deployment infra design, cost plan, `DEC-01..DEC-08` | `READY WITH RESTRICTIONS` | Design-only ([`PHASE5D_DEP0_FINAL_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_FINAL_REPORT.md)) |
| 19 | `DEP-0.1` | 2026-12-27 | Backup bundle + fast-forward `main` (`99b3859 -> 9ae97f7`) | `APPROVED` | Zero commit/push/deploy ([`PHASE5D_DEP01_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP01_FINAL_GATE.md)) |
| 20 | `DEP-1` | 2026-12-27 | Harden Node-RED, FastAPI qEEG, `/ws/hardware`, Workstation CSP | `APPROVED WITH RESTRICTIONS` | `qeeg_service` pytest `22/22` here; PG Vitest skipped ([`PHASE5D_DEP1_FINAL_REPORT.md`](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP1_FINAL_REPORT.md)) |
| 21 | `DEP-2A` | 2026-12-27 | Node-RED runtime & IoT audit + isolated probe | `APPROVED WITH RESTRICTIONS` | `fn-eval-alerts` assertion failed (fixed in DEP-2B) ([`PHASE5D_DEP2A_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_FINAL_GATE.md)) |
| 22 | `DEP-2B` | 2026-12-27 | Fix Node-RED `DEFECT-1..5`, `node_red/Dockerfile`, 32 tests | `APPROVED WITH RESTRICTIONS` | Docker build & PG Vitest not run ([`PHASE5D_DEP2B_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2b/PHASE5D_DEP2B_FINAL_GATE.md)) |
| 23 | `DEP-2C` | 2026-12-27 | Device protocol (`device-protocol.ts`), ACK/TTL, 30 tests | `APPROVED WITH RESTRICTIONS` | HIL/firmware/Docker not performed; in-memory state ([`PHASE5D_DEP2C_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2c/PHASE5D_DEP2C_FINAL_GATE.md)) |
| 24 | `DEP-2D` | 2026-12-27 | Live 4-service integration & restart-recovery audit | `NOT READY` | Uncovered 10 defects (`G1`, `H7`, `G2`, etc.) ([`PHASE5D_DEP2D_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d/PHASE5D_DEP2D_FINAL_GATE.md)) |
| 25 | `DEP-2D.1` | 2026-12-27 | Remediate all 10 `DEP-2D` defects without DDL migrations (20 tests) | `APPROVED WITH RESTRICTIONS` | In-memory trackers; HIL/Docker/PG Vitest not run ([`PHASE5D_DEP2D1_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d1/PHASE5D_DEP2D1_FINAL_GATE.md)) |
| 26 | `DEP-3` | 2026-12-27 | `HardwareDevicePanel.tsx` + `GAP-02/03/06` + Stage E Playwright | `APPROVED WITH RESTRICTIONS` | Simulator-only; `GAP-01` deferred ([`PHASE5D_DEP3_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep3/PHASE5D_DEP3_FINAL_GATE.md)) |
| 27 | `DEP-4A` | 2026-12-27 | Hardware & ESP32 firmware audit + `arduino-cli` check | `NOT READY` | Missing libs block DEP-4B; 4 CRIT + 14 HIGH findings ([`PHASE5D_DEP4A_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4a/PHASE5D_DEP4A_FINAL_GATE.md)) |
| 28 | `DEP-4B` | *N/A* | ESP32 firmware library setup, fixes, `arduino-cli` build | `NOT FOUND (FIRMWARE_BUILD = DEFERRED)` | Directory `verification_docs/phase5d/dep4b/` does not exist |
| 29 | `DEP-4C` | 2026-12-27 | Class A cross-layer fixes, `protocol_contract.json`, `161/161` suite | `APPROVED WITH RESTRICTIONS` | `PHYSICAL_HIL = NOT PERFORMED`; `FIRMWARE_BUILD = DEFERRED` ([`PHASE5D_DEP4C_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4c/PHASE5D_DEP4C_FINAL_GATE.md)) |
| 30 | `DEP-4D` | 2026-12-27 | Full-stack loopback E2E (`Scopes A-F`, Playwright + Simulator) | `APPROVED WITH RESTRICTIONS` | `SOFTWARE_E2E = PASS`, `SIMULATOR = USED`, `PRODUCTION_READINESS = NOT APPROVED` ([`PHASE5D_DEP4D_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4d/PHASE5D_DEP4D_FINAL_GATE.md)) |
| 31 | `DEP-5A` | 2026-12-27 | Docker & staging preflight audit, 10 blockers mapped | `APPROVED WITH RESTRICTIONS` | Staging `NOT READY`; Docker Engine missing locally ([`PHASE5D_DEP5A_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5a/PHASE5D_DEP5A_FINAL_GATE.md)) |
| 32 | `DEP-5B` | 2026-12-27 | Non-root `Dockerfile`s (`server`, `client`, `qeeg`), `.dockerignore` | `APPROVED WITH RESTRICTIONS` *(partial)* | Docker build/runtime `NOT EXECUTED`; `@sha256` & Trivy pending ([`PHASE5D_DEP5B_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5b/PHASE5D_DEP5B_FINAL_GATE.md)) |
| 33 | `DEP-5C` | 2026-12-27 | `docker-compose.yml` (5 services, 3 nets) & `.env.staging.example` | `APPROVED WITH RESTRICTIONS` *(partial)* | Python script validated only; `docker compose config` `NOT EXECUTED` ([`PHASE5D_DEP5C_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5c/PHASE5D_DEP5C_FINAL_GATE.md)) |
| 34 | `DEP-5D` | 2026-12-27 | `Caddyfile` TLS proxy, headers/CSP, 6-service Compose (`53` vars) | `APPROVED WITH RESTRICTIONS` *(partial)* | Docker/Caddy runtime `NOT TESTED`; DNS/ACME open ([`PHASE5D_DEP5D_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_FINAL_GATE.md)) |
| 35 | `DEP-5E` | 2026-12-27 | VPS runbooks, portability audit, backup/restore, `.gitignore` fix | `APPROVED WITH RESTRICTIONS` *(partial)* | `VPS_DEPLOYMENT = NOT PERFORMED`; `PRODUCTION_READINESS = NOT APPROVED`. *Note*: [`PHASE5D_DEP5E_FINAL_GATE.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_FINAL_GATE.md#L94-L96) internally states Wave 4 pending (authored prior to Wave 4 recheck; preserved unmodified). |
