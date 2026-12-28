# Phase 5D-DEP-0 Cost & Resource Plan (Part D)

> **Phase:** `5D-DEP-0` (Deployment Preparation & Architecture Planning — **DESIGN ONLY**)  
> **Skills Declared:** `🛠️ [Sử dụng Kỹ năng: architecture-designer, evidence-based-knowledge]`  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (`ci/phase5d-e2a-quality-gates` @ `57fe702`; `origin/main` @ `9ae97f7` fetched, NOT synced; PostgreSQL **STOPPED**)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(infrastructure decision only — does NOT authorize deployment, DNS changes, hosting purchases, PG cutover, migration, or `DEP-1` execution before explicit sign-off + `main` sync!)*

---

## 1. Executive Budget Summary & Exchange-Rate Baseline

This document translates the **Model 3 (Hybrid)** architecture selected in [PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md) into concrete, arithmetic-verified monthly infrastructure budgets across three operational tiers (**Staging**, **Initial Production**, and **Growth**), while strictly separating **direct infrastructure vendor spend** from **engineering/operations time** and **services disabled until security remediation completes**.

### 1.1 Verified FX & Pricing Assumptions (December 2026)

> **Zero-Purchase & Rounding Notice:** All figures below are planning estimates derived from published vendor rate cards (December 2026) and rounded with `decimal.Decimal` **`ROUND_HALF_UP`** (`2` decimal places for USD cents; nearest integer VND). **Zero domains, VPS instances, managed databases, or storage buckets have been provisioned or purchased.**

| Parameter / Vendor | Verified Unit Rate | Planning Assumption & Caveats |
| :--- | :--- | :--- |
| **USD / VND Planning Rate** | **`26,000 VND / USD`** | Dec 2026 interbank `~25,700–25,900`, Vietcombank sell `~26,100`; rounded to `26,000 VND/USD` for conservative budgeting. |
| **EUR / USD Planning Rate** | **`1.09 USD / EUR`** | Planning assumption. Hetzner list prices exclude VAT; primary IPv4 adds `+~€0.50/mo`. |
| **Hetzner EU (Cloud)** | `CX23` (2 vCPU / 4 GB / 40 GB NVMe): `€5.99/mo`<br>`CX33` (4 vCPU / 8 GB / 80 GB NVMe): `€8.99/mo`<br>`CX43` (8 vCPU / 16 GB / 160 GB NVMe): `€16.49/mo`<br>`CPX22`: `€16.99/mo`; `CPX32`: `€30.49–€35.99/mo` | With IPv4 (`+€0.50/mo`): `CX23` = `€6.49` (`$7.07`), `CX33` = `€9.49` (`$10.34`), `CX43` = `€16.99` (`$18.52`). IPv6-only `CX23` = `$6.53`. EU region (`~160–220 ms` RTT from Vietnam). |
| **DigitalOcean `SGP1` (Singapore)** | Basic Droplet 2 vCPU / 4 GB / 80 GB SSD: **`$24.00/mo`**<br>Basic Droplet 4 vCPU / 8 GB / 160 GB SSD: **`$48.00/mo`**<br>Managed PG Basic 2 vCPU / 4 GiB: **`$60.90/mo`** (`+$0.215/GiB/mo`) | Low-latency APAC hub (`~35–55 ms` RTT from Vietnam). Managed PG includes automated backups & TLS; extra disk billed at `$0.215/GiB/mo`. |
| **Render (PaaS Reference)** | Starter: **`$7.00/mo`**; Standard: **`$25.00/mo`**<br>Managed PG: from **`$6.00/mo`** + **`$0.30/GB/mo`**; Disk: **`$0.25/GB/mo`** | Per-service billing rises quickly when running separate Node API + Python `qeeg_service` + PG + persistent disks. |
| **Railway (PaaS Reference)** | Hobby: **`$5.00/mo`** base (incl. `$5` credit); Pro: **`$20.00/mo`** base | Usage-metered CPU/RAM/volume; predictable only with hard spend caps. |
| **Fly.io (PaaS Reference)** | Shared-cpu-1x 256 MB: **`~$2.19–$3.69/mo`**<br>Managed PG: from **`$38.00/mo`**; Volumes: **`$0.15/GB/mo`** | `SIN` region supports Vietnam latency; multi-process Express + Python qEEG requires higher-RAM machines (`2–4 GB+`). |
| **Cloudflare R2 (Hot Object Store)** | **`$0.015/GB-mo`** (Dec 2026) -> **`$0.0185/GB-mo` on `2027-01-01`**; `$0` egress; `10 GB` free | Ideal for `EegRawArtifact` & encrypted `verification_docs` with frequent clinician downloads (`$0` egress). |
| **Backblaze B2 (Backup / Cold Archive)** | **`$6.95/TB-mo`** (`$0.00695/GB-mo` ≈ `181 VND/GB-mo`); free egress `3x` stored; `10 GB` free | Lowest-cost off-host target for encrypted PG 16 basebackups + WAL archive segments. |
| **Cloudflare Registrar & DNS/WAF** | `.com` registration/renewal: **`$11.17/yr`** (`$0.93/mo`)<br>Cloudflare Free DNS / WAF / Tunnel: **`$0.00/mo`** | At-cost `.com` domain registration; zero-markup DNS, DDoS mitigation, and optional Zero-Trust tunnel for Node-RED/admin. |
| **GitHub Pages (Landing Showcase)** | **`$0.00/mo`** | Existing [deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml) (`VITE_STATIC_HOST=true`) public showcase only. |

---

## 2. Measured Disk & Runtime Sizing Baseline

From direct repository inspection in [PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md):

| Component / Directory | Measured Footprint | Production Runtime Allocation Requirement |
| :--- | :---: | :--- |
| `client/dist/` | `12.16 MB` | Static Vite/React SPA served by Caddy/Nginx (same-origin) and GitHub Pages (landing only). |
| `server/dist/` | `0.59 MB` | Compiled Express 5 API + `/ws/hardware` + SSE gateway (`node dist/index.js`). Needs `1–2 GB` RAM headroom for Node + `ringBuffers` + concurrent uploads. |
| `qeeg_service/` | `2.23 MB` | Internal FastAPI + `scikit-learn`/`scipy`/`reportlab` Python `3.11`/`3.12` container (`1–2 GB` RAM for NumPy/SciPy PSD & PDF export; `127.0.0.1:8001` only). |
| `server/storage/` | `3.17 MB` | `backups/` (`3.10 MB`), `verification_docs/` (`0.06 MB`), `state/` (`0.01 MB`). Migrates to encrypted R2/B2 in `DEP-4`. |
| `server/data/db/` | `110.86 MB` | Local dev `embedded-postgres` 16.14 baseline (excluded from prod containers; replaced by hardened/managed PG 16). |
| `node_red/` | `< 1 MB` | VPN/Edge-only IoT gateway container (`uiHost: '127.0.0.1'` / WireGuard), never publicly exposed. |

---

## 3. Three-Tier Resource & Cost Breakdown (USD & VND)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    T1["Tier 1: Minimum Viable Staging\n1A Hetzner CX23 ($8.00 / 208k VND)\n1B DO SGP1 2v/4G ($24.93 / 648k VND)"] -->|"Passes DEP-6 Soak & PITR Drill"| T2["Tier 2: Initial Production\n2A CX33 ($12.15-$12.29)\n2B DO SGP1 4v/8G ($49.81-$49.95)\n2C DO + Managed PG ($86.71-$86.85)"]
    T2 -->|"Multi-Clinic Traffic + Redis + HA PG"| T3["Tier 3: Growth Estimate\n$120-$260+/mo\n(~3.12M-6.76M+ VND/mo)"]
```

### 3.1 Tier 1 — Minimum Viable Staging (Pre-Production Rehearsal & `DEP-6` Soak)

Used exclusively for `DEP-1`–`DEP-6` staging integration, synthetic EEG testing (`0` real patient PHI), and timed PG 16 PITR drills:

| Line Item | Option 1A: Hetzner `CX23` EU (Budget) | Option 1B: DigitalOcean `SGP1` (APAC Latency) |
| :--- | :--- | :--- |
| **Compute / RAM / Disk** | `CX23`: 2 vCPU, 4 GB RAM, 40 GB NVMe (`€5.99` + IPv4 `€0.50` = `€6.49/mo` -> **`$7.07/mo`**) | Basic Droplet: 2 vCPU, 4 GB RAM, 80 GB SSD (**`$24.00/mo`**) |
| **PostgreSQL 16** | Self-hosted hardened PG 16 container on staging VM (`$0.00/mo`) | Self-hosted hardened PG 16 container on staging VM (`$0.00/mo`) |
| **Object Storage (R2 `<= 10 GB` Free Tier)** | **`$0.00/mo`** (covers `3.17 MB` baseline + synthetic `EegRawArtifact` tests) | **`$0.00/mo`** (covers `3.17 MB` baseline + synthetic `EegRawArtifact` tests) |
| **Off-Host Backup (B2 `<= 10 GB` Free Tier)** | **`$0.00/mo`** (covers `110.86 MB` compressed PG dump + staging WAL) | **`$0.00/mo`** (covers `110.86 MB` compressed PG dump + staging WAL) |
| **Domain / DNS / TLS / GH Pages** | `.com` amortized **`$0.93/mo`** (`$11.17/yr`) + Free DNS/Caddy TLS/GH Pages (`$0.00`) | `.com` amortized **`$0.93/mo`** (`$11.17/yr`) + Free DNS/Caddy TLS/GH Pages (`$0.00`) |
| **Total Monthly (USD)** | **`$8.00 / mo`** *(IPv6-only base `€5.99`: `$7.46 / mo`)* | **`$24.93 / mo`** |
| **Total Monthly (VND @ `26,000`)** | **`208,000 VND / mo`** *(IPv6-only: `193,960 VND / mo`)* | **`648,180 VND / mo`** |

### 3.2 Tier 2 — Recommended Initial Production (Model 3 Hybrid Pilot & Early Clinics)

Assumes **50 GB** active encrypted EEG/credential storage on **Cloudflare R2** (`10 GB` free + `40 GB` billable = **`$0.60/mo`** in Dec 2026; **`$0.74/mo`** from `2027-01-01` at `$0.0185/GB-mo`) plus **50 GB** encrypted PG snapshots & WAL archive on **Backblaze B2** (`10 GB` free + `40 GB` billable × `$0.00695/GB-mo` = **`$0.28/mo`**), yielding a storage/backup subtotal of **`$0.88/mo` (Dec 2026)** / **`$1.02/mo` (2027-01-01+)**.

| Line Item | Option 2A: Hetzner `CX33` EU (Cost-Minimized) | Option 2B: DO `SGP1` 4 vCPU / 8 GB (Recommended Balanced) | Option 2C: DO `SGP1` 2 vCPU / 4 GB + Managed PG (Recommended Lowest-Ops) |
| :--- | :--- | :--- | :--- |
| **App Compute / RAM / Disk** | `CX33` (4 vCPU, 8 GB RAM, 80 GB NVMe): `€8.99` + IPv4 `€0.50` = `€9.49` (**`$10.34/mo`**) | Basic Droplet (4 vCPU, 8 GB RAM, 160 GB SSD): **`$48.00/mo`** | Basic Droplet (2 vCPU, 4 GB RAM, 80 GB SSD): **`$24.00/mo`** |
| **PostgreSQL 16 Tier** | Hardened PG 16 container on host (`$0.00/mo`; manual WAL/PITR scripts) | Hardened PG 16 container on host (`$0.00/mo`; manual WAL/PITR scripts) | DO Managed PG Basic (2 vCPU, 4 GiB RAM, automated PITR/TLS): **`$60.90/mo`** |
| **Object Storage (R2 `50 GB`)** | `$0.60/mo` (Dec 2026) / **`$0.74/mo`** (`2027-01-01+`) | `$0.60/mo` (Dec 2026) / **`$0.74/mo`** (`2027-01-01+`) | `$0.60/mo` (Dec 2026) / **`$0.74/mo`** (`2027-01-01+`) |
| **Off-Host Backup (B2 `50 GB`)** | **`$0.28/mo`** (`40 GB * $0.00695`) | **`$0.28/mo`** (`40 GB * $0.00695`) | **`$0.28/mo`** (`40 GB * $0.00695`) |
| **Domain / DNS / TLS / GH Pages** | **`$0.93/mo`** (`$11.17/yr`) + Free DNS/TLS/Pages | **`$0.93/mo`** (`$11.17/yr`) + Free DNS/TLS/Pages | **`$0.93/mo`** (`$11.17/yr`) + Free DNS/TLS/Pages |
| **Total Monthly — Dec 2026 (USD)** | **`$12.15 / mo`** | **`$49.81 / mo`** | **`$86.71 / mo`** |
| **Total Monthly — Dec 2026 (VND)** | **`315,900 VND / mo`** | **`1,295,060 VND / mo`** | **`2,254,460 VND / mo`** |
| **Total Monthly — `2027-01-01+` (USD)** | **`$12.29 / mo`** | **`$49.95 / mo`** | **`$86.85 / mo`** |
| **Total Monthly — `2027-01-01+` (VND)** | **`319,540 VND / mo`** | **`1,298,700 VND / mo`** | **`2,258,100 VND / mo`** |

> **PaaS Sub-Option Reference Check (`Render` / `Railway` / `Fly.io`):** Running Model 3's app tier on managed PaaS (e.g., Render Standard Express `$25` + Standard Python qEEG `$25` + Managed PG `$6+` + Disk `$0.25/GB` = `~$56–$80+/mo`, or Fly.io Machines + Managed PG `$38+` + Volumes `$0.15/GB` = `~$50–$75+/mo`) costs similarly to `Option 2B`/`2C` while introducing split-container internal latency and less predictable disk/bandwidth metering for `sampleRingBuffers` and `/ws/hardware`.

### 3.3 Tier 3 — Growth Configuration (Multi-Node / HA Managed PG / Redis / `500 GB` Storage)

> **Estimate Range Classification:** Figures below represent a **non-binding estimate range (`$120–$260+/mo` | `~3,120,000–6,760,000+ VND/mo`, i.e., `~3.1M–6.8M+ VND/mo`)** for multi-clinic scale beyond initial pilot capacity.

| Growth Component | Target Architecture Role | Indicative Monthly Estimate (USD) | Indicative Monthly Estimate (VND @ `26,000`) |
| :--- | :--- | :---: | :---: |
| **Multi-Node App + qEEG Compute** | 2x stateless app nodes behind LB (e.g., 2x `CX43` `$18.52` or 2x DO 4 vCPU/8 GB `$48.00`) | `$37.04 – $96.00+` | `963,040 – 2,496,000+` |
| **HA Managed PostgreSQL 16** | Primary + standby replica with automated failover & expanded disk | `$60.90 – $120.00+` | `1,583,400 – 3,120,000+` |
| **Managed / Dedicated Redis** | Required once Express > 1 replica (`rate-limit-redis`, SSE/WS pub-sub `E3-015`) | `$10.00 – $20.00` | `260,000 – 520,000` |
| **500 GB R2 + 500 GB B2 Storage** | R2 `490 GB` billable (`$7.35` Dec 2026 / **`$9.07`** `2027-01-01+`, `490 * $0.0185 = $9.065` `ROUND_HALF_UP`) + B2 `490 GB` billable (**`$3.41`**, `490 * $0.00695 = $3.4055` `ROUND_HALF_UP`) | **`$10.76 – $12.48`** | **`279,760 – 324,480`** |
| **Domain + Monitoring / Alerting** | `.com` (`$0.93`) + external uptime/APM/log shipping tier | `$0.93 – $20.00+` | `24,180 – 520,000+` |
| **Tier 3 Total Estimate Range** | **Multi-node / HA Managed PG / Redis / 500 GB R2+B2 / Monitoring** | **`$120 – $260+ / mo`** | **`~3.1M – 6.8M+ VND / mo`** |

---

## 4. Infrastructure Cost vs. Engineering & Maintenance Effort (Explicitly Separated)

To avoid conflating cloud bills with human engineering workload, internal team hours are tracked separately below (**zero invented external consulting or vendor retainer fees**).

### 4.1 One-Time Implementation Effort (`DEP-1` – `DEP-6`)

| Stage | Primary Engineering Deliverables | Estimated Engineering Effort |
| :--- | :--- | :---: |
| **`DEP-1`** | Node-RED auth/VPN isolation (`E3-002`), FastAPI `X-Internal-Token` + Python `3.11`/`3.12` `requirements.txt` (`E3-003`, `E3-007`), `WORKSTATION_CSP` + WS `Origin` (`E3-013`) | `16 – 24 hrs` |
| **`DEP-2`** | Multi-service `Dockerfile`s + Compose + Caddy/Nginx TLS (`E3-006`), deep `/api/health`, `server.close()` drain, `writeLimiter`, `ringBuffers` eviction, `.env.example` (`E3-014`, `E3-015`, `E3-020`) | `16 – 24 hrs` |
| **`DEP-3`** | Remove hardcoded `:1880`/`:4000` in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L594), remove 6 `FALLBACK_*` UI mocks (`E3-004`, `E3-005`), Playwright 3-viewport tests | `12 – 18 hrs` |
| **`DEP-4`** | Hardened/Managed PG 16 TLS + `scram-sha-256`, WAL/PITR drill (`E3-009`), S3/R2 `AES-256-GCM` driver (`E3-010`), upload cleanup (`E3-017`), retention worker (`E3-019`) | `24 – 36 hrs` |
| **`DEP-5`** | `RESTRICT` FKs/triggers (`E3-012`), `AI_TRAINING`/de-id fixes (`E3-011`), Mig #9 + deep startup guard (`E3-008`), async `shadow_verify` (`E3-016`), `UTC` alignment (`E3-018`) | `20 – 30 hrs` |
| **`DEP-6`** | Full Model 3 staging rehearsal, `shadow_verify` soak, security smoke tests, multi-key `F-001` gate validation (`E3-001`) | `16 – 24 hrs` |
| **Total Pre-Prod Effort** | **All `DEP-1`–`DEP-6` Engineering & QA Hours (Internal Team)** | **`104 – 156 hrs`** |

### 4.2 Ongoing Monthly Operations & Maintenance Effort

| Operational Activity | Frequency | Option 2A/2B (Self-Hosted PG) | Option 2C (Managed PG 16) |
| :--- | :--- | :---: | :---: |
| **OS, Docker & Dependency Patching** | Weekly / Monthly | `3 – 5 hrs/mo` | `2 – 3 hrs/mo` |
| **PostgreSQL Backup & Timed PITR Restore Drill** | Monthly | `3 – 4 hrs/mo` | `1 – 2 hrs/mo` *(automated PITR + quarterly restore check)* |
| **Security Log Review, Certs & Secret Hygiene** | Bi-weekly / Monthly | `2 – 4 hrs/mo` | `2 – 3 hrs/mo` |
| **Incident Triage & Health/Latency Monitoring** | Ongoing | `2 – 4 hrs/mo` | `1 – 3 hrs/mo` |
| **Total Ongoing Engineering Maintenance** | **Monthly** | **`10 – 17 hrs/mo`** | **`6 – 11 hrs/mo`** |

---

## 5. Services & Capabilities Disabled Until Security Remediation Completes

Consistent with the **`READY WITH RESTRICTIONS`** gate, the following services and data classes remain **explicitly disabled or restricted** until their corresponding `DEP-*` security gates pass binary `DAC-*` verification in [PHASE5D_E3_ACCEPTANCE_CRITERIA.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_ACCEPTANCE_CRITERIA.md):

| Service / Capability | Blocking Finding(s) | Current / Staging Interim Rule | Mandatory Gate Before Enablement |
| :--- | :---: | :--- | :--- |
| **`Node-RED` Editor & Public HTTP** | `E3-002` | **Disabled on all public interfaces** (`httpAdminRoot: false` in prod; `POST /device/command` blocked without shared secret). | **`DEP-1` complete** (`DAC-002-1`..`DAC-002-3`) + WireGuard/VPN isolation (`DEC-08`). |
| **`FastAPI qEEG` Public Exposure (`:8001`)** | `E3-003`, `E3-007` | **No public port `8001` exposure**; Express TypeScript DSP fallback (`qeeg-dsp.engine.ts`) may run during staging if Python runtime is disabled. | **`DEP-1` complete** (`DAC-003-1`..`003-3`, `DAC-007-1`..`007-2`: `127.0.0.1`/internal bridge + `X-Internal-Token` + Python `3.11`/`3.12`). |
| **`PostgreSQL` Production Runtime** | `E3-001`, `E3-008`, `E3-009` | **Blocked in `NODE_ENV=production`** (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`); runtime stays on `STATE_STORE_BACKEND=json` (`PG_PROC=0`). | **`DEP-5` + `DEP-6` complete** (`DAC-001-1`, `DAC-008-1`..`008-2`) + explicit `DEP-7` user sign-off. |
| **Public `EEG Raw File` Uploads** | `E3-010`, `E3-017` | **Disabled in production**; local disk unencrypted storage and public `/uploads` exposure prohibited for raw EEG or verification docs. | **`DEP-4` complete** (`DAC-010-2`, `DAC-010-3`, `DAC-017-1`..`2`: private R2/S3 + `AES-256-GCM` + post-TX cleanup). |
| **Real Patient / Clinical PHI Data** | `E3-010`, `E3-011`, `E3-012`, `E3-019` | **STRICTLY FORBIDDEN** across GitHub Pages, local dev, CI, and staging (`synthetic de-identified fixtures only`). | **Legal/data-residency sign-off (`DEC-03`) + `DEP-4`–`DEP-6` full green** (`DAC-011-*`, `DAC-012-*`, `DAC-019-1`). |
| **Live Payment Webhooks / Real Funds** | `E3-020`, `E3-023` | **Sandbox mode only** (`ENABLE_SANDBOX_PAYMENTS=true`); zero real VND/card settlement enabled. | **Full production security & ledger audit** (`DEP-5` `RESTRICT` ledger FKs + `DEP-6` webhook HMAC verification). |
