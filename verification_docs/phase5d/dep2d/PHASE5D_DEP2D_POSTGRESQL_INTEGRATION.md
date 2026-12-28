# Phase 5D-DEP-2D — PostgreSQL Integration & Recovery Verification Report (Doc 8)

**Audit Run Timestamp:** `2026-12-27T06:57:23.829Z` – `2026-12-27T06:59:44.728Z` (Stage H)  
**Target Database:** Isolated PostgreSQL `127.0.0.1:15432`, database `pbl4_web_dep2d_test` (`127.0.0.1/32`)  
**ORM / Engine:** Prisma Client `6.19.3` (library engine singleton in [prisma.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L1-L6))  
**Stage H Verdict:** **7/8 PASS, 1 FAIL (`DEFECT-H7` HIGH)**  
**Overall Phase 5D-DEP-2D Gate:** **`NOT READY`** *(Honest Gate: `DEFECT-G1` HIGH, `DEFECT-H7` HIGH, `DEFECT-D1` MEDIUM, `DEFECT-E2` MEDIUM, `DEFECT-F-SWEEP` MEDIUM, `DEFECT-F-CLOSE` MEDIUM, `DEFECT-G2` MEDIUM/HIGH, `DEFECT-BIND` MEDIUM, `DEFECT-STATE-BOOT` MEDIUM, `DEFECT-CM08` LOW)*

---

## 1. Executive Summary

Stage H audited schema fidelity, data persistence, governance triggers, transactional atomicity, constraint enforcement, outage resilience, and workspace DB isolation against an isolated PostgreSQL instance (`127.0.0.1:15432`, `pbl4_web_dep2d_test`):

- **7/8 Checks PASSED (`H1`–`H6`, `H8`):**
  - `9/9` Prisma migrations applied with `0` failed migrations and `43` public tables (`Database schema is up to date!`).
  - Live device ingest & alert counts verified (`2` devices, `24` telemetry logs, `6` alerts, `7` sessions).
  - Phase 5A governance & append-only trigger (`enforce_immutable_eeg_access_audit_log`) verified blocking both `UPDATE` and `DELETE` on `EegAccessAuditLog`.
  - Transaction rollback (`$transaction`), unique constraint (`P2002`), FK / `ON DELETE RESTRICT` (`P2003` & `23503`), and repository data-dir isolation (`server/data/db/postmaster.pid = false`) all passed.
- **1/8 Check FAILED (`H7` -> `DEFECT-H7` HIGH):**
  - When PostgreSQL (`127.0.0.1:15432`) was stopped, Express stayed alive and returned `HTTP 500` on DB-backed routes while `/api/health` continued returning `HTTP 200 { status: "ok" }`.
  - **After PostgreSQL restarted, Express's singleton `PrismaClient` (`6.19.3`) did NOT auto-recover**: initial `7` recovery attempts and a follow-up **`40/40` request probe all returned `HTTP 500`** (`41/41 P1017: "Server has closed the connection"` logged in `express.err.log`) until the Express process itself was restarted.

---

## 2. Database Resilience & `DEFECT-H7` Failure Diagram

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
    PG_UP["PostgreSQL :15432 Healthy\nPrisma Pool Connected"] -->|"PG Restarted / Stopped"| PG_DOWN["TCP Sockets Closed\nPG Down Window"]
    PG_DOWN -->|"DB Requests"| ERR_500["HTTP 500 Returned\nExpress Process Alive"]
    PG_DOWN -->|"/api/health Check"| HEALTH_OK["HTTP 200 status='ok'\nNo DB Probe (False Healthy)"]
    PG_DOWN -->|"PG Restarts & Accepts TCP"| PG_BACK["PostgreSQL :15432 Ready"]
    PG_BACK -->|"40/40 Consecutive Requests\nSingleton PrismaClient 6.19.3"| P1017["41/41 HTTP 500 P1017\n'Server has closed the connection'\nDEFECT-H7 (No Pool Reconnect)"]
    P1017 -->|"Express Process Restarted"| REC["Fresh PrismaClient Pool\nQueries Succeed"]
```

---

## 3. Verified Schema & Code Anchors

| Area | File & Anchor | Verified Specification |
| :--- | :--- | :--- |
| Prisma Singleton | [prisma.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L1-L6) | `export const prisma = new PrismaClient(...)` with default pool settings and no `P1017` reconnect/pool-reset middleware or `/api/health` readiness check. |
| Express Health Route | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L132-L134) | `app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); })` — shallow liveness only; does not execute `SELECT 1` or check Prisma state. |
| Express Bind & Boot | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L12-L24) | Calls `validateStateStoreStartup(prisma, getStateStoreConfig())` and `app.listen(env.PORT)` (binds all interfaces, `DEFECT-BIND`). |
| State-Store Boot Side Effect | [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41) | Unconditionally instantiates `JsonEegDatasetRepository` & `JsonCommunityRepository` even in `'postgres'` mode (`DEFECT-STATE-BOOT`). |
| Hardware Models | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L999-L1094) | `HardwareDevice` (`deviceCode` unique `VarChar(40)`), `DeviceTelemetryLog`, `DeviceAlert`, `DeviceRecordingSession`. |
| Governance Models | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1100-L1212) | `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog` (`onDelete: Restrict` FKs). |
| Append-Only Audit Trigger | [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L352-L371) | `enforce_immutable_eeg_access_audit_log()` raises `IMMUTABLE_EEG_AUDIT_VIOLATION` on `UPDATE` or `DELETE`. |

---

## 4. Stage H Execution Matrix (`7/8 PASS, 1 FAIL`)

| Check ID | Description | Result | Observed Ground Truth |
| :--- | :--- | :---: | :--- |
| `H1` | PG identity, port `15432`, `9` migrations, `43` public tables, zero drift | **PASS** | `db: "pbl4_web_dep2d_test"`, `addr: "127.0.0.1/32"`, `port: 15432`, `migrations: 9`, `failed_migrations: 0`, `tables: 43`, `prismaMigrateStatusOk: true` (`"9 migrations found in prisma/migrations \| Database schema is up to date!"`). |
| `H2` | Device ingest & alert persistence row counts & integrity | **PASS** | `devices: 2`, `telemetry_logs: 24`, `alerts: 6`, `sessions: 7` (from live Stage C–F runs). |
| `H3` | Governance/consent insert & `EegAccessAuditLog` append-only trigger | **PASS** | Created `datasetId: "ds-dep2d-a4e8290f"`, `policyId: "d22a2bc6-..."`, `grantId: "c0930844-..."`, `auditId: "524dc169-..."`. Trigger blocked both `UPDATE` (`"IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows are strictly append-only and cannot be updated"`) and `DELETE` (`"IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows cannot be deleted"`). |
| `H4` | Prisma `$transaction` rollback atomicity | **PASS** | `threwExpectedError: true`, `persistedRowsAfterRollback: 0`. |
| `H5` | Unique constraint rejects duplicate `HardwareDevice.deviceCode` | **PASS** | Prisma threw `P2002`. |
| `H6` | FK rejects orphan `DeviceAlert` & `ON DELETE RESTRICT` blocks deleting referenced rows | **PASS** | Orphan `DeviceAlert` -> `P2003`; delete referenced `EegDataset` -> `23503`; delete referenced `User` -> `23503`. |
| `H7` | DB unavailable handling & auto-recovery after PG restart | **FAIL** | Express stayed up during PG outage (`statusWhenPgDown: 500`, `expressHealthWhenPgDown: true`), **but failed to recover after PG restart**: `7` initial attempts returned `500`, and follow-up **`40/40` attempts returned `HTTP 500`** (`41/41 P1017 'Server has closed the connection'` in `express.err.log`); `devicesCountAfterRecovery: null`. |
| `H8` | Repo `server/data/db` untouched (`postmaster.pid` absent) | **PASS** | `serverDataDbPostmasterPid: false`; Stage K also confirmed `leftover_postgres: 0`, `STATE_STORE_BACKEND` unset, and SHA-256 checksums intact for `eeg_datasets.json` & `communities.json`. |

---

## 5. Defect Registry & Remediation Plan

### `DEFECT-H7` (HIGH) — `PrismaClient 6.19.3` Fails to Auto-Recover After PostgreSQL Restart (`40/40` `P1017`) & `/api/health` Masks DB Outage

- **File:** [prisma.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L4-L6), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L132-L134)
- **Root Cause:**
  1. `server/src/lib/prisma.ts` instantiates a bare `PrismaClient` (`6.19.3` library engine) with no `P1017` / `P1001` connection-reset handler (`$disconnect()` + `$connect()` or bounded retry on stale pooled connections) and without `@prisma/adapter-pg` + `pg.Pool` dead-socket eviction.
  2. `GET /api/health` in `server/src/app.ts` unconditionally returns `{ status: 'ok' }` without verifying PostgreSQL readiness (`SELECT 1`), masking total DB failure from load balancers and process supervisors.
- **Impact:** Any PostgreSQL restart, failover, or idle TCP reset permanently wedges the running Express API into `HTTP 500` (`P1017: Server has closed the connection`) across `100%` of DB requests (`40/40` observed) until an operator manually restarts Express, while `/api/health` continues reporting `200 OK`.
- **Recommended Fix:**
  1. Wrap `prisma` with a Prisma Client Extension (`$extends`) or migrate to `@prisma/adapter-pg` (`pg.Pool` with `idleTimeoutMillis` & `pool.on('error')`) that intercepts `P1017`/`P1001` once per request, recycles the dead pool (`await prisma.$disconnect(); await prisma.$connect()`), and retries idempotent reads safely.
  2. Split `/api/health` into `/api/health/live` (process alive) and `/api/health` / `/api/health/ready` executing `await prisma.$queryRaw\`SELECT 1\`` with a `1000ms` timeout, returning `503` when PG is unreachable.
- **Rollback Plan:** Revert `prisma.ts` (or disable `PRISMA_AUTO_RECONNECT=false`) and restore the static `{ status: 'ok' }` health handler if pool-reset logic conflicts with test mocks.

### Auxiliary Environment / Boot Defects Observed Alongside Stage H

- **`DEFECT-BIND` (MEDIUM):** [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L21) calls `app.listen(env.PORT)` without a host argument or `HOST` env var, binding to all interfaces (`0.0.0.0`/`::`) instead of honoring `127.0.0.1` loopback isolation.
  - **Fix:** Add `HOST` (`default '127.0.0.1'` or configurable) to `env.ts` and pass `app.listen(env.PORT, env.HOST, ...)`. **Rollback:** Omit host arg to restore Node default binding.
- **`DEFECT-STATE-BOOT` (MEDIUM):** [state-store.registry.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.registry.ts#L40-L41) unconditionally instantiates `JsonEegDatasetRepository` and `JsonCommunityRepository` even when `STATE_STORE_BACKEND='postgres'`, writing seed JSON files to disk at boot if missing when `NODE_ENV !== 'test'`.
  - **Fix:** Defer instantiating JSON repositories unless `opts.config.backend === 'json' || opts.config.backend === 'shadow_verify'`. **Rollback:** Restore eager instantiation in `createStateStoreBundle()`.
