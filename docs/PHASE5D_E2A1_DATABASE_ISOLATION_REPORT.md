# Phase 5D-E2A.1 Database & File Isolation Report

> **Phase:** `5D-E2A.1` (Throwaway CI Database Isolation & State Invariance Proof)  
> **Validation Evidence Timestamp:** `2026-12-26T06:27:09.6560620Z`  
> **Final Gate Verdict:** **`APPROVED`** *(strictly confirms test fixture independence & clean-checkout safety; **Remote GitHub Actions = `NOT EXECUTED`** | **PostgreSQL Cutover = `NOT READY`**)*.

---

## 1. Ephemeral Database Lifecycle & Negative Guards

All Phase `5D-E2A.1` test executions ran exclusively against dedicated throwaway databases, leaving user databases untouched.

| Control | Target / Scope | Empirical Result |
| --- | --- | --- |
| Throwaway unit/integration DB | `neurolink_ci_unit_test` | Used by `Check C` (`17/17` files, `134/134` tests, `132.43s`); dropped after validation. |
| Throwaway isolated PG DB | `neurolink_ci_isolated_test` | Deployed `9/9` migrations (`rc=0`), passed `3/3` isolated specs (`18/18` tests, `12.24s`); dropped after validation. |
| Negative guard CLI / env rejections | `unset`, `pbl4_web`, `pbl4_web_test` | `rc=1` / `rc=1` / `rc=1` (`3/3` rejected before any database mutation). |
| Child-process CLI guard in `phase5b_json_migration.test.ts` | [reconcile-json-vs-pg.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/reconcile-json-vs-pg.ts) invoked with `pbl4_web_test` | Child process exited with status `1` and emitted `FORBIDDEN_TARGET_DATABASE` ([L785-L830](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L785-L830)). |
| Protected path guard in `phase5b_json_migration.test.ts` | `PROTECTED_RUNTIME_STATE_DIR` (`server/storage/state`) | `exportPgToJsonAndValidate` rejected output target with `ROLLBACK_OUTPUT_PROTECTED_PATH` ([L748-L757](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts#L748-L757)). |

---

## 2. Database Preservation Matrix (Before vs. After)

| Database | Metric | Before Validation | After Validation | Invariant |
| --- | --- | --- | --- | --- |
| `pbl4_web` | Applied migrations | `8` | `8` | **YES** |
| `pbl4_web` | Public tables | `36` | `36` | **YES** |
| `pbl4_web` | `NeuralTrainingSample` rows | `15` | `15` | **YES** |
| `pbl4_web_test` | Applied migrations | `9` | `9` | **YES** |
| `pbl4_web_test` | Public tables | `43` | `43` | **YES** |
| `pbl4_web_test` | `EegDataset` rows | `0` | `0` | **YES** |
| `pbl4_web_test` | `Community` rows | `0` | `0` | **YES** |

---

## 3. File Hash & Byte-Size Invariance Table (All 5 Files)

All 5 tracked/monitored files retained byte-for-byte identity across the entire validation suite (`hash_invariant: true`).

| File | Bytes (Before == After) | Lowercase SHA-256 (Before == After) | Role |
| --- | --- | --- | --- |
| [server/storage/state/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4976` | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Untouched runtime EEG JSON state |
| [server/storage/state/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4064` | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Untouched runtime community JSON state |
| [server/tests/fixtures/phase5b/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/eeg_datasets.json) | `4637` | `3d4d5876cc9e8d1e4b3202e00ae160fd28dbc2b6cd8765c058913a79bd92d694` | Immutable synthetic EEG fixture |
| [server/tests/fixtures/phase5b/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/communities.json) | `2983` | `4f4d3377733aa8436ee80e23b6dc4e2a2beeb456157d794bfc8afdb3e21978d5` | Immutable synthetic community fixture |
| [server/tests/phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) | `32213` | `d4076f5ab04954a0ee058370a8fca0d2e445d89ade32eecb75df93f53d99bd66` | Refactored fixture-independent test suite |

---

## 4. Cleanup & PostgreSQL Shutdown Proof

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
  A["Drop Throwaway CI DBs (remaining=0)"] --> B["Unmount Clean-Checkout Junction (tsx.cmd intact)"]
  B --> C["Remove Temp Checkout & Working Dirs"]
  C --> D["Stop PostgreSQL (PG_PROC=0, POSTMASTER_PID=False, TCP_5432=False)"]
```

| Cleanup / Shutdown Verification | Empirical Value | Status |
| --- | --- | --- |
| Remaining throwaway CI databases in `pg_database` | `0` | **CLEAN** |
| Clean-checkout temporary directory removed | `clean_checkout_removed: true` | **CLEAN** |
| NTFS `node_modules` junction unmounted & real `tsx.cmd` intact | `junction_unmounted: true`, `real_tsx_cmd_intact: true` | **CLEAN** |
| Running PostgreSQL OS processes (`PG_PROC`) | `0` | **STOPPED** |
| `postmaster.pid` exists (`POSTMASTER_PID`) | `False` | **STOPPED** |
| Port `5432` listening (`TCP_5432`) | `False` | **STOPPED** |
