# NeuroLink V1.1 — Phase 5D-DEP-5D SSE, WebSocket, Upload Limits & Timeouts

**Document ID**: `PHASE5D-DEP5D-SSE-WEBSOCKET-LIMITS`  
**Phase**: `5D-DEP-5D` (Reverse Proxy, TLS Termination & Edge Security Hardening)  
**Primary Artifacts**: [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts), [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts), [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts)

---

## 1. Realtime Transport Architecture: Browser SSE vs Device WebSocket

Browser clients use **zero WebSockets** (`0` WS clients in `client/src`); all browser realtime notifications flow over authenticated Server-Sent Events (`/api/realtime/stream`), while physical ESP32 hardware, Python bridges (`neurolink_bridge.py`), and simulators use direct WebSocket (`/ws/hardware`).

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
  B["Browser EventSource (withCredentials: true)"] -->|"HTTPS GET /api/realtime/stream (pbl4_sid cookie)"| CSSE["Caddy handle /api/realtime/stream (flush_interval -1, r/w timeout 0)"]
  CSSE -->|"HTTP stream + X-Forwarded-For"| ESSE["Express realtime.routes.ts + realtime.bus.ts (20s heartbeat, max 5/user)"]
  D["ESP32 / Bridge / Simulator (No Origin, x-device-key / Bearer)"] -->|"WSS Upgrade /ws/hardware"| CWS["Caddy handle /ws/hardware (flush_interval -1, r/w timeout 0)"]
  CWS -->|"RFC 6455 Upgrade + preserved headers"| EWS["Express hardware.ws.ts (10s ping, 30s TTL, 256 KiB max)"]
  EWS -.->|"Emits device events"| ESSE
```

---

## 2. Server-Sent Events (`/api/realtime/stream`)

| Layer | Setting / Behavior | Verified Source |
| :--- | :--- | :--- |
| **Auth & Session** | `requireAuth` validates `pbl4_sid` cookie (`EventSource(url, { withCredentials: true })`); browser probes `/api/auth/me` before connect and on failure. | [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L8), [realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L146-L159) |
| **Express Headers & Heartbeat** | Sets `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`; sends `: heartbeat\n\n` every `20,000 ms`; caps `5` concurrent streams per user. | [realtime.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L10-L14), [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L3-L64) |
| **Caddy Proxy Config** | Global `timeouts.write 0s`; route `flush_interval -1`, `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 0`, `write_timeout 0`. | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L28-L30), [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L100-L112) |
| **Client Reconnect Backoff** | Exponential backoff (`baseMs: 1000`, `factor: 2`, `maxMs: 30000`, `jitterRatio: 0.25`, `maxReconnectAttempts: 10`). | [realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L54-L82), [realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L165) |

---

## 3. Hardware WebSocket (`/ws/hardware`) & Critical `WS_REQUIRE_ORIGIN` Fix

### 3.1 Endpoint & Protocol Parameters
- **Sole Public WebSocket Path**: `/ws/hardware` attached to the Express HTTP server ([index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L56), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L882-L904)). Note that Node-RED's internal listener `/ws/hardware` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L39)) lives solely on `backend_net:1880` and is never exposed publicly.
- **Heartbeat, TTL & Payload Guard**: `DEVICE_HEARTBEAT_INTERVAL_MS=10000`, `DEVICE_OFFLINE_TTL_MS=30000`, `DEVICE_TTL_SWEEP_INTERVAL_MS=5000` ([env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L66-L69)), max frame payload `MAX_WS_PAYLOAD_BYTES = 256 * 1024` (`262,144` bytes, [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L27)).
- **Credential Hygiene (No Query Tokens)**: Query-string secrets `?key=`, `?apiKey=`, and `?token=` are explicitly rejected with `401 QUERY_KEY_AUTH_DISABLED` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L587-L597)). Caddy passes `x-device-code`, `x-device-key`, and `Authorization: Bearer ...` cleanly without rewriting query parameters; first-frame JSON `{ type: 'auth', ... }` verification remains intact ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1128-L1183)).

### 3.2 Critical Staging Fix: `WS_REQUIRE_ORIGIN=false`
During preflight audit, `docker-compose.yml` and `.env.staging.example` previously defaulted `WS_REQUIRE_ORIGIN=true`, which would reject legitimate headless ESP32 firmware and `neurolink_bridge.py` clients (which send `x-device-key` without a browser `Origin` header) with `403 WS_ORIGIN_REQUIRED`. Per [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L543-L581) (specifically lines `566-578`), setting `WS_REQUIRE_ORIGIN=false` in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L126) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L72) yields the exact truth table below—requiring **zero firmware modifications** and **zero query-string token compromises**:

| Client Type | `Origin` Header | `Cookie` / `Sec-Fetch-Site` | `x-device-key` or `Bearer` | `WS_REQUIRE_ORIGIN=true` | `WS_REQUIRE_ORIGIN=false` (`NODE_ENV=production`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ESP32 / Bridge (Authenticated)** | Absent | Absent | **Present** | **403 `WS_ORIGIN_REQUIRED` (BROKEN)** | **ALLOWED** (device key still verified) |
| **Unauthenticated Scanner / Client** | Absent | Absent | **Absent** | 403 `WS_ORIGIN_REQUIRED` | **403 `WS_ORIGIN_REQUIRED`** (`prodUnauthenticated=true`) |
| **Browser Missing Origin (CSWSH)** | Absent | **Present** | Present or Absent | 403 `WS_ORIGIN_REQUIRED` | **403 `WS_ORIGIN_REQUIRED`** (`hasCookieOrFetchSite=true`) |
| **Browser with Disallowed Origin** | Disallowed | Any | Any | 403 `WS_ORIGIN_FORBIDDEN` | **403 `WS_ORIGIN_FORBIDDEN`** (`!isAllowedOrigin`) |
| **Allowed Origin Client** | In `CORS_ORIGINS` | Any | Valid | Allowed | **Allowed** |

---

## 4. Upload Limits & Timeout Reconciliation

### 4.1 Body & Upload Size Limits Across All Tiers

| Component & Route | Configured Cap | Source Anchor | Alignment with Caddy Edge |
| :--- | :--- | :--- | :--- |
| **Caddy `/api/*`** | `35MB` (`request_body { max_size 35MB }`) | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L136-L139) | Accommodates `3 x 10MB` verification docs and `4 x 5MB` default post media plus multipart framing overhead. |
| **Caddy SPA `*`** | `1MB` (`request_body { max_size 1MB }`) | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L184-L186) | Static GET/HEAD routes only; rejects oversized body probes at the edge. |
| **Client Nginx (`client:8080`)** | `1m` (Nginx default, unset) | [nginx.default.conf](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L1-L29) | Matches Caddy `1MB` SPA cap; handles static assets only. |
| **Express JSON Parser** | `2mb` (`express.json({ limit: '2mb' })`) | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L106-L113) | Well below Caddy `35MB`. |
| **Express Verification Upload** | `10MB` × `3` files (`30MB` raw) | [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L115-L120) | Fits inside Caddy `35MB` (`~5MB` multipart boundary margin). |
| **Express Media Upload** | `MAX_UPLOAD_MB` (`5MB` default, max `20MB`) × `4` files | [upload.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L35-L40), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L46) | Default `4 x 5MB = 20MB` fits inside `35MB`. **See Product Decision Flag below if raised `> 8MB`**. |
| **Express CSV Schema (`analyzeCsvSchema`)** | `1,800,000` chars (`~1.8MB`) | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L349) | Fits inside Express `2mb` JSON limit. |
| **Client Pre-Checks** | `350,000` chars (qEEG), `120,000` chars (DataBank), `10MB` (Post media) | [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L2386), [DataBankMarketplacePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/DataBankMarketplacePanel.tsx#L209), [CreatePostCard.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/feed/CreatePostCard.tsx#L39) | All strictly within backend/edge caps. |
| **Python qEEG FastAPI** | `QEEG_MAX_UPLOAD_BYTES=5242880` (`5MB`), `QEEG_MAX_BODY_BYTES=2097152` (`2MB`) | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L278-L283), [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2695) | Aligned with Express `2mb` JSON and `5MB` upload defaults. |

> [!IMPORTANT]
> **Product Decision Flag (`MAX_UPLOAD_MB > 8MB`)**: [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L46) permits raising `MAX_UPLOAD_MB` up to `20MB` (`4 x 20MB = 80MB` raw multipart payload). If staging or production operators ever raise `MAX_UPLOAD_MB` above `8MB`, Caddy's `max_size 35MB` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L138) **must** be raised correspondingly (for example to `85MB`) or `4`-image post uploads will fail with HTTP `413` at the edge.

### 4.2 Timeout Matrix

| Hop / Layer | Timeout Configuration | Source Anchor | Alignment Notes |
| :--- | :--- | :--- | :--- |
| **Client `fetch()`** | `DEFAULT_REQUEST_TIMEOUT_MS = 30_000` (`30s`) | [client.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/client.ts#L40) | Shorter than Caddy API `60s`/`90s` timeouts so browser cancels cleanly before proxy cutoffs. |
| **Express -> `qeeg_service`** | `15,000ms` compute (`PYTHON_UPSTREAM_TIMEOUT_MS`), `1,200ms` probe (`PYTHON_PROBE_TIMEOUT_MS`) | [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L28-L29), [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L208) | Well inside Caddy `/api/*` `response_header_timeout 60s` and `read_timeout 90s`. |
| **Express -> `node_red`** | `min(3,000, DEVICE_COMMAND_TIMEOUT_MS=5,000)` ms (`3s`) | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1796), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L68) | Well inside Caddy `/api/*` timeouts. |
| **Caddy Global Server** | `read_body 60s`, `read_header 15s`, `write 0s`, `idle 120s` | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L26-L31) | Global `write 0s` prevents severing long-lived SSE/WS streams. |
| **Caddy `/api/*` Transport** | `dial_timeout 10s`, `response_header_timeout 60s`, `read_timeout 90s`, `write_timeout 90s` | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L144-L147) | Covers slow multipart verification/media uploads and `15s` qEEG runs with generous headroom. |
| **Caddy SSE / WS Transports** | `dial_timeout 10s`, `response_header_timeout 30s`, `read_timeout 0`, `write_timeout 0` | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L106-L109), [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L124-L127) | Infinite stream read/write timeouts; liveness enforced by `20s` SSE heartbeat and `10s`/`30s` WS ping-pong/TTL. |
| **Caddy Static (`/clinical-workstation*`, `/uploads*`, SPA)** | `dial_timeout 10s`, `response_header_timeout 30s`, `read/write_timeout 60s` (`30s` SPA) | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L158-L194) | Bounded timeouts for static asset & HTML delivery. |
