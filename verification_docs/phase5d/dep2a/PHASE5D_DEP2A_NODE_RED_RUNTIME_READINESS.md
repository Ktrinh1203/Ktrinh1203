# Phase 5D-DEP-2A: Node-RED Runtime Readiness Report

> **FINAL GATE: `APPROVED WITH RESTRICTIONS`**  
> **Scope:** Read-only runtime readiness assessment of `node_red/` (`Node-RED v5`) and its integration with [`start_unified_server.py`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py) on the Windows host (`D:\Antigravity\Neurolink_V1.1`). Zero repository files, configs, flows, or databases were modified.

---

## 1. Executive Summary & Gate Decision

| Gate Outcome | Scope & Meaning | Selected? |
| :--- | :--- | :---: |
| `APPROVED` | Host Node-RED runtime installed, launcher probe aligned, all live pipelines verified end-to-end | No |
| **`APPROVED WITH RESTRICTIONS`** | **`node_red/settings.js` DEP-1 security controls and `node_red/flows.json` (45 nodes, 0 contrib) boot cleanly under isolated `node-red@5.0.12` with fail-closed `401`/`503` enforcement and `127.0.0.1:1880` binding; however, `node-red` and `docker` are not installed on the host, `start_unified_server.py` polls `/gateway/status` without `x-nodered-secret`, and the live `fn-eval-alerts` path did not emit `POST /api/devices/ingest/alert` within 4s during isolated testing.** | **YES — SELECTED** |
| `REJECTED` | Configuration contains hardcoded secrets, broken DEP-1 guards, or fails to boot | No |

---

## 2. Verified Facts — Host Environment & Baseline Inventory

### 2.1 Repository Baseline & Service Ports (Pre- & Post-Verification)

| Check | Observed Value | Evidence / Source |
| :--- | :--- | :--- |
| Git Branch & HEAD | `main` (`9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`) | `git -C D:\Antigravity\Neurolink_V1.1 rev-parse HEAD` |
| Working Tree & Staged | `111` entries in `git status --short`; `0` staged files | Pre- & post-runtime invariance checks |
| Node.js & npm | `node v24.22.1`, `npm 11.19.1` | Host CLI check |
| Docker | `NOT INSTALLED` (`CommandNotFoundException` on `docker --version` and `docker info`) | Host CLI check |
| Host Node-RED Binary | `NOT FOUND` (`where.exe node-red` returned `INFO: Could not find files for the given pattern(s).`) | Host CLI check |
| Repo / npx Node-RED Cache | `D:\Antigravity\Neurolink_V1.1\node_modules\node-red` = `False`; `node_red\node_modules\node-red` = `False`; `%LOCALAPPDATA%\npm-cache\_npx` = `[]` (`*node-red*`); `%APPDATA%\npm` = `[]` (`*node-red*`) | Filesystem inspection |
| PostgreSQL Process / PIDs | `PG_PROC=0`; `POSTMASTER_PID_FILES=[]` | Host process & repo scan |
| TCP Ports (`1880`, `4000`, `5432`, `8001`) | `TCP_1880=False`, `TCP_4000=False`, `TCP_5432=False`, `TCP_8001=False` (all closed) | `Test-NetConnection 127.0.0.1` |

### 2.2 `node_red/` Directory & SHA-256 Baseline

| File | Size (Bytes) | SHA-256 (lowercase 64-hex, untouched before & after) | Purpose |
| :--- | :---: | :--- | :--- |
| [`node_red/flows.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) | `34791` | `29013ed89f24a85a9335a6129048e9964a4beba45e5eecd6228210335c274e97` | 45-entry visual gateway flow |
| [`node_red/settings.js`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js) | `5256` | `e5fece4b1cf3853c09bb4298d1941e979686823d91f9876427a5a29254c2e530` | DEP-1 hardened Node-RED v5 settings |
| [`node_red/README.md`](file:///D:/Antigravity/Neurolink_V1.1/node_red/README.md) | `3257` | — | Operator usage & flow docs |
| [`node_red/package.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/package.json) | `125` | — | Project manifest (empty dependencies) |
| [`server/storage/state/eeg_datasets.json`](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | — | `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` | Untouched state file baseline |
| [`server/storage/state/communities.json`](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | — | `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` | Untouched state file baseline |

[`node_red/package.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/package.json#L1-L6) declares only `name`, `description`, `version`, and `private: true` with **no `dependencies` or `devDependencies`**. All 45 entries in [`node_red/flows.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) use built-in core nodes (`0` contrib/third-party palette nodes).

---

## 3. Verified Facts — `node_red/settings.js` DEP-1 Security Controls & Env Vars

Inspection of [`node_red/settings.js`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L1-L163) confirms all DEP-1 hardening controls remain intact with **0 hardcoded secret fallbacks** across both `settings.js` and `flows.json`:

| Setting / Control | Line(s) | Configured Behavior |
| :--- | :--- | :--- |
| Production Startup Secret Guard | [`L13-L38`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L13-L38) | When `NODE_ENV === 'production'`, throws on boot if `NODERED_CREDENTIAL_SECRET` or `NODERED_INGEST_SECRET` is empty, or if `NODERED_ENABLE_ADMIN === 'true'` without both `NODERED_ADMIN_USER` and `NODERED_ADMIN_PASS_HASH`. |
| Loopback Bind (`uiHost` / `uiPort`) | [`L41, L57-L60`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L41-L60) | `uiHost` defaults strictly to `'127.0.0.1'` (`NODERED_HOST` override); `uiPort` defaults to `1880` (`NODERED_PORT` override). |
| Editor Isolation (`httpAdminRoot` & `adminAuth`) | [`L40, L63-L78`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L40-L78) | `adminEnabled = isProd ? (NODERED_ENABLE_ADMIN === 'true') : Boolean(adminUser && adminPassHash)`. When false, `httpAdminRoot: false` disables the editor UI entirely. When enabled, `adminAuth` enforces `type: 'credentials'` with `default: null` (deny-by-default). |
| Credential Encryption (`credentialSecret`) | [`L86`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L86) | Uses `NODERED_CREDENTIAL_SECRET` from env or `false` (`0` hardcoded secrets). |
| HTTP-In CORS (`httpNodeCors`) | [`L89-L92`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L89-L92) | `origin: isProd ? process.env.NODERED_CORS_ORIGIN \|\| false : '*'`, `methods: 'GET,PUT,POST,DELETE,OPTIONS'`. |
| Timing-Safe Gateway Auth (`httpNodeMiddleware`) | [`L95-L116`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L95-L116) | Fail-closed: returns `503 NODERED_INGEST_SECRET_UNCONFIGURED` if `NODERED_INGEST_SECRET` is empty; returns `401 UNAUTHORIZED_NODERED_REQUEST` if `x-nodered-secret` is missing, non-string, or fails `crypto.timingSafeEqual`. |
| Global Flow Context (`functionGlobalContext`) | [`L146-L153`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L146-L153) | Exposes `neurolinkApiUrl` (`NEUROLINK_API_URL` or `'http://127.0.0.1:4000'`), `ingestSecret` (empty string if unset, never hardcoded), and `defaultDeviceCode` (`NODERED_DEFAULT_DEVICE_CODE` or `'NL-HOLTER-01'`). |
| Telemetry & Projects Suppression | [`L126-L136`](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L126-L136) | `editorTheme.projects.enabled: false`, `tours: false`, `telemetry.enabled: false`, `updateNotification: false`. |

### Environment Variables Matrix

| Env Variable | Required in Prod? | Default in `settings.js` | Used By |
| :--- | :---: | :--- | :--- |
| `NODERED_INGEST_SECRET` | **Yes** (throws) | `''` (fail-closed `503`/`return null`) | `settings.js` middleware + all 7 `function` nodes |
| `NODERED_CREDENTIAL_SECRET` | **Yes** (throws) | `false` | `settings.js:86` |
| `NODERED_HOST` | No | `'127.0.0.1'` | `settings.js:57` |
| `NODERED_PORT` | No | `'1880'` | `settings.js:41`, `start_unified_server.py:714` |
| `NEUROLINK_API_URL` | No | `'http://127.0.0.1:4000'` | `settings.js:147-149`, `start_unified_server.py:715` |
| `NODERED_DEFAULT_DEVICE_CODE` | No | `'NL-HOLTER-01'` | `settings.js:152` |
| `NODERED_ENABLE_ADMIN` | Cond. (`true` requires user+hash) | `false` | `settings.js:18,40` |
| `NODERED_ADMIN_USER` / `NODERED_ADMIN_PASS_HASH` / `NODERED_ADMIN_ROOT` | Cond. (when admin enabled) | `''` / `''` / `'/'` | `settings.js:16-17,63-75` |
| `NODERED_CORS_ORIGIN` | Recommended in Prod | `false` in prod, `'*'` in non-prod | `settings.js:90` |
| `NODERED_LOG_LEVEL` | No | `'info'` | `settings.js:158` |

---

## 4. Verified Facts — `start_unified_server.py` Launcher Behavior

Trace of [`start_unified_server.py`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py):

1. **Constants & Discovery ([`L36, L43, L115-L122`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L115-L122)):** Defines `NODERED_DIR = ROOT_DIR / "node_red"` and `NODERED_PORT = 1880`. `find_nodered_cli()` searches `PATH` via `shutil.which` for `node-red.cmd`, `node-red.exe`, or `node-red` on Windows. There is **no auto-install** (`npm install` is never invoked).
2. **Preflight & Skip Flag ([`L500-L519, L535-L539`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L500-L539)):** `--preflight` checks CLI presence, `:1880` socket state, and `node_red/flows.json` existence. `--no-nodered` skips Node-RED startup while keeping Express `:4000/ws/hardware` active.
3. **Graceful Missing-CLI Fallback ([`L670-L697`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L670-L697)):** If `:1880` is closed and `find_nodered_cli()` returns `None`, the launcher logs `[WARN] 'node-red' CLI was not found in PATH — skipping Node-RED IoT Gateway (:1880)` and directs ESP32 clients to `ws://127.0.0.1:4000/ws/hardware`.
4. **Spawn Command & Env Inheritance ([`L702-L718`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L702-L718)):** Spawns `[nodered_cli, "-u", str(NODERED_DIR), "-s", str(nodered_settings), "--no-telemetry"]` with `cwd=ROOT_DIR` and `extra_env={"NODERED_PORT": "1880", "NEUROLINK_API_URL": "http://127.0.0.1:4000"}`. It relies on inherited `os.environ` for `NODERED_INGEST_SECRET` and `NODERED_CREDENTIAL_SECRET` (does **not** load `server/.env`).
5. **Readiness Probe Auth Mismatch ([`L727-L743`](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L727-L743)):** Within a 12-second loop, `start_unified_server.py` calls `http_get_json("http://127.0.0.1:1880/gateway/status", timeout=1.0)` **without** sending an `x-nodered-secret` header. Because DEP-1 `httpNodeMiddleware` rejects unauthenticated requests with `401` (`urllib.error.HTTPError`) or `503`, `http_get_json` always raises and is caught at `L739-L740`; `nodered_active` is only resolved at `L742-L743` via raw TCP check `is_port_open("127.0.0.1", 1880)` after the 12-second timeout expires!

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    L1["start_unified_server.py"] --> L2["find_nodered_cli()"]
    L2 -->|"CLI missing (current host)"| L3["Skip :1880 & warn; Express :4000 WS stays active"]
    L2 -->|"CLI present"| L4["Spawn node-red -u node_red -s node_red/settings.js --no-telemetry"]
    L4 --> L5["Poll GET :1880/gateway/status (no x-nodered-secret header)"]
    L5 -->|"DEP-1 returns 401/503 (12s loop)"| L6["Fallback: is_port_open(127.0.0.1, 1880)"]
```

---

## 5. Verified Facts — Isolated Live `node-red@5.0.12` Temp Runtime Proof

To verify runtime compatibility without modifying the repository or installing global packages, `node-red@5.0.12` was installed inside an isolated temporary directory (`C:\Users\kissk\AppData\Local\Temp\nl_dep2a_nodered_iso`) with copies of untouched `settings.js` and `flows.json`, tested against an in-memory loopback mock HTTP server (`http://127.0.0.1:54152`), and completely removed afterward (`phase5d_dep2a_runtime.json`).

### 5.1 Boot Run 1 (Valid In-Memory Random Secrets, `NODERED_ENABLE_ADMIN=false`)

| Verification Check | Observed Result |
| :--- | :--- |
| Node-RED & Node Version | `Node-RED version: v5.0.12`, `Node.js version: v24.22.1` |
| Flow Load & Startup | `Admin UI disabled`, `Server now running at http://127.0.0.1:1880`, `Started flows`, `missingNodesCount: 0`, `flowErrorsCount: 0` |
| Listen Socket Binding | `LocalAddress: 127.0.0.1`, `LocalPort: 1880`, `State: 2` (Listen) |
| `GET /` (Editor Surface) | `HTTP 404` (`editorDisabled: true`) |
| `GET /gateway/status` | No secret: `401`; Wrong secret: `401`; Valid secret: `200` (`status: "online"`, `runtime: "Node-RED"`, `wsPath: "/ws/hardware"`, `defaultDeviceCode: "NL-HOLTER-01"`) |
| `POST /device/command` + WS `ws://127.0.0.1:1880/ws/hardware` | No secret: `401` (`0` WS frames); Wrong secret: `401` (`0` WS frames); `{"command":""}`: `400` (`0` WS frames); `129×'A'`: `400` (`0` WS frames); `{"command":"MKR"}`: `200` (`ok: true`, `forwarded: true`) + WS client received `"MKR"` |
| WS JSON Telemetry (`vbat_mv: 3300`, `ai_state: "NORMAL"`, `loff_p: 0`, `rate_sps: 500`) | Mock received `POST /api/devices/ingest/telemetry` (`hasSecretMatch: true`, `source: "NODERED"`, `deviceCode: "NL-HOLTER-01"`, `vbat_mv: 3300`) |
| **Alert Emission (`vbat_mv: 3300`)** | **FAILED ASSERTION:** Mock did **NOT** receive `POST /api/devices/ingest/alert` within 4s (`flowErrorsCount: 0`) |
| WS 197B Binary Frame (`0xA5 C2 11 D3` + 48×`Float32LE` + `0x5A`) | Mock received `POST /api/devices/ingest/samples` (`hasSecretMatch: true`, `source: "NODERED"`, `sampleRateSps: 500`, `montage: "neurolink6"`, `samplesCount: 6`, `firstSampleLen: 8`) |

### 5.2 Boot Run 2 (Empty `NODERED_INGEST_SECRET`, Non-Prod Fail-Closed) & Cleanup

| Verification Check | Observed Result |
| :--- | :--- |
| Boot Run 2 Startup | `Node-RED version: v5.0.12`, `missingNodesCount: 0`, `flowErrorsCount: 0` |
| Boot Run 2 HTTP Endpoints | `GET /`: `404` (`editorDisabled: true`); `GET /gateway/status`: `503 NODERED_INGEST_SECRET_UNCONFIGURED`; `POST /device/command`: `503 NODERED_INGEST_SECRET_UNCONFIGURED` |
| Cleanup & Host Invariance | `temp_removed=True`, `leftover_nodered=0`, `TCP_1880_LISTEN=False` (1 OS `TimeWait` entry, `OwningProcess=0`), `TCP_5432=False`, `PG_PROC=0`, `git status --short` unchanged (`111`), all 4 baseline SHA-256 hashes unchanged |

---

## 6. Assumptions / Hypotheses

- **H1 (`start_unified_server.py` 12-second delay):** Because `start_unified_server.py:728-731` omits `x-nodered-secret` when polling `/gateway/status`, Node-RED startup via the unified launcher is expected to stall for the full 12-second `nr_deadline` before `is_port_open("127.0.0.1", 1880)` succeeds (observed by static trace; launcher itself was not executed in DEP-2A).
- **H2 (`fn-eval-alerts` silent drop under `node-red@5.0.12`):** Detailed in [`PHASE5D_DEP2A_TELEMETRY_MONITORING_GAP_ANALYSIS.md`](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2a/PHASE5D_DEP2A_TELEMETRY_MONITORING_GAP_ANALYSIS.md), the failure of `ws-in-alerts` → `fn-eval-alerts` to deliver `POST /api/devices/ingest/alert` within 4s during Boot Run 1 (despite `flowErrorsCount: 0` and clean `vm` syntax) is hypothesized to stem from multi-listener dispatch behavior on shared `ws-listener-hw` or downstream `sw-alert-severity` / array-return handling in Node-RED 5.0.12.

---

## 7. Recommendations

1. **Provision Node-RED Runtime in Target Environment (Non-Blocking for Direct `:4000` Dev):** Install `node-red@5.0.12` (or pin in `node_red/package.json` / container image) before enabling the `:1880` gateway in staging/production, or explicitly launch with `--no-nodered` when using direct `:4000/ws/hardware`.
2. **Fix `start_unified_server.py` Readiness Probe:** Pass `NODERED_INGEST_SECRET` in `x-nodered-secret` when polling `/gateway/status` (or treat HTTP `401`/`503` as proof that Node-RED HTTP listener is alive instead of waiting 12s to fall back to `is_port_open`).
3. **Pass `NODERED_INGEST_SECRET` & `NODERED_CREDENTIAL_SECRET` Explicitly:** Ensure deployment orchestration injects both secrets into the Node-RED process environment (since `start_unified_server.py` does not parse `server/.env` into `os.environ` for Node-RED).
4. **Investigate & Fix `ws-in-alerts` / `fn-eval-alerts` Live Dispatch:** Do not rely on Node-RED `tab-edge-ai-alerts` for clinical alert delivery until live `node-red@5.0.12` alert emission is reproduced and fixed (Express `ingestTelemetry` currently provides the working debounced alert path).
