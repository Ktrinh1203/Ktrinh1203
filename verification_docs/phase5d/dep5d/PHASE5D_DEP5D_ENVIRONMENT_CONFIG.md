# NeuroLink V1.1 — Phase 5D-DEP-5D Environment Configuration & F-001 Guard Verification

**Document ID**: `PHASE5D-DEP5D-ENVIRONMENT-CONFIG`  
**Phase**: `5D-DEP-5D` (Reverse Proxy, TLS Termination & Edge Security Hardening)  
**Primary Artifacts**: [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml), [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example)

---

## 1. Environment Variables Added or Modified in Phase 5D-DEP-5D

Six environment variables were added or updated across [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example) to support the Caddy reverse-proxy service and fix headless hardware WebSocket upgrades:

| Variable | Value in `.env.staging.example` | Interpolation in `docker-compose.yml` | Purpose & Citation |
| :--- | :--- | :--- | :--- |
| **`STAGING_SITE_ADDRESS`** | `localhost` | `${STAGING_SITE_ADDRESS:-localhost}` | Caddy site address (`localhost`, private LAN host with `tls internal`, or public DNS domain) ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L55), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L288)). |
| **`PROXY_HTTP_PORT`** | `80` | `${PROXY_HTTP_PORT:-80}:80` | Host HTTP port mapped to `proxy` for ACME / HTTPS redirects ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L56), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L285)). |
| **`PROXY_HTTPS_PORT`** | `443` | `${PROXY_HTTPS_PORT:-443}:443` | Host HTTPS port mapped to `proxy` for TLS termination ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L57), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L286)). |
| **`PROXY_HSTS_MAX_AGE`** | `300` | `${PROXY_HSTS_MAX_AGE:-300}` | Conservative 5-minute staging HSTS max-age; raise to `31536000` after public DNS/TLS verification ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L59), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L289)). |
| **`CORS_ORIGINS`** | `https://localhost` | `${CORS_ORIGINS:?CORS_ORIGINS is required}` | Updated from `http://` to `https://localhost` to match HTTPS termination ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L68), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L123)). |
| **`WS_REQUIRE_ORIGIN`** | `false` | `${WS_REQUIRE_ORIGIN:-false}` | Changed from `true` to `false` so headless ESP32/bridge clients with `x-device-key`/`Bearer` and no `Origin` are allowed while browser/unauthenticated upgrades remain blocked by [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L566-L578) ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L72), [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L126)). |

---

## 2. `docker-compose.yml` ↔ `.env.staging.example` Parity Verification

Offline static analysis (`validate_dep5d.py`, captured in `dep5d_validation.json`) verified exact parity between Compose `${VAR}` interpolations and `.env.staging.example`:

| Metric | Observed Result | Source Evidence |
| :--- | :---: | :--- |
| **`docker-compose.yml` Interpolation Variables** | `53` | `compose_interp_vars_count: 53` |
| **`.env.staging.example` Defined Keys** | `53` | `env_keys_count: 53` |
| **Duplicate Keys in `.env.staging.example`** | `0` (`[]`) | `env_duplicate_keys: []` |
| **Variables Missing from `.env.staging.example`** | `0` (`[]`) | `missing_from_env: []` |
| **Unknown Keys (`unknown_env_keys_count`)** | `0` | `unknown_env_keys_count: 0` |
| **Dev Secret Literals in `docker-compose.yml` / `.env.staging.example`** | `0` (`false` / `false`) | `compose_has_dev_secrets: false`, `env_has_dev_secrets: false` |

All secret inputs (`POSTGRES_PASSWORD`, `DATABASE_URL`, `CORS_ORIGINS`, `QEEG_INTERNAL_TOKEN`, `NODERED_INGEST_SECRET`, `LEDGER_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `NODERED_CREDENTIAL_SECRET`) use required Compose error syntax `${VAR:?...}` and `CHANGE_ME_*` placeholders in [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L42-L120).

---

## 3. F-001 Guard Preservation & Untouched `server/.env`

1. **`F-001` State-Store Guard Unchanged**:
   - [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82) was **not modified** (`4,502` bytes, `137` lines, SHA-256 `1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`, identical to preflight and external backup).
   - Both [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L118-L121) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L30-L31) preserve `STATE_STORE_BACKEND=json` and `STATE_STORE_POSTGRES_OPT_IN=false`.
2. **`server/.env` Untouched**: Local development `server/.env` was neither read into docs nor modified during DEP-5D.
3. **`.gitignore` Coverage Reminder**: [.gitignore](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L7-L9) ignores `.env` and `.env.*` (except `!.env.example`), which covers runtime `.env.staging` secrets as intended and also covers `.env.staging.example` unless explicitly force-added in a future commit workflow ([.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L21-L22)).
