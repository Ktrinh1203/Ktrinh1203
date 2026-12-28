# Phase 5D-DEP-2D.1 — PostgreSQL Auto-Recovery & Health Readiness Report (`H7`, Doc 4)

> **FINAL GATE:** `APPROVED WITH RESTRICTIONS`
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits, `0` pushes)
> **External Backup:** `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z` (`icacls` exit `0`, `21/21` verified match, `DEP2C_MATCH=17/17`)
> **Skill Applied:** `🛠️ [Sử dụng Kỹ năng: mermaid-expert] — Clean white-background, high-contrast Mermaid diagram for single-flight ensureDbRecovery and health probes`

---

## 1. Execution Status Taxonomy

| Status Category | Observed Scope for `H7` |
| :--- | :--- |
| **`PASS`** | Live PostgreSQL (`15432`) stop/start outage + cold-boot-with-DB-down tests without restarting Express (`14000`): liveness `/api/health/live` remained `200`, readiness `/api/health/ready` & `/api/health` transitioned `200 -> 503 -> 200`, `/api/devices` returned `503 DATABASE_UNAVAILABLE` during outage, and Express auto-recovered in **`598ms`** (`5/5` initial + `5/5` post-recovery concurrent `200`s) vs DEP-2D's `40/40 P1017` `HTTP 500` wedge. |
| **`FAIL`** | `0` failures. |
| **`NOT EXECUTED`** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` · `FIRMWARE COMPILATION: NOT PERFORMED` · `DOCKER BUILD: NOT PERFORMED`. |
| **`BLOCKED`** | `0` software blockers (`H7` verified live against isolated PostgreSQL `16.14`). |

---

## 2. Root Cause Recap & Single-Flight Recovery Architecture

In DEP-2D Stage H (`H7`), stopping and restarting PostgreSQL `16.14` severed TCP connections held by the singleton `PrismaClient` (`6.19.3`) in [prisma.ts#L4-L6](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L4-L6). Every subsequent query failed (`40/40` consecutive `HTTP 500` responses, `41/41 P1017: "Server has closed the connection"`) until Express itself was restarted, while `/api/health` masked the outage by returning `HTTP 200`.

DEP-2D.1 implements four coordinated defenses:

1. **Strict Error Classification ([prisma.ts#L8-L120](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L8-L120)):**
   - `isPrismaConnectionError()` matches connection/engine failures (`P1000`, `P1001`, `P1002`, `P1008`, `P1011`, `P1017`, `ECONNREFUSED`, `ETIMEDOUT`, `PrismaClientInitializationError`, `PrismaClientRustPanicError`, and transient socket-reset messages).
   - Explicitly **excludes** validation, unique, FK, and query-level errors (`PrismaClientValidationError`, `P2000`, `P2002`, `P2003`, `P2011`, `P2025`, and `/^P[234]\d{3}$/`) so business errors never trigger pool resets or false `503`s.
2. **Single-Flight Bounded `ensureDbRecovery` ([prisma.ts#L185-L252](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L185-L252)):**
   - Coalesces concurrent recovery triggers behind a single `inFlightRecovery` promise (no reconnect storm under burst traffic).
   - Executes `prisma.$disconnect()` -> `prisma.$connect()` -> `prisma.$queryRaw\`SELECT 1\`` up to `maxAttempts = 3` (clamped `1–10`) with exponential backoff + `25%` jitter (`baseDelayMs = 250`, abortable via `activeSleepCancel` on shutdown).
   - Exposes `getDbRecoveryStatus()` (`ready`, `recovering`, `consecutiveFailures`, `lastRecoveryAt`) and `shutdownPrisma()` ([prisma.ts#L254-L291](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L254-L291)).
3. **Bounded Readiness Probes & Liveness Split ([app.ts#L133-L164](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L164), [prisma.ts#L143-L183](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L143-L183)):**
   - `GET /api/health/live`: always returns `200 { status: "ok", service: "neurolink-api", liveness: true }`.
   - `GET /api/health/ready` & `GET /api/health`: execute `probeDatabaseReady(2000)` (`SELECT 1` raced against a `2000ms` `ETIMEDOUT` guard). If unhealthy, trigger `void ensureDbRecovery()` and return `HTTP 503` (`status: "degraded", db: "unavailable"`).
4. **Fail-Closed `errorHandler` & Boot/Cleanup Hooks ([errorHandler.ts#L37-L45](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/errorHandler.ts#L37-L45), [index.ts#L34-L66](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L34-L66)):**
   - Any route throwing a Prisma connection error invokes `void ensureDbRecovery()` and returns `HTTP 503 { error: "DATABASE_UNAVAILABLE" }` instead of leaking `500` / `P1017`.
   - `boot()` reconciliation and the hourly session cleanup interval also trigger `ensureDbRecovery()` rather than crashing or remaining wedged.

---

## 3. Single-Flight Recovery & Health Endpoint Flow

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
    LIVE["GET /api/health/live"] -->|"Process Up"| HTTP200L["HTTP 200 liveness=true"]

    REQ["API Route or /api/health/ready"] -->|"DB Query / SELECT 1 (2000ms)"| ERR{"isPrismaConnectionError?"}
    ERR -->|"Query / Constraint (P2xxx)"| NORM["400 / 404 / 409 Normal Error"]
    ERR -->|"P1017 / P1001 / ETIMEDOUT"| SF["Trigger Single-Flight\nensureDbRecovery()"]
    SF -->|"Immediate Response"| HTTP503["HTTP 503 DATABASE_UNAVAILABLE"]
    SF -->|"Bounded Loop (max 3x)\n$disconnect -> $connect -> SELECT 1"| REC["Pool Restored (598ms)\ndbReady=true -> HTTP 200"]
```

---

## 4. Live Comparison: DEP-2D Baseline vs DEP-2D.1 Auto-Recovery

Source: `dep2d1_live_results.json` (`remediations.H7`) vs DEP-2D Stage H report ([PHASE5D_DEP2D_POSTGRESQL_INTEGRATION.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep2d/PHASE5D_DEP2D_POSTGRESQL_INTEGRATION.md#L86)).

| Scenario / Metric | DEP-2D Baseline | DEP-2D.1 Verified Result | Verdict |
| :--- | :--- | :--- | :---: |
| **Before Outage** (`/live`, `/ready`, `/health`) | `/health` returned `200` (no readiness split) | `live: 200`, `ready: 200`, `health: 200` | **`PASS`** |
| **During PG Outage** (`15432` stopped) | DB routes returned `HTTP 500`; `/api/health` falsely returned `200` | `live: 200`, `ready: 503`, `health: 503`, `GET /api/devices` = `503 DATABASE_UNAVAILABLE` | **`PASS`** |
| **After PG Restart (NO Express Restart)** | `7` + **`40/40` requests failed `HTTP 500` (`41/41 P1017`)** until manual Express restart | Auto-recovered in **`598ms`**; `initial5ConcurrentStatuses: [200,200,200,200,200]`; `postRecovery5ConcurrentStatuses: [200,200,200,200,200]`; `readyStatus: 200`, `db: "ok"` | **`PASS`** |
| **Cold Boot Express With PG Down, Then Start PG** | Not supported cleanly | `bootLive: 200`, `bootReadyWhilePgDown: 503`, post-PG-start `recoveredReadyStatus: 200`, `recoveredDb: "ok"` | **`PASS`** |
| **Graceful Shutdown** (`SIGTERM`) | Unbounded wait on sleep/disconnect | `expressShutdownResult: { stopped: true, signal: "SIGTERM" }` (`shutdownPrisma()` cancels backoff timer) | **`PASS`** |

---

## 5. Operational Semantics, Risks & Rollback

- **First-Request Fail-Closed Behavior:** When PostgreSQL drops abruptly, the in-flight request that detects the broken socket receives `503 DATABASE_UNAVAILABLE` and initiates `ensureDbRecovery()` in the background (`598ms` observed). Mutating requests are never blindly auto-replayed to avoid double-execution hazards.
- **Shutdown Boundedness:** `shutdownPrisma()` sets `shuttingDown = true`, aborts any pending exponential-backoff timer (`activeSleepCancel?.()`), awaits `inFlightRecovery` for at most `1000ms`, and runs `$disconnect()` within `SHUTDOWN_TIMEOUT_MS = 5000` ([index.ts#L19](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L19), [#L105-L120](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L105-L120)).
- **Rollback:** Restore `server/src/lib/prisma.ts`, `server/src/app.ts`, `server/src/middleware/errorHandler.ts`, and `server/src/index.ts` from `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z`. Zero Prisma migrations are affected.
