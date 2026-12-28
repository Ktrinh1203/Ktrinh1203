# Phase 5D-DEP-1 Security Remediation Report: FastAPI qEEG Service Isolation (`E3-003`)

> **Phase:** `5D-DEP-1` — Internal Service Isolation & Python Runtime  
> **Finding ID:** `E3-003` *(Critical — Unauthenticated FastAPI qEEG Service, Wildcard CORS & Unbounded Payloads)*  
> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Verification Mode:** `pytest` (22 tests), `py_compile`, live loopback `uvicorn` (`127.0.0.1:51050`), `npm run typecheck`, `npm run build`, Vitest DEP-1 suite (no PostgreSQL)  
> **Final Gate Verdict:** **`APPROVED WITH RESTRICTIONS`** *(Does **not** represent unconditional `APPROVED` and does **not** authorize `DEP-2` deployment.)*

---

## 1. Executive Summary

Prior to `DEP-1`, [qeeg_service/app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py) bound `0.0.0.0:8001`, set `allow_origins=["*"]` with `allow_credentials=True`, exposed all qEEG analysis and upload endpoints without authentication, performed unbounded `await file.read()` on `/api/upload` and unbounded `csvText` parsing on `/api/qeeg/analyze-csv`, and contained a developer-specific local path (`D:\PRJ_Personal\...`).

`DEP-1` isolates the FastAPI qEEG service to loopback (`127.0.0.1` default), enforces constant-time internal service authentication (`X-Qeeg-Internal-Token` via `hmac.compare_digest`) on all 10 analysis/upload/status endpoints, locks down CORS, enforces `Content-Length`, `csvText`, and 64 KB chunked upload bounds, updates Express [env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts) and [qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts), and pins Python runtime dependencies.

---

## 2. Exact Remediations Applied

### 2.1 `qeeg_service/app.py` Hardening

| Control | Implementation Details | Source Reference |
| :--- | :--- | :--- |
| **Loopback Default Bind** | `__main__` entrypoint binds `QEEG_BIND_HOST` defaulting to `"127.0.0.1"` instead of `"0.0.0.0"`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2744-L2749) |
| **Fail-Closed Internal Token Auth** | `require_internal_token` reads `QEEG_INTERNAL_TOKEN`: returns `503 QEEG_INTERNAL_TOKEN_UNCONFIGURED` when unset/blank, and `401 UNAUTHORIZED_INTERNAL_TOKEN` unless `hmac.compare_digest` matches `X-Qeeg-Internal-Token`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L246-L257) |
| **All 10 Protected Routes** | Attached `dependencies=[Depends(require_internal_token)]` to: `/api/qeeg/health`, `/api/qeeg/cases`, `/api/qeeg/analyze-case`, `/api/qeeg/analyze-csv`, `/api/qeeg/export-pdf-summary`, `/api/status`, `/api/scenarios`, `/api/run-scenario`, `/api/upload`, and `/api/export-pdf-summary`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2480-L2724) |
| **Minimal Liveness Probe** | `GET /api/health` returns only `{"status": "ok"}` without internal model/hardware state disclosure. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2649-L2652) |
| **Restrictive CORS** | `_resolve_allowed_origins()` parses `QEEG_ALLOWED_ORIGINS` (stripping `'*'`), defaulting to `[]` when `QEEG_ENV`/`NODE_ENV === 'production'` or `["http://127.0.0.1:4000", "http://localhost:4000"]` in dev. `CORSMiddleware` sets `allow_credentials=False`, `allow_methods=["GET", "POST", "OPTIONS"]`, `allow_headers=["Content-Type", "X-Qeeg-Internal-Token"]`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L231-L293) |
| **`Content-Length` Early `413` Middleware** | `enforce_request_body_limit` rejects malformed/negative `Content-Length` (`400 INVALID_CONTENT_LENGTH`) and payloads exceeding `QEEG_MAX_UPLOAD_BYTES` (default `5 MB`) on `/api/upload` or `QEEG_MAX_BODY_BYTES` (default `2 MB`) elsewhere with `413 PAYLOAD_TOO_LARGE`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L267-L284) |
| **Pydantic `csvText` Upper Bound** | `AnalyzeCsvRequest.csvText` enforces `Field(..., min_length=1, max_length=1_800_000)`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2462-L2468) |
| **Chunked 64 KB Streaming Upload Limit** | `POST /api/upload` reads in `64 * 1024` byte chunks, raising `413 UPLOAD_TOO_LARGE` immediately if cumulative bytes exceed `QEEG_MAX_UPLOAD_BYTES` (`5 MB`). | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2693-L2708) |
| **Removed Personal Windows Path** | Replaced hardcoded `D:\PRJ_Personal\...` fallback bundle path with `os.environ.get("QEEG_N1_BUNDLE_PATH", "").strip()`. | [app.py](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L84) |

### 2.2 Express Backend & Environment Configuration (`env.ts` & `qeeg.routes.ts`)

- **Production Secret Guard ([env.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/config/env.ts#L38-L98)):** Added `QEEG_INTERNAL_TOKEN: z.string().default('')` and updated `loadEnv()` so `NODE_ENV === 'production'` throws if `data.QEEG_INTERNAL_TOKEN.trim().length < 16`.
- **Token Propagation & Fallback Logging ([qeeg.routes.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L133-L226)):** Added `buildQeegInternalHeaders()` sending `x-qeeg-internal-token` across all 5 upstream proxy calls (`GET /api/qeeg/health`, `GET /api/qeeg/cases`, `POST /api/qeeg/analyze-case`, `POST /api/qeeg/analyze-csv`, and `GET /api/qeeg/export-pdf-summary`). Both `proxyJson` and `proxyBinary` log `console.error('[qEEG] Internal authentication rejected by FastAPI service', { path, status })` on `401`/`403` and return `null` so Express safely degrades to its TypeScript DSP fallback (`analyzeCaseTsCached`, `analyzeCsvTs`, `generateClinicalPdfFallback`) without leaking upstream auth errors.
- **Runtime Pinning:** Added [qeeg_service/.python-version](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.python-version), [qeeg_service/requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt) (10 pinned runtime packages including `scikit-learn==1.8.0`), [qeeg_service/requirements-dev.txt](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements-dev.txt), and [server/.env.example](file:///D:/Antigravity/Neurolink_V1.1/server/.env.example#L31-L34) (`QEEG_INTERNAL_TOKEN`, `QEEG_BIND_HOST`, `QEEG_ALLOWED_ORIGINS`).

---

## 3. Express-to-FastAPI Token & TS DSP Fallback Flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#111827', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    Client["Express Route\n/api/qeeg/*"] --> Proxy["qeeg.routes.ts\nbuildQeegInternalHeaders"]
    Proxy -->|"Attach x-qeeg-internal-token"| LimitMw["FastAPI app.py\nenforce_request_body_limit"]
    LimitMw -->|"Content-Length > Limit"| Err413["HTTP 413\nPAYLOAD_TOO_LARGE"]
    LimitMw -->|"Within Limit"| AuthDep["require_internal_token\nhmac.compare_digest"]
    AuthDep -->|"Unset Token -> 503\nBad Token -> 401"| LogFallback["Express Logs console.error\nDegrades to TS DSP Fallback"]
    AuthDep -->|"Token Valid -> 200"| PyDsp["Python qEEG DSP\npython_qeeg_service"]
    Proxy -->|"Timeout or Network Error"| LogFallback
```

---

## 4. Verification Results (Pytest, Vitest & Live Loopback Uvicorn)

### 4.1 Static & Automated Unit/Service Suites

| Suite | Command | Outcome |
| :--- | :--- | :--- |
| **Python Syntax Check** | `python -m py_compile qeeg_service/app.py qeeg_service/src/*.py` | Exit `0` |
| **Python qEEG Pytest** | `.venv\Scripts\python.exe -m pytest qeeg_service/tests/test_qeeg_service.py -v` | `22` / `22` passed (`3` warnings: Starlette `httpx` deprecation + `scikit-learn` `1.8.0` vs `.venv` `1.9.1` unpickle warning on `stroke_3class_production_model.joblib`) |
| **Express DEP-1 Vitest** | `npx vitest run --config vitest.dep1.config.ts --reporter=verbose` | `16` / `16` passed (including `env.ts` `< 16` char prod guard & `qeeg.routes.ts` token propagation + `401`/`503`/network fallback tests in [dep1_security.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts#L650-L746)) |

### 4.2 Live Loopback Uvicorn Integration (`127.0.0.1:51050`)

Executed with `QEEG_ENV=production`, `QEEG_DISABLE_N1_BG=1`, and a 32-character ephemeral `QEEG_INTERNAL_TOKEN` (recorded in [phase5d_dep1_validation.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json#L31-L97)):

| Live Probe | HTTP Status | Observed Response / Headers |
| :--- | :---: | :--- |
| `GET /api/health` | `200` | `{"status":"ok"}` |
| `GET /api/qeeg/cases` *(no token)* | `401` | `detail: "UNAUTHORIZED_INTERNAL_TOKEN"` |
| `GET /api/qeeg/cases` *(wrong token)* | `401` | `detail: "UNAUTHORIZED_INTERNAL_TOKEN"` |
| `GET /api/qeeg/cases` *(valid token)* | `200` | `caseCount: 6` (`case_ischemia_lvo`, `case_ich_hemorrhage`, `case_epilepsy_temporal`, `case_sleep_fatigue_n3`, `case_healthy_alpha`, `case_ads1299_hardware`) |
| `POST /api/qeeg/analyze-case` (`case_ischemia_lvo`) | `200` | `ISCHEMIC_STROKE`, `trafficLight: "red"`, `engineSource: "python_qeeg_service"` |
| `OPTIONS /api/qeeg/cases` (`Origin` evil) | `400` | `accessControlAllowOrigin: null` (absent) |
| `GET /api/health` (`Origin` evil) | `200` | `accessControlAllowOrigin: null` (absent) |
| `POST /api/upload` (`5,246,976` bytes > 5 MB) | `413` | `detail: "PAYLOAD_TOO_LARGE"` |
| `POST /api/qeeg/analyze-csv` (`csvTextLength: 1,800,001`) | `422` | `detail: "validation_error_422"` |
| Process Teardown | — | `portClosed: true`, `leftoverUvicornProcesses: 0` |

---

## 5. Mandatory Four-Bucket Verification Matrix

### 1. Implemented and verified
- `qeeg_service/app.py`: `127.0.0.1` loopback bind default, `require_internal_token` (`hmac.compare_digest`, `503`/`401`) on all 10 protected routes, minimal `GET /api/health` (`{"status":"ok"}`), restrictive `QEEG_ALLOWED_ORIGINS` CORS (`allow_credentials=False`, no `'*'`), `Content-Length` `413` middleware, `csvText <= 1,800,000` validation, 64 KB chunked 5 MB `/api/upload` limit, and removal of hardcoded `D:\PRJ_Personal\...` path.
- `server/src/config/env.ts` & `server/src/modules/qeeg/qeeg.routes.ts`: `QEEG_INTERNAL_TOKEN >= 16` chars production guard, `buildQeegInternalHeaders` on all 5 upstream calls, and `console.error` + TS DSP fallback on `401`/`403`.
- Verified via `22` `pytest` cases, `py_compile`, live loopback `uvicorn` (`127.0.0.1:51050`), `npm run typecheck`/`build`, and `16` Vitest unit checks.

### 2. Implemented but not fully verified
- **Live Express `:4000` -> FastAPI `:8001` End-to-End HTTP Proxy:** Express `qeeg.routes.ts` was verified with mocked `fetch` in Vitest rather than a live multi-process Express <-> Uvicorn call because PostgreSQL/full Express server startup was excluded from this validation window.
- **Chunked Transfer-Encoding Upload Without `Content-Length`:** The `413` test with `Content-Length` triggered `enforce_request_body_limit` (`PAYLOAD_TOO_LARGE`); the inner 64 KB streaming chunk guard (`UPLOAD_TOO_LARGE`) was verified via Starlette `TestClient` (`pytest`) rather than raw chunked HTTP over TCP.

### 3. Not implemented
- **FastAPI-Level Rate Limiting:** `qeeg_service/app.py` relies on Express `qeegComputeLimiter` + `runWithQeegSemaphore` and loopback isolation rather than an in-process Python rate limiter.
- **Unified Launcher Probe Alignment:** [start_unified_server.py](file:///D:/Antigravity/Neurolink_V1.1/start_unified_server.py#L640) still probes `http://127.0.0.1:8001/api/qeeg/health` without `X-Qeeg-Internal-Token` (which now returns `401`/`503` instead of `200`, whereas `/api/health` is the unauthenticated liveness route).
- **Local `.venv` Scikit-Learn Downgrade:** `requirements.txt` pins `scikit-learn==1.8.0` matching the pickled model, while the local developer `.venv` still runs `1.9.1` (emitting `InconsistentVersionWarning`).

### 4. Deferred with a concrete reason
- **`DEP-2` (Backend Packaging, Proxy & Observability):** Building the isolated Python 3.11/3.12 container image using `qeeg_service/.python-version` and `qeeg_service/requirements.txt`, private Compose networking, injecting `QEEG_INTERNAL_TOKEN` across Compose/`start_unified_server.py`, and aligning the launcher health probe to `/api/health` (or authenticated `/api/qeeg/health`) are deferred to `DEP-2`.

---

## 6. Final Gate Decision

**Gate Verdict:** **`APPROVED WITH RESTRICTIONS`**

- **Permitted:** Closing `E3-003` code-level remediation within `DEP-1` scope, backed by `22` passing `pytest` tests and live loopback `uvicorn` verification.
- **Restricted / Prohibited:** Does **not** authorize `DEP-2` deployment or exposing `:8001` on `0.0.0.0`; `QEEG_INTERNAL_TOKEN` (`>= 16` chars) must be provisioned identically to both Express and FastAPI services before any production or containerized rollout.
