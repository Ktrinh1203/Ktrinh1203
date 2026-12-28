# NeuroLink V1.1 — Phase 5D-DEP-5D HTTPS Configuration, Proxy Trust & Security Headers

**Document ID**: `PHASE5D-DEP5D-HTTPS-AND-HEADERS`  
**Phase**: `5D-DEP-5D` (Reverse Proxy, TLS Termination & Edge Security Hardening)  
**Primary Artifacts**: [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile), [server/src/app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts), [server/src/modules/auth/auth.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts)

---

## 1. TLS Modes & DNS Limitations (Zero Invented Domains)

No domain name or public TLS certificate was invented or provisioned in this phase. [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L4-L15) and [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L48-L58) define three explicit, non-overlapping TLS modes:

| Mode | Configuration Trigger | Certificate Issuer | Browser Trust & Limitations |
| :--- | :--- | :--- | :--- |
| **1. Public HTTPS (ACME)** | Set `STAGING_SITE_ADDRESS=<verified-domain>`, ensure public DNS `A`/`AAAA` records point to host `:80`/`:443`, and uncomment `email` in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L22). | Public ACME CA (Let's Encrypt / ZeroSSL) | Publicly trusted. **Blocked here**: no public domain, DNS record, or reachable `:80`/`:443` host exists in this offline static phase. |
| **2. Local / Private Staging HTTPS** | Default `STAGING_SITE_ADDRESS=localhost` (or private LAN host/IP with `tls internal` uncommented at [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L50)). | Caddy internal local CA (`caddy_data:/data`) | Self-signed local CA; **NOT publicly trusted** by external browsers/clients until Caddy's root CA is explicitly imported or accepted. |
| **3. Unverified Without DNS** | Assigning an unverified domain without DNS `A`/`AAAA` or reachable `:80`/`:443`. | **None / Fails** | ACME HTTP-01/TLS-ALPN-01 challenges fail; HTTPS will not terminate cleanly for external clients. |

---

## 2. Session Cookie (`pbl4_sid`) & Reverse-Proxy Spoofing Defense

### 2.1 `pbl4_sid` Cookie Attributes
In [auth.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/auth.ts#L7) and [auth.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L10-L22), authenticated sessions issue the host-only cookie `pbl4_sid`:

- `httpOnly: true` (inaccessible to client JavaScript)
- `secure: isProduction` (`true` when `NODE_ENV=production`, which is enforced in staging)
- `sameSite: 'lax'`
- `path: '/'`
- `maxAge: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000` (default `7` days)

Because `secure: true` rejects cookie storage and transmission over plain HTTP, HTTPS termination at `proxy` is mandatory for browser authentication in staging.

### 2.2 `trust proxy` & `X-Forwarded-*` Spoofing Defense
1. **Express `trust proxy = 1`**: [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L73) sets `app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : false)`, instructing Express to read client IP from the single reverse-proxy hop for `express-rate-limit` ([rateLimit.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/rateLimit.ts#L11-L44)) and session audit metadata ([auth.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L18)).
2. **Proxy-Enforced `X-Forwarded-For` Overwrite**: Every `reverse_proxy` block in [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L103-L190) sets `header_up X-Forwarded-For {remote_host}` and `header_up X-Real-IP {remote_host}`. This prevents external clients from spoofing `X-Forwarded-For` headers to bypass rate limits or inject false IPs into [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L944-L947), which reads the first entry of `x-forwarded-for` during WebSocket upgrades.
3. **`X-Forwarded-Host` Validation**: In [csrf.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/csrf.ts#L46-L51), production `isAllowedOrigin()` only trusts `x-forwarded-host` if its host matches an entry in `CORS_ORIGINS`.

---

## 3. Security-Header Matrix & Rationale

Baseline security headers apply to all responses leaving `{$STAGING_SITE_ADDRESS:localhost}` ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L56-L67)), complementing Express `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L92)) and Nginx `server_tokens off` ([nginx.default.conf](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L4-L10)).

| Header | Configured Value | Scope | Rationale |
| :--- | :--- | :--- | :--- |
| **`-Server`** | Removed | All proxied responses | Strips Caddy server banner from edge responses ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L57)). |
| **`X-Content-Type-Options`** | `"nosniff"` | All proxied responses | Prevents MIME-type sniffing on uploaded assets and API payloads ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L58)). |
| **`Referrer-Policy`** | `"strict-origin-when-cross-origin"` | All proxied responses | Limits cross-origin referrer leakage while preserving same-origin paths ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L59)). |
| **`X-Frame-Options`** | `"DENY"` | All proxied responses | Prevents clickjacking across SPA, API, and workstation routes ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L60)). |
| **`Permissions-Policy`** | `"camera=(), microphone=(), geolocation=(), payment=()"` | All proxied responses | Disables unused browser hardware/payment APIs ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L61)). |
| **`Strict-Transport-Security`** | `"max-age={$PROXY_HSTS_MAX_AGE:300}; includeSubDomains"` | `@https` (`protocol https`) only | Conservative `300s` (`5 min`) max-age for staging (`PROXY_HSTS_MAX_AGE=300`) with **NO `preload`** flag so misconfigured local/staging TLS does not lock out browsers; raise to `31536000` (`1 year`) only after verified public DNS + ACME TLS ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L66-L67), [.env.staging.example](file:///D:/Antigravity/Neurolink_V1.1/.env.staging.example#L58-L59)). |
| **`Content-Security-Policy` (SPA)** | SPA-scoped policy (see Section 4) | Catch-all SPA `handle` block only | Protects the React SPA without overwriting Express's route-specific CSPs ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L182-L183)). |

---

## 4. Full CSP Compatibility Analysis

The SPA CSP is applied **exclusively inside the catch-all SPA `handle` block** ([Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L182-L183)):

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'
```

| CSP Directive | Value | Source Evidence & Compatibility Rationale |
| :--- | :--- | :--- |
| **`default-src`** | `'self'` | Restricts all unspecified fetch directives to same origin. |
| **`script-src`** | `'self'` | **No `'unsafe-eval'`, no `'unsafe-inline'`**: [client/index.html](file:///D:/Antigravity/Neurolink_V1.1/client/index.html#L1-L20) loads only module `/src/main.tsx` (`dist/assets/*.js`) with zero inline scripts and zero `eval`/`new Function` in `client/src`. |
| **`style-src`** | `'self' 'unsafe-inline' https://fonts.googleapis.com` | Required by inline `<style>` keyframes in [LandingPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx#L262-L267) and printable HTML report styles in [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L1020), plus Google Fonts stylesheet in [client/index.html](file:///D:/Antigravity/Neurolink_V1.1/client/index.html#L10-L13). |
| **`font-src`** | `'self' data: https://fonts.gstatic.com` | Required by Google Fonts WOFF2 font files linked from [client/index.html](file:///D:/Antigravity/Neurolink_V1.1/client/index.html#L9-L13). |
| **`img-src`** | `'self' data: blob: https:` | Supports `URL.createObjectURL` image/report previews in [CreatePostCard.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/feed/CreatePostCard.tsx#L52), [QeegStudioPanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L1264-L1270), and [eegLabels.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/eegLabels.ts#L276-L282), plus external VietQR QR-code images (`https://img.vietqr.io/...`) generated by [vietqr.util.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/vietqr.util.ts#L115). |
| **`connect-src`** | `'self'` | Frontend defaults to `VITE_API_BASE_URL=/api` ([docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L248)), SSE connects to same-origin `/api/realtime/stream` ([realtimeLifecycle.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts#L164)), and browser WebSocket clients = `0`. |
| **`media-src` / `object-src` / `base-uri` / `frame-ancestors` / `form-action`** | `'self' blob:` / `'none'` / `'self'` / `'none'` / `'self'` | Disables Flash/object embeds, base-tag hijacking, framing, and cross-origin form submission. |

### Why CSP Is NOT Global at Caddy Site Scope
Applying the SPA CSP globally in Caddy would break or weaken two stricter/specialized Express CSP policies:
1. **`/clinical-workstation*`**: Express applies `buildWorkstationCsp(isProd)` ([app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L44-L59), [app.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L119-L120)), which intentionally permits `'unsafe-inline'` scripts and `https://cdnjs.cloudflare.com` (`qrcode.min.js`) for [qeeg_service/static/index.html](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/static/index.html#L11).
2. **`/api/verifications/.../documents/...` & `/api/admin/verifications/requests/.../documents/...`**: Express applies strict isolation `"default-src 'none'; style-src 'unsafe-inline'; sandbox"` with `Cache-Control: private, no-store, max-age=0` ([verification.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.routes.ts#L70-L72), [verification.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.routes.ts#L125-L127)).

---

## 5. Edge Access Log Redaction (13 Fields)

[Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L70-L90) configures structured JSON logging with `format filter` deleting 13 sensitive request/response header paths so session cookies, device API keys, CSRF tokens, internal service secrets, and HMAC signatures never reach Docker stdout logs:

| # | Redacted JSON Log Path | Action | Protected Credential / Token |
| :---: | :--- | :--- | :--- |
| **1** | `request>headers>Authorization` | `delete` | Bearer device keys / auth headers |
| **2** | `request>headers>Cookie` | `delete` | `pbl4_sid` session cookie |
| **3–4** | `request>headers>X-Device-Key`, `request>headers>x-device-key` | `delete` | Hardware device API key |
| **5–6** | `request>headers>X-Nodered-Secret`, `request>headers>x-nodered-secret` | `delete` | Node-RED ingest shared secret |
| **7–8** | `request>headers>X-Qeeg-Internal-Token`, `request>headers>x-qeeg-internal-token` | `delete` | Internal qEEG service token |
| **9–10** | `request>headers>X-Csrf-Token`, `request>headers>x-csrf-token` | `delete` | Session-bound CSRF synchronizer token |
| **11–12** | `request>headers>X-Payment-Signature`, `request>headers>x-payment-signature` | `delete` | Payment webhook HMAC signature |
| **13** | `resp_headers>Set-Cookie` | `delete` | Issued `pbl4_sid` cookie values |
