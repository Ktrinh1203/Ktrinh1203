# Phase 5D-E2A.1 Rollback Plan & Deliverable Index

> **Phase:** `5D-E2A.1` (Clean-Checkout Test Fixture Isolation Rollback Procedure)  
> **Target Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Final Gate Verdict:** **`APPROVED`** *(strictly confirms test fixture independence & clean-checkout safety; **Remote GitHub Actions = `NOT EXECUTED`** | **PostgreSQL Cutover = `NOT READY`**)*.

---

## 1. Rollback Scope & Caveat

Phase `5D-E2A.1` introduces only untracked synthetic test fixtures and test-path updates inside [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts). Rolling back these changes has zero impact on runtime behavior, database state, or `.gitignore` rules, **with one explicit CI caveat**:

> **Rollback Caveat:** Restoring [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) to its pre-`5D-E2A.1` state and removing [server/tests/fixtures/phase5b/](file:///D:/Antigravity/Neurolink_V1.1/server/tests/fixtures/phase5b/) **re-introduces the `.gitignore` clean-checkout `ENOENT` failure** in CI (`server/storage/` ignored at [.gitignore:14](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L14) and `storage/` at [.gitignore:15](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L15)).

---

## 2. Exact Rollback Procedure

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
  A["1. Remove server/tests/fixtures/phase5b/"] --> B["2. Restore phase5b_json_migration.test.ts to Prior State"]
  B --> C["3. Verify Runtime State & DBs Unchanged"]
  C --> D["4. Expect Clean-Checkout ENOENT Until Re-Remediated"]
```

| Step | Action | Target | Verification |
| --- | --- | --- | --- |
| **Step 1** | Remove synthetic fixture directory | `Remove-Item -Recurse -Force D:\Antigravity\Neurolink_V1.1\server\tests\fixtures\phase5b` | Confirm directory no longer exists under `server/tests/fixtures/`. |
| **Step 2** | Restore `phase5b_json_migration.test.ts` to prior pre-`5D-E2A.1` snapshot | [phase5b_json_migration.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/phase5b_json_migration.test.ts) | Note: file is currently untracked (`??`) in Git, so restoration requires restoring the prior local copy (or reverting the `5D-E2A.1` commit if committed first). |
| **Step 3** | Remove `PHASE5D_E2A1_*.md` documentation if reverting the entire sub-phase | `D:\Antigravity\Neurolink_V1.1\docs\PHASE5D_E2A1_*.md` | Confirm only `PHASE5D_E2A_*` docs remain if reverting cleanly. |
| **Step 4** | Verify local backend tests still pass where `server/storage/state/` exists | `npm test -w server -- tests/phase5b_json_migration.test.ts` | Passes locally when `server/storage/state/*.json` exists; clean CI checkouts will fail with `ENOENT`. |

---

## 3. Zero-Impact Confirmation

| System Asset | Impact of `5D-E2A.1` & Rollback | Verified State |
| --- | --- | --- |
| `pbl4_web` PostgreSQL database | **ZERO** | `8` migrations, `36` public tables, `15` `NeuralTrainingSample` rows. |
| `pbl4_web_test` PostgreSQL database | **ZERO** | `9` migrations, `43` public tables, `0` `EegDataset` rows, `0` `Community` rows. |
| [server/storage/state/eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | **ZERO** | `4976` bytes, SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`. |
| [server/storage/state/communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | **ZERO** | `4064` bytes, SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`. |
| [.gitignore](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L14-L15) | **ZERO** | `server/storage/` (`L14`) and `storage/` (`L15`) unmodified. |
| `STATE_STORE_BACKEND=json` & `F-001` | **ZERO** | Runtime storage backend and `F-001` security/data guarantees remain untouched. |

---

## 4. Phase 5D-E2A.1 Deliverable Index

| Deliverable | Purpose | Link |
| --- | --- | --- |
| Implementation Report | Dependency audit, synthetic fixtures, test refactoring, safety boundaries | [PHASE5D_E2A1_IMPLEMENTATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_IMPLEMENTATION_REPORT.md) |
| Test Validation Report | Empirical Checks A–E, clean-checkout pass, YAML/`bash -n` status, `+6` PDF audit | [PHASE5D_E2A1_TEST_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_TEST_VALIDATION.md) |
| Database Isolation Report | Throwaway DB lifecycle, negative guards, DB & file hash invariance, PG shutdown | [PHASE5D_E2A1_DATABASE_ISOLATION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_DATABASE_ISOLATION_REPORT.md) |
| Rollback Plan | Exact rollback steps, CI `ENOENT` caveat, zero-impact confirmation, index | [PHASE5D_E2A1_ROLLBACK_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E2A1_ROLLBACK_PLAN.md) |
