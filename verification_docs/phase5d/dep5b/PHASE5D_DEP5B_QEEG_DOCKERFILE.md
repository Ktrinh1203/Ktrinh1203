# Phase 5D-DEP-5B — qEEG Python Service Dockerfile

**Phase:** `5D-DEP-5B` (Containerfile & Ignore-Rule Authoring)  
**Target Artifacts:**
- [`qeeg_service/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L1-L39) — `1419` bytes / `39` lines | SHA-256: `ec7f0f097df996e525493386923aefd5a033aaad04574cd2a13647111a2b6e9e`
- [`qeeg_service/.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.dockerignore#L1-L16) — `145` bytes / `16` lines | SHA-256: `c4e3876e07190460e869402a126a7fc670e8c3f340db175c9f89ca30e35c74c8`
- [`qeeg_service/requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L1-L16) (unchanged) — `663` bytes / `16` lines | SHA-256: `ff65f4612fcc203d5b52b8915e6b9a62c536d3217ab7a55e572c81ec45eafc16`

**Build Context:** `qeeg_service/` (`docker build -f qeeg_service/Dockerfile qeeg_service`)  
**Runtime Execution Status:** `NOT BUILT OR RUNTIME-TESTED ON WORKSTATION` (Docker Engine unavailable)

---

## 1. Build & Runtime Architecture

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
    CTX["qeeg_service/ Context<br/>(qeeg_service/.dockerignore)"] --> BASE["Base: python:3.12-slim-bookworm<br/>apt: libgomp1 + ca-certificates"]
    BASE --> PIP["pip install --no-cache-dir<br/>requirements.txt (sklearn==1.8.0)"]
    PIP --> USER["Create Non-Root User<br/>groupadd/useradd qeeg"]
    CTX -->|"--chown=qeeg:qeeg:<br/>app.py, src/, models/,<br/>results/, sample_data/, static/"| USER
    USER --> RUN["USER qeeg | EXPOSE 8001<br/>uvicorn app:app (no --reload)<br/>HEALTHCHECK /api/health"]
```

---

## 2. Base Image, System Libraries, & Dependency Pinning

- **Base Image & OS Libraries ([`qeeg_service/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L4-L8)):** Uses `python:3.12-slim-bookworm` matching `.python-version` (`3.12`) and installs `libgomp1` (OpenMP shared library required by `scikit-learn` / `scipy` binary wheels on slim Debian) plus `ca-certificates`, then cleans `/var/lib/apt/lists/*`.
- **Python Runtime Flags ([L10-L12](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L10-L12)):** Sets `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUNBUFFERED=1`, and `PIP_NO_CACHE_DIR=1`.
- **Pinned `requirements.txt` Manifest ([`requirements.txt`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/requirements.txt#L7-L16)):**
  - `fastapi==0.115.12`
  - `uvicorn==0.34.0`
  - `pydantic==2.10.6`
  - `python-multipart==0.0.20`
  - `numpy==2.2.4`
  - `pandas==2.2.3`
  - `scipy==1.15.2`
  - `scikit-learn==1.8.0` — pinned explicitly to match `qeeg_service/models/stroke_3class_production_model.joblib` (`7591` bytes), whose pickled estimators (`RobustScaler`, `LogisticRegression`) record `_sklearn_version = 1.8.0` (local `.venv` runs `1.9.1` and emits `InconsistentVersionWarning` when unpickling).
  - `joblib==1.4.2`
  - `reportlab==4.3.1`

---

## 3. Copied Artifacts, Ignore Rules, & Non-Root Runtime

### 3.1 Non-Root Ownership & Runtime Directories
- Line [19](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L19) creates system group/user `qeeg` (`groupadd -r qeeg && useradd -r -g qeeg -d /app qeeg`), and line [33](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L33) switches to `USER qeeg`.
- Lines [21-26](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L21-L26) copy only the runtime surface with `--chown=qeeg:qeeg`:
  - `app.py` -> `./app.py`
  - `src/` -> `./src/` (`__init__.py`, `domain_adaptation_calibrator.py`, `domain_adapted_hierarchical_bundle.py`, `hospital_grade_n1_pipeline.py`, `montage_normalizer.py`)
  - `models/` -> `./models/` (`stroke_3class_production_model.joblib`, `7591` bytes; optional `hospital_grade_n1_3state_bundle.joblib` is absent from repo and configurable via `QEEG_N1_BUNDLE_PATH` or `QEEG_DISABLE_N1_BG=1` per [`app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L82-L84))
  - `results/` -> `./results/` (`hospital_grade_n1_benchmark_results.json`, `96113` bytes)
  - `sample_data/` -> `./sample_data/` (`ads1299_500hz_sample.csv`, `1248210` bytes)
  - `static/` -> `./static/` (`index.html`, `87841` bytes)

### 3.2 `qeeg_service/.dockerignore` Exclusions
[`qeeg_service/.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/.dockerignore#L1-L16) strips `__pycache__`, `**/__pycache__`, `*.pyc`, `**/*.pyc`, `.pytest_cache`, `tests`, `.venv`, `venv`, `.env`, `.env.*`, `*.log`, `*.pem`, `*.key`, `requirements-dev.txt`, `*.md`, and `.python-version`. All 11 required runtime items were verified `exists: true` and `ignored: false` in `dep5b_validation.json`.

### 3.3 Network Binding, Entrypoint, Healthcheck, & Linux Font Fallback
- **Internal Bridge Binding:** `ENV QEEG_BIND_HOST=0.0.0.0 QEEG_PORT=8001` ([`qeeg_service/Dockerfile`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L28-L34)) overrides the `127.0.0.1` fallback in [`app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2747-L2748) solely for internal Docker bridge communication from the Express backend; port `8001` must never be published directly to the public internet.
- **Uvicorn Without `--reload`:** Line [39](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L39) executes `CMD ["sh", "-c", "exec uvicorn app:app --host ${QEEG_BIND_HOST:-0.0.0.0} --port ${QEEG_PORT:-8001} --no-access-log"]` without `--reload` and using `exec` for clean PID 1 signal forwarding.
- **Healthcheck Endpoint:** Lines [36-37](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/Dockerfile#L36-L37) call `http://127.0.0.1:{port}/api/health`, matching the unauthenticated liveness route in [`app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2649-L2652) (`{"status": "ok"}`, avoiding token-protected `/api/qeeg/health` and avoiding internal state disclosure).
- **Linux `Helvetica` Font Fallback Note:** [`app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L68-L77) checks `C:/Windows/Fonts/arial.ttf` and `C:/Windows/Fonts/arialbd.ttf` to register `ArialVN`. On Linux containers, those Windows paths are absent, so ReportLab cleanly falls back to built-in `Helvetica` / `Helvetica-Bold` without crashing; full Vietnamese diacritic rendering in Linux PDF exports remains an open runtime/font-bundling item for staging/production verification.
