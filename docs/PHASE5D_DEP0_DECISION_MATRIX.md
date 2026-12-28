# Phase 5D-DEP-0 Infrastructure Decision Matrix & Decisions Register

> **Phase:** `5D-DEP-0` (Deployment Preparation & Architecture Planning — **DESIGN ONLY**)  
> **Skills Declared:** `🛠️ [Sử dụng Kỹ năng: architecture-designer, evidence-based-knowledge]`  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (`ci/phase5d-e2a-quality-gates` @ `57fe702`; `origin/main` @ `9ae97f7` fetched, NOT synced; PostgreSQL **STOPPED**)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(infrastructure decision only — does NOT authorize deployment, DNS changes, hosting purchases, PG cutover, migration, or `DEP-1` execution before explicit sign-off + `main` sync!)*

---

## 1. Evaluation Criteria & Weighting Rationale (`Sum = 100%`)

To select between the three candidate hosting models and their underlying provider sub-options objectively, six architectural criteria are weighted to sum to exactly **100%** (scored on a `1.0` to `5.0` scale, where `5.0` is optimal):

| Criterion | Weight | Scoring Rationale |
| :--- | :---: | :--- |
| **1. Security Isolation & Same-Origin Parity** | **`25%`** | Highest weight: eliminates cross-origin `pbl4_sid` cookie/CSRF breaks (`E3-004`), isolates FastAPI `:8001` (`E3-003`), isolates Node-RED `:1880` (`E3-002`), and minimizes public blast radius. |
| **2. Stateful Real-Time Support (`WS` & `SSE`)** | **`15%`** | Express maintains raw RFC 6455 `/ws/hardware` + 2,000-sample `sampleRingBuffers` and `/api/realtime/stream` SSE (`E3-015`). Requires sticky/single-instance routing and unbuffered proxy streaming. |
| **3. DB & Encrypted Object Storage Compliance** | **`15%`** | Enforces PG 16 TLS `verify-full` + `scram-sha-256`, WAL/PITR drills (`E3-009`), and private `AES-256-GCM` object storage for `EegRawArtifact` and `verification_docs` (`E3-010`). |
| **4. Vietnam User & IoT Latency** | **`15%`** | Measures network RTT from Vietnam clinicians, patients, and ESP32/Node-RED telemetry (`SGP1` Singapore `~35–55 ms` vs EU `~160–220 ms`). |
| **5. Total Cost Efficiency & Predictability** | **`15%`** | Evaluates monthly USD/VND predictability (`26,000 VND/USD`), zero surprise egress bills (`R2`/`B2`), and affordable staging-to-production scaling. |
| **6. Operational Simplicity & Maintenance** | **`15%`** | Accounts for OS/container patching, automated TLS, backup/PITR burden, and deployment velocity for a lean engineering team. |
| **Total Weight** | **`100%`** | `25% + 15% + 15% + 15% + 15% + 15% = 100%` |

---

## 2. Weighted Decision Matrix — Hosting Models (Model 1 vs Model 2 vs Model 3)

| Criterion (Weight) | Model 1: Managed PaaS + Managed PG + R2/S3 | Model 2: Single VPS Docker Compose + Proxy | Model 3 (RECOMMENDED): Hybrid — GH Pages Landing + Same-Origin App Host |
| :--- | :---: | :---: | :---: |
| **1. Security & Same-Origin (`25%`)** | `4.0` *(split services complicate `SameSite=Lax`/CORS; Node-RED awkward on PaaS)* | `3.8` *(single host couples public marketing & clinical API blast radius)* | **`4.8`** *(GH Pages has `0` backend/DB exposure; clinical app runs on strict same-origin TLS + private PG/qEEG + VPN Node-RED)* |
| **2. Stateful `WS` / `SSE` (`15%`)** | `3.5` *(PaaS idle timeouts & multi-container restarts drop `sampleRingBuffers`)* | **`4.8`** *(native single-node Caddy/Nginx WS upgrade & `X-Accel-Buffering: no`)* | **`4.8`** *(identical same-origin reverse proxy + sticky Express instance)* |
| **3. DB & Storage Compliance (`15%`)** | **`5.0`** *(managed PG 16 PITR + R2/S3 out of the box)* | `3.5` *(self-hosted PG requires manual WAL/archive_command & restore drills)* | **`4.5`** *(supports Managed PG `$60.90` OR hardened PG 16 -> B2 WAL + R2 `AES-256-GCM`)* |
| **4. VN Latency (`15%`)** | `4.0` *(depends on PaaS APAC availability; Fly `SIN` good, Render APAC limited)* | `4.0` *(SGP1 strong; Hetzner EU slower)* | **`4.5`** *(GH Pages CDN global + SGP1 app host `~35–55 ms` VN RTT)* |
| **5. Cost Predictability (`15%`)** | `2.5` *(separate Express + Python + PG + disk bills scale steeply)* | **`5.0`** *(lowest fixed VPS bill `$8–$50/mo`)* | **`4.2`** *(`$0` GH Pages + `$12.15–$86.85/mo` tiered app/DB + `$0` R2 egress)* |
| **6. Ops Simplicity (`15%`)** | **`4.5`** *(managed TLS/deploys/PG, but multi-service wiring)* | `2.8` *(full OS, firewall, PG WAL, and TLS ownership)* | **`3.8`** *(keeps existing GH Pages CI intact; single Compose stack + optional Managed PG)* |
| **Weighted Score (`/ 5.00`)** | **`3.93 / 5.00` (`78.5%`)** | **`3.97 / 5.00` (`79.3%`)** | **`4.47 / 5.00` (`89.4%`) — WINNER** |

*(Exact unrounded totals: Model 1 = `3.925`, Model 2 = `3.965`, Model 3 = `4.470`.)*

---

## 3. Weighted Decision Matrix — Model 3 Provider Sub-Options

Evaluating concrete Initial Production provider pairings under the winning **Model 3 Hybrid** architecture (pricing baseline from [PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md)):

| Criterion (Weight) | Option 2A: Hetzner `CX33` EU (`$12.15–$12.29/mo`) | Option 2B: DO `SGP1` 4v/8G (`$49.81–$49.95/mo`) | Option 2C: DO `SGP1` 2v/4G + Managed PG (`$86.71–$86.85/mo`) | PaaS Alt: Render/Railway/Fly + Managed PG (`~$55–$85+/mo`) |
| :--- | :---: | :---: | :---: | :---: |
| **1. Security & Same-Origin (`25%`)** | `4.6` | `4.8` | **`5.0`** *(isolated managed DB network + same-origin proxy)* | `4.4` *(requires extra internal auth hops)* |
| **2. Stateful `WS` / `SSE` (`15%`)** | **`4.8`** | **`4.8`** | `4.6` *(2 vCPU/4 GB app host sufficient for initial pilot)* | `3.4` *(PaaS proxy timeout & cold-sleep risks)* |
| **3. DB & Storage Compliance (`15%`)** | `3.8` *(self-hosted PG + B2 WAL)* | `4.0` *(self-hosted PG + B2 WAL)* | **`5.0`** *(DO Managed PG automated PITR/TLS + R2/B2)* | `4.8` *(Managed PG + R2/B2)* |
| **4. VN Latency (`15%`)** | `2.2` *(EU `~160–220 ms` RTT)* | **`5.0`** *(SGP1 `~35–55 ms` RTT)* | **`5.0`** *(SGP1 `~35–55 ms` RTT)* | `3.8` *(region-dependent)* |
| **5. Cost Predictability (`15%`)** | **`5.0`** *(`315,900–319,540 VND/mo`)* | `3.8` *(`1,295,060–1,298,700 VND/mo`)* | `2.6` *(`2,254,460–2,258,100 VND/mo`)* | `2.4` *(metered add-ons)* |
| **6. Ops Simplicity (`15%`)** | `3.0` | `3.5` | **`4.6`** *(offloads PG backups/failover)* | `4.5` *(automated PaaS deploys)* |
| **Weighted Score (`/ 5.00`)** | **`3.97 / 5.00` (`79.4%`)** | **`4.37 / 5.00` (`87.3%`)** | **`4.52 / 5.00` (`90.4%`) — PROD LEADER** | **`3.94 / 5.00` (`78.7%`)** |

### 3.1 Sensitivity Analysis Note

| Scenario Tested | Modified Weights (`Sec / WS / DB / Lat / Cost / Ops`) | Top Ranked Option | Score Shift & Architectural Takeaway |
| :--- | :---: | :---: | :--- |
| **Baseline Balanced** | `25% / 15% / 15% / 15% / 15% / 15%` | **Option 2C** (`4.52`) over **2B** (`4.37`) | Managed PG (`2C`) wins on compliance & ops simplicity; `2B` is close second at `42.5%` lower cost. |
| **Cost-First Pilot (`Cost = 35%`)** | `20% / 10% / 15% / 10% / 35% / 10%` | **Option 2A** (`4.24`) vs **2B** (`4.22`) vs **2C** (`4.08`) | When monthly cash burn is the primary constraint, Hetzner `CX23`/`CX33` wins; ideal for **Staging (`Option 1A`)** or budget EU pilot. |
| **Ops & Compliance-First (`DB=20%, Ops=20%`)** | `25% / 15% / 20% / 10% / 10% / 20%` | **Option 2C** (`4.62`) vs **2B** (`4.30`) vs **PaaS** (`4.09`) | Reinforces **Option 2C** as the safest clinical production target once real clinic onboarding begins. |

**Practical Staged Pairing:** Start **`DEP-1`–`DEP-6` Staging** on **Option 1A (Hetzner `CX23`, `$8.00/mo`)** or **Option 1B (DO `SGP1`, `$24.93/mo`)**, then launch **Initial Production** on **Option 2C (`$86.71–$86.85/mo`)** (or **Option 2B `$49.81–$49.95/mo`** if the team commits to automated B2 WAL/PITR monthly drills).

---

## 4. Key Infrastructure Decisions Register (`DEC-01` – `DEC-08`)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    DEC01["DEC-01: Git Branch Sync\nmain 99b3859 -> origin/main 9ae97f7"] --> DEC02["DEC-02: Hosting Model 3\nGH Pages + SGP1/EU App Host"]
    DEC02 --> DEC03["DEC-03: Region & Data Residency\nSGP1 Latency vs VN PHI Gate"]
    DEC02 --> DEC04["DEC-04: Domain, DNS & TLS\nCloudflare .com + Caddy Same-Origin"]
    DEC02 --> DEC05["DEC-05: PG 16 & PITR Target\nDO Managed PG or Self-PG + B2 WAL"]
    DEC02 --> DEC06["DEC-06: Private Object Storage\nR2 Hot EEG + B2 Cold Backup"]
    DEC02 --> DEC07["DEC-07: Python 3.11/3.12 Pin\nFastAPI Internal + TS DSP Fallback"]
    DEC02 --> DEC08["DEC-08: Node-RED Isolation\n127.0.0.1 / WireGuard VPN Only"]
```

| Decision ID | Topic | Recommended Option | Alternatives Rejected / Deferred | Dependencies & Blocking Impact | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **`DEC-01`** | **Canonical Git Branch Synchronization** | Pre-sync `.bundle` + `.patch` backup, then fast-forward local `main` (`99b3859` -> `9ae97f7`, `0` collisions vs `129` local entries) and reconcile `ci/phase5d-e2a-quality-gates` (`57fe702`, already merged in PR #1). | Rebasing/force-pushing over `origin/main` or leaving `main` behind by `5` commits (`89` files). | Prerequisite for `DEP-0` completion and `DEP-1` branch creation (`E3-022`). | **Recommended / Awaiting User Sign-Off** |
| **`DEC-02`** | **Hosting Model & Provider Pairing** | **Model 3 (Hybrid)**: keep GitHub Pages (`VITE_STATIC_HOST=true`) for public landing; deploy full app (`Caddy` + `Express` + `FastAPI` internal) on **Option 2C (`DO SGP1 + Managed PG`)** or **Option 2B (`DO SGP1 4v/8G`)**; stage on **Option 1A (`CX23`)** or **1B (`DO SGP1`)**. | Model 1 pure PaaS (higher multi-container cost, WS/ringBuffer friction); Model 2 single-host public marketing+clinical coupling. | Unlocks `DEP-2` Compose/Caddy manifests & `DEP-3` domain URLs. | **Recommended / Awaiting User Sign-Off** |
| **`DEC-03`** | **Region, Latency & PHI Residency** | Deploy APAC clinical stack in **`SGP1` (`~35–55 ms` VN RTT)** for synthetic/pilot staging; enforce **strict legal/compliance sign-off** before any real Vietnamese patient PHI (`VN PDPD Decree 13/2023` & Cybersecurity Law residency review). | Hosting real Vietnamese patient PHI in EU (`Hetzner ~160–220 ms`) or unreviewed US regions. | Governs whether real PHI can ever enter Tier 2; blocks `DEP-7` real-patient launch. | **Recommended / Awaiting User Sign-Off** |
| **`DEC-04`** | **Domain, DNS, WAF & TLS Topology** | Register `.com` at **Cloudflare Registrar (`$11.17/yr`)**, use **Cloudflare Free DNS/WAF**, terminate HTTPS/WSS at **Caddy** (`Let's Encrypt` auto-TLS) on **same-origin** (`app.<domain>`) serving SPA + `/api/*` + `/ws/hardware`. | Cross-origin GH Pages -> API calls (breaks `SameSite=Lax` `pbl4_sid` & triggers `E3-004`), hardcoded `:4000`/`:1880` ports. | Sets `CORS_ORIGINS`, `WORKSTATION_CSP` (`E3-013`), and WS `Origin` allowlist in `DEP-1`/`DEP-2`. | **Recommended / Awaiting User Sign-Off** |
| **`DEC-05`** | **PostgreSQL 16 Hosting & Backup Target** | **Production:** DO Managed PG 16 (`$60.90/mo`, automated PITR + TLS `verify-full` + `scram-sha-256`) or hardened PG 16 container (`Option 2B`) shipping WAL + encrypted `pg_basebackup` to **Backblaze B2** (`$0.00695/GB-mo`). **Staging:** Self-hosted hardened PG 16 -> B2. | Keeping `embedded-postgres` (`devDependencies`) or local unencrypted `server/storage/backups/` (`E3-009`). | Required for `DEP-4` (`DAC-009-1`..`009-3`, `DAC-010-1`) & `DEP-5` Mig #9 (`E3-008`). | **Recommended / Awaiting User Sign-Off** |
| **`DEC-06`** | **Private Object Storage (`R2` vs `B2`)** | **Split Role:** **Cloudflare R2** (`$0.015/GB-mo` Dec 2026 -> `$0.0185/GB-mo` `2027-01-01`, `$0` egress) for `EegRawArtifact` & encrypted `verification_docs` (`AES-256-GCM` envelope); **Backblaze B2** (`$0.00695/GB-mo`) for PG backups, WAL segments & cold archive. | Storing sensitive docs/EEG unencrypted on local `/uploads` or `server/storage/verification_docs/` (`E3-010`). | Drives `@aws-sdk/client-s3` envelope driver & retention worker in `DEP-4`. | **Recommended / Awaiting User Sign-Off** |
| **`DEC-07`** | **Python `3.11`/`3.12` Pinning (`qeeg_service`)** | Pin **`Python 3.11` or `3.12`** via `qeeg_service/.python-version` & `requirements.txt`, bind `127.0.0.1:8001` with `X-Internal-Token`, re-verify `stroke_3class_production_model.joblib`, remove external `D:\PRJ_Personal\...` path (`E3-007`). Retain Express TS DSP fallback (`qeeg-dsp.engine.ts`) for staging resilience. | Host Python `3.15.2` (missing 9 packages & `.joblib` ABI risk) or public `0.0.0.0:8001` wildcard CORS (`E3-003`). | Directly required to begin **`DEP-1`** implementation (`DAC-003-*`, `DAC-007-*`). | **Recommended / Awaiting User Sign-Off** |
| **`DEC-08`** | **Node-RED VPN / Zero-Trust Isolation** | Bind `uiHost: '127.0.0.1'` (or private **WireGuard VPN** / Cloudflare Tunnel Zero-Trust interface), set `httpAdminRoot: false` in prod (`adminAuth` bcrypt in staging), enforce `httpNodeAuth` + `X-NodeRed-Secret` on `POST /device/command`, strip all hardcoded fallbacks (`E3-002`). | Exposing `:1880` on `0.0.0.0` or allowing direct browser `:1880` fetches from `HardwareDevicePanel.tsx` (`E3-004`). | Directly required to begin **`DEP-1`** (`DAC-002-1`..`DAC-002-3`) & **`DEP-3`** (`DAC-004-1`). | **Recommended / Awaiting User Sign-Off** |
