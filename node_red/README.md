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

## 2. Startup, Health Check, Shutdown & Cleanup

### Option A: Isolated Runtime Launcher (Recommended — Zero Repo Pollution)
Installs `node-red@5.0.12` (core only) into an external temp directory (`<os.tmpdir>/nl-nodered-5.0.12`) and copies `settings.js` + `flows.json` into an isolated `userDir`:

```powershell
$env:NODERED_INGEST_SECRET = "<set-shared-secret>"
$env:NODERED_CREDENTIAL_SECRET = "<set-credential-secret>"
node node_red/scripts/run-isolated-nodered.mjs --mode start
```

### Option B: Unified Mega-Server or Standalone
```powershell
python start_unified_server.py
# Or skip Node-RED:
python start_unified_server.py --no-nodered
```

### Health Check
Verifies `/gateway/status` on loopback using `NODERED_INGEST_SECRET` from environment:
```powershell
node node_red/scripts/run-isolated-nodered.mjs --mode health
```

### Graceful Shutdown & Temp Cleanup
- Send `SIGINT` (`Ctrl+C`) or `SIGTERM` to stop the Node-RED process cleanly.
- View exact temp-directory cleanup commands with:
  ```powershell
  node node_red/scripts/run-isolated-nodered.mjs --mode stop-note
  ```

### Recovery from Backup
`flows.json` and `settings.js` in `node_red/` remain the canonical source of truth; the isolated launcher copies them fresh on each `--mode start`. If runtime edits occur inside an isolated `userDir`, discard the temp dir or restore from git (`git checkout -- node_red/flows.json node_red/settings.js`).

### Container Packaging
`node_red/Dockerfile` defines a non-root `node:22-alpine` image pinned to `node-red@5.0.12` with loopback defaults and `/gateway/status` `HEALTHCHECK`. *(Note: NOT built or runtime-tested on workstation because Docker is unavailable.)*

---

## 3. Environment Variables (DEP-1, DEP-2B & DEP-2C)

| Variable | Default | Description |
|---|---|---|
| `NODERED_HOST` | `127.0.0.1` | Bind host (loopback by default) |
| `NODERED_PORT` | `1880` | HTTP & WebSocket listener port |
| `NODERED_ENABLE_ADMIN` | `false` | Admin editor disabled by default (`httpAdminRoot: false` unless explicitly enabled with `NODERED_ADMIN_USER` + `NODERED_ADMIN_PASS_HASH`) |
| `NODERED_HTTP_TIMEOUT_MS` | `5000` | Bounded global `httpRequestTimeout` in ms (`500..30000`) |
| `NEUROLINK_API_URL` | `http://127.0.0.1:4000` | Target NeuroLink Express API base URL (`apiBaseUrl` / `neurolinkApiUrl`) |
| `NEUROLINK_QEEG_URL` | `NEUROLINK_API_URL` | Target qEEG analysis service base URL (`qeegBaseUrl`) |
| `NODERED_INGEST_SECRET` | *(required; no default)* | Shared secret in `x-nodered-secret` header (fail-closed `503`/`401` if missing/mismatched) |
| `NODERED_CREDENTIAL_SECRET` | *(required in prod; no default)* | Node-RED credential encryption key |
| `NODERED_HEARTBEAT_TTL_MS` | `30000` | Device WebSocket session heartbeat TTL in ms (clamped `3000..300000`) |
| `NODERED_TTL_SWEEP_MS` | `5000` | Dynamic TTL sweep interval in ms (`fn-ttl-scheduler`, clamped `500..60000`, invalid values fall back to `5000`) |
| `NODERED_COMMAND_TIMEOUT_MS` | `5000` | Unauthenticated pending session / command timeout in ms (clamped `500..60000`) |
| `NODERED_DEVICE_AUTH_REQUIRED` | `true` | Require fail-closed first-frame `auth` on `/ws/hardware` (forced `true` unconditionally when `NODE_ENV=production`) |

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
