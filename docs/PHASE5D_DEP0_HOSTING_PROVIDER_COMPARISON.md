# Phase 5D-DEP-0 Hosting Provider Comparison & TCO Analysis

> **Phase:** `5D-DEP-0` (Deployment Infrastructure Design — Part 1 of 2, Document 2 of 3, **DESIGN ONLY**)  
> **Skills Applied:** `🛠️ [Sử dụng Kỹ năng: architecture-designer, evidence-based-knowledge]`  
> **Baseline Reference:** [PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_HOSTING_ARCHITECTURE_COMPARISON.md), [PHASE5D_E3_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FINAL_REPORT.md)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(infrastructure decision only — does NOT authorize deployment, DNS changes, hosting purchases, PG cutover, migration, or `DEP-1` execution before explicit user sign-off + safe `main` sync!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

Building on the Phase 5D-E3 architectural selection of **Model 3 (Hybrid: GitHub Pages Public Showcase + Dedicated Same-Origin Full-App Host)**, this document evaluates concrete December 2026 infrastructure providers across **3 architecture categories** and **all 13 technical, financial, and operational criteria**.

- **Primary Recommendation (Hybrid Model 3 — Best TCO & Control):**
  - **Public Landing (`$0/mo`):** Retain GitHub Pages ([deploy-pages.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml)) for `/Ktrinh1203/` (`VITE_STATIC_HOST=true`).
  - **Same-Origin Full-App VPS (`Option 2A` Budget EU OR `Option 2B` Low-Latency Singapore):**
    - **`Option 2A` (Budget Pilot — EU):** Hetzner Cloud **`CX33`** (`4` vCPU / `8` GB RAM / `80` GB NVMe / `20` TB traffic = `€8.99/mo` excl. VAT, `+~€0.50/mo` IPv4) running Docker Compose (`Caddy` + `Express` + internal `FastAPI qEEG` + self-hosted hardened `PG 16` + VPN-isolated `Node-RED`).
    - **`Option 2B` (Low-Latency VN Pilot — Singapore `SGP1`):** DigitalOcean Basic Droplet **`4 vCPU / 8 GB / 160 GB SSD / 5 TB`** (`$48.00/mo`) for low round-trip latency from Vietnam (`~35–55 ms` est. vs `~170–220 ms` est. to EU) and regional proximity.
    - **`Option 2C` (Low-Ops Upgrade Path):** Pair the `SGP1` app host (`2 vCPU / 4 GB` `$24.00/mo` or `4 vCPU / 8 GB` `$48.00/mo`) with **DigitalOcean Managed PostgreSQL Basic (`2 vCPU / 4 GiB`, `$60.90/mo`)** over `SGP1` private VPC once clinical uptime SLA justifies managed PITR/failover.
  - **Private Object Storage & Off-Host Backups:** **Backblaze B2** (`$6.95/TB-mo`, `10` GB free, free API calls, free egress up to `3x` stored) or **Cloudflare R2** (`$0.015/GB-mo` rising to **`$0.0185/GB-mo` on 2027-01-01**, `$0` egress, `10` GB free).
  - **Domain & Edge Security:** **Cloudflare Registrar `.com`** (`$11.17/yr` = `~$0.93/mo` at-cost, includes DNSSEC & WHOIS redaction) + **Cloudflare Free DNS / Zero Trust Tunnel** (`$0/mo`).

---

## 2. FX Rates, Evidence Provenance & Explicit Assumptions (Dec 2026)

To prevent mixing verified vendor list prices with planning estimates, every cost figure in this report follows a strict three-tier evidence classification:

| Evidence Tier | Definition | Applied Figures & Sources (Verified Dec 2026 via `search_web`) |
| :--- | :--- | :--- |
| **Tier 1: Official Vendor List Price** | Published rate on provider pricing documentation as of Dec 2026 *(excl. applicable regional taxes/VAT)* | Hetzner (`hetzner.com`), DigitalOcean (`digitalocean.com`), Render (`render.com`), Railway (`railway.com`), Fly.io (`fly.io`), Cloudflare R2 & Registrar (`cloudflare.com`), Backblaze B2 (`backblaze.com`) |
| **Tier 2: Derived Estimate / FX Conversion** | Computed using planning exchange rates and baseline NeuroLink resource assumptions *(marked `est.`)* | **`26,000 VND / USD`** planning rate *(Dec 2026 interbank `~25,700–25,900`, Vietcombank sell `~26,100`)*; **`1.09 USD / EUR`** assumption; Hetzner IPv4 `+~€0.50/mo` |
| **Tier 3: Unverified / Legal Assumptions** | External variables not measurable offline from code | Local VAT/withholding taxes (`0%` assumed in base tables); EEG/WAL growth above `10–50 GB`; **Vietnam legal data-residency review** *(Decree `53/2022/ND-CP`, Personal Data Protection Decree `13/2023/ND-CP`)* required before storing real Vietnamese patient PHI outside Vietnam! |

### 2.1 Critical Dec 2026 / Jan 2027 Pricing Advisories

1. **Cloudflare R2 Price Increase (`2027-01-01`):** Standard R2 storage increases from **`$0.015/GB-mo`** to **`$0.0185/GB-mo`** effective **January 1, 2027** (`+23.3%`), while `$0` egress, `10 GB` free tier, Class A (`$4.50/M`), and Class B (`$0.36/M`) operations remain unchanged in the baseline model. All TCO projections for 2027 should budget `$0.0185/GB-mo`.
2. **Hetzner Legacy Instance Deprecation:** Legacy **`CX22`, `CX32`, `CPX21`, and `CPX31`** plans are **deprecated** for new UI provisioning. New deployments MUST target current-generation **`CX23` / `CX33` / `CX43`** (Cost-Optimized x86 Gen3) or **`CPX22` / `CPX32`** (Regular Performance AMD Gen2). Furthermore, Hetzner Singapore/US regions carry surcharges and reduced included egress (`1 TB` vs `20 TB` in EU Germany/Finland).

---

## 3. Verified Provider Rate Card (Dec 2026)

| Provider & Region | Tier / SKU | Compute / Storage Spec | Official List Price (Dec 2026) | Estimated Monthly Cost (`USD` / `VND` @ `26,000`) | Critical Caveats / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Hetzner Cloud** *(EU: Falkenstein / Nuremberg / Helsinki)* | `CX23` | `2` vCPU / `4` GB RAM / `40` GB NVMe / `20` TB | `€5.99/mo` | `~$7.07/mo` (`~183,900 VND`) *(est. incl. €0.50 IPv4)* | Tight RAM once PG 16 + FastAPI (`numpy`/`scikit-learn`/`scipy`) + Node-RED run together |
| **Hetzner Cloud** *(EU)* | **`CX33`** *(Target Budget)* | `4` vCPU / `8` GB RAM / `80` GB NVMe / `20` TB | `€8.99/mo` | **`~$10.34/mo` (`~268,900 VND`)** *(est. incl. €0.50 IPv4)* | Excl. VAT; `~170–220 ms` latency to VN; `CX22/CX32` deprecated |
| **Hetzner Cloud** *(EU)* | `CX43` | `8` vCPU / `16` GB RAM / `160` GB NVMe / `20` TB | `€16.49/mo` | `~$18.52/mo` (`~481,500 VND`) *(est. incl. €0.50 IPv4)* | High headroom for parallel qEEG workers + staging/prod split |
| **Hetzner Cloud** *(EU)* | `CPX22` | `2` vCPU AMD / `4` GB RAM / `80` GB NVMe / `20` TB | `€16.99/mo` | `~$19.06/mo` (`~495,700 VND`) *(est. incl. €0.50 IPv4)* | Higher single-core AMD speed; check live console vs €19.99 regional variance |
| **Hetzner Cloud** *(EU)* | `CPX32` | `4` vCPU AMD / `8` GB RAM / `160` GB NVMe / `20` TB | `€30.49` (HEL) – `€35.99` (NUE) | `~$33.78–$39.77/mo` (`~878k–1,034k VND`) *(est.)* | `CPX21/CPX31` deprecated; SG/US incur surcharges + `1 TB` egress cap |
| **DigitalOcean** *(Singapore `SGP1`)* | Basic Droplet (`2vCPU/4GB`) | `2` vCPU / `4` GB RAM / `80` GB SSD / `4` TB | `$24.00/mo` | `$24.00/mo` (`~624,000 VND`) | Best used as **app host paired with Managed PG** (`Option 2C`), not all-in-one |
| **DigitalOcean** *(Singapore `SGP1`)* | **Basic Droplet (`4vCPU/8GB`)** | `4` vCPU / `8` GB RAM / `160` GB SSD / `5` TB | `$48.00/mo` | **`$48.00/mo` (`~1,248,000 VND`)** | Low VN latency (`SGP1`); ample RAM/disk for full Compose stack (`Option 2B`) |
| **DigitalOcean** *(Singapore `SGP1`)* | **Managed PG Basic** | `2` vCPU / `4` GiB RAM / `38` GiB base | `$60.90/mo` (`+$0.215/GiB/mo`) | `$60.90/mo` (`~1,583,400 VND`) | Automated daily backups, PITR, failover, free intra-`SGP1` VPC traffic |
| **Render** *(PaaS)* | Starter / Standard Web | Starter `0.5` CPU/`512` MB; Standard `1` CPU/`2` GB | `$7.00/mo` / `$25.00/mo` | `$7–$25/mo` per service (`~182k–650k VND`) | Workspace Pro `$25/mo` if needed; Persistent Disk `$0.25/GB-mo`; PG from `$6/mo` (`256 MB`) + `$0.30/GB-mo` |
| **Railway** *(PaaS)* | Hobby / Pro + Usage | Usage-metered per-second CPU, RAM, Volume, Egress | `$5/mo` Hobby (`$5` credit) / `$20/mo` Pro | `~$10–$20/mo` per small service *(est.)* | Egress `$0.05/GB`, Volume `$0.15/GB-mo`; multi-service cost scales unpredictably with qEEG RAM |
| **Fly.io** *(MicroVM PaaS)* | Shared-CPU + Managed PG | `shared-cpu-1x` `256` MB; PG from `$38/mo` prod (`$4` dev auto-pauses) | `~$2.19–$3.69/mo` VM + `$38/mo` PG | `~$45–$75+/mo` full stack *(est.)* | Volumes `$0.15/GB-mo`; Snapshots `$0.08/GB-mo` (`10 GB` free); Node-RED unsuitable on public PaaS |
| **Cloudflare R2** *(Global S3)* | Standard Storage | S3-compatible private bucket (`10` GB free) | `$0.015/GB-mo` (**`$0.0185/GB-mo` on 2027-01-01**) | `$0` for `<=10 GB`; `100 GB` (`90 GB` billable): **`$1.35/mo`** (`35,100 VND`) Dec 2026 -> **`$1.67/mo`** (`43,420 VND`) `2027-01-01+` | `$0` egress; Class A `$4.50/M`, Class B `$0.36/M` |
| **Backblaze B2** *(S3-Compatible)* | Standard Storage | S3-compatible private bucket (`10` GB free) | `$6.95/TB-mo` (`$0.00695/GB-mo`) | `$0` for `<=10 GB`; `100 GB` (`90 GB` billable): **`$0.63/mo`** (`16,380 VND`) | **`~181 VND/GB-mo`** @ `26,000`; free egress up to `3x` stored; free API calls |
| **Cloudflare Registrar & DNS** | `.com` + Free Plan | DNSSEC, WHOIS redaction, WAF/CDN/Zero Trust Tunnel | `$11.17/yr` domain + `$0/mo` DNS | `~$0.93/mo` (`~24,200 VND/mo`) | At-cost renewal; Free DNS/WAF/Access covers initial team VPN/SSO gating |

---

## 4. Architecture Category Comparison Across All 13 Evaluation Criteria

We compare the **3 candidate hosting categories**:
- **Category 1 — Single-Host VPS + Docker Compose:** Self-managed `Caddy`/`Nginx`, `React SPA`, `Express 5`, `FastAPI qEEG`, self-hosted hardened `PG 16` + `WAL`, VPN-isolated `Node-RED`, plus external `B2`/`R2` off-host backups & artifacts.
- **Category 2 — Managed Container / PaaS (`Render` / `Railway` / `Fly.io`):** Managed Express container + separate managed FastAPI container + Managed PG (`Render`/`Fly`) + `R2`/`B2`; `Node-RED` must run externally on edge/VPN.
- **Category 3 — Hybrid Managed Services (`RECOMMENDED`):** **GitHub Pages** static showcase (`VITE_STATIC_HOST=true`) + **Same-Origin Full-App VPS** (`Option 2A` Hetzner `CX33` or `Option 2B` DO `SGP1`) + **Private `R2`/`B2` Object Storage** + **Optional `Option 2C` DO Managed PG 16 upgrade path**.

| # | Evaluation Criterion | Category 1: Full-Stack VPS + Docker Compose | Category 2: Managed Container / PaaS (`Render` / `Railway` / `Fly.io`) | Category 3 (RECOMMENDED): Hybrid (`GH Pages` + App VPS + `R2`/`B2` + Optional Managed PG) |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Monthly Cost (`USD` & `VND` est. @ `26,000`, `ROUND_HALF_UP`)** | **Lowest:** `$11.27/mo` (`293,020 VND` on `CX33`) or `$48.93/mo` (`1,272,180 VND` on DO `SGP1`) incl. `.com` domain + `<=10 GB` free B2/R2 (`$12.15–$12.29/mo` or `$49.81–$49.95/mo` at `50 GB R2 + 50 GB B2`) | **Highest / Variable:** `~$48–$95+/mo` (`~1,248k–2,470k+ VND`) for 2 always-on services (`Express` `2GB` + `FastAPI` `1-2GB`) + Managed PG (`$20–$60+`) + disks | **Optimal Tiered Cost (Canonical Dual-Bucket `50 GB R2 + 50 GB B2`):** `Option 2A` **`$12.15–$12.29/mo`** (`315,900–319,540 VND`); `Option 2B` **`$49.81–$49.95/mo`** (`1,295,060–1,298,700 VND`); `Option 2C` (Managed PG) **`$86.71–$86.85/mo`** (`2,254,460–2,258,100 VND`) |
| **2** | **CPU & RAM Sizing** | `4` vCPU / `8` GB RAM (`CX33` or DO `SGP1`) fits `Express` + `Python numpy/scipy/sklearn` + `PG 16` + `Node-RED` cleanly (`110.86 MB` DB baseline) | Constrained at entry tiers (`Render Starter` `512 MB` too small for `FastAPI qEEG` + `Express`; requires `Standard` `2 GB` `$25/mo` x2 or Fly scaling) | Same `4` vCPU / `8` GB RAM headroom (`Option 2A`/`2B`), or offload DB CPU/RAM cleanly onto `2` vCPU / `4` GiB Managed PG (`Option 2C`) |
| **3** | **Persistent Disk & IOPS** | `80–160` GB NVMe/SSD included on VPS (`0` extra disk charge for `uploads/`, `models/`, WAL staging) | Metered separately (`Render` `$0.25/GB-mo`, `Railway`/`Fly` `$0.15/GB-mo`) + ephemeral container root FS | `80–160` GB NVMe/SSD included on app VPS; heavy `EegRawArtifact` blobs & backups offloaded to `R2`/`B2` |
| **4** | **PostgreSQL 16 Compatibility (`SSL`, `SCRAM`, `WAL`/`PITR`)** | Full PG `16` control (`ssl=on`, `hostssl`, `scram-sha-256`, `timezone='UTC'`, `wal_level=replica`, `archive_mode=on`), but **manual** config & restore drills (`E3-009`) | Render PG (`$6–$60+/mo`), Fly PG (`$38+/mo` prod; `$4` dev auto-pauses 15m—unacceptable for WS/SSE), Railway metered (`~$5–$15/mo`, manual WAL) | Self-hosted hardened PG `16` in Compose (`2A`/`2B`) with automated `WAL-G`/pgBackRest -> `B2`, OR seamless swap to DO Managed PG 16 (`2C`) with native PITR |
| **5** | **Private Networking & Isolation** | Docker internal bridge networks (`internal-net`, `db-net`, `mgmt-net`) + UFW + WireGuard (`0` public ports on `:5432`, `:8001`, `:1880`) | Private service mesh on paid tiers (`Render`/`Fly`/`Railway`), though internal mTLS/token still needed (`E3-003`) | Zero-trust split: GH Pages has `0` backend access; app VPS enforces Docker `internal: true` bridges; DO `SGP1` VPC keeps app↔Managed PG private (`Option 2C`) |
| **6** | **Object Storage & Bandwidth / Egress** | Local disk alone fails `E3-010` — must still attach `B2` (`$6.95/TB-mo`, `3x` free egress) or `R2` (`$0` egress, `$0.0185/GB-mo` in 2027) | Must attach external `R2`/`B2` anyway (PaaS disks are block volumes, not S3 pre-signed URL stores) | Native `B2` or `R2` via `@aws-sdk/client-s3` + `AES-256-GCM` envelope encryption (`E3-010`) + `20 TB` (EU) / `5 TB` (DO) VPS bandwidth |
| **7** | **Backup, Off-Host Archival & Restore** | Requires scripted `pg_basebackup`/WAL shipping + GPG/AES encryption + scheduled restore drills (`E3-009`) | Render/Fly Managed PG snapshots built-in (`Fly` `$0.08/GB-mo`); Railway requires custom backup job | Encrypted off-host `WAL` + daily snapshots pushed to `Backblaze B2` (`~181 VND/GB-mo`) in `2A`/`2B`, or DO Managed PG daily backups + PITR (`2C`) |
| **8** | **HTTPS, Domain & Same-Origin WS/SSE** | Single `Caddy` / `Nginx` terminates TLS `443` for `/`, `/api`, `/api/realtime/stream` (SSE), and `/ws/hardware` (WSS) — satisfies `E3-004` | Platform TLS proxy; **warning:** Render/Railway proxy idle timeouts & multi-replica sticky sessions break stateful `liveClientsByCode` / SSE unless Redis is added | Cloudflare DNS + `Caddy` TLS `443` on `app.<domain>` guarantees strict same-origin cookies (`pbl4_sid`), CSRF, SSE (`X-Accel-Buffering: no`), and sticky single-process WS |
| **9** | **Python / FastAPI (`qeeg_service`) Compatibility** | Full Docker control over Python `3.11`/`3.12`, pinned `numpy`/`scipy`/`scikit-learn`/`joblib` (`E3-007`), `0` public port exposure | Supported via multi-service Docker, but doubles PaaS service bill and introduces cross-container network latency vs loopback/bridge | Co-located on private Docker `internal-net` (`http://qeeg:8001`), sub-millisecond RPC from Express, gated by `X-Internal-Token` + TS DSP fallback |
| **10** | **Node-RED IoT Gateway Support & Isolation** | Runs in isolated `mgmt-net` container bound to `127.0.0.1`/WireGuard (`httpAdminRoot: false`, `E3-002`) | **Poor fit:** Public PaaS platforms expose HTTPS edges and lack persistent low-level local/VPN IoT gateway ergonomics | Runs in isolated VPN/Cloudflare Tunnel management plane (`127.0.0.1:1880` or edge host), pushing authenticated telemetry to `app.<domain>/api/devices/ingest` |
| **11** | **Deployment Complexity** | **Medium–High** (Compose, Caddyfile, UFW, WireGuard, WAL backup scripts) | **Low** (`git push` auto-build, but wiring 3–4 separate PaaS services + R2 + external Node-RED adds integration friction) | **Low–Medium** (existing `deploy-pages.yml` unchanged for landing; single deterministic `docker-compose.prod.yml` + `Caddyfile` for app stack) |
| **12** | **Operational Maintenance Burden** | **High** (OS unattended-upgrades, cert/Compose updates, PG minor upgrades, disk/backup alerts) | **Low** (provider manages OS, TLS, and PG patching) | **Medium (`2A`/`2B`) -> Low (`2C`)**: Static landing = `0` ops; VPS Compose = moderate ops; `Option 2C` offloads DB patching/PITR to DigitalOcean |
| **13** | **VN Latency & PHI Compliance Posture** | `CX33` EU (`~170–220 ms` est.) vs DO `SGP1` (`~35–55 ms` est.); EU GDPR strong, but **VN PHI residency check needed** | PaaS Singapore regions available on Fly (`sin`) & Render (`singapore`), but higher cost; still requires VN PHI legal check | **`Option 2B`/`2C` (`SGP1`) optimizes VN clinical UX**; **`Option 2A` (`CX33`) optimizes pilot budget**; both support future VN-local VPS migration via standard Docker Compose |

---

## 5. Itemized TCO Scenarios (Canonical Initial Prod + Sensitivity @ `26,000 VND / USD`, `1.09 USD / EUR`, `ROUND_HALF_UP`)

> **Reconciliation & Precision Note:** Primary totals below use the **canonical Part 2 dual-bucket Initial Prod model (`50 GB R2 + 50 GB B2`, deducting `10 GB` free tier per bucket -> `40 GB` billable each)** with `decimal.Decimal` `ROUND_HALF_UP` rounding (`0` purchases authorized in `DEP-0`), matching [PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_COST_AND_RESOURCE_PLAN.md), [PHASE5D_DEP0_DECISION_MATRIX.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_DECISION_MATRIX.md), and [PHASE5D_DEP0_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_FINAL_REPORT.md). Single-bucket (`<=10 GB` free / `100 GB` net `90 GB` billable) figures are explicitly separated below for sensitivity comparison.

| Component | `Option 2A`: Budget Pilot (`Hetzner CX33` EU + `R2` + `B2`) | `Option 2B`: Low-Latency Pilot (`DO SGP1 4vCPU/8GB` + `R2` + `B2`) | `Option 2C`: Low-Ops Prod (`DO SGP1 2vCPU/4GB` + `DO Managed PG` + `R2` + `B2`) |
| :--- | :--- | :--- | :--- |
| **Public Showcase** (`GitHub Pages`) | `$0.00/mo` | `$0.00/mo` | `$0.00/mo` |
| **Domain & DNS** (`Cloudflare .com` + Free DNS/Tunnel) | `$0.93/mo` (`$11.17/yr`) | `$0.93/mo` (`$11.17/yr`) | `$0.93/mo` (`$11.17/yr`) |
| **App + Compute VPS** | `€8.99 + €0.50 IPv4 = €9.49/mo` (`$10.34/mo` est.) | `$48.00/mo` (`4` vCPU / `8` GB / `160` GB SSD) | `$24.00/mo` (`2` vCPU / `4` GB / `80` GB SSD) |
| **PostgreSQL 16 Database** | `$0.00/mo` *(self-hosted container in `CX33`)* | `$0.00/mo` *(self-hosted container in `SGP1`)* | `$60.90/mo` *(DO Managed PG `2` vCPU / `4` GiB, `38` GiB)* |
| **Canonical Dual-Bucket Hot Store (`R2 50 GB` = `40 GB` billable)** | `$0.60/mo` (Dec 2026) / **`$0.74/mo`** (`2027-01-01+`) | `$0.60/mo` (Dec 2026) / **`$0.74/mo`** (`2027-01-01+`) | `$0.60/mo` (Dec 2026) / **`$0.74/mo`** (`2027-01-01+`) |
| **Canonical Dual-Bucket Off-Host Backup (`B2 50 GB` = `40 GB` billable)** | **`$0.28/mo`** (`40 * $0.00695 = $0.278`) | **`$0.28/mo`** (`40 * $0.00695 = $0.278`) | **`$0.28/mo`** (`40 * $0.00695 = $0.278`) |
| **Canonical Total — Dec 2026 (`USD` / `VND`)** | **`$12.15/mo`** (`315,900 VND/mo`) | **`$49.81/mo`** (`1,295,060 VND/mo`) | **`$86.71/mo`** (`2,254,460 VND/mo`) |
| **Canonical Total — `2027-01-01+` (`USD` / `VND`)** | **`$12.29/mo`** (`319,540 VND/mo`) | **`$49.95/mo`** (`1,298,700 VND/mo`) | **`$86.85/mo`** (`2,258,100 VND/mo`) |
| *Sensitivity / Single-Bucket Comparison (`<=10 GB` free -> `100 GB` net `90 GB` billable)* | *`B2` only (`$0.00` -> `$0.63/mo`): `$11.27/mo` (`293,020 VND`) -> `$11.90/mo` (`309,400 VND`)* | *`B2` only (`$0.00` -> `$0.63/mo`): `$48.93/mo` (`1,272,180 VND`) -> `$49.56/mo` (`1,288,560 VND`)* | *`R2` only (`$0.00` -> `$1.35` Dec 2026 / `$1.67` `2027+`): `$85.83/mo` (`2,231,580 VND`) -> `$87.18–$87.50/mo` (`2,266,680–2,275,000 VND`)* |

---

## 6. Decision Matrix & Recommendations for `DEC-HOST-01`..`DEC-HOST-04`

1. **Select Category 3 (Hybrid Model 3) unconditionally:** Keeps existing GitHub Pages demo intact (`$0`, zero PHI blast radius) while eliminating all cross-origin cookie, CSRF, and `:4000`/`:1880` proxy issues (`E3-004`).
2. **Pilot vs. Production Path:**
   - **If cost minimization dominates internal staging/pilot (`< $15/mo`):** Choose **`Option 2A` (`Hetzner CX33` EU + `Backblaze B2`)**, accepting `~170–220 ms` RTT from Vietnam and self-managed `WAL-G`/pgBackRest backups.
   - **If Vietnam clinician/ESP32 latency and regional compliance dominate (`< 60 ms` RTT):** Choose **`Option 2B` (`DigitalOcean SGP1` `4 vCPU / 8 GB` + `Backblaze B2` or `Cloudflare R2`)**, with a clean no-rearchitecture upgrade path to **`Option 2C` (`DO Managed PG` `$60.90/mo`)** before live patient cutover (`DEP-7`).
3. **Avoid PaaS-Only Lock-In (`Render`/`Railway`/`Fly.io`) for Now:** Separate per-service pricing for `Express` + `FastAPI qEEG` (`2 GB` RAM tier) + `Managed PG` pushes monthly cost higher (`~$48–$95+/mo`) while forcing awkward workarounds for `Node-RED` and stateful single-instance `/ws/hardware` ring buffers (`E3-015`).
4. **Legal & Residency Gate (Unverified Assumption):** Before storing identifiable Vietnamese patient EEG/PHI in Germany/Finland (`Option 2A`) or Singapore (`Option 2B`/`2C`), the project owner must confirm compliance with **Vietnam Personal Data Protection Decree `13/2023/ND-CP`** and **Decree `53/2022/ND-CP`** (cross-border transfer impact assessment / local storage obligations). Because the target stack uses standard Docker Compose + S3-compatible APIs, migrating compute/DB onto a Vietnam-based cloud VM (`Viettel IDC` / `VNPT` / `CMC`) later requires zero application re-architecture.
