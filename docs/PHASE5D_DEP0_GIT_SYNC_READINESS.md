# Phase 5D-DEP-0 Git Sync Readiness & Non-Destructive Reconciliation Plan

> **Phase:** `5D-DEP-0` (Deployment Infrastructure Design — Part 1 of 2, Document 1 of 3, **DESIGN ONLY**)  
> **Skills Applied:** `🛠️ [Sử dụng Kỹ năng: architecture-designer, evidence-based-knowledge]`  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (`git fetch origin` read-only completed; zero mutating git, DB, DNS, or hosting actions executed)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(infrastructure decision only — does NOT authorize deployment, DNS changes, hosting purchases, PG cutover, migration, or `DEP-1` execution before explicit user sign-off + safe `main` sync!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

Read-only verification of `D:\Antigravity\Neurolink_V1.1` confirms that `origin/main` is strictly ahead of local `main` by **5 commits** (`89` changed files) and ahead of the checked-out `ci/phase5d-e2a-quality-gates` branch by **2 commits** (`1` changed file: [NeuroLink-Mobile.apk](file:///D:/Antigravity/Neurolink_V1.1/releases/NeuroLink-Mobile.apk)). Across all **129** uncommitted local working-tree entries (`4` modified tracked files + `125` untracked files), there are **`0` path collisions** with `main..origin/main` and **`0` path collisions** with `ci/phase5d-e2a-quality-gates..origin/main`.

### Mandatory Runtime & Baseline Verification (Live Disk Check)

| Verification Check | Observed Value on Disk | Status |
| :--- | :--- | :---: |
| **PostgreSQL Process Count (`PG_PROC`)** | `0` (`postgres` daemon stopped) | Verified Offline |
| **TCP `127.0.0.1:5432` Listener (`TCP_5432`)** | `False` (port closed) | Verified Offline |
| **JSON State: [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json)** | `4,976` bytes — SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Unchanged (`0` drift) |
| **JSON State: [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json)** | `4,064` bytes — SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Unchanged (`0` drift) |
| **Git Mutating Operations Executed** | `0` (`git fetch origin` ran safely earlier; **NO** `checkout`, `switch`, `reset`, `clean`, `stash`, `pull`, `merge`, `commit`, or `push` ran) | Read-Only Preserved |

---

## 2. Pre-Fetch vs. Post-Fetch Git Reference Inventory

Remote repository: `origin` -> `https://github.com/Ktrinh1203/Ktrinh1203.git` (verified via `git remote -v` and `git show-ref`).

| Git Reference | Pre-Fetch State (Phase 5D-E3 Baseline) | Post-Fetch State (Verified Live) | Full 40-Hex Commit SHA | Relationship / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `refs/heads/main` (`main`) | `99b3859` (matched pre-fetch `origin/main`) | `99b3859` (`[origin/main: behind 5]`) | `99b38597d92c4c83c13cf07565c1634e33734e22` | Strict ancestor of `origin/main` (`merge-base` = `99b38597...`); eligible for `--ff-only` |
| `refs/heads/ci/phase5d-e2a-quality-gates` (`HEAD`) | `57fe702` (checked out) | `57fe702` (matches `origin/ci/...`) | `57fe702019fee89b4d00d82932417da0adc1d582` | Already merged into `origin/main` via PR #1 (`9ae97f7`) |
| `refs/remotes/origin/main` (`origin/HEAD`) | `99b3859` (stale local ref prior to fetch) | `9ae97f7` (`Merge pull request #1...`) | `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Incorporates `43ec255`, `10aa85d`, `57fe702`, and `e508dc4` |
| `refs/remotes/origin/ci/phase5d-e2a-quality-gates` | `57fe702` | `57fe702` | `57fe702019fee89b4d00d82932417da0adc1d582` | Identical to local `HEAD` (`57fe702`) |
| `refs/tags/latest` | `19ee5f1` | `19ee5f1` | `19ee5f1473932b1b40a0b70b34584be35892552e` | Existing tag (unchanged) |

---

## 3. Commit Ancestry & Topology Diagram

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    C99["99b3859 (local main) - perf(mobile) & qEEG fallback"] --> C43["43ec255 - feat(platform) Phase 1-5D foundation"]
    C43 --> C10["10aa85d - ci isolated PG & backend gates"]
    C10 --> C57["57fe702 (HEAD / ci/phase5d-e2a-quality-gates) - E2A docs"]
    C99 --> CE5["e508dc4 - chore(mobile) update APK from CI"]
    CE5 --> C9A["9ae97f7 (origin/main) - Merge PR #1"]
    C57 --> C9A
```

### Commit Breakdown (`main..origin/main` = `5` Commits)

| Commit SHA | Parent(s) | Authoring Role / Summary | Scope Impact |
| :--- | :--- | :--- | :--- |
| `43ec255df7ca5ce480269e9507951844259add32` (`43ec255`) | `99b3859` | `feat(platform): establish Phase 1-5D backend and client foundation` | Core Phase 1-5D backend, client, Prisma, and test foundation |
| `10aa85d533cc870aaf09e428e53cccd69afc9fbe` (`10aa85d`) | `43ec255` | `ci: add isolated PostgreSQL and backend quality gates` | Adds [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) and isolated Vitest config |
| `57fe702019fee89b4d00d82932417da0adc1d582` (`57fe702`) | `10aa85d` | `docs: add Phase 5D E2A CI implementation and audit reports` | Adds `9` `PHASE5D_E2A*` docs (`HEAD` of local CI branch) |
| `e508dc4d2a4ee8f331f0af78b5be307b1b1895d1` (`e508dc4`) | `99b3859` | `chore(mobile): update NeuroLink-Mobile.apk from CI [skip ci]` | Updates [NeuroLink-Mobile.apk](file:///D:/Antigravity/Neurolink_V1.1/releases/NeuroLink-Mobile.apk) on `main` |
| `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`9ae97f7`) | `e508dc4`, `57fe702` | `Merge pull request #1 from Ktrinh1203/ci/phase5d-e2a-quality-gates` | Fast-forward target for `main`; brings `APK` update + `E2A` together |

---

## 4. Exact Inventory of All `129` Local Uncommitted Entries & Collision Audit

`git status -uall --short` reports **`129`** entries prior to authoring the `PHASE5D_DEP0_*.md` deliverables (`4` modified tracked files + `125` untracked files = `120` pre-E3 entries + `9` Phase 5D-E3 docs).

### 4.1 Category Breakdown (`129` Entries)

| Category | Status Flag | Exact Count | Included Paths / Groups | Collision vs. `main..origin/main` (`89` files) | Collision vs. `ci..origin/main` (`1` file) |
| :--- | :---: | :---: | :--- | :---: | :---: |
| **Modified Tracked Local Scripts & IoT** | `M` | **4** | [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json), [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [share_public.bat](file:///D:/Antigravity/Neurolink_V1.1/share_public.bat), [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py) | **`0`** | **`0`** |
| **Root System Audit Doc** | `??` | **1** | [NEUROLINK_CURRENT_SYSTEM_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/NEUROLINK_CURRENT_SYSTEM_AUDIT.md) | **`0`** | **`0`** |
| **Research Paper Assets & Manuscripts** | `??` | **49** | `Paper/Assets/03_Web_Interface/*` (`13`), `Paper/Assets/Hardware/*` (`5`), `Paper/Manuscript/*` (`1`), `Paper/editorial_revision_v2/*` (`14`), `Paper/revised_manuscript/*` (`13`), root `Paper/*.md` (`3`) | **`0`** | **`0`** |
| **Pre-E3 Documentation (`docs/`)** | `??` | **66** | `docs/EEG_*` (`2`), `docs/NEUROLINK_*` (`1`), `docs/PHASE3_*` (`1`), `docs/PHASE4_*` (`4`), `docs/PHASE5A_*` (`2`), `docs/PHASE5B_*` (`3`), `docs/PHASE5C_*` (`4`), `docs/PHASE5D_A_*` (`8`), `docs/PHASE5D_B_*` (`3`), `docs/PHASE5D_C*` (`19`), `docs/PHASE5D_D_*` (`6`), `docs/PHASE5D_E1_*` (`6`), `docs/PHASE5D_E2A2_COMMIT_MANIFESTS.md` (`1`), `docs/WEB_*` (`2`) | **`0`** | **`0`** |
| **Subtotal (Original Pre-E3 Uncommitted)** | `M` + `??` | **120** | `4` modified + `116` untracked (`1 + 49 + 66`) | **`0`** | **`0`** |
| **Phase 5D-E3 Audit Docs (`docs/`)** | `??` | **9** | [PHASE5D_E3_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_ACCEPTANCE_CRITERIA.md), [PHASE5D_E3_BACKEND_DEPLOYMENT_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_BACKEND_DEPLOYMENT_AUDIT.md), [PHASE5D_E3_DATABASE_AND_STORAGE_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_DATABASE_AND_STORAGE_AUDIT.md), [PHASE5D_E3_DEPLOYMENT_DEPENDENCY_GRAPH.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_DEPLOYMENT_DEPENDENCY_GRAPH.md), [PHASE5D_E3_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FINAL_REPORT.md), [PHASE5D_E3_FRONTEND_DEPLOYMENT_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FRONTEND_DEPLOYMENT_AUDIT.md), [PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md), [PHASE5D_E3_IMPLEMENTATION_ROADMAP.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_IMPLEMENTATION_ROADMAP.md), [PHASE5D_E3_SECURITY_AND_PRIVACY_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_SECURITY_AND_PRIVACY_AUDIT.md) | **`0`** | **`0`** |
| **Total Verified Baseline Entries** | `M` + `??` | **129** | Complete `git status -uall --porcelain` baseline prior to `DEP-0` docs | **`0`** | **`0`** |

### 4.2 Remote Diff Summary (`89` Files in `main..origin/main` vs. `1` File in `ci..origin/main`)

- **`ci/phase5d-e2a-quality-gates..origin/main` (`1` file):** `M releases/NeuroLink-Mobile.apk` only. Switching from `57fe702` (`HEAD`) to `9ae97f7` (`origin/main`) updates only the binary APK file and touches zero files in `server/`, `client/`, `qeeg_service/`, `node_red/`, `docs/`, or `Paper/`.
- **`main..origin/main` (`89` files):** `1` `.github/workflows/ci-quality-gates.yml`, `16` `client/src/**` files, `9` `docs/PHASE5D_E2A*.md` files, `1` `qeeg_service/app.py`, `1` `releases/NeuroLink-Mobile.apk`, `45` `server/**` source/schema/script files, and `16` `server/tests/**` & `server/vitest.isolated.config.ts` files. None overlap with the `129` uncommitted entries.
- **Note on the `4 M` Modified Files:** [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json), [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [share_public.bat](file:///D:/Antigravity/Neurolink_V1.1/share_public.bat), and [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py) are **NOT** modified in `origin/main` (`main..origin/main` or `ci..origin/main`). Because Git preserves clean non-conflicting working-tree modifications across `git switch main && git merge --ff-only origin/main`, those edits remain intact without destructive `git reset` or `git clean`.

---

## 5. Non-Destructive Backup & Fast-Forward Sync Runbook (`NOT EXECUTED`)

> **EXECUTION WARNING — `NOT EXECUTED`:** The commands below are a **design runbook only**. None of these commands were executed during `DEP-0`, and **NO** git state changes are permitted until explicit user sign-off.

### Step 1: Pre-Flight Safety Check (`NOT EXECUTED`)

```powershell
# Confirm PostgreSQL remains offline and verify zero path collisions dynamically before switching
$pg = Get-Process -Name postgres -ErrorAction SilentlyContinue
if (@($pg).Count -ne 0) { throw "Abort: PostgreSQL daemon is running" }

$repo = "D:\Antigravity\Neurolink_V1.1"
$localPaths = git -C $repo status -uall --porcelain | ForEach-Object { $_.Substring(3).Trim('"') }
$incoming = git -C $repo diff --name-only HEAD..origin/main
$collisions = $localPaths | Where-Object { $incoming -contains $_ }
if (@($collisions).Count -ne 0) { throw ("Abort: Collisions detected: " + ($collisions -join ", ")) }
```

### Step 2: Non-Destructive Backup Snapshot (`NOT EXECUTED`)

```powershell
$repo = "D:\Antigravity\Neurolink_V1.1"
$stamp = Get-Date -Format "yyyyMMddTHHmmss"
$bkDir = "D:\Antigravity\Neurolink_Backups\dep0_git_$stamp"
New-Item -ItemType Directory -Force -Path $bkDir | Out-Null

# 1. Full git object & ref bundle (preserves 99b3859, 57fe702, 9ae97f7, tags)
git -C $repo bundle create "$bkDir\neurolink_all.bundle" --all

# 2. Local anchor branch refs (non-destructive rollback pointers)
git -C $repo branch "backup/main-pre-dep0-$stamp" main
git -C $repo branch "backup/ci-pre-dep0-$stamp" ci/phase5d-e2a-quality-gates

# 3. Working-tree diff patch for the 4 modified tracked files
git -C $repo diff HEAD > "$bkDir\working_tree_4_modified.patch"

# 4. Archive untracked docs, Paper, and root audit markdown without deleting originals
$untracked = git -C $repo ls-files --others --exclude-standard
$untracked | Out-File -Encoding utf8 "$bkDir\untracked_manifest.txt"
Compress-Archive -Path ($untracked | ForEach-Object { Join-Path $repo $_ }) -DestinationPath "$bkDir\untracked_snapshot.zip"
```

### Step 3: Safe Fast-Forward Sync to `origin/main` (`NOT EXECUTED`)

```powershell
$repo = "D:\Antigravity\Neurolink_V1.1"

# Re-verify remote refs without altering working tree
git -C $repo fetch origin --prune

# Switch to local main (safe because 0 files in HEAD..main collide with local edits)
git -C $repo switch main

# Strictly fast-forward local main to origin/main (9ae97f7) — fails closed if diverged
git -C $repo merge --ff-only origin/main

# Verify HEAD == 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c and 4 modified + untracked files intact
git -C $repo rev-parse HEAD
git -C $repo status --short
```

### Step 4: Post-Sync Triage Gate (`NOT EXECUTED`)

1. **Preserve or Commit `docs/` & `Paper/` Deliberately:** Keep `docs/PHASE5D_*`, `Paper/`, and [NEUROLINK_CURRENT_SYSTEM_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/NEUROLINK_CURRENT_SYSTEM_AUDIT.md) untracked or commit them in a dedicated docs PR after review — **never** run `git clean -fd`.
2. **Quarantine Local Tunnel/Dev Edits (`4 M`):** Review [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json), [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [share_public.bat](file:///D:/Antigravity/Neurolink_V1.1/share_public.bat), and [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py) before `DEP-1`; `DEP-1` explicitly hardens `node_red/` and removes fallback secrets (`E3-002`).
3. **Verify GitHub Pages & `404.html` Parity (`E3-022`):** Confirm [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L41-L42) continues generating `404.html` for GitHub Pages while non-Pages SPA routing is handled by the Model 3 reverse proxy (`try_files` / `handle_errors`).

### Step 5: Exact Rollback Procedure (`NOT EXECUTED`)

```powershell
$repo = "D:\Antigravity\Neurolink_V1.1"
# Replace <stamp> with the exact backup timestamp from Step 2
git -C $repo switch ci/phase5d-e2a-quality-gates
git -C $repo branch -f main "backup/main-pre-dep0-<stamp>"

# Only if working-tree 4 modified files were altered later:
# git -C $repo apply "$bkDir\working_tree_4_modified.patch"
```

---

## 6. Readiness Restrictions & Sign-Off Boundary

1. **No Execution Without Sign-Off:** Neither `git switch`, `git merge --ff-only`, nor `DEP-1` implementation has run.
2. **Zero-Mutation Guarantee:** Existing files, PostgreSQL (`PG_PROC=0`, `TCP_5432=False`), JSON state checksums, and GitHub Pages remain completely untouched.
3. **Gate Decision:** **`READY WITH RESTRICTIONS`** — safe to proceed with the non-destructive backup + `--ff-only` sync runbook **only after** explicit user approval and `DEC-HOST-01`..`DEC-HOST-05` decisions are locked.
