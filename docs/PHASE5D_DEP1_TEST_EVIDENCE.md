# Phase 5D-DEP-1 Test Evidence & Verification Matrix

> **Final Gate Decision:** **`APPROVED WITH RESTRICTIONS`** *(core security hardening passed; documented limitations remain — does NOT authorize `DEP-2`, PostgreSQL startup/migration/cutover, hosting purchase, DNS, deployment, or git commit/push).*  
> **Evidence Baseline:** Consolidated from [`phase5d_dep1_validation.json`](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json) (`timestampUtc: 2026-12-27T03:05:01.236Z`) and direct inspection of [`server/tests/dep1_security.unit.test.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts) and [`qeeg_service/tests/test_qeeg_service.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/tests/test_qeeg_service.py).

---

## 1. Verification Pipeline Overview

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    TS["Static: npm run typecheck & build (exit 0)"] --> VIT["Unit: vitest.dep1.config.ts (16/16 pass)"]
    PYC["Python Syntax: py_compile (exit 0)"] --> PYT["Python qEEG: .venv pytest (22/22 pass)"]
    PYT --> UV["Live Loopback: uvicorn 127.0.0.1:51050 (7/7 checks)"]
    NR["Node-RED Static & VM Guard (0 fallbacks)"] --> SAFE["Safety Invariants (PG_PROC=0, JSON hashes intact)"]
    VIT --> SAFE
    UV --> SAFE
```

---

## 2. Complete 12-Item Testing Requirement Matrix

| # | Testing Requirement | Exact Command / Check Target | Exit Code | Observed Result | Classification |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **1** | TypeScript workspace typecheck (`client` + `server`) | `npm run typecheck` | `0` | Passed cleanly across workspace | **Executed & Passed** |
| **2** | Full-stack workspace build (`client` + `server`) | `npm run build` | `0` | Compiled `server/dist` & `client/dist` cleanly | **Executed & Passed** |
| **3** | DEP-1 isolated security unit suite (`E3-002`, `E3-003`, `E3-013`) | `npx vitest run --config vitest.dep1.config.ts --reporter=verbose` (`cwd: server`) | `0` | `1` test file passed, **`16/16` tests passed** across 6 `describe` suites ([`dep1_security.unit.test.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts)) | **Executed & Passed** |
| **4** | Python qEEG FastAPI unit & API suite | `.venv\Scripts\python.exe -m pytest qeeg_service/tests/test_qeeg_service.py -v` | `0` | **`22/22` passed**, `3` warnings (`1x StarletteDeprecationWarning`, `2x InconsistentVersionWarning` classes) | **Executed & Passed** |
| **5** | Python qEEG syntax compilation | `python -m py_compile qeeg_service/app.py qeeg_service/src/*.py` | `0` | All Python modules compiled cleanly | **Executed & Passed** |
| **6** | Live loopback `uvicorn` HTTP security & inference matrix | `uvicorn` on `127.0.0.1:51050` (`QEEG_DISABLE_N1_BG=1`, `QEEG_ENV=production`, `QEEG_INTERNAL_TOKEN_LEN=32`) | `N/A` (clean teardown) | **All 7 HTTP assertions passed**; `portClosed=true`, `leftoverUvicornProcesses=0` | **Executed & Passed** |
| **7** | Node-RED secret fallback & secure defaults audit | Static scan + VM execution of `node_red/settings.js` & `node_red/flows.json` | `0` | `settingsFallbackCount=0`, `flowsFallbackCount=0`, `defaultUiHost="127.0.0.1"`, `defaultHttpAdminRoot=false`, `defaultCredentialSecret=false` | **Executed & Passed** |
| **8** | Python `3.12` manifest & `.joblib` load check | Manifest line/pin validation + `test_production_joblib_model_loads_cleanly` | `0` | `10` runtime pins (`scikit-learn==1.8.0`), `2` dev pins, `.python-version=3.12`; `.joblib` loads cleanly with `InconsistentVersionWarning` in local `3.15.2` `.venv` | **Executed & Passed (with warning)** |
| **9** | PostgreSQL-backed backend Vitest suites (`18` `*.test.ts` & `3` `*.spec.ts`) | `npm test -w server` & `npx vitest run --config vitest.isolated.config.ts` | `—` | **Not executed / Deferred** — Section H strictly forbids starting PostgreSQL during `DEP-1` (`PG_PROC=0`, `TCP_5432=False`) | **Deferred (No PG)** |
| **10** | Live `node-red` daemon HTTP/WS integration probe (`:1880`) | Live `node-red -u node_red -s node_red/settings.js` process test | `—` | **Not executed / Deferred** — `node-red` CLI is not installed locally; `settings.js` middleware & `flows.json` function nodes verified in Vitest VM sandbox instead | **Deferred (Tool absent)** |
| **11** | Isolated Python `3.12` container `pip-compile`/`uv lock` & `pytest` | Clean Python `3.12` container install & test run | `—` | **Not executed / Deferred** — Docker packaging (`Dockerfile`) is scoped to `DEP-2`; local `.venv` uses Python `3.15.2` | **Deferred (`DEP-2`)** |
| **12** | Runtime safety & non-mutation invariants | Process, TCP `:5432`, `F-001`, JSON SHA-256, & `mobile/` git checks | `0` | `F-001` untouched, `STATE_STORE_BACKEND` unset (`default json`), `PG_PROC=0`, `postmasterPidExists=false`, `tcp5432Listening=false`, JSON SHA-256 unchanged, `mobileGitStatus=""` | **Executed & Passed** |

---

## 3. Executed Command & Unit Suite Breakdown

### 3.1 Summary of Executed Commands

| Check Domain | Command / Target | Exit Code | Key Metrics |
| :--- | :--- | :---: | :--- |
| TypeScript Check | `npm run typecheck` | `0` | Workspace clean |
| Workspace Build | `npm run build` | `0` | `server` + `client` build clean |
| DEP-1 Security Vitest | `npx vitest run --config vitest.dep1.config.ts --reporter=verbose` | `0` | `1` file, `16/16` tests passed |
| Python qEEG Pytest | `.venv\Scripts\python.exe -m pytest qeeg_service/tests/test_qeeg_service.py -v` | `0` | `22/22` tests passed, `3` warnings |
| Python Syntax | `python -m py_compile qeeg_service/app.py qeeg_service/src/*.py` | `0` | `0` syntax errors |
| Live Loopback Uvicorn | `127.0.0.1:51050` (`QEEG_ENV=production`, `QEEG_DISABLE_N1_BG=1`) | Clean stop | `7/7` HTTP checks passed; `0` leaked processes |

### 3.2 `dep1_security.unit.test.ts` (`16/16` Tests Passed)

| Describe Block | Test Case Verified | Count |
| :--- | :--- | :---: |
| `1. E3-003 Node-RED settings.js hardening` | Loopback `uiHost` + disabled `httpAdminRoot` without creds; `x-nodered-secret` `503`/`401`/`next()`; throws in `production` when `NODERED_ENABLE_ADMIN=true` lacks creds | `3` |
| `2. E3-003 Node-RED flows.json secret & auth enforcement` | Zero hardcoded fallback secrets in `flows.json`; `fn-build-cmd` rejects missing/wrong secret on HTTP output only (`503`/`401`/`200`); `fn-gateway-status` rejects `503`/`401` and returns `online` on valid secret | `3` |
| `3. E3-013 /ws/hardware Origin validation & Header-based device auth` | Rejects unauthorized/multi `Origin` (`403 WS_ORIGIN_FORBIDDEN`); rejects missing `Origin` when `WS_REQUIRE_ORIGIN=true` or `Cookie`/`Sec-Fetch-Site` present (`403 WS_ORIGIN_REQUIRED`); accepts allowed `Origin` and non-browser device headers; production `Origin`/device-auth gate; `extractWsDeviceApiKey` rejects `?key=`/`?apiKey=` (`401 QUERY_KEY_AUTH_DISABLED`) & accepts headers; `handleUpgrade` writes exact HTTP `403`/`401` JSON and destroys socket before DB lookup | `6` |
| `4. E3-013 Workstation CSP hardening` | `buildWorkstationCsp` removes `'unsafe-eval'`, `script-src-attr`, `cdn.tailwindcss.com`, `unpkg.com` and strips `localhost:*`/`127.0.0.1:*` from `connect-src` in `production` | `1` |
| `5. E3-013 wifiSetCommand secret hygiene` | `registerDevice` omits `key=`, `apiKey=`, and raw `apiKey` from `wifiSetCommand` and returns `wsAuthHeader: 'x-device-key'` | `1` |
| `6. E3-002 env.ts prod guard & Express qeeg.routes.ts proxy` | `env.ts` fails closed in `production` if `QEEG_INTERNAL_TOKEN` is missing or `< 16` chars; `qeeg.routes.ts` forwards `x-qeeg-internal-token` and degrades to `ts_dsp_fallback` on `401`/`503`/`ECONNREFUSED` | `2` |

### 3.3 Live Loopback `uvicorn` `127.0.0.1:51050` Integration Matrix

| Assertion | Endpoint / Request | HTTP Status | Observed Response / Header | Result |
| :---: | :--- | :---: | :--- | :---: |
| **1** | `GET /api/health` (unauthenticated liveness) | `200` | `{"status": "ok"}` | **PASS** |
| **2a** | `GET /api/qeeg/cases` (no `X-Qeeg-Internal-Token`) | `401` | `detail: "UNAUTHORIZED_INTERNAL_TOKEN"` | **PASS** |
| **2b** | `GET /api/qeeg/cases` (wrong `X-Qeeg-Internal-Token`) | `401` | `detail: "UNAUTHORIZED_INTERNAL_TOKEN"` | **PASS** |
| **3** | `GET /api/qeeg/cases` (valid 32-char token) | `200` | `caseCount: 6` (`case_ischemia_lvo`, `case_ich_hemorrhage`, `case_epilepsy_temporal`, `case_sleep_fatigue_n3`, `case_healthy_alpha`, `case_ads1299_hardware`) | **PASS** |
| **4** | `POST /api/qeeg/analyze-case` (`case_ischemia_lvo`, valid token) | `200` | `classificationLabel: "ISCHEMIC_STROKE"`, `trafficLight: "red"`, `engineSource: "python_qeeg_service"` | **PASS** |
| **5a** | `OPTIONS` preflight with `Origin: https://evil.example` | `400` | `accessControlAllowOrigin: null` (absent) | **PASS** |
| **5b** | `GET /api/health` with `Origin: https://evil.example` | `200` | `accessControlAllowOrigin: null` (absent) | **PASS** |
| **6** | `POST /api/upload` (`5,246,976` bytes `> 5 MB`) | `413` | `detail: "PAYLOAD_TOO_LARGE"` | **PASS** |
| **7** | `POST /api/qeeg/analyze-csv` (`csvText` length `1,800,001 > 1,800,000`) | `422` | `detail: "validation_error_422"` | **PASS** |
| **Teardown** | Child process shutdown & port cleanup | `N/A` | `portClosed: true`, `leftoverUvicornProcesses: 0` | **PASS** |

---

## 4. Safety & Non-Mutation Verification + Deferred PostgreSQL Suites

### 4.1 PostgreSQL-Dependent Backend Suites (Explicitly Deferred)

Because `DEP-1` safety rules prohibit starting PostgreSQL (`PG_PROC=0`, `postmasterPidExists=false`, `tcp5432Listening=false`), the **`18` `*.test.ts`** suites and **`3` `*.spec.ts`** isolated PostgreSQL suites under [`server/tests/`](file:///D:/Antigravity/Neurolink_V1.1/server/tests/) (with the sole exception of [`dep1_security.unit.test.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep1_security.unit.test.ts), which ran via [`vitest.dep1.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/vitest.dep1.config.ts)) were **not executed locally**:
- **`17` remaining `*.test.ts` suites**, specifically including [`unified_eeg_and_startup_pillars.test.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/tests/unified_eeg_and_startup_pillars.test.ts#L59-L69) where the `/clinical-workstation` CSP assertions were updated for `E3-013`.
- **`3` isolated PG `*.spec.ts` suites:** `phase5c_postgres_isolated.spec.ts`, `phase5d_c1_postgres_integrity.spec.ts`, and `phase5d_c21_postgres_eligibility.spec.ts`.
- **Action Required:** Run the full `npm test -w server` and `npx vitest run --config vitest.isolated.config.ts` suites during authorized PG-enabled verification or in GitHub Actions [`ci-quality-gates.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml).

### 4.2 Verified Non-Mutation State Baseline

| Safety Invariant | Verified Value |
| :--- | :--- |
| `F-001` (`POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION`) | `stateStoreConfigHasBlockedConstant=true`, `stateStoreConfigUntouched=true` ([`state-store.config.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L78-L82)) |
| `STATE_STORE_BACKEND` env | `UNSET (default json)` |
| PostgreSQL Process & Socket | `pgProcCount=0`, `postmasterPidExists=false`, `tcp5432Listening=false` |
| [`server/storage/state/eeg_datasets.json`](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) | `4,976` bytes — SHA-256 `f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa` (unchanged) |
| [`server/storage/state/communities.json`](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) | `4,064` bytes — SHA-256 `681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e` (unchanged) |
| `mobile/` working tree | `mobileGitStatus=""` (`0` modifications) |

---

## 5. Four-Bucket Implementation & Verification Classification

| Bucket | Item | Status / Concrete Evidence |
| :--- | :--- | :--- |
| **1. Implemented and verified** | Static build, DEP-1 security unit suite (`16/16`), Python qEEG suite (`22/22`), `py_compile`, live loopback `uvicorn` (`7/7`), Node-RED fallback checks, safety invariants | All executed with `exit code 0` / clean teardown; recorded in [`phase5d_dep1_validation.json`](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json). |
| **2. Implemented but not fully verified** | Updated CSP test in `unified_eeg_and_startup_pillars.test.ts`; Node-RED `settings.js`/`flows.json` runtime behavior under real `node-red` daemon; `requirements.txt` under Python `3.12` | `dep1_security.unit.test.ts` covers `buildWorkstationCsp` and VM-sandboxed `settings.js`/`flows.json`, and `.venv` (`3.15.2`) ran `pytest`, but full PG-backed Vitest, real `node-red` daemon, and Python `3.12` container tests remain unexecuted here. |
| **3. Not implemented** | Automated Playwright browser CSP check on `/clinical-workstation` & live ESP32 `x-device-key` firmware integration test | Browser Playwright suite (`DEP-3`) and `hardware/` firmware/bridge header updates were outside `DEP-1` scope. |
| **4. Deferred with a concrete reason** | `18` `*.test.ts` + `3` `*.spec.ts` PG suites; live `node-red` `:1880` daemon probe; Python `3.12` container lockfile & `pytest` | PG startup is strictly prohibited in `DEP-1` (Section H); `node-red` CLI is not installed locally; Python `3.12` Docker build is scoped to `DEP-2`. |
