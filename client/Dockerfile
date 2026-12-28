# NOT BUILT OR RUNTIME-TESTED ON WORKSTATION (Docker Engine unavailable)
# Build context: repository root (.) -> docker build -f client/Dockerfile .

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --no-audit --no-fund

COPY client/ ./client/
COPY shared/ ./shared/

ARG VITE_BASE_PATH=/
ARG VITE_API_BASE_URL=/api

# Explicitly force VITE_STATIC_HOST empty so static-host demo mode is never accidentally enabled.
ENV VITE_STATIC_HOST="" \
    VITE_BASE_PATH=${VITE_BASE_PATH} \
    VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build --workspace=client

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY client/nginx.default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html

USER 101
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
