# NeuroLink V1.1 — Phase 5D-DEP-5E Backup & Restore Architecture

**Document ID**: `PHASE5D-DEP5E-BACKUP-AND-RESTORE`  
**Phase**: `5D-DEP-5E` (VPS Deployment Readiness, Runbooks & Security Gate)  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`)

> [!CAUTION]
> **PRODUCTION BLOCKER — MISSING OFF-HOST BACKUP AUTOMATION & PITR (**Verified Fact**)**  
> No automated backup scheduler, off-host encrypted replication, or PostgreSQL Point-in-Time Recovery (WAL archiving / PITR) exists yet in the repository. **Writing backup commands or scripts alone does NOT constitute backup readiness**—backups are unverified until an isolated restore drill succeeds. Missing automated off-host backups and PITR is an explicit **PRODUCTION BLOCKER**.

> [!NOTE]
> **Evidence Tier Legend**: **Verified Fact** | **Static Assumption** | **Recommendation** | **Unverified Runtime Behavior** | **Owner Decision**.

---

## 1. Persistent Data Inventory (Verified Fact)

In [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L323-L329), stateful persistence resides in 6 named Docker volumes:

| Volume | Mounted Service & Path | Contents | Backup Priority |
| :--- | :--- | :--- | :--- |
| **`postgres_data`** | `postgres` -> `/var/lib/postgresql/data` | Primary relational DB (users, sessions, devices, telemetry, ledger, verifications, consultations) | **Critical (Logical `pg_dump -Fc`)** |
| **`server_uploads`** | `server` -> `/app/server/uploads` | User-uploaded media & EEG files | **Critical** |
| **`server_state`** | `server` -> `/app/server/storage/state` | `eeg_datasets.json`, `communities.json` (active while `F-001` `STATE_STORE_BACKEND=json`) | **Critical** |
| **`server_verification_docs`** | `server` -> `/app/server/storage/verification_docs` | Private professional credential verification documents | **Critical (Sensitive PII/KYC)** |
| **`caddy_data`** | `proxy` -> `/data` | ACME TLS certificates & internal CA state | **Important** (recoverable via ACME rate limits) |
| **`caddy_config`** | `proxy` -> `/config` | Caddy auto-persisted runtime config JSON | **Low** (regenerated from `Caddyfile`) |

---

## 2. Backup & Restore Flow Architecture

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#ffffff',
    'tertiaryColor': '#ffffff',
    'mainBkg': '#ffffff',
    'nodeTextColor': '#000000',
    'clusterBkg': '#ffffff',
    'clusterBorder': '#111827',
    'textColor': '#000000',
    'edgeLabelBackground': '#ffffff'
  },
  'flowchart': {
    'curve': 'basis',
    'nodeSpacing': 45,
    'rankSpacing': 55
  }
}}%%
flowchart LR
    PG["postgres Container<br/>pg_dump -Fc (Online)"] -->|"Stream to Host"| STG["VPS Staging Dir<br/>/opt/neurolink-backups"]
    VOL["Named Volumes<br/>uploads, state, verif_docs, caddy"] -->|"docker run tar.gz"| STG
    STG -->|"age / gpg Encrypt<br/>+ SHA-256"| OFF["Off-Host Encrypted Storage<br/>(S3 / B2 / Remote VPS)"]
    OFF -->|"Quarterly Drill"| ISO["Isolated Disposable DB<br/>& Test Volumes"]
    ISO -->|"pg_restore + Smoke Check"| VER["Verified Restore Report"]
```

---

## 3. Logical Database & Volume Backup Procedures (Recommendation)

### 3.1 Logical PostgreSQL Backup (`pg_dump -Fc`)

Never copy raw `/var/lib/postgresql/data` files from a running `postgres` container (risk of torn pages / corrupt cluster). Always take an online logical custom-format dump (`-Fc`):

```bash
BACKUP_TS="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="/opt/neurolink-backups/${BACKUP_TS}"
mkdir -p "${BACKUP_DIR}" && chmod 700 "${BACKUP_DIR}"

cd /opt/neurolink/app
docker compose --env-file .env.staging exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-acl' \
  > "${BACKUP_DIR}/neurolink_pg_${BACKUP_TS}.dump"
```

### 3.2 Named Volume Archival (`tar.gz`)

For `server_uploads`, `server_state`, `server_verification_docs`, and `caddy_data`/`caddy_config`, archive via ephemeral read-only Alpine mount (pause writes or schedule during quiet window for strict consistency with `pg_dump`):

```bash
for vol in server_uploads server_state server_verification_docs caddy_data caddy_config; do
  FULL_VOL="neurolink-staging_${vol}"
  docker run --rm \
    -v "${FULL_VOL}:/source:ro" \
    -v "${BACKUP_DIR}:/backup" \
    alpine:3.20 tar -czf "/backup/${vol}_${BACKUP_TS}.tar.gz" -C /source .
done
```

### 3.3 Encryption & Off-Host Replication

Encrypt every bundle **before** off-host upload (`server_verification_docs` and `postgres_data` contain sensitive clinical and identity records):

```bash
tar -czf "/opt/neurolink-backups/neurolink_${BACKUP_TS}.tar.gz" -C "${BACKUP_DIR}" .
age -r "<AGE_PUBLIC_KEY>" -o "/opt/neurolink-backups/neurolink_${BACKUP_TS}.tar.gz.age" \
  "/opt/neurolink-backups/neurolink_${BACKUP_TS}.tar.gz"
sha256sum "/opt/neurolink-backups/neurolink_${BACKUP_TS}.tar.gz.age" > \
  "/opt/neurolink-backups/neurolink_${BACKUP_TS}.tar.gz.age.sha256"
# Transfer .age + .sha256 to immutable off-host object storage, then shred unencrypted staging dir.
```

---

## 4. Retention Tiers & RPO / RTO Governance

| Policy Dimension | Recommended Staging Baseline (**Recommendation**) | Production Governance (**Owner Decision**) |
| :--- | :--- | :--- |
| **Daily Logical + Volume Backups** | Retain `7` daily encrypted snapshots | **Owner Decision** (e.g., `14–30` daily) |
| **Weekly Snapshots** | Retain `4` weekly snapshots | **Owner Decision** (e.g., `8–12` weekly) |
| **Monthly Archive** | Not required for ephemeral staging | **Owner Decision** (compliance-driven) |
| **RPO (Recovery Point Objective)** | `<= 24 hours` (nightly `pg_dump`) | **Owner Decision** (requires WAL archiving / PITR if `< 24h`) |
| **RTO (Recovery Time Objective)** | Best-effort manual rebuild | **Owner Decision** (requires tested runbook timing) |

---

## 5. Isolated Restore Verification Drill (Mandatory Before Production)

> [!IMPORTANT]
> **Never execute a restore drill against the live `postgres_data` or `server_*` volumes.** Always restore into an isolated disposable container/network and verify row counts, checksums, and application reads.

1. Download the `.tar.gz.age` and `.sha256` from off-host storage; verify `sha256sum -c` and decrypt with `age -d`.
2. Spin up a disposable isolated Postgres container (`docker run -d --name nl_restore_test --network none -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=restore_test postgres:16-bookworm`).
3. Restore dump: `cat neurolink_pg_<TS>.dump | docker exec -i nl_restore_test pg_restore -U postgres -d restore_test --exit-on-error`.
4. Verify schema & table counts (`SELECT count(*) FROM "User";`, `"HardwareDevice";`, `"CreditTransaction";`, `"EegDataset";`).
5. Extract `server_state_<TS>.tar.gz`, `server_uploads_<TS>.tar.gz`, and `server_verification_docs_<TS>.tar.gz` into a temporary directory and verify JSON validity (`jq . eeg_datasets.json communities.json`) and sample file hashes.
6. Tear down `nl_restore_test` (`docker rm -f nl_restore_test`) and wipe decrypted temp files.
