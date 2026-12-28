# NeuroLink V1.1 — Phase 5D-DEP-5E Linux VPS Deployment Runbook

**Document ID**: `PHASE5D-DEP5E-DEPLOYMENT-RUNBOOK`  
**Phase**: `5D-DEP-5E` (VPS Deployment Readiness, Runbooks & Security Gate)  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`)

> [!IMPORTANT]
> **Pre-Deployment Git Notice (**Verified Fact**)**: Current Phase 5D `DEP-5A`..`DEP-5E` files (`server/Dockerfile`, `client/Dockerfile`, `qeeg_service/Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.env.staging.example`, updated `.gitignore`, and `verification_docs/phase5d/`) are currently uncommitted working-tree artifacts on the Windows dev PC. They **must** be reviewed, committed to an authorized release commit/tag, and pushed to the Git remote **before** `git clone` on the VPS will receive them.

---

## Stage A — Non-Root Deploy User, SSH Hardening & Firewall (Recommendation)

Run as `root` on a fresh Ubuntu 24.04/22.04 LTS or Debian 12 VPS:

```bash
# 1. Create non-root deploy user with sudo privileges
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh && chmod 700 /home/deploy/.ssh
cp /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys

# 2. Harden SSH (/etc/ssh/sshd_config.d/99-neurolink.conf)
cat <<'EOF' > /etc/ssh/sshd_config.d/99-neurolink.conf
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
EOF
sshd -t && systemctl reload ssh

# 3. Install baseline host utilities & configure UFW (ports 22, 80, 443 ONLY)
apt-get update && apt-get install -y git openssl curl ca-certificates ufw tar gzip jq
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status verbose
```

---

## Stage B — Official Docker Engine & Compose Plugin Install (Verified Fact)

> **Verified Official Documentation URLs**:  
> - Ubuntu: `https://docs.docker.com/engine/install/ubuntu/`  
> - Debian: `https://docs.docker.com/engine/install/debian/`

### B.1 Remove Conflicting Unofficial Packages (Ubuntu & Debian)

```bash
for pkg in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
  sudo apt-get remove -y "$pkg" || true
done
```

### B.2 Add Docker Official GPG Key & DEB822 Repository

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
```

- **Ubuntu (`ubuntu`)**:
  ```bash
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
  Types: deb
  URIs: https://download.docker.com/linux/ubuntu
  Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
  Components: stable
  Architectures: $(dpkg --print-architecture)
  Signed-By: /etc/apt/keyrings/docker.asc
  EOF
  ```

- **Debian (`debian`)**:
  ```bash
  sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
  Types: deb
  URIs: https://download.docker.com/linux/debian
  Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
  Components: stable
  Architectures: $(dpkg --print-architecture)
  Signed-By: /etc/apt/keyrings/docker.asc
  EOF
  ```

### B.3 Install Docker Engine, Buildx & Compose v2 Plugin and Verify

```bash
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker run --rm hello-world
docker compose version

# Optional: allow `deploy` user to manage Docker without sudo (note: docker group grants root-equivalent host privileges)
sudo usermod -aG docker deploy
```

*(Re-login as `deploy` after `usermod -aG docker deploy`.)*

---

## Stage C & D — App Directory, Permissions & Verified Git Checkout

```bash
sudo mkdir -p /opt/neurolink /opt/neurolink-backups
sudo chown -R deploy:deploy /opt/neurolink /opt/neurolink-backups
chmod 750 /opt/neurolink /opt/neurolink-backups

cd /opt/neurolink
git clone <YOUR_GIT_REMOTE_URL> app
cd /opt/neurolink/app
git checkout <APPROVED_RELEASE_COMMIT_OR_TAG>
git rev-parse HEAD
```

---

## Stage E — Populate `.env.staging` (Zero Secret Reuse)

```bash
cd /opt/neurolink/app
cp .env.staging.example .env.staging
chmod 600 .env.staging
```

1. Generate 6 fresh 32-byte hex values via `openssl rand -hex 32` for `POSTGRES_PASSWORD`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_INGEST_SECRET`, `QEEG_INTERNAL_TOKEN`, and `NODERED_CREDENTIAL_SECRET`.
2. Edit `.env.staging` to replace every `CHANGE_ME_*` placeholder, align `DATABASE_URL` with `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` (`@postgres:5432`), and set `STAGING_SITE_ADDRESS` + matching `CORS_ORIGINS` (`https://<domain>`).
3. If using public ACME TLS, uncomment `email` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L22); if using private LAN IP/hostname without public DNS, uncomment `tls internal` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L50).
4. Keep **F-001** defaults unchanged (`STATE_STORE_BACKEND=json`, `STATE_STORE_POSTGRES_OPT_IN=false`).

---

## Stage F & G — Pre-Flight Config Validation & Image Build

```bash
cd /opt/neurolink/app

# 1. Validate Caddyfile syntax inside pinned Caddy image
docker run --rm \
  -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -e STAGING_SITE_ADDRESS="$(grep '^STAGING_SITE_ADDRESS=' .env.staging | cut -d= -f2-)" \
  -e PROXY_HSTS_MAX_AGE="$(grep '^PROXY_HSTS_MAX_AGE=' .env.staging | cut -d= -f2-)" \
  caddy:2.9-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

# 2. Validate resolved Compose configuration (fails closed if any required var is missing)
docker compose --env-file .env.staging config > /dev/null

# 3. Build custom images (server, client, qeeg_service, node_red)
docker compose --env-file .env.staging build
```

---

## Stage H — Staged Startup & Explicit Prisma Migration

> [!WARNING]
> **Manual Migration Rule (**Verified Fact**)**: [server/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L42) and [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L12) **never** auto-run `prisma migrate` on container boot. Always take a logical backup before applying migrations to an existing database.

```bash
cd /opt/neurolink/app

# 1. Start postgres first and wait for service_healthy before migrating
docker compose --env-file .env.staging up -d --wait postgres
docker compose --env-file .env.staging ps postgres

# 2. If upgrading an existing DB, run pg_dump backup BEFORE migrating (see BACKUP_AND_RESTORE.md)
# 3. Run Prisma migrations explicitly using the `build` stage target (which retains the `prisma` devDependency
#    and writable `/app` WORKDIR, unlike the `--omit=dev` `read_only: true` runtime `server` container; do NOT use
#    `docker compose run --rm --no-deps server`, which lacks `prisma` and bypasses Compose dependency readiness).
docker build --target build -t neurolink-staging-server-migrate -f server/Dockerfile .
docker run --rm --network neurolink-staging_data_net --env-file .env.staging \
  neurolink-staging-server-migrate \
  npx --workspace=server prisma migrate deploy --schema=/app/server/prisma/schema.prisma

# 4. Bring up remaining services in dependency order
docker compose --env-file .env.staging up -d qeeg_service
docker compose --env-file .env.staging up -d server
docker compose --env-file .env.staging up -d node_red client
docker compose --env-file .env.staging up -d proxy

# 5. Confirm all 6 services are healthy
docker compose --env-file .env.staging ps
```

*(Optional cleanup: once migrations succeed, you may remove only the temporary migration helper image via `docker image rm neurolink-staging-server-migrate`—never delete named Docker volumes.)*

---

## Stage I — 10-Item Post-Deploy Runtime Verification Checklist (Unverified Runtime Behavior)

| # | Target | Verification Command / Method | Expected Result |
| :---: | :--- | :--- | :--- |
| **1** | **Caddy Edge HTTP/HTTPS** | `curl -Ik https://<STAGING_SITE_ADDRESS>/` (use `-k` only for local/internal CA) | HTTP `200`, TLS handshake succeeds, security headers present, `-Server` stripped. |
| **2** | **React SPA** | Fetch `/` and `/assets/*` via `https://<STAGING_SITE_ADDRESS>/` | HTML `200`, static assets `200`, SPA `Content-Security-Policy` present. |
| **3** | **Express Health & Postgres** | `curl -sf https://<STAGING_SITE_ADDRESS>/api/health/ready` | HTTP `200` confirming live PostgreSQL readiness probe. |
| **4** | **Edge Ingest Block** | `curl -i https://<STAGING_SITE_ADDRESS>/api/devices/ingest/telemetry` | HTTP `403 Forbidden` from [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L94-L96). |
| **5** | **qEEG Service (Internal)** | Authenticate in UI/API and call `/api/qeeg/cases` through Express | HTTP `200` proxied over `backend_net`; port `8001` unreachable externally. |
| **6** | **Node-RED (Internal)** | `docker compose --env-file .env.staging exec node_red node -e "..."` (matches Compose healthcheck) | `{"status":"online"}` internally; port `1880` unreachable externally. |
| **7** | **SSE 20s Heartbeat** | Open authenticated `GET /api/realtime/stream` and hold open `>= 25s` | Receives `event: connected` immediately and `20s` heartbeat without Caddy timeout. |
| **8** | **WebSocket `/ws/hardware`** | Connect authorized headless client with `x-device-code` + `x-device-key` to `wss://<SITE>/ws/hardware`; test unauth browser upgrade | Authenticated headless client connects; unauth upgrade rejected `403 WS_ORIGIN_REQUIRED` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L569-L577)). |
| **9** | **EEG / Media Upload** | Test authenticated upload within `MAX_UPLOAD_MB` (`5MB` default) | Persists inside `server_uploads` / `server_verification_docs` volume; oversized `>35MB` rejected `413`. |
| **10** | **Volume Persistence** | `docker compose --env-file .env.staging restart postgres server proxy` | Existing DB rows, uploaded files, `server_state` JSON, and Caddy certs survive restart. |

---

## Stage J — Safe Rollback Procedure (Recommendation)

> [!CAUTION]
> **NEVER run `docker compose down -v` or delete `postgres_data`, `server_uploads`, `server_state`, `server_verification_docs`, or `caddy_data` as part of a routine application rollback.** Doing so permanently destroys database state, uploaded clinical/verification files, and ACME certificates.

1. Stop stateless application tiers while preserving data volumes:
   ```bash
   cd /opt/neurolink/app
   docker compose --env-file .env.staging stop proxy client node_red server qeeg_service
   ```
2. Check out the previous known-good Git release tag/commit (`git checkout <PREVIOUS_TAG>`), rebuild images (`docker compose --env-file .env.staging build`), and inspect migration status using the `build` stage migration helper image (since the `server` runtime container omits `prisma` via `--omit=dev` and runs `read_only: true`, and `--no-deps` should not be used to bypass `postgres` readiness) before starting `server`:
   ```bash
   docker build --target build -t neurolink-staging-server-migrate -f server/Dockerfile .
   docker run --rm --network neurolink-staging_data_net --env-file .env.staging \
     neurolink-staging-server-migrate \
     npx --workspace=server prisma migrate status --schema=/app/server/prisma/schema.prisma
   ```
   *(Optionally remove only the temporary `neurolink-staging-server-migrate` image afterwards via `docker image rm neurolink-staging-server-migrate`—never delete named Docker volumes.)*
3. **Database Restore Decision Gate**: If the failed release applied an irreversible schema/data migration, stop `postgres` writes, take an emergency dump of current state, restore the pre-upgrade encrypted `pg_dump` backup (`PHASE5D_DEP5E_BACKUP_AND_RESTORE.md`) into `postgres_data` after **Owner Approval**, and only then start `server` and `proxy`.

---

## Stage K — Routine Maintenance

- **Logs**: Compose configures `json-file` (`max-size: 10m`, `max-file: 3` per container; [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L14-L18)). Inspect via `docker compose --env-file .env.staging logs --tail=200 -f <service>`.
- **OS & Image Updates**: Apply unattended security patches (`apt-get update && apt-get upgrade`), periodically rebuild base images (`docker compose --env-file .env.staging build --pull`), and re-pin `@sha256` digests in CI.
- **Disk & Volume Monitoring**: Check `df -h` and `docker system df -v` weekly; prune unused dangling build cache (`docker builder prune --filter "until=168h"`)—never prune active volumes.
- **Caddy Certificate & Secret Rotation**: Monitor Caddy JSON logs for ACME renewal errors; execute quarterly restore drills and scheduled secret rotations per `PHASE5D_DEP5E_ENVIRONMENT_AND_SECRETS.md`.
