# Phase 5D-DEP-2D.1 — Stage A Root Cause Reassessment & Architecture Trace (Doc 1)

> **FINAL GATE:** `APPROVED WITH RESTRICTIONS`
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits, `0` pushes)
> **External Backup:** `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z` (`icacls` exit `0`, `21/21` verified match, `DEP2C_MATCH=17/17`)
> **Skill Applied:** `🛠️ [Sử dụng Kỹ năng: mermaid-expert] — Clean white-background, high-contrast Mermaid dependency diagrams with smooth basis curves`

---

## 1. Execution Status Taxonomy

| Status Category | Scope in DEP-2D.1 Stage A & Verification |
| :--- | :--- |
| **`PASS`** | Root cause verification across all `10` DEP-2D defects (`G1`, `H7`, `G2`, `D1`, `E2`, `F-SWEEP`, `F-CLOSE`, `STATE-BOOT`, `BIND`, `CM08`), zero-migration Prisma schema integrity (`9` migrations, `43` public tables, `migrateDeployStatus: "OK"`), external backup hash parity (`21/21`, `DEP2C_MATCH=17/17`), and live remediation re-verification (`dep2d1_live_results.json`). |
| **`FAIL`** | `0` software integration or unit gate failures post-remediation. |
| **`NOT EXECUTED`** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` · `FIRMWARE COMPILATION: NOT PERFORMED` · `DOCKER BUILD: NOT PERFORMED`. |
| **`BLOCKED`** | `0` software remediation blockers; hardware-in-the-loop, firmware build, and container build remain outside local workstation capability and constitute the operational restrictions on the final gate. |

---

## 2. Executive Summary

Phase 5D-DEP-2D identified **10 software defects** (`2 HIGH`, `1 MEDIUM/HIGH`, `6 MEDIUM`, `1 LOW`) across the Express backend (`server/`), Node-RED v5 gateway (`node_red/`), and FastAPI qEEG boundary. Stage A of Phase 5D-DEP-2D.1 re-inspected every defect anchor directly in source files prior to and following remediation:

1. **Zero-Migration Discipline Maintained:** All `10` remediations were engineered without altering [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L999-L1094) (`51,284` bytes, SHA-256 `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c`) or adding DDL migrations.
2. **Gateway & Protocol Hardening (`G1`, `F-SWEEP`, `F-CLOSE`, `CM08`):** Node-RED now emits a per-boot `gatewayBootId` UUID, schedules TTL sweeps dynamically from `NODERED_TTL_SWEEP_MS`, forwards instant WS-close disconnect events, and shares one canonical `DEVICE_CODE_REGEX` with Express and Prisma `VarChar(40)`.
3. **Database & Restart Resilience (`H7`, `G2`, `D1`, `BIND`, `STATE-BOOT`):** Express classifies Prisma connection errors into single-flight bounded recovery (`598ms` live recovery vs `40/40 P1017` in DEP-2D), exposes `/api/health/live` and `/api/health/ready`, reconciles stale device statuses on startup while minting boot-tagged command IDs (`EXPRESS_BOOT_TAG`), serializes alert debouncing via mutex + `pg_advisory_xact_lock`, defaults `HOST` to `127.0.0.1`, and eliminates JSON repository instantiation in `postgres` mode.
4. **Clinical Fail-Closed Boundary (`E2`):** `qeeg.routes.ts` discriminates `AUTH_ERROR` (`502 QEEG_UPSTREAM_AUTH_FAILED`) and `CLIENT_ERROR` (`4xx` passthrough) from genuine network/timeout unavailability, restricting `TS_DSP_FALLBACK` strictly to explicit opt-in (`QEEG_ALLOW_TS_FALLBACK=true`) under genuine upstream outage.

---

## 3. Full Defect Dependency Map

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
    subgraph GW["Node-RED Gateway Layer"]
        G1["DEFECT-G1 (HIGH)\nBoot Epoch & Seq Reset"]
        FSW["DEFECT-F-SWEEP (MED)\nDynamic TTL Interval"]
        FCL["DEFECT-F-CLOSE (MED)\nWS Close Disconnect"]
        CM08["DEFECT-CM08 (LOW)\nUnified deviceCode Regex"]
    end

    subgraph API["Express API & Protocol Layer"]
        G2["DEFECT-G2 (MED/HIGH)\nBoot Tag & Device Reconcile"]
        D1["DEFECT-D1 (MED)\nAlert Debounce Mutex + Lock"]
        E2["DEFECT-E2 (MED)\nqEEG Auth/Client Fail-Closed"]
    end

    subgraph INFRA["DB, Boot & Network Layer"]
        H7["DEFECT-H7 (HIGH)\nPrisma Recovery & Health"]
        BIND["DEFECT-BIND (MED)\nLoopback HOST Default"]
        SB["DEFECT-STATE-BOOT (MED)\nLazy State-Store Init"]
    end

    G1 -->|"Validates (gatewayBootId, sessionSeq)"| G2
    FCL -->|"Sends OFFLINE + WS_CLOSED"| G2
    FSW -->|"Evicts stale WS within TTL"| FCL
    CM08 -->|"Guards all WS & HTTP schemas"| G1
    D1 -->|"Shares PG $transaction pool"| H7
    G2 -->|"Startup reconcile uses PG"| H7
    SB -->|"Startup table probe"| H7
    E2 -->|"Independent HTTP/CB boundary"| BIND
```

---

## 4. Exact `file:line` Root-Cause Reassessment (All 10 Defects)

### 4.1 High-Severity Reliability Defects (`G1`, `H7`)

| Defect ID | Severity | Pre-Remediation Root Cause | Verified DEP-2D.1 Remediation Anchors |
| :--- | :--- | :--- | :--- |
| **`DEFECT-G1`** | **HIGH** | Node-RED `gwSessionSeq` started at `1` in RAM on every restart while Express compared bare scalars in `lastHeartbeatSessionSeqByDevice`, dropping valid post-restart heartbeats as `STALE_SESSION`. | [settings.js#L80](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L80), [#L187](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L187) (`gatewayBootId = crypto.randomUUID()`); [flows.json#L70](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [#L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200), [#L1308](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1308), [#L1364](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1364); [device-protocol.ts#L532-L662](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L532-L662) (`GatewayEpochTracker`); [devices.schemas.ts#L152](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L152), [#L167](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L167), [#L179](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L179); [devices.service.ts#L1128-L1213](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1128-L1213). |
| **`DEFECT-H7`** | **HIGH** | Singleton `PrismaClient` (`6.19.3`) retained dead TCP pool sockets after PostgreSQL restart (`40/40 P1017` HTTP 500s) and `/api/health` returned static `200 ok` without probing PostgreSQL. | [prisma.ts#L8-L291](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L8-L291) (`isPrismaConnectionError`, `probeDatabaseReady`, single-flight bounded `ensureDbRecovery`, `shutdownPrisma`); [errorHandler.ts#L37-L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L37-L45) (`503 DATABASE_UNAVAILABLE`); [app.ts#L133-L164](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L164) (`/api/health/live`, `/api/health/ready`, `/api/health`); [index.ts#L34-L66](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L34-L66). |

### 4.2 Medium/High & Medium Defects (`G2`, `D1`, `E2`, `F-SWEEP`, `F-CLOSE`, `STATE-BOOT`, `BIND`)

| Defect ID | Severity | Pre-Remediation Root Cause | Verified DEP-2D.1 Remediation Anchors |
| :--- | :--- | :--- | :--- |
| **`DEFECT-G2`** | **MED/HIGH** | Express restart wiped in-memory `CommandTracker` (`404` generic / `UNKNOWN_COMMAND_ID`) and left PG `HardwareDevice.status` stuck `STREAMING`/`ONLINE` (false online). | [device-protocol.ts#L5-L6](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L5-L6), [#L121-L126](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L121-L126), [#L191](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L191), [#L271-L280](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L271-L280) (`EXPRESS_BOOT_TAG`, `isFromPreviousBoot`, `UNKNOWN_OR_LOST_AFTER_RESTART`); [devices.service.ts#L972-L983](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L972-L983) (`reconcileDevicesOnStartup`), [#L1296-L1316](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1296-L1316) (`COMMAND_LOST_AFTER_RESTART`); [index.ts#L29-L43](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L29-L43). |
| **`DEFECT-D1`** | **MEDIUM** | Concurrent `sw-gateway-route` fan-out (`http-post-telemetry` + `fn-fanout-alerts` -> `/ingest/alert`) hit unlocked `deviceAlert.findFirst()` + `create()` TOCTOU race, producing `2` `STROKE_ALERT` rows from `1` frame. | [devices.service.ts#L62-L90](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L62-L90) (`withAlertLock`), [#L314-L380](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L314-L380) (`pg_advisory_xact_lock` inside `$transaction` in `createDebouncedAlert`); [flows.json#L821-L824](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L821-L824), [#L288-L306](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L288-L306). |
| **`DEFECT-E2`** | **MEDIUM** | `proxyJson()` collapsed upstream `401`/`403` and `400`/`422` into `null`, allowing silent `HTTP 200 ts_dsp_fallback` on invalid internal tokens or malformed CSVs. | [qeeg.routes.ts#L183-L338](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L183-L338) (`AUTH_ERROR`, `CLIENT_ERROR`, `UPSTREAM_ERROR`, `NETWORK_OR_TIMEOUT`, `CIRCUIT_OPEN`), [#L402-L416](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L402-L416), [#L637-L689](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L637-L689); [flows.json#L504-L520](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L504-L520). |
| **`DEFECT-F-SWEEP`** | **MEDIUM** | `inj-ttl-sweep` hardcoded `"repeat": "5"`, ignoring `NODERED_TTL_SWEEP_MS` (`7,764–9,991 ms` eviction vs `<= 8,000 ms` bound). | [settings.js#L55-L76](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L55-L76) (`clampInt` on `ttlSweepMs`), [#L182](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L182); [flows.json#L1275-L1342](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1342) (`inj-ttl-sweep` once-boot + `fn-ttl-scheduler` `setInterval` bounded `500–60,000ms`); [env.ts#L18-L25](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L18-L25), [#L66-L70](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L66-L70). |
| **`DEFECT-F-CLOSE`** | **MEDIUM** | Node-RED `/ws/hardware` had no WS-close listener, leaving closed sessions active until TTL sweep and causing in-flight commands to time out instead of failing with `DEVICE_DISCONNECTED`. | [flows.json#L1344-L1378](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1344-L1378) (`status-ws-gateway` -> `fn-ws-status` posting `status: "OFFLINE", disconnectReason: "WS_CLOSED"`); [devices.schemas.ts#L180](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L180); [devices.service.ts#L1236-L1238](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1236-L1238) (`commandTracker.failByDeviceDisconnect`). |
| **`DEFECT-STATE-BOOT`** | **MEDIUM** | `createStateStoreBundle()` was suspected of eager JSON repo instantiation in `postgres` mode; verified clean separation so `postgres` mode never instantiates JSON repos or writes disk seeds. | [state-store.registry.ts#L40-L62](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L62) (`case 'postgres':` instantiates only `PrismaEegDatasetRepository` and `PrismaCommunityRepository`); [index.ts#L22-L27](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L22-L27). |
| **`DEFECT-BIND`** | **MEDIUM** | `app.listen(env.PORT)` bound all network interfaces (`0.0.0.0`/`::`) without a `HOST` configuration setting. | [env.ts#L29](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29) (`HOST: z.string().trim().min(1).default('127.0.0.1')`); [index.ts#L47-L54](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L47-L54) (`app.listen(env.PORT, env.HOST, ...)`); [.env.example#L8](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example#L8). |

### 4.3 Low-Severity Contract Drift (`CM08`)

| Defect ID | Severity | Pre-Remediation Root Cause | Verified DEP-2D.1 Remediation Anchors |
| :--- | :--- | :--- | :--- |
| **`DEFECT-CM08`** | **LOW** | `createDeviceSchema`, ingest schemas, gateway auth/heartbeat/ACK schemas, Node-RED, and Prisma `VarChar(40)` had inconsistent regex/length bounds (`2–64` vs `3–40`, dot allowances). | [device-protocol.ts#L4](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L4) (`DEVICE_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/`), [#L112-L119](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L112-L119); [devices.schemas.ts#L4-L14](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L4-L14), [#L98](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L98), [#L104](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L104), [#L114](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L114), [#L122](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L122), [#L150](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L150), [#L158](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L158), [#L176](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L176); [settings.js#L78-L79](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L78-L79), [#L185-L186](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L185-L186); [schema.prisma#L1003](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1003) (`@db.VarChar(40)`). |

---

## 5. Zero-Migration Confirmation

Evidence from [PHASE5D_DEP2D1_BACKUP_MANIFEST.json#L363-L384](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d1/PHASE5D_DEP2D1_BACKUP_MANIFEST.json#L363-L384) and live database provisioning in `dep2d1_live_results.json` confirms zero schema or state-file drift:

| Check Item | Observed Evidence | Verdict |
| :--- | :--- | :---: |
| `server/prisma/schema.prisma` SHA-256 | `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c` (`51,284` bytes, listed in `protectedUntouchedBaselines`) | **`PASS`** |
| Live PostgreSQL Version | `16.14` (`127.0.0.1:15432`) | **`PASS`** |
| Applied Prisma Migrations | `9` (`migrateDeployStatus: "OK"`, `0` new migrations) | **`PASS`** |
| Public Tables Count | `43` (identical to DEP-2D Stage H1 baseline) | **`PASS`** |
| Protected JSON State Files | `eeg_datasets.json` (`4,976` bytes) and `communities.json` (`4,064` bytes) untouched | **`PASS`** |

---

## 6. Risks & Rollback Plan

| Risk Area | Technical Risk | Mitigation / Rollback Procedure |
| :--- | :--- | :--- |
| **In-Memory Volatile State Across Express Restart** | `GatewayEpochTracker`, `CommandTracker`, `sampleRingBuffers`, and `pythonDownUntil` remain in-memory. Express restarts require `COMMAND_LOST_AFTER_RESTART` handling on pre-restart command IDs (`G2` restriction). | Future `DeviceCommand` PostgreSQL table blueprint documented in Doc 5 (`PHASE5D_DEP2D1_COMMAND_RECOVERY_REPORT.md`). |
| **Node-RED `status` Node Multi-Client Limitation** | `fn-ws-status` triggers bulk offline eviction when WS client count drops to `0`; multi-device partial drops rely on `fn-ttl-sweep` (`F-SWEEP`) when `clientCount > 0`. | Documented as an operational restriction; both `status-ws-gateway` and dynamic `fn-ttl-scheduler` are isolated in [flows.json#L1275-L1378](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1275-L1378). |
| **Rollback Authority** | Full surgical restore available without Git rewrite. | Restore any subset of the `21` verified files from `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z` (verified `21/21` SHA-256 match and `DEP2C_MATCH=17/17`); `0` schema rollback steps needed because `0` migrations were added. |
