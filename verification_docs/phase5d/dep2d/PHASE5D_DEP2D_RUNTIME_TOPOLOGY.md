# Phase 5D-DEP-2D — Isolated Runtime Topology

> **FINAL GATE: `NOT READY`** *(Honest Gate per Section 15: `DEFECT-G1`, `DEFECT-H7`, `DEFECT-G2`, `DEFECT-D1`, `DEFECT-E2`, `DEFECT-F-SWEEP`, `DEFECT-F-CLOSE`, `DEFECT-BIND`, `DEFECT-STATE-BOOT`, `DEFECT-CM08`; zero repo source edits performed in DEP-2D.)*

---

## 1. Scope Exclusions

- **`PHYSICAL HARDWARE HIL: NOT PERFORMED`** (`0` ESP32-ADS1299 boards attached; simulated WS clients `SIM-DEP2D-A` and `SIM-DEP2D-B` used).
- **`FIRMWARE COMPILATION: NOT PERFORMED`** (`0` compilers installed).
- **`DOCKER BUILD: NOT PERFORMED`** (`dockerAvailable: false`).
- **`0` clinical/diagnostic claims** from synthetic verification data.

---

## 2. Isolated Topology Architecture (Loopback Only)

All DEP-2D runtime processes executed inside an isolated temporary root (`C:\Users\kissk\AppData\Local\Temp\nl_dep2d_runtime\`), bound strictly to `127.0.0.1`, targeting dedicated database `pbl4_web_dep2d_test` so repository state (`server/data/db/`, `server/storage/state/*.json`, default ports `1880`/`4000`/`8001`/`5432`) remained untouched.

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f8fafc',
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
  subgraph Devices["Simulated Hardware Clients"]
    SIMA["SIM-DEP2D-A / SIM-DEP2D-B<br/>WS JSON + 197B Binary"]
  end

  subgraph Gateway["Node-RED 5.0.12 (127.0.0.1:11880)"]
    NR["/ws/hardware &<br/>POST /device/command"]
  end

  subgraph Backend["Express App Wrapper (127.0.0.1:14000)"]
    EXP["createApp() +<br/>attachHardwareWebSocketServer"]
  end

  subgraph ComputeAndDB["Downstream Services (127.0.0.1)"]
    QEEG["qEEG FastAPI 0.165.0<br/>127.0.0.1:18001 (.venv Python 3.15.2)"]
    PG["PostgreSQL 16.14<br/>127.0.0.1:15432 (pbl4_web_dep2d_test)"]
  end

  SIMA <-->|"WS (deviceCode + deviceKey)"| NR
  SIMA <-.->|"WS_DIRECT (Stage F_CMD_11)"| EXP
  NR -->|"HTTP x-nodered-secret"| EXP
  EXP -->|"POST /device/command"| NR
  EXP -->|"X-Qeeg-Internal-Token"| QEEG
  EXP <-->|"Prisma 6.19.3 (9 migrations / 43 tables)"| PG
```

---

## 3. Service Configuration & Boot Wrapper Rationale

| Service | Version / Binary Source | Bind Endpoint | Key Runtime Notes & Boot Defects |
| :--- | :--- | :--- | :--- |
| PostgreSQL | **16.14** (`@embedded-postgres/windows-x64/native/bin`) | `127.0.0.1:15432` | System `C:\Program Files\PostgreSQL\16\share\postgres.bki` was absent, so `initdb` initialized the cluster using `@embedded-postgres` native binaries; `9/9` Prisma migrations applied, `43` public tables verified ([dep2d_wave2_cde.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_wave2_cde.json#L14-L20)). |
| qEEG FastAPI | `.venv` Python `3.15.2`, `scikit-learn 1.9.1` | `127.0.0.1:18001` | Configured via `QEEG_BIND_HOST=127.0.0.1`, `QEEG_PORT=18001` ([app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2747-L2748)), non-empty `QEEG_INTERNAL_TOKEN`. Emits `InconsistentVersionWarning` (`1.8.0` -> `1.9.1`). |
| Express Server | `createApp()` ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L67)) + `attachHardwareWebSocketServer` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L693)) | `127.0.0.1:14000` | **Wrapper justification (`DEFECT-BIND` & `DEFECT-STATE-BOOT`):** [server/src/index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) omits `HOST` and binds all interfaces, while [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41) unconditionally instantiates JSON repos. The test wrapper bound strictly to `127.0.0.1:14000` and pointed `UPLOAD_DIR` to temp storage. |
| Node-RED | `5.0.12` (isolated install in temp runtime dir) | `127.0.0.1:11880` | Loaded repository [settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L82-L88) and [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L1323) with `NODERED_HOST=127.0.0.1`, `NODERED_PORT=11880`, `NEUROLINK_API_URL=http://127.0.0.1:14000`, `NEUROLINK_QEEG_URL=http://127.0.0.1:14000`. |

---

## 4. Auth & Persistence Boundaries (Zero Secrets Logged)

- **Gateway -> Express:** `x-nodered-secret` checked by `requireNodeRedSecret` / `authenticateIngestRequest` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L34-L150)).
- **Express -> qEEG FastAPI:** `X-Qeeg-Internal-Token` checked via `hmac.compare_digest` in [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L247-L254).
- **Operator -> Express:** Cookie `pbl4_sid` + `X-CSRF-Token` + `assertDeviceOwnership` ([devices.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L196-L240)).
- **Log Secret Scan:** `SECRET_LEAKS_IN_LOGS=0` across all `7` runtime log files (`express.err.log`, `express.out.log`, `nodered.err.log`, `nodered.out.log`, `pg.log`, `qeeg.err.log`, `qeeg.out.log`) ([dep2d_wave3_fghjk.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_wave3_fghjk.json#L853-L866)).

---

## 5. Post-Run Cleanup & Baseline Verification (Stage K)

All temporary runtime artifacts and processes were torn down cleanly ([dep2d_wave3_fghjk.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep2d_wave3_fghjk.json#L875-L893)):

- `TEMP_DIR_EXISTS=false` (`C:\Users\kissk\AppData\Local\Temp\nl_dep2d_runtime\` removed)
- `OPEN_PORTS_COUNT=0` across `[1880, 4000, 8001, 5432, 11880, 14000, 18001, 15432]`
- `leftover_postgres=0`, `leftover_nodered=0`, `leftover_uvicorn=0`
- `serverDataDbPostmasterPid=false`, `STATE_STORE_BACKEND=<unset>`, `F-001` guard intact at [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88)
- State file SHA-256 unchanged:
  - [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json): `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` (`4,976` B)
  - [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json): `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` (`4,064` B)
