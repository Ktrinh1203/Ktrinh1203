# Phase 5D-DEP-0 Target Network Architecture, Routing & Trust Boundaries

> **Phase:** `5D-DEP-0` (Deployment Infrastructure Design — Part 1 of 2, Document 3 of 3, **DESIGN ONLY**)  
> **Skills Applied:** `🛠️ [Sử dụng Kỹ năng: architecture-designer, evidence-based-knowledge]`  
> **Baseline Reference:** [PHASE5D_E3_SECURITY_AND_PRIVACY_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_SECURITY_AND_PRIVACY_AUDIT.md), [PHASE5D_E3_DATABASE_AND_STORAGE_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_DATABASE_AND_STORAGE_AUDIT.md), [PHASE5D_E3_FRONTEND_DEPLOYMENT_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FRONTEND_DEPLOYMENT_AUDIT.md)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(infrastructure decision only — does NOT authorize deployment, DNS changes, hosting purchases, PG cutover, migration, or `DEP-1` execution before explicit user sign-off + safe `main` sync!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

This specification defines the target **Model 3 (Hybrid)** production network topology, same-origin routing table, trust zones, and service-to-service authentication matrix required to close critical boundary blockers **`E3-002` (Node-RED RCE)**, **`E3-003` (FastAPI qEEG unauthenticated `0.0.0.0:8001`)**, **`E3-004` (hardcoded `:4000`/`:1880` URLs)**, **`E3-010` (unencrypted PG/artifacts/backups)**, and **`E3-013` (`/ws/hardware` `Origin` & `?key=` exposure)**.

**Core Architectural Invariants:**
1. **Strict Same-Origin Full App (`https://app.<domain>`):** The React SPA (`client/dist/`), Express REST API (`/api/*`), SSE stream (`/api/realtime/stream`), and hardware WebSocket (`/ws/hardware`) share a single HTTPS/WSS origin on port `443` — eliminating cross-origin cookie/CSRF failures and removing all hardcoded `:4000` and `:1880` browser references.
2. **Zero Public Exposure for Internal & Management Planes:** PostgreSQL 16 (`:5432`), FastAPI qEEG (`:8001`), and Node-RED (`:1880`) have **`0` public ingress ports**.
3. **Private Encrypted Data & Backup Planes:** `EegRawArtifact`, `verification_docs`, and off-host PG WAL/base backups reside strictly in private S3-compatible buckets (`Cloudflare R2` / `Backblaze B2`, `0` public ACLs, `AES-256-GCM` encryption).

---

## 2. Trust-Zone & Network Boundary Diagram

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    subgraph PublicZone["Zone 0: Public Internet (Untrusted)"]
        Visitor["Public Visitors"]
        Clinician["Patients and Clinicians"]
        ESP32["ESP32 and Holter Devices"]
    end

    subgraph ShowcaseZone["Zone 1: Static Showcase (Zero PHI)"]
        GHPages["GitHub Pages (VITE_STATIC_HOST=true)"]
    end

    subgraph EdgeZone["Zone 2: Edge and Reverse Proxy (TLS 443)"]
        CFEdge["Cloudflare DNS and WAF"]
        Proxy["Caddy or Nginx TLS Proxy (:443)"]
    end

    subgraph AppZone["Zone 3: App Plane (edge-net)"]
        SPA["React SPA Bundle (client/dist/)"]
        Express["Express 5 API + WS + SSE (:4000 Internal)"]
    end

    subgraph InternalZone["Zone 4: Private Compute and Data (internal-net / db-net, 0 Public Ports)"]
        QeegPy["FastAPI qEEG (http://qeeg:8001)"]
        PG16[("PostgreSQL 16 (:5432 TLS + SCRAM)")]
    end

    subgraph MgmtZone["Zone 5: Management Plane (mgmt-net / WireGuard VPN Only)"]
        Ops["Ops Engineer (WireGuard or CF Access)"]
        NodeRED["Node-RED Gateway (127.0.0.1:1880)"]
    end

    subgraph CloudStorageZone["Zone 6: Private Object Storage (0 Public ACL)"]
        AppBucket["R2 or B2 App Bucket (Artifacts and Docs)"]
        BackupBucket["Backblaze B2 Backup Bucket (PG WAL and Base)"]
    end

    Visitor -->|"HTTPS /Ktrinh1203/"| GHPages
    GHPages -->|"Launch App CTA"| CFEdge
    Clinician -->|"HTTPS app.domain"| CFEdge
    ESP32 -->|"WSS /ws/hardware + Header Key"| CFEdge
    CFEdge -->|"TLS 443"| Proxy
    Proxy -->|"Static / + SPA Fallback"| SPA
    Proxy -->|"/api/* , /api/realtime/stream , /ws/hardware"| Express
    Express -->|"X-Internal-Token (:8001)"| QeegPy
    Express -->|"TLS verify-full + SCRAM-SHA-256"| PG16
    Express -->|"Scoped IAM + AES-256-GCM"| AppBucket
    PG16 -->|"Encrypted WAL + pg_basebackup"| BackupBucket
    Ops -->|"WireGuard VPN + adminAuth"| NodeRED
    NodeRED -->|"TLS + X-NodeRed-Secret (/api/devices/ingest)"| Proxy
```

---

## 3. Logical Domain, Routing & Port Exposure Table

| Surface / Service | Domain / Endpoint | Ingress Exposure | Upstream Target & Network | Required Proxy / Security Behavior | Related Audit Finding(s) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Landing Showcase** | `https://ktrinh1203.github.io/Ktrinh1203/` *(or `www.<domain>` CNAME)* | Public HTTPS (`443`) | GitHub Pages CDN (`client/dist/` built with `VITE_STATIC_HOST=true`, `VITE_BASE_PATH=/Ktrinh1203/`) | `404.html` SPA fallback in CI; zero backend/PG/PHI connectivity; CTA links to `https://app.<domain>` | `E3-004`, `E3-022` |
| **Full App SPA** | `https://app.<domain>/*` | Public HTTPS (`443` via Cloudflare + Proxy) | Static `client/dist/` (`VITE_BASE_PATH=/`, `VITE_STATIC_HOST=false`) served by `Caddy`/`Nginx` on `edge-net` | Serve `/index.html` on deep links (`try_files`); inject `HSTS`, `X-Content-Type-Options: nosniff`; **zero hardcoded `:4000` or `:1880`** | `E3-004`, `E3-005`, `E3-022` |
| **Express REST API** | `https://app.<domain>/api/*` *(excl. SSE)* | Public HTTPS (`443` via Proxy) | `http://express:4000` on `edge-net` (container port `4000` **not** published to `0.0.0.0`) | `trust proxy = 1`; forward `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host` (`isAllowedOrigin` allowlist); `writeLimiter` + `CORS_ORIGINS` | `E3-006`, `E3-014`, `E3-015`, `E3-023` |
| **Realtime SSE Stream** | `https://app.<domain>/api/realtime/stream` | Public HTTPS (`443` via Proxy, auth-gated) | `http://express:4000/api/realtime/stream` (`edge-net`) | [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30): `requireAuth`, `20s` heartbeat, `X-Accel-Buffering: no`; Proxy MUST disable response buffering (`flush_interval -1` / `proxy_buffering off`) & set read timeout `> 60s` (`300s`) | `E3-006`, `E3-015` |
| **Hardware WebSocket** | `wss://app.<domain>/ws/hardware` | Public WSS (`443` via Proxy, auth-gated) | `http://express:4000/ws/hardware` (`edge-net`) | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L199-L257): RFC 6455 `Upgrade` + `Connection: Upgrade`; enforce `Origin` validation for browser clients; single sticky Express instance; remove `:4000` & `?key=` query strings | `E3-004`, `E3-013`, `E3-020` |
| **Public Social Media** | `https://app.<domain>/uploads/*` | Public HTTPS (`443` via Proxy) | Express `/uploads` or public CDN prefix (`edge-net`) | Scoped **strictly** to non-sensitive social avatars/covers/posts; clinician `verification_docs` and `EegRawArtifact` MUST **never** be placed under `/uploads` | `E3-010`, `E3-017` |
| **Internal FastAPI qEEG** | `http://qeeg:8001/api/qeeg/*` | **`0` Public Ports** (`internal-net` Docker bridge `internal: true` only) | `qeeg_service` (`Uvicorn` pinned Python `3.11`/`3.12`) | Remove `allow_origins=["*"]` + `allow_credentials=True`; enforce `X-Internal-Token` on all endpoints; cap uploads (`<= 10 MB`) & `csvText` (`<= 1.8 MB`); `15s` Express timeout + TS DSP fallback | `E3-003`, `E3-007` |
| **Node-RED IoT Gateway** | `http://127.0.0.1:1880` / `mgmt-net` | **`0` Public Ports** (WireGuard VPN / Cloudflare Zero Trust Access only) | `node_red` container (`uiHost: 127.0.0.1` or VPN IP) | Set `httpAdminRoot: false` in prod (or `adminAuth` over VPN + TLS); enforce `httpNodeAuth` on `POST /device/command`; strip all fallback secrets from [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) & [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js); outbound push to `/api/devices/ingest` | `E3-002`, `E3-021` |
| **Private PostgreSQL 16** | `postgres://pg16:5432` *(or DO VPC private hostname)* | **`0` Public Ports** (`db-net` internal Docker bridge or `SGP1` private VPC) | `pg16` container or DigitalOcean Managed PG 16 | Enforce `ssl = on`, `pg_hba.conf` `hostssl`, `scram-sha-256`, `timezone = 'UTC'`, `wal_level = replica`, `archive_mode = on`; block external `:5432` at UFW & cloud firewall | `E3-008`, `E3-009`, `E3-010`, `E3-018` |
| **Private Object Storage** | `https://<r2-or-b2-endpoint>/<bucket>` | **`0` Public Bucket ACL** (`Block All Public Access`) | Cloudflare R2 or Backblaze B2 (`S3` API over TLS `1.3`) | `EegRawArtifact` & `verification_docs` encrypted (`AES-256-GCM` envelope + SSE); Express issues short-lived (`<= 60–300s`) pre-signed URLs **only** after DB ownership + active `EegConsentGrant` verification; separate `backups/` lifecycle bucket/key | `E3-009`, `E3-010`, `E3-011`, `E3-019` |

---

## 4. Service-to-Service Authentication & Trust Matrix

| # | Communication Edge | Protocol & Network Path | Authentication & Authorization Mechanism | Replay / Secret / Leak Controls |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Browser ↔ Reverse Proxy / Express** | `HTTPS` (`TLS 1.3`) + `WSS` on `https://app.<domain>` (`Public -> edge-net`) | DB-backed `pbl4_sid` cookie (`SHA-256` token hash, `HttpOnly`, `Secure`, `SameSite=Lax`, host-only) + `X-CSRF-Token` (`timingSafeEqual` on non-GET) + RBAC/ABAC (`ACTIVE`, `RequireVerifiedProfessional`, `RequireAdmin`) + `isAllowedOrigin` on API & `/ws/hardware` | `Origin` + `X-Forwarded-Host` validation ([csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts)); `helmet`; strict non-eval prod CSP (`E3-013`); `401` clears session hint |
| **2** | **Express ↔ PostgreSQL 16** | `PostgreSQL Wire` over `TLS` (`sslmode=verify-full` / `require`) on `db-net` / private VPC | `scram-sha-256` password auth; least-privilege `neurolink_app` runtime role (no superuser DDL in runtime); separate `neurolink_migrator` role for `DEP-5` migrations | `hostssl` enforced in `pg_hba.conf`; non-TLS connections fail closed; `DATABASE_URL` credentials stored in `.env`/secret manager (`0` VCS check-in); `EegAccessAuditLog` & `VerificationAuditLog` immutable triggers |
| **3** | **Express ↔ FastAPI qEEG** | `HTTP/1.1` on isolated `internal-net` (`http://qeeg:8001`, `internal: true`) | Mandatory **`X-Internal-Token`** header (`timingSafeEqual` comparison inside FastAPI dependency across all `/api/qeeg/*` & `/api/*` analysis/upload endpoints) | `:8001` unreachable from host/public NICs; wildcard CORS removed (`E3-003`); `15s` timeout + semaphore (`MAX_CONCURRENT_QEEG_JOBS = 4`) + `60s` circuit breaker (`E3-023`) |
| **4** | **Node-RED ↔ Express** | **Admin:** WireGuard VPN / Cloudflare Access -> `127.0.0.1:1880`; **Ingest:** `HTTPS` -> `/api/devices/ingest` | **Inbound Admin:** WireGuard peer key / CF Access SSO + Node-RED `adminAuth` (`bcrypt`, or `httpAdminRoot: false` in prod) + `httpNodeAuth`; **Outbound to Express:** **`X-NodeRed-Secret`** (`timingSafeStringEqual` against `NODERED_INGEST_SECRET`) + optional mTLS | `flows.json` & `settings.js` stripped of all hardcoded fallback secrets (`E3-002`); `ingestLimiter` applied before CSRF in [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L121); `/device/command` disabled or secret-authenticated |
| **5** | **ESP32 ↔ WSS Gateway** | `WSS` (`TLS 1.3` Upgrade) -> `wss://app.<domain>/ws/hardware` (`Public -> Proxy -> Express`) | **`deviceCode`** (`X-Device-Code` header or non-secret query param) + **`apiKey`** in **`X-Device-Key` header** verified via `SHA-256(apiKey)` + `timingSafeHexEqual` against `HardwareDevice.apiKeyHash` | **NO `?key=` query string in production!** ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L53-L58) also redacts sensitive query keys; `hardware.ws.ts:227,244` rejects unauth upgrades in prod; `wifiSetCommand` updated in `DEP-1` to omit `:4000` & `?key=`) |
| **6** | **Express ↔ R2 / B2 (App Bucket)** | `HTTPS` (`TLS 1.3` S3 REST API) -> `Cloudflare R2` or `Backblaze B2` | Scoped S3 API token / IAM key restricted to `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on `artifacts/` and `verification_docs/` prefixes (no bucket-policy/admin permissions) | Bucket ACL `private` (`0` anonymous reads); client-side `AES-256-GCM` envelope encryption (`kmsKeyVersion` + `sha256Checksum` in `EegRawArtifact`); pre-signed download URLs (`TTL <= 300s`) minted **only** after DB `EegAccessService` consent check |
| **7** | **Backup Job ↔ Backblaze B2** | `HTTPS` (`TLS 1.3` S3 API) from `pg-backup` / `WAL-G` cron container | Dedicated **write-once / append-only** B2 Application Key restricted to `backups/pg-wal/` & `backups/pg-base/` with **Object Lock / Retention Lifecycle** (`30d` daily + `7d` WAL window); **no delete permission** for runtime app keys | Backups encrypted before upload (`age` / `GPG` / `AES-256-GCM` with offline/separate decryption key) + SHA-256 manifest verification (`E3-009`); compromises on app VPS cannot erase immutable off-host backup history |

---

## 5. Host & Firewall Segmentation Blueprint (Model 3 VPS Profile)

| Layer | Configuration Rule (`DESIGN ONLY — NOT EXECUTED`) | Purpose / Risk Mitigated |
| :--- | :--- | :--- |
| **Cloud Firewall + Host `UFW`** | Allow inbound TCP **`443`** (HTTPS/WSS), TCP **`22`** (SSH key-only, restricted source/WireGuard), UDP **`51820`** (WireGuard VPN). **Deny all** other inbound ports (`80` redirect only if ACME HTTP-01 used; `4000`, `8001`, `5432`, `1880` **strictly blocked**). | Blocks external scanning/exploitation of Express, FastAPI, PG, and Node-RED (`E3-002`, `E3-003`, `E3-010`) |
| **Docker Network Segmentation** | 1) `edge-net`: `proxy` + `express`; 2) `internal-net` (`internal: true`): `express` + `qeeg_service`; 3) `db-net` (`internal: true`): `express` + `pg16` + `pg-backup`; 4) `mgmt-net`: `node_red` bound to `127.0.0.1`/WireGuard interface only. | Prevents lateral movement from public proxy or `qeeg_service` to DB/Node-RED even if a container is compromised |
| **Reverse Proxy (`Caddy` / `Nginx`)** | Terminates TLS `1.3`; sets `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host`; routes `/api/realtime/stream` with buffering disabled + `300s` idle timeout; upgrades `/ws/hardware`; serves `client/dist/` SPA with `/index.html` fallback. | Solves same-origin cookies/CSRF, SSE buffering stalls, WS `:4000` hardcode, and SPA deep-link `404` (`E3-004`, `E3-006`, `E3-022`) |
| **Host Hardening** | Dedicated non-root service UIDs in containers (`read_only` root FS where compatible, `cap_drop: ALL`), `unattended-upgrades`, log rotation (`json-file` max-size), and external uptime + `/api/health` (`503` on PG failure) alerting. | Prevents root container escape, disk exhaustion from logs, and silent DB outage (`E3-014`) |

---

## 6. Readiness Restrictions & Sign-Off Boundary

1. **Design-Only Artifact:** Zero Dockerfiles, Compose files, Caddy/Nginx configs, firewall rules, DNS records, or code edits were created or applied during `DEP-0`.
2. **Hard Prerequisites Before `DEP-1`–`DEP-6`:**
   - User sign-off on `DEC-HOST-01`..`DEC-HOST-05` ([PHASE5D_E3_FINAL_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_E3_FINAL_REPORT.md#L124-L133)).
   - Safe `--ff-only` sync of `main` to `origin/main` (`9ae97f7`) per [PHASE5D_DEP0_GIT_SYNC_READINESS.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_DEP0_GIT_SYNC_READINESS.md).
3. **Final Gate Decision:** **`READY WITH RESTRICTIONS`** — target network boundaries and authentication controls are fully specified for `DEP-1`–`DEP-4` implementation once approved.
