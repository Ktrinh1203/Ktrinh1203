# NeuroLink V1.1 — Phase 5D-DEP-5C Network & Container Security

**Document ID**: `PHASE5D-DEP5C-NET-SEC`  
**Phase**: `5D-DEP-5C` (Network Segmentation & Container Hardening)  
**Primary Artifact**: [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml)  
**Auth Cookie Reference**: [server/src/modules/auth/auth.routes.ts#L10-L16](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L16)

---

## 1. Network Segmentation Topology

[docker-compose.yml#L274-L282](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L274-L282) defines three isolated bridge networks (`proxy_net`, `backend_net`, `data_net`). Both `backend_net` and `data_net` enforce `internal: true`, blocking outbound internet egress and isolating database and clinical inference/gateway traffic from frontend containers.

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
  subgraph ProxyNet["proxy_net (bridge — Future Ingress Tier)"]
    RP["Future TLS Reverse Proxy<br/>(Future Phase — NOT Created)"]
    CLIENT["client<br/>:8080"]
    SERVER_P["server<br/>:4000"]
  end

  subgraph BackendNet["backend_net (internal: true — Zero Egress)"]
    SERVER_B["server<br/>:4000"]
    QEEG["qeeg_service<br/>:8001"]
    NR["node_red<br/>:1880"]
  end

  subgraph DataNet["data_net (internal: true — Zero Egress)"]
    SERVER_D["server<br/>:4000"]
    PG["postgres<br/>:5432"]
  end

  RP -.->|"Static SPA (Future TLS)"| CLIENT
  RP -.->|"API / WS / SSE (Future TLS)"| SERVER_P
  SERVER_B -->|"X-Qeeg-Internal-Token"| QEEG
  SERVER_B <-->|"x-nodered-secret"| NR
  SERVER_D -->|"DATABASE_URL (TCP 5432)"| PG
```

---

## 2. Network Membership Matrix & Isolation Proof

| Service | `proxy_net` | `backend_net` (`internal: true`) | `data_net` (`internal: true`) | Host `ports:` Published | Compose `expose:` (Internal Only) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`client`** | Member | No | No | `0` (None) | `"8080"` |
| **`server`** | Member | Member | Member | `0` (None) | `"4000"` |
| **`qeeg_service`** | No | Member | No | `0` (None) | `"8001"` |
| **`node_red`** | No | Member | No | `0` (None) | `"1880"` |
| **`postgres`** | No | No | Member | `0` (None) | `"5432"` |

### Isolation Invariants Verified (`NETWORK_VIOLATIONS=0`, `PORT_BINDINGS=0`)
1. **`client` Cannot Reach Internal Services**: `client` sits solely on `proxy_net` ([docker-compose.yml#L254-L255](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L254-L255)). Docker bridge DNS and L2 isolation prevent `client` from resolving or routing packets to `postgres`, `qeeg_service`, or `node_red`.
2. **`postgres` Reachable ONLY by `server`**: `data_net` contains exclusively `server` and `postgres` ([docker-compose.yml#L32-L33](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L32-L33), [docker-compose.yml#L150-L153](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L150-L153)). Neither `client`, `qeeg_service`, nor `node_red` can connect to TCP `5432`.
3. **Zero Host Port Bindings**: All 5 services declare `expose:` only and zero `ports:` mappings (`PORT_BINDINGS=0`). No container binds `0.0.0.0` on the host network namespace.

---

## 3. Container Security Posture Matrix

| Service | `privileged` | `network_mode` / `pid` | `cap_drop` | `cap_add` | `no-new-privileges:true` | `read_only` & `tmpfs` | Runtime User | Logging |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`postgres`** | False (omitted) | Default bridge / isolated | `[ALL]` | `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID` | Yes ([L48-L49](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L48-L49)) | `read_only: false`; `shm_size: 128m` | Entrypoint -> `postgres` | `json-file` (`10m` x `3`) |
| **`qeeg_service`** | False (omitted) | Default bridge / isolated | `[ALL]` | None | Yes ([L86-L87](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L86-L87)) | `read_only: true`; `tmpfs: [/tmp]` | `qeeg` | `json-file` (`10m` x `3`) |
| **`server`** | False (omitted) | Default bridge / isolated | `[ALL]` | None | Yes ([L163-L164](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L163-L164)) | `read_only: true`; `tmpfs: [/tmp]` | `node` | `json-file` (`10m` x `3`) |
| **`node_red`** | False (omitted) | Default bridge / isolated | `[ALL]` | None | Yes ([L224-L225](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L224-L225)) | `read_only: false`; `tmpfs: [/tmp]` | `nodered` | `json-file` (`10m` x `3`) |
| **`client`** | False (omitted) | Default bridge / isolated | `[ALL]` | None | Yes ([L264-L265](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L264-L265)) | `read_only: true`; `tmpfs: [/tmp, /var/cache/nginx, /var/run]` | `101` | `json-file` (`10m` x `3`) |

---

## 4. `read_only: false` Trade-Offs & Capability Exceptions

### 4.1 `node_red` (`read_only: false` Trade-Off)
- In [node_red/settings.js#L111-L112](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L111-L112), Node-RED sets `userDir: __dirname` (`/data/node_red`), where [node_red/Dockerfile#L21-L23](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L21-L23) bakes read-only (`0444`) `settings.js` and `flows.json`.
- At boot, Node-RED writes runtime metadata files (such as `.config.runtime.json` and `.config.nodes.json`) directly into `userDir` (`/data/node_red`).
- Mounting a `tmpfs` or empty volume over `/data/node_red` would shadow the baked `0444` configuration files and break startup. Therefore, [docker-compose.yml#L216-L221](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L216-L221) keeps `read_only: false` for the container rootfs while enforcing non-root `USER nodered`, `cap_drop: [ALL]`, `no-new-privileges:true`, `NODERED_ENABLE_ADMIN=false`, and `backend_net` isolation.

### 4.2 `postgres` (`read_only: false` & 5 Minimal Capabilities)
- PostgreSQL requires writable `/var/lib/postgresql/data` (backed by named volume `postgres_data`) plus runtime lock/socket directories (`/var/run/postgresql`).
- The official `postgres:16-bookworm` entrypoint starts as root to initialize/chown the data volume and drop privileges to the `postgres` UID/GID. Consequently, [docker-compose.yml#L38-L47](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L38-L47) sets `cap_drop: [ALL]` and grants only the 5 minimal Linux capabilities required (`CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID`), paired with `no-new-privileges:true`.

---

## 5. Base Image Tag Pinning & TLS / Cookie `secure` Requirements

1. **Unpinned Base Tags (`@sha256` Digest Pending)**:
   - [docker-compose.yml#L22-L23](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L22-L23) uses `postgres:16-bookworm` without an immutable `@sha256` digest, and the DEP-5B Dockerfiles (`node:22-bookworm-slim`, `nginxinc/nginx-unprivileged:1.27-alpine`, `python:3.12-slim-bookworm`, `node:22-alpine`) likewise remain tag-referenced. Immutable `@sha256` digest pinning and Trivy CVE scanning are deferred to CI/Docker-enabled host hardening.
2. **Mandatory HTTPS Termination for Session Cookies**:
   - In [server/src/modules/auth/auth.routes.ts#L10-L16](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L16), `cookieOptions()` sets `httpOnly: true`, `secure: isProduction`, `sameSite: 'lax'`.
   - Because staging runs with `NODE_ENV=production` ([.env.staging.example#L28](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L28)), `isProduction` evaluates to `true`. Browsers will refuse to store or send session cookies over plain HTTP; an HTTPS-terminating reverse proxy in a future phase is strictly required for authenticated browser sessions.
