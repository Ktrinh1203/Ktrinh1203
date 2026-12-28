# NeuroLink V1.1 — Phase 5D-DEP-5D Reverse-Proxy Architecture & Routing Matrix

**Document ID**: `PHASE5D-DEP5D-PROXY-ARCHITECTURE`  
**Phase**: `5D-DEP-5D` (Reverse Proxy, TLS Termination & Edge Security Hardening)  
**Primary Artifacts**: [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile) (`198` lines), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) (`329` lines)

---

## 1. Reverse-Proxy Selection: Caddy v2 vs Nginx

Phase 5D-DEP-5D selects **Caddy v2** (`caddy:2.9-alpine`) over Nginx for the staging edge reverse proxy (`proxy` service in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L276-L311)). Both [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L8-L10) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L18-L20) already anticipated Caddy-based TLS termination.

| Evaluation Criterion | Caddy v2 (`caddy:2.9-alpine`) | Nginx (`nginx:alpine`) | Architectural Verdict |
| :--- | :--- | :--- | :--- |
| **TLS & Certificate Lifecycle** | Built-in automatic ACME TLS for public domains (`{$STAGING_SITE_ADDRESS}`) and automatic local CA / `tls internal` for `localhost` and private staging hosts ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L4-L15)). | Requires an external Certbot/ACME sidecar, shared challenge volume, reload cron, and bootstrap self-signed cert scripts before Nginx can start on `:443`. | **Caddy wins** (zero external cert sidecar; immediate HTTPS for `pbl4_sid` `secure: true`). |
| **SSE Unbuffered Streaming** | Single directive `flush_interval -1` plus transport `read_timeout 0` / `write_timeout 0` on `/api/realtime/stream` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L100-L112)). | Requires explicit `proxy_buffering off`, `proxy_cache off`, `chunked_transfer_encoding`, and manual `proxy_read_timeout` tuning. | **Caddy wins** (clean per-route unbuffered SSE). |
| **WebSocket Upgrade (`/ws/hardware`)** | Native RFC 6455 `Upgrade`/`Connection` tunneling and automatic forwarding of `Origin`, `Cookie`, `Sec-Fetch-Site`, `x-device-code`, `x-device-key`, and `Authorization` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L118-L130)). | Requires manual `$http_upgrade` / `$connection_upgrade` map blocks and explicit `proxy_http_version 1.1` per location. | **Caddy wins** (zero custom upgrade boilerplate). |
| **Large Multipart Body Limits** | Explicit per-route `request_body { max_size 35MB }` on `/api/*` and `1MB` on SPA routes ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L136-L139), [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L184-L186)). | Default `client_max_body_size` is `1m`; if left unset, `3 x 10MB` verification uploads and `4 x 5MB` post uploads fail with `413` before reaching Express. | **Caddy wins** (avoids Nginx `1m` default trap). |
| **Route-Scoped Security Headers & CSP** | Declarative `handle` blocks scope the SPA CSP strictly to the catch-all SPA fallback ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L182-L183)) without clobbering Express headers on `/clinical-workstation` or `/api/*/documents/*`. | Nginx `add_header` inheritance traps silently drop parent headers if a child `location` sets any header, or overwrite upstream CSPs if applied at `server` scope. | **Caddy wins** (clean isolation of Express CSPs). |

---

## 2. Staging Reverse-Proxy & Network Topology

Only the `proxy` container publishes host ports (`80` and `443`) and connects solely to `proxy_net`. Application services (`qeeg_service`, `node_red`, `postgres`) remain unreachable from the host and from `proxy` on `internal: true` bridges (`backend_net`, `data_net`).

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
  CLIENT["Staging Client (Browser / ESP32 / Bridge)"] -->|":80 / :443 HTTPS & WSS"| PROXY["proxy (Caddy 2.9 Alpine) - proxy_net"]
  PROXY -->|"SPA fallback (1MB cap)"| SPA["client:8080 (Nginx Static SPA) - proxy_net"]
  PROXY -->|"/api/*, /api/realtime/stream, /ws/hardware, /clinical-workstation*, /uploads*"| API["server:4000 (Express API & WS) - proxy_net, backend_net, data_net"]
  API -->|"X-Qeeg-Internal-Token"| QEEG["qeeg_service:8001 (FastAPI) - backend_net (internal)"]
  API -->|"x-nodered-secret"| NR["node_red:1880 (IoT Gateway) - backend_net (internal)"]
  NR -->|"internal ingest :4000"| API
  API -->|"Prisma TCP :5432"| PG["postgres:5432 (PostgreSQL 16) - data_net (internal)"]
```

---

## 3. Complete Edge Routing Matrix (`Caddyfile`)

Inside the primary site block `{$STAGING_SITE_ADDRESS:localhost}` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L48-L198)), Caddy `handle` directives are mutually exclusive and evaluated in **longest/most-specific path precedence** before falling through to the catch-all SPA handler. All proxied routes inject `X-Forwarded-For {remote_host}` and `X-Real-IP {remote_host}`.

| Order | Site / `handle` Matcher | Upstream / Action | Body Cap | Streaming / Transport Behavior | Rationale & Source Citation |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **0** | `http://:2020` (`bind 127.0.0.1`) | `/healthz` -> `200 "ok"`, else `404` | Default | Loopback-only HTTP | Dedicated Docker healthcheck endpoint bypassing auto-HTTPS ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L38-L46), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L305-L310)). |
| **1** | `handle /api/devices/ingest*` | `respond "Forbidden" 403` | N/A | Blocked at edge | Blocks external public reachability to Node-RED/gateway ingest routes ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L129)); internal `node_red` reaches `http://server:4000` over `backend_net` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L94-L96)). |
| **2** | `handle /api/realtime/stream` | `reverse_proxy server:4000` | N/A (GET) | `flush_interval -1`, `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 0`, `write_timeout 0` | Unbuffered long-lived SSE stream with Express `20s` heartbeat ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L100-L112), [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30)). |
| **3** | `handle /ws/hardware` | `reverse_proxy server:4000` | Frame `256 KiB` in Express | `flush_interval -1`, `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 0`, `write_timeout 0` | Native RFC 6455 WS upgrade preserving device auth headers without query-token rewriting ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L118-L130), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L896-L926)). |
| **4** | `handle /api/*` | `reverse_proxy server:4000` | `35MB` | `dial_timeout 10s`, `response_header_timeout 60s`, `read_timeout 90s`, `write_timeout 90s` | Covers REST API, `/api/health*`, `/api/payments/webhook`, `/api/verifications/*/documents/*` (`3 x 10MB`), and `/api/posts` (`4 x 5MB`) ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L136-L150)). |
| **5** | `handle /clinical-workstation*` | `reverse_proxy server:4000` | Global `read_body 60s` | `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 60s`, `write_timeout 60s` | Serves Express `qeeg_service/static/index.html` while preserving Express `buildWorkstationCsp` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L153-L164), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L119-L126)). |
| **6** | `handle /uploads*` | `reverse_proxy server:4000` | Global `read_body 60s` | `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 60s`, `write_timeout 60s` | Serves Express `express.static` uploaded media under `staticLimiter` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L167-L178), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L117)). |
| **7** | `handle` (SPA catch-all `*`) | `reverse_proxy client:8080` | `1MB` | `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 30s`, `write_timeout 30s` | Serves Vite React SPA + Nginx assets with SPA-scoped CSP ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L182-L197), [nginx.default.conf](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L1-L29)). |

> [!NOTE]
> **Defense-in-Depth Note on `/api/devices/gateway/verify-auth`**: In [devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L152-L159), `POST /api/devices/gateway/verify-auth` is mounted on `devicesRouter` (`/api/devices`), which requires `requireNodeRedSecret` (`x-nodered-secret` verified with `timingSafeEqual`). Because `node_red` calls Express directly over `backend_net`, external callers without `NODERED_INGEST_SECRET` already receive `401 Unauthorized`; an optional future `handle /api/devices/gateway/* { respond "Forbidden" 403 }` block can be added before `/api/*` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile) if strict edge blocking is also desired for gateway helper routes.

---

## 4. Public Port Exposure & Network Isolation Audit

| Service | Host `ports:` | Container `expose:` | Attached Networks | Public Reachability |
| :--- | :--- | :--- | :--- | :--- |
| **`proxy`** | `${PROXY_HTTP_PORT:-80}:80`, `${PROXY_HTTPS_PORT:-443}:443` | None | `proxy_net` | **Public Edge Only** (HTTP->HTTPS redirect & TLS `:443`). |
| **`client`** | **None** | `8080` | `proxy_net` | Internal to `proxy_net` only. |
| **`server`** | **None** | `4000` | `proxy_net`, `backend_net`, `data_net` | Internal to `proxy_net` / `backend_net` / `data_net` only. |
| **`qeeg_service`** | **None** | `8001` | `backend_net` (`internal: true`) | Isolated; reachable only by `server`. |
| **`node_red`** | **None** | `1880` | `backend_net` (`internal: true`) | Isolated; reachable only by `server`. |
| **`postgres`** | **None** | `5432` | `data_net` (`internal: true`) | Isolated; reachable only by `server`. |

---

## 5. `proxy` Service Container Hardening

In [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L276-L311) and [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L17-L90):

1. **Image & Tag**: `caddy:2.9-alpine` (note: `@sha256` immutable digest pinning remains pending CI/Docker host resolution).
2. **Immutable Root Filesystem**: `read_only: true` with `tmpfs: ["/tmp"]`, named volumes `caddy_data:/data` and `caddy_config:/config`, and a single read-only bind mount `./Caddyfile:/etc/caddy/Caddyfile:ro`.
3. **Privilege & Capability Dropping**: `cap_drop: [ALL]`, `cap_add: [NET_BIND_SERVICE]` (sole capability required to bind `:80` and `:443`), and `security_opt: [no-new-privileges:true]`.
4. **Admin API Disabled**: `admin off` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L19) closes Caddy's `:2019` admin listener; Docker healthcheck probes `http://127.0.0.1:2020/healthz` bound strictly to loopback `127.0.0.1` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L38-L46)).
5. **Redacted JSON Logging**: Structured JSON logs to `stdout` under Compose `json-file` rotation (`10m` × `3` files) with 13 sensitive auth/session/secret headers deleted before serialization ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L70-L90)).
