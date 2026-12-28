# NeuroLink V1.1 — Phase 5D-DEP-5E Host Requirements & Sizing

**Document ID**: `PHASE5D-DEP5E-HOST-REQUIREMENTS`  
**Phase**: `5D-DEP-5E` (VPS Deployment Readiness, Runbooks & Security Gate)  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`)

> [!NOTE]
> **Evidence Tier Legend**: **Verified Fact** (inspected in repo/official docs) | **Static Assumption** (inferred from container specs) | **Recommendation** (advised practice) | **Unverified Runtime Behavior** (requires live Linux VPS) | **Owner Decision** (human selection).

---

## 1. Supported Linux Distributions & CPU Architectures

| Dimension | Supported / Recommended Target | Evidence Tier | Verification Notes |
| :--- | :--- | :--- | :--- |
| **Operating System** | **Ubuntu 24.04 LTS** / **Ubuntu 22.04 LTS** or **Debian 12 (Bookworm)** | **Verified Fact** / **Recommendation** | Official Docker Engine `apt` repositories support both Ubuntu LTS and Debian 12 (`https://docs.docker.com/engine/install/ubuntu/` and `https://docs.docker.com/engine/install/debian/`). Base images use `debian:bookworm-slim` (`node:22-bookworm-slim`, `python:3.12-slim-bookworm`, `postgres:16-bookworm`) and Alpine (`caddy:2.9-alpine`, `nginxinc/nginx-unprivileged:1.27-alpine`, `node:22-alpine`). |
| **Primary CPU Architecture** | **`x86_64` (`amd64`)** | **Recommendation** | Matches workstation (`win32/x64`) ecosystem and prebuilt Python manylinux/Debian wheels for `numpy==2.2.4`, `scipy==1.15.2`, `scikit-learn==1.8.0` ([requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L7-L16)). |
| **Secondary CPU Architecture** | **`arm64` (`aarch64`)** | **Static Assumption** / **Unverified Runtime Behavior** | All 6 base images publish multi-arch `linux/arm64` manifests, and `server/Dockerfile` runs `npx prisma generate` inside the target architecture ([server/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L27)). However, **do not mix `amd64` and `arm64` build/run hosts** without explicit multi-arch verification; [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) does not set custom `binaryTargets`. |

---

## 2. Initial Staging Resource Estimates (NOT Exact Production Sizing)

> [!IMPORTANT]
> **Sizing Disclaimer (**Static Assumption / Recommendation**)**: No container memory/CPU benchmarks have been executed yet (`DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`). The figures below are initial **staging estimates** only—not production capacity guarantees.

| Tier | vCPU | RAM | Disk (SSD / NVMe) | Intended Use & Rationale |
| :--- | :---: | :---: | :---: | :--- |
| **Minimum Staging** | `2 vCPU` | `4 GB` | `40 GB` | Single-host staging smoke tests (`postgres` w/ `shm_size: 128m`, `qeeg_service` Python + `numpy`/`scipy`/`scikit-learn` joblib bundle + `reportlab`, `server` Node 22, `node_red`, `client` Nginx, `proxy` Caddy, plus ~4–6 GB Docker build cache/images). Tight headroom under concurrent qEEG inference + builds. |
| **Comfortable Staging** | `4 vCPU` | `8 GB` | `80 GB` | Recommended staging baseline: allows parallel multi-stage `docker compose build` (`npm ci` + `tsc` + `vite build` + `pip install`) without OOM risk, retains local logical backups/logs, and absorbs bursty qEEG CSV + PDF generation. |
| **Production Sizing** | **Owner Decision** | **Owner Decision** | **Owner Decision** | Requires load profiling (concurrent SSE clients, WS hardware streams, qEEG worker concurrency, DB growth, upload retention, and off-host backup retention). |

---

## 3. Required Host Software & Utilities

| Package / Tool | Purpose | Evidence Tier |
| :--- | :--- | :--- |
| **Docker Engine (`docker-ce`, `docker-ce-cli`, `containerd.io`)** | Container runtime | **Verified Fact** (official Docker docs) |
| **Docker Compose v2 (`docker-compose-plugin`)** | Multi-service orchestration (`docker compose --env-file .env.staging ...`) | **Verified Fact** ([docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L1)) |
| **`docker-buildx-plugin`** | Multi-stage Dockerfile builds (`server`, `client`, `qeeg_service`, `node_red`) | **Verified Fact** (official Docker docs) |
| **`git`, `openssl`, `curl`, `ca-certificates`** | Repo checkout, `openssl rand -hex 32` secret generation, health/HTTPS smoke checks, APT TLS | **Recommendation** |
| **`ufw` or `nftables`** | Host-level inbound firewall restricting exposed ports | **Recommendation** |
| **`tar`, `gzip`, `jq`** | Volume archival (`server_uploads`, `server_state`, `server_verification_docs`) and JSON log/inspect parsing | **Recommendation** |
| **`age` or `gpg`** *(optional, strongly advised)* | Encrypting `pg_dump` and volume archives before off-host transfer | **Recommendation** |

---

## 4. Network & Host Firewall Matrix

- **Verified Fact**: In [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L284-L286), **only** `proxy` declares `ports:` (`${PROXY_HTTP_PORT:-80}:80` and `${PROXY_HTTPS_PORT:-443}:443`). All other services use `expose:` on isolated Docker networks (`proxy_net`, `backend_net internal`, `data_net internal`).
- **Recommendation**: Enforce host firewall rules (`ufw` / `nftables` + cloud security group) matching the table below. Note that Docker manipulates `iptables`/`DOCKER-USER` chains directly for any published `ports:`; never add `ports:` to internal services.

| Port / Protocol | Exposure Policy | Purpose | Notes |
| :--- | :--- | :--- | :--- |
| **`22/tcp` (SSH)** | **Allow (Key-only, ideally IP-restricted)** | Operator administration | Disable password auth & root SSH login (`PermitRootLogin no`, `PasswordAuthentication no`). |
| **`80/tcp` (HTTP)** | **Allow Public** | ACME HTTP-01 challenge & HTTP->HTTPS redirect | Handled by `proxy` (`Caddyfile`). |
| **`443/tcp` (HTTPS / WSS)** | **Allow Public** | SPA, `/api/*`, `/api/realtime/stream`, `/ws/hardware`, `/clinical-workstation*`, `/uploads*` | Mandatory for `pbl4_sid` (`secure: true`) and TLS-encrypted hardware WS. |
| **`5432/tcp` (PostgreSQL)** | **BLOCK Externally** | Internal `data_net` only | Zero host binding; accessed only by `server`. |
| **`4000/tcp` (Express API)** | **BLOCK Externally** | Internal `proxy_net` / `backend_net` only | Reached only via `proxy` or `node_red`. |
| **`8080/tcp` (Client Nginx)** | **BLOCK Externally** | Internal `proxy_net` only | Reached only via `proxy`. |
| **`8001/tcp` (qEEG FastAPI)** | **BLOCK Externally** | Internal `backend_net` only | Reached only via `server`. |
| **`1880/tcp` (Node-RED)** | **BLOCK Externally** | Internal `backend_net` only | Reached only via `server`; admin UI disabled by default (`NODERED_ENABLE_ADMIN=false`). |
