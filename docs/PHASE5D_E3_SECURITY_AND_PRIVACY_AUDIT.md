# Phase 5D-E3 Security & Privacy Audit (Workstream F)

> **Phase:** `5D-E3` (Deployment Readiness & Hosting Architecture Audit — Read-Only)  
> **Scope:** Workstream F — 13-Domain Production Security, Privacy, PHI/EEG Governance, Audit Immutability, & Offline Dependency Inventory  
> **Repository Baseline:** `D:\Antigravity\Neurolink_V1.1` (`offline` static inspection — `npm audit` not executed)  
> **Final Gate Decision:** **`READY WITH RESTRICTIONS`** *(readiness to begin deployment implementation planning ONLY — does NOT authorize deployment, PG cutover, prod data migration, public EEG/qEEG exposure, or prod release!)*

---

## 1. Executive Summary & Gate Verdict

**Gate Verdict: `READY WITH RESTRICTIONS`**

NeuroLink already implements substantial application-layer security controls (`E3-023`: `helmet`, DB-backed `pbl4_sid` SHA-256 sessions, `Origin` + `timingSafeEqual` CSRF synchronizer tokens, `isProduction` secret fail-closed guards, anti-self-verification, `EegAccessAuditLog` immutability trigger + `RESTRICT` FKs, and C2.1 training-eligibility gating). However, deployment is **blocked by critical boundary gaps (`E3-002`, `E3-003`) and high-severity privacy, encryption, consent, and audit-integrity defects (`E3-010`, `E3-011`, `E3-012`, `E3-013`, `E3-015`, `E3-019`)**.

---

## 2. Complete 13-Domain Security & Privacy Control Matrix

| # | Security / Privacy Domain | Inspected Files & Controls | Observed Posture | Status / Linked Finding(s) |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **HTTPS, Secure Cookies & Headers** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43-L118), [auth.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L16) | `x-powered-by` off, `trust proxy=1` in prod, `helmet`, `pbl4_sid` (`httpOnly`, `secure: isProduction`, `sameSite: 'lax'`, host-only). **Gap:** `/clinical-workstation` `WORKSTATION_CSP` allows `'unsafe-eval'`, `'unsafe-inline'`, external CDNs, and `localhost:*`. | `Partial` (`E3-013`, `E3-023`) |
| **2** | **Secrets Management** | [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L10-L94), [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L11-L81), [pg-daemon.ts](file:///D:/Antigravity/Neurolink_V1.1/server/scripts/pg-daemon.ts#L8-L14) | `env.ts` and `settings.js` fail closed in `production` if prod secrets equal dev defaults. **Gaps:** `flows.json` embeds hardcoded dev fallback secret literals; `.env.example` omits 10+ keys; `pg-daemon.ts` has dev literal. | `Partial` (`E3-002`, `E3-020`, `E3-021`) |
| **3** | **CORS & CSRF** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L85-L97), [csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L15-L113), [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L236-L242) | Express enforces `CORS_ORIGINS`, `X-Forwarded-Host` allowlist check in prod, disables dev tunnels in prod, and validates `X-CSRF-Token` (`timingSafeEqual`). **Gaps:** FastAPI sets `allow_origins=["*"]` + `allow_credentials=True`; `/ws/hardware` lacks `Origin` check. | `Fail (FastAPI/WS)` (`E3-003`, `E3-013`, `E3-023`) |
| **4** | **Auth, RBAC/ABAC & Verification** | [auth.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/auth.ts#L30-L79), [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L22-L377), [moderation.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.routes.ts#L44-L51) | DB-backed SHA-256 `Session`, `ACTIVE` status gate, 5-action verification FSM, anti-self-verification (`403`), legacy `PATCH` disabled (`410`) in prod. **Gap:** `deleteProfessionalProfile` cascades to wipe verification audit logs. | `Partial` (`E3-012`, `E3-023`) |
| **5** | **EEG Consent Enforcement** | [eeg-access.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L58-L429), [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L129-L449), [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L343-L363) | Verified-pro + explicit owner consent + uniform `403` anti-enumeration; C2.1 training eligibility fails closed without active unexpired `AI_TRAINING` grant. **Gap:** PG `grantConsent` hardcodes `CLINICAL_REVIEW` with no `expiresAt` or `AI_TRAINING` path. | `Partial` (`E3-011`, `E3-023`) |
| **6** | **File Access Control** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L109), [upload.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L17-L47), [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100), [verification.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.routes.ts#L53-L129) | Credential docs stored privately in `storage/verification_docs`, owner/`ADMIN`-gated with SHA-256 tamper check, `nosniff`, sandbox CSP, `no-store`. **Gaps:** `/uploads` is public unauthenticated static; verification docs are plaintext on local disk & written before `$transaction`; `EegRawArtifact` has 0 S3/KMS implementation. | `Partial` (`E3-010`, `E3-017`, `E3-023`) |
| **7** | **Audit Logging & Immutability** | [migration.sql #9](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L352-L371), [migration.sql #7](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L188-L192), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L445-L948) | `EegAccessAuditLog` has `BEFORE UPDATE OR DELETE` trigger + `ON DELETE RESTRICT`. **Gaps:** `CreditTransaction` trigger deadlocks with `CASCADE` wallet/user delete + loses `SET NULL` provenance; `VerificationAuditLog`, `ContributionReview`, `ConsultationReply` cascade-delete with no trigger. | `Partial` (`E3-012`, `E3-023`) |
| **8** | **Rate Limiting** | [rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L11-L44), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L121-L123) | 8 tiered limiters defined (`globalLimiter`, `ingestLimiter`, `authLimiter`, `financialLimiter`, etc.). **Gaps:** In-memory store only (single-process); `writeLimiter` missing on 10 mutating route modules; FastAPI & Node-RED unthrottled/unauth. | `Partial` (`E3-002`, `E3-003`, `E3-015`) |
| **9** | **Backup & Transport Encryption** | [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L108), [pg_hba.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/pg_hba.conf#L113-L122), `server/storage/backups/` | `#ssl = off`, `pg_hba.conf` uses `password` instead of `scram-sha-256`, `59` backup files (`3.10 MB`) sit unencrypted on local disk, zero off-host backup encryption or WAL/PITR. | `Fail` (`E3-009`, `E3-010`) |
| **10** | **Retention & Deletion (GDPR)** | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L29-L37), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1123-L1236) | Only hourly `Session` purge exists (`index.ts:29-37`). `EegRawArtifact.retentionUntil`/`purgedAt`/`legalHold` and `EegDataset.deletedAt` have zero automated purge or GDPR erasure workflows. | `Fail` (`E3-019`) |
| **11** | **PHI & De-identification** | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868-L1119), [neural-db.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.schemas.ts#L51), [qeeg-save.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-save.service.ts#L37) | Zod schemas enforce `deidentifiedConfirmed: true` at API boundary and `training-eligibility.policy.ts` enforces it. **Gap:** DB schema sets `NeuralTrainingSample.deidentifiedConfirmed @default(true)` while `EegDataset.deidentifiedAttested` remains `false` in `createWithTransaction`. | `Partial` (`E3-011`) |
| **12** | **Logging & Monitoring** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L53-L82), [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L462) | Request logger redacts sensitive query keys (`L53-58`). **Gaps:** Plain-text stdout only, `x-request-id` not echoed in headers, PG `#logging_collector = off`, zero Sentry/Prometheus/APM alerting. | `Partial` (`E3-014`) |
| **13** | **Offline Dependency Inventory** | [server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json), [client/package.json](file:///D:/Antigravity/Neurolink_V1.1/client/package.json), `qeeg_service/` | Present: `helmet` (`^8.3.0`), `express-rate-limit` (`^8.7.1`), `bcryptjs`, `cookie-parser`, `cors`, `express` (`^5.3.0`), `multer` (`^2.5.0`), `zod`, `@prisma/client`. Missing: `rate-limit-redis`, `connect-pg-simple`, `pino`/`winston`, `@sentry/*`, `prom-client`, `@aws-sdk/*`/`minio`, `qeeg_service/requirements.txt`. (`npm audit` not run offline.) | `Partial` (`E3-007`, `E3-010`, `E3-014`, `E3-015`) |

---

## 3. Detailed Security & Privacy Finding Cards (Workstream F)

### Finding E3-002

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-002` |
| **Severity** | `CRITICAL` |
| **Evidence (file:line)** | [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L11-L84), [node_red/flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json) (`POST /device/command`, 4 Function nodes) |
| **Current behavior** | Node-RED runs without `adminAuth`, `httpNodeAuth`, `httpAdminRoot`, `uiHost`, or `https` on `0.0.0.0:1880`, exposing arbitrary code execution (editor Function nodes) and unauthenticated ESP32 command injection (`POST /device/command`), with hardcoded dev fallback secrets in `flows.json`. |
| **Production impact** | Full host compromise (RCE), secret disclosure, and unauthorized physical/telemetry commands sent to connected medical IoT devices if port `1880` is reachable from untrusted networks. |
| **Recommended remediation** | Isolate Node-RED off public interfaces (`uiHost: '127.0.0.1'` or private management VLAN/VPN only), set `httpAdminRoot: false` in prod (or `adminAuth` + WireGuard/VPN), enforce `httpNodeAuth` + shared-secret check on `/device/command`, and strip all fallback secret literals from `flows.json`. |
| **Dependencies** | Network firewall & VPN segmentation (`Workstream G`). |
| **Acceptance criteria** | External probes to `:1880` blocked; unauthenticated admin/HTTP requests rejected (`401`/`404`); `flows.json` contains zero secret literals. |

### Finding E3-003

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-003` |
| **Severity** | `CRITICAL` |
| **Evidence (file:line)** | [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L236-L242), [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2408-L2679), [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L133-L194) |
| **Current behavior** | FastAPI `qeeg_service` binds `0.0.0.0:8001` with `allow_origins=["*"]` + `allow_credentials=True`, zero authentication, unbounded `await file.read()`, and unbounded `csvText`. Express `qeeg.routes.ts` forwards calls with no internal auth header. |
| **Production impact** | Unauthenticated external callers can submit arbitrary EEG files or exhaust service RAM via unbounded uploads/CSV payloads, and wildcard+credentials CORS violates browser security boundaries. |
| **Recommended remediation** | Bind FastAPI privately (`127.0.0.1`/internal subnet), enforce an internal shared-secret / mTLS auth header checked on every analysis/upload endpoint, remove wildcard+credentials CORS, and enforce byte-size limits matching Express (`MAX_UPLOAD_MB`, `csvText <= 1.8 MB`). |
| **Dependencies** | `E3-007` (container packaging), `E3-006` (network isolation). |
| **Acceptance criteria** | Unauthenticated FastAPI calls return `401`/`403`; oversized uploads/CSV return `413`; `:8001` unreachable from public internet. |

### Finding E3-010

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-010` *(tracks Phase 5D `F-009`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [postgresql.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/postgresql.conf#L108), [pg_hba.conf](file:///D:/Antigravity/Neurolink_V1.1/server/data/db/pg_hba.conf#L113-L122), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L109), [uploadVerification.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L100), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1243) |
| **Current behavior** | PG `#ssl = off` and `pg_hba.conf` `password` auth; plaintext `verification_docs/` and unencrypted local `backups/`; public unauthenticated `/uploads`; zero S3/KMS driver for `EegRawArtifact`. |
| **Production impact** | Exposes DB credentials/data in transit, leaves sensitive clinician verification IDs and DB backups unencrypted at rest, and leaves raw EEG artifacts without encrypted private storage. |
| **Recommended remediation** | Enforce PG TLS (`verify-full`) + `scram-sha-256` (`Stage A`), and deploy SSE-KMS (`AES-256-GCM`) private S3/R2/MinIO storage (`Stage B`) for `EegRawArtifact`, verification docs, and off-host backups, while ensuring `/uploads` stores strictly public social assets. |
| **Dependencies** | `DEC-EXT-01`, `DEC-EXT-02`; Stage A blocks `E3-001`. |
| **Acceptance criteria** | PG requires TLS + `scram-sha-256`; verification docs, backups, and `EegRawArtifact` objects are encrypted at rest and fail closed when KMS/bucket config is absent. |

### Finding E3-011

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-011` *(tracks Phase 5D `F-002` & `F-010`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [prisma-eeg-dataset.repository.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/prisma-eeg-dataset.repository.ts#L156-L363), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L868-L1119) |
| **Current behavior** | PG `grantConsent` hardcodes `CLINICAL_REVIEW`, no `expiresAt`, and `v1.0-legacy-json` (cannot grant `AI_TRAINING`); `createWithTransaction` omits `deidentifiedAttested` (`false`); `NeuralTrainingSample.deidentifiedConfirmed` defaults `@default(true)`. |
| **Production impact** | Prevents granular `AI_TRAINING` consent lifecycle management in PG and weakens DB-level guarantees against accidental un-deidentified sample insertion. |
| **Recommended remediation** | Add scope/expiry/policy parameters to PG consent endpoints (`F-002`), flip `NeuralTrainingSample.deidentifiedConfirmed` DB default to `false` via migration, and set `deidentifiedAttested=true` on attested QEEG dataset saves (`F-010`). |
| **Dependencies** | `E3-012` (`5D-E2C` schema ordering); blocks `E3-001`. |
| **Acceptance criteria** | `AI_TRAINING` consent grant/expiry/revoke and `@default(false)` de-identification constraints pass isolated PG integration and C2.1 export tests. |

### Finding E3-012

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-012` *(tracks Phase 5D `F-005` & `F-006`)* |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L401-L948), Mig #7 [migration.sql](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261118100000_fintech_ledger_and_payments/migration.sql#L166-L192), [professional.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts#L74) |
| **Current behavior** | `CreditWallet`/`CreditTransaction` `CASCADE` deadlocks with `trg_immutable_credit_transaction` and `SET NULL` drops provenance; `VerificationAuditLog`, `ContributionReview`, and `ConsultationReply` cascade-delete on parent removal without immutability triggers. |
| **Production impact** | Financial ledger/user deletes deadlock at DB level, and profile/post removals wipe regulatory credential verification and clinical consultation audit trails. |
| **Recommended remediation** | Migrate all 5 ledger FKs and 6 audit parent FKs to `ON DELETE RESTRICT`, add `trg_immutable_verification_audit_log`, and convert profile/post deletion flows to soft-archive/status transitions. |
| **Dependencies** | Blocks `E3-008`, `E3-011`, and `E3-001`. |
| **Acceptance criteria** | Isolated PG tests confirm `RESTRICT` prevents audit/ledger cascades and trigger blocks `UPDATE`/`DELETE` on `VerificationAuditLog`. |

### Finding E3-013

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-013` |
| **Severity** | `HIGH` |
| **Evidence (file:line)** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L43-L118), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L199-L257), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L794) |
| **Current behavior** | `/clinical-workstation` uses `WORKSTATION_CSP` with `'unsafe-inline'`, `'unsafe-eval'`, external CDNs, and `localhost:*`; `/ws/hardware` lacks `Origin` verification; `wifiSetCommand` embeds raw device `apiKey` in WS query strings. |
| **Production impact** | Expands XSS/CSWSH attack surface on clinical workstation and hardware WebSocket endpoints and risks leaking device credentials into URL telemetry. |
| **Recommended remediation** | Retire/bundle legacy workstation HTML without `'unsafe-eval'` or `localhost:*`, enforce `Origin` validation on browser `/ws/hardware` upgrades, and move device WS credentials to headers (`X-Device-Key`). |
| **Dependencies** | `E3-006`, IoT WS client alignment (`Workstream E`). |
| **Acceptance criteria** | Zero `'unsafe-eval'`/`localhost:*` in prod CSP; unlisted browser `Origin` WS upgrades fail with `403`; WS provisioning omits `?key=` query strings. |

### Finding E3-015

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-015` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L11-L44), [realtime.bus.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.bus.ts#L3-L65), 10 uncovered route modules |
| **Current behavior** | Rate limiters, SSE streams, and WS buffers are in-memory single-process maps; `writeLimiter` is applied on only 3 route modules (`messages`, `posts`, `users`) and missing across 10 other mutating modules. |
| **Production impact** | Write-heavy routes (communities, contributions, devices, eeg-access, moderation, neural-db, notifications, admin-rewards, self-service, verification) lack `60/min` throttling, and multi-replica scaling breaks rate-limit and SSE consistency. |
| **Recommended remediation** | Wire `writeLimiter` onto all 10 uncovered mutating route modules; restrict Stage 1 deployment to single Express instance (or sticky sessions) and plan Redis-backed rate limiting + pub/sub for horizontal scaling. |
| **Dependencies** | Hosting architecture (`Workstream G`). |
| **Acceptance criteria** | Route-middleware tests verify `writeLimiter` across all mutating modules; single-instance vs Redis scaling boundary documented. |

### Finding E3-019

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-019` |
| **Severity** | `MEDIUM` |
| **Evidence (file:line)** | [index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L29-L37), [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1123-L1236) |
| **Current behavior** | `index.ts` schedules only hourly `Session` deletion. Despite `EegRawArtifact.retentionUntil`, `purgedAt`, `legalHold`, and `EegDataset.deletedAt` existing in the schema, zero automated retention-purge or GDPR right-to-erasure workflows exist. |
| **Production impact** | Expired or soft-deleted EEG data and uploaded verification documents are retained indefinitely, increasing breach blast radius and blocking compliance with data-retention and user-erasure policies. |
| **Recommended remediation** | Implement a scheduled retention-purge and erasure worker (respecting `legalHold` and immutable `EegAccessAuditLog` anonymization/pseudonymization rules) alongside `EegRawArtifact` Stage B storage. |
| **Dependencies** | `E3-010` (`F-009` Stage B `EegRawArtifact` driver), `E3-012` (`RESTRICT` FK alignment). |
| **Acceptance criteria** | Automated purge job deletes/purges expired non-held artifacts and updates `purgedAt` while preserving immutable anonymized audit logs; verified by integration tests. |

### Finding E3-023

| Field | Value |
| :--- | :--- |
| **Finding ID** | `E3-023` |
| **Severity** | `INFORMATIONAL` *(Positive Verified Security Controls)* |
| **Evidence (file:line)** | [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L63-L84), [auth.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/auth.ts#L30-L79), [csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L15-L113), [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L78-L94), [moderation.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.routes.ts#L44-L51), [verification.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L310-L357), [migration.sql #9](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/migrations/20261225183000_add_eeg_governance_and_communities/migration.sql#L287-L371), [training-eligibility.policy.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L129-L449), [fileSecurity.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/fileSecurity.ts#L164-L292), [ci-quality-gates.yml](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml) |
| **Current behavior** | Verified positive baseline controls are active in codebase: `helmet` headers, SHA-256 DB-backed sessions with `ACTIVE` user enforcement, `Origin` + `timingSafeEqual` CSRF protection, `NODE_ENV=production` fail-closed secret guards, `410 LEGACY_ENDPOINT_DISABLED` on legacy verification override, anti-self-verification (`403`), `EegAccessAuditLog` `BEFORE UPDATE OR DELETE` trigger + `RESTRICT` FKs + partial unique active consent indexes, C2.1 fail-closed AI training eligibility policy, magic-byte/polyglot/EXIF stripping in `fileSecurity.ts`, and `ci-quality-gates.yml`. |
| **Production impact** | Establishes a strong foundational security posture that must be preserved (zero regressions) during Phase 5D-E2 remediation and deployment packaging. |
| **Recommended remediation** | Maintain all listed controls under regression test gates in `ci-quality-gates.yml` across all upcoming PRs. |
| **Dependencies** | None. |
| **Acceptance criteria** | All CI quality gates and security regression tests remain green (`0` skipped) prior to any production deployment approval. |
