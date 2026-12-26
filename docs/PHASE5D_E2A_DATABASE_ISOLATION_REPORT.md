# Phase 5D-E2A Database Isolation Report

> **Phase:** `5D-E2A` (Automated CI/CD Quality Gates — Database Safety & Isolation)  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Final Gate Classification:** **`APPROVED WITH RESTRICTIONS`**  
> **Critical Invariants:** Zero `prisma db push`, zero migrations or writes against `pbl4_web` or `pbl4_web_test`, and PostgreSQL stopped cleanly after validation (`PG_PROC=0`, `TCP_5432=False`).

---

## 1. Architecture of Database Isolation in CI

[ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) runs `backend-unit-and-integration` and `postgres-isolated-tests` in **separate jobs**, each provisioning its own dedicated ephemeral `postgres:16` service container bound strictly to loopback `127.0.0.1:5432`.

| Job | Ephemeral Service DB | Env Var Mapping | Purpose |
| --- | --- | --- | --- |
| `schema-and-static` | None (no PG container) | `DATABASE_URL` -> `127.0.0.1:5432/neurolink_ci_validate` | Satisfies `prisma validate` env resolution without a live DB |
| `backend-unit-and-integration` | `neurolink_ci_unit_test` | `DATABASE_URL` -> `neurolink_ci_primary_unused`; `TEST_DATABASE_URL` -> `neurolink_ci_unit_test` | Enforces distinct `DATABASE_URL` vs `TEST_DATABASE_URL`; [globalSetup.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/globalSetup.ts) runs `prisma migrate deploy` on `TEST_DATABASE_URL` only |
| `postgres-isolated-tests` | `neurolink_ci_isolated_test` | `PHASE5C_ISOLATED_DATABASE_URL` & `DATABASE_URL` -> `neurolink_ci_isolated_test` | Deploys `9` migrations via `npm run db:deploy -w server` and runs `vitest.isolated.config.ts` (`3` `.spec.ts` files) |

> **Note on Ephemeral Container Credentials:** All `postgres:16` service credentials inside [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L64-L66) are ephemeral loopback-only container placeholders (`ci_runner` on `127.0.0.1:5432`). No real `.env` secrets or production database URLs exist in the workflow.

---

## 2. Multi-Layer Database Guard Inventory

| Layer | Location | Guard Rule & Failure Mode |
| --- | --- | --- |
| 1. CI Workflow Guard (`backend-unit-and-integration`) | [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L96-L138) | Inline `node -e` requires non-empty `DATABASE_URL` & `TEST_DATABASE_URL`, `primaryRaw !== testRaw`, loopback host (`127.0.0.1`/`localhost`), rejects `{pbl4_web, pbl4_web_test, postgres, template0, template1}`, requires `/^neurolink_ci_[a-z0-9_]*test[a-z0-9_]*$/` |
| 2. CI Workflow Guard (`postgres-isolated-tests`) | [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L204-L230) | Inline `node -e` requires non-empty `PHASE5C_ISOLATED_DATABASE_URL`, loopback host, rejects `{empty, pbl4_web, pbl4_web_test, postgres, template0, template1}`, requires `/^neurolink_ci_isolated_[a-z0-9_]+$/` |
| 3. Unit Vitest Config | [vitest.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.config.ts#L6-L12) | Throws if `TEST_DATABASE_URL` is unset or equals `DATABASE_URL` |
| 4. Test Reset Helper | [helpers.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/helpers.ts#L17-L20) | `resetDatabase()` refuses to truncate any `DATABASE_URL` whose string does not contain `"test"` |
| 5. Isolated Vitest Config | [vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts#L3-L24) | Throws `FORBIDDEN_ISOLATED_DATABASE` if `PHASE5C_ISOLATED_DATABASE_URL` is missing, unparseable, empty DB, `pbl4_web`, or `pbl4_web_test` |
| 6. Isolated Spec File Guards | [phase5c_postgres_isolated.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5c_postgres_isolated.spec.ts#L37-L53), [phase5d_c1_postgres_integrity.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c1_postgres_integrity.spec.ts#L24-L40), [phase5d_c21_postgres_eligibility.spec.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5d_c21_postgres_eligibility.spec.ts#L17-L32) | Module-level `FORBIDDEN_ISOLATED_DATABASE` checks enforce non-empty `PHASE5C_ISOLATED_DATABASE_URL` and reject `pbl4_web` / `pbl4_web_test` before instantiating `PrismaClient` |
| 7. Migration Library Guard & Dynamic Test Confirm | [json-migration.lib.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/lib/json-migration.lib.ts#L33-L61), [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L40-L48) | `assertSafeTargetDatabase()` always blocks `pbl4_web`, blocks `pbl4_web_test` outside unit tests (`allowTestDbForUnitTests !== true`), and enforces `confirmDb === databaseName`; `resolveActiveTestConfirmDb()` ([L40-48](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L40-L48), [L624](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L624), [L651](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L651), [L686](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L686), [L740](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L740)) resolves active `TEST_DATABASE_URL` DB dynamically and blocks `'pbl4_web'` |

---

## 3. Negative Fail-Closed Test Results

Executed locally against [vitest.isolated.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.isolated.config.ts) (matching [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L232-L249)):

| Negative Test Case | Input `PHASE5C_ISOLATED_DATABASE_URL` | Exit Code | Fail-Closed Outcome |
| --- | --- | --- | --- |
| Unset env var | *(unset)* | `1` | **PASSED** (`Startup Error`, `failed_closed: true`) |
| Protected primary DB | Loopback URI targeting `pbl4_web` | `1` | **PASSED** (`Startup Error`, `failed_closed: true`) |
| Protected local test DB | Loopback URI targeting `pbl4_web_test` | `1` | **PASSED** (`Startup Error`, `failed_closed: true`) |
| CLI safety guard in [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L784-L830) | Child process `reconcile-json-vs-pg.ts` targeting `pbl4_web_test` (resolved across `server/node_modules/.bin` & hoisted root `node_modules/.bin`) | `1` (`execErr.status === 1`, `'FORBIDDEN_TARGET_DATABASE'` in `stderr+stdout`) | **PASSED** (`1979ms` in `14/14` verbose run & `17/17` / `134/134` full suite; Round 1 missing-`tsx` false positive fixed) |

---

## 4. Ephemeral Database Cleanup & PostgreSQL Stop Proof

Both PG jobs in [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L143-L161) and [L258-276](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L258-L276) run `if: always()` teardown that terminates active connections via `pg_terminate_backend(pid)`, runs `DROP DATABASE IF EXISTS ...`, and asserts `COUNT(*) = 0`.

Local Stage 2 & post-Defect-#1 re-verification cleanup and shutdown (`neurolink_ci_unit_test` dropped with `pg_database` count `0`; `pbl4_web` `8/36/15` -> `8/36/15`; `pbl4_web_test` `9/43/0/0` -> `9/43/0/0`; `PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`):

| Verification Item | Observed Value | Status |
| --- | --- | --- |
| `neurolink_ci_unit_test` teardown | `terminate_rc: 0`, `drop_rc: 0`, `pg_database` remaining count: `0` | **CLEAN** |
| `neurolink_ci_isolated_test` teardown | `terminate_rc: 0`, `drop_rc: 0`, `remaining_count: 0` | **CLEAN** |
| `pg_ctl stop` | `returncode: 0` (`server stopped`) | **STOPPED** |
| Live process & socket check | `PG_PROC: 0`, `POSTMASTER_PID: false`, `TCP_5432: false` | **VERIFIED STOPPED** |

---

## 5. Before vs. After Preservation Table (`pbl4_web`, `pbl4_web_test`, JSON State)

No `prisma db push` and no migrations or writes were executed against `pbl4_web` or `pbl4_web_test`.

| Protected Asset | Metric | Before Stage 2 | After Stage 2 | Preservation Status |
| --- | --- | --- | --- | --- |
| `pbl4_web` | `_prisma_migrations` / `public_tables` / `NeuralTrainingSample` | `8` / `36` / `15` | `8` / `36` / `15` | **IDENTICAL** |
| `pbl4_web_test` | `_prisma_migrations` / `public_tables` / `EegDataset` / `Community` | `9` / `43` / `0` / `0` | `9` / `43` / `0` / `0` | **IDENTICAL** |
| [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | Lowercase SHA-256 (`4976` bytes) | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | **UNCHANGED** |
| [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | Lowercase SHA-256 (`4064` bytes) | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | **UNCHANGED** |

---

## 6. Restrictions & Gate Classification

**Final Gate Classification:** **`APPROVED WITH RESTRICTIONS`**.

Local DB isolation, negative fail-closed tests, Defect #1 child-process CLI safety-guard fix ([phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts), `32133` bytes, `832` lines, SHA-256 `0efda33cd91dfa9b509483b71eab9ddf98f9ef9ab83870a3097ce182b97c03c5`; `14/14` verbose in `1979ms` for CLI test, `17/17` / `134/134` in `198.57s`), cleanup (`neurolink_ci_unit_test` dropped, `pg_database` count `0`), PostgreSQL stop (`PG_PROC=0`, `POSTMASTER_PID=False`, `TCP_5432=False`), and preservation of `pbl4_web` (`8/36/15`), `pbl4_web_test` (`9/43/0/0`), and JSON stores all passed (`exit 0`). Consistent `5D-E2A` restrictions apply:

1. **Untracked Working Tree & Remote GitHub Actions Not Yet Executed:** Both [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) and [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) are currently untracked (`??`) in git working tree (alongside prior uncommitted Phase 5B–5D changes); remote `postgres:16` service container execution on `ubuntu-latest` has not yet run.
2. **Clean Remote Checkout `ENOENT` Blocker (`server/storage/` Ignored at `.gitignore:14`):** [.gitignore](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L14) ignores `server/storage/` (`git ls-files server/storage` = empty, `0` tracked files), while [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L32-L36) reads `STORAGE_STATE_DIR` / `REAL_EEG_JSON` / `REAL_COMMUNITIES_JSON` in `makeWritableTempCopy` (`L59-60`), `createImmutableJsonBackup` (`L196-219`), `validateRawJsonStores` (`L231-232`), and rollback export parity (`L733-776`). A clean remote `actions/checkout@v4` on `ubuntu-latest` will fail `backend-unit-and-integration` with `ENOENT` unless resolved via synthetic test fixtures (e.g., `server/tests/fixtures/`) in a follow-up PR (**do NOT track `server/storage/` in git** due to risk of committing local/sensitive state).
3. **Missing Local YAML Linters:** `PyYAML` and `actionlint` are absent locally.
4. **Linux `tsx` Shim Pending Remote Runner:** Non-Windows `tsx` path awaits first `ubuntu-latest` run.
5. **`qeeg_service/requirements.txt` Absent & Node Version Skew:** FastAPI/`pytest` runtime deferred; local Node `v24.22.1` vs CI Node `22` vs `deploy-pages.yml` Node `20`.
6. **`AC-011-1` Pending Remote Runs:** Requires `2` consecutive green remote runs after commit/push and fixture remediation.
