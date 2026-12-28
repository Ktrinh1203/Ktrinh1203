# NeuroLink V1.1 — Phase 5D-DEP-5C Storage & Persistence

**Document ID**: `PHASE5D-DEP5C-STORAGE`  
**Phase**: `5D-DEP-5C` (Runtime Write Paths, Named Volumes & Backup Discipline)  
**Primary Artifact**: [docker-compose.yml#L284-L288](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L284-L288)

---

## 1. Audited Runtime Write Paths Across All 5 Services

| Service | Container Runtime Write Paths | Persistence Strategy | Rootfs Mode | `tmpfs` Mounts |
| :--- | :--- | :--- | :--- | :--- |
| **`postgres`** | `/var/lib/postgresql/data` (tables, WAL, pg_stat); `/var/run/postgresql` (Unix sockets/PID); `/dev/shm` | Named volume `postgres_data` ([docker-compose.yml#L35](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L35)); `shm_size: 128m` | `read_only: false` | None |
| **`server`** | `/app/server/uploads` (`UPLOAD_DIR="uploads"`, [server/src/app.ts#L117](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L117)); `/app/server/storage/state` ([json-eeg-dataset.repository.ts#L19-L22](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L19-L22)); `/app/server/storage/verification_docs` ([uploadVerification.ts#L7](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7)); `/tmp` | 3 named volumes (`server_uploads`, `server_state`, `server_verification_docs`, [docker-compose.yml#L155-L157](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L155-L157)) | `read_only: true` | `/tmp` |
| **`qeeg_service`** | In-memory `BytesIO`/`StringIO` only (PDF/CSV export); `/tmp` (Python/SciPy/ReportLab temp scratch) | Stateless (no persistent volume needed) | `read_only: true` | `/tmp` |
| **`node_red`** | `/data/node_red/.config.runtime.json`, `.config.nodes.json` (`userDir: __dirname`, [node_red/settings.js#L111](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L111)); in-memory `contextStorage` ([node_red/settings.js#L169-L173](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L169-L173)); `/tmp` | Ephemeral stateless runtime metadata in container rootfs (see Section 3) | `read_only: false` | `/tmp` |
| **`client`** | `/var/cache/nginx` (temp/proxy buffers), `/var/run` (PID/lock), `/tmp` | Stateless Nginx static asset serving | `read_only: true` | `/tmp`, `/var/cache/nginx`, `/var/run` |

---

## 2. Named Volumes Inventory & Ownership Compatibility

All persistent staging data uses Docker-managed named volumes ([docker-compose.yml#L284-L288](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L284-L288)):

| Volume Name | Mounted Target | Service | Host Bind Mounts | Reuses Local Dev/Prod DB? | Non-Root Ownership & Fresh-Volume Behavior |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **`postgres_data`** | `/var/lib/postgresql/data` | `postgres` | `0` | **No** (isolated staging volume) | Official entrypoint sets `postgres:postgres` ownership on initial boot (`POSTGRES_INITDB_ARGS: "--encoding=UTF8 --locale=C"`). |
| **`server_uploads`** | `/app/server/uploads` | `server` | `0` | **No** | [server/Dockerfile#L47-L48](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L47-L48) pre-creates directory with `chown -R node:node`, so Docker seeds empty named volume ownership as `node:node` (`1000:1000`). |
| **`server_state`** | `/app/server/storage/state` | `server` | `0` | **No** | Pre-chowned `node:node` in image. On an empty named volume (`!loadedFromDisk`), [JsonEegDatasetRepository.ensureSeeded()](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L293-L302) and [JsonCommunityRepository.ensureSeeded()](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L304-L311) automatically write default `eeg_datasets.json` and `communities.json` snapshots atomically via temp-file rename. |
| **`server_verification_docs`** | `/app/server/storage/verification_docs` | `server` | `0` | **No** | Pre-chowned `node:node` in image; `PRIVATE_VERIFICATION_DIR` ([uploadVerification.ts#L7-L9](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L9)) safely ensures directory existence on startup. |

- **`HOST_BIND_MOUNTS=0`**: Verified zero host bind mounts across all services in `docker-compose.yml`.
- **Zero Local State Leakage**: Local dev `.env`, database dumps, `server/data`, `server/uploads`, and `server/storage` are explicitly excluded from build contexts by [.dockerignore#L13-L31](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L13-L31) and never mounted into Compose containers.

---

## 3. Why `node_red` Does NOT Mount a Volume Over `/data/node_red`

- [node_red/Dockerfile#L21-L23](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L21-L23) bakes `settings.js` and `flows.json` directly into `/data/node_red/` with `chmod 0444` and `chown nodered:nodered`.
- Mounting a fresh or reused named volume (or `tmpfs`) onto `/data/node_red` would **shadow** `/data/node_red/settings.js` and `/data/node_red/flows.json` (or persist stale flow definitions across image rebuilds, preventing security/flow updates from taking effect).
- Because `NODERED_ENABLE_ADMIN=false` disables runtime flow editing in staging and `contextStorage` is in-memory (`memory` module, [node_red/settings.js#L170-L172](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L170-L172)), keeping `/data/node_red` unmounted inside the container image preserves immutable flow integrity (`NODERED_SHADOWING=false`).

---

## 4. Staging Backup & Restore Strategy

| Volume | Backup Mechanism (Staging Host / CI) | Restore Mechanism | Verification & Storage Policy |
| :--- | :--- | :--- | :--- |
| **`postgres_data`** | Logical consistent dump via `docker compose exec -T postgres pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > backup.dump` (never raw live file copy while DB is running) | `docker compose exec -T postgres pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB" < backup.dump` | Compute and verify SHA-256 checksum; encrypt off-host (`age`/`gpg`/KMS); run scheduled restore rehearsal into a scratch volume before cutover. |
| **`server_uploads`** | Offline/quiesced tar archive via ephemeral Alpine container mounting volume read-only (`tar czf server_uploads.tar.gz -C /vol .`) | Unpack archive into target volume preserving `1000:1000` (`node:node`) ownership | SHA-256 checksum verification + off-host encrypted storage + file-count/permission audit. |
| **`server_state`** | Quiesced `tar czf server_state.tar.gz` (atomic JSON snapshots `eeg_datasets.json` & `communities.json`) | Unpack into `server_state` volume with `node:node` ownership prior to starting `server` | JSON schema parse validation (`Array.isArray`) + SHA-256 verification + restore rehearsal. |
| **`server_verification_docs`** | Quiesced encrypted `tar czf` archive (contains sensitive credential verification artifacts) | Unpack into `server_verification_docs` volume preserving `node:node` permissions | Mandatory encryption at rest off-host, SHA-256 verification, and access-control audit. |

*Note*: Zero local backup directories, database dumps, `.env` files, or workstation dev artifacts are mounted into `docker-compose.yml`.
