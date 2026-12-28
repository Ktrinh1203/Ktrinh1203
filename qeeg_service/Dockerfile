# NOT BUILT OR RUNTIME-TESTED ON WORKSTATION (Docker Engine unavailable)
# Build context: qeeg_service/ -> docker build -f qeeg_service/Dockerfile qeeg_service

FROM python:3.12-slim-bookworm AS m62_build
RUN apt-get update && apt-get install -y --no-install-recommends g++
WORKDIR /build
COPY src/m62b/native/ ./
RUN g++ -shared -fPIC -O2 -std=c++17 host.cpp -o native_features.so

FROM python:3.12-slim-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir torch==2.5.1 --index-url https://download.pytorch.org/whl/cpu\
    && pip install --no-cache-dir -r requirements.txt

RUN groupadd -r qeeg && useradd -r -g qeeg -d /app qeeg

COPY --chown=qeeg:qeeg app.py ./app.py
COPY --chown=qeeg:qeeg src/ ./src/
COPY --from=m62_build /build/native_features.so ./src/m62b/native/native_features.so
COPY --chown=qeeg:qeeg models/ ./models/
COPY --chown=qeeg:qeeg results/ ./results/
COPY --chown=qeeg:qeeg sample_data/ ./sample_data/
COPY --chown=qeeg:qeeg static/ ./static/

# QEEG_BIND_HOST=0.0.0.0 is ONLY for isolated internal Docker bridge networking;
# NEVER expose port 8001 directly to the public internet (internal Express -> qEEG only).
ENV QEEG_BIND_HOST=0.0.0.0 \
    QEEG_PORT=8001

USER qeeg
EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os, urllib.request; port = os.environ.get('QEEG_PORT', '8001'); urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=3)"

CMD ["sh", "-c", "exec uvicorn app:app --host ${QEEG_BIND_HOST:-0.0.0.0} --port ${QEEG_PORT:-8001} --no-access-log"]
