# Phase 5D-DEP-1 Python Runtime Compatibility Report (`E3-007`)

> **Final Gate Decision:** **`APPROVED WITH RESTRICTIONS`** *(core security hardening passed; documented limitations remain — does NOT authorize `DEP-2`, PostgreSQL startup/migration/cutover, hosting purchase, DNS, deployment, or git commit/push).*  
> **Scope:** Documents Python runtime selection (`3.12` vs `3.11`), pinned dependency manifests under `qeeg_service/`, empirical `.venv` (`Python 3.15.2` / `scikit-learn 1.9.1`) compatibility testing against [`stroke_3class_production_model.joblib`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/models/stroke_3class_production_model.joblib), removal of the external `D:\PRJ_Personal\...` path dependency in favor of `QEEG_N1_BUNDLE_PATH`, and safe quantitative DSP fallback behavior.

---

## 1. Executive Summary & Runtime Decision Architecture

Prior to `DEP-1`, `qeeg_service/` lacked `.python-version`, `requirements.txt`, and `requirements-dev.txt`, while the local workstation `.venv` ran bleeding-edge `Python 3.15.2` with `scikit-learn 1.9.1` and `numpy 2.5.5`. Furthermore, [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L82-L84) previously contained an external host-specific `D:\PRJ_Personal\...` fallback path for the optional N=1 bundle.

`DEP-1` establishes a reproducible **Python `3.12`** target runtime aligned with [`.github/workflows/ci-quality-gates.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L289), pins `scikit-learn==1.8.0` to match the serialized [`stroke_3class_production_model.joblib`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/models/stroke_3class_production_model.joblib) pickle artifact, and replaces the host-specific fallback path with the portable `QEEG_N1_BUNDLE_PATH` environment variable.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'background': '#ffffff', 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#333333', 'secondaryColor': '#ffffff', 'tertiaryColor': '#ffffff'}, 'flowchart': {'curve': 'basis'}}}%%
graph LR
    PY[".python-version: 3.12"] --> REQ["requirements.txt (10 pinned pkgs)"]
    REQ --> SKL["scikit-learn==1.8.0"]
    SKL --> JOB["stroke_3class_production_model.joblib (7,591 B)"]
    JOB --> INIT["initialize_server_state()"]
    ENV["QEEG_N1_BUNDLE_PATH (optional)"] --> BG["_load_n1_bundle_background()"]
    INIT -->|"Loaded cleanly"| ML["TwoStageHierarchicalStrokeClassifier"]
    INIT -->|"Missing / error"| DSP["Quantitative DSP Clinical Triage Fallback"]
```

---

## 2. Python `3.11` vs `3.12` Evaluation (`E3-007`)

| Evaluation Criterion | Python `3.11` | Python `3.12` (**SELECTED**) | Evidence & Rationale |
| :--- | :--- | :--- | :--- |
| **First Release / PEP** | `2022-10-24` (PEP 664) | `2023-10-02` (PEP 693) | Python Developer's Guide (`devguide.python.org`) |
| **Official End of Life (EOL)** | `2027-10-31` | **`2028-10-31`** | Provides +12 months longer security-fix lifecycle (`devguide.python.org`) |
| **SPEC 0 Ecosystem Support** | Dropped by `NumPy 2.5` (rolling 3-minor window) | **Supported** by `NumPy 2.5`, `Pandas 3.0`, `scikit-learn 1.8.0` | Scientific Python `SPEC 0` policy & `numpy.org` / `scikit-learn.org` / `pydata.org` release notes |
| **CI Pipeline Alignment** | Mismatch | **Exact match** (`python-version: '3.12'`) | [`.github/workflows/ci-quality-gates.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/ci-quality-gates.yml#L289) (`qeeg-python-syntax` job) |
| **Wheel & ABI Availability** | Mature | **Mature** (`scikit-learn==1.8.0`, `numpy==2.2.4`, `scipy==1.15.2`, `pandas==2.2.3`) | Eliminates C-extension source builds required on bleeding-edge `3.15.x` |
| **Final Selection** | Rejected | **SELECTED** | Pinned in [`qeeg_service/.python-version`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.python-version) |

---

## 3. Exact Manifest Files & Pinned Dependencies (`qeeg_service/`)

### 3.1 File Inventory & Integrity

| File | Exact Content / Line Count | Bytes | SHA-256 (lowercase 64-hex) |
| :--- | :--- | :---: | :--- |
| [`qeeg_service/.python-version`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.python-version) | `3.12` (`1` line) | `5` | `7b55f8e67b5623c4bef3fa691288da9437d79d3aba156de48d481db32ac7d16d` |
| [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt) | `17` lines (`0` blank lines inside), `10` pinned runtime packages | `663` | `ff65f4612fcc203d5b52b8915e6b9a62c536d3217ab7a55e572c81ec45eafc16` |
| [`qeeg_service/requirements-dev.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements-dev.txt) | `6` lines (`0` blank lines inside), `-r requirements.txt` + `2` pinned dev/test packages | `205` | `5a80217cb1b4cfdd024c79a1c76fc16229566d7faa3ecddcd52e06afe01d0c43` |

### 3.2 Package Pin Comparison: Target Python `3.12` Manifest vs Local `.venv` (`3.15.2`)

| Package | Target `3.12` Pin (`requirements.txt` / `-dev.txt`) | Local `.venv` Version (`Python 3.15.2`) | Pinning Rationale |
| :--- | :--- | :--- | :--- |
| `fastapi` | `fastapi==0.115.12` | `0.165.0` | Conservative Python `3.12` ASGI/OpenAPI baseline |
| `uvicorn` | `uvicorn==0.34.0` | `0.54.0` | Loopback `127.0.0.1:8001` ASGI server |
| `pydantic` | `pydantic==2.10.6` | `2.14.4` | Request/response schema & `csvText` length validation |
| `python-multipart` | `python-multipart==0.0.20` | `0.0.34` | Bounded `/api/upload` multipart streaming |
| `numpy` | `numpy==2.2.4` | `2.5.5` | Scale-invariant EEG DSP & array math |
| `pandas` | `pandas==2.2.3` | `3.1.1` | CSV ingestion & ADS1299 sample loading |
| `scipy` | `scipy==1.15.2` | `1.18.1` | Zero-phase Butterworth filtering & Welch PSD |
| **`scikit-learn`** | **`scikit-learn==1.8.0`** | **`1.9.1`** | **Explicitly matched to `stroke_3class_production_model.joblib` (`1.8.0`)** |
| `joblib` | `joblib==1.4.2` | `1.6.0` | Model artifact deserialization |
| `reportlab` | `reportlab==4.3.1` | `5.1.1` | 1-page Vietnamese clinical PDF export |
| `pytest` *(dev)* | `pytest==8.3.5` | installed in `.venv` | `qeeg_service/tests/test_qeeg_service.py` execution |
| `httpx` *(dev)* | `httpx==0.28.1` | installed in `.venv` | `fastapi.testclient.TestClient` transport |

> **Lockfile Note:** As documented in [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L2-L3) and [`qeeg_service/requirements-dev.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements-dev.txt#L2), full transitive hash/dependency locking via `pip-compile` or `uv lock` inside a Python `3.12` container is deferred to `DEP-2`.

---

## 4. Empirical `.venv` vs `.joblib` Compatibility & Fallback Verification

### 4.1 `stroke_3class_production_model.joblib` Inspection

| Attribute | Observed Disk / Runtime Value |
| :--- | :--- |
| **Artifact Path** | [`qeeg_service/models/stroke_3class_production_model.joblib`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/models/stroke_3class_production_model.joblib) |
| **Byte Size & Pickle Format** | `7,591` bytes; magic header `b'\x80\x04\x95\x08'` (**pickle protocol 4**) |
| **Serialized Structure** | `dict` with keys `['model', 'features']`; `model` class `TwoStageHierarchicalStrokeClassifier`; `232` feature names |
| **Training Estimator Version** | **`scikit-learn 1.8.0`** (`RobustScaler` and `LogisticRegression`) |
| **Local `.venv` Load Result** | **Loads cleanly** under `.venv` (`Python 3.15.2`, `scikit-learn 1.9.1`, `joblib 1.6.0`); `test_production_joblib_model_loads_cleanly` and all `22/22` pytest tests pass (`exit code 0`). |
| **Recorded Compatibility Warnings** | **`2x InconsistentVersionWarning`** classes recorded in [`phase5d_dep1_validation.json`](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/phase5d_dep1_validation.json#L25-L26): `Trying to unpickle estimator RobustScaler from version 1.8.0 when using version 1.9.1` and `Trying to unpickle estimator LogisticRegression from version 1.8.0 when using version 1.9.1` (emitted across the two hierarchical stages). |
| **Mitigation** | Pinning `scikit-learn==1.8.0` in [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L14) eliminates this version skew in the target `DEP-2` Python `3.12` container. |

### 4.2 Optional N=1 Bundle, Host Path Removal & Safe Fallbacks

1. **Removed Host-Specific Fallback (`D:\PRJ_Personal\...`):** [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L83-L84) previously referenced a workstation-local `D:\PRJ_Personal\...` path. That hardcoded path has been removed and replaced by:
   - `N1_LOCAL_BUNDLE_PATH = os.path.join(QEEG_DIR, "models", "hospital_grade_n1_3state_bundle.joblib")`
   - `N1_FALLBACK_BUNDLE_PATH = os.environ.get("QEEG_N1_BUNDLE_PATH", "").strip()`
2. **Missing Optional N=1 Bundle Handling:** `hospital_grade_n1_3state_bundle.joblib` is **not** present in `qeeg_service/models/` (only `stroke_3class_production_model.joblib` exists on disk). In [`_load_n1_bundle_background()`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L313-L350), if neither `N1_LOCAL_BUNDLE_PATH` nor `QEEG_N1_BUNDLE_PATH` exists on disk, the daemon thread returns cleanly without error (`state.n1_model = None`), and `QEEG_DISABLE_N1_BG=1` skips spawning the background loader thread altogether (`L419`).
3. **Production Model & Quantitative DSP Fallback:** In [`initialize_server_state()`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L353-L365), if `MODEL_PATH` is absent or raises an exception on load, `state.bundle` remains `None` and the service falls back deterministically to the built-in quantitative DSP clinical triage pipeline (validated against `case_ischemia_lvo`, `case_ich_hemorrhage`, `case_epilepsy_temporal`, `case_sleep_fatigue_n3`, `case_healthy_alpha`, `case_ads1299_hardware`, and CSV uploads).
4. **Express Backend Circuit-Breaker Fallback:** When the FastAPI qEEG service returns `401`, `403`, `503`, or fails due to network timeout/refusal, [`server/src/modules/qeeg/qeeg.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg.routes.ts#L141-L179) degrades safely to the TypeScript DSP engine (`engineSource: "ts_dsp_fallback"`) without exposing internal upstream errors or crashing.

---

## 5. Four-Bucket Implementation & Verification Classification

| Bucket | Item | Status / Concrete Evidence |
| :--- | :--- | :--- |
| **1. Implemented and verified** | Python `3.12` target selection & manifest creation (`E3-007`) | Created [`qeeg_service/.python-version`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.python-version) (`3.12`), [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt) (`10` pinned packages incl. `scikit-learn==1.8.0`), and [`qeeg_service/requirements-dev.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements-dev.txt) (`2` pinned packages). All lines verified non-malformed with `0` internal blank lines. |
| **1. Implemented and verified** | Host-path removal & `QEEG_N1_BUNDLE_PATH` replacement | Removed `D:\PRJ_Personal\...` fallback from [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L84); replaced with `os.environ.get("QEEG_N1_BUNDLE_PATH", "")`. Missing optional `hospital_grade_n1_3state_bundle.joblib` handled cleanly. |
| **1. Implemented and verified** | `.joblib` compatibility & `pytest` / `py_compile` checks | `stroke_3class_production_model.joblib` (`7,591` B, pickle proto 4) loaded cleanly in `.venv` (`Python 3.15.2`, `scikit-learn 1.9.1`); `22/22` pytest tests passed (`exit code 0`), `py_compile` passed (`exit code 0`). |
| **2. Implemented but not fully verified** | Exact `scikit-learn==1.8.0` clean-load inside Python `3.12` | Local `.venv` runs `Python 3.15.2` + `scikit-learn 1.9.1` and emitted `2x InconsistentVersionWarning` (`RobustScaler`, `LogisticRegression`). Zero-warning load under Python `3.12` + `scikit-learn==1.8.0` is inferred from manifest pinning and awaits `DEP-2` container verification. |
| **3. Not implemented** | Transitive Python `3.12` lockfile (`requirements.lock` / `uv.lock`) & `Dockerfile` | No `Dockerfile`, `pip-compile` lockfile, or `uv.lock` was created in `DEP-1` (`E3-006` belongs to `DEP-2`). |
| **4. Deferred with a concrete reason** | Python `3.12` container `pip install` & `pytest` verification | Deferred to `DEP-2` (`E3-006`) because container packaging (`qeeg_service/Dockerfile`) is explicitly scoped to `DEP-2` and local host `.venv` runs Python `3.15.2`. |
