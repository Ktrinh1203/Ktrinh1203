# Phase 5D-DEP-2A: Exhaustive `node_red/flows.json` Flow Inventory

> **FINAL GATE: `APPROVED WITH RESTRICTIONS`**  
> **Target File:** [`node_red/flows.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) (`34,791` bytes, SHA-256 `29013ed89f24a85a9335a6129048e9964a4beba45e5eecd6228210335c274e97`)  
> **Audit Scope:** Strictly read-only parse of all `45` JSON entries (`00`–`44`) cross-checked against [`server/src/modules/devices/devices.schemas.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts), [`server/src/modules/devices/devices.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts), and [`server/src/modules/qeeg/qeeg.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts).

---

## 1. Verified Facts — Aggregate Composition & Node-Type Audit

| Metric | Count / Value | Verification Detail |
| :--- | :---: | :--- |
| Total Entries in `flows.json` | **`45`** | Indices `00`–`44` |
| Disabled Entries (`d: true` or `disabled: true`) | **`0`** | `D_TRUE: []` |
| Third-Party / Contrib Palette Nodes | **`0`** | 100% built-in Node-RED core nodes |
| Hardcoded Secret Fallbacks (`flows.json` & `settings.js`) | **`0`** | All 7 `function` nodes fail closed on empty `global.get("ingestSecret")` |
| `tab` | `4` | `tab-esp32-gateway`, `tab-edge-ai-alerts`, `tab-qeeg-epoch`, `tab-esp32-simulator` |
| `websocket-listener` | `1` | `ws-listener-hw` (`/ws/hardware`, `wholemsg: "false"`) |
| `comment` | `4` | One overview comment per tab |
| `websocket in` | `3` | `ws-in-gateway`, `ws-in-alerts`, `ws-in-epoch` (all bound to `ws-listener-hw`) |
| `function` | `7` | `fn-decode-esp32`, `fn-build-cmd`, `fn-gateway-status`, `fn-eval-alerts`, `fn-buffer-epoch`, `fn-wrap-epoch`, `fn-sim-generator` |
| `switch` | `2` | `sw-gateway-route`, `sw-alert-severity` |
| `http request` | `9` | All `method: "POST"`, `url: ""`, `headers: []`, `ret: "obj"`, `senderr: false`, default timeout |
| `debug` | `6` | 5 `active: true`, 1 `active: false` (`dbg-samples-resp`) |
| `http in` | `2` | `POST /device/command`, `GET /gateway/status` |
| `websocket out` | `1` | `ws-out-cmd` (`ws-listener-hw`) |
| `http response` | `2` | `http-resp-cmd`, `http-resp-status` |
| `inject` | `4` | `inj-flush-epoch`, `inj-sim-normal`, `inj-sim-stroke`, `inj-sim-battery` |
| Absent Node Types (`mqtt`, `tcp`, `udp`, `serial`, `catch`, `status`, `ui_*`) | **`0`** | Confirmed `0` occurrences across all 45 entries |

---

## 2. Verified Facts — Exhaustive 45-Entry Flow Table (Indices `00`–`44`)

| # | Node ID | Type | Tab (`z`) / Config | Name / Label / Route | Out | Wires / Target IDs | Status & Assessment |
| :---: | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| `00` | `tab-esp32-gateway` | `tab` | `—` | `ESP32 Hardware Gateway` (`disabled: false`) | `—` | `—` | `complete` |
| `01` | `tab-edge-ai-alerts` | `tab` | `—` | `Edge AI & Alert Router` (`disabled: false`) | `—` | `—` | `partial` (live `fn-eval-alerts` did not emit in `node-red@5.0.12`) |
| `02` | `tab-qeeg-epoch` | `tab` | `—` | `qEEG Epoch Forwarder` (`disabled: false`) | `—` | `—` | `partial` (no HTTP error guard; SPS decimation mislabel) |
| `03` | `tab-esp32-simulator` | `tab` | `—` | `ESP32 Test Simulator` (`disabled: false`) | `—` | `—` | `complete` |
| `04` | `ws-listener-hw` | `websocket-listener` | `—` | `path: "/ws/hardware"`, `wholemsg: "false"` | `—` | `—` | `partial` (3 `websocket in` listeners share 1 config node) |
| `05` | `cmt-gateway-overview` | `comment` | `tab-esp32-gateway` | `ESP32-ADS1299 v3 Gateway: Binary 197B...` | `—` | `[]` | `complete` |
| `06` | `ws-in-gateway` | `websocket in` | `tab-esp32-gateway` | `ESP32 WS /ws/hardware` (`ws-listener-hw`) | `—` | `[["fn-decode-esp32"]]` | `complete` |
| `07` | `fn-decode-esp32` | `function` | `tab-esp32-gateway` | `Decode 197B Binary & JSON Telemetry` | `1` | `[["sw-gateway-route"]]` | `partial` (aligned-only 197B parse; no WS disconnect/offline hook) |
| `08` | `sw-gateway-route` | `switch` | `tab-esp32-gateway` | `Route Telemetry vs Samples` (`msg.topic`: `"telemetry"` \| `"samples"`) | `2` | `[["http-post-telemetry"], ["http-post-samples"]]` | `complete` |
| `09` | `http-post-telemetry` | `http request` | `tab-esp32-gateway` | `POST /api/devices/ingest/telemetry` (`url: ""`, `senderr: false`) | `—` | `[["dbg-telemetry-resp"]]` | `partial` (no explicit timeout, no `catch` node) |
| `10` | `http-post-samples` | `http request` | `tab-esp32-gateway` | `POST /api/devices/ingest/samples` (`url: ""`, `senderr: false`) | `—` | `[["dbg-samples-resp"]]` | `partial` (no explicit timeout, no `catch` node) |
| `11` | `dbg-telemetry-resp` | `debug` | `tab-esp32-gateway` | `Telemetry Ingest Ack` (`active: true`) | `—` | `[]` | `complete` |
| `12` | `dbg-samples-resp` | `debug` | `tab-esp32-gateway` | `Samples Ingest Ack` (`active: false`) | `—` | `[]` | `complete` |
| `13` | `http-in-cmd` | `http in` | `tab-esp32-gateway` | `POST /device/command` | `—` | `[["fn-build-cmd"]]` | `complete` |
| `14` | `fn-build-cmd` | `function` | `tab-esp32-gateway` | `Build ESP32 CLI Command` | `2` | `[["ws-out-cmd"], ["http-resp-cmd"]]` | `partial` (blind broadcast; returns 200 without connected-client or ACK check) |
| `15` | `ws-out-cmd` | `websocket out` | `tab-esp32-gateway` | `Push CLI to /ws/hardware` (`ws-listener-hw`) | `—` | `[]` | `partial` (broadcasts to all clients; no `_session` / `deviceCode` routing) |
| `16` | `http-resp-cmd` | `http response` | `tab-esp32-gateway` | `HTTP Command Response` | `—` | `[]` | `complete` |
| `17` | `http-in-status` | `http in` | `tab-esp32-gateway` | `GET /gateway/status` | `—` | `[["fn-gateway-status"]]` | `complete` |
| `18` | `fn-gateway-status` | `function` | `tab-esp32-gateway` | `Format Gateway Status JSON` | `1` | `[["http-resp-status"]]` | `complete` |
| `19` | `http-resp-status` | `http response` | `tab-esp32-gateway` | `HTTP Status Response` | `—` | `[]` | `complete` |
| `20` | `cmt-alerts-overview` | `comment` | `tab-edge-ai-alerts` | `Clinical Safety Rules: STROKE_ALERT...` | `—` | `[]` | `complete` |
| `21` | `ws-in-alerts` | `websocket in` | `tab-edge-ai-alerts` | `ESP32 Telemetry Stream` (`ws-listener-hw`) | `—` | `[["fn-eval-alerts"]]` | `partial` (failed to trigger downstream POST in live `5.0.12` run) |
| `22` | `fn-eval-alerts` | `function` | `tab-edge-ai-alerts` | `Evaluate Edge AI, Battery & Lead-Off Rules` | `1` | `[["sw-alert-severity"]]` | `partial` (duplicate alert path vs Express; `LOW_BATTERY` severity mismatch; live fail) |
| `23` | `sw-alert-severity` | `switch` | `tab-edge-ai-alerts` | `Split CRITICAL vs WARNING` (`msg.topic == "CRITICAL"` \| `else`) | `2` | `[["http-post-alert-crit"], ["http-post-alert-warn"]]` | `complete` |
| `24` | `http-post-alert-crit` | `http request` | `tab-edge-ai-alerts` | `POST CRITICAL Alert -> Express` (`url: ""`, `senderr: false`) | `—` | `[["dbg-alert-crit"]]` | `partial` (no explicit timeout, no `catch` node) |
| `25` | `http-post-alert-warn` | `http request` | `tab-edge-ai-alerts` | `POST WARNING Alert -> Express` (`url: ""`, `senderr: false`) | `—` | `[["dbg-alert-warn"]]` | `partial` (no explicit timeout, no `catch` node) |
| `26` | `dbg-alert-crit` | `debug` | `tab-edge-ai-alerts` | `CRITICAL Alert Log` (`active: true`) | `—` | `[]` | `complete` |
| `27` | `dbg-alert-warn` | `debug` | `tab-edge-ai-alerts` | `WARNING Alert Log` (`active: true`) | `—` | `[]` | `complete` |
| `28` | `cmt-epoch-overview` | `comment` | `tab-qeeg-epoch` | `Rolling 4s Epoch Buffer...` | `—` | `[]` | `complete` |
| `29` | `ws-in-epoch` | `websocket in` | `tab-qeeg-epoch` | `ESP32 Binary Stream` (`ws-listener-hw`) | `—` | `[["fn-buffer-epoch"]]` | `complete` |
| `30` | `inj-flush-epoch` | `inject` | `tab-qeeg-epoch` | `Flush Buffered Epoch Now` (`topic: "flush"`, `payload: "flush"`) | `—` | `[["fn-buffer-epoch"]]` | `complete` |
| `31` | `fn-buffer-epoch` | `function` | `tab-qeeg-epoch` | `Buffer 8-Ch EEG -> 4s CSV Epoch` | `1` | `[["http-post-qeeg-csv"]]` | `partial` (mislabeled `sampleRateSps` when ESP32 decimates `>500 SPS`) |
| `32` | `http-post-qeeg-csv` | `http request` | `tab-qeeg-epoch` | `POST /api/qeeg/analyze-csv` (`url: ""`, `senderr: false`) | `—` | `[["fn-wrap-epoch"]]` | `partial` (forwards 4xx/5xx directly to `fn-wrap-epoch`, no timeout) |
| `33` | `fn-wrap-epoch` | `function` | `tab-qeeg-epoch` | `Package Epoch + qEEG Result` | `1` | `[["http-post-ingest-epoch"]]` | `partial` (no `msg.statusCode >= 400` guard; fails Zod if non-object) |
| `34` | `http-post-ingest-epoch` | `http request` | `tab-qeeg-epoch` | `POST /api/devices/ingest/epoch` (`url: ""`, `senderr: false`) | `—` | `[["dbg-epoch-resp"]]` | `partial` (no explicit timeout, no `catch` node) |
| `35` | `dbg-epoch-resp` | `debug` | `tab-qeeg-epoch` | `Epoch Persisted Ack` (`active: true`) | `—` | `[]` | `complete` |
| `36` | `cmt-sim-overview` | `comment` | `tab-esp32-simulator` | `One-Click Hardware Pipeline Demo...` | `—` | `[]` | `complete` |
| `37` | `inj-sim-normal` | `inject` | `tab-esp32-simulator` | `Sim: Normal Sinusoidal EEG` (`payload: "normal"`) | `—` | `[["fn-sim-generator"]]` | `complete` |
| `38` | `inj-sim-stroke` | `inject` | `tab-esp32-simulator` | `Sim: Acute Stroke Alert` (`payload: "stroke_alert"`) | `—` | `[["fn-sim-generator"]]` | `complete` |
| `39` | `inj-sim-battery` | `inject` | `tab-esp32-simulator` | `Sim: Critical Battery 3.38V` (`payload: "low_battery"`) | `—` | `[["fn-sim-generator"]]` | `complete` |
| `40` | `fn-sim-generator` | `function` | `tab-esp32-simulator` | `Synthesize ESP32 Telemetry + 8ch Waveforms + Alerts` | `3` | `[["http-sim-telemetry"], ["http-sim-samples"], ["http-sim-alert"]]` | `complete` |
| `41` | `http-sim-telemetry` | `http request` | `tab-esp32-simulator` | `POST Telemetry -> :4000` (`url: ""`, `senderr: false`) | `—` | `[["dbg-sim-out"]]` | `partial` (no explicit timeout, no `catch` node) |
| `42` | `http-sim-samples` | `http request` | `tab-esp32-simulator` | `POST 8ch Samples -> :4000` (`url: ""`, `senderr: false`) | `—` | `[["dbg-sim-out"]]` | `partial` (no explicit timeout, no `catch` node) |
| `43` | `http-sim-alert` | `http request` | `tab-esp32-simulator` | `POST Clinical Alert -> :4000` (`url: ""`, `senderr: false`) | `—` | `[["dbg-sim-out"]]` | `partial` (no explicit timeout, no `catch` node) |
| `44` | `dbg-sim-out` | `debug` | `tab-esp32-simulator` | `Simulator Response` (`active: true`) | `—` | `[]` | `complete` |

---

## 3. Verified Facts — Function Node Summaries & Dynamic HTTP Request Config

### 3.1 Function Nodes (`7` Total)

1. **`fn-decode-esp32` ([`flows.json:70`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)):** Reads `global.get("neurolinkApiUrl" | "ingestSecret" | "defaultDeviceCode" | "hwActiveDeviceCode" | "hwLastRateSps")`. Fails closed (`node.warn` + `return null`) when `!secret`. For binary buffers starting with `0xA5 C2 11 D3 ... 0x5A` (`>=197` bytes), loops `offset += 197` extracting `6 × 8` `Float32LE` microvolt samples (`toFixed(3)`), emits `msg.topic = "samples"` to `POST /api/devices/ingest/samples` (`montage: "neurolink6"`, `source: "NODERED"`). Otherwise parses JSON telemetry (`Object`, `Buffer`, or `{...}` string; catches `JSON.parse` error), persists `hwActiveDeviceCode` and `hwLastRateSps` to global context, and emits `msg.topic = "telemetry"` to `POST /api/devices/ingest/telemetry`. Sets `x-nodered-secret` and `Content-Type: application/json`.
2. **`fn-build-cmd` ([`flows.json:222`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L222)):** Handles `POST /device/command`. Checks `global.get("ingestSecret")` (`503 NODERED_INGEST_SECRET_UNCONFIGURED` if empty), checks `msg.req.headers["x-nodered-secret"] === expectedSecret` (`401 UNAUTHORIZED_NODERED_REQUEST` if invalid — note middleware in `settings.js` also checks via `timingSafeEqual` upstream), validates `body.command` is a non-empty trimmed string `<= 128` chars (`400 Invalid or missing command`). On success, sends `{ payload: command }` to `ws-out-cmd` (output 1, no `_session` lock) and `200 { ok: true, forwarded: true, command, deviceCode }` to `http-resp-cmd` (output 2).
3. **`fn-gateway-status` ([`flows.json:284`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L284)):** Handles `GET /gateway/status`. Enforces same `503`/`401` secret checks, initializes `flow.get("startedAt")`, returns `200 { status: "online", runtime: "Node-RED", targetApi, wsPath: "/ws/hardware", defaultDeviceCode, uptimeSec }`.
4. **`fn-eval-alerts` ([`flows.json:340`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L340)):** Ignores 197B binary frames (`0xA5 C2 11 D3`). Parses JSON telemetry, fails closed on empty `ingestSecret`, evaluates `ai_state === "STROKE_ALERT"` (`CRITICAL`), `0 < vbat_mv < 3450` (`CRITICAL` if `< 3350`, else `WARNING`), and `loff_p > 0` (`WARNING` / `LEAD_OFF`). Applies 30s per-`deviceCode:code` debounce in `flow.get("alertDebounce")` and returns `[outgoing]` (array of alert messages with `topic = severity`, `url = apiUrl + "/api/devices/ingest/alert"`, `x-nodered-secret`).
5. **`fn-buffer-epoch` ([`flows.json:527`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L527)):** Fails closed on empty `ingestSecret`. Accumulates 197B binary 8-ch frames in `flow.get("epochBuffer")` until `max(250, round(sampleRateSps * 4))` samples (or `>= 64` when `msg.topic === "flush"`), trimming overflow `> 2 × targetSamples`. Builds `F3,F4,C3,C4,O1,O2,T3,T4` CSV, saves `msg._epochMeta`, and outputs `POST /api/qeeg/analyze-csv` (`clinicalCategory: "HARDWARE_BCI"`).
6. **`fn-wrap-epoch` ([`flows.json:571`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L571)):** Fails closed on empty `ingestSecret`. Combines `msg._epochMeta` with `msg.payload` (as `qeegResultJson`) and outputs `POST /api/devices/ingest/epoch`.
7. **`fn-sim-generator` ([`flows.json:729`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L729)):** Fails closed on empty `ingestSecret`. Generates 250×8 synthetic EEG samples @ 500 Hz + telemetry + conditional alert (`stroke_alert` -> `CRITICAL`, `low_battery` -> `WARNING` at `3380 mV`) across 3 outputs to `POST /api/devices/ingest/{telemetry,samples,alert}`.

### 3.2 Dynamic URLs, Headers, & Missing Timeouts / Error Paths

- All **9** `http request` nodes configure `url: ""`, `headers: []`, `method: "POST"`, `ret: "obj"`, `paytoqs: "ignore"`, and `senderr: false` — relying entirely on upstream `function` nodes to set `msg.url` and `msg.headers["x-nodered-secret"]`.
- **0** `http request` nodes set an explicit HTTP request timeout property (relying on Node-RED's default ~120s timeout), and **0** `catch` or `status` nodes exist anywhere in `flows.json`.
- **0** nodes handle `command acknowledgement`, `command failure`, or `device offline` heartbeat expiry.

---

## 4. Verified Facts — Zod Schema & Payload Mismatch Audit

| Flow Node(s) | Express Target & Schema | Compatibility & Defect Analysis |
| :--- | :--- | :--- |
| `fn-eval-alerts` | `POST /api/devices/ingest/alert` ([`ingestAlertSchema`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L109-L115)) | **Schema passes, but 3 functional defects:** (1) [`ingestTelemetry`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L470-L502) already creates 30s-debounced `STROKE_ALERT`/`LOW_BATTERY`/`LEAD_OFF` rows, whereas `ingestAlert` ([`L583-L620`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L583-L620)) has **no debounce** — creating duplicate alert rows when both paths fire; (2) `LOW_BATTERY` `< 3350 mV` emits `CRITICAL` from Node-RED vs `WARNING` from `ingestTelemetry`; (3) Failed to emit to mock within 4s in live `node-red@5.0.12` test. |
| `fn-buffer-epoch` | `POST /api/qeeg/analyze-csv` ([`analyzeCsvSchema`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L235-L241)) | **Decimation sample-rate mislabel & rate-limit hazard:** Firmware [`wifi_ws_link.h:183`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L183) decimates Wi-Fi WS frames to `<= 500 SPS`, but ESP32 JSON telemetry reports raw ADS1299 `rate_sps` (`1000`/`2000`/`4000`). `fn-decode-esp32` caches raw `rate_sps` into `hwLastRateSps`, so `fn-buffer-epoch` labels decimated `<= 500 Hz` waveforms as `1000–4000 Hz`. Also subject to `qeegComputeLimiter` (`30/min` at [`rateLimit.ts:41`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L41)). |
| `fn-wrap-epoch` | `POST /api/devices/ingest/epoch` ([`ingestEpochSchema`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L117-L131)) | **Unguarded HTTP errors:** `http-post-qeeg-csv` has `senderr: false` and wires 4xx/5xx responses directly to `fn-wrap-epoch`, which never checks `msg.statusCode >= 400`. If `/api/qeeg/analyze-csv` returns non-JSON text, `qeegResultJson: z.record(...)` (`L129`) rejects with `400 ZodError`; if it returns `{ error: ... }`, `fn-wrap-epoch` persists the error object as `qeegResultJson`. |
| `fn-decode-esp32` | `POST /api/devices/ingest/{samples,telemetry}` ([`L93-L107`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L93-L107)) | **Aligned-only binary framing & Zod field stripping:** Parses `offset += 197` aligned frames only and breaks on first mismatch (unlike [`hardware.ws.ts:176`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L176) byte-by-byte resync). Extra telemetry keys (`ble_id`, `ble_mode`, `ble_burst`, `low_power`) are silently stripped by Zod (`rawTelemetryFieldsSchema`). |
| `fn-sim-generator` | `/ingest/{telemetry,samples,alert}` | **Clean match:** 250×8 @ 500 Hz, telemetry, and alert payloads pass all Zod schemas cleanly. |

---

## 5. Assumptions / Hypotheses

- **H1 (4s Epoch Accumulation Timing):** Under normal 500 Hz streaming, `fn-buffer-epoch` requires `2,000` samples (`4s`) before emitting `POST /api/qeeg/analyze-csv`; because the isolated runtime test injected a single 6-sample frame, `fn-buffer-epoch` buffered it in memory and did not trigger `http-post-qeeg-csv` (consistent with `targetSamples = 2000`).
- **H2 (Live `fn-eval-alerts` Drop):** The failure of `ws-in-alerts` → `fn-eval-alerts` in live `node-red@5.0.12` is hypothesized to result from multi-listener dispatch on `ws-listener-hw` or Node-RED 5.0.12 array-message handling on `return [outgoing]` (detailed in the Gap Analysis doc).

---

## 6. Recommendations

1. **Remove Alert Duplication:** Either disable alert creation inside `tab-edge-ai-alerts` (relying on Express `ingestTelemetry` debounced alerts) or add server-side deduplication inside `devicesService.ingestAlert` and harmonize the `LOW_BATTERY` `< 3350 mV` severity (`WARNING` vs `CRITICAL`).
2. **Fix `sampleRateSps` Decimation Labeling:** Clamp `hwLastRateSps` to `<= 500` for Wi-Fi WS binary frames (`Math.min(rawRate, 500)` or derive from `rate <= 500 ? rate : 500` matching `wifi_ws_link.h:183`) before invoking `/api/qeeg/analyze-csv`.
3. **Add Error Guard in `fn-wrap-epoch` & `catch` Nodes:** Drop/log messages in `fn-wrap-epoch` when `msg.statusCode >= 400`, set explicit `msg.requestTimeout` (e.g., `5000` ms) on `http request` nodes, and wire a `catch` node per tab.
4. **Byte-Resync in `fn-decode-esp32` / `fn-buffer-epoch`:** Mirror `hardware.ws.ts:176` (`offset += 1` resync on header mismatch) so partial/concatenated frames are recovered cleanly.
