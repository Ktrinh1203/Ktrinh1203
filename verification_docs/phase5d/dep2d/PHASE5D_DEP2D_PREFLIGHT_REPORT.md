# Phase 5D-DEP-2D — Stage A Preflight Report

> **FINAL GATE: `NOT READY`** *(Honest Gate per Section 15: significant recovery defects [`DEFECT-G1`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L70), `DEFECT-H7`, `DEFECT-G2`, plus [`DEFECT-D1`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L284-L325), `DEFECT-E2`, [`DEFECT-F-SWEEP`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1302), [`DEFECT-F-CLOSE`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L58), [`DEFECT-BIND`](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21), [`DEFECT-STATE-BOOT`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41), and [`DEFECT-CM08`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L20); **zero repo source edits performed in DEP-2D**.)*
>
> **Canonical Filename Compliance:** This document fulfills Stage A (`PHASE5D_DEP2D_STAGE_A_PREFLIGHT.md`) using the Section 14 canonical filename `PHASE5D_DEP2D_PREFLIGHT_REPORT.md`.

---

## 1. Scope Exclusions & Non-Goals

- **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** (`0` physical ESP32-ADS1299 boards connected; only 6 Bluetooth virtual COM ports detected: `COM3`, `COM4`, `COM7`, `COM8`, `COM9`, `COM10`).
- **`FIRMWARE COMPILATION: NOT PERFORMED`** (`pio`, `arduino-cli`, `g++`, and `gcc` are not installed on the workstation).
- **`DOCKER BUILD: NOT PERFORMED`** (`dockerAvailable: false`).
- **`0` clinical/diagnostic claims** are made from synthetic EEG payloads or synthetic alerts generated during verification.

---

## 2. Git Baseline & DEP-2C Manifest Integrity

Verified by Stage A Auditor A ([dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L1-L67)):

- **Repository:** `D:\Antigravity\Neurolink_V1.1`
- **Branch & HEAD:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`
- **Staged Diff (`git diff --cached`):** Empty (`0` staged files)
- **Working Tree (`git status --short`):** `statusShortCount=126` (pre-docs baseline; `0` repo mutations, commits, or pushes during DEP-2D)
- **DEP-2C Verification Docs:** `9/9` present in [dep2c/](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2c/PHASE5D_DEP2C_FINAL_GATE.md) (`APPROVED WITH RESTRICTIONS`)
- **DEP-2C Change Manifest ([PHASE5D_DEP2C_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2c/PHASE5D_DEP2C_CHANGE_MANIFEST.json)):** **`17/17` files matched (`HASH_MISMATCHES=0`)**, covering `14` modified files and `3` created files ([dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L61-L257)).

---

## 3. Toolchain & Runtime Dependency Inventory

| Component | Detected Version / Location | Preflight Finding | Evidence Anchor |
| :--- | :--- | :--- | :--- |
| Node.js / npm | `v24.22.1` / `11.19.1` | Available for Express & isolated Node-RED | [dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L259-L260) |
| Node-RED | Global absent; `5.0.12` installed isolated in runtime temp dir | `node_red/package.json` present; isolated install required | [dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L375-L384) |
| Python `.venv` (qEEG) | Python `3.15.2`, FastAPI `0.165.0`, uvicorn `0.54.0`, scikit-learn `1.9.1`, numpy `2.5.5`, scipy `1.18.1`, joblib `1.6.0`, pandas `3.1.1`, pydantic `2.14.4` | Imports cleanly (`qeeg_import_ok: true`); emits `InconsistentVersionWarning` (`1.8.0` -> `1.9.1`) on `RobustScaler` & `LogisticRegression` | [dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L265-L291) |
| PostgreSQL Binaries | System `16.16` in `C:\Program Files\PostgreSQL\16\bin\`; `@embedded-postgres/windows-x64` **`16.14`** native binaries | `C:\Program Files\PostgreSQL\16\share\postgres.bki` absent on host, so `initdb` used `@embedded-postgres` (`16.14`) | [dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L294-L339) |
| Docker & Compilers | Docker `false`; `pio`, `arduino-cli`, `g++`, `gcc` all `false` | Excluded from DEP-2D execution scope | [dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L292-L374) |
| Prisma Schema | `9` migration folders (latest `20261225183000_add_eeg_governance_and_communities`) | Deployed cleanly to isolated DB `pbl4_web_dep2d_test` (`43` public tables) | [dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L450-L461) |

---

## 4. Safety, Isolation & State-Store Guardrails

1. **Port & Process Isolation ([dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L386-L413)):**
   - Pre-flight TCP checks confirmed `0` listeners on production/dev ports (`1880`, `4000`, `8001`, `5432`) and isolated test ports (`11880`, `14000`, `18001`, `15432`).
   - `0` running `postgres`, `node-red`, or `uvicorn` processes; `server/data/db/postmaster.pid` absent (`false`).
2. **F-001 Guard & JSON State Integrity:**
   - `STATE_STORE_BACKEND` unset in host environment (`<unset>`).
   - `F-001` opt-in & production guard verified intact at [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) (`POSTGRES_BACKEND_OPT_IN_REQUIRED`, `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`).
   - Baseline JSON state files verified on disk (and confirmed identical post-run in Stage K):
     - [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json): `4,976` bytes, SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`
     - [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json): `4,064` bytes, SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`
3. **Environment Variable Audit (Names Only — Zero Secret Values Logged):**
   - `server/.env` defines `NODE_ENV`, `PORT`, `DATABASE_URL`, `TEST_DATABASE_URL`, `CORS_ORIGINS`, `SESSION_TTL_DAYS`, `BCRYPT_ROUNDS`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `QEEG_SERVICE_URL` ([dep2d_preflight_a.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_a.json#L416-L428)).
   - Express uses cookie session (`pbl4_sid`) + PostgreSQL `Session` table + `X-CSRF-Token`, not JWT ([dep2d_preflight_b.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_b.json#L58-L60)).

---

## 5. Static Contract Audit (`CM-01` – `CM-11` & Structural Defects)

Auditor B ([dep2d_preflight_b.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_b.json#L321-L388)) identified `11` contract mismatches/risks prior to runtime execution:

| ID | Severity | Area | Verified Code Finding |
| :--- | :--- | :--- | :--- |
| `CM-01` / `DEFECT-BIND` | MEDIUM | Express Bind Host | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) calls `app.listen(env.PORT, ...)` without a host argument or `HOST` env var, binding to all interfaces instead of `127.0.0.1` *(aligned with runtime risk matrix across Manifest/Final Gate/Packaging/Regression docs)*. |
| `CM-02` / `DEFECT-STATE-BOOT` | MEDIUM | State-Store Boot Disk Write | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41) unconditionally instantiates [JsonEegDatasetRepository](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L235-L238) and [JsonCommunityRepository](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L246-L249) even in `postgres` mode; if `NODE_ENV !== 'test'` and JSON files are missing, constructors write seed snapshots to disk *(aligned with runtime risk matrix)*. |
| `CM-03` | HIGH | Node-RED HTTP Timeout Env | [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L88) reads `NODERED_HTTP_TIMEOUT_MS` (not `NODERED_HTTP_REQUEST_TIMEOUT_MS`). |
| `CM-04` / `DEFECT-F-SWEEP` | MEDIUM | `inj-ttl-sweep` Static Repeat | [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1289) hardcodes `"repeat": "5"`, ignoring `NODERED_TTL_SWEEP_MS` / `global.ttlSweepMs` in [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L75). |
| `CM-05` | HIGH | `NEUROLINK_QEEG_URL` Target | `fn-buffer-epoch` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L464)) sends `x-nodered-secret` to `${qeegBaseUrl}/api/qeeg/analyze-csv`. FastAPI requires `X-Qeeg-Internal-Token` ([app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L247-L254)) and returns `401`/`503` if targeted directly. |
| `CM-06` | MEDIUM | `QEEG_INTERNAL_TOKEN` Default | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L47) defaults `QEEG_INTERNAL_TOKEN` to `''` in dev/test, whereas Python returns `503 QEEG_INTERNAL_TOKEN_UNCONFIGURED`, causing Express to fall back silently to `ts_dsp_fallback`. |
| `CM-07` | MEDIUM | CSV Min Lines & Silent Fallback | Python requires `>=32` CSV lines (`400` if fewer); TS fallback requires `>=16` lines. [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L141-L185) `proxyJson()` returns `null` on any `!res.ok` (tested further in Stage E as `DEFECT-E2`). |
| `CM-08` / `DEFECT-CM08` | LOW | `deviceCode` Schema Divergence | [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L16) `createDeviceSchema` restricts to `^[A-Za-z0-9_-]{3,40}$` (no dots, max 40), whereas `deviceCodeSchema` ([devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L6)) and [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4) allow dots up to 64 chars. |
| `CM-09` | LOW | Snake-Case & ACK Narrowing | `fn-decode-esp32` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)) accepts only `ACKNOWLEDGED` / `FAILED` (max 128 chars vs Express 120) and inspects snake_case telemetry keys (`rate_sps`, `ai_state`, `vbat_mv`, `loff_p`). |
| `CM-10` | LOW | Dual Alert Evaluation | `sw-gateway-route` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824)) fans telemetry concurrently to `/ingest/telemetry` and `fn-eval-alerts` -> `/ingest/alert` (reproduced as race `DEFECT-D1` in Stage D `task-90`). |
| `CM-11` | LOW | Command Route Naming & Volatility | Dispatch uses singular `POST /api/devices/:id/command` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L209)), status uses plural `GET /api/devices/:id/commands/:commandId` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L196)), and `CommandTracker` is in-memory only ([device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L142-L510)). |

**Stage H Cleanup Caveat:** `EegAccessAuditLog` enforces an append-only PostgreSQL trigger blocking `UPDATE`/`DELETE` and `ON DELETE RESTRICT` foreign keys to `EegDataset` and `User` ([dep2d_preflight_b.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_preflight_b.json#L402-L405)).

---

## 6. Preflight Verdict

Stage A Preflight passed all workspace integrity and isolation prerequisites, allowing isolated Waves 2–3 runtime execution on `127.0.0.1` (`15432`, `18001`, `14000`, `11880`). However, the static findings (`DEFECT-BIND`, `DEFECT-STATE-BOOT`, `DEFECT-F-SWEEP`) together with runtime defects uncovered in Stages D, E, G, and H (`DEFECT-D1`, `DEFECT-E2`, `DEFECT-G1`, `DEFECT-H7`) mandate a final DEP-2D gate of **`NOT READY`**.
