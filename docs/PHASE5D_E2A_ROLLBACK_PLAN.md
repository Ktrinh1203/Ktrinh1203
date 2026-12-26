# Phase 5D-E2A Rollback Plan

> **Phase:** `5D-E2A` (Automated CI/CD Quality Gates)  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Final Gate Classification:** **`APPROVED WITH RESTRICTIONS`**  
> **Risk Profile:** **LOW** — [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) is CI-only and has zero runtime, schema, or database impact on application execution.

---

## 1. Rollback Procedure for `.github/workflows/ci-quality-gates.yml`

Because [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) is purely a GitHub Actions definition, rolling it back has **zero effect** on Express startup, Vite builds, PostgreSQL data, or JSON state stores.

| Scenario | Rollback Action | Verification Command |
| --- | --- | --- |
| **A. Uncommitted locally (current state)** | Delete `.github/workflows/ci-quality-gates.yml` from working tree | `git status --short .github/workflows/` |
| **B. Committed & pushed — quick disable** | Remove `pull_request` / `push` triggers (leave `workflow_dispatch:` only) or delete file in a revert commit (`git revert <commit>`) | `git log -n 1 --stat` |
| **C. Immediate GitHub UI pause** | Disable the **"CI Quality Gates"** workflow in GitHub Repository -> **Actions** -> **Disable workflow** | GitHub Actions tab shows `Disabled` |

---

## 2. Rollback Procedure for `server/tests/phase5b_json_migration.test.ts`

If reverting [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) is ever required:

- **If committed on a tracked branch:** run `git checkout -- server/tests/phase5b_json_migration.test.ts` (or `git revert` the `5D-E2A` commit).
- **If reverting manually while untracked (`??` in current working tree):** restore the pre-`5D-E2A` state (reversing the `+39/-14` diff from `832` lines / `32133` bytes / SHA-256 `0efda33cd91dfa9b509483b71eab9ddf98f9ef9ab83870a3097ce182b97c03c5`) by removing `fileURLToPath` at line `5`, removing `resolveActiveTestConfirmDb()` at lines `40-48`, restoring `confirmDb: 'pbl4_web_test'` at lines `624`, `651`, `686`, `740`, and restoring the prior CLI test at lines `784-830`.

> **Important Caveat:** Reverting the `+39/-14`-line portability & CLI-guard diff in [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) re-introduces **three CI/test failures**: (1) `DB_CONFIRMATION_MISMATCH` whenever `TEST_DATABASE_URL` points to an isolated DB other than `pbl4_web_test`, (2) `ENOENT` on `ubuntu-latest` where `tsx.cmd` does not exist, and (3) the Round 1 false-positive `.toThrow()` bug when `tsx` is hoisted to root `node_modules/.bin/`. Note also that both `server/tests/phase5b_json_migration.test.ts` and `.github/workflows/ci-quality-gates.yml` are currently untracked (`??`) alongside prior uncommitted Phase 5B–5D changes; only revert this file together with rolling back `.github/workflows/ci-quality-gates.yml` (or replacing it with an equivalent fix).

---

## 3. Orphan CI Database Cleanup (If Local Validation Aborts)

If a local CI reproduction run is interrupted (`Ctrl+C` or crash) before its cleanup step executes, inspect and remove any leftover `neurolink_ci_*` databases without touching `pbl4_web` or `pbl4_web_test`:

```bash
set -euo pipefail
# Run only while local PostgreSQL is intentionally started for cleanup
psql -h 127.0.0.1 -p 5432 -U <LOCAL_PG_USER> -d postgres -tAc \
  "SELECT datname FROM pg_database WHERE datname LIKE 'neurolink_ci_%' ORDER BY datname;"

psql -h 127.0.0.1 -p 5432 -U <LOCAL_PG_USER> -d postgres -v ON_ERROR_STOP=1 -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname LIKE 'neurolink_ci_%' AND pid <> pg_backend_pid();"
psql -h 127.0.0.1 -p 5432 -U <LOCAL_PG_USER> -d postgres -v ON_ERROR_STOP=1 -c \
  "DROP DATABASE IF EXISTS neurolink_ci_unit_test;"
psql -h 127.0.0.1 -p 5432 -U <LOCAL_PG_USER> -d postgres -v ON_ERROR_STOP=1 -c \
  "DROP DATABASE IF EXISTS neurolink_ci_isolated_test;"
```

Then stop local PostgreSQL cleanly if it is not needed:

```powershell
# Using PostgreSQL pg_ctl against your local data directory
pg_ctl -D "<LOCAL_PG_DATA_DIR>" stop -m fast
```

---

## 4. Safety Invariants Confirmed

Rolling back `5D-E2A` **never** modifies or risks:

1. **`pbl4_web`** (`8` migrations, `36` tables, `15` `NeuralTrainingSample` rows).
2. **`pbl4_web_test`** (`9` migrations, `43` tables, `0` `EegDataset`, `0` `Community`).
3. **Authoritative JSON stores** ([eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) and [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json)).
4. **Runtime default** `STATE_STORE_BACKEND=json`.
5. **Phase 5C `F-001` production safety guard** (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION` in [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82)).

---

## 5. Gate Classification & Deliverable Index

**Final Gate Classification:** **`APPROVED WITH RESTRICTIONS`** (uniform across all `5D-E2A` reports):
1. Both `.github/workflows/ci-quality-gates.yml` and `server/tests/phase5b_json_migration.test.ts` are currently untracked (`??`) in git working tree (alongside prior uncommitted Phase 5B–5D local changes); remote GitHub Actions has not yet executed.
2. **Defect #2 (`.gitignore:14` `server/storage/` `ENOENT` on clean checkout):** `git ls-files server/storage` is empty (`0` tracked files), while [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L32-L36) reads `STORAGE_STATE_DIR` / `REAL_EEG_JSON` / `REAL_COMMUNITIES_JSON` in `makeWritableTempCopy` (`L59-60`), `createImmutableJsonBackup` (`L196-219`), `validateRawJsonStores` (`L231-232`), and rollback export parity (`L733-776`); clean `actions/checkout@v4` on `ubuntu-latest` will fail `backend-unit-and-integration` with `ENOENT` until synthetic test fixtures (e.g., `server/tests/fixtures/`) are introduced in a follow-up PR (**do NOT track `server/storage/` in git**).
3. `PyYAML` and `actionlint` are absent locally.
4. Defect #1 (hoisted `tsx` false positive) is fixed and re-verified on Windows (`32133` bytes, `0efda33cd91dfa9b509483b71eab9ddf98f9ef9ab83870a3097ce182b97c03c5`; `14/14` verbose with CLI test `1979ms`; `17/17` / `134/134` in `198.57s`), while Linux `tsx` awaits the first `ubuntu-latest` run.
5. `qeeg_service/requirements.txt` is absent (FastAPI/`pytest` deferred); local Node `v24.22.1` vs CI Node `22` vs `deploy-pages.yml` Node `20`.
6. `AC-011-1` remote runs are pending (after commit/push and synthetic fixture remediation).

| Document | Purpose | Link |
| --- | --- | --- |
| Implementation Report | Architecture, diff scope, env vars, compliance | [PHASE5D_E2A_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_IMPLEMENTATION_REPORT.md) |
| CI Validation Report | Local vs. remote matrix, exact command outputs, reproduction | [PHASE5D_E2A_CI_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_CI_VALIDATION.md) |
| Database Isolation Report | Guard layers, negative tests, cleanup, preservation proof | [PHASE5D_E2A_DATABASE_ISOLATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_DATABASE_ISOLATION_REPORT.md) |
| Rollback Plan | Safe revert procedures & orphan DB cleanup | [PHASE5D_E2A_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A_ROLLBACK_PLAN.md) |
