# Phase 5D-E2A.1 Test Validation Report

> **Phase:** `5D-E2A.1` (Clean-Checkout Test Fixture Isolation Validation)  
> **Validation Evidence Timestamp:** `2026-12-26T06:27:09.6560620Z`  
> **Final Gate Verdict:** **`APPROVED`** *(strictly confirms test fixture independence & clean-checkout safety; **Remote GitHub Actions = `NOT EXECUTED`** | **PostgreSQL Cutover = `NOT READY`**)*.

---

## 1. Validation Scope Clarification

| Execution Environment | Status | Scope & Meaning |
| --- | --- | --- |
| **Local Workspace & Isolated Ephemeral DBs** | **PASSED** | Full `server` suite (`17/17` files, `134/134` tests) and isolated PG suite (`3/3` files, `18/18` tests) passed against throwaway databases (`neurolink_ci_unit_test`, `neurolink_ci_isolated_test`). |
| **Local Clean-Checkout Simulation (Check E)** | **PASSED** | Fresh checkout directory with `server/storage` absent (`False`) and `.env` absent (`False`) passed `phase5b_json_migration.test.ts` (`14/14`, `0` `ENOENT`) and `verification.test.ts` (`12/12`). |
| **Remote GitHub Actions** | **`NOT EXECUTED`** | Workflow syntax and `bash -n` passed locally; live remote execution on `ubuntu-latest` has not occurred yet. |
| **PostgreSQL Cutover** | **`NOT READY`** | Verification covers CI/test isolation only; runtime remains on `STATE_STORE_BACKEND=json`. |

---

## 2. Empirical Validation Matrix (Checks A–E)

All metrics below are transcribed directly from the empirical validation record (`timestamp_utc`: `2026-12-26T06:27:09.6560620Z`).

| Check | Command & Working Directory | Target / Conditions | Exit Code | Counts & Duration | Notes |
| --- | --- | --- | --- | --- | --- |
| **Check A (npm workspace)** | `npm test -w server -- tests/phase5b_json_migration.test.ts` (`cwd=D:\Antigravity\Neurolink_V1.1`) | Repo-root workspace invocation | `rc=0` | `1/1` file, `14/14` tests (`31.75s`: tests `90%`, import `7%`, transform `4%`) | Primary repo-root invocation succeeds cleanly. |
| **Check A (direct vitest `--root` caveat)** | `npx vitest run --root server --config server/vitest.config.ts tests/phase5b_json_migration.test.ts` (`cwd=D:\Antigravity\Neurolink_V1.1`) | Direct CLI invocation from repo root | `rc=1` | Startup error (`No test files found` / `Could not find Prisma Schema`) | Fails because `globalSetup.ts` executes Prisma relative to `process.cwd()` (`server/`), not repo root; `npm test -w server` sets `cwd=server/`. |
| **Check B (verbose + CLI guard)** | `npx vitest run tests/phase5b_json_migration.test.ts --reporter=verbose` (`cwd=D:\Antigravity\Neurolink_V1.1\server`) | Verbose single-file run | `rc=0` | `1/1` file, `14/14` tests (`22.57s`: tests `82%`, import `13%`, transform `5%`) | Verified `reconcile-json-vs-pg CLI refuses pbl4_web_test via child process 1000ms` (`FORBIDDEN_TARGET_DATABASE`). |
| **Check C (full backend suite)** | `npm test -w server` (`cwd=D:\Antigravity\Neurolink_V1.1`) | `target_db=neurolink_ci_unit_test` | `rc=0` | `17/17` files, `134/134` tests (`132.43s`: tests `83%`, import `16%`) | All backend unit and integration tests pass against throwaway DB. |
| **Check D (negative DB guards)** | Guard invocations with `unset`, `pbl4_web`, `pbl4_web_test` | Safety guard rejection tests | `rc=1 / 1 / 1` | `3/3` rejected as expected | Ensures missing or protected target DB names fail closed. |
| **Check D (`db:deploy`)** | `npm run db:deploy -w server` | `neurolink_ci_isolated_test` | `rc=0` | `9/9` migrations applied | Clean Prisma migration deployment verified. |
| **Check D (isolated PG suite)** | `npx vitest run --config vitest.isolated.config.ts` (`cwd=D:\Antigravity\Neurolink_V1.1\server`) | `neurolink_ci_isolated_test` | `rc=0` | `3/3` files, `18/18` tests (`12.24s`: tests `83%`, import `14%`, transform `2%`) | All isolated PostgreSQL specs pass. |
| **Check E (clean-checkout `phase5b`)** | `npx vitest run tests/phase5b_json_migration.test.ts --reporter=verbose` (`cwd=...clean_checkout_e2a1\server`) | `server/storage=False`, `.env=False` | `rc=0` | `1/1` file, `14/14` tests (`15.49s`: tests `84%`, transform `11%`, import `5%`) | `0` `ENOENT` errors for `storage/state`. Temporary junction safely unmounted after run. |
| **Check E (clean-checkout `verification`)** | `npx vitest run tests/verification.test.ts` (`cwd=...clean_checkout_e2a1\server`) | `server/storage=False`, `.env=False` | `rc=0` | `1/1` file, `12/12` tests (`19.65s`: tests `83%`, import `10%`, transform `7%`) | `verification_docs` auto-created on demand by `uploadVerification.ts`. |

---

## 3. Clean-Checkout Verification Flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
  A["Clean Checkout (storage=False, .env=False)"] --> B["phase5b_json_migration.test.ts (14/14, rc=0, 0 ENOENT)"]
  A --> C["verification.test.ts (12/12, rc=0, auto-creates verification_docs)"]
  B --> D["Junction Unmounted & Clean Checkout Removed"]
  C --> D
  D --> E["Post-Validation Audit (Hash & User DBs Invariant)"]
```

---

## 4. Workflow YAML & Shell Validation Status

| Validator / Check | Availability / Status | Result |
| --- | --- | --- |
| `actionlint` | `NOT_FOUND` (`actionlint_available: false`) | Not installed locally; remote GitHub runner/linter check pending. |
| `PyYAML` | `False` (`pyyaml_available: false`) | Not installed locally. |
| Python structural & DAG check on [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) | Executed (`rc=0`) | `tabs=[]`, `unbalanced_expressions=[]`, `jobs_count=5`, `unknown_needs=[]`, `dag_cycles=[]`, `summary_covers_all_jobs=true`. |
| `bash -n` on workflow `run:` blocks | Executed (`rc=0`) | `21/21` `run:` blocks passed (`all_ok: true`). |

---

## 5. Local Storage Audit Transparency Note

Running the full backend test suite (`Check C`) executed [verification.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/verification.test.ts), which uploaded `+6` synthetic test PDFs into the gitignored directory `server/storage/verification_docs/`.

| Metric | Value | Notes |
| --- | --- | --- |
| `server/storage/` file count (before -> after) | `444` -> `450` (`+6` added, `0` removed) | Added files are exclusively synthetic UUID-named test PDFs (`45c31785-...pdf`, `48eb3e06-...pdf`, `6c37bb3a-...pdf`, `7ed35fee-...pdf`, `9b12d2ce-...pdf`, `b9cdf1f4-...pdf`) under `server/storage/verification_docs/`. |
| `server/storage/state/*.json` | **Untouched (`hash_invariant: true`)** | Zero reads or writes occurred against `eeg_datasets.json` or `communities.json`. |
