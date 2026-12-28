# NOT BUILT OR RUNTIME-TESTED ON WORKSTATION (Docker unavailable)
FROM node:22-alpine

ENV NODE_ENV=production \
    NODERED_HOST=127.0.0.1 \
    NODERED_PORT=1880 \
    NODERED_ENABLE_ADMIN=false \
    NODERED_HTTP_TIMEOUT_MS=5000 \
    HOME=/home/nodered

WORKDIR /opt/neurolink-nodered

# Create non-root user and install pinned Node-RED core only (zero contrib nodes)
RUN addgroup -S nodered && adduser -S -G nodered nodered \
    && mkdir -p /opt/neurolink-nodered /data/node_red \
    && npm install --prefix /opt/neurolink-nodered --no-audit --no-fund --omit=dev --save-exact node-red@5.0.12 \
    && npm cache clean --force \
    && chown -R nodered:nodered /opt/neurolink-nodered /data/node_red

# Copy gateway configuration and flows as read-only for the runtime user
COPY --chown=nodered:nodered settings.js /data/node_red/settings.js
COPY --chown=nodered:nodered flows.json /data/node_red/flows.json
RUN chmod 0444 /data/node_red/settings.js /data/node_red/flows.json

USER nodered

# Internal loopback binding by default (do not publish port publicly without TLS/reverse proxy).
# EXPOSE 1880

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const s=(process.env.NODERED_INGEST_SECRET||'').trim();if(!s)process.exit(1);const p=process.env.NODERED_PORT||'1880';fetch('http://127.0.0.1:'+p+'/gateway/status',{headers:{'x-nodered-secret':s}}).then(r=>r.ok?r.json():Promise.reject(r.status)).then(d=>process.exit(d&&d.status==='online'?0:1)).catch(()=>process.exit(1));"

# Required at runtime (no hardcoded secrets):
#   NODERED_INGEST_SECRET, NODERED_CREDENTIAL_SECRET, NEUROLINK_API_URL
CMD ["/opt/neurolink-nodered/node_modules/.bin/node-red", "-u", "/data/node_red", "-s", "/data/node_red/settings.js", "--no-telemetry"]
