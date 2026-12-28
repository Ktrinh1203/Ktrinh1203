import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type { DeviceAlert, HardwareDevice } from '@prisma/client';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { sha256 } from '../src/lib/crypto.js';
import { prisma } from '../src/lib/prisma.js';
import {
  CommandTracker,
  commandTracker,
  isIdempotentCommand,
  isValidDeviceCode,
  SessionEpochGuard,
} from '../src/modules/devices/device-protocol.js';
import {
  getDeviceCommandStatus,
  handleIngestCommandAck,
  handleIngestHeartbeat,
  ingestAlert,
  ingestEpoch,
  ingestSamples,
  ingestTelemetry,
  sendDeviceCommand,
  verifyGatewayDeviceAuth,
} from '../src/modules/devices/devices.service.js';
import {
  closeAllHardwareWsConnections,
  getActiveWsSession,
  handleUpgrade,
  isDeviceWsConnected,
  runWsTtlSweep,
} from '../src/modules/devices/hardware.ws.js';
import { realtimeBus } from '../src/modules/realtime/realtime.bus.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const NODERED_FLOWS_PATH = path.resolve(REPO_ROOT, 'node_red/flows.json');
const NODERED_SETTINGS_PATH = path.resolve(REPO_ROOT, 'node_red/settings.js');

const TEST_NODERED_SECRET = env.NODERED_INGEST_SECRET;
const KEY_A = 'dep2c-synthetic-key-a-123456';
const KEY_B = 'dep2c-synthetic-key-b-123456';

interface FlowNode {
  id: string;
  type: string;
  func?: string;
}

class MockWsDuplex extends EventEmitter {
  public writable = true;
  public destroyed = false;
  public readonly writtenChunks: Buffer[] = [];
  public ended = false;

  public write(chunk: string | Buffer): boolean {
    if (this.destroyed || !this.writable) return false;
    this.writtenChunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk));
    return true;
  }

  public end(chunk?: string | Buffer): this {
    if (chunk !== undefined) {
      this.write(chunk);
    }
    this.ended = true;
    this.writable = false;
    this.emit('end');
    this.emit('close');
    return this;
  }

  public destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      this.writable = false;
      this.emit('close');
    }
    return this;
  }

  public getRawBuffer(): Buffer {
    return Buffer.concat(this.writtenChunks);
  }

  public getHandshakeHeaderText(): string {
    const buf = this.getRawBuffer();
    const idx = buf.indexOf('\r\n\r\n');
    return (idx >= 0 ? buf.subarray(0, idx + 4) : buf).toString('utf8');
  }

  public getServerWsFrames(): Array<{ opcode: number; payload: Buffer; text: string; closeCode?: number }> {
    const buf = this.getRawBuffer();
    const sepIdx = buf.indexOf('\r\n\r\n');
    let cursor = sepIdx >= 0 ? sepIdx + 4 : 0;
    const frames: Array<{ opcode: number; payload: Buffer; text: string; closeCode?: number }> = [];

    while (cursor + 2 <= buf.length) {
      const b0 = buf[cursor]!;
      const b1 = buf[cursor + 1]!;
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let offset = cursor + 2;

      if (len === 126) {
        if (offset + 2 > buf.length) break;
        len = buf.readUInt16BE(offset);
        offset += 2;
      } else if (len === 127) {
        if (offset + 8 > buf.length) break;
        len = Number(buf.readBigUInt64BE(offset));
        offset += 8;
      }

      if (offset + len > buf.length) break;
      const payload = buf.subarray(offset, offset + len);
      const closeCode = opcode === 0x08 && payload.length >= 2 ? payload.readUInt16BE(0) : undefined;
      const text =
        opcode === 0x08 && payload.length >= 2
          ? payload.subarray(2).toString('utf8')
          : payload.toString('utf8');
      frames.push({ opcode, payload, text, closeCode });
      cursor = offset + len;
    }
    return frames;
  }

  public pushClientFrame(opcode: number, data: string | Buffer): void {
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const frame = encodeClientWsFrame(opcode, payload);
    this.emit('data', frame);
  }
}

function encodeClientWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let headerLen = 2;
  if (len >= 126 && len < 65536) {
    headerLen = 4;
  } else if (len >= 65536) {
    headerLen = 10;
  }

  const mask = [0x37, 0xfa, 0x21, 0x3d] as const;
  const frame = Buffer.allocUnsafe(headerLen + 4 + len);
  frame[0] = 0x80 | (opcode & 0x0f);
  if (len < 126) {
    frame[1] = 0x80 | len;
  } else if (len < 65536) {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 0x80 | 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
  }

  frame[headerLen] = mask[0];
  frame[headerLen + 1] = mask[1];
  frame[headerLen + 2] = mask[2];
  frame[headerLen + 3] = mask[3];

  for (let i = 0; i < len; i++) {
    frame[headerLen + 4 + i] = payload[i]! ^ mask[i & 3]!;
  }
  return frame;
}

function createUpgradeReq(
  url: string,
  headers: http.IncomingHttpHeaders = {},
): http.IncomingMessage {
  return {
    url,
    headers: {
      upgrade: 'websocket',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
      ...headers,
    },
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as http.IncomingMessage;
}

function makeDevice(overrides: Partial<HardwareDevice> = {}): HardwareDevice {
  const now = new Date('2026-06-01T00:00:00.000Z');
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ownerId: 'owner-user-1',
    deviceCode: 'DEV-A',
    name: 'Holter A',
    model: 'ESP32_ADS1299_V3',
    firmwareVersion: '3.0.0',
    montage: 'neurolink6',
    sampleRateSps: 500,
    pgaGain: 24,
    apiKeyHash: sha256(KEY_A),
    apiKeyPrefix: KEY_A.slice(0, 14),
    status: 'OFFLINE',
    connectionSource: 'NONE',
    ipAddress: '127.0.0.1',
    lastSeenAt: now,
    lastBatteryMv: 3900,
    lastBatteryPct: 85,
    lastAiState: 'NORMAL',
    lastAiRfProb: 0.05,
    lastAiBsi: 0.1,
    lastAiDar: 1.2,
    lastLeadOffMask: 0,
    sdRecording: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function build197ByteFrame(fillValue: number): Buffer {
  const frame = Buffer.alloc(197);
  frame[0] = 0xa5;
  frame[1] = 0xc2;
  frame[2] = 0x11;
  frame[3] = 0xd3;
  for (let s = 0; s < 6; s++) {
    for (let ch = 0; ch < 8; ch++) {
      frame.writeFloatLE(fillValue, 4 + (s * 8 + ch) * 4);
    }
  }
  frame[196] = 0x5a;
  return frame;
}

function createNodeRedRunner(
  globalMap: Record<string, unknown> = {},
  flowMap: Record<string, unknown> = {},
  contextMap: Record<string, unknown> = {},
) {
  const flows = JSON.parse(readFileSync(NODERED_FLOWS_PATH, 'utf8')) as FlowNode[];
  const node = {
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
    status: vi.fn(),
  };

  return {
    globalMap,
    flowMap,
    contextMap,
    node,
    run(nodeId: string, msg: Record<string, unknown>) {
      const target = flows.find((n) => n.id === nodeId && n.type === 'function');
      if (!target?.func) {
        throw new Error(`Node-RED function node "${nodeId}" not found`);
      }
      const sandbox = {
        Buffer,
        Date,
        Math,
        Number,
        String,
        Boolean,
        Object,
        Array,
        JSON,
        RegExp,
        Uint8Array,
        DataView,
        Error,
        isFinite,
        isNaN,
        parseInt,
        parseFloat,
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
        context: {
          get: (k: string) => contextMap[k],
          set: (k: string, v: unknown) => {
            contextMap[k] = v;
          },
        },
        env: {
          get: (k: string) => process.env[k],
        },
        node,
      };
      const script = new vm.Script(`(function(msg) {\n${target.func}\n})`);
      const fn = script.runInContext(vm.createContext(sandbox)) as (
        m: Record<string, unknown>,
      ) => unknown;
      return fn(msg);
    },
  };
}

function mockPrismaDeviceStore(devices: HardwareDevice[]) {
  const byId = new Map(devices.map((d) => [d.id, { ...d }]));
  const findByCode = (code: string) => {
    for (const d of byId.values()) {
      if (d.deviceCode === code) return { ...d };
    }
    return null;
  };

  vi.spyOn(prisma.hardwareDevice, 'findUnique').mockImplementation((async (args: {
    where: { id?: string; deviceCode?: string };
  }) => {
    if (args.where.id) {
      const dev = byId.get(args.where.id);
      return dev ? { ...dev } : null;
    }
    if (args.where.deviceCode) {
      return findByCode(args.where.deviceCode);
    }
    return null;
  }) as unknown as typeof prisma.hardwareDevice.findUnique);

  vi.spyOn(prisma.hardwareDevice, 'findFirst').mockImplementation((async (args?: {
    where?: { apiKeyHash?: string; id?: string; deviceCode?: string };
  }) => {
    for (const d of byId.values()) {
      if (args?.where?.apiKeyHash !== undefined && d.apiKeyHash !== args.where.apiKeyHash) continue;
      if (args?.where?.id !== undefined && d.id !== args.where.id) continue;
      if (args?.where?.deviceCode !== undefined && d.deviceCode !== args.where.deviceCode) continue;
      return { ...d };
    }
    return null;
  }) as unknown as typeof prisma.hardwareDevice.findFirst);

  const updateSpy = vi
    .spyOn(prisma.hardwareDevice, 'update')
    .mockImplementation((async (args: { where: { id: string }; data: Partial<HardwareDevice> }) => {
      const existing = byId.get(args.where.id);
      if (!existing) throw new Error(`Mock device ${args.where.id} not found`);
      const next = { ...existing, ...args.data, updatedAt: new Date() };
      byId.set(existing.id, next);
      return { ...next };
    }) as unknown as typeof prisma.hardwareDevice.update);

  const updateManySpy = vi
    .spyOn(prisma.hardwareDevice, 'updateMany')
    .mockImplementation((async (args: { where?: { id?: string }; data: Partial<HardwareDevice> }) => {
      let count = 0;
      for (const [id, d] of byId.entries()) {
        if (!args.where?.id || d.id === args.where.id) {
          byId.set(id, { ...d, ...args.data, updatedAt: new Date() });
          count += 1;
        }
      }
      return { count };
    }) as unknown as typeof prisma.hardwareDevice.updateMany);

  return { byId, updateSpy, updateManySpy };
}

afterEach(() => {
  closeAllHardwareWsConnections();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('DEP-2C Hardened Device Protocol Unit Suite (No PG)', () => {
  describe('1. Authentication (Express WS + verifyGatewayDeviceAuth + Node-RED)', () => {
    it('rejects missing credential with 401 MISSING_DEVICE_KEY and drops unauthenticated Node-RED frames', async () => {
      const sock = new MockWsDuplex();
      await handleUpgrade(createUpgradeReq('/ws/hardware?deviceCode=DEV-A'), sock as unknown as Duplex, Buffer.alloc(0));
      expect(sock.destroyed).toBe(true);
      expect(sock.getHandshakeHeaderText()).toContain('HTTP/1.1 401 Unauthorized');
      expect(sock.getRawBuffer().toString('utf8')).toContain('{"error":"MISSING_DEVICE_KEY"}');

      expect(await verifyGatewayDeviceAuth({ deviceCode: 'DEV-A', deviceKey: '' })).toEqual({
        verified: false,
        reason: 'MISSING_DEVICE_KEY',
      });
      expect(await verifyGatewayDeviceAuth({ deviceCode: 'DEV-A', deviceKey: 'short' })).toEqual({
        verified: false,
        reason: 'MISSING_DEVICE_KEY',
      });

      const runner = createNodeRedRunner({ ingestSecret: TEST_NODERED_SECRET });
      const unauthTelemetry = runner.run('fn-decode-esp32', {
        _session: { id: 'nr-unauth-1' },
        payload: { type: 'telemetry', deviceCode: 'DEV-A', vbat_mv: 3800 },
      }) as { topic: string; payload: string };
      expect(unauthTelemetry.topic).toBe('ws_reply');
      expect(JSON.parse(unauthTelemetry.payload)).toEqual({
        type: 'auth_result',
        ok: false,
        error: 'UNAUTHENTICATED',
      });

      const unauthBinary = runner.run('fn-decode-esp32', {
        _session: { id: 'nr-unauth-2' },
        payload: build197ByteFrame(10.0),
      }) as { topic: string; payload: string };
      expect(unauthBinary.topic).toBe('ws_reply');
      expect(JSON.parse(unauthBinary.payload)).toEqual({
        type: 'auth_result',
        ok: false,
        error: 'UNAUTHENTICATED',
      });

      const emptyKeyAuth = runner.run('fn-decode-esp32', {
        _session: { id: 'nr-unauth-3' },
        payload: { type: 'auth', deviceCode: 'DEV-A', deviceKey: '' },
      }) as { topic: string; payload: string };
      expect(emptyKeyAuth.topic).toBe('ws_reply');
      expect(JSON.parse(emptyKeyAuth.payload)).toEqual({
        type: 'auth_result',
        ok: false,
        error: 'UNAUTHORIZED',
      });
      expect((runner.globalMap.gwSessionsById as Record<string, unknown>)['nr-unauth-3']).toBeUndefined();
    });

    it('rejects invalid credential with 401 DEVICE_AUTH_FAILED and Node-RED auth_result ok:false', async () => {
      const devA = makeDevice({ id: 'dev-a-id', deviceCode: 'DEV-A', apiKeyHash: sha256(KEY_A) });
      mockPrismaDeviceStore([devA]);

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': 'wrong-synthetic-key-999' }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(sock.destroyed).toBe(true);
      expect(sock.getHandshakeHeaderText()).toContain('HTTP/1.1 401 Unauthorized');
      expect(sock.getRawBuffer().toString('utf8')).toContain('{"error":"DEVICE_AUTH_FAILED"}');

      expect(
        await verifyGatewayDeviceAuth({ deviceCode: 'DEV-A', deviceKey: 'wrong-synthetic-key-999' }),
      ).toEqual({
        verified: false,
        reason: 'DEVICE_AUTH_FAILED',
      });

      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        gwSessionsById: {
          'nr-sess-fail': { sessionId: 'nr-sess-fail', deviceCode: 'DEV-A', authenticated: false },
        },
      });
      const authFailReply = runner.run('fn-handle-auth-result', {
        statusCode: 401,
        _authMeta: { sessionId: 'nr-sess-fail', deviceCode: 'DEV-A', _session: { id: 'nr-sess-fail' } },
        payload: { verified: false, reason: 'DEVICE_AUTH_FAILED' },
      }) as { _session: { id: string }; payload: string };
      expect(JSON.parse(authFailReply.payload)).toEqual({
        type: 'auth_result',
        ok: false,
        error: 'UNAUTHORIZED',
      });
      expect((runner.globalMap.gwSessionsById as Record<string, unknown>)['nr-sess-fail']).toBeUndefined();
    });

    it('accepts valid credential in verifyGatewayDeviceAuth, handleUpgrade, and Node-RED fn-handle-auth-result', async () => {
      const devA = makeDevice({ id: 'dev-a-id', deviceCode: 'DEV-A', apiKeyHash: sha256(KEY_A) });
      mockPrismaDeviceStore([devA]);

      expect(await verifyGatewayDeviceAuth({ deviceCode: 'DEV-A', deviceKey: KEY_A })).toEqual({
        verified: true,
        deviceId: 'dev-a-id',
        deviceCode: 'DEV-A',
      });

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(sock.destroyed).toBe(false);
      expect(sock.getHandshakeHeaderText()).toContain('HTTP/1.1 101 Switching Protocols');
      expect(isDeviceWsConnected('DEV-A')).toBe(true);

      const runner = createNodeRedRunner({ ingestSecret: TEST_NODERED_SECRET });
      const verifyReq = runner.run('fn-decode-esp32', {
        _session: { id: 'nr-sess-ok' },
        payload: { type: 'auth', deviceCode: 'DEV-A', deviceKey: KEY_A },
      }) as { topic: string; url: string; _authMeta: Record<string, unknown> };
      expect(verifyReq.topic).toBe('verify_auth');
      expect(verifyReq.url).toMatch(/\/api\/devices\/gateway\/verify-auth$/);

      const replies = runner.run('fn-handle-auth-result', {
        statusCode: 200,
        _authMeta: verifyReq._authMeta,
        payload: { ok: true, verified: true, deviceId: 'dev-a-id', deviceCode: 'DEV-A' },
      }) as Array<Array<{ _session: unknown; payload: string }>>;
      const authPayload = JSON.parse(replies[0]![0]!.payload) as {
        type: string;
        ok: boolean;
        deviceCode: string;
      };
      expect(authPayload).toMatchObject({ type: 'auth_result', ok: true, deviceCode: 'DEV-A' });
    });

    it('contract: Express POST /api/devices/gateway/verify-auth response satisfies Node-RED fn-handle-auth-result', async () => {
      const devA = makeDevice({ id: 'dev-a-id', deviceCode: 'DEV-A', apiKeyHash: sha256(KEY_A) });
      mockPrismaDeviceStore([devA]);

      const app = createApp();
      const res = await request(app)
        .post('/api/devices/gateway/verify-auth')
        .set('x-nodered-secret', TEST_NODERED_SECRET)
        .send({ deviceCode: 'DEV-A', deviceKey: KEY_A })
        .expect(200);

      const runner = createNodeRedRunner({ ingestSecret: TEST_NODERED_SECRET });
      const verifyReq = runner.run('fn-decode-esp32', {
        _session: { id: 'nr-contract-1' },
        payload: { type: 'auth', deviceCode: 'DEV-A', deviceKey: KEY_A },
      }) as { _authMeta: Record<string, unknown> };

      const out = runner.run('fn-handle-auth-result', {
        statusCode: res.status,
        _authMeta: verifyReq._authMeta,
        payload: res.body,
      });

      const msgs = Array.isArray(out)
        ? (Array.isArray(out[0]) ? out[0] : out) as Array<{ payload: string }>
        : [out as { payload: string }];
      const parsed = JSON.parse(msgs[msgs.length - 1]!.payload) as { type: string; ok: boolean };
      expect(parsed.type).toBe('auth_result');
      expect(parsed.ok).toBe(true);
    });

    it('rejects revoked credential (apiKeyHash: null) with DEVICE_KEY_REVOKED', async () => {
      const revokedDev = makeDevice({
        id: 'dev-revoked',
        deviceCode: 'DEV-REVOKED',
        apiKeyHash: null as unknown as string,
      });
      mockPrismaDeviceStore([revokedDev]);

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-REVOKED', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(sock.destroyed).toBe(true);
      expect(sock.getHandshakeHeaderText()).toContain('HTTP/1.1 401 Unauthorized');
      expect(sock.getRawBuffer().toString('utf8')).toContain('{"error":"DEVICE_KEY_REVOKED"}');

      expect(await verifyGatewayDeviceAuth({ deviceCode: 'DEV-REVOKED', deviceKey: KEY_A })).toEqual({
        verified: false,
        reason: 'DEVICE_KEY_REVOKED',
      });
    });

    it('rejects query-string secret (?key= and ?apiKey=) with 401 QUERY_KEY_AUTH_DISABLED', async () => {
      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A&key=dep2c-leaked-secret', {
          'x-device-key': KEY_A,
        }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(sock.destroyed).toBe(true);
      expect(sock.getHandshakeHeaderText()).toContain('HTTP/1.1 401 Unauthorized');
      expect(sock.getRawBuffer().toString('utf8')).toContain('{"error":"QUERY_KEY_AUTH_DISABLED"}');
    });

    it('blocks device identity mismatch & impersonation in handshake, verify-auth, WS frames, and Node-RED', async () => {
      const devA = makeDevice({ id: 'dev-a-id', deviceCode: 'DEV-A', apiKeyHash: sha256(KEY_A) });
      const devB = makeDevice({ id: 'dev-b-id', deviceCode: 'DEV-B', apiKeyHash: sha256(KEY_B) });
      mockPrismaDeviceStore([devA, devB]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});
      const telemetrySpy = vi.spyOn(prisma.deviceTelemetryLog, 'create');

      // 1) Key A used for DEV-B on upgrade -> 401 DEVICE_AUTH_FAILED
      const imposterSock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-B', { 'x-device-key': KEY_A }),
        imposterSock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(imposterSock.destroyed).toBe(true);
      expect(imposterSock.getRawBuffer().toString('utf8')).toContain('{"error":"DEVICE_AUTH_FAILED"}');

      // 2) verifyGatewayDeviceAuth returns DEVICE_IDENTITY_MISMATCH when Key A claims DEV-B
      expect(await verifyGatewayDeviceAuth({ deviceCode: 'DEV-B', deviceKey: KEY_A })).toEqual({
        verified: false,
        reason: 'DEVICE_IDENTITY_MISMATCH',
      });

      // 3) Authenticated WS session A sending DEV-B in telemetry, heartbeat, or ack is rejected/dropped
      const sockA = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sockA as unknown as Duplex,
        Buffer.alloc(0),
      );
      sockA.pushClientFrame(0x01, JSON.stringify({ type: 'telemetry', deviceCode: 'DEV-B', vbat_mv: 3300 }));
      sockA.pushClientFrame(0x01, JSON.stringify({ type: 'heartbeat', deviceCode: 'DEV-B', seq: 1 }));
      sockA.pushClientFrame(
        0x01,
        JSON.stringify({ type: 'ack', deviceCode: 'DEV-B', commandId: 'cmd-1', status: 'ACKNOWLEDGED' }),
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(telemetrySpy).not.toHaveBeenCalled();

      const frames = sockA.getServerWsFrames().map((f) => JSON.parse(f.text) as Record<string, unknown>);
      expect(frames).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'heartbeat_ack', ok: false, error: 'DEVICE_IDENTITY_MISMATCH' }),
          expect.objectContaining({ type: 'ack_result', ok: false, reason: 'DEVICE_IDENTITY_MISMATCH' }),
        ]),
      );

      // 4) Node-RED authenticated session A sending deviceCode: DEV-B in telemetry/heartbeat/ack is dropped
      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        gwSessionByDevice: { 'DEV-A': 'nr-sess-a' },
        gwSessionsById: {
          'nr-sess-a': {
            sessionId: 'nr-sess-a',
            _session: { id: 'nr-sess-a' },
            deviceCode: 'DEV-A',
            authenticated: true,
            sessionSeq: 1,
            lastSeenAt: Date.now(),
          },
        },
      });
      expect(
        runner.run('fn-decode-esp32', {
          _session: { id: 'nr-sess-a' },
          payload: { type: 'telemetry', deviceCode: 'DEV-B', vbat_mv: 3300 },
        }),
      ).toBeNull();
      expect(
        runner.run('fn-decode-esp32', {
          _session: { id: 'nr-sess-a' },
          payload: { type: 'heartbeat', deviceCode: 'DEV-B', seq: 2 },
        }),
      ).toBeNull();
      expect(
        runner.run('fn-decode-esp32', {
          _session: { id: 'nr-sess-a' },
          payload: { type: 'ack', deviceCode: 'DEV-B', commandId: 'cmd-1', status: 'ACKNOWLEDGED' },
        }),
      ).toBeNull();
    });
  });

  describe('2. Command ACK Lifecycle (CommandTracker + sendDeviceCommand + handleIngestCommandAck)', () => {
    it('tracks PENDING -> SENT -> ACKNOWLEDGED and mutates sdRecording ONLY on ACKNOWLEDGED', async () => {
      const devA = makeDevice({ id: '00000000-0000-4000-8000-000000000011', deviceCode: 'DEV-A', sdRecording: false });
      const { byId, updateSpy } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      updateSpy.mockClear();

      const sent = await sendDeviceCommand('owner-user-1', 'USER', devA.id, 'REC_START');
      expect(sent.ok).toBe(true);
      expect(sent.status).toBe('SENT');
      expect(sent.via).toBe('WS_DIRECT');
      // sdRecording MUST NOT be mutated on send
      expect(byId.get(devA.id)?.sdRecording).toBe(false);
      expect(updateSpy).not.toHaveBeenCalled();

      const ackRes = await handleIngestCommandAck({
        deviceCode: 'DEV-A',
        commandId: sent.commandId,
        command: 'REC_START',
        status: 'ACKNOWLEDGED',
      });
      expect(ackRes.ok).toBe(true);
      expect(ackRes.accepted).toBe(true);
      expect(ackRes.record?.status).toBe('ACKNOWLEDGED');
      expect(byId.get(devA.id)?.sdRecording).toBe(true);
    });

    it('transitions in-flight command to TIMEOUT on timer expiry and rejects late ACK while keeping TIMEOUT', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));

      const tracker = new CommandTracker();
      const created = tracker.create({
        deviceId: 'dev-1',
        deviceCode: 'DEV-A',
        command: 'STATUS',
        via: 'WS_DIRECT',
        sessionId: 'sess-1',
        timeoutMs: 2_000,
      });
      expect(created.status).toBe('PENDING');

      const sent = tracker.markSent(created.commandId, 'WS_DIRECT', 'sess-1');
      expect(sent?.status).toBe('SENT');

      vi.advanceTimersByTime(2_100);
      expect(tracker.get(created.commandId)?.status).toBe('TIMEOUT');

      const lateAck = tracker.applyAck({
        commandId: created.commandId,
        deviceCode: 'DEV-A',
        status: 'ACKNOWLEDGED',
      });
      expect(lateAck.accepted).toBe(false);
      expect(lateAck.reason).toBe('LATE_ACK');
      expect(tracker.get(created.commandId)?.status).toBe('TIMEOUT');
      expect(tracker.get(created.commandId)?.lateAckAt).toBeTypeOf('number');
    });

    it('rejects duplicate ACK, unknown commandId, and ACK from another device without changing state', async () => {
      const devA = makeDevice({ id: '00000000-0000-4000-8000-000000000021', deviceCode: 'DEV-A' });
      const devB = makeDevice({ id: '00000000-0000-4000-8000-000000000022', deviceCode: 'DEV-B', apiKeyHash: sha256(KEY_B) });
      mockPrismaDeviceStore([devA, devB]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sockA = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sockA as unknown as Duplex,
        Buffer.alloc(0),
      );

      const sent = await sendDeviceCommand('owner-user-1', 'USER', devA.id, 'STATUS');
      expect(sent.status).toBe('SENT');

      // Unknown commandId
      const unknownRes = await handleIngestCommandAck({
        deviceCode: 'DEV-A',
        commandId: 'cmd-nonexistent-999',
        status: 'ACKNOWLEDGED',
      });
      expect(unknownRes).toMatchObject({ ok: false, accepted: false, reason: 'UNKNOWN_COMMAND_ID' });

      // Wrong device attempting to ACK DEV-A's command
      const wrongDevRes = await handleIngestCommandAck({
        deviceCode: 'DEV-B',
        commandId: sent.commandId,
        status: 'ACKNOWLEDGED',
      });
      expect(wrongDevRes.accepted).toBe(false);
      expect(wrongDevRes.reason).toBe('DEVICE_IDENTITY_MISMATCH');
      expect(commandTracker.get(sent.commandId)?.status).toBe('SENT');

      // Valid ACK, then duplicate ACK
      const firstAck = await handleIngestCommandAck({
        deviceCode: 'DEV-A',
        commandId: sent.commandId,
        status: 'ACKNOWLEDGED',
      });
      expect(firstAck.accepted).toBe(true);

      const dupAck = await handleIngestCommandAck({
        deviceCode: 'DEV-A',
        commandId: sent.commandId,
        status: 'ACKNOWLEDGED',
      });
      expect(dupAck.accepted).toBe(false);
      expect(dupAck.reason).toBe('DUPLICATE_ACK');
    });

    it('marks command FAILED when both WS and Node-RED HTTP dispatch fail (never SENT/ACKNOWLEDGED)', async () => {
      const devA = makeDevice({ id: '00000000-0000-4000-8000-000000000031', deviceCode: 'DEV-A' });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));

      const res = await sendDeviceCommand('owner-user-1', 'USER', devA.id, 'STATUS');
      expect(res.ok).toBe(false);
      expect(res.dispatched).toBe(false);
      expect(res.via).toBe('OFFLINE');
      expect(res.status).toBe('FAILED');
      expect(commandTracker.get(res.commandId)?.status).toBe('FAILED');
    });

    it('marks in-flight commands FAILED with DEVICE_DISCONNECTED when WS disconnects', async () => {
      const devA = makeDevice({ id: '00000000-0000-4000-8000-000000000041', deviceCode: 'DEV-A' });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );

      const sent = await sendDeviceCommand('owner-user-1', 'USER', devA.id, 'REC_START');
      expect(sent.status).toBe('SENT');

      sock.destroy();
      const rec = commandTracker.get(sent.commandId);
      expect(rec?.status).toBe('FAILED');
      expect(rec?.errorCode).toBe('DEVICE_DISCONNECTED');
    });

    it('enforces idempotent retry guard (MKR/REC_START maxRetries=0, STATUS allows configured retry)', () => {
      expect(isIdempotentCommand('MKR')).toBe(false);
      expect(isIdempotentCommand('REC_START')).toBe(false);
      expect(isIdempotentCommand('STATUS')).toBe(true);

      const tracker = new CommandTracker();
      const mkr = tracker.create({
        deviceId: 'd1',
        deviceCode: 'DEV-A',
        command: 'MKR',
        via: 'WS_DIRECT',
        maxRetries: 2,
      });
      const recStart = tracker.create({
        deviceId: 'd1',
        deviceCode: 'DEV-A',
        command: 'REC_START',
        via: 'WS_DIRECT',
        maxRetries: 2,
      });
      const statusCmd = tracker.create({
        deviceId: 'd1',
        deviceCode: 'DEV-A',
        command: 'STATUS',
        via: 'WS_DIRECT',
        maxRetries: 2,
      });

      expect(mkr.idempotent).toBe(false);
      expect(mkr.maxRetries).toBe(0);
      expect(recStart.idempotent).toBe(false);
      expect(recStart.maxRetries).toBe(0);
      expect(statusCmd.idempotent).toBe(true);
      expect(statusCmd.maxRetries).toBe(2);

      tracker.markSent(mkr.commandId, 'WS_DIRECT');
      expect(tracker.canRetry(mkr.commandId)).toBe(false);
      expect(tracker.markSent(mkr.commandId, 'WS_DIRECT')).toBeNull();

      tracker.markSent(statusCmd.commandId, 'WS_DIRECT');
      expect(tracker.canRetry(statusCmd.commandId)).toBe(true);
      const retry1 = tracker.markSent(statusCmd.commandId, 'WS_DIRECT');
      expect(retry1?.attempts).toBe(2);
      const retry2 = tracker.markSent(statusCmd.commandId, 'WS_DIRECT');
      expect(retry2?.attempts).toBe(3);
      expect(tracker.canRetry(statusCmd.commandId)).toBe(false);
      expect(tracker.markSent(statusCmd.commandId, 'WS_DIRECT')).toBeNull();
    });

    it('enforces ownership and ADMIN authz on getDeviceCommandStatus', async () => {
      const devA = makeDevice({
        id: '00000000-0000-4000-8000-000000000051',
        ownerId: 'owner-user-1',
        deviceCode: 'DEV-A',
      });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      const sent = await sendDeviceCommand('owner-user-1', 'USER', devA.id, 'STATUS');

      await expect(
        getDeviceCommandStatus('intruder-user-2', 'USER', devA.id, sent.commandId),
      ).rejects.toMatchObject({ status: 403 });

      const ownerRes = await getDeviceCommandStatus('owner-user-1', 'USER', devA.id, sent.commandId);
      expect(ownerRes.command.commandId).toBe(sent.commandId);

      const adminRes = await getDeviceCommandStatus('admin-user-9', 'ADMIN', devA.id, sent.commandId);
      expect(adminRes.command.commandId).toBe(sent.commandId);
    });
  });

  describe('3. Heartbeat / TTL / Stale Session / Duplicate Connection', () => {
    it('updates lastSeenAt and emits heartbeat_ack on normal heartbeat', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T10:00:00.000Z'));

      const devA = makeDevice({ id: 'dev-hb-1', deviceCode: 'DEV-A' });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      const initialLastSeen = getActiveWsSession('DEV-A')?.lastSeenAt ?? 0;

      vi.advanceTimersByTime(11_000);
      sock.pushClientFrame(0x01, JSON.stringify({ type: 'heartbeat', deviceCode: 'DEV-A', seq: 7 }));

      const afterLastSeen = getActiveWsSession('DEV-A')?.lastSeenAt ?? 0;
      expect(afterLastSeen).toBeGreaterThan(initialLastSeen);
      const ackFrame = sock
        .getServerWsFrames()
        .map((f) => JSON.parse(f.text) as Record<string, unknown>)
        .find((m) => m.type === 'heartbeat_ack');
      expect(ackFrame).toMatchObject({
        type: 'heartbeat_ack',
        ok: true,
        deviceCode: 'DEV-A',
        seq: 7,
      });

      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        gwSessionByDevice: { 'DEV-A': 'nr-hb-1' },
        gwSessionsById: {
          'nr-hb-1': {
            sessionId: 'nr-hb-1',
            _session: { id: 'nr-hb-1' },
            deviceCode: 'DEV-A',
            authenticated: true,
            sessionSeq: 3,
            lastSeenAt: Date.now() - 5000,
          },
        },
      });
      const hbOut = runner.run('fn-decode-esp32', {
        _session: { id: 'nr-hb-1' },
        payload: { type: 'heartbeat', deviceCode: 'DEV-A', seq: 9 },
      }) as Array<Array<{ topic: string; payload: unknown }>>;
      expect(hbOut[0]![0]!.topic).toBe('heartbeat');
      expect(hbOut[0]![1]!.topic).toBe('ws_reply');
      expect(JSON.parse(hbOut[0]![1]!.payload as string)).toMatchObject({
        type: 'heartbeat_ack',
        deviceCode: 'DEV-A',
      });
    });

    it('TTL expiry marks device OFFLINE even when status === ALERT while preserving unacked alert rows', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T10:00:00.000Z'));

      const devAlert = makeDevice({
        id: 'dev-alert-ttl',
        deviceCode: 'DEV-ALERT',
        status: 'ALERT',
      });
      const { byId } = mockPrismaDeviceStore([devAlert]);
      const deleteAlertSpy = vi.spyOn(prisma.deviceAlert, 'deleteMany');
      const updateAlertSpy = vi.spyOn(prisma.deviceAlert, 'updateMany');

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-ALERT', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );

      // Advance past default 30_000ms offlineTtlMs
      vi.advanceTimersByTime(31_000);
      const expired = await runWsTtlSweep(Date.now());
      expect(expired).toContain('DEV-ALERT');
      expect(isDeviceWsConnected('DEV-ALERT')).toBe(false);
      expect(byId.get(devAlert.id)?.status).toBe('OFFLINE');
      expect(byId.get(devAlert.id)?.connectionSource).toBe('NONE');
      expect(deleteAlertSpy).not.toHaveBeenCalled();
      expect(updateAlertSpy).not.toHaveBeenCalled();
    });

    it('contract: Node-RED fn-ttl-sweep offline heartbeat marks Express device OFFLINE', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T10:00:00.000Z'));

      const devA = makeDevice({ id: 'dev-nr-ttl', deviceCode: 'DEV-A', status: 'ONLINE' });
      const { byId } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        heartbeatTtlMs: 30_000,
        gwSessionByDevice: { 'DEV-A': 'nr-expired-1' },
        gwSessionsById: {
          'nr-expired-1': {
            sessionId: 'nr-expired-1',
            _session: { id: 'nr-expired-1' },
            deviceCode: 'DEV-A',
            authenticated: true,
            sessionSeq: 1,
            lastSeenAt: Date.now() - 45_000,
          },
        },
      });
      const swept = runner.run('fn-ttl-sweep', { topic: 'ttl_sweep', payload: 'sweep' }) as Array<
        Array<{ url: string; payload: Record<string, unknown> }>
      >;
      expect(swept[0]).toHaveLength(1);
      const offlineMsg = swept[0]![0]!;
      expect(offlineMsg.payload.status).toBe('OFFLINE');

      const app = createApp();
      await request(app)
        .post('/api/devices/ingest/heartbeat')
        .set('x-nodered-secret', TEST_NODERED_SECRET)
        .send(offlineMsg.payload)
        .expect(200);

      expect(byId.get(devA.id)?.status).toBe('OFFLINE');
    });

    it('restores ONLINE on reconnect after OFFLINE', async () => {
      const devA = makeDevice({ id: 'dev-rec-1', deviceCode: 'DEV-A', status: 'OFFLINE' });
      const { byId } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(byId.get(devA.id)?.status).toBe('ONLINE');

      const devB = makeDevice({ id: 'dev-rec-2', deviceCode: 'DEV-B', status: 'OFFLINE', apiKeyHash: sha256(KEY_B) });
      const storeB = mockPrismaDeviceStore([devB]);
      await handleIngestHeartbeat({ deviceCode: 'DEV-B', seq: 1 });
      expect(storeB.byId.get(devB.id)?.status).toBe('ONLINE');
    });

    it('prevents stale session heartbeat/close from overwriting newer session lastSeenAt or status, and handles SESSION_REPLACED', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T10:00:00.000Z'));

      const devA = makeDevice({ id: 'dev-dup-1', deviceCode: 'DEV-A' });
      const { byId } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock1 = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock1 as unknown as Duplex,
        Buffer.alloc(0),
      );
      const sess1 = getActiveWsSession('DEV-A')!;
      const inFlight = await sendDeviceCommand('owner-user-1', 'USER', devA.id, 'REC_START');
      expect(inFlight.status).toBe('SENT');

      vi.advanceTimersByTime(1_000);
      const sock2 = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sock2 as unknown as Duplex,
        Buffer.alloc(0),
      );
      const sess2 = getActiveWsSession('DEV-A')!;
      expect(sess2.sessionId).not.toBe(sess1.sessionId);

      // Old session's in-flight command failed with SESSION_REPLACED
      expect(commandTracker.get(inFlight.commandId)?.status).toBe('FAILED');
      expect(commandTracker.get(inFlight.commandId)?.errorCode).toBe('SESSION_REPLACED');

      // Old socket got close frame 4001 SESSION_REPLACED
      const closeFrames = sock1.getServerWsFrames().filter((f) => f.opcode === 0x08);
      expect(closeFrames.some((f) => f.closeCode === 4001 && f.text === 'SESSION_REPLACED')).toBe(true);

      // Old socket close/heartbeat cannot touch new session
      const sess2LastSeenBefore = getActiveWsSession('DEV-A')!.lastSeenAt;
      vi.advanceTimersByTime(2_000);
      sock1.pushClientFrame(0x01, JSON.stringify({ type: 'heartbeat', deviceCode: 'DEV-A', seq: 99 }));
      sock1.destroy();

      expect(isDeviceWsConnected('DEV-A')).toBe(true);
      expect(getActiveWsSession('DEV-A')?.sessionId).toBe(sess2.sessionId);
      expect(getActiveWsSession('DEV-A')?.lastSeenAt).toBe(sess2LastSeenBefore);
      expect(byId.get(devA.id)?.status).toBe('ONLINE');

      // Direct SessionEpochGuard invariant check
      const guard = new SessionEpochGuard();
      expect(guard.register('DEV-A', 's1')).toBeNull();
      expect(guard.register('DEV-A', 's2')).toBe('s1');
      expect(guard.isCurrent('DEV-A', 's1')).toBe(false);
      expect(guard.clearIfCurrent('DEV-A', 's1')).toBe(false);
      expect(guard.isCurrent('DEV-A', 's2')).toBe(true);

      // Node-RED stale session dropped on frame
      const nrRunner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        gwSessionByDevice: { 'DEV-A': 'nr-s2' },
        gwSessionsById: {
          'nr-s1': { sessionId: 'nr-s1', deviceCode: 'DEV-A', authenticated: true, lastSeenAt: Date.now() },
          'nr-s2': {
            sessionId: 'nr-s2',
            deviceCode: 'DEV-A',
            authenticated: true,
            lastSeenAt: sess2LastSeenBefore,
          },
        },
      });
      const staleNr = nrRunner.run('fn-decode-esp32', {
        _session: { id: 'nr-s1' },
        payload: { type: 'heartbeat', deviceCode: 'DEV-A', seq: 1 },
      }) as { topic: string; payload: string };
      expect(staleNr.topic).toBe('ws_reply');
      expect(JSON.parse(staleNr.payload)).toMatchObject({ ok: false, error: 'UNAUTHENTICATED' });
      expect((nrRunner.globalMap.gwSessionsById as Record<string, { lastSeenAt: number }>)['nr-s2']!.lastSeenAt).toBe(
        sess2LastSeenBefore,
      );
    });

    it('tracks multiple concurrent device heartbeats independently', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T10:00:00.000Z'));

      const devA = makeDevice({ id: 'dev-conc-a', deviceCode: 'DEV-A', apiKeyHash: sha256(KEY_A) });
      const devB = makeDevice({ id: 'dev-conc-b', deviceCode: 'DEV-B', apiKeyHash: sha256(KEY_B) });
      const { byId } = mockPrismaDeviceStore([devA, devB]);

      const sockA = new MockWsDuplex();
      const sockB = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sockA as unknown as Duplex,
        Buffer.alloc(0),
      );
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-B', { 'x-device-key': KEY_B }),
        sockB as unknown as Duplex,
        Buffer.alloc(0),
      );

      vi.advanceTimersByTime(20_000);
      sockB.pushClientFrame(0x01, JSON.stringify({ type: 'heartbeat', deviceCode: 'DEV-B', seq: 1 }));
      const bSeen = getActiveWsSession('DEV-B')!.lastSeenAt;
      const aSeen = getActiveWsSession('DEV-A')!.lastSeenAt;
      expect(bSeen).toBeGreaterThan(aSeen);

      vi.advanceTimersByTime(15_000);
      const expired = await runWsTtlSweep(Date.now());
      expect(expired).toEqual(['DEV-A']);
      expect(isDeviceWsConnected('DEV-A')).toBe(false);
      expect(isDeviceWsConnected('DEV-B')).toBe(true);
      expect(byId.get(devA.id)?.status).toBe('OFFLINE');
      expect(byId.get(devB.id)?.status).toBe('ONLINE');
    });
  });

  describe('4. Session Targeting & Isolation (Node-RED + Express WS)', () => {
    it('routes commands strictly to target _session and isolates two concurrent devices', async () => {
      const devA = makeDevice({ id: 'dev-tgt-a', deviceCode: 'DEV-A', apiKeyHash: sha256(KEY_A) });
      const devB = makeDevice({ id: 'dev-tgt-b', deviceCode: 'DEV-B', apiKeyHash: sha256(KEY_B) });
      mockPrismaDeviceStore([devA, devB]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sockA = new MockWsDuplex();
      const sockB = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-A', { 'x-device-key': KEY_A }),
        sockA as unknown as Duplex,
        Buffer.alloc(0),
      );
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-B', { 'x-device-key': KEY_B }),
        sockB as unknown as Duplex,
        Buffer.alloc(0),
      );

      await sendDeviceCommand('owner-user-1', 'USER', devB.id, 'MKR');
      const aTextFrames = sockA.getServerWsFrames().filter((f) => f.opcode === 0x01);
      const bTextFrames = sockB.getServerWsFrames().filter((f) => f.opcode === 0x01);
      expect(aTextFrames).toHaveLength(0);
      expect(bTextFrames).toHaveLength(1);
      expect(JSON.parse(bTextFrames[0]!.text)).toMatchObject({
        type: 'cmd',
        deviceCode: 'DEV-B',
        command: 'MKR',
      });

      // Disconnect DEV-A -> DEV-B remains connected
      sockA.destroy();
      expect(isDeviceWsConnected('DEV-A')).toBe(false);
      expect(isDeviceWsConnected('DEV-B')).toBe(true);

      // Node-RED fn-build-cmd targets strictly target._session and never old session after reconnect
      const sessA1 = { id: 'nr-a-1' };
      const sessA2 = { id: 'nr-a-2' };
      const sessB1 = { id: 'nr-b-1' };
      const now = Date.now();
      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        gwSessionByDevice: { 'DEV-A': 'nr-a-2', 'DEV-B': 'nr-b-1' },
        gwSessionsById: {
          'nr-a-1': { sessionId: 'nr-a-1', _session: sessA1, deviceCode: 'DEV-A', authenticated: true, sessionSeq: 1, lastSeenAt: now },
          'nr-a-2': { sessionId: 'nr-a-2', _session: sessA2, deviceCode: 'DEV-A', authenticated: true, sessionSeq: 2, lastSeenAt: now },
          'nr-b-1': { sessionId: 'nr-b-1', _session: sessB1, deviceCode: 'DEV-B', authenticated: true, sessionSeq: 3, lastSeenAt: now },
        },
      });

      const cmdResA = runner.run('fn-build-cmd', {
        req: { headers: { 'x-nodered-secret': TEST_NODERED_SECRET } },
        payload: { deviceCode: 'DEV-A', command: 'STATUS' },
      }) as [{ _session: unknown; payload: string }, { statusCode: number }];
      expect(cmdResA[1].statusCode).toBe(200);
      expect(cmdResA[0]._session).toBe(sessA2);
      expect(cmdResA[0]._session).not.toBe(sessA1);
      expect(cmdResA[0]._session).not.toBe(sessB1);
    });

    it('isolates interleaved split 197B binary frames across DEV-A and DEV-B via gwRxBySession', () => {
      const now = Date.now();
      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        gwSessionByDevice: { 'DEV-A': 'bin-a', 'DEV-B': 'bin-b' },
        gwSessionsById: {
          'bin-a': { sessionId: 'bin-a', _session: { id: 'bin-a' }, deviceCode: 'DEV-A', authenticated: true, sessionSeq: 1, lastSeenAt: now },
          'bin-b': { sessionId: 'bin-b', _session: { id: 'bin-b' }, deviceCode: 'DEV-B', authenticated: true, sessionSeq: 2, lastSeenAt: now },
        },
      });

      const frameA = build197ByteFrame(11.25);
      const frameB = build197ByteFrame(88.75);

      expect(
        runner.run('fn-decode-esp32', { _session: { id: 'bin-a' }, payload: Buffer.from(frameA.subarray(0, 100)) }),
      ).toBeNull();
      expect(
        runner.run('fn-decode-esp32', { _session: { id: 'bin-b' }, payload: Buffer.from(frameB.subarray(0, 80)) }),
      ).toBeNull();

      const outA = runner.run('fn-decode-esp32', {
        _session: { id: 'bin-a' },
        payload: Buffer.from(frameA.subarray(100)),
      }) as { topic: string; payload: { deviceCode: string; samples: number[][] } };
      const outB = runner.run('fn-decode-esp32', {
        _session: { id: 'bin-b' },
        payload: Buffer.from(frameB.subarray(80)),
      }) as { topic: string; payload: { deviceCode: string; samples: number[][] } };

      expect(outA.payload.deviceCode).toBe('DEV-A');
      expect(outA.payload.samples[0]?.[0]).toBeCloseTo(11.25, 2);
      expect(outB.payload.deviceCode).toBe('DEV-B');
      expect(outB.payload.samples[0]?.[0]).toBeCloseTo(88.75, 2);
    });
  });

  describe('5. Device Identity Hardening & Zero NL-HOLTER-01 Fallback', () => {
    it.each(['', '   ', '!bad', 'DEV A', 'x', '../etc'])(
      'rejects empty/whitespace/malformed deviceCode (%j) at Express and Node-RED layers',
      async (badCode) => {
        expect(isValidDeviceCode(badCode)).toBe(false);

        const sock = new MockWsDuplex();
        await handleUpgrade(
          createUpgradeReq(`/ws/hardware?deviceCode=${encodeURIComponent(badCode)}`, {
            'x-device-key': KEY_A,
          }),
          sock as unknown as Duplex,
          Buffer.alloc(0),
        );
        expect(sock.destroyed).toBe(true);
        expect(sock.getHandshakeHeaderText()).toContain('HTTP/1.1 400 Bad Request');
        expect(sock.getRawBuffer().toString('utf8')).toContain('{"error":"INVALID_DEVICE_CODE"}');

        await expect(ingestTelemetry({ deviceCode: badCode, flatFields: { vbat_mv: 3800 } })).rejects.toMatchObject({
          status: 400,
          code: 'INVALID_DEVICE_CODE',
        });
        await expect(ingestSamples({ deviceCode: badCode, samples: [[1, 2, 3, 4, 5, 6, 7, 8]] })).rejects.toMatchObject({
          status: 400,
          code: 'INVALID_DEVICE_CODE',
        });
        await expect(
          ingestAlert({ deviceCode: badCode, severity: 'WARNING', code: 'LEAD_OFF', message: 'test' }),
        ).rejects.toMatchObject({
          status: 400,
          code: 'INVALID_DEVICE_CODE',
        });
        await expect(
          ingestEpoch({ deviceCode: badCode, csvText: 'F3,F4\n1,2' }),
        ).rejects.toMatchObject({
          status: 400,
          code: 'INVALID_DEVICE_CODE',
        });

        const runner = createNodeRedRunner({
          ingestSecret: TEST_NODERED_SECRET,
          defaultDeviceCode: 'NL-HOLTER-01',
        });

        const cmdBad = runner.run('fn-build-cmd', {
          req: { headers: { 'x-nodered-secret': TEST_NODERED_SECRET } },
          payload: { deviceCode: badCode, command: 'STATUS' },
        }) as [unknown, { statusCode: number; payload: { error: string } }];
        expect(cmdBad[0]).toBeNull();
        expect(cmdBad[1].statusCode).toBe(400);
        expect(cmdBad[1].payload.error).toBe('INVALID_DEVICE_CODE');

        const authBad = runner.run('fn-decode-esp32', {
          _session: { id: 'bad-code-sess' },
          payload: { type: 'auth', deviceCode: badCode, deviceKey: KEY_A },
        }) as { topic: string; payload: string };
        expect(authBad.topic).toBe('ws_reply');
        expect(JSON.parse(authBad.payload)).toEqual({
          type: 'auth_result',
          ok: false,
          error: 'UNAUTHORIZED',
        });

        expect(
          runner.run('fn-eval-alerts', {
            payload: { deviceCode: badCode, ai_state: 'STROKE_ALERT', vbat_mv: 3200 },
          }),
        ).toBeNull();

        expect(
          runner.run('fn-buffer-epoch', {
            deviceCode: badCode,
            effectiveRateSps: 500,
            payload: build197ByteFrame(1.0),
          }),
        ).toBeNull();
      },
    );

    it('prevents authenticatedDevice payload from overriding device identity in Express services', async () => {
      const devA = makeDevice({ id: 'dev-auth-a', deviceCode: 'DEV-A' });
      await expect(
        ingestTelemetry({
          authenticatedDevice: devA,
          deviceCode: 'DEV-B',
          flatFields: { vbat_mv: 3800 },
        }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('contains zero NL-HOLTER-01 fallback anywhere in device protocol/gateway production files', () => {
      const prodFiles = [
        path.resolve(REPO_ROOT, 'server/src/modules/devices/device-protocol.ts'),
        path.resolve(REPO_ROOT, 'server/src/modules/devices/hardware.ws.ts'),
        path.resolve(REPO_ROOT, 'server/src/modules/devices/devices.service.ts'),
        path.resolve(REPO_ROOT, 'server/src/modules/devices/devices.schemas.ts'),
        path.resolve(REPO_ROOT, 'server/src/modules/devices/devices.routes.ts'),
        NODERED_FLOWS_PATH,
        NODERED_SETTINGS_PATH,
      ];
      for (const filePath of prodFiles) {
        expect(readFileSync(filePath, 'utf8')).not.toContain('NL-HOLTER-01');
      }

      const runner = createNodeRedRunner({
        ingestSecret: TEST_NODERED_SECRET,
        defaultDeviceCode: 'NL-HOLTER-01',
      });
      expect(runner.run('fn-eval-alerts', { payload: { ai_state: 'STROKE_ALERT', vbat_mv: 3200 } })).toBeNull();
      expect(
        runner.run('fn-buffer-epoch', { effectiveRateSps: 500, payload: build197ByteFrame(1.0) }),
      ).toBeNull();
    });
  });
});
