# Phase 5D-E2A CI Validation Report

> **Phase:** `5D-E2A` (Automated CI/CD Quality Gates)  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Final Gate Classification:** **`APPROVED WITH RESTRICTIONS`**  
> **Critical Honesty Notice:** Local re-verification **PASSED** (`exit 0` across all executed checks after the Defect #1 fix). **Remote GitHub Actions execution has NOT YET EXECUTED** because both [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) and [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) are currently untracked (`??`) in the git working tree (with prior uncommitted Phase 5B–5D changes locally), and a clean remote `actions/checkout@v4` will hit an `ENOENT` restriction because `.gitignore:14` ignores `server/storage/`.

---

## 1. Local Validation vs. Remote GitHub Actions Matrix

| Gate / Verification Surface | Local Validation Status | Remote GitHub Actions Status | Notes & Evidence |
| --- | --- | --- | --- |
| Workflow YAML structure & DAG | **PASSED (Partial Tooling)** | **NOT EXECUTED** | `0` tabs, `5` top-level keys, `valid_2space_indent: true`, `has_dag_cycle: false`, `expr_in_run_count: 0`, all referenced scripts/paths verified; `PyYAML=False` & `actionlint=False` locally |
| Shell syntax (`bash -n`) | **PASSED** (`21/21`) | **NOT EXECUTED** | All `21` `run:` blocks parsed with `returncode: 0` via Windows `bash.EXE` |
| `schema-and-static` commands | **PASSED** (`6/6`) | **NOT EXECUTED** | `prisma validate`, `db:generate`, `server` & `client` `typecheck` & `build` all `returncode: 0` (local Node `v24.22.1` vs CI Node `22`) |
| `backend-unit-and-integration` | **PASSED** (`17/17` files, `134/134` tests) | **NOT EXECUTED (Blocked by `.gitignore:14` `ENOENT` on clean checkout)** | Re-verified locally against isolated `neurolink_ci_unit_test` (`9` migrations, `198.57s`, `STATE_STORE_BACKEND=json`) + isolated `phase5b_json_migration.test.ts` verbose run (`14/14`, CLI child-process test `1979ms`); clean remote `actions/checkout@v4` lacks `server/storage/` unless synthetic fixtures are added in a follow-up PR |
| `postgres-isolated-tests` | **PASSED** (`3/3` files, `18/18` tests) | **NOT EXECUTED** | Executed against isolated local `neurolink_ci_isolated_test` (`9` migrations deployed, `11.65s`), plus `3/3` negative fail-closed checks |
| `qeeg-python-syntax` | **PASSED** (`app.py` + `5` `src/*.py`) | **NOT EXECUTED** | `python -m py_compile` exited `0`; FastAPI/`pytest` runtime deferred (`qeeg_service/requirements.txt` absent) |
| `quality-gate-summary` | **SYNTAX PASSED** (`bash -n` `rc=0`) | **NOT EXECUTED** | `$GITHUB_STEP_SUMMARY` & `needs.*.result` aggregation can only execute on GitHub Actions |

---

## 2. Exact Local Commands Executed & Observed Results

All Stage 1 and Stage 2 verification outputs recorded in `phase5d_e2a_validation.json` are summarized below.

### 2.1 Stage 1 — Structural, Static, Build & Python Syntax Checks

| Check / Command | CWD | Exit Code | Observed Result |
| --- | --- | --- | --- |
| YAML structural & DAG validator | `D:\Antigravity\Neurolink_V1.1` | `0` | `required_top_keys_present: true`, `tab_lines: []`, `odd_indent_lines: []`, `missing_needs: {}`, `has_dag_cycle: false`, `expr_in_run_count: 0` |
| `bash -n` across all workflow `run:` blocks | `D:\Antigravity\Neurolink_V1.1` | `0` | `21/21` steps exited `0` with empty `stderr` (`schema-and-static`: `7`, `backend-unit-and-integration`: `5`, `postgres-isolated-tests`: `7`, `qeeg-python-syntax`: `1`, `quality-gate-summary`: `1`) |
| `npx prisma validate --schema=server/prisma/schema.prisma` | Repo root | `0` | `The schema at server\prisma\schema.prisma is valid` |
| `npm run db:generate -w server` | Repo root | `0` | `Generated Prisma Client (v6.19.3)` in `1.11s` |
| `npm run typecheck -w server` (post-fix re-verify) | Repo root | `0` | `tsc --noEmit` completed with empty `stderr` (`rc=0`) |
| `npm run build -w server` | Repo root | `0` | `tsc -p tsconfig.build.json` completed with empty `stderr` |
| `npm run typecheck -w client` | Repo root | `0` | `tsc -b` completed with empty `stderr` |
| `npm run build -w client` | Repo root | `0` | Vite production bundle `built in 861ms` |
| `python -m py_compile qeeg_service/app.py` | Repo root | `0` | Compiled cleanly (`stderr` empty) |
| `python -m py_compile` on `qeeg_service/src/*.py` (`5` files) | Repo root | `0` | `__init__.py`, `domain_adaptation_calibrator.py`, `domain_adapted_hierarchical_bundle.py`, `hospital_grade_n1_pipeline.py`, `montage_normalizer.py` compiled cleanly |

### 2.2 Stage 2 — Isolated PostgreSQL Guards, Suites & Cleanup

| Check / Command | Target DB | Exit Code | Observed Result |
| --- | --- | --- | --- |
| Inline `backend-unit-and-integration` DB guard | `neurolink_ci_unit_test` | `0` | `CI DB guard passed: primary=neurolink_ci_primary_unused, test=neurolink_ci_unit_test` |
| Inline `postgres-isolated-tests` DB guard | `neurolink_ci_isolated_test` | `0` | `Isolated PG guard passed: db=neurolink_ci_isolated_test` |
| Negative guard: `PHASE5C_ISOLATED_DATABASE_URL` unset | N/A | `1` | Failed closed (`Startup Error`, `failed_closed: true`) |
| Negative guard: `PHASE5C_ISOLATED_DATABASE_URL` = `pbl4_web` | `pbl4_web` (blocked) | `1` | Failed closed (`Startup Error`, `failed_closed: true`) |
| Negative guard: `PHASE5C_ISOLATED_DATABASE_URL` = `pbl4_web_test` | `pbl4_web_test` (blocked) | `1` | Failed closed (`Startup Error`, `failed_closed: true`) |
| `npm test -w server` (`cwd=repoRoot`, `STATE_STORE_BACKEND=json`) | `neurolink_ci_unit_test` | `0` | `Test Files  17 passed (17)`, `Tests  134 passed (134)`, `Duration  198.57s`, `9` migrations applied |
| `npx vitest run tests/phase5b_json_migration.test.ts --reporter=verbose` (`cwd=server/`) | `neurolink_ci_unit_test` | `0` | `Test Files  1 passed (1)`, `Tests  14 passed (14)`, including `reconcile-json-vs-pg CLI refuses pbl4_web_test via child process` (`1979ms`) |
| `npm run db:deploy -w server` | `neurolink_ci_isolated_test` | `0` | `9/9` migrations applied (`20261225183000_add_eeg_governance_and_communities` last) |
| `npx vitest run --config vitest.isolated.config.ts` | `server` (`neurolink_ci_isolated_test`) | `0` | `Test Files  3 passed (3)`, `Tests  18 passed (18)`, `Duration  11.65s` |
| Ephemeral CI DB teardown + PG stop (post-fix re-verify) | Local PG `16` | `0` | `neurolink_ci_unit_test` dropped (`pg_database` count `0`), `neurolink_ci_isolated_test` remaining `0`, `pbl4_web` `8/36/15` -> `8/36/15`, `pbl4_web_test` `9/43/0/0` -> `9/43/0/0`, `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`, JSON SHA-256 unchanged |

### 2.3 Defect #1 Fix & Re-Verification (`phase5b_json_migration.test.ts`)

Round 1 review caught that npm workspaces hoisted `tsx` to root `node_modules/.bin/`, causing `cwd=server/` runs to hit a missing `server/node_modules/.bin/tsx` path so `.toThrow()` passed falsely without running `reconcile-json-vs-pg.ts`. The `+39/-14`-line fix (`32133` bytes, `832` lines, SHA-256 `0efda33cd91dfa9b509483b71eab9ddf98f9ef9ab83870a3097ce182b97c03c5`) adds `fileURLToPath` ([L5](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L5)), keeps `resolveActiveTestConfirmDb()` ([L40-48](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L40-L48), [L624](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L624), [L651](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L651), [L686](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L686), [L740](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L740)), and updates [L784-830](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L784-L830) to resolve `repoRoot` (`'../..'`), verify `cliPath` exists, search both `server/node_modules/.bin` and `node_modules/.bin` (throwing if missing), quote `command`/`args` on `win32` with `cwd: repoRoot` and `shell: process.platform === 'win32'`, fail explicitly if exit `0`, and assert `execErr.status === 1` and `'FORBIDDEN_TARGET_DATABASE'` in `stderr+stdout`.

---

## 3. Failure-Behavior Verification Matrix (Fail-Closed Design)

Every gate in [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) is configured to fail closed (`set -euo pipefail` in bash steps and strict upstream status verification in `quality-gate-summary`):

| Failure Condition | Enforcing Job & Step | Expected Failure Behavior | Verification Status |
| --- | --- | --- | --- |
| Invalid Prisma schema | `schema-and-static` (`Validate Prisma schema`) | `prisma validate` exits non-zero; downstream `backend-unit-and-integration` & `postgres-isolated-tests` are skipped | Verified via `prisma validate` (`rc=0` on valid schema) |
| Server or client TS/build error | `schema-and-static` (`Typecheck`/`Build`) | `tsc` / Vite exits non-zero; blocks PG test jobs and fails `quality-gate-summary` | Verified `tsc` / Vite commands (`rc=0` on clean tree) |
| Any unit/integration test failure | `backend-unit-and-integration` (`npm test -w server`) | Vitest exits `1`; `if: always()` cleanup still drops `neurolink_ci_unit_test` | Verified `17/17` (`134/134`) + `if: always()` cleanup syntax |
| Any isolated PG spec failure | `postgres-isolated-tests` (`vitest.isolated.config.ts`) | Vitest exits `1`; `if: always()` cleanup still drops `neurolink_ci_isolated_test` | Verified `3/3` (`18/18`) + `if: always()` cleanup syntax |
| Missing/invalid/protected `DATABASE_URL` or `TEST_DATABASE_URL` | `backend-unit-and-integration` ([L96-138](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L96-L138)) | Inline `node -e` exits `1` before `npm test -w server` runs | Verified pass case (`rc=0`) + [vitest.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.config.ts#L6-L12) guard |
| Missing or `pbl4_web`/`pbl4_web_test` `PHASE5C_ISOLATED_DATABASE_URL` | `postgres-isolated-tests` ([L204-249](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L204-L249)) | Inline `node -e` and `vitest.isolated.config.ts` throw before connecting | **Empirically verified locally** (`unset`, `pbl4_web`, `pbl4_web_test` all `rc=1`) |
| Python syntax error or empty `qeeg_service/src` | `qeeg-python-syntax` ([L291-302](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L291-L302)) | `py_compile` or `0`-file check exits `1` | Verified `py_compile` (`rc=0` on `app.py` + `5` `src/*.py`) |
| Any upstream job `failure`, `cancelled`, or `skipped` | `quality-gate-summary` ([L336-342](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L336-L342)) | Evaluates `needs.*.result !== "success"` and exits `1` | Syntax verified (`bash -n` `rc=0`); live check pending remote run |

---

## 4. How to Reproduce CI Failures Locally (Isolated DBs Only)

Never run reproduction commands against `pbl4_web` or `pbl4_web_test`. Use throwaway `neurolink_ci_*` databases on loopback `127.0.0.1:5432` and drop them afterward.

### 4.1 Static & Python Checks (No PostgreSQL Required)

```powershell
cd D:\Antigravity\Neurolink_V1.1
npx prisma validate --schema=server/prisma/schema.prisma
npm run db:generate -w server
npm run typecheck -w server
npm run build -w server
npm run typecheck -w client
npm run build -w client
python -m py_compile qeeg_service/app.py
```

### 4.2 Isolated PostgreSQL & Backend Test Reproduction (Bash / Git Bash)

```bash
set -euo pipefail
cd /d/Antigravity/Neurolink_V1.1

# 1. Point to throwaway isolated DBs (replace <LOCAL_PG_USER>:<LOCAL_PG_PASS> locally; never commit credentials)
export DATABASE_URL="postgresql://<LOCAL_PG_USER>:<LOCAL_PG_PASS>@127.0.0.1:5432/neurolink_ci_primary_unused"
export TEST_DATABASE_URL="postgresql://<LOCAL_PG_USER>:<LOCAL_PG_PASS>@127.0.0.1:5432/neurolink_ci_unit_test"
export STATE_STORE_BACKEND="json"

# 2. Reproduce backend-unit-and-integration
npm test -w server

# 3. Reproduce postgres-isolated-tests
export PHASE5C_ISOLATED_DATABASE_URL="postgresql://<LOCAL_PG_USER>:<LOCAL_PG_PASS>@127.0.0.1:5432/neurolink_ci_isolated_test"
DATABASE_URL="$PHASE5C_ISOLATED_DATABASE_URL" npm run db:deploy -w server
(cd server && npx vitest run --config vitest.isolated.config.ts)
```

---

## 5. Discrepancies, Restrictions & Open Gaps

1. **Untracked Working Tree & Remote GitHub Actions Not Yet Executed:** Both [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) and [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) are currently untracked (`??`) in the git working tree (alongside prior uncommitted Phase 5B–5D local changes); remote trigger on `ubuntu-latest`, service container startup, `postgresql-client` installation (`apt-get` fallback if `psql` absent), and `GITHUB_STEP_SUMMARY` output remain unexecuted.
2. **Clean Remote Checkout `ENOENT` Blocker (`server/storage/` Ignored at `.gitignore:14`):** [.gitignore](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L14) ignores `server/storage/` (`git ls-files server/storage` = empty, `0` tracked files), while [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L32-L36) reads `STORAGE_STATE_DIR` / `REAL_EEG_JSON` / `REAL_COMMUNITIES_JSON` in `makeWritableTempCopy` (`L59-60`), `createImmutableJsonBackup` (`L196-219`), `validateRawJsonStores` (`L231-232`), and rollback export parity (`L733-776`). On a clean remote `actions/checkout@v4` on `ubuntu-latest`, `backend-unit-and-integration` will fail with `ENOENT` unless resolved via synthetic test fixtures (e.g., `server/tests/fixtures/`) in a follow-up PR (**do NOT track `server/storage/` in git** due to risk of committing local/sensitive state).
3. **Node.js Version Skew:** Local checks ran under Node `v24.22.1`, [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L29) specifies Node `22`, and [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L27) specifies Node `20`.
4. **Local YAML Tooling Absent:** `PyYAML` and `actionlint` are not installed locally (`pyyaml_installed: false`, `actionlint_installed: false`).
5. **Linux `tsx` Shim Unverified on Runner:** Defect #1 (hoisted `tsx` false-positive `.toThrow()`) is fixed and re-verified on Windows (`14/14` verbose in `phase5b_json_migration.test.ts`, CLI test `1979ms`; `17/17` / `134/134` in `198.57s`), while the non-Windows `tsx` path in [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L784-L830) awaits confirmation on `ubuntu-latest`.
6. **`qeeg_service/requirements.txt` Absent:** FastAPI/`pytest` runtime verification in CI is explicitly deferred (logged via `::notice::` at [L302](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L302)) until a dependency manifest exists.
7. **`AC-011-1` Gate:** Final closure of `AC-011-1` requires `2` green remote runs after committing/pushing and resolving the synthetic fixture restriction.

**Uniform Gate Classification:** **`APPROVED WITH RESTRICTIONS`**.
