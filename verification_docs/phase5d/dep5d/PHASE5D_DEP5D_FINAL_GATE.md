# NeuroLink V1.1 — Phase 5D-DEP-5D Final Gate Report

**Document ID**: `PHASE5D-DEP5D-FINAL-GATE`  
**Phase**: `5D-DEP-5D` (Reverse Proxy, TLS Termination & Edge Security Hardening)  
**`DEP-5D FINAL STATUS`: `APPROVED WITH RESTRICTIONS`**  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`), `git diff --cached --stat = empty`

> [!CAUTION]
> **STOP — PHASE 5D-DEP-5D HARD GATE BOUNDARY**  
> **Static configuration approval does NOT mean the proxy has been built, started, externally reached, or security-tested at runtime. STOP after DEP-5D — do NOT start DEP-5E or DEP-6 automatically.**

---

## 1. Files Created / Modified (Verified Disk SHA-256 Digests)

| Status | Relative Path | Bytes | Lines | Full 64-Hex SHA-256 Digest |
| :--- | :--- | :---: | :---: | :--- |
| **Created** | [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile) | `6598` | `198` | `38134a3d648228927a29dedebd6a1281ad53e4c6d6b30bf9afa97345f689be4d` |
| **Modified** | [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) | `11630` | `329` | `5a49255660ed984912bb3a0c73c4d529bd3bc7b95a67345766e0e9c7154d172c` |
| **Modified** | [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example) | `6891` | `136` | `cff3dc4baf3dda69a6241d016f35d47982bbfc890809709a1d9c627521e08f1e` |
| **Created (Docs)** | [verification_docs/phase5d/dep5d/](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_FINAL_GATE.md) (`6` deliverables) | — | — | Authored in Wave 3 (`PROXY_ARCHITECTURE`, `HTTPS_AND_HEADERS`, `SSE_WEBSOCKET_LIMITS`, `ENVIRONMENT_CONFIG`, `STATIC_VALIDATION`, `FINAL_GATE`). |

---

## 2. External Backup & Pre-Edit Snapshot Integrity

- **Backup Directory**: `D:\Antigravity\Neurolink_V1.1_backups_dep5d_20261227T190529Z`
- **Manifest**: [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep5d_20261227T190529Z/backup_manifest.json)
- **Verification**: **`12/12` SHA-256 matches**, `icacls_exit = 0`, `excludes_env_and_dumps = true`.

---

## 3. Proxy Choice & Architecture Summary

- **Choice**: `caddy:2.9-alpine` (`proxy` service in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L276-L311)), chosen for built-in ACME/local CA TLS, `flush_interval -1` SSE streaming, native `/ws/hardware` upgrades, `35MB` API body limit (avoiding Nginx's `1m` default trap), and route-scoped CSP control.
- **Hardening**: `read_only: true`, `tmpfs: ["/tmp"]`, `cap_drop: [ALL]`, `cap_add: [NET_BIND_SERVICE]`, `no-new-privileges:true`, `admin off`, `./Caddyfile:/etc/caddy/Caddyfile:ro`, named volumes `caddy_data`/`caddy_config`, loopback `http://:2020/healthz` (`bind 127.0.0.1`), and JSON stdout logging with 13 redacted auth/secret headers ([PHASE5D_DEP5D_PROXY_ARCHITECTURE.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_PROXY_ARCHITECTURE.md)).

---

## 4. Public Port Exposure Audit

- **`proxy` only** publishes host ports: `${PROXY_HTTP_PORT:-80}:80` and `${PROXY_HTTPS_PORT:-443}:443`.
- All 5 application/data services (`postgres`, `qeeg_service`, `server`, `node_red`, `client`) publish **zero** host `ports:` (`only_proxy_has_ports = true`, `network_isolation_ok = true`). `backend_net` and `data_net` remain `internal: true`.

---

## 5. API, SSE & WebSocket Routing Results (Static)

- **Route Precedence**: `/api/devices/ingest*` (`403` edge block) -> `/api/realtime/stream` (SSE, `flush_interval -1`, `read/write_timeout 0`) -> `/ws/hardware` (WS, `flush_interval -1`, `read/write_timeout 0`) -> `/api/*` (`server:4000`, `35MB`) -> `/clinical-workstation*` (`server:4000`) -> `/uploads*` (`server:4000`) -> `*` SPA fallback (`client:8080`, `1MB`).
- **Critical Hardware WS Fix**: `WS_REQUIRE_ORIGIN=false` in [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L126) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L72) unblocks headless ESP32/bridge clients sending `x-device-key`/`Bearer` without `Origin`, while [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L566-L578) continues blocking browser `Cookie`/`Sec-Fetch-Site` missing-Origin and unauthenticated production upgrades (`403 WS_ORIGIN_REQUIRED`). Query-string tokens remain rejected (`401 QUERY_KEY_AUTH_DISABLED`) ([PHASE5D_DEP5D_SSE_WEBSOCKET_LIMITS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_SSE_WEBSOCKET_LIMITS.md)).

---

## 6. HTTPS Status & DNS Limitations

- Three TLS modes are documented without inventing domains or certificates: (1) Public HTTPS via ACME (requires verified public DNS + reachable `:80`/`:443`), (2) Local/private staging HTTPS (`localhost` automatic local CA or `tls internal`, **not publicly trusted**), and (3) Unverified without DNS (ACME fails).
- `pbl4_sid` uses `secure: isProduction` (`true`), `httpOnly: true`, `sameSite: 'lax'`, requiring HTTPS termination at `proxy`. Express `trust proxy = 1` pairs with Caddy `header_up X-Forwarded-For {remote_host}` to prevent IP spoofing ([PHASE5D_DEP5D_HTTPS_AND_HEADERS.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_HTTPS_AND_HEADERS.md)).

---

## 7. Security-Header & CSP Review

- Site-wide edge headers: `-Server`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`, and conditional `@https` HSTS `max-age={$PROXY_HSTS_MAX_AGE:300}; includeSubDomains` (NO `preload`).
- SPA CSP is scoped **strictly** inside the catch-all SPA `handle` block (`script-src 'self'`, no `'unsafe-eval'`, allows inline `<style>`, Google Fonts, `blob:`, `img.vietqr.io`, `connect-src 'self'`), preserving Express `buildWorkstationCsp` (`/clinical-workstation*`) and verification document sandbox CSP (`/api/*/documents/*`).

---

## 8. Upload & Timeout Review

- Edge limits reconcile with Express and Python qEEG limits: `/api/*` `35MB` covers `3 x 10MB` verification docs and `4 x 5MB` default post media; SPA `*` `1MB` matches Nginx `1m` static default.
- Global `write 0s` + per-route `read/write_timeout 0` preserve SSE/WS connections; `/api/*` `response_header_timeout 60s` and `read/write_timeout 90s` cover `15s` qEEG compute and `30s` client fetch timeouts.
- **Product Decision Required Before Raising `MAX_UPLOAD_MB > 8MB`**: If `MAX_UPLOAD_MB` (capped at `20MB` in `env.ts`) is raised above `8MB`, `/api/*` `max_size 35MB` must also be raised.

---

## 9. Static Validation & Regression Results

- `validate_dep5d.py`: Caddyfile structural pass (`0` brace/quote/directive errors, `13` redacted log fields), Compose/Env offline pass (`yaml_errors=[]`, `dag_cycles=0`, `53/53` parity, `0` dev secrets), protected baselines `11/11` match, backup manifest `10/10` unmodified files match.
- `npm run typecheck -w server` (exit `0`), `npm run typecheck -w client` (exit `0`).
- `npx --workspace=server vitest run -c vitest.dep1.config.ts`: **`16/16` passed** (exit `0`).
- `npx --workspace=client vitest run src/features/eeg/hardwareIntegration.test.ts`: **`12/12` passed** (exit `0`).
- `PG_PROC=0`, `LISTEN_5432=0`, `git diff --cached --stat = empty` ([PHASE5D_DEP5D_STATIC_VALIDATION.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_STATIC_VALIDATION.md)).

---

## 10. Adversarial Review Gate Status

- **Adversarial Review**: Executed post-docs in **Wave 4** (independent zero-context adversarial review of `Caddyfile`, `docker-compose.yml`, `.env.staging.example`, all 6 verification documents, and validation evidence).

---

## 11. Docker Runtime Status

- Docker Images: **`NOT BUILT`**
- Containers: **`NOT STARTED`**
- Live Proxy / TLS / SSE / WebSocket Runtime Tests: **`NOT TESTED`** (Docker, Caddy, `yamllint`, and `hadolint` binaries unavailable on workstation).

---

## 12. Remaining Blockers & Scope Boundaries

| Blocker / Deferred Item | Current Status | Required Action / Owner |
| :--- | :--- | :--- |
| **Public DNS, Domain & Public TLS Cert** | **BLOCKED** | Provision real domain, DNS `A`/`AAAA`, reachable `:80`/`:443`, `STAGING_SITE_ADDRESS`, `CORS_ORIGINS`, uncomment `email` in `Caddyfile`, then raise `PROXY_HSTS_MAX_AGE=31536000`. |
| **Docker-Enabled Host / CI Validation** | **NOT EXECUTED** | Run `caddy validate`, `caddy adapt`, `docker compose --env-file .env.staging config`, `yamllint`, `hadolint`, `docker compose build`, and live runtime TLS/SSE/WS E2E tests. |
| **F-001 Production PostgreSQL Guard** | **UNCHANGED / GATED** | `STATE_STORE_BACKEND=json`, `STATE_STORE_POSTGRES_OPT_IN=false` remain enforced until Phase 5D cutover approval. |
| **GAP-01 (`rotate-key`)** | **DEFERRED** | Deferred out of DEP-5D scope. |
| **`MAX_UPLOAD_MB` Product Decision** | **OPEN DECISION** | Keep `<= 8MB` (default `5MB`) or raise `Caddyfile` `/api/*` `max_size` beyond `35MB`. |
| **`/api/devices/gateway/verify-auth` Edge Block** | **OPTIONAL HARDENING** | Currently gated by `requireNodeRedSecret`; optionally add `handle /api/devices/gateway/* { respond "Forbidden" 403 }` at edge. |
| **Supply Chain & Image Pinning** | **PENDING CI/HOST** | Pin `@sha256` immutable digests in `docker-compose.yml` and run **Trivy** CVE scan + **`hadolint`**. |
| **Physical HIL & Firmware Build** | **NOT PERFORMED / DEFERRED** | Physical hardware-in-the-loop test `NOT PERFORMED`; Firmware build `DEFERRED`. |
| **Production Deployment** | **`NOT APPROVED`** | Staging config static review only; production promotion remains blocked. |
| **`.gitignore` & `.env.staging.example`** | **NOTICE** | `.gitignore:8` (`.env.*`) ignores `.env.staging.example` unless explicitly force-added in Git (`git add -f .env.staging.example`). |

---

## 13. Exact Rollback Procedure

To revert all Phase 5D-DEP-5D changes cleanly without affecting application source code:

1. Delete `D:\Antigravity\Neurolink_V1.1\Caddyfile` (and `D:\Antigravity\Neurolink_V1.1\verification_docs\phase5d\dep5d\` if reverting documentation).
2. Restore the exact pre-DEP-5D versions of `docker-compose.yml` and `.env.staging.example` from `D:\Antigravity\Neurolink_V1.1_backups_dep5d_20261227T190529Z`:
   - `docker-compose.yml` (`10,471` bytes, SHA-256 `26d56239451c9ce12088a751e66f10205379c9636845db19f760b3e3d2c10b67`)
   - `.env.staging.example` (`5,537` bytes, SHA-256 `6045dc9d4f82ddbc48df103486c9581f1d6baf8b2fea0461a1a94594e49d58b5`)
3. Recompute SHA-256 checksums against [backup_manifest.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep5d_20261227T190529Z/backup_manifest.json) to confirm `12/12` match.

---

## 14. Git Status & F-001 Confirmation

- **Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`); `git status --short` = `157` entries (`156` preflight + `?? Caddyfile`; `?? verification_docs/` groups the `6` docs in [verification_docs/phase5d/dep5d/](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep5d/PHASE5D_DEP5D_FINAL_GATE.md)); `git diff --cached --stat = empty`.
- **`F-001` Confirmation**: **`F-001` is UNCHANGED** — [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts) retains exact byte size `4502` and SHA-256 `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`, and staging defaults remain `STATE_STORE_BACKEND=json` with `STATE_STORE_POSTGRES_OPT_IN=false`.
