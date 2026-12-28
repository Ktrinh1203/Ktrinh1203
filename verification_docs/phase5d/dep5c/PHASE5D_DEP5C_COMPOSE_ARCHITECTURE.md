# NeuroLink V1.1 — Phase 5D-DEP-5C Compose Architecture

**Document ID**: `PHASE5D-DEP5C-COMPOSE-ARCH`  
**Phase**: `5D-DEP-5C` (Docker Compose Staging Topology & Service Orchestration)  
**Primary Artifacts**: [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml), [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example)  
**Repository HEAD**: `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`  
**Status**: Static Definition Complete · Runtime Build/Execution Pending Docker-Enabled Host

---

## 1. Service Architecture & Dependency DAG

The staging Compose stack (`name: neurolink-staging`, [docker-compose.yml#L1](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L1)) defines **5 internal services** using the modern Docker Compose Specification without an obsolete `version:` key. No host ports are published (`PORT_BINDINGS=0`); external browser ingress is deferred to a future TLS reverse proxy phase sitting on `proxy_net`.

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f9fafb',
    'tertiaryColor': '#ffffff',
    'mainBkg': '#ffffff',
    'nodeTextColor': '#000000',
    'clusterBkg': '#f8fafc',
    'clusterBorder': '#94a3b8',
    'textColor': '#000000',
    'edgeLabelBackground': '#ffffff'
  },
  'flowchart': {
    'curve': 'basis',
    'nodeSpacing': 50,
    'rankSpacing': 60
  }
}}%%
flowchart LR
  subgraph Tier1["Tier 1 — Core Data & Inference Foundations"]
    PG["postgres:16-bookworm<br/>TCP 5432 · data_net"]
    QEEG["qeeg_service (FastAPI)<br/>TCP 8001 · backend_net"]
    CLIENT["client (nginx-unprivileged)<br/>TCP 8080 · proxy_net"]
  end

  subgraph Tier2["Tier 2 — API Control Plane"]
    SERVER["server (Node 22 Express + WS)<br/>TCP 4000 · proxy_net + backend_net + data_net"]
  end

  subgraph Tier3["Tier 3 — IoT Visual Gateway"]
    NR["node_red (Node-RED v5)<br/>TCP 1880 · backend_net"]
  end

  PG -->|"condition: service_healthy<br/>(pg_isready)"| SERVER
  QEEG -->|"condition: service_healthy<br/>(/api/health)"| SERVER
  SERVER -->|"condition: service_healthy<br/>(/api/health/ready)"| NR
  CLIENT -.->|"Decoupled static SPA<br/>(no depends_on)"| SERVER
```

**Topological Sort Verification** (`CYCLES=0`): `postgres`, `qeeg_service`, `client` (no dependencies) -> `server` (`depends_on: postgres, qeeg_service`) -> `node_red` (`depends_on: server`).

---

## 2. Complete 5-Service Specification Matrix

| Service | Image / Build Context | Expose (Internal) | Restart Policy | `depends_on` (`condition`) | Healthcheck Endpoint & Mechanism | Non-Root User | `read_only` & `tmpfs` | Logging |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`postgres`** | `postgres:16-bookworm` (official image; no `build:`) | `5432` | `unless-stopped` | None | `pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"` (`10s` interval, `5s` timeout, `5` retries, `15s` start_period) | Drops to `postgres` via official entrypoint | `read_only: false`; `shm_size: 128m`; `postgres_data` volume | `json-file` (`10m` x `3`) |
| **`qeeg_service`** | `neurolink-staging-qeeg:local` (`./qeeg_service` / [qeeg_service/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile)) | `8001` | `unless-stopped` | None | `GET http://127.0.0.1:8001/api/health` via `python -c urllib.request` (`30s` / `5s` / `3` / `20s`) | `qeeg` ([qeeg_service/Dockerfile#L33](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L33)) | `read_only: true`; `tmpfs: [/tmp]` | `json-file` (`10m` x `3`) |
| **`server`** | `neurolink-staging-server:local` (`.` / [server/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile)) | `4000` | `unless-stopped` | `postgres` (`service_healthy`), `qeeg_service` (`service_healthy`) | `GET http://127.0.0.1:4000/api/health/ready` via `node -e fetch(...)` (`30s` / `5s` / `3` / `30s`) | `node` ([server/Dockerfile#L58](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L58)) | `read_only: true`; `tmpfs: [/tmp]` + 3 named volumes | `json-file` (`10m` x `3`) |
| **`node_red`** | `neurolink-staging-node-red:local` (`./node_red` / [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile)) | `1880` | `unless-stopped` | `server` (`service_healthy`) | `GET http://127.0.0.1:1880/gateway/status` via `node -e fetch` reading `process.env.NODERED_INGEST_SECRET` (`30s` / `5s` / `3` / `15s`) | `nodered` ([node_red/Dockerfile#L25](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L25)) | `read_only: false`; `tmpfs: [/tmp]` | `json-file` (`10m` x `3`) |
| **`client`** | `neurolink-staging-client:local` (`.` / [client/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile)) | `8080` | `unless-stopped` | None (decoupled) | `wget -qO- http://127.0.0.1:8080/healthz` (`30s` / `5s` / `3` / `10s`) | `101` ([client/Dockerfile#L27](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L27)) | `read_only: true`; `tmpfs: [/tmp, /var/cache/nginx, /var/run]` | `json-file` (`10m` x `3`) |

---

## 3. Startup Order & Healthcheck Architecture Rationale

### 3.1 Acyclic Dependency Enforcement
- **No Circular Dependencies**: `server` depends on `postgres` and `qeeg_service` (`condition: service_healthy`, [docker-compose.yml#L108-L112](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L108-L112)). `node_red` depends on `server` (`condition: service_healthy`, [docker-compose.yml#L187-L189](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L187-L189)). Neither `postgres` nor `qeeg_service` depends on `server`.
- **Decoupled `client` Service**: `client` intentionally omits `depends_on: server` ([docker-compose.yml#L251](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L251)) so static frontend assets and maintenance views remain servable even when backend API or database dependencies restart.

### 3.2 Healthcheck Probe Distinctions
1. **`postgres` (`pg_isready`)**: Uses `$$` escaping (`"$${POSTGRES_USER}"`, `"$${POSTGRES_DB}"`, [docker-compose.yml#L51](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L51)) so Compose passes literal `$POSTGRES_USER` and `$POSTGRES_DB` into the container shell rather than interpolating them early on the host.
2. **`server` (`/api/health/ready` vs Dockerfile `/api/health/live`)**:
   - [server/Dockerfile#L61-L62](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L61-L62) probes `/api/health/live` ([server/src/app.ts#L133-L135](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L135)) for standalone process liveness without DB checks.
   - [docker-compose.yml#L165-L174](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L165-L174) overrides the probe to `/api/health/ready` ([server/src/app.ts#L137-L150](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L137-L150)), which executes `probeDatabaseReady(2000)`. This guarantees `node_red` does not start ingesting hardware epochs until Express has verified PostgreSQL connectivity.
3. **`qeeg_service` (`/api/health`)**: [qeeg_service/app.py#L2649-L2652](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2649-L2652) provides minimal unauthenticated liveness (`{"status": "ok"}`) without disclosing internal model state. By contrast, `/api/qeeg/health` ([qeeg_service/app.py#L2480-L2491](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2480-L2491)) enforces `X-Qeeg-Internal-Token` ([qeeg_service/app.py#L246-L257](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L257)) and is reserved for authenticated `server -> qeeg_service` diagnostics.
4. **`node_red` (`/gateway/status` via `node -e`)**: [node_red/flows.json#L233-L234](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L233-L234) and [node_red/settings.js#L125-L146](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L125-L146) require the `x-nodered-secret` header on all HTTP gateway endpoints. Both [node_red/Dockerfile#L30-L31](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L30-L31) and [docker-compose.yml#L227-L233](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L227-L233) run an inline `node -e` `fetch()` reading `process.env.NODERED_INGEST_SECRET` directly from process environment memory—preventing secret leakage via `ps`/`/proc/<pid>/cmdline` argv inspection—and validate `d && d.status === 'online'`.
5. **`client` (`/healthz`)**: [client/nginx.default.conf#L12-L16](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L12-L16) serves static `200 "ok\n"` on port `8080` ([client/nginx.default.conf#L2](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L2)).

---

## 4. Service-Specific Architectural Decisions

### 4.1 Node-RED qEEG Routing (`NEUROLINK_QEEG_URL=http://server:4000`) & Host Override
- **Routing via Express (`server:4000`)**: [node_red/flows.json#L464](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L464) constructs `qeegUrl + "/api/qeeg/analyze-csv"` and sends `headers: { "x-nodered-secret": secret }` (NOT `X-Qeeg-Internal-Token`). Because `qeeg_service` rejects requests lacking `X-Qeeg-Internal-Token`, `node_red` MUST route qEEG epoch analysis through Express (`NEUROLINK_QEEG_URL: "http://server:4000"`, [docker-compose.yml#L198](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L198)), which validates `x-nodered-secret` and proxies to `http://qeeg_service:8001` with `X-Qeeg-Internal-Token`.
- **Loopback Override**: [node_red/Dockerfile#L5](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L5) defaults `NODERED_HOST=127.0.0.1` for standalone safety. [docker-compose.yml#L193](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L193) explicitly overrides `NODERED_HOST: "0.0.0.0"` so `server` can reach `http://node_red:1880` across the isolated `backend_net` bridge.

### 4.2 Benign `VITE_STATIC_HOST` Build-Arg Note (`client/Dockerfile`)
- [docker-compose.yml#L248](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L248) passes build arg `VITE_STATIC_HOST: ""` to `client`.
- In [client/Dockerfile#L13-L19](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L13-L19), `VITE_BASE_PATH` and `VITE_API_BASE_URL` are declared with `ARG`, whereas `VITE_STATIC_HOST=""` is hard-set via `ENV`. Docker BuildKit treats an unmatched `build.args` entry (`VITE_STATIC_HOST` without a matching `ARG`) as a benign unused build-arg warning; runtime build output remains locked to `VITE_STATIC_HOST=""` (static-demo mode disabled).

### 4.3 PostgreSQL Image Choice & Migration Discipline
- **`postgres:16-bookworm`**: Selected for glibc locale compatibility (`POSTGRES_INITDB_ARGS: "--encoding=UTF8 --locale=C"`, [docker-compose.yml#L29](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L29)), matching Prisma's Debian/glibc expectations better than musl-based Alpine variants.
- **Zero Auto-Migration / Zero InitDB SQL**: Neither `server` ([server/Dockerfile#L42](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L42), [server/Dockerfile#L64](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L64)) nor `postgres` ([docker-compose.yml#L34-L35](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L34-L35)) automatically runs `prisma migrate deploy` or mounts `/docker-entrypoint-initdb.d` seed dumps. Schema migrations are executed as explicit manual operator jobs.

### 4.4 Deferred Reverse Proxy (`Caddyfile` Absent)
- Per Phase 5D-DEP-5C scope, **zero** reverse proxy service and **zero** `Caddyfile` exist in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) or the repository root (`caddyfile_absent: true`). Ingress routing, HTTP/2, WebSocket `/ws/hardware` upgrade, SSE `/api/realtime/stream` buffering disablement, and TLS termination are deferred to a later phase.
