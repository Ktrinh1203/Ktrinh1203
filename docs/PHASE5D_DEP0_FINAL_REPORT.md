# Phase 5D-DEP-0 Executive Final Report & Authorization Gate

> **Phase:** `5D-DEP-0` (Deployment Preparation & Architecture Planning — **DESIGN ONLY**)  
> **Skills Declared:** `🛠️ [Sử dụng Kỹ năng: architecture-designer, evidence-based-knowledge]`  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (`ci/phase5d-e2a-quality-gates` @ `57fe702`; `origin/main` @ `9ae97f7` fetched, NOT synced; PostgreSQL **STOPPED**)  
> **FINAL GATE:** **`READY WITH RESTRICTIONS`**

---

## 1. Executive Summary & Decision Box

> **FINAL GATE: `READY WITH RESTRICTIONS`**  
> **Authorization Boundary:** This report certifies **infrastructure architecture, cost budgeting, decision options, and non-destructive Git sync readiness ONLY**. It **DOES NOT** authorize: (1) hosting, VPS, database, or domain purchases, (2) DNS or Cloudflare configuration changes, (3) `git` branch synchronization, commits, or pushes, (4) PostgreSQL startup, schema migration, or `STATE_STORE_BACKEND=postgres` cutover, (5) `DEP-1`–`DEP-7` code/container execution, or (6) ingestion of any real patient/PHI data.

| Gate Status | Scope & Meaning | Selected? |
| :--- | :--- | :---: |
| `READY` | Deployment, hosting purchase, and cutover immediately executable | No |
| **`READY WITH RESTRICTIONS`** | **Design-only planning complete: Git sync path verified (`0` collisions), Model 3 Hybrid topology & 3-tier USD/VND budget verified, `DEC-01`–`DEC-08` prepared for owner sign-off, and `DEP-1` prerequisites locked.** | **YES — SELECTED** |
| `NOT READY` | Critical planning ambiguity or unresolved merge collision prevents sign-off | No |
| `BLOCKED` | Unrecoverable data corruption or external impasse | No |

---

## 2. Six Mandatory Final Gate Items (Section 8 Verification)

### 2.1 Item 1 — Git Synchronization Status (`git fetch origin` Verified, Sync NOT Executed)

| Git Reference / Metric | Verified State on Disk (`D:\Antigravity\Neurolink_V1.1`) | Sync Readiness Assessment |
| :--- | :--- | :--- |
| **Current Checked-Out Branch (`HEAD`)** | `ci/phase5d-e2a-quality-gates` @ `57fe702019fee89b4d00d82932417da0adc1d582` | Matches `origin/ci/phase5d-e2a-quality-gates` (`57fe702`). |
| **Local `main`** | `99b38597d92c4c83c13cf07565c1634e33734e22` | `5` commits (`89` files) behind `origin/main`; `3` commits (`43ec255`, `10aa85d`, `57fe702`) behind local `ci/...`. |
| **Fetched `origin/main`** | `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`99b3859..9ae97f7` via `git fetch origin`) | Merge PR #1 (`57fe702` already merged) + `e508dc4` (`releases/NeuroLink-Mobile.apk`). |
| **Ahead / Behind (`origin/main` vs `ci/...`)** | `ci/phase5d-e2a-quality-gates..origin/main`: `2` commits, `1` file (`releases/NeuroLink-Mobile.apk`) | `origin/main..ci/phase5d-e2a-quality-gates`: `0` commits (strict ancestor). |
| **Working Tree Collision Check** | `129` pre-DEP0 entries (`4` modified `M` + `125` untracked `??` = `120` original excluded + `9` `PHASE5D_E3_*.md`) | **`0` path collisions** against `main..origin/main` (`89` files) and `0` against `ci/.....origin/main` (`1` file). |
| **Sync Execution Status** | **NOT EXECUTED** *(awaiting user approval for pre-sync `.bundle`/`.patch` backup + fast-forward `99b3859 -> 9ae97f7`)* | Zero mutating git commands performed during `DEP-0`. |

### 2.2 Item 2 — Hosting Recommendation (**Model 3 — Hybrid**)

- **Selected Topology (`4.47 / 5.00` weighted score):** **Model 3 (Hybrid)** — retain GitHub Pages ([deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml), `VITE_STATIC_HOST=true`, `$0/mo`) strictly for the public marketing/landing showcase, while running the full clinical/EEG application (`React SPA` + `Express 5` + `/ws/hardware` + `SSE` + internal `FastAPI qEEG`) behind a single same-origin TLS reverse proxy (`Caddy`/`Nginx`) backed by hardened/managed **PostgreSQL 16**, split **Cloudflare R2** (hot `EegRawArtifact` & encrypted `verification_docs`) + **Backblaze B2** (off-host encrypted PG backups & WAL archive), and **WireGuard/VPN-isolated Node-RED**.
- **Provider Recommendations:** **Option 1A** (`Hetzner CX23` `$8.00/mo`) or **Option 1B** (`DO SGP1 2v/4G` `$24.93/mo`) for Staging; **Option 2C** (`DO SGP1 2v/4G + Managed PG` `$86.71–$86.85/mo`, score `4.52/5.00`) or **Option 2B** (`DO SGP1 4v/8G` `$49.81–$49.95/mo`, score `4.37/5.00`) for Initial Production in Vietnam-low-latency `SGP1`.

### 2.3 Item 3 — Cost Estimate Summary (Infra Separated from Ops Effort)

Planning FX: **`26,000 VND / USD`**, **`1.09 USD / EUR`** (full itemized math in [PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md)).

| Tier / Option | Monthly Infra Cost — Dec 2026 | Monthly Infra Cost — `2027-01-01+` (R2 `$0.0185/GB`) | Engineering / Ops Effort (Separated) |
| :--- | :--- | :--- | :--- |
| **Tier 1 Staging — `Option 1A` (Hetzner `CX23` EU + IPv4)** | **`$8.00 / mo`** (`208,000 VND/mo`) | **`$8.00 / mo`** (`208,000 VND/mo`, `<=10 GB` free) | `104 – 156 hrs` one-time (`DEP-1`–`DEP-6` buildout) |
| **Tier 1 Staging — `Option 1B` (DO `SGP1` 2 vCPU / 4 GB)** | **`$24.93 / mo`** (`648,180 VND/mo`) | **`$24.93 / mo`** (`648,180 VND/mo`, `<=10 GB` free) | Shared inside `DEP-1`–`DEP-6` buildout |
| **Tier 2 Initial Prod — `Option 2A` (Hetzner `CX33` EU)** | **`$12.15 / mo`** (`315,900 VND/mo`) | **`$12.29 / mo`** (`319,540 VND/mo`) | `10 – 17 hrs / mo` ongoing (self-PG + PITR drills) |
| **Tier 2 Initial Prod — `Option 2B` (DO `SGP1` 4 vCPU / 8 GB)** | **`$49.81 / mo`** (`1,295,060 VND/mo`) | **`$49.95 / mo`** (`1,298,700 VND/mo`) | `10 – 17 hrs / mo` ongoing (self-PG + PITR drills) |
| **Tier 2 Initial Prod — `Option 2C` (DO `SGP1` + Managed PG)** | **`$86.71 / mo`** (`2,254,460 VND/mo`) | **`$86.85 / mo`** (`2,258,100 VND/mo`) | `6 – 11 hrs / mo` ongoing (managed PG PITR) |
| **Tier 3 Growth Estimate** *(multi-node / HA PG / Redis / 500 GB)* | **`$120 – $260+ / mo`** (`~3.1M – 6.8M+ VND/mo`) | **`$120 – $260+ / mo`** (`~3.1M – 6.8M+ VND/mo`) | Scales with multi-clinic SLA & APM monitoring |

### 2.4 Item 4 — Network Architecture Summary (7 Logical Trust Zones Grouped into 4 Security Tiers)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    subgraph T1["Tier 1: Public Edge (Zones 0-2, $0/mo Edge/Showcase)"]
        Z0["Zone 0: Public Internet (Untrusted)"]
        GH["Zone 1: GitHub Pages (VITE_STATIC_HOST=true)"]
        CF["Zone 2: Cloudflare DNS / WAF"]
        Proxy["Zone 2: Caddy / Nginx TLS Proxy (:443)"]
    end

    subgraph T2["Tier 2: App Same-Origin (Zone 3: edge-net)"]
        SPA["React SPA (client/dist/)"]
        Express["Express 5 API + /ws/hardware + SSE (:4000)"]
    end

    subgraph T3["Tier 3: Internal-Only (Zones 4 & 6, 0 Public Ingress)"]
        PG["Zone 4: PostgreSQL 16 (TLS + SCRAM + WAL PITR)"]
        QEEG["Zone 4: FastAPI qEEG (127.0.0.1:8001 + X-Internal-Token)"]
        Obj["Zone 6: R2 (Hot AES-256-GCM) + B2 (Off-Host Backups)"]
    end

    subgraph T4["Tier 4: VPN / Mgmt-Only (Zone 5: mgmt-net)"]
        WG["WireGuard / Zero-Trust Admin"]
        NR["Node-RED (127.0.0.1:1880, httpAdminRoot: false)"]
    end

    Z0 -->|"HTTPS /Ktrinh1203/"| GH
    Z0 -->|"HTTPS / WSS"| CF
    CF -->|"TLS 443"| Proxy
    Proxy -->|"Static /"| SPA
    Proxy -->|"/api/* , /ws/hardware , SSE"| Express
    Express -->|"verify-full"| PG
    Express -->|"Internal Token"| QEEG
    Express -->|"SSE-KMS"| Obj
    WG -->|"VPN Tunnel"| NR
    NR -->|"HTTPS + X-NodeRed-Secret"| Proxy
```

### 2.5 Item 5 — Remaining Security Blockers (`3 CRITICAL` + `10 HIGH`)

- **`CRITICAL` (3):**
  1. **`E3-001`** (`F-001`): `STATE_STORE_BACKEND=postgres` hard-blocked in `NODE_ENV=production` ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82)) until `DEP-6` replaces it with a multi-key approval + TLS + schema gate.
  2. **`E3-002`**: Node-RED ([settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json)) lacks `adminAuth`/`httpNodeAuth`/`uiHost`/`https`, exposes unauthenticated `POST /device/command`, and embeds hardcoded fallback secret strings.
  3. **`E3-003`**: FastAPI `qeeg_service` ([app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L236-L242)) binds `0.0.0.0:8001` with zero auth, wildcard CORS + `allow_credentials=True`, unbounded `POST /api/upload`/`csvText`, and no `X-Internal-Token` from [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L133-L194).
- **`HIGH` (`E3-004`–`E3-013`, 10):** `E3-004` (hardcoded `:1880`/`:4000` in `HardwareDevicePanel.tsx` + GH Pages static flags), `E3-005` (6 silent `FALLBACK_*` UI mocks), `E3-006` (missing `Dockerfile`/Compose/reverse proxy + relative workstation path), `E3-007` (Python `3.15.2` / missing `requirements.txt` / `.joblib` ABI), `E3-008` (`pbl4_web` 8-vs-9 migration drift + shallow startup guard), `E3-009` (`embedded-postgres` + missing WAL/PITR), `E3-010` (PG `#ssl=off`, plaintext `verification_docs`/backups, `0` S3 SDKs for `EegRawArtifact`, public `/uploads`), `E3-011` (`AI_TRAINING` consent & `deidentifiedAttested`/`deidentifiedConfirmed` default), `E3-012` (`CASCADE` vs ledger trigger deadlock & audit wipe), and `E3-013` (`WORKSTATION_CSP` `'unsafe-eval'`/`localhost:*`, `/ws/hardware` `Origin` & `?key=`).

### 2.6 Item 6 — Exact Dependencies Required Before Starting `DEP-1`

1. **Owner Sign-Off on `DEC-01`–`DEC-08`** in [PHASE5D_DEP0_DECISION_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_DECISION_MATRIX.md) — specifically locking canonical Git sync (`DEC-01`), allowed production origin(s) for CSP/CORS/WS `Origin` (`DEC-04`), Python `3.11`/`3.12` target (`DEC-07`), and Node-RED VPN/Zero-Trust access policy (`DEC-08`).
2. **Non-Destructive `DEP-0` Git Sync Executed:** Create `.bundle` + `.patch` backups, fast-forward local `main` (`99b3859 -> 9ae97f7`), reconcile `ci/phase5d-e2a-quality-gates` (`57fe702`), and confirm green baseline CI (`typecheck`, `build`, `vitest`).
3. **Clean `DEP-1` Isolation Branch:** Branch from unified `main` (`9ae97f7`) so `DEP-1` (`E3-002`, `E3-003`, `E3-007`, `E3-013`) executes cleanly in parallel with `DEP-3` and `DEP-4` per [PHASE5D_E3_DEPLOYMENT_DEPENDENCY_GRAPH.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_DEPLOYMENT_DEPENDENCY_GRAPH.md).

---

## 3. Deliverable Index (`Phase 5D-DEP-0` Suite & `Phase 5D-E3` Baseline)

| # | Document / Workstream | Part | Status on Disk | Link |
| :---: | :--- | :---: | :---: | :--- |
| **1** | Git Sync Readiness & Non-Destructive Reconciliation Plan (`99b3859 -> 9ae97f7`, `0` collisions) | Part 1 of 2 | **Landed** | [PHASE5D_DEP0_GIT_SYNC_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_GIT_SYNC_READINESS.md) |
| **2** | Hosting Provider Comparison & TCO Analysis (Hetzner / DO `SGP1` / Render / Railway / Fly / R2 / B2) | Part 1 of 2 | **Landed** | [PHASE5D_DEP0_HOSTING_PROVIDER_COMPARISON.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_HOSTING_PROVIDER_COMPARISON.md) |
| **3** | Target Network Architecture, Routing & Trust Boundaries (7 Trust Zones / 4 Security Tiers) | Part 1 of 2 | **Landed** | [PHASE5D_DEP0_TARGET_NETWORK_ARCHITECTURE.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_TARGET_NETWORK_ARCHITECTURE.md) |
| **4** | Cost & Resource Plan (3 Tiers USD/VND, Infra vs Ops Effort, Disabled Services Matrix) | Part 2 of 2 | **Landed** | [PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md) |
| **5** | Weighted Decision Matrix (`100%` weights + Sensitivity) & Register (`DEC-01`–`DEC-08`) | Part 2 of 2 | **Landed** | [PHASE5D_DEP0_DECISION_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_DECISION_MATRIX.md) |
| **6** | Phase 5D-DEP-0 Executive Final Report & Authorization Gate (`READY WITH RESTRICTIONS`) | Part 2 of 2 | **Landed** | [PHASE5D_DEP0_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_FINAL_REPORT.md) |
| **Ref** | Phase 5D-E3 Executive Final Audit Report (`24` Findings, `DEP-0`–`DEP-7`) | `5D-E3` | Verified Baseline | [PHASE5D_E3_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FINAL_REPORT.md) |
| **Ref** | Phase 5D-E3 Hosting Architecture Comparison & Roadmap | `5D-E3` | Verified Baseline | [PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md), [PHASE5D_E3_IMPLEMENTATION_ROADMAP.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_IMPLEMENTATION_ROADMAP.md) |
| **Ref** | Phase 5D-E3 Acceptance Criteria (`51` `DAC-*`, `10` `NEG-*`) & Dependency Graph | `5D-E3` | Verified Baseline | [PHASE5D_E3_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_ACCEPTANCE_CRITERIA.md), [PHASE5D_E3_DEPLOYMENT_DEPENDENCY_GRAPH.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_DEPLOYMENT_DEPENDENCY_GRAPH.md) |

---

## 4. Strict Safety & Read-Only Attestation

1. **Zero Deployment / Purchases / DNS Changes:** Zero VPS instances, managed databases, storage buckets, or domains were provisioned or bought, and zero DNS records were modified.
2. **Database Untouched & Stopped:** PostgreSQL remained stopped throughout (`PG_PROC=0`, `TCP 127.0.0.1:5432 = False`); `STATE_STORE_BACKEND` remains `json`.
3. **JSON Baseline Integrity Unchanged:**
   - [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json): `4,976` bytes — SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`
   - [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json): `4,064` bytes — SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`
4. **Zero Code / Git / Secret Mutations:** Zero edits were made to any pre-existing file, zero git commits/merges/pushes/syncs were executed, and zero passwords, tokens, keys, or patient PII appear in these documents.

---

## 5. Stop & Await Explicit Approval

**STOP:** Phase 5D-DEP-0 Part 2 design deliverables (`PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md`, `PHASE5D_DEP0_DECISION_MATRIX.md`, `PHASE5D_DEP0_FINAL_REPORT.md`) are complete on disk. **No further action will be taken until explicit user sign-off is provided on `DEC-01`–`DEC-08` to execute the non-destructive `main` git sync (`99b3859 -> 9ae97f7`) and initiate `DEP-1`.**
