# Phase 5C Rollback & Backend Switch Policy

> **OPERATIONAL POLICY: PHASE 5C RUNTIME STAYS ON `json` PENDING MIGRATION #9 & CUTOVER APPROVAL**
>
> Development database `pbl4_web` currently sits at **migration #8** (`36` public tables). Any attempt to enable `STATE_STORE_BACKEND=shadow_verify` or `STATE_STORE_BACKEND=postgres` against `pbl4_web` before applying Phase 5A migration #9 (`20261225183000_add_eeg_governance_and_communities`) will fail closed at startup with `STATE_STORE_SCHEMA_MISSING`.

**Document ID:** `NL-ARCH-P5C-POL-001`  
**Target Workspace:** `D:\Antigravity\Neurolink_V1.1`  
**Related Runbooks:** [PHASE5B_ROLLBACK_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5B_ROLLBACK_VALIDATION.md), [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts)

---

## 1. Database Prerequisites & Schema Gate

| Environment / Database | Current Migration State | Phase 5A Tables Present | Allowed `STATE_STORE_BACKEND` Modes |
| :--- | :--- | :--- | :--- |
| **`pbl4_web`** *(Dev DB)* | `8` migrations (`36` tables) | **No** (Migration #9 not yet approved/applied) | **`json` ONLY** (`shadow_verify` / `postgres` fail closed with `STATE_STORE_SCHEMA_MISSING`) |
| **`pbl4_web_test`** *(Vitest DB)* | `9` migrations (`43` tables) | **Yes** (`EegDataset=0`, `Community=0`) | Automated Vitest suite (`tests/**/*.test.ts`, isolated via `setStateStoreBundleForTesting`) |
| **Production (`NODE_ENV=production`)** | N/A in Phase 5C | N/A | **`json` or `shadow_verify` ONLY** (`postgres` hard-blocked by `POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) |

---

## 2. Step-by-Step Safe Backend Switching Procedure

Transitioning an environment from `json` to `postgres` must follow this gated sequence with zero skipped stages:

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    S1["Stage 1: Phase 5C Default<br/>STATE_STORE_BACKEND=json<br/>Migration #8 on pbl4_web"] --> S2["Stage 2: Approved Migration #9<br/>prisma migrate deploy<br/>(43 tables verified)"]
    S2 --> S3["Stage 3: Phase 5B Import & Audit<br/>migrate-json-to-pg.ts<br/>reconcile-json-vs-pg.ts (0 diffs)"]
    S3 --> S4["Stage 4: Shadow Verify Soak<br/>STATE_STORE_BACKEND=shadow_verify<br/>Telemetry Audit (0 mismatches)"]
    S4 --> S5["Stage 5: Explicit Cutover<br/>STATE_STORE_BACKEND=postgres<br/>STATE_STORE_POSTGRES_OPT_IN=true"]
```

### Stage-by-Stage Operational Gates

1. **Stage 1 — Baseline (`json`, Current Phase 5C State):**
   - Keep `STATE_STORE_BACKEND=json` (or unset) and `STATE_STORE_POSTGRES_OPT_IN=false`.
   - `validateStateStoreStartup` acts as a no-op; `JsonEegDatasetRepository` and `JsonCommunityRepository` remain authoritative.
2. **Stage 2 — Approved Phase 5A Migration (#9):**
   - Obtain explicit operator approval before touching `pbl4_web`.
   - Back up the target database, then apply `20261225183000_add_eeg_governance_and_communities` via `prisma migrate deploy` and confirm all `6` `REQUIRED_PHASE5A_TABLES` exist.
3. **Stage 3 — Phase 5B Backfill & 100% Reconciliation:**
   - Run `migrate-json-to-pg.ts --dry-run` first, then execute live backfill with `--confirm-db <target_db> --backup-dir <dir> --report-dir <dir>`.
   - Run `reconcile-json-vs-pg.ts --report-file <path>` and require **exit `0`** (`passed: true`, `mismatchCount: 0`, `crossTableOrphanCount: 0`).
4. **Stage 4 — `shadow_verify` Soak & Telemetry Review:**
   - Set `STATE_STORE_BACKEND=shadow_verify` (with valid `DATABASE_URL` and `STATE_STORE_SHADOW_LOG_LIMIT=50`).
   - Confirm startup log outputs `[state-store] initialized backend=shadow_verify verifiedTables=6`.
   - Monitor structured logs (`state_store_shadow_mismatch` / `state_store_shadow_error`) and `getShadowTelemetry().getSnapshot()`. Require `shadowErrors === 0` and zero unexplained mismatches (`matchedComparisons === totalComparisons`).
   - *(Note: Because `shadow_verify` does not dual-write, any JSON writes occurring during the soak must be reconciled via Phase 5B idempotent migration before cutover.)*
5. **Stage 5 — Explicit `postgres` Cutover (Non-Production in Phase 5C):**
   - Freeze JSON writes during final delta reconciliation, re-verify `reconcile-json-vs-pg.ts` passes (`0` diffs), then set:
     - `STATE_STORE_BACKEND=postgres`
     - `STATE_STORE_POSTGRES_OPT_IN=true`
   - Production cutover (`NODE_ENV=production`) remains intentionally blocked (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) until Phase 5D readiness removes the Phase 5C guard.

---

## 3. Explicit Fail-Closed & No-Silent-Fallback Policy

**Automatic runtime fallback from `postgres` to `json` is strictly prohibited.**

1. **Why Silent Fallback Is Dangerous:**
   - **Split-Brain State:** Serving or writing stale `eeg_datasets.json` / `communities.json` during a transient PostgreSQL failure would immediately diverge from `pbl4_web`, causing lost consents or phantom access grants once PostgreSQL recovers.
   - **Consent & Compliance Violation:** If a patient revoked a doctor's consent in PostgreSQL (`REVOKED` in `EegConsentGrant`), falling back to an older JSON snapshot could re-expose private EEG records (`EEG_CONSENT_REQUIRED` bypass).
   - **Audit Integrity Gap:** `EegAccessAuditLog` is protected by PostgreSQL's `IMMUTABLE_EEG_AUDIT_VIOLATION` trigger; silent JSON fallback would bypass relational audit logging and policy version tracking.
2. **Code-Level Enforcement:**
   - **Startup (`state-store.config.ts:L105-L137`):** Missing Phase 5A tables or unreachable DB throws `STATE_STORE_SCHEMA_MISSING` and aborts server boot (`index.ts:L50-L53`).
   - **Runtime (`state-store.registry.ts:L68-L74`):** `postgres` mode instantiates `Prisma*Repository` directly with no `try/catch` wrapper to JSON; verified by unit test (`phase5c_repository_unit.test.ts:L375-L406`) and isolated PG test (`phase5c_postgres_isolated.spec.ts:L834-L864`).

---

## 4. Emergency Rollback Procedure & Limitations

### 4.1 Pre-Cutover Rollback (`json` or `shadow_verify` Mode)
Because neither `json` nor `shadow_verify` mutates PostgreSQL (`ShadowVerifying*Repository` performs zero shadow writes):
1. Set `STATE_STORE_BACKEND=json` and `STATE_STORE_POSTGRES_OPT_IN=false`.
2. Restart the server process. Zero data export or reconciliation is needed.

### 4.2 Post-Cutover Rollback (`postgres` -> `json`)
If an incident requires reverting after `STATE_STORE_BACKEND=postgres` has accepted writes:
1. **Freeze Writes & Flip Flag:** Stop incoming writes or switch `STATE_STORE_BACKEND=json`, `STATE_STORE_POSTGRES_OPT_IN=false`.
2. **Export Live PostgreSQL State (`export-pg-to-json.ts`):** Run [export-pg-to-json.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/export-pg-to-json.ts) to an isolated staging directory (never directly into `server/storage/state/`, which `assertSafeRollbackOutputDir` blocks):
   `npx tsx server/scripts/export-pg-to-json.ts --output-dir <timestamped-staging-dir>`
3. **Verify Export & Promote Atomically:** Confirm `exactSemanticParity: true` (or review expected diffs if PG-only features were used), back up existing `server/storage/state/*.json`, copy `<staging-dir>/eeg_datasets.exported.json` and `communities.exported.json` into `server/storage/state/`, and restart the server.
4. **Preserve PostgreSQL Tables:** Never run `DROP TABLE` or `TRUNCATE` on `pbl4_web`; retain all relational rows for forward recovery.

### 4.3 Documented Lossy Relational Fields When Reverting to Flat JSON

Reverting from PostgreSQL to flat `eeg_datasets.json` / `communities.json` drops or degrades PostgreSQL-only governance metadata that has no schema representation in flat JSON:

| PostgreSQL Entity / Field | Behavior Upon Flat-JSON Rollback |
| :--- | :--- |
| **`EegConsentGrant` Lifecycle & Multi-Scope** | Only `status = 'ACTIVE'` grants export; `REVOKED` / `EXPIRED` rows, `revokedAt`, `revokedByUserId`, `revocationReason`, `expiresAt`, and distinct non-clinical scopes (`RESEARCH_DEIDENTIFIED`, `MARKETPLACE_LISTING`, `AI_TRAINING`) are omitted from JSON |
| **`ConsentPolicyVersion`** | Policy `versionCode`, `documentSha256`, `effectiveFrom`, and `supersededAt` bindings are not represented in JSON |
| **`EegAccessAuditLog` Forensic Columns & `>100` Cap** | UUIDs (`actorUserId`, `targetUserId`, `consentGrantId`), `ipAddress`, `userAgent`, and `metadataJson` are omitted; once `JsonEegDatasetRepository` mutates a dataset, `MAX_ACCESS_HISTORY_ENTRIES = 100` truncates older history entries |
| **`EegDataset` Governance & `EegRawArtifact`** | `deidentifiedAttested`, `deidentifiedAttestedAt`, `deidentificationVerified`, `deletedAt`, and linked `EegRawArtifact` waveform metadata remain in PostgreSQL only |
| **`CommunityMember` Roles & Timestamps** | `CommunityMember.role` (`MEMBER` / `MODERATOR` / `LEAD`) and `joinedAt` collapse into untyped `memberUsernames` / `memberUserIds` arrays |

---

## 5. Phase 5D Prerequisites & STOP Gate

> **EXPLICIT STOP GATE:** Phase 5C ends here. **Do NOT proceed to Phase 5D schema changes, migration #9 application on `pbl4_web`, or production cutover without explicit operator approval.**

Before Phase 5D can safely add the deferred cross-table foreign keys commented in [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1129-L1133) (`NeuralTrainingSample.datasetId`, `DataBankListing.datasetId`, `ConsultationTicket.datasetId`, and `DeviceRecordingSession` linkage), **all** of the following prerequisites must be satisfied:

1. **Approved Migration #9 on Target DB:** `20261225183000_add_eeg_governance_and_communities` deployed cleanly.
2. **Phase 5B Backfill & Orphan Audit Passed:** `migrate-json-to-pg.ts` and `reconcile-json-vs-pg.ts` executed with `crossTableOrphanCount === 0` across existing `NeuralTrainingSample`, `DataBankListing`, and `ConsultationTicket` rows referencing `datasetId`.
3. **Production `postgres` Cutover Completed:** `shadow_verify` soak completed with zero mismatches, `STATE_STORE_BACKEND=postgres` active in runtime (with Phase 5C `NODE_ENV=production` block lifted in Phase 5D), and JSON write path retired.
4. **Device Recording Linkage Schema Design:** Add `datasetId` column (if required) to `DeviceRecordingSession` (`schema.prisma:L1075-L1094`) alongside the three existing nullable `datasetId` FKs before enabling `@relation` back-relations on `EegDataset`.
