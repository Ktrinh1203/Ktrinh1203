# Phase 5D-DEP-5A — Network Topology & Incompatibility Matrix

**Phase:** `5D-DEP-5A` (Docker & Staging Preflight — Read-Only Audit)  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | `git diff --cached` empty | `statusShortCount = 149`  
**F-001 Guardrail Status:** INTACT ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88))

---

## 1. Target Container Network Topology

The target staging and production architecture places a single reverse proxy (`Caddy` or `Nginx`) on the public edge (`:80` / `:443`). All application and datastore services remain on private Docker bridge networks with **zero host port bindings** for `postgres`, `qeeg_service`, and `node_red`.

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
  subgraph External ["Public Edge Clients"]
    Browser["Browser SPA Client"]
    Hardware["IoT / ESP32 Devices"]
  end

  subgraph EdgeNet ["Docker Network: edge_public"]
    Proxy["Reverse Proxy: Caddy / Nginx (:443 TLS)"]
    ClientStatic["Static SPA Assets (client/dist)"]
  end

  subgraph AppNet ["Docker Network: app_internal (internal: true)"]
    Server["Express API & WS Gateway (server:4000)"]
    Qeeg["qEEG FastAPI ML Service (qeeg:8001)"]
    NodeRed["Node-RED IoT Gateway (nodered:1880)"]
    Postgres[("PostgreSQL 16 (postgres:5432)")]
  end

  Browser -->|"HTTPS :443 (/ , /api/* , SSE)"| Proxy
  Hardware -->|"WSS :443 (/ws/hardware)"| Proxy

  Proxy -->|"Static + try_files -> index.html"| ClientStatic
  Proxy -->|"HTTP /api/* , /uploads/* , /clinical-workstation"| Server
  Proxy -->|"SSE /api/realtime/stream (X-Accel-Buffering: no)"| Server
  Proxy -->|"WS Upgrade /ws/hardware (X-Forwarded-For)"| Server

  Server -->|"TCP :5432 (Prisma)"| Postgres
  Server -->|"HTTP :8001 + X-Qeeg-Internal-Token"| Qeeg
  Server <-->|"HTTP :1880 <-> :4000 + x-nodered-secret"| NodeRed
```

### 1.1 Routing & Protocol Contract

| Route / Path | Ingress Handling | Upstream Target | Required Headers & Buffering Rules | Source Citation |
| :--- | :--- | :--- | :--- | :--- |
| `/*` (non-API/WS) | Static file server + SPA fallback (`try_files ... /index.html`) | `client` dist bundle | Required for React Router `BrowserRouter`; `VITE_API_BASE_URL=/api`, `VITE_BASE_PATH=/` | [main.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/main.tsx#L29), [config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/config.ts#L9-L19) |
| `/api/realtime/stream` | Long-lived SSE proxy pass | `server:4000` | Disable proxy buffering (`X-Accel-Buffering: no`), `Cache-Control: no-cache, no-transform`, extended read timeout (`> 20s` heartbeat) | [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L10-L14), [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L4-L60) |
| `/ws/hardware` | RFC 6455 WebSocket upgrade (`Upgrade`, `Connection`) | `server:4000` | Forward `X-Forwarded-For`, `Host`, `Origin` (if browser); keep Node-RED private | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L543-L581) |
| `/api/*`, `/uploads/*`, `/clinical-workstation` | Standard HTTP reverse proxy | `server:4000` | Forward `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host` (align with `trust proxy = 1`) | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L73), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L117-L126) |
| `:8001`, `:1880`, `:5432` | **Unexposed** (internal Docker network only) | Internal DNS (`qeeg`, `nodered`, `postgres`) | Never publish host ports in staging/prod Compose | [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L27-L28), [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L257) |

---

## 2. All 10 Loopback, DNS, Proxy & Environment Incompatibilities

Every blocker and incompatibility identified during the `DEP-5A` preflight is cataloged below with exact source citations.

| ID | Severity | Incompatibility / Blocker | Observed Citation | Container / Staging Impact & Required Fix |
| :--- | :--- | :--- | :--- | :--- |
| `DEP5A-B1` | **CRITICAL** | Docker & Docker Compose absent on host; WSL1 disabled | Host check (`docker` / `docker compose` `NOT_FOUND`; WSL2 Ubuntu present) | Image builds and Compose runtime tests cannot run on this workstation until Docker Desktop/Engine is installed. |
| `DEP5A-B2` | **CRITICAL** | `F-001` blocks `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production` | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) | Container crashes on boot with `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`. Must use `json` (or `shadow_verify`) with a writable `storage/state` volume while `F-001` remains active. |
| `DEP5A-B3` | **CRITICAL** | Loopback bind defaults (`127.0.0.1`) across `server`, `qeeg_service`, and `node_red` | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29), [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2748), [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L5), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L84) | Sibling containers cannot connect to `127.0.0.1` across Docker bridge namespaces. Override `HOST=0.0.0.0`, `QEEG_BIND_HOST=0.0.0.0`, `NODERED_HOST=0.0.0.0` only inside `internal: true` bridge networks. |
| `DEP5A-B4` | **CRITICAL** | Loopback inter-service URL defaults (`127.0.0.1:4000`, `:8001`, `:1880`) | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L47), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L51), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L67-L72), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1203) | Service-to-service HTTP fails unless Compose injects DNS service URLs (`http://qeeg:8001`, `http://nodered:1880`, `http://server:4000`) and `DATABASE_URL` pointing to `postgres:5432`. |
| `DEP5A-B5` | **HIGH** | Hardcoded relative storage paths & cross-service HTML path (`/clinical-workstation`) | [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7), [json-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L19-L22), [json-community.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L30-L33), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43) | `storage/verification_docs` and `storage/state` resolve relative to CWD and require persistent writable volumes with non-root permissions. `server` container lacks `../../qeeg_service/static/index.html` unless copied during `DEP-5B` build. |
| `DEP5A-B6` | **HIGH** | `NODE_ENV=production` cookie `secure` flag vs. `trust proxy` coupling | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L73), [auth.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L12), [csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L46-L60) | `NODE_ENV=production` sets `secure: true` session cookies (browsers drop cookies over plain HTTP) and `trust proxy = 1`. Conversely, `NODE_ENV=development` disables `trust proxy` (breaking `req.ip` / rate-limit accuracy behind proxy) and allows dev tunnel wildcard origins. Staging must terminate TLS at the reverse proxy. |
| `DEP5A-B7` | **HIGH** | Prisma default `binaryTargets` & Alpine `musl` vs. Debian `glibc` mismatch | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L5-L7) | `node:22-alpine` fails Prisma query engine startup without `openssl` and explicit `binaryTargets`. Use `node:22-slim` + `openssl` for `server/Dockerfile`. |
| `DEP5A-B8` | **HIGH** | Python `3.15.2` / `sklearn 1.9.1` host drift & Windows font path in qEEG PDF export | [requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L1-L16), [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L77) | Container must pin `python:3.12-slim`, `libgomp1`, and `scikit-learn==1.8.0` for `stroke_3class_production_model.joblib`. `C:/Windows/Fonts/arial.ttf` does not exist on Linux, causing PDF export to fall back to `Helvetica` (non-Vietnamese glyph risk). |
| `DEP5A-B9` | **MEDIUM** | WebSocket `Origin` enforcement & `/ws/hardware` proxy routing | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L543-L581), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L944-L947) | Setting `WS_REQUIRE_ORIGIN=true` breaks headless ESP32/hardware clients that omit `Origin`. In `production`, non-Origin hardware clients must supply `x-device-key` or `Authorization: Bearer`. Proxy must route `wss://.../ws/hardware` to Express while keeping Node-RED private. |
| `DEP5A-B10` | **MEDIUM** | Production fail-closed secret checks & Vite build-time env baking | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L96-L115), [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L20-L38), [vite.config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/vite.config.ts#L8), [config.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/config.ts#L13-L19), [LoginPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L8) | Server and Node-RED abort startup in `NODE_ENV=production` if default or empty secrets are present. Client Docker builds must bake `VITE_BASE_PATH=/`, `VITE_API_BASE_URL=/api`, and omit `VITE_STATIC_HOST`. |
