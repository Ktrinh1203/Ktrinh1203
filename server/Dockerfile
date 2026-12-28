# NOT BUILT OR RUNTIME-TESTED ON WORKSTATION (Docker Engine unavailable)
# Build context: repository root (.) -> docker build -f server/Dockerfile .

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund \
    && npm cache clean --force

FROM deps AS build
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/tsconfig.json server/tsconfig.build.json ./server/
COPY server/prisma ./server/prisma
COPY server/src ./server/src
RUN npx --workspace=server prisma generate \
    && npm run build --workspace=server

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY package.json ./package.json
COPY server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
# Prisma schema and migrations retained for explicit manual migration jobs only (never auto-run on CMD).
COPY server/prisma ./server/prisma
# Matches app.ts WORKSTATION_HTML_PATH (../../qeeg_service/static/index.html relative to server/dist).
COPY qeeg_service/static/index.html ./qeeg_service/static/index.html

RUN mkdir -p /app/server/uploads /app/server/storage/verification_docs /app/server/storage/state \
    && chown -R node:node /app/server/uploads /app/server/storage

WORKDIR /app/server

# HOST=0.0.0.0 is ONLY for isolated internal Docker bridge networking behind a reverse proxy;
# NEVER publish port 4000 directly to the public internet. Phase 5C F-001 state-store guard remains intact.
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
