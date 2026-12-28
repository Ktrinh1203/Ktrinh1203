# Phase 5D-DEP-5B — Server Dockerfile Architecture & Verification

**Phase:** `5D-DEP-5B` (Containerfile & Ignore-Rule Authoring)  
**Target Artifact:** [`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L1-L64)  
**SHA-256:** `a3948e9b04fb27f793e17943e66c9d1f6e027fe57828199792eaa0bc265d760e`  
**Size / Lines:** `2574` bytes / `64` lines  
**Build Context:** Repository root (`.`) — governed by [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L1-L49)  
**Runtime Execution Status:** `NOT BUILT OR RUNTIME-TESTED ON WORKSTATION` (Docker Engine unavailable)

---

## 1. Multi-Stage Build Architecture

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
    CTX["Repo Root Context<br/>(.dockerignore filtered)"] --> DEPS["Stage 1: deps<br/>node:22-bookworm-slim<br/>npm ci (all deps)"]
    CTX --> PROD["Stage 2: prod-deps<br/>node:22-bookworm-slim<br/>npm ci --omit=dev -w server"]
    DEPS --> BUILD["Stage 3: build<br/>openssl + ca-certificates<br/>prisma generate + tsc build"]
    PROD -->|"node_modules (prod)"| RT["Stage 4: runtime<br/>node:22-bookworm-slim<br/>USER node | PORT 4000"]
    BUILD -->|".prisma + @prisma/client<br/>server/dist"| RT
    CTX -->|"package.json, server/prisma,<br/>qeeg_service/static/index.html"| RT
```

---

## 2. Stage-by-Stage Breakdown

| Stage | Base Image | Lines | Purpose & Actions | Outputs Consumed Downstream |
| :--- | :--- | :--- | :--- | :--- |
| `deps` | `node:22-bookworm-slim` | [L4-L9](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L4-L9) | Copies `package.json`, `package-lock.json`, `server/package.json`, and `client/package.json`; runs `npm ci --no-audit --no-fund` to install full workspace dependencies including `typescript` and `prisma` CLI. | Inherited by `build` stage (`FROM deps AS build`). |
| `prod-deps` | `node:22-bookworm-slim` | [L11-L17](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L11-L17) | Copies the same root/workspace manifests and runs `npm ci --omit=dev --workspace=server --no-audit --no-fund && npm cache clean --force` to isolate production-only server packages without dev tools (`vitest`, `tsx`, `embedded-postgres`). | `/app/node_modules` copied into `runtime` ([L36](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L36)). |
| `build` | `deps` | [L19-L28](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L19-L28) | Installs `openssl` and `ca-certificates`, copies [`server/tsconfig.json`](file:///D:/Antigravity/Neurolink_V1.1/server/tsconfig.json#L1-L19), [`server/tsconfig.build.json`](file:///D:/Antigravity/Neurolink_V1.1/server/tsconfig.build.json#L1-L8), `server/prisma`, and `server/src`; executes `npx --workspace=server prisma generate && npm run build --workspace=server`. | `/app/node_modules/.prisma`, `/app/node_modules/@prisma/client`, and `/app/server/dist` copied into `runtime` ([L37-L41](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L37-L41)). |
| `runtime` | `node:22-bookworm-slim` | [L30-L64](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L30-L64) | Installs runtime `openssl` and `ca-certificates`; assembles production `node_modules`, generated Prisma client, compiled `dist/`, `server/prisma`, and `qeeg_service/static/index.html`; creates writable directories owned by `node:node`; drops privileges to `USER node`; starts `node dist/index.js`. | Final production container image. |

---

## 3. Architectural Decisions & Source Traceability

### 3.1 Base Image Rationale (`node:22-bookworm-slim` + `openssl`)
- **Prisma `6.19.3` Engine Compatibility:** Both root [`package.json`](file:///D:/Antigravity/Neurolink_V1.1/package.json#L27-L33) and [`server/package.json`](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L22) pin `@prisma/client` and `prisma` at `6.19.3`. Debian Bookworm (`glibc`) avoids `musl` binary target mismatches and provides standard OpenSSL linkage when `openssl` and `ca-certificates` are installed via `apt-get install -y --no-install-recommends` ([`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L20-L22), [L31-L33](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L31-L33)).
- **Clean Apt Cache:** Both `build` and `runtime` stages remove `/var/lib/apt/lists/*` in the same `RUN` layer to minimize image bloat.

### 3.2 Workspace Handling Without `mobile/package.json`
- Root [`package.json`](file:///D:/Antigravity/Neurolink_V1.1/package.json#L6-L10) declares three workspaces (`server`, `client`, `mobile`), while [`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L34) excludes the `mobile` directory from the Docker build context.
- Both `deps` and `prod-deps` copy `package.json`, `package-lock.json`, `server/package.json`, and `client/package.json` without `mobile/package.json`.
- `prod-deps` scopes installation strictly via `npm ci --omit=dev --workspace=server --no-audit --no-fund` ([`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L16)), preventing `client` or `mobile` dependencies and `server` `devDependencies` (such as `embedded-postgres`) from entering the runtime image.

### 3.3 Explicit `.prisma` + `@prisma/client` Artifact Copy
- `npm ci --omit=dev --workspace=server` in `prod-deps` installs the un-generated `@prisma/client` package without running `prisma generate`.
- Because `prisma` CLI lives in `devDependencies` ([`server/package.json`](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L40)) and is only present in `deps` / `build`, the `runtime` stage explicitly overlays `/app/node_modules/.prisma` and `/app/node_modules/@prisma/client` from `build` ([`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L37-L38)) on top of `prod-deps` `node_modules` ([L36](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L36)).

### 3.4 Cross-Folder `WORKSTATION_HTML_PATH` Resolution
- In [`server/src/app.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L42-L43), `WORKSTATION_HTML_PATH` resolves `path.resolve(MODULE_DIR, '../../qeeg_service/static/index.html')`, and [`/clinical-workstation`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L119-L126) returns HTTP `404` if that file is absent.
- With compiled `app.js` located at `/app/server/dist/app.js`, `../../qeeg_service/static/index.html` resolves to `/app/qeeg_service/static/index.html`.
- [`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L45) copies `qeeg_service/static/index.html` (`87841` bytes) directly to `./qeeg_service/static/index.html` under `/app`, preserving `/clinical-workstation` without coupling the entire Python `qeeg_service` tree into the Node image.

### 3.5 Writable Runtime Directories & Ownership
- [`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L47-L48) creates and transfers ownership (`chown -R node:node`) of three runtime directories prior to switching to `USER node`, with `WORKDIR /app/server` ([L50](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L50)):
  - `/app/server/uploads`: matches `UPLOAD_DIR` default `'uploads'` ([`env.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L45), [`upload.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L12)).
  - `/app/server/storage/verification_docs`: matches `PRIVATE_VERIFICATION_DIR = path.resolve('storage/verification_docs')` executed at module import ([`uploadVerification.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/uploadVerification.ts#L7-L10)).
  - `/app/server/storage/state`: matches `defaultCommunitiesStateFilePath()` ([`json-community.repository.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-community.repository.ts#L29-L33)) and `defaultEegStateFilePath()` ([`json-eeg-dataset.repository.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/json-eeg-dataset.repository.ts#L18-L22)), which resolve to `path.resolve('storage/state')` when `server/src` is absent in the production container.

### 3.6 Network Binding, Healthcheck, Non-Root, & Guards
- **Network Binding:** `ENV NODE_ENV=production PORT=4000 HOST=0.0.0.0` ([`server/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L54-L56)) overrides the loopback default `127.0.0.1` in [`env.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L29) strictly for isolated internal Docker bridge networking behind a reverse proxy; port `4000` must never be published directly to the public internet.
- **Non-Root Runtime:** Executes as `USER node` ([L58](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L58)), exposing `4000` ([L59](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L59)).
- **Healthcheck:** Probes `http://127.0.0.1:<PORT>/api/health/live` using Node's native `fetch` ([L61-L62](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L61-L62)), targeting the unauthenticated liveness route in [`app.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L133-L135).
- **Zero `.env` Baking & Zero Auto-Migration:** `.dockerignore` excludes `**/.env` and `**/.env.*` ([L13-L14](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L13-L14)). `server/prisma` is copied at [L43](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L43) solely for explicit out-of-band migration jobs; `CMD ["node", "dist/index.js"]` ([L64](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L64)) never auto-runs `prisma migrate`.
- **Phase 5C `F-001` Guard Preserved:** [`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) remains unmodified (`SHA-256: 1e9fe6207d03e119470c9097d73954b8a907d761a3c3bb465bac961a57149019`), continuing to block `STATE_STORE_BACKEND=postgres` when `NODE_ENV=production`.
