# Phase 5D-E1 Dependency Graph & Execution Sequencing (`F-001`–`F-011`)

> **Remediation Readiness:** **`READY FOR REMEDIATION IMPLEMENTATION`**  
> **PostgreSQL Cutover Readiness:** **`NOT READY`** *(unchanged from [PHASE5D_D_FINAL_GATE_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/docs/PHASE5D_D_FINAL_GATE_REPORT.md) — design and planning only; no code, schema, state, backup, or DB modifications performed).*

---

## 1. Sub-Phase Execution Sequence & Critical Path (`5D-E2A` → `5D-E2G`)

The 11 Critical/High findings map cleanly onto **7 sequenced, independently testable sub-phases** across **7 workstreams (`WS-1`–`WS-7`)**.

### 1.1 Workstream & Sub-Phase DAG (Critical Path Highlighted)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    E2A["5D-E2A [CRITICAL PATH]\nWS-7: CI Quality Gates\n(F-011 Stage 1)"] --> E2B["5D-E2B [CRITICAL PATH]\nWS-5 & WS-6: Backup, PITR & PG TLS\n(F-008 + F-009 Stage A)"]
    E2A --> E2C["5D-E2C\nWS-3: Referential & Audit Integrity\n(F-005 + F-006)"]
    E2A --> E2E["5D-E2E\nWS-4: Frontend Reliability\n(F-007: 6 UI Modules)"]
    E2C --> E2D["5D-E2D\nWS-2: Consent Scope & De-id\n(F-002 + F-010)"]
    E2B --> E2F["5D-E2F\nWS-6: Encrypted Storage & Cleanup\n(F-009 Stage B)"]
    E2B --> E2G["5D-E2G [CRITICAL PATH]\nWS-1, WS-3, WS-7: Mig #9, Deep Guard,\nProd Gate & Packaging (F-003, F-004, F-001, F-011 Stage 2)"]
    E2D --> E2G
    E2E --> E2G
    E2F --> E2G
```

**Critical Path Analysis:**
- **Primary Infrastructure Critical Path:** `5D-E2A` (`F-011` CI Gate) → `5D-E2B` (`F-008` + `F-009` PG TLS/WAL/Off-Host Backup + External Decisions `DEC-EXT-01/02/03`) → `5D-E2G` (`F-003` Mig #9 Reconciliation → `F-004` Deep Startup Guard → `F-001` Multi-Key Prod Gate + `F-011` Stage 2 Packaging).
- **Primary Application/Schema Path (Parallelizable with `5D-E2B`):** `5D-E2A` → `5D-E2C` (`F-005` + `F-006` FK/trigger hardening) → `5D-E2D` (`F-002` + `F-010` consent/de-identification schema & policy) → `5D-E2G`.
- **Independent UI Path (Parallelizable after `5D-E2A`):** `5D-E2A` → `5D-E2E` (`F-007` 6 client modules) → `5D-E2G`.

---

## 2. Finding-Level Dependency Graph & Table (`F-001`–`F-011`)

### 2.1 Finding-Level DAG (`F-001`–`F-011`)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'background': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    F011S1["F-011 Stage 1\n(CI Quality Gates)"] --> F005["F-005\n(Ledger RESTRICT & Trigger)"]
    F011S1 --> F006["F-006\n(Audit RESTRICT & Trigger)"]
    F011S1 --> F007["F-007\n(Client Error/Empty UI)"]
    F011S1 --> F008["F-008\n(Managed PG 16 & PITR)"]
    F005 --> F010["F-010\n(De-id Default & Plumbing)"]
    F006 --> F010
    F010 --> F002["F-002\n(AI_TRAINING & Expiry Consent)"]
    F008 --> F009A["F-009 Stage A\n(PG TLS & SCRAM)"]
    F008 --> F003["F-003\n(Mig #9 + Backfill on pbl4_web)"]
    F009A --> F009B["F-009 Stage B\n(S3/KMS & Verify Cleanup)"]
    F009A --> F001["F-001\n(Controlled Prod Boot Gate)"]
    F002 --> F003
    F003 --> F004["F-004\n(Deep validateStateStoreStartup)"]
    F004 --> F001
    F007 --> F001
    F009B --> F001
    F011S2["F-011 Stage 2\n(Docker & Reverse Proxy)"] --> F001
```

### 2.2 Finding-to-Finding Dependency Matrix

| Finding | Hard Blockers (Must Complete Before) | Soft Sequencing / Coordination | Parallelizable With | Unblocks |
| :--- | :--- | :--- | :--- | :--- |
| **`F-011` (Stage 1)** | None (First sub-phase `5D-E2A`) | Must land before feature PRs so CI gates all migrations & tests | External provisioning (`DEC-EXT-01..04`) | `F-002`, `F-005`, `F-006`, `F-007`, `F-008`, `F-009`, `F-010` |
| **`F-008`** | `DEC-EXT-01`, `DEC-EXT-03` | Runs alongside `F-009` Stage A on target PG 16 host (`5D-E2B`) | `F-005`, `F-006`, `F-007`, `F-002`, `F-010` | `F-003` (verified pre-mig backup), `F-001` |
| **`F-009` (Stage A)** | `F-008` host/PG 16 provisioning | Configures `ssl = on`, `hostssl`, `scram-sha-256` in `5D-E2B` | `F-005`, `F-006`, `F-007`, `F-002`, `F-010` | `F-009` (Stage B), `F-001` (`TLS` gate check) |
| **`F-005`** | None hard (`F-011` Stage 1 soft) | Co-edit `schema.prisma`, `moderation.service.ts`, `posts.service.ts` with `F-006` (`5D-E2C`) | `F-008`, `F-009` (Stage A), `F-007` | `F-010`/`F-002` schema sequencing, `F-003`, `F-004` |
| **`F-006`** | None hard (`F-011` Stage 1 soft) | Co-edit `schema.prisma`, `moderation.service.ts`, `posts.service.ts` with `F-005` (`5D-E2C`) | `F-008`, `F-009` (Stage A), `F-007` | `F-010`/`F-002` schema sequencing, `F-003`, `F-004` |
| **`F-010`** | `F-005`, `F-006` (to avoid `schema.prisma` migration timestamp collision) | Co-located in `5D-E2D` with `F-002` | `F-008`, `F-009` (Stage A/B), `F-007` | `F-002` (`AI_TRAINING` export checks `deidentifiedAttested`), `F-003`, `F-001` |
| **`F-002`** | `F-010` (both feed `training-eligibility.policy.ts` & `PrismaEegDatasetRepository`) | Shares repo interfaces with `F-010` (`5D-E2D`) | `F-008`, `F-009` (Stage A/B), `F-007` | `F-003` (final schema/data readiness), `F-001` |
| **`F-007`** | None hard (`F-011` Stage 1 soft) | Client-only (`5D-E2E`); verify `GET /api/professionals` contract if replacing `RECOMMENDED_DOCTORS` | `F-008`, `F-009`, `F-005`, `F-006`, `F-002`, `F-010` | `F-001` (prevents silent fallback masking during PG cutover) |
| **`F-009` (Stage B)** | `F-009` (Stage A), `DEC-EXT-02` | Implements `EegRawArtifact` S3/KMS driver & `verification.service.ts` cleanup (`5D-E2F`) | `F-005`, `F-006`, `F-002`, `F-010`, `F-007` | `F-001` (production storage readiness) |
| **`F-003`** | `F-008` (off-host backup), `F-005`, `F-006`, `F-010`, `F-002` | Executes `prisma migrate deploy` (Mig #9 + E2 migrations) + JSON→PG reconciliation (`5D-E2G`) | None (strict serial DB cutover step) | `F-004` (live DB check), `F-001` |
| **`F-004`** | `F-005`, `F-006`, `F-010` (final migration list known); `F-003` (live verification) | Shares `state-store.config.ts` & `index.ts` with `F-001` (`5D-E2G`) | `F-011` (Stage 2) | `F-001` |
| **`F-011` (Stage 2)** | `F-011` (Stage 1), `DEC-EXT-04` | Packaging (`Dockerfile`, Compose, TLS reverse proxy) + `F-018` `/api/health` readiness (`5D-E2G`) | `F-004` | `F-001` (production deployment readiness) |
| **`F-001`** | `F-002`, `F-003`, `F-004`, `F-007`, `F-008`, `F-009` (Stages A & B), `F-010`, `F-011` (Stages 1 & 2) | Final production activation gate in `5D-E2G` (still requires signed cutover steps & `shadow_verify` soak) | None (final gate) | Production PostgreSQL cutover eligibility |

---

## 3. Cross-Workstream Shared Resources & Conflict Analysis

| Shared Resource / File | Contending Sub-Phases & Findings | Conflict Risk | Mitigation Strategy |
| :--- | :--- | :--- | :--- |
| **`server/prisma/schema.prisma` & `server/prisma/migrations/`** | `5D-E2C` (`F-005`, `F-006`) vs `5D-E2D` (`F-010`) vs `5D-E2G` (`F-003`) | Concurrent Prisma migrations cause timestamp/checksum drift and shadow-DB replay failures. | **Strict serial migration ownership:** `5D-E2C` generates the FK/trigger migration first (`F-005` + `F-006` combined or adjacent), then `5D-E2D` generates the `deidentifiedConfirmed` default migration (`F-010`), then `5D-E2G` deploys the complete ordered chain (`#9` + `5D-E2C` + `5D-E2D`). Note: `F-009` (`EegRawArtifact`) already exists in Mig #9 and needs **zero** schema edits unless KMS fields change. |
| **`state-store.config.ts` & `server/src/index.ts`** | `F-001` (`WS-1`) vs `F-004` (`WS-1`) vs `F-009` (`WS-6` TLS check) | Merge conflicts in `resolveStateStoreConfig`, `validateStateStoreStartup`, and `boot()`. | Consolidate all three into `5D-E2G` (`WS-1` owns `state-store.config.ts` & `index.ts`) consuming the finalized migration list and TLS URL policy from `5D-E2B`/`5D-E2C`/`5D-E2D`. |
| **`prisma-eeg-dataset.repository.ts` & `eeg-dataset.repository.ts`** | `F-002` vs `F-010` (`WS-2`) | Both modify `CreateEegDatasetRepoInput` / `GrantEegConsentRepoInput` and `createWithTransaction` / `grantConsent`. | Co-located inside **`5D-E2D`** under `WS-2` as one cohesive PR or two sequential commits on the same branch. |
| **`moderation.service.ts:90` & `posts.service.ts:223`** | `F-005` vs `F-006` (`WS-3`) | Both findings are triggered by the exact same `prisma.post.delete` calls cascading `Contribution` -> `ContributionReview` / `CreditTransaction`. | Co-located inside **`5D-E2C`** under `WS-3`; implement a single shared guard/archival helper for posts with contributions/reviews. |
| **`server/package.json` & `server/src/config/env.ts`** | `F-011` (`5D-E2A` `test:isolated` script) vs `F-009` (`5D-E2F` `@aws-sdk/client-s3` + env vars) vs `F-001` (`5D-E2G` prod flags) | Lockfile (`package-lock.json`) and Zod `envSchema` merge conflicts. | `5D-E2A` lands `test:isolated` script first; `5D-E2F` adds S3/KMS dependencies and storage env vars second; `5D-E2G` adds final `STATE_STORE_POSTGRES_PROD_APPROVED` & `APPROVAL_REF` vars last. |
| **`pbl4_web` / Production PG Backup Prerequisite** | `F-008` (`5D-E2B`) → `F-003` (`5D-E2G`) | Running Migration #9 (`F-003`) before verified off-host backup + restore drill (`F-008`) risks unrecoverable DDL/state errors. | Enforce hard operational gate: **`F-003` cannot execute on `pbl4_web` or production PG until `F-008` delivers a verified off-host backup & SHA-256 restore report**. |

---

## 4. Parallelization Matrix (Safe Concurrency Plan)

| Execution Wave | Sub-Phases Eligible to Run | Mode | Rationale & Entry/Exit Guard |
| :--- | :--- | :--- | :--- |
| **Wave 1 (Foundation)** | `5D-E2A` (`F-011` Stage 1 CI) + External Decisions (`DEC-EXT-01..04`) | **Serial Code (`E2A`) + Parallel Infra Decisions** | Establishes automated `typecheck`/`vitest`/`prisma migrate deploy` gate before any remediation PR merges. |
| **Wave 2 (Parallel Engineering Tracks)** | **Track A:** `5D-E2B` (`F-008` + `F-009` Stage A)<br>**Track B:** `5D-E2C` (`F-005` + `F-006`)<br>**Track C:** `5D-E2E` (`F-007` 6 UI modules) | **Parallel (3 Independent Tracks)** | Zero file overlap across Tracks A (infra/PG config), B (ledger/audit schema & moderation/professional services), and C (frontend `client/src/`). |
| **Wave 3 (Dependent Domain & Storage Tracks)** | **Track B2:** `5D-E2D` (`F-002` + `F-010`, after `5D-E2C`)<br>**Track A2:** `5D-E2F` (`F-009` Stage B, after `5D-E2B` & `DEC-EXT-02`) | **Parallel (2 Tracks, gated by Wave 2 predecessors)** | `5D-E2D` begins immediately once `5D-E2C` commits `schema.prisma`; `5D-E2F` begins once `5D-E2B` and S3/KMS credentials (`DEC-EXT-02`) are settled. |
| **Wave 4 (Final Integration & Cutover Gate)** | `5D-E2G` (`F-003` Mig #9 reconciliation → `F-004` deep startup guard → `F-011` Stage 2 packaging → `F-001` controlled prod gate) | **Strictly Serial** | Requires all Waves 1–3 green; executes pre-mig backup, `prisma migrate deploy`, JSON→PG reconciliation (`0` diffs), async `shadow_verify` soak, and final controlled activation gate verification. |
