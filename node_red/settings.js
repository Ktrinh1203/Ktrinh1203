/**
 * NeuroLink IoT Visual Gateway — Node-RED v5 Configuration
 *
 * Launched automatically by `start_unified_server.py` (`-u node_red -s node_red/settings.js`)
 * or standalone via:
 *   node-red -u node_red -s node_red/settings.js --no-telemetry
 */

'use strict';

const crypto = require('node:crypto');

const isProd = process.env.NODE_ENV === 'production';
const credentialSecret = (process.env.NODERED_CREDENTIAL_SECRET || '').trim();
const ingestSecret = (process.env.NODERED_INGEST_SECRET || '').trim();
const adminUser = (process.env.NODERED_ADMIN_USER || '').trim();
const adminPassHash = (process.env.NODERED_ADMIN_PASS_HASH || '').trim();
const enableAdminInProd = process.env.NODERED_ENABLE_ADMIN === 'true';

if (isProd) {
  const missingSecrets = [];
  if (!credentialSecret) {
    missingSecrets.push('NODERED_CREDENTIAL_SECRET');
  }
  if (!ingestSecret) {
    missingSecrets.push('NODERED_INGEST_SECRET');
  }
  if (missingSecrets.length > 0) {
    throw new Error(
      `Missing required production Node-RED environment variable(s): ${missingSecrets.join(', ')}.`,
    );
  }
  if (enableAdminInProd && (!adminUser || !adminPassHash)) {
    throw new Error(
      'NODERED_ADMIN_USER and NODERED_ADMIN_PASS_HASH are required when NODERED_ENABLE_ADMIN=true in production.',
    );
  }
}

const adminEnabled = isProd ? enableAdminInProd : Boolean(adminUser && adminPassHash);
const parsedPort = Number.parseInt(process.env.NODERED_PORT || '1880', 10);

function sendJson(res, statusCode, body) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(body);
  }
  res.statusCode = statusCode;
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'application/json');
  }
  res.end(JSON.stringify(body));
  return res;
}

function clampInt(rawValue, fallback, min, max) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return fallback;
  }
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(Math.round(parsed), min), max);
}

const apiBaseUrl = (
  process.env.NEUROLINK_API_URL || 'http://127.0.0.1:4000'
).replace(/\/+$/, '');
const qeegBaseUrl = (
  process.env.NEUROLINK_QEEG_URL ||
  process.env.NEUROLINK_API_URL ||
  'http://127.0.0.1:4000'
).replace(/\/+$/, '');
const heartbeatTtlMs = clampInt(process.env.NODERED_HEARTBEAT_TTL_MS, 30000, 3000, 300000);
const ttlSweepMs = clampInt(process.env.NODERED_TTL_SWEEP_MS, 5000, 500, 60000);
const commandTimeoutMs = clampInt(process.env.NODERED_COMMAND_TIMEOUT_MS, 5000, 500, 60000);
const deviceAuthRequired = isProd ? true : process.env.NODERED_DEVICE_AUTH_REQUIRED !== 'false';
const deviceCodeRegex = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;
const deviceCodePattern = deviceCodeRegex.source;
const gatewayBootId = crypto.randomUUID();

module.exports = {
  // Bind loopback by default (never expose 0.0.0.0 unless explicitly configured)
  uiHost: (process.env.NODERED_HOST || '').trim() || '127.0.0.1',

  // HTTP/WebSocket server port (default 1880)
  uiPort: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 1880,

  // Bounded HTTP request timeout (ms) for all core http request nodes
  httpRequestTimeout: Math.min(Math.max(Number(process.env.NODERED_HTTP_TIMEOUT_MS || 5000) || 5000, 500), 30000),

  // Deny-by-default editor/admin access: disabled unless explicit credentials are configured (and opted in for prod)
  httpAdminRoot: adminEnabled ? (process.env.NODERED_ADMIN_ROOT || '').trim() || '/' : false,
  ...(adminEnabled
    ? {
        adminAuth: {
          type: 'credentials',
          users: [
            {
              username: adminUser,
              password: adminPassHash,
              permissions: '*',
            },
          ],
          default: null,
        },
      }
    : {}),

  // Flow file & user directory (self-contained inside node_red/)
  userDir: __dirname,
  flowFile: 'flows.json',
  flowFilePretty: true,

  // Credential encryption key from environment only (never hardcoded)
  credentialSecret: credentialSecret || false,

  // Allow local Express / Vite / diagnostic tooling to invoke HTTP gateway endpoints
  httpNodeCors: {
    origin: isProd ? process.env.NODERED_CORS_ORIGIN || false : '*',
    methods: 'GET,PUT,POST,DELETE,OPTIONS',
  },

  // Deny-by-default authentication for all HTTP-in gateway endpoints
  httpNodeMiddleware(req, res, next) {
    const expectedSecret = (process.env.NODERED_INGEST_SECRET || '').trim();
    if (!expectedSecret) {
      return sendJson(res, 503, { error: 'NODERED_INGEST_SECRET_UNCONFIGURED' });
    }

    const providedSecret = req && req.headers ? req.headers['x-nodered-secret'] : undefined;
    if (typeof providedSecret !== 'string') {
      return sendJson(res, 401, { error: 'UNAUTHORIZED_NODERED_REQUEST' });
    }

    const providedBuf = Buffer.from(providedSecret, 'utf8');
    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return sendJson(res, 401, { error: 'UNAUTHORIZED_NODERED_REQUEST' });
    }

    return next();
  },

  // Clean NeuroLink branding in Node-RED v5 editor
  editorTheme: {
    page: {
      title: 'NeuroLink IoT · Node-RED',
    },
    header: {
      title: 'NeuroLink IoT Gateway',
    },
    projects: {
      enabled: false,
    },
    tours: false,
  },

  // Disable anonymous telemetry prompt & update nags in Node-RED v5
  telemetry: {
    enabled: false,
    updateNotification: false,
  },

  // In-memory context storage for rolling epoch buffers and alert debounce maps
  contextStorage: {
    default: {
      module: 'memory',
    },
  },

  // Shared configuration accessible inside Function nodes via global.get(...)
  functionGlobalContext: {
    neurolinkApiUrl: apiBaseUrl,
    apiBaseUrl,
    qeegBaseUrl,
    ingestSecret,
    heartbeatTtlMs,
    ttlSweepMs,
    commandTimeoutMs,
    deviceAuthRequired,
    deviceCodeRegex,
    deviceCodePattern,
    gatewayBootId,
  },

  // Concise console logging suited for unified launcher `[node-red]` stream
  logging: {
    console: {
      level: process.env.NODERED_LOG_LEVEL || 'info',
      metrics: false,
      audit: false,
    },
  },
};
