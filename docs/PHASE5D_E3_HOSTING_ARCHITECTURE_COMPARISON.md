# Phase 5D-E3 Hosting Architecture Comparison & Recommendation (Workstream G)

> **Phase:** `5D-E3` (Deployment Readiness & Hosting Architecture Audit — Read-Only)  
> **Scope:** Workstream G — Measured Disk/Runtime Sizing, WebSocket/SSE & Volume Requirements, 11-Criterion Hosting Model Comparison, & Recommended Architecture  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` *(Audit & Architecture Comparison ONLY — zero hosting provisioned or purchased!)*  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(readiness to begin deployment implementation planning ONLY — does NOT authorize deployment, PG cutover, prod data migration, public EEG/qEEG exposure, or prod release!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

Based on NeuroLink's multi-process topology (React SPA, Express 5 REST + `/ws/hardware` + SSE, PostgreSQL 16, optional Python FastAPI qEEG, and local/VPN-only Node-RED IoT gateway), **Model 3 (Hybrid: GitHub Pages Public Landing + Separate Same-Origin Full-App Host) is RECOMMENDED**. It preserves the live GitHub Pages showcase for zero-cost public discovery while keeping the clinical/EEG application (`Express` + `React` + `WS` + `SSE`) on a single same-origin TLS host backed by private PostgreSQL 16, private object storage, internal FastAPI qEEG, and VPN-isolated Node-RED.

---

## 2. Measured Disk Footprint, Long-Lived Connections, & Persistent Volumes

### 2.1 Measured Disk Footprint (`D:\Antigravity\Neurolink_V1.1`)

| Component / Directory | Measured Size | Packaging / Storage Role |
| :--- | ---: | :--- |
| `client/dist/` | `12.16 MB` | Static Vite/React bundle (Landing + full SPA) |
| `server/dist/` | `0.59 MB` | Compiled TypeScript Express 5 server (`node dist/index.js`) |
| `qeeg_service/` | `2.23 MB` | FastAPI Python service (`models/` `0.01 MB`, `results/` `0.09 MB`, `sample_data/` `1.25 MB`) |
| `server/storage/` | `3.17 MB` | `backups/` (`3.10 MB`), `verification_docs/` (`0.06 MB`), `state/` (`0.01 MB`) |
| `server/data/db/` | `110.86 MB` | Local dev `embedded-postgres` 16.14 cluster (excluded from prod images) |
| `server/uploads/` | `0.00 MB` | Runtime user media uploads (currently empty) |

### 2.2 Long-Lived Connections, Background Timers, & Persistent Volumes

| Runtime Requirement | Source Evidence | Production Hosting Implication |
| :--- | :--- | :--- |
| **`WS /ws/hardware`** | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L26), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L29-L300) | Raw RFC 6455 WebSocket upgrade with in-memory 2,000-sample ring buffers & `liveClientsByCode`. **Rules out serverless-only hosts** (Vercel/Cloudflare Workers alone); requires sticky sessions or single-instance Express + proxy `Upgrade` support. |
| **`GET /api/realtime/stream`** | [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30), [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L3-L65) | Long-lived SSE (`streamsByUser`, max 5/user, `20s` heartbeat, `X-Accel-Buffering: no`). Proxy MUST disable response buffering and allow long idle timeouts (`> 60s`). |
| **Background Timers** | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L29-L37), [payments.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.service.ts#L155-L616) | Hourly `Session` purge (`.unref()`); `PaymentOrder` currently expires lazily (recommended sweep in `E3-020`). |
| **Required Persistent Storage** | `Workstreams C, D, E, G` | 1) Managed/dedicated **PG 16** volume with WAL/PITR; 2) Private encrypted **Object Storage** (`S3`/`R2`/`MinIO`) for `EegRawArtifact`, `verification_docs`, and off-host backups; 3) Persistent volume for `uploads/` (or object store); 4) Read-only `models/` + `results/` for `qeeg_service`; 5) Private `node_red/` volume (`flows.json`). |

---

## 3. 11-Criterion Hosting Model Comparison

> **Cost Note:** All monthly cost figures below are **non-binding estimated ranges** for sizing planning only (`zero` services provisioned or purchased).

| # | Evaluation Criterion | Model 1: Managed PaaS + Managed PG + R2/S3 | Model 2: Single VPS Docker Compose + Reverse Proxy | Model 3 (RECOMMENDED): Hybrid — GitHub Pages Landing + Separate Same-Origin Full-App Host |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Estimated Monthly Cost** *(est. ranges, zero purchases)* | ~$35–$90+/mo (PaaS Node + Python containers + Managed PG 16 + R2/S3) | ~$12–$30/mo (4 vCPU / 8 GB RAM VPS + Cloudflare R2 off-host backups) | ~$12–$45/mo ($0 GH Pages landing + VPS/PaaS full-app host + Managed/Dedicated PG + R2/S3) |
| **2** | **Operational Complexity** | **Low–Medium** (managed TLS, deploys, PG snapshots; separate service wiring) | **Medium–High** (OS patching, Docker Compose, Caddy/Nginx, self-managed PG WAL/PITR) | **Low–Medium** (clean split: static CI for Pages + single same-origin app stack + managed DB/R2 option) |
| **3** | **Security Posture** | **High** (managed TLS, private VPC networking, KMS/S3 SSE) | **Medium–High** (requires disciplined UFW/WireGuard firewalling & host hardening) | **Highest Practical** (public GH Pages has zero backend/DB blast radius; full app sits on strict same-origin TLS + private PG/qEEG + VPN Node-RED) |
| **4** | **Scalability** | **High** (vertical & horizontal PaaS scaling; requires Redis once >1 Express replica) | **Low–Medium** (vertical VPS scaling first; single host SPOF) | **Medium–High** (Pages scales infinitely for marketing traffic; app host scales independently as clinical usage grows) |
| **5** | **Maintenance Burden** | **Low** (provider handles OS, PG minor upgrades, TLS renewal) | **High** (manual OS security updates, PG backups, disk monitoring) | **Low–Medium** (automated Pages CI; single reverse-proxy app stack + optional managed PG/R2) |
| **6** | **PostgreSQL 16 Support** | **Native Managed PG 16** (automated PITR, `scram-sha-256`, TLS `verify-full`) | **Self-Hosted PG 16 Container** (must configure `archive_mode`, WAL, & restore drills manually) | **Managed PG 16 (preferred) or Dedicated PG 16** (satisfies `E3-009` / `F-008` PITR cleanly) |
| **7** | **Private File Storage (`EegRawArtifact` & Docs)** | **Native S3 / R2 + KMS** (zero local disk reliance) | **MinIO container or external R2/S3** | **Private R2/S3 + SSE-KMS** (`E3-010` Stage B compatible, off-host encrypted backups) |
| **8** | **Python FastAPI `qeeg_service`** | **Separate internal private service** (Python `3.11`/`3.12` container; extra per-service cost) | **Co-located Docker Compose container** (`127.0.0.1`/internal bridge only; `ts_dsp_fallback` ready) | **Internal private container on Full-App Host** (no public port `8001`; `X-Internal-Service-Token` + TS DSP fallback) |
| **9** | **Node-RED IoT Isolation** | **Unsuitable on public PaaS** (must run on local edge gateway or private VPN host) | **VPN / WireGuard-only container** (`127.0.0.1:1880`, public port blocked) | **Isolated Edge / VPN-only Mgmt Plane** (never exposed on public web or GH Pages; pushes to Express via TLS + `X-NodeRed-Secret`) |
| **10** | **Backup & Disaster Recovery** | **Strong** (provider automated daily snapshots + continuous WAL PITR + cross-region S3) | **Manual / Scripted** (requires cron `pg_basebackup`/WAL shipping to R2 + tested restore drill) | **Strong** (GitHub Pages trivially redeployable from git; PG PITR + encrypted off-host R2/S3 backups) |
| **11** | **Stage Suitability** | **Production Scale-Up** (best once clinical traffic justifies multi-service PaaS bill) | **Staging / Budget Pilot** (good for single-team controlled rehearsal if PG/WAL automated) | **Pilot -> Early Production (RECOMMENDED)** (zero disruption to existing `/Ktrinh1203/` demo while launching compliant same-origin clinical stack) |

---

## 4. Recommended Model 3 Architecture Diagram

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Visitor["Public Visitors"] -->|"HTTPS /Ktrinh1203/"| GHPages["GitHub Pages (VITE_STATIC_HOST=true Landing Only)"]
    GHPages -->|"Launch Full App CTA Link"| ReverseProxy

    Clinician["Patients & Verified Clinicians"] -->|"HTTPS app.domain.tld (Same-Origin)"| ReverseProxy["TLS Reverse Proxy (Caddy / Nginx)"]
    ESP32["ESP32 / Holter Devices"] -->|"WSS /ws/hardware + X-Device-Key"| ReverseProxy

    ReverseProxy -->|"Static / (VITE_STATIC_HOST=false)"| ReactSPA["React SPA Bundle (client/dist/)"]
    ReverseProxy -->|"/api/* , /api/realtime/stream , /ws/hardware"| Express["Express 5 App Server (:4000 Internal)"]

    subgraph PrivateDataPlane["Private Data & Compute Plane (Zero Public Ingress)"]
        Express -->|"TLS verify-full + SCRAM-SHA-256"| PG16[("Managed / Dedicated PG 16 + WAL PITR")]
        Express -->|"Internal Token (:8001 Private)"| QeegPy["FastAPI qEEG (Python 3.11/3.12 Container)"]
        Express -->|"SSE-KMS / AES-256-GCM"| R2S3["Private Object Storage (S3/R2 + Encrypted Backups)"]
    end

    subgraph EdgeMgmtPlane["Isolated IoT & Ops Plane (VPN / Local Gateway Only)"]
        Ops["Ops Engineer (WireGuard VPN)"] -->|"adminAuth + TLS"| NodeRED["Node-RED Gateway (No Public Ingress)"]
        NodeRED -->|"HTTPS /api/devices/ingest + X-NodeRed-Secret"| ReverseProxy
    end
```

---

## 5. Architecture Decision Summary & External Owner Decisions

- **Why Model 3 Wins Now:**
  1. Preserves existing GitHub Pages CI/CD (`deploy-pages.yml`) as a zero-cost public showcase without leaking static-preview limitations into clinical routes (`E3-004`).
  2. Eliminates cross-origin cookie (`pbl4_sid` `SameSite=Lax`), CSRF `Origin`/`Host`, and `:4000` WebSocket issues by serving the React SPA, Express REST API, SSE stream, and `/ws/hardware` from **one origin** behind a single TLS reverse proxy (`E3-004`, `E3-006`).
  3. Keeps PostgreSQL 16 (`E3-009`), FastAPI qEEG (`E3-003`, `E3-007`), and Node-RED (`E3-002`) completely isolated from public ingress while supporting `S3`/`R2` KMS encryption (`E3-010`).
- **Required Owner Decisions Before `5D-E2B` / `5D-E2F` / `5D-E2G` Execution:**
  - `DEC-EXT-01`: Production PostgreSQL 16 host/tier & private VPC connectivity.
  - `DEC-EXT-02`: S3-compatible object storage & KMS provider (`AWS S3` / `Cloudflare R2` / self-hosted `MinIO`) for `EegRawArtifact`, `verification_docs`, and off-host backups.
  - `DEC-EXT-03`: Backup retention SLA (recommended minimum 30-day daily + 7-day PITR WAL window).
  - `DEC-EXT-04`: Production domain (`CORS_ORIGINS`) & TLS reverse proxy choice (`Caddy` vs `Nginx` + Certbot / Cloud LB).
