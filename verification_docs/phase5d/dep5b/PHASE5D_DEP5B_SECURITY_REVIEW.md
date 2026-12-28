# Phase 5D-DEP-5B — Container Security Review

**Phase:** `5D-DEP-5B` (Containerfile & Ignore-Rule Authoring)  
**Security Verdict:** `PASS (STATIC REVIEW — PENDING IMAGE SCAN & RUNTIME VERIFICATION)`  
**Scope:** Static audit of the 6 newly created artifacts plus protected unchanged guardrails (`F-001`, `schema.prisma`, `node_red/Dockerfile` read-only reference).

---

## 1. Non-Root Execution Audit

| Service | Containerfile | Runtime User | Verification Evidence |
| :--- | :--- | :--- | :--- |
| Backend API (`server`) | [`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L47-L58) | `node` (standard Debian `node` UID `1000`) | Writable dirs `/app/server/uploads` and `/app/server/storage/{verification_docs,state}` created and `chown -R node:node` before `USER node`. |
| Frontend Web (`client`) | [`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L23-L27) | `101` (`nginx` unprivileged user) | Uses `nginxinc/nginx-unprivileged:1.27-alpine`, binds unprivileged port `8080`, explicitly declares `USER 101`. |
| Python ML (`qeeg_service`) | [`qeeg_service/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L19-L33) | `qeeg` (dedicated system user/group) | Created via `groupadd -r qeeg && useradd -r -g qeeg -d /app qeeg`; files copied with `--chown=qeeg:qeeg`; runs as `USER qeeg`. |
| Gateway (`node_red`, read-only ref) | [`node_red/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile#L14-L25) | `nodered` (dedicated Alpine user) | Read-only baseline unchanged (`SHA-256: 28528bed58deae240b22f754483a62a3c613318410568180ff834ce8d9063fc8`); `settings.js` & `flows.json` set `0444`. |

---

## 2. Secret & Artifact Exclusion Audit

- **Root Build Context ([`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L1-L49)):**
  - Excludes `.git`, `**/node_modules`, `.venv`, `**/venv`, `**/__pycache__`, `**/*.pyc`, `**/.pytest_cache`.
  - Excludes all environment and cryptographic material: `**/.env`, `**/.env.*` (allowing `!**/.env.example`), `**/*.pem`, `**/*.key`, `**/*.crt`.
  - Excludes runtime state, uploads, logs, backups, and DB dumps: `**/*.log`, `**/logs`, `server/data`, `server/uploads`, `server/uploads-test`, `server/storage` (covering `state`, `verification_docs`, and `backups`), `verification_docs`, `**/backups`, `**/dist`, `**/*.sqlite*`, `**/*.dump` (recursive Docker-semantics context audit confirmed `0` leaked files across `59` backup files in `server/storage/backups` and `130` files in `server/uploads-test`).
  - Excludes non-containerized trees: `mobile`, `hardware`, `Paper`, `.github`, `.vscode`, `.idea`.
- **qEEG Build Context ([`qeeg_service/.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.dockerignore#L1-L16)):**
  - Excludes `__pycache__`, `**/__pycache__`, `*.pyc`, `**/*.pyc`, `.pytest_cache`, `tests`, `.venv`, `venv`, `.env`, `.env.*`, `*.log`, `*.pem`, `*.key`, `requirements-dev.txt`, `*.md`, `.python-version`.
- **Zero-Secret `COPY` Verification:** Automated audit of all `COPY` instructions across `server/Dockerfile`, `client/Dockerfile`, and `qeeg_service/Dockerfile` reported `secret_copy_violations: []`.
- **Frontend Build Leak Check:** Static scan of `31` files in `client/dist/` reported `0` hits across hardcoded ports (`4000`, `1880`), device IDs, raw `new WebSocket`, and dev fallback secrets.

---

## 3. Protected Guardrails & Schema Preservation

| Protected File | Purpose | Verified Disk SHA-256 | Integrity Check |
| :--- | :--- | :--- | :--- |
| [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) | Phase 5C `F-001` guard blocking `STATE_STORE_BACKEND=postgres` in `NODE_ENV=production` | `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019` | Exact match against `backup_manifest.json` (`4502` bytes); untouched. |
| [`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1-L1279) | Canonical PostgreSQL Prisma schema (`9` migrations) | `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c` | Exact match against `backup_manifest.json` (`51284` bytes); untouched. |

---

## 4. Runtime Exposure & Fail-Closed Controls

- **Internal-Only Bridge Network Exposure:**
  - `server/Dockerfile` sets `HOST=0.0.0.0`, `PORT=4000` ([L54-L56](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L54-L56)) solely for internal Docker bridge communication behind a TLS reverse proxy; port `4000` must never be published directly to the public internet.
  - `qeeg_service/Dockerfile` sets `QEEG_BIND_HOST=0.0.0.0`, `QEEG_PORT=8001` ([L30-L31](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L30-L31)) solely for internal Express-to-qEEG communication; port `8001` must never be published publicly.
  - `client/Dockerfile` exposes unprivileged port `8080` ([L28](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L28)) for reverse-proxy upstream routing.
- **Hardened Entrypoints & Headers:**
  - `qeeg_service/Dockerfile` runs `uvicorn` without `--reload` ([L39](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L39); `reload_violations: []`).
  - `server/Dockerfile` never auto-runs `prisma migrate` on container startup (`migrate_violations: []`); `server/prisma` is staged only for explicit manual/CI migration jobs.
  - `client/nginx.default.conf` sets `server_tokens off`, `X-Content-Type-Options "nosniff" always`, and `Referrer-Policy "strict-origin-when-cross-origin" always` ([L4-L22](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L4-L22)).
  - `client/Dockerfile` forces `ENV VITE_STATIC_HOST=""` ([L17](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L17)) so static-host auth bypass cannot be compiled into the frontend bundle.
- **Production Secret Guards:** [`server/src/config/env.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L96-L115) fails closed in `NODE_ENV=production` unless `DATABASE_URL`, `QEEG_INTERNAL_TOKEN` (length >= 16), `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and `NODERED_INGEST_SECRET` are set to non-default values.

---

## 5. Supply-Chain Notes & Future Hardening Restrictions

1. **Base Image Digest Pinning (Open Restriction for `DEP-5C`/CI):** All base images (`node:22-bookworm-slim`, `nginxinc/nginx-unprivileged:1.27-alpine`, `python:3.12-slim-bookworm`, and read-only `node:22-alpine`) currently reference mutable major/minor tags rather than immutable `@sha256:...` digests. Digest pinning must be applied once Docker-enabled CI resolves target multi-arch manifests.
2. **Package Lock Hygiene:** Node dependencies are pinned via [`package-lock.json`](file:///D:/Antigravity/Neurolink_V1.1/package-lock.json) (`SHA-256: adbdf70dab782fdc10b164de30eab01bd1a20a14e4c2b51641a2ef2186edce31`) and installed via `npm ci --no-audit --no-fund`. Python direct dependencies in [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L7-L16) are exact-pinned (`==`), including `scikit-learn==1.8.0`, but lack transitive hashes (`pip-compile` / `uv lock` + Python `3.12` container wheel build still pending CI).
3. **CVE & Lint Gates Pending:** `trivy` image vulnerability scanning, `hadolint` linting, `nginx -t`, and runtime container verification remain `NOT EXECUTED` and are mandatory preconditions before staging or production promotion.
