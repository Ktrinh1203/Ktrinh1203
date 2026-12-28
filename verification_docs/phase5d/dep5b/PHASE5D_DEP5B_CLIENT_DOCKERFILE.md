# Phase 5D-DEP-5B — Client Dockerfile & Nginx Configuration

**Phase:** `5D-DEP-5B` (Containerfile & Ignore-Rule Authoring)  
**Target Artifacts:**
- [`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L1-L33) — `1046` bytes / `33` lines | SHA-256: `949386679a4731c1c985f49b4188780c82d71a14dd0d385ec3c33d7308359072`
- [`client/nginx.default.conf`](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L1-L29) — `709` bytes / `29` lines | SHA-256: `56c141e0162a33b9554c134f6093fdbc5d8860f7b5b116b890235514c203a854`
- [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L1-L49) — `876` bytes / `49` lines | SHA-256: `f003570121307e10734461bbe1c8033b0859fe9596fe15c8d65394dbde61acd0`

**Runtime Execution Status:** `NOT BUILT OR RUNTIME-TESTED ON WORKSTATION` (Docker Engine unavailable)

---

## 1. Build-to-Nginx Runtime Flow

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
    CTX["Repo Root Context<br/>(.dockerignore preserves !client/public/**)"] --> BUILD["Stage 1: build<br/>node:22-bookworm-slim<br/>npm ci + Vite build"]
    ARGS["Build Args & ENV<br/>VITE_BASE_PATH=/<br/>VITE_API_BASE_URL=/api<br/>VITE_STATIC_HOST=''"] --> BUILD
    BUILD -->|"/app/client/dist"| NGINX["Stage 2: runtime<br/>nginxinc/nginx-unprivileged:1.27-alpine<br/>USER 101 | EXPOSE 8080"]
    CONF["client/nginx.default.conf<br/>/healthz | /assets/ | SPA fallback"] --> NGINX
```

---

## 2. Multi-Stage Client Dockerfile Analysis

### 2.1 `build` Stage (`node:22-bookworm-slim`)
- **Workspace Install ([`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L4-L9)):** Copies `package.json`, `package-lock.json`, `server/package.json`, and `client/package.json`, then runs `npm ci --no-audit --no-fund`.
- **Source Copy ([L11](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L11)):** Copies `client/` into `/app/client/` (including `client/src`, `client/public`, `client/index.html`, `client/vite.config.ts`, and TypeScript configs).
- **Build-Time Environment & Demo-Mode Lock ([L13-L21](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L13-L21)):**
  - `ARG VITE_BASE_PATH=/` feeds `base: process.env.VITE_BASE_PATH || '/'` in [`client/vite.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/vite.config.ts#L8), controlling `%BASE_URL%` in [`client/index.html`](file:///D:/Antigravity/Neurolink_V1.1/client/index.html#L5), `import.meta.env.BASE_URL` in [`client/src/main.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/main.tsx#L23-L24), [`AuthContext.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L35-L40), and [`assets.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/lib/assets.ts#L2).
  - `ARG VITE_API_BASE_URL=/api` sets `import.meta.env.VITE_API_BASE_URL` ([`vite-env.d.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/vite-env.d.ts#L5)) consumed by [`client/src/api/config.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/config.ts#L11-L77), ensuring relative `/api` requests in same-origin reverse-proxy deployments without double `/api/api`.
  - `ENV VITE_STATIC_HOST=""` explicitly forces static-host demo mode off at compile time so [`AuthContext.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx#L56), [`LoginPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L8), and [`RegisterPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RegisterPage.tsx#L8) always enforce real backend session authentication.
  - Runs `npm run build --workspace=client` (`tsc -b && vite build`).

### 2.2 `runtime` Stage (`nginxinc/nginx-unprivileged:1.27-alpine`)
- **Unprivileged Execution ([`client/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L23-L28)):** Uses `nginxinc/nginx-unprivileged:1.27-alpine`, explicitly binds `USER 101` (non-root `nginx` UID), and exposes port `8080`.
- **Static Artifacts ([L24-L25](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L24-L25)):** Copies [`client/nginx.default.conf`](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L1-L29) to `/etc/nginx/conf.d/default.conf` and copies compiled `/app/client/dist` to `/usr/share/nginx/html`.
- **Healthcheck & Entrypoint ([L30-L33](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile#L30-L33)):** Probes `http://127.0.0.1:8080/healthz` via `wget -qO-` and runs `CMD ["nginx", "-g", "daemon off;"]`.

---

## 3. Nginx Configuration Breakdown (`client/nginx.default.conf`)

| Directive / Block | Lines | Configured Behavior |
| :--- | :--- | :--- |
| Listener & Server Identity | [L1-L7](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L1-L7) | `listen 8080;`, `server_name _;`, `server_tokens off;` (suppresses Nginx version banner), `root /usr/share/nginx/html;`, `index index.html;`. |
| Baseline Security Headers | [L9-L10](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L9-L10) | `add_header X-Content-Type-Options "nosniff" always;` and `add_header Referrer-Policy "strict-origin-when-cross-origin" always;`. |
| `location = /healthz` | [L12-L16](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L12-L16) | Disables access logging (`access_log off;`), sets `default_type text/plain;`, and returns HTTP `200 "ok\n"` for container healthchecks. |
| `location /assets/` | [L18-L24](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L18-L24) | Serves Vite content-hashed assets with `expires 1y;`, `add_header Cache-Control "public, immutable";`, re-declares `X-Content-Type-Options` and `Referrer-Policy` (avoiding Nginx `add_header` inheritance drop), and fails missing chunks cleanly (`try_files $uri =404;`). |
| `location /` | [L26-L28](file:///D:/Antigravity/Neurolink_V1.1/client/nginx.default.conf#L26-L28) | SPA history fallback via `try_files $uri $uri/ /index.html;` so client-side React Router routes resolve cleanly on refresh. |

---

## 4. `.dockerignore` Preservation of `client/public/**`

Root [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L40-L45) excludes broad documentation and binary image extensions (`*.md`, `*.pdf`, `*.png`, `*.jpg`) across the monorepo to prevent non-runtime documentation/screenshots (such as `docs/verification_screenshots/` and `Paper/`) from inflating build contexts. Because Vite copies `client/public/**` directly into `client/dist/` without bundling through JS imports, [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L46-L49) explicitly re-includes:
- `!client/public/**`
- `!client/public/**/*.png`
- `!client/public/**/*.jpg`

Static context validation in `dep5b_validation.json` confirmed that `client/public/favicon.svg`, `client/public/logo.png`, `client/public/landing/desktop-qeeg-stroke.png`, and `client/public/landing/story/hero-editorial.jpg` all exist and remain unignored (`ignored: false`).
