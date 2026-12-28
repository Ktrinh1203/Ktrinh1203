import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildWorkstationCsp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { registerDevice } from '../src/modules/devices/devices.service.js';
import {
  evaluateWsUpgradeOrigin,
  extractWsDeviceApiKey,
  handleUpgrade,
} from '../src/modules/devices/hardware.ws.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const NODERED_SETTINGS_PATH = path.resolve(REPO_ROOT, 'node_red/settings.js');
const NODERED_FLOWS_PATH = path.resolve(REPO_ROOT, 'node_red/flows.json');
const require = createRequire(import.meta.url);

function withTempEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, process.env[k]);
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of prev.entries()) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

async function withTempEnvAsync<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, process.env[k]);
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of prev.entries()) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

function loadNodeRedSettings(overrides: Record<string, string | undefined>) {
  return withTempEnv(overrides, () => {
    delete require.cache[NODERED_SETTINGS_PATH];
    return require(NODERED_SETTINGS_PATH) as Record<string, unknown>;
  });
}

function createMockIncomingMessage(
  headers: http.IncomingHttpHeaders,
  url = '/ws/hardware',
): http.IncomingMessage {
  return {
    url,
    headers,
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as http.IncomingMessage;
}

function createMockUpgradeSocket() {
  const chunks: string[] = [];
  let destroyed = false;
  const socket = {
    writable: true,
    destroyed: false,
    write(chunk: string | Buffer) {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    },
    destroy() {
      destroyed = true;
      socket.destroyed = true;
    },
  };
  return {
    socket: socket as unknown as Duplex,
    getOutput: () => chunks.join(''),
    isDestroyed: () => destroyed,
  };
}

function runNodeRedMiddleware(
  middleware: unknown,
  headers: Record<string, string>,
) {
  const fn = Array.isArray(middleware) ? middleware[0] : middleware;
  if (typeof fn !== 'function') {
    throw new Error('Expected httpNodeMiddleware to be a function or middleware array');
  }

  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    normalizedHeaders[k.toLowerCase()] = v;
  }

  const req = {
    headers: normalizedHeaders,
    header(name: string) {
      return normalizedHeaders[name.toLowerCase()];
    },
    get(name: string) {
      return normalizedHeaders[name.toLowerCase()];
    },
  };

  let statusCode = 200;
  let body: unknown = null;
  let ended = false;
  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      ended = true;
      return this;
    },
    send(payload: unknown) {
      body = payload;
      ended = true;
      return this;
    },
    end(payload?: unknown) {
      if (payload !== undefined) body = payload;
      ended = true;
      return this;
    },
    setHeader() {},
  };

  const next = vi.fn();
  (fn as (r: typeof req, s: typeof res, n: typeof next) => void)(req, res, next);
  return { statusCode, body, ended, next };
}

function runFlowFunctionNode(
  nodeId: string,
  msg: Record<string, unknown>,
  globalMap: Record<string, unknown> = {},
  flowMap: Record<string, unknown> = {},
) {
  const flows = JSON.parse(readFileSync(NODERED_FLOWS_PATH, 'utf8')) as Array<{
    id: string;
    type: string;
    func?: string;
  }>;
  const target = flows.find((n) => n.id === nodeId && n.type === 'function');
  if (!target?.func) {
    throw new Error(`Node-RED function node "${nodeId}" not found in flows.json`);
  }

  const sandbox = {
    Buffer,
    Date,
    Math,
    Number,
    String,
    Object,
    Array,
    JSON,
    global: {
      get: (k: string) => globalMap[k],
      set: (k: string, v: unknown) => {
        globalMap[k] = v;
      },
    },
    flow: {
      get: (k: string) => flowMap[k],
      set: (k: string, v: unknown) => {
        flowMap[k] = v;
      },
    },
    node: {
      warn: vi.fn(),
      error: vi.fn(),
      log: vi.fn(),
    },
  };

  const script = new vm.Script(`(function(msg) {\n${target.func}\n})`);
  const fn = script.runInContext(vm.createContext(sandbox)) as (
    m: Record<string, unknown>,
  ) => unknown;
  return fn(msg);
}

function getHeaderCaseInsensitive(
  headers: RequestInit['headers'],
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  if (headers instanceof Headers) {
    return headers.get(target) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === target);
    return found?.[1];
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === 'string') {
      return v;
    }
  }
  return undefined;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('DEP-1 No-PG Security Unit Suite', () => {
  describe('1. E3-003 Node-RED settings.js hardening', () => {
    it('binds uiHost to 127.0.0.1 and disables httpAdminRoot without admin credentials', () => {
      const settings = loadNodeRedSettings({
        NODE_ENV: 'development',
        NODERED_HOST: undefined,
        NODERED_ENABLE_ADMIN: undefined,
        NODERED_ADMIN_USER: undefined,
        NODERED_ADMIN_PASS_HASH: undefined,
      });

      expect(settings.uiHost).toBe('127.0.0.1');
      expect(settings.httpAdminRoot).toBe(false);
    });

    it('enforces x-nodered-secret in httpNodeMiddleware (503 unset, 401 wrong/missing, next on valid)', () => {
      const settingsUnset = loadNodeRedSettings({
        NODE_ENV: 'development',
        NODERED_INGEST_SECRET: '',
      });
      withTempEnv({ NODERED_INGEST_SECRET: '' }, () => {
        const resUnset = runNodeRedMiddleware(settingsUnset.httpNodeMiddleware, {});
        expect(resUnset.statusCode).toBe(503);
        expect(resUnset.next).not.toHaveBeenCalled();
      });

      const validSecret = 'strong-test-nodered-ingest-secret';
      const settingsSet = loadNodeRedSettings({
        NODE_ENV: 'development',
        NODERED_INGEST_SECRET: validSecret,
      });

      withTempEnv({ NODERED_INGEST_SECRET: validSecret }, () => {
        const resMissing = runNodeRedMiddleware(settingsSet.httpNodeMiddleware, {});
        expect(resMissing.statusCode).toBe(401);
        expect(resMissing.next).not.toHaveBeenCalled();

        const resWrong = runNodeRedMiddleware(settingsSet.httpNodeMiddleware, {
          'x-nodered-secret': 'wrong-secret',
        });
        expect(resWrong.statusCode).toBe(401);
        expect(resWrong.next).not.toHaveBeenCalled();

        const resOk = runNodeRedMiddleware(settingsSet.httpNodeMiddleware, {
          'x-nodered-secret': validSecret,
        });
        expect(resOk.next).toHaveBeenCalledTimes(1);
      });
    });

    it('throws in production when NODERED_ENABLE_ADMIN=true without admin credentials', () => {
      expect(() =>
        loadNodeRedSettings({
          NODE_ENV: 'production',
          NODERED_CREDENTIAL_SECRET: 'prod-cred-secret-at-least-32-chars',
          NODERED_INGEST_SECRET: 'prod-ingest-secret-at-least-32-chars',
          NODERED_ENABLE_ADMIN: 'true',
          NODERED_ADMIN_USER: '',
          NODERED_ADMIN_PASS_HASH: '',
        }),
      ).toThrow();
    });
  });

  describe('2. E3-003 Node-RED flows.json secret & auth enforcement', () => {
    it('contains zero hardcoded fallback secrets in flows.json', () => {
      const raw = readFileSync(NODERED_FLOWS_PATH, 'utf8');
      expect(raw).not.toContain('neurolink-nodered-dev-secret');
      expect(raw).not.toContain('neurolink-nodered-dev-cred-secret');
    });

    it('fn-build-cmd rejects missing/wrong secret on HTTP output ONLY (null on WS output) and allows valid secret', () => {
      const makeCmdMsg = (secretHeader?: string) => {
        const headers: Record<string, string> = {};
        if (secretHeader !== undefined) headers['x-nodered-secret'] = secretHeader;
        return {
          payload: { command: 'STATUS', deviceCode: 'NL-HOLTER-01' },
          req: {
            headers,
            get: (name: string) => headers[name.toLowerCase()],
            header: (name: string) => headers[name.toLowerCase()],
          },
        };
      };

      const resUnconfigured = runFlowFunctionNode('fn-build-cmd', makeCmdMsg('any'), {
        ingestSecret: '',
      }) as [unknown, { statusCode?: number }];
      expect(resUnconfigured[0]).toBeNull();
      expect(resUnconfigured[1].statusCode).toBe(503);

      const resMissing = runFlowFunctionNode('fn-build-cmd', makeCmdMsg(), {
        ingestSecret: 'flow-secret-12345',
      }) as [unknown, { statusCode?: number }];
      expect(resMissing[0]).toBeNull();
      expect(resMissing[1].statusCode).toBe(401);

      const resWrong = runFlowFunctionNode('fn-build-cmd', makeCmdMsg('bad-secret'), {
        ingestSecret: 'flow-secret-12345',
      }) as [unknown, { statusCode?: number }];
      expect(resWrong[0]).toBeNull();
      expect(resWrong[1].statusCode).toBe(401);

      const wsSession = { id: 'ws-sess-dep1-1' };
      const resValid = runFlowFunctionNode('fn-build-cmd', makeCmdMsg('flow-secret-12345'), {
        ingestSecret: 'flow-secret-12345',
        gwSessionByDevice: { 'NL-HOLTER-01': 'ws-sess-dep1-1' },
        gwSessionsById: {
          'ws-sess-dep1-1': {
            sessionId: 'ws-sess-dep1-1',
            _session: wsSession,
            deviceCode: 'NL-HOLTER-01',
            authenticated: true,
            sessionSeq: 1,
            lastSeenAt: Date.now(),
          },
        },
      }) as [
        { payload: string; _session: unknown },
        {
          statusCode?: number;
          payload: { ok?: boolean; commandId?: string; deviceCode?: string; command?: string };
        },
      ];
      expect(resValid[0]._session).toEqual(wsSession);
      const envelope = JSON.parse(resValid[0].payload) as {
        type: string;
        commandId: string;
        deviceCode: string;
        command: string;
      };
      expect(envelope).toMatchObject({
        type: 'cmd',
        deviceCode: 'NL-HOLTER-01',
        command: 'STATUS',
      });
      expect(typeof envelope.commandId).toBe('string');
      expect(envelope.commandId.length).toBeGreaterThan(0);
      expect(resValid[1].statusCode).toBe(200);
      expect(resValid[1].payload.ok).toBe(true);
      expect(resValid[1].payload.commandId).toBe(envelope.commandId);
    });

    it('fn-gateway-status rejects missing/wrong secret (401/503) and returns online on valid secret', () => {
      const makeStatusMsg = (secretHeader?: string) => {
        const headers: Record<string, string> = {};
        if (secretHeader !== undefined) headers['x-nodered-secret'] = secretHeader;
        return {
          req: {
            headers,
            get: (name: string) => headers[name.toLowerCase()],
            header: (name: string) => headers[name.toLowerCase()],
          },
        };
      };

      const resUnset = runFlowFunctionNode('fn-gateway-status', makeStatusMsg('abc'), {
        ingestSecret: '',
      }) as { statusCode?: number };
      expect(resUnset.statusCode).toBe(503);

      const resMissing = runFlowFunctionNode('fn-gateway-status', makeStatusMsg(), {
        ingestSecret: 'status-secret-123',
      }) as { statusCode?: number };
      expect(resMissing.statusCode).toBe(401);

      const resWrong = runFlowFunctionNode('fn-gateway-status', makeStatusMsg('wrong'), {
        ingestSecret: 'status-secret-123',
      }) as { statusCode?: number };
      expect(resWrong.statusCode).toBe(401);

      const resOk = runFlowFunctionNode('fn-gateway-status', makeStatusMsg('status-secret-123'), {
        ingestSecret: 'status-secret-123',
      }) as { statusCode?: number; payload: { status?: string } };
      expect(resOk.statusCode).toBe(200);
      expect(resOk.payload.status).toBe('online');
    });
  });

  describe('3. E3-013 /ws/hardware Origin validation & Header-based device auth', () => {
    it('rejects unauthorized or malformed Origin with 403 WS_ORIGIN_FORBIDDEN', () => {
      const evilReq = createMockIncomingMessage({
        origin: 'https://evil-attacker.example',
        host: 'api.neurolink.local',
      });
      expect(evaluateWsUpgradeOrigin(evilReq)).toEqual({
        allowed: false,
        status: 403,
        reason: 'Forbidden',
        code: 'WS_ORIGIN_FORBIDDEN',
      });

      const multiOriginReq = createMockIncomingMessage({
        origin: ['http://localhost:5173', 'https://evil.example'] as unknown as string,
      });
      expect(evaluateWsUpgradeOrigin(multiOriginReq)).toEqual({
        allowed: false,
        status: 403,
        reason: 'Forbidden',
        code: 'WS_ORIGIN_FORBIDDEN',
      });
    });

    it('rejects missing Origin when WS_REQUIRE_ORIGIN=true or Cookie/Sec-Fetch-Site is present', () => {
      withTempEnv({ WS_REQUIRE_ORIGIN: 'true' }, () => {
        const req = createMockIncomingMessage({ 'x-device-key': 'nldev_abc123' });
        expect(evaluateWsUpgradeOrigin(req)).toEqual({
          allowed: false,
          status: 403,
          reason: 'Forbidden',
          code: 'WS_ORIGIN_REQUIRED',
        });
      });

      withTempEnv({ WS_REQUIRE_ORIGIN: 'false' }, () => {
        const cookieSpoof = createMockIncomingMessage({ cookie: 'sid=abc' });
        expect(evaluateWsUpgradeOrigin(cookieSpoof)).toEqual({
          allowed: false,
          status: 403,
          reason: 'Forbidden',
          code: 'WS_ORIGIN_REQUIRED',
        });

        const fetchSiteSpoof = createMockIncomingMessage({ 'sec-fetch-site': 'cross-site' });
        expect(evaluateWsUpgradeOrigin(fetchSiteSpoof)).toEqual({
          allowed: false,
          status: 403,
          reason: 'Forbidden',
          code: 'WS_ORIGIN_REQUIRED',
        });
      });
    });

    it('accepts allowed Origin and authenticated non-browser device without Origin', () => {
      const allowedOriginReq = createMockIncomingMessage({ origin: 'http://localhost:5173' });
      expect(evaluateWsUpgradeOrigin(allowedOriginReq)).toEqual({ allowed: true });

      withTempEnv({ WS_REQUIRE_ORIGIN: 'false' }, () => {
        const espReq = createMockIncomingMessage({ 'x-device-key': 'nldev_hardware_secret' });
        expect(evaluateWsUpgradeOrigin(espReq)).toEqual({ allowed: true });

        const bearerReq = createMockIncomingMessage({
          authorization: 'Bearer nldev_hardware_secret',
        });
        expect(evaluateWsUpgradeOrigin(bearerReq)).toEqual({ allowed: true });
      });
    });

    it('in production requires Origin unless x-device-key or Bearer auth header is present', async () => {
      await withTempEnvAsync(
        {
          NODE_ENV: 'production',
          WS_REQUIRE_ORIGIN: 'false',
          CORS_ORIGINS: 'https://app.neurolink.vn',
          LEDGER_HMAC_SECRET: 'prod-ledger-hmac-secret-32-chars!!',
          PAYMENT_WEBHOOK_SECRET: 'prod-webhook-hmac-secret-32-chars!',
          NODERED_INGEST_SECRET: 'prod-nodered-ingest-secret-32-chr',
          QEEG_INTERNAL_TOKEN: 'prod-qeeg-internal-token-32-chars!',
        },
        async () => {
          vi.resetModules();
          const prodWs = await import('../src/modules/devices/hardware.ws.js');

          const unauthNoOrigin = createMockIncomingMessage({});
          expect(prodWs.evaluateWsUpgradeOrigin(unauthNoOrigin)).toEqual({
            allowed: false,
            status: 403,
            reason: 'Forbidden',
            code: 'WS_ORIGIN_REQUIRED',
          });

          const authNoOrigin = createMockIncomingMessage({
            'x-device-key': 'nldev_prod_key',
          });
          expect(prodWs.evaluateWsUpgradeOrigin(authNoOrigin)).toEqual({ allowed: true });

          const bearerNoOrigin = createMockIncomingMessage({
            authorization: 'bearer nldev_prod_key',
          });
          expect(prodWs.evaluateWsUpgradeOrigin(bearerNoOrigin)).toEqual({ allowed: true });
        },
      );
    });

    it('extractWsDeviceApiKey rejects ?key= & ?apiKey= (401 QUERY_KEY_AUTH_DISABLED) and accepts headers', () => {
      const urlKey = new URL('http://localhost/ws/hardware?deviceCode=NL-01&key=secret');
      expect(
        extractWsDeviceApiKey(createMockIncomingMessage({ 'x-device-key': 'header-key' }, urlKey.pathname + urlKey.search), urlKey),
      ).toEqual({
        ok: false,
        status: 401,
        reason: 'Unauthorized',
        code: 'QUERY_KEY_AUTH_DISABLED',
      });

      const urlApiKey = new URL('http://localhost/ws/hardware?apiKey=secret');
      expect(extractWsDeviceApiKey(createMockIncomingMessage({}, urlApiKey.pathname + urlApiKey.search), urlApiKey)).toEqual({
        ok: false,
        status: 401,
        reason: 'Unauthorized',
        code: 'QUERY_KEY_AUTH_DISABLED',
      });

      const cleanUrl = new URL('http://localhost/ws/hardware?deviceCode=NL-01');
      expect(
        extractWsDeviceApiKey(createMockIncomingMessage({ 'x-device-key': '  nldev_header_key  ' }), cleanUrl),
      ).toEqual({ ok: true, apiKey: 'nldev_header_key' });

      expect(
        extractWsDeviceApiKey(
          createMockIncomingMessage({ authorization: 'bearer nldev_bearer_token' }),
          cleanUrl,
        ),
      ).toEqual({ ok: true, apiKey: 'nldev_bearer_token' });

      expect(extractWsDeviceApiKey(createMockIncomingMessage({}), cleanUrl)).toEqual({
        ok: true,
        apiKey: null,
      });
    });

    it('handleUpgrade writes exact HTTP 403/401 JSON responses and destroys socket before DB lookup', async () => {
      const badOriginSock = createMockUpgradeSocket();
      await handleUpgrade(
        createMockIncomingMessage({
          upgrade: 'websocket',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          origin: 'https://evil.example',
        }),
        badOriginSock.socket,
        Buffer.alloc(0),
      );
      expect(badOriginSock.isDestroyed()).toBe(true);
      expect(badOriginSock.getOutput()).toContain('HTTP/1.1 403 Forbidden');
      expect(badOriginSock.getOutput()).toContain('{"error":"WS_ORIGIN_FORBIDDEN"}');

      const queryKeySock = createMockUpgradeSocket();
      await handleUpgrade(
        createMockIncomingMessage(
          {
            upgrade: 'websocket',
            'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
            'x-device-key': 'nldev_key',
          },
          '/ws/hardware?deviceCode=NL-01&key=leaked',
        ),
        queryKeySock.socket,
        Buffer.alloc(0),
      );
      expect(queryKeySock.isDestroyed()).toBe(true);
      expect(queryKeySock.getOutput()).toContain('HTTP/1.1 401 Unauthorized');
      expect(queryKeySock.getOutput()).toContain('{"error":"QUERY_KEY_AUTH_DISABLED"}');
    });
  });

  describe('4. E3-013 Workstation CSP hardening', () => {
    it('removes unsafe-eval, script-src-attr, tailwind/unpkg CDNs and locks connect-src in production', () => {
      const prodCsp = buildWorkstationCsp(true);
      const devCsp = buildWorkstationCsp(false);

      for (const csp of [prodCsp, devCsp]) {
        expect(csp).not.toContain("'unsafe-eval'");
        expect(csp).not.toContain('script-src-attr');
        expect(csp).not.toContain('cdn.tailwindcss.com');
        expect(csp).not.toContain('unpkg.com');
        expect(csp).toContain('https://cdnjs.cloudflare.com');
        expect(csp).toContain('https://fonts.googleapis.com');
        expect(csp).toContain('https://fonts.gstatic.com');
      }

      expect(prodCsp).not.toContain('localhost:*');
      expect(prodCsp).not.toContain('127.0.0.1:*');
      expect(prodCsp).toContain("connect-src 'self'");
      expect(devCsp).toContain('http://127.0.0.1:*');
      expect(devCsp).toContain('http://localhost:*');
    });
  });

  describe('5. E3-013 wifiSetCommand secret hygiene', () => {
    it('does not include key= or raw apiKey in wifiSetCommand URL', async () => {
      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(null);
      const now = new Date();
      vi.spyOn(prisma.hardwareDevice, 'create').mockImplementation(
        ((args: Parameters<typeof prisma.hardwareDevice.create>[0]) =>
          Promise.resolve({
            id: 'dev-unit-1',
            ownerId: String(args.data.ownerId ?? 'user-unit-1'),
            deviceCode: args.data.deviceCode,
            name: args.data.name,
            model: args.data.model ?? 'ESP32-ADS1299',
            firmwareVersion: args.data.firmwareVersion ?? '3.0.0',
            montage: args.data.montage ?? 'neurolink6',
            sampleRateSps: args.data.sampleRateSps ?? 500,
            pgaGain: args.data.pgaGain ?? 24,
            apiKeyHash: args.data.apiKeyHash,
            apiKeyPrefix: args.data.apiKeyPrefix,
            status: 'OFFLINE',
            connectionSource: 'NONE',
            ipAddress: null,
            lastSeenAt: null,
            lastBatteryMv: null,
            lastBatteryPct: null,
            lastAiState: null,
            lastAiRfProb: null,
            lastAiBsi: null,
            lastAiDar: null,
            lastLeadOffMask: null,
            sdRecording: false,
            createdAt: now,
            updatedAt: now,
          })) as unknown as typeof prisma.hardwareDevice.create,
      );

      const created = await registerDevice('user-unit-1', {
        deviceCode: 'NL-TEST-99',
        name: 'Holter Unit Test',
        model: 'ESP32-ADS1299',
        firmwareVersion: '3.0.0',
        montage: 'neurolink6',
        sampleRateSps: 500,
        pgaGain: 24,
      });

      expect(created.wifiSetCommand).toContain('|/ws/hardware|NL-TEST-99|<DEVICE_KEY_FROM_ABOVE>');
      expect(created.wifiSetCommand).not.toContain('?deviceCode=');
      expect(created.wifiSetCommand).not.toContain('key=');
      expect(created.wifiSetCommand).not.toContain('apiKey=');
      expect(created.wifiSetCommand).not.toContain(created.apiKey);
      expect(created.wsAuthHeader).toBe('x-device-key');
    });
  });

  describe('6. E3-002 env.ts prod guard & Express qeeg.routes.ts proxy', () => {
    it('fails closed in production when QEEG_INTERNAL_TOKEN is missing or too short', async () => {
      const baseProdEnv = {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://unused_unit_only@127.0.0.1:5432/unused_dep1_unit',
        LEDGER_HMAC_SECRET: 'prod-ledger-hmac-secret-32-chars!!',
        PAYMENT_WEBHOOK_SECRET: 'prod-webhook-hmac-secret-32-chars!',
        NODERED_INGEST_SECRET: 'prod-nodered-ingest-secret-32-chr',
      };

      await withTempEnvAsync({ ...baseProdEnv, QEEG_INTERNAL_TOKEN: '' }, async () => {
        vi.resetModules();
        await expect(import('../src/config/env.js')).rejects.toThrow(/QEEG_INTERNAL_TOKEN/i);
      });

      await withTempEnvAsync({ ...baseProdEnv, QEEG_INTERNAL_TOKEN: 'short-tok' }, async () => {
        vi.resetModules();
        await expect(import('../src/config/env.js')).rejects.toThrow(/QEEG_INTERNAL_TOKEN/i);
      });

      await withTempEnvAsync(
        {
          ...baseProdEnv,
          QEEG_INTERNAL_TOKEN: 'prod-qeeg-internal-token-32-bytes-long!',
        },
        async () => {
          vi.resetModules();
          const mod = await import('../src/config/env.js');
          expect((mod.env as { QEEG_INTERNAL_TOKEN?: string }).QEEG_INTERNAL_TOKEN).toBe(
            'prod-qeeg-internal-token-32-bytes-long!',
          );
        },
      );
    });

    it('forwards x-qeeg-internal-token to Python qEEG service, fails closed on 401, and falls back on 503/network error when enabled', async () => {
      const testToken = 'unit-test-qeeg-internal-token-123456';
      await withTempEnvAsync(
        { QEEG_INTERNAL_TOKEN: testToken, QEEG_ALLOW_TS_FALLBACK: 'true' },
        async () => {
          vi.resetModules();
          const { createApp: createAppWithToken } = await import('../src/app.js');
          const { env: envWithToken } = await import('../src/config/env.js');
          const app = createAppWithToken();

          // 1) Healthy upstream verifies x-qeeg-internal-token header is sent
          const fetchOk = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ status: 'ok', categories: ['VASCULAR_STROKE'] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
          vi.stubGlobal('fetch', fetchOk);

          const healthRes = await request(app).get('/api/qeeg/health').expect(200);
          expect(healthRes.body.engineSource).toBe('python_qeeg_service');
          expect(fetchOk).toHaveBeenCalledTimes(1);
          const okInit = fetchOk.mock.calls[0]?.[1] as RequestInit | undefined;
          expect(getHeaderCaseInsensitive(okInit?.headers, 'x-qeeg-internal-token')).toBe(testToken);

          // 2) Upstream 401 -> fail closed with 502 ERROR (never falls back to ts_dsp_fallback on auth error)
          const fetch401 = vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 }));
          vi.stubGlobal('fetch', fetch401);
          const authErr401 = await request(app)
            .post('/api/qeeg/analyze-case')
            .set('x-nodered-secret', envWithToken.NODERED_INGEST_SECRET)
            .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
            .expect(502);
          expect(authErr401.body).toMatchObject({
            error: 'QEEG_UPSTREAM_AUTH_FAILED',
            provenance: 'ERROR',
            degraded: true,
            engineSource: 'none',
          });
          expect(
            getHeaderCaseInsensitive(
              (fetch401.mock.calls[0]?.[1] as RequestInit | undefined)?.headers,
              'x-qeeg-internal-token',
            ),
          ).toBe(testToken);

          // 3) Upstream 503 -> safe TS DSP fallback (when QEEG_ALLOW_TS_FALLBACK=true)
          const fetch503 = vi.fn().mockResolvedValue(new Response('Unavailable', { status: 503 }));
          vi.stubGlobal('fetch', fetch503);
          const fallback503 = await request(app)
            .post('/api/qeeg/analyze-case')
            .set('x-nodered-secret', envWithToken.NODERED_INGEST_SECRET)
            .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
            .expect(200);
          expect(fallback503.body.engineSource).toBe('ts_dsp_fallback');

          // 4) Upstream network failure -> safe TS DSP fallback (when QEEG_ALLOW_TS_FALLBACK=true)
          const fetchNetErr = vi.fn().mockRejectedValue(new Error('fetch failed: ECONNREFUSED'));
          vi.stubGlobal('fetch', fetchNetErr);
          const fallbackNet = await request(app)
            .post('/api/qeeg/analyze-case')
            .set('x-nodered-secret', envWithToken.NODERED_INGEST_SECRET)
            .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
            .expect(200);
          expect(fallbackNet.body.engineSource).toBe('ts_dsp_fallback');
        },
      );
    });
  });
});
