# NeuroLink V1.1 — Phase 5D-DEP-5E Final Gate Report

**Document ID**: `PHASE5D-DEP5E-FINAL-GATE`  
**Phase**: `5D-DEP-5E` (VPS Deployment Readiness, Runbooks & Security Gate)  
**Verdict**: **`APPROVED WITH RESTRICTIONS`**  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`), `git diff --cached --stat = empty`

> [!CAUTION]
> **STOP — PHASE 5D-DEP-5E HARD GATE BOUNDARY**  
> **Do NOT automatically start DEP-6.** This phase delivers static VPS deployment readiness documentation and the single authorized `.gitignore` fix only. Zero Docker images were built, zero containers were started, and production deployment remains strictly blocked.

---

## Mandatory Program Status Lines

- `CURRENT_PC_DOCKER_INSTALLATION = NOT REQUIRED`
- `VPS_DOCKER_INSTALLATION = DEFERRED`
- `VPS_DEPLOYMENT = NOT PERFORMED`
- `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`
- `PHYSICAL_HIL = NOT PERFORMED`
- `FIRMWARE_BUILD = DEFERRED`
- `PRODUCTION_READINESS = NOT APPROVED`

---

## 1. External Backup Integrity (Pre-Edit Snapshot)

- **Backup Directory**: `D:\Antigravity\Neurolink_V1.1_backups_dep5e_20261227T201036Z`
- **Manifest**: [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep5e_20261227T201036Z/backup_manifest.json)
- **Verification**: **`13/13` files verified** readable with repaired inherited user-only ACLs (`KHANHTRINHKISS\kissk:(I)(F)` under protected root `D:PAI` `KHANHTRINHKISS\kissk:(OI)(CI)(F)`, zero broad groups; `13/13` byte-size and 64-hex SHA-256 match against `backup_manifest.json`; `12/12` unmodified repo files still match exact disk SHA-256 post-edit while `.gitignore` was intentionally updated per Step A), `excludes_secrets_and_dumps = true`, `icacls_exit_code = 0`.

---

## 2. Files Created / Modified (Verified Disk State)

| Action | File Path | Bytes | Lines | Full 64-Hex SHA-256 / Scope |
| :--- | :--- | :---: | :---: | :--- |
| **Modified (Only Existing File)** | [`.gitignore`](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L1-L57) | `1136` | `57` | `8ab48abb5d771236ff2bac6d0a43dfe9210f696d8d2cb3d3a1f3c53c3a3b9973` *(added `!.env.staging.example` at L10; pre-edit SHA-256 `a28dd31a463ff48abbd5fdec56dedf41e2076e4f88076488fd753056f7032361`)* |
| **Created (Doc 1/7)** | [PHASE5D_DEP5E_VPS_ARCHITECTURE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_VPS_ARCHITECTURE.md) | `10475` | `123` | `b655624b5071cc46da76aabc79e536c7d1df486238f8e7def609a17cd227eb0b` |
| **Created (Doc 2/7)** | [PHASE5D_DEP5E_HOST_REQUIREMENTS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_HOST_REQUIREMENTS.md) | `6694` | `63` | `bb256edfb5c24877e8ed59dc4b73e7b994470267e0f32b7a6d85d6f5bf07efb7` |
| **Created (Doc 3/7)** | [PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md) | `11524` | `100` | `be8b5135fcb6353fe417ed5d619dc03f22d0a29d13cf30a34330abcb5e0bc1f8` |
| **Created (Doc 4/7)** | [PHASE5D_DEP5E_DEPLOYMENT_RUNBOOK.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_DEPLOYMENT_RUNBOOK.md) | `13101` | `242` | `7b05c153d126fef909e6d43c0b1c8c71e3893a20098ec8624ff83a11e251b5b9` |
| **Created (Doc 5/7)** | [PHASE5D_DEP5E_BACKUP_AND_RESTORE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_BACKUP_AND_RESTORE.md) | `7155` | `134` | `a9384b1246ccb70114ec8eeb8ff81260a67d6122bae2ff51c83617c3d7a64706` |
| **Created (Doc 6/7)** | [PHASE5D_DEP5E_SECURITY_BLOCKERS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_SECURITY_BLOCKERS.md) | `7998` | `33` | `6661717c4e06de2009c814612f69df8b37142eb935a584d4b3ddcad44fdfe157` |
| **Created (Doc 7/7)** | [PHASE5D_DEP5E_FINAL_GATE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_FINAL_GATE.md) | — | — | Self-documenting final gate report (hash computed post-write in validation summary). |

---

## 3. Portability Summary ([PHASE5D_DEP5E_VPS_ARCHITECTURE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_VPS_ARCHITECTURE.md))

- **Open Linux Defect**: [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L75) checks `C:/Windows/Fonts/arial.ttf` / `arialbd.ttf`, falling back to `"Helvetica"` on Linux containers (breaks Vietnamese PDF diacritics until Linux UTF-8 TTF registration + PDF runtime test in an authorized phase).
- **Clean Across Remaining Surfaces**: `0` hardcoded Windows runtime paths outside `app.py:70-75`, `580/580` relative imports (`0` case mismatches), `39/39` path-case checks passed, `node_red/settings.js` CRLF harmless to Node.js (minor cleanup candidate), `embedded-postgres` devDependency-only (`0` non-dev OS-restricted packages), `SIGINT`/`SIGTERM` shutdown verified in [server/src/index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L122-L123), `9` Prisma SQL migrations verified (`0` Windows SQL hits), `.gitignore` fixed.

---

## 4. Environment & Secrets Summary ([PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md))

- **53/53 Parity**: `.env.staging.example` (`53`), `docker-compose.yml` (`53`), `Caddyfile` (`2` subset). `10` required (`${VAR:?...}`), `43` optional; `8` secret, `45` non-secret; `2` build-time, `51` runtime; `3` DNS-dependent; `12` VPS-specific; `0` secret literals or dev fallbacks.
- **Rotation & Open Gaps**: Dual-step rotation documented for Postgres, `QEEG_INTERNAL_TOKEN`, `NODERED_INGEST_SECRET`/`NODERED_CREDENTIAL_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and `LEDGER_HMAC_SECRET` chain-verification constraint. `GAP-01` (`rotate-key`) remains open; `F-001` untouched.

---

## 5. Runbook Summary ([PHASE5D_DEP5E_DEPLOYMENT_RUNBOOK.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_DEPLOYMENT_RUNBOOK.md))

- Covers non-root `deploy` user + SSH/UFW hardening (`22`, `80`, `443`), official `docs.docker.com` DEB822 APT install for Ubuntu & Debian, `/opt/neurolink`, Git commit pinning warning, `.env.staging` (`chmod 600`), `caddy validate` + `docker compose config`, build, staged `up -d --wait postgres`, explicit manual `prisma migrate deploy` / `status` via the `server/Dockerfile` `build` stage (`neurolink-staging-server-migrate` on `neurolink-staging_data_net`, never auto-migrate), 10-item runtime verification checklist, safe non-destructive rollback (never `down -v`), and routine maintenance.

---

## 6. Backup & Restore Summary ([PHASE5D_DEP5E_BACKUP_AND_RESTORE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_BACKUP_AND_RESTORE.md))

- Defines online logical `pg_dump -Fc`, volume `tar.gz` archival (`server_uploads`, `server_state`, `server_verification_docs`, `caddy_data`, `caddy_config`), `age`/`gpg` encryption + SHA-256 verification, isolated disposable restore drills, and RPO/RTO as **Owner Decisions**. Explicitly flags **missing off-host automated backup + PITR as a PRODUCTION BLOCKER**.

---

## 7. Security Blockers Summary ([PHASE5D_DEP5E_SECURITY_BLOCKERS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5e/PHASE5D_DEP5E_SECURITY_BLOCKERS.md))

- Tracks all `10` core security dimensions + `4` additional controls (`qeeg_service/app.py:70-75`, optional `/api/devices/gateway/verify-auth` edge block, `@sha256` pinning, Trivy/`hadolint`) with zero weakening (`PRODUCTION_READINESS = NOT APPROVED`).

---

## 8. Static Validation Results

- **Source Artifact**: `C:\Users\kissk\.gemini\antigravity\brain\41533415-5fc8-44c8-b2ca-bd6b9535971e\scratch\dep5e_validation.json`
- **`.gitignore` Verification (`git check-ignore`)**:
  - `.env.staging.example`: exit `1` (**NOT ignored**, matched negated rule `.gitignore:10:!.env.staging.example`)
  - `.env.staging`: exit `0` (**IGNORED**, `.gitignore:8:.env.*`)
  - `.env`: exit `0` (**IGNORED**, `.gitignore:7:.env`)
  - `server/.env`: exit `0` (**IGNORED**, `.gitignore:7:.env`)
  - `.env.example`: exit `1` (**NOT ignored**, matched negated rule `.gitignore:9:!.env.example`)
- **Integrity & Hygiene**: `12/12` other backed-up files SHA-256 match (`0` mismatches); `F-001` (`state-store.config.ts`) SHA-256 unchanged (`1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`); `53/53` env var parity; `0` secret literals; `0` hardcoded Windows runtime paths outside `qeeg_service/app.py:70-75`; `580/580` imports clean; `PG_PROC=0`; `LISTEN_5432=0`; `git diff --cached --stat` empty.

---

## 9. Adversarial Review Gate Status

- **Status**: **Pending Wave 4 Execution** — Independent zero-context adversarial review (`adversarial-review-gate`) executes **after** these 7 deliverables are completed. Do **not** treat DEP-5E as finally cleared until Wave 4 returns `GATE_STATUS: APPROVED`.

---

## 10. Git Status & HEAD

- **Branch / HEAD**: `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`
- **Staged Diff**: `git diff --cached --stat` is **empty**.
- **Uncommitted Notice**: All DEP-5A..5E files remain uncommitted working-tree changes on Windows and must be reviewed and committed in an authorized phase before VPS `git clone`.

---

## 11. Docker Runtime Status

- **Docker Engine on Dev PC**: Not installed (`CURRENT_PC_DOCKER_INSTALLATION = NOT REQUIRED`).
- **VPS / CI Builds & Runtime**: Not executed (`VPS_DOCKER_INSTALLATION = DEFERRED`, `VPS_DEPLOYMENT = NOT PERFORMED`, `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`).

---

## 12. Remaining Owner Decisions

1. **Public Domain, DNS & ACME Email**: Provision staging/production domain, DNS `A`/`AAAA`, ACME `email` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L22), `STAGING_SITE_ADDRESS`, `CORS_ORIGINS`, and `PROXY_HSTS_MAX_AGE=31536000`.
2. **`MAX_UPLOAD_MB` Product Cap**: Confirm `<= 8MB` (default `5MB`) or raise `Caddyfile` `/api/*` `max_size` beyond `35MB`.
3. **RPO / RTO & Retention Tiers**: Define formal recovery objectives and off-host retention schedule (plus WAL/PITR architecture).
4. **`LEDGER_HMAC_SECRET` Rotation Policy**: Approve key-versioning / re-signing design before production rotation.
5. **Phase 5D `F-001` Cutover & `GAP-01` (`rotate-key`)**: Schedule `STATE_STORE_BACKEND=postgres` cutover approval and device key rotation endpoint implementation.

---

## 13. Production Blockers & Exact Rollback Procedure

- **Key Production Blockers**: Missing automated off-host backup + PITR + restore drill; `DOCKER_RUNTIME_VALIDATION = NOT PERFORMED`; unverified public TLS/DNS; `F-001` blocking production Postgres; open `GAP-01` (`rotate-key`); open `qeeg_service/app.py:70-75` Linux Vietnamese PDF font defect; pending `@sha256` pinning + Trivy/`hadolint`; `PHYSICAL_HIL = NOT PERFORMED`; `FIRMWARE_BUILD = DEFERRED`.
- **DEP-5E Rollback Procedure**:
  1. Restore [`.gitignore`](file:///D:/Antigravity/Neurolink_V1.1/.gitignore) (`1113` bytes, SHA-256 `a28dd31a463ff48abbd5fdec56dedf41e2076e4f88076488fd753056f7032361`) from `D:\Antigravity\Neurolink_V1.1_backups_dep5e_20261227T201036Z\.gitignore`.
  2. Remove `D:\Antigravity\Neurolink_V1.1\verification_docs\phase5d\dep5e\` if reverting DEP-5E documentation.
  3. Re-verify `13/13` backup hashes against [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep5e_20261227T201036Z/backup_manifest.json).
