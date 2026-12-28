# NeuroLink IoT Visual Gateway (`node_red/`)

Self-contained **Node-RED v5 (`5.0.12`)** visual hardware gateway bridging physical **ESP32-ADS1299 v3** EEG Holter devices with the **NeuroLink Express API** (`http://127.0.0.1:4000`) using **100% built-in Node-RED core nodes** (zero third-party palette dependencies).

---

## 1. Visual Flow Architecture (4 Tabs)

When admin editor access is explicitly enabled, open `http://127.0.0.1:1880` to inspect all 4 flows:

| Tab | Role & Wiring |
|---|---|
| **1. ESP32 Hardware Gateway** | Single `websocket in` listener (`ws-in-gateway`) on `/ws/hardware` (`ws-listener-hw`). `fn-decode-esp32` enforces fail-closed first-frame `auth` verified against Express `POST /api/devices/gateway/verify-auth` (`fn-handle-auth-result`), drops unauthenticated or spoofed-identity frames, handles `heartbeat` (`POST /api/devices/ingest/heartbeat` + `heartbeat_ack`), `disconnect` (`OFFLINE` with `disconnectReason: "WS_CLOSED"`), and `ack` (`POST /api/devices/ingest/command-ack`), tags session & outbound auth/heartbeat/ack events with per-boot `gatewayBootId`, resyncs 197-byte binary ADS1299 frames (`0xA5 0xC2 0x11 0xD3 [48 × float32 LE] 0x5A`) per session (`gwRxBySession`), tracks effective post-decimation sample rate per device (`computeEffectiveWsRate`), and fans out cloned messages via `sw-gateway-route` and `link out` nodes to Tabs 2 & 3. Exposes `POST /device/command` (strict `_session` targeting — zero broadcast), `GET /gateway/status` (including `gatewayBootId`), a config-driven TTL sweep (`inj-ttl-sweep` boot trigger -> `fn-ttl-scheduler` -> `fn-ttl-sweep`), and instant WS drop detection (`status-ws-gateway` -> `fn-ws-status` -> `http-post-heartbeat`). |
| **2. Edge AI & Alert Router** | Receives cloned telemetry via `link-in-alerts` (no duplicate WS listener), requires explicit validated `deviceCode`, evaluates `STROKE_ALERT` (`CRITICAL`), `0 < vbat_mv < 3350` (`CRITICAL`) / `3350 <= vbat_mv < 3450` (`WARNING`), and `loff_p > 0` (`WARNING`) with 30s per-device debounce, and posts to `/api/devices/ingest/alert`. |
| **3. qEEG Epoch Forwarder** | Receives cloned decoded samples via `link-in-epoch`, validates 8-channel finite rows, normalized `deviceCode`, and per-device effective sample rate (`125..4000` SPS, resetting buffer on mid-stream rate change), buffers 4-second epochs per device (`gwEpochByDevice`), posts CSV to `/api/qeeg/analyze-csv`, strictly validates `provenance` (`PYTHON_QEEG`, `TS_DSP_FALLBACK`, `DEGRADED` — rejecting `ERROR`, HTTP `>= 400`, or malformed payloads), and persists `provenance`, `degraded`, and `engineSource` via `/api/devices/ingest/epoch`. Includes **Flush Buffered Epoch Now**. |
| **4. ESP32 Test Simulator** | Three one-click `inject` triggers (`Sim: Normal Sinusoidal EEG`, `Sim: Acute Stroke Alert`, `Sim: Critical Battery 3.38V`) posting synthetic 250-sample waveforms, telemetry, and alerts directly to Express `:4000`. |

All 4 tabs include `http request` status guards (`senderr: false`) and `catch` nodes (`catch-*` -> `fn-catch-*`) that log safe error metadata only (zero secrets, device keys, headers, or EEG payloads).

---

## 2. Deployment & Startup Guides

### A. Windows Development (Tested & Integrated)

1. **Bootstrap secrets & local env** (idempotent; appends `NODERED_INGEST_SECRET` to `server/.env`, creates `node_red/.env.local` with both `NODERED_INGEST_SECRET` and a separate `NODERED_CREDENTIAL_SECRET`, applies restrictive Windows ACLs, and prints zero secret values):
   ```powershell
   npm run nodered:bootstrap
   ```
   To verify without writing:
   ```powershell
   node node_red/scripts/bootstrap-nodered-env.mjs --check
   ```

2. **Install isolated Node-RED `5.0.12` runtime** (outside repo at `%LOCALAPPDATA%\NeuroLink\nodered-5.0.12`, zero contrib nodes):
   ```powershell
   npm run nodered:install
   ```

3. **Start the full stack or Node-RED standalone:**
   - Full web stack (PostgreSQL + Express `:4000` + Vite `:5173` + Node-RED `:1880`):
     ```powershell
     npm run dev
     ```
   - Full stack including Capacitor mobile:
     ```powershell
     npm run dev:all
     ```
   - Node-RED gateway standalone:
     ```powershell
     npm run dev:nodered
     # or: npm run nodered:start
     ```
   - Unified Python Mega-Server (PostgreSQL + qEEG + Express + Vite + Node-RED):
     ```powershell
     python start_unified_server.py
     # Or skip Node-RED:
     python start_unified_server.py --no-nodered
     ```

4. **Health Check:**
   Probes TCP `:1880`, authenticated `GET /gateway/status` (`200`, `online`, `/ws/hardware`), unauthenticated `GET /gateway/status` (`401`), disabled Admin Editor `/red` (`404`), and Express `/api/health/live`:
   ```powershell
   npm run nodered:health
   ```

5. **Run Node-RED Integration Tests:**
   ```powershell
   npm run nodered:test
   ```

6. **Graceful Shutdown & Cleanup:**
   - Press `Ctrl+C` (`SIGINT`) or send `SIGTERM`; `run-isolated-nodered.mjs` terminates the Node-RED process tree cleanly (`taskkill /T /F` fallback on Windows after 3s) and releases port `1880`.
   - Print exact external runtime cleanup commands:
     ```powershell
     node node_red/scripts/run-isolated-nodered.mjs --mode stop-note
     ```

---

### B. Linux VPS Deployment *(Not physically tested on Linux VPS — instructions derived from cross-platform scripts)*

1. **Prerequisites:**
   - Node.js `>= 20.12` (tested on Node `24.x` on Windows; Node `22 LTS` recommended on Linux) and `npm`.
   - Outbound access to npm registry on first install (or pre-populated `NODERED_ISOLATED_DIR`).
2. **Bootstrap & Isolated Install:**
   ```bash
   npm run nodered:bootstrap
   npm run nodered:install
   ```
   - Secrets are written atomically with `0600` (`rw-------`) permissions to `server/.env` and `node_red/.env.local`.
   - Isolated runtime defaults to `$XDG_DATA_HOME/neurolink/nodered-5.0.12` (or `~/.local/share/neurolink/nodered-5.0.12`). Override with `NODERED_ISOLATED_DIR=/opt/neurolink/nodered-5.0.12`.
3. **Start & Health Check:**
   ```bash
   npm run nodered:start
   # In another shell:
   npm run nodered:health
   ```
4. **Optional `systemd` / Docker Notes:**
   - **systemd**: Point `ExecStart` to `/usr/bin/node /opt/neurolink/repo/node_red/scripts/run-isolated-nodered.mjs --mode start` with `Restart=on-failure`, `KillSignal=SIGTERM`, and `NODE_ENV=production`.
   - **Docker**: `node_red/Dockerfile` defines a non-root `node:22-alpine` image pinned to `node-red@5.0.12` with loopback defaults and `/gateway/status` `HEALTHCHECK`. *(Note: Docker image is NOT built or runtime-tested on workstation.)*

---

### C. Raspberry Pi OS 64-bit (`arm64`) Edge Gateway *(Not physically tested on Raspberry Pi hardware)*

1. **OS & Node.js Compatibility:**
   - Requires **Raspberry Pi OS 64-bit (`aarch64` / `arm64`)** with Node.js `22 LTS` (matching `node_red/Dockerfile` baseline).
2. **Install & Bootstrap:**
   ```bash
   npm run nodered:bootstrap
   npm run nodered:install
   npm run nodered:start
   ```
3. **Hardware & Edge Constraints:**
   - **RAM**: Allocate at least `1 GB` RAM (Raspberry Pi 4/5 recommended; add `>= 1 GB` swap if running Express + PostgreSQL + Node-RED on a 2 GB board).
   - **SD Card Wear**: `node_red/settings.js` uses in-memory `contextStorage` (`module: 'memory'`), avoiding continuous SD writes during high-rate EEG streaming; keep `NODERED_LOG_LEVEL=warn` or `info` in production and store logs on tmpfs/journald rate-limited storage.
   - **Limitations**: Not physically tested on Raspberry Pi OS `arm64` or with a physical ESP32-ADS1299 hardware bridge in this phase.

---

## 3. Environment Variables (DEP-1, DEP-2B, DEP-2C & DEP-5D)

See [`node_red/.env.local.example`](./.env.local.example) for a safe placeholder template.

| Variable | Default | Description |
|---|---|---|
| `NODERED_HOST` | `127.0.0.1` | Bind host (loopback by default) |
| `NODERED_PORT` | `1880` | HTTP & WebSocket listener port |
| `NODERED_ENABLE_ADMIN` | `false` | Admin editor disabled by default (`httpAdminRoot: false` unless explicitly enabled with `NODERED_ADMIN_USER` + `NODERED_ADMIN_PASS_HASH`) |
| `NODERED_HTTP_TIMEOUT_MS` | `5000` | Bounded global `httpRequestTimeout` in ms (`500..30000`) |
| `NEUROLINK_API_URL` | `http://127.0.0.1:4000` | Target NeuroLink Express API base URL (`apiBaseUrl` / `neurolinkApiUrl`) |
| `NEUROLINK_QEEG_URL` | `NEUROLINK_API_URL` | Target qEEG analysis service base URL (`qeegBaseUrl`) |
| `NODERED_INGEST_SECRET` | *(generated by bootstrap; min 16 chars)* | Shared secret in `x-nodered-secret` header (fail-closed `503`/`401` if missing/mismatched) |
| `NODERED_CREDENTIAL_SECRET` | *(generated by bootstrap; min 16 chars)* | Node-RED-only credential encryption key in `node_red/.env.local` (must differ from `NODERED_INGEST_SECRET` and must never be in `server/.env`) |
| `NODERED_ISOLATED_DIR` | *(platform data dir)* | Optional override for isolated `node-red@5.0.12` install path outside repo |
| `NODERED_HEARTBEAT_TTL_MS` | `30000` | Device WebSocket session heartbeat TTL in ms (clamped `3000..300000`) |
| `NODERED_TTL_SWEEP_MS` | `5000` | Dynamic TTL sweep interval in ms (`fn-ttl-scheduler`, clamped `500..60000`, invalid values fall back to `5000`) |
| `NODERED_COMMAND_TIMEOUT_MS` | `5000` | Unauthenticated pending session / command timeout in ms (clamped `500..60000`) |
| `NODERED_DEVICE_AUTH_REQUIRED` | `true` | Require fail-closed first-frame `auth` on `/ws/hardware` (forced `true` unconditionally when `NODE_ENV=production`) |

> **Recovery from Backup:** `node_red/flows.json` and `node_red/settings.js` remain the canonical source of truth; the isolated launcher syncs them by SHA-256 on each `--mode start` without mutating canonical files.

> **Unified `deviceCode` Contract (CM08 / DEP-2C-E):** Legacy implicit default device code fallback has been removed completely. All WebSocket sessions, telemetry, samples, alerts, epochs, and `POST /device/command` requests require an explicit, validated `deviceCode` matching `/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/` (`2..40` chars, leading alphanumeric, `._-` allowed, normalized via `trim().toUpperCase()` to match Prisma `VarChar(40)`).

> **Gateway Boot Correlation (`gatewayBootId`):** `settings.js` generates a fresh `crypto.randomUUID()` per process boot in `functionGlobalContext.gatewayBootId` (never hardcoded). Node-RED attaches `gatewayBootId` to `verify-auth`, `heartbeat`, `command-ack`, `gwSessionsById`, and `GET /gateway/status` responses.

---

## 4. DEP-2C WebSocket Protocol (`/ws/hardware`)

1. **First-Frame Authentication (`auth` -> `auth_result`):**
   - Device sends: `{"type":"auth","deviceCode":"<deviceCode>","deviceKey":"<deviceKey>"}`
   - Node-RED verifies via Express `POST /api/devices/gateway/verify-auth` (using `x-nodered-secret`; zero device keys stored in Node-RED).
   - Success reply (targeted to `_session`): `{"type":"auth_result","ok":true,"deviceCode":"<deviceCode>","heartbeatTtlMs":30000,"sessionSeq":<n>}`
   - If another WS session already owns `deviceCode`, Node-RED emits `{"type":"session_replaced","deviceCode":"<deviceCode>"}` to the replaced `_session` and cleans up its state.
   - Failure reply (targeted to `_session`): `{"type":"auth_result","ok":false,"error":"UNAUTHORIZED"}`.
   - Any non-`auth` frame on an unauthenticated session is dropped immediately (optional rate-limited `UNAUTHENTICATED` reply) with zero data forwarded to Express. Any frame whose `deviceCode` disagrees with the authenticated session identity is dropped (`DEVICE_IDENTITY_MISMATCH`).
2. **Heartbeat, Dynamic TTL Sweep & Instant `WS_CLOSED` Disconnect (`heartbeat` / `disconnect`):**
   - Device sends: `{"type":"heartbeat","seq":1,"uptimeMs":12000}`
   - Node-RED refreshes `lastSeenAt`, forwards to `POST /api/devices/ingest/heartbeat` (with `gatewayBootId`), and replies `{"type":"heartbeat_ack","deviceCode":"<deviceCode>","ts":<epochMs>}` to `_session`.
   - `inj-ttl-sweep` fires once on startup (`once: true, onceDelay: 0.2, repeat: ""`) to arm `fn-ttl-scheduler`, which reads `ttlSweepMs` (`500..60000`, default `5000`), clears any prior timer, schedules a single interval into pure synchronous `fn-ttl-sweep`, and clears the interval cleanly in `finalize`.
   - **Dual-layer instant WS disconnect (`WS_CLOSED`):**
     - Graceful client notice: `HardwareWsClient` / `wifi_ws_link.h` call `sendDisconnectNotice()` (`{"type":"disconnect","deviceCode":"<DEVICE_CODE>"}`) before closing an authenticated socket; `fn-decode-esp32` verifies session ownership and immediately removes session state + emits `OFFLINE` (`disconnectReason: "WS_CLOSED"`).
     - Socket drop monitor: `status-ws-gateway` (`scope: ["ws-in-gateway"]`) -> `fn-ws-status` inspects `msg.status.text`; when active client count reaches `0`, all tracked sessions are evicted and emitted as `OFFLINE` (`disconnectReason: "WS_CLOSED"`). Live sessions are preserved when `count > 0`.
3. **Targeted Command Envelope & ACK (`POST /device/command` -> `cmd` -> `ack`):**
   - `POST /device/command` requires `x-nodered-secret`, valid `deviceCode` (`400 INVALID_DEVICE_CODE`), valid `command` (`400 INVALID_COMMAND`), active authenticated session (`404 DEVICE_NOT_CONNECTED`), and non-expired TTL (`409 DEVICE_OFFLINE`).
   - Node-RED dispatches `{"type":"cmd","commandId":"...","deviceCode":"...","command":"...","idempotent":false,"issuedAt":"..."}` targeted strictly via `_session` (zero broadcast) and returns `200 { ok: true, forwarded: true, commandId, deviceCode, sessionSeq, command }`.
   - Device replies with `{"type":"ack","commandId":"...","status":"ACKNOWLEDGED"|"FAILED","command":"...","detail":"..."}`, which Node-RED relays to `POST /api/devices/ingest/command-ack`.

---

## 5. Direct Express WS vs Node-RED WS

- **Direct RFC 6455 WebSocket:** `ws://<server-ip>:4000/ws/hardware?deviceCode=<deviceCode>`
- **Node-RED Visual Gateway:** `ws://<server-ip>:1880/ws/hardware` (`WIFI_SET <ssid> <pass> <host> 1880 /ws/hardware`)
