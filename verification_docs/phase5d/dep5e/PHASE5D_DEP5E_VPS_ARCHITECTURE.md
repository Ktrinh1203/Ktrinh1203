# NeuroLink V1.1 — Phase 5D-DEP-5E VPS Architecture & Portability Audit

**Document ID**: `PHASE5D-DEP5E-VPS-ARCHITECTURE`  
**Phase**: `5D-DEP-5E` (VPS Deployment Readiness, Runbooks & Security Gate)  
**Git Baseline**: `HEAD = 9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`main`), `git diff --cached --stat = empty`

> [!NOTE]
> **Evidence Tier Legend (Applied Across All DEP-5E Documents)**  
> - **Verified Fact**: Directly observed in repository files, tool output, or official vendor documentation during DEP-5E.  
> - **Static Assumption**: Behavior inferred from Dockerfiles, Compose/Caddy configs, or code structure without live container execution.  
> - **Recommendation**: Operational or engineering best practice advised for staging/production hardening.  
> - **Unverified Runtime Behavior**: Requires a Docker-enabled Linux host or physical hardware to observe.  
> - **Owner Decision**: Product, budget, compliance, or operational policy requiring explicit human sign-off.

---

## 1. Clean Separation: Windows Dev PC vs. Linux VPS

- **Verified Fact**: This Windows workstation does not have Docker Engine installed and serves strictly as the development and Git authoring host (`PG_PROC=0`, `LISTEN_5432=0`).
- **Recommendation**: Maintain strict separation between the Windows development workstation and the target Linux VPS. Do **not** copy local `.env`, `server/data/`, `server/storage/`, or `node_modules/` directories to the VPS; deploy exclusively from a reviewed Git commit (`git clone` / `git pull`) + freshly generated VPS-only `.env.staging`.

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
    subgraph DEV["Windows Dev PC (No Docker)"]
        SRC["Repo Source + Docker/Caddy Configs"]
    end

    subgraph GIT["Git Remote (Authorized Release Commit)"]
        REPO["Pinned Commit SHA<br/>(Excludes .env.staging & secrets)"]
    end

    subgraph VPS["Linux VPS (Docker Engine + Compose v2)"]
        direction LR
        subgraph NET_P["proxy_net (Bridge)"]
            PRX["proxy (Caddy 2.9)<br/>Host :80 / :443 Only"]
            CLI["client (Nginx :8080)"]
            SRV["server (Express :4000)"]
        end
        subgraph NET_B["backend_net (internal: true)"]
            QEEG["qeeg_service (FastAPI :8001)"]
            NR["node_red (Node-RED :1880)"]
        end
        subgraph NET_D["data_net (internal: true)"]
            PG["postgres (PG 16 :5432)"]
        end
        subgraph VOLS["Named Docker Volumes"]
            VALL["postgres_data | server_uploads<br/>server_state | server_verification_docs<br/>caddy_data | caddy_config"]
        end
    end

    SRC -->|"git push (reviewed)"| REPO
    REPO -->|"git clone / checkout"| PRX
    PRX -->|"/api/* /ws/hardware /clinical-workstation /uploads"| SRV
    PRX -->|"SPA *"| CLI
    SRV -->|"HTTP internal"| QEEG
    SRV -->|"HTTP internal"| NR
    SRV -->|"TCP 5432"| PG
    PG --- VOLS
    SRV --- VOLS
    PRX --- VOLS
```

---

## 2. Container & Network Topology Summary (Verified Fact / Static Assumption)

| Service | Image / Build Source | Networks | Exposed Ports | Host Ports | Persistent Volumes | Runtime Filesystem |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`proxy`** | `caddy:2.9-alpine` | `proxy_net` | `80`, `443` | `80`, `443` | `caddy_data`, `caddy_config`, `./Caddyfile:ro` | `read_only: true`, `tmpfs: /tmp` |
| **`client`** | [client/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/client/Dockerfile) | `proxy_net` | `8080` | None | None | `read_only: true`, `tmpfs: /tmp,/var/cache/nginx,/var/run` |
| **`server`** | [server/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile) | `proxy_net`, `backend_net`, `data_net` | `4000` | None | `server_uploads`, `server_state`, `server_verification_docs` | `read_only: true`, `tmpfs: /tmp` |
| **`qeeg_service`** | [qeeg_service/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile) | `backend_net` (`internal: true`) | `8001` | None | None | `read_only: true`, `tmpfs: /tmp` |
| **`node_red`** | [node_red/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/node_red/Dockerfile) | `backend_net` (`internal: true`) | `1880` | None | None (stateless baked `0444` config) | `read_only: false`, `tmpfs: /tmp` |
| **`postgres`** | `postgres:16-bookworm` | `data_net` (`internal: true`) | `5432` | None | `postgres_data` | `read_only: false`, `shm_size: 128m` |

Source verification: [docker-compose.yml](file:///D:/Antigravity/Neurolink_V1.1/docker-compose.yml#L20-L329), [Caddyfile](file:///D:/Antigravity/Neurolink_V1.1/Caddyfile#L48-L198).

---

## 3. VPS Portability Audit Matrix

| Audit Area | Evidence Tier | Finding & Exact Location | Impact on Linux VPS | Action / Status |
| :--- | :--- | :--- | :--- | :--- |
| **Vietnamese PDF Font Fallback** | **Verified Fact** | [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L68-L77) checks `C:/Windows/Fonts/arial.ttf` and `arialbd.ttf`; when absent on Linux (`python:3.12-slim-bookworm`), `ARIAL_FONT_NAME` falls back to `"Helvetica"`. | **OPEN DEFECT**: Vietnamese diacritics in exported ReportLab PDFs will render as missing glyphs/boxes on Linux containers. | **Open Defect** (intentionally untouched in DEP-5E to preserve verified DEP-5B hashes; see Section 4 recipe). |
| **Other Windows Path Hits** | **Verified Fact** | [domain_adapted_hierarchical_bundle.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/src/domain_adapted_hierarchical_bundle.py#L483-L488) contains Windows paths only inside non-serving CLI test function `test_bundle_end_to_end()`. [LoginPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L27) & [RegisterPage.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RegisterPage.tsx#L56) reference `start.bat` only in GitHub Pages static-preview error text. | **Zero runtime impact** (`0` hardcoded Windows runtime paths outside `app.py:70-75`). | Verified clean. |
| **Line Endings (CRLF vs LF)** | **Verified Fact** | `11/12` checked infra files use `LF`; only [node_red/settings.js](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L1-L198) uses `CRLF` (`198` lines). Zero `.sh` files exist in repo. | **Harmless to Node.js** `require()`; no shell shebang parsing failure. | Minor cleanup candidate (normalize to `LF` in future edit). |
| **Case-Sensitivity (Imports & Assets)** | **Verified Fact** | `580/580` relative TS/TSX imports checked (`0` case mismatches); `39/39` Dockerfile `COPY`, Compose mount, HTML, and Python relative asset paths verified exact case. | Linux ext4/overlayfs case-sensitive lookups pass static inspection. | Verified clean. |
| **`embedded-postgres` Isolation** | **Verified Fact** | `embedded-postgres` (`16.14.0-beta.17`) exists strictly in `server/package.json` `devDependencies` ([server/package.json](file:///D:/Antigravity/Neurolink_V1.1/server/package.json#L39)); `0` non-dev OS-restricted packages in `package-lock.json`. | `npm ci --omit=dev --workspace=server` in [server/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L16) excludes `embedded-postgres`. | Verified clean. |
| **Graceful Shutdown Signals** | **Verified Fact** | [server/src/index.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L122-L123) handles `SIGINT` and `SIGTERM`, closing HTTP server ([L87](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L87)) and disconnecting Prisma via `shutdownPrisma()` ([prisma.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/prisma.ts#L268-L290)). | Clean `docker compose stop`/`restart` drain within Docker's 10s stop grace period. | **Unverified Runtime Behavior** on Linux container. |
| **Prisma Migrations & Target Arch** | **Verified Fact** | `9` migrations in `server/prisma/migrations/`, `0` Windows SQL hits. `generator client` in [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma) uses default native target. | `npx prisma generate` runs inside target Linux container during build ([server/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/server/Dockerfile#L27)). Cross-arch emulation (`amd64` vs `arm64`) requires native build or explicit `binaryTargets`. | Verified static; **Unverified Runtime Behavior** for `migrate deploy`. |
| **`.gitignore` Staging Template** | **Verified Fact** | Added `!.env.staging.example` at [`.gitignore`](file:///D:/Antigravity/Neurolink_V1.1/.gitignore#L10). Verified via `git check-ignore`: `.env.staging.example` exit `1` (not ignored); `.env.staging`, `.env`, `server/.env` exit `0` (ignored). | `.env.staging.example` can now be committed to Git cleanly while `.env.staging` remains strictly ignored. | **Fixed in DEP-5E**. |

---

## 4. Open Defect Recipe: `qeeg_service/app.py:70-75` Vietnamese PDF Font

- **Verified Fact**: In [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L68-L77), only `"C:/Windows/Fonts/arial.ttf"` and `"C:/Windows/Fonts/arialbd.ttf"` are probed. On Debian `python:3.12-slim-bookworm`, neither file exists, falling back to ReportLab's built-in `"Helvetica"` (WinAnsi encoding, lacking full Vietnamese Unicode glyphs).
- **Recommendation (Future Authorized Phase Only — Do Not Apply Without PDF Runtime Verification)**:
  1. In [qeeg_service/Dockerfile](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile), install `fonts-dejavu-core` (or `fonts-noto-core` / bundle a licensed UTF-8 TTF pair under `qeeg_service/fonts/`).
  2. Update [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L77) to check an ordered list of cross-platform font candidates (e.g., bundled `qeeg_service/fonts/*.ttf`, `/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf` + `DejaVuSans-Bold.ttf`, and `C:/Windows/Fonts/arial.ttf` + `arialbd.ttf`) before falling back to `"Helvetica"`.
  3. Rebuild `qeeg_service` in Docker and verify `/api/qeeg/export-pdf-summary` output PDF text extraction and visual rendering with Vietnamese clinical strings.
