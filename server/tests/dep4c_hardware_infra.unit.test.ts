import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { DeviceAlert, DeviceRecordingSession, HardwareDevice } from '@prisma/client';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { sha256 } from '../src/lib/crypto.js';
import { prisma } from '../src/lib/prisma.js';
import {
  CommandTracker,
  commandTracker,
  FIRMWARE_CONFIRMED_COMMANDS,
  GatewayEpochTracker,
  gatewayEpochTracker,
  getCommandFirmwareSupport,
  IDEMPOTENT_COMMANDS,
  PacketDiagnosticsTracker,
  packetDiagnosticsTracker,
} from '../src/modules/devices/device-protocol.js';
import { ingestTelemetrySchema } from '../src/modules/devices/devices.schemas.js';
import {
  authenticateIngestRequest,
  getDeviceDiagnostics,
  handleIngestCommandAck,
  handleIngestHeartbeat,
  ingestSamples,
  ingestTelemetry,
  registerDevice,
  sendDeviceCommand,
} from '../src/modules/devices/devices.service.js';
import {
  attachHardwareWebSocketServer,
  closeAllHardwareWsConnections,
  decodeEsp32BinaryFrames,
  decodeEsp32BinaryStream,
  extractWsDeviceApiKey,
  handleUpgrade,
} from '../src/modules/devices/hardware.ws.js';
import { realtimeBus } from '../src/modules/realtime/realtime.bus.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const SIMULATOR_MODULE_URL = pathToFileURL(
  path.resolve(REPO_ROOT, 'tools/dep4c/hardware_simulator.mjs'),
).href;
const REPLAY_MODULE_URL = pathToFileURL(
  path.resolve(REPO_ROOT, 'tools/dep4c/eeg_replay.mjs'),
).href;
const CLIENT_HW_UTILS_PATH = path.resolve(
  REPO_ROOT,
  'client/src/features/eeg/hardwareUtils.ts',
);
const CLIENT_TYPES_PATH = path.resolve(REPO_ROOT, 'client/src/api/types.ts');
const PROTOCOL_CONTRACT_PATH = path.resolve(REPO_ROOT, 'tools/dep4c/protocol_contract.json');

const SYNTHETIC_KEY_A = 'dep4c-synthetic-device-key-a-9001';
const SYNTHETIC_KEY_B = 'dep4c-synthetic-device-key-b-9002';
const SYNTHETIC_NODERED_SECRET = 'dep4c-synthetic-nodered-secret-01';

// ---------------------------------------------------------------------------
// Dynamic external module loaders (keeps TypeScript rootDir="." happy)
// ---------------------------------------------------------------------------

interface RngFn {
  (): number;
  float(min?: number, max?: number): number;
  int(min: number, max: number): number;
  normal(mean?: number, std?: number): number;
}

interface SimulatedDeviceInstance {
  deviceCode: string;
  connected: boolean;
  authenticated: boolean;
  sessionId: string | null;
  sessionSeq: number;
  sessionReplaced: boolean;
  autoReconnectSuppressed: boolean;
  lastCloseCode: number | null;
  lastCloseReason: string | null;
  lastError: string | null;
  cmdDedupRing: Array<{ commandId: string; command: string; status: string; detail: string }>;
  commandHistory: Array<Record<string, unknown>>;
  reconnectHistory: Array<Record<string, unknown>>;
  stats: Record<string, number>;
  connect(): Promise<Record<string, unknown>>;
  disconnect(opts?: { graceful?: boolean }): Promise<void>;
  reconnect(opts?: { force?: boolean }): Promise<{ reconnected: boolean; reason?: string }>;
  setAckMode(mode: string): void;
  sendHeartbeat(opts?: { sessionSeq?: number; gatewayBootId?: string }): { sent: boolean };
  sendTelemetry(scenario?: string, overrides?: Record<string, unknown>): Record<string, unknown>;
  sendBinaryFrame(
    frameOrSamples: Buffer | number[][],
    opts?: { splitSizes?: number[] | null; corruptPrefix?: boolean; injectNaN?: boolean },
  ): Promise<Buffer>;
  getDiagnostics(): Record<string, unknown>;
}

interface SimulatorModule {
  CMD_DEDUP_RING_SIZE: number;
  ESP32_FRAME_SIZE: number;
  PROTOCOL_CONTRACT: Record<string, unknown>;
  createRng(seed?: number): RngFn;
  build197BFrame(
    samples6x8: number[][],
    opts?: { corruptPrefix?: boolean; corruptTrailer?: boolean; injectNaN?: boolean; allowNonFinite?: boolean },
  ): Buffer;
  fragmentBuffer(buf: Buffer, chunkSizes: number[]): Buffer[];
  createSimulatedTelemetry(opts?: Record<string, unknown>): Record<string, unknown>;
  generateSyntheticEegSamples(framesCount?: number, opts?: Record<string, unknown>): number[][];
  SimulatedDevice: new (opts?: Record<string, unknown>) => SimulatedDeviceInstance;
  SimulatorFleet: new () => {
    addDevice(opts: Record<string, unknown> | SimulatedDeviceInstance): SimulatedDeviceInstance;
    getDevice(code: string): SimulatedDeviceInstance | undefined;
    connectAll(): Promise<Array<Record<string, unknown>>>;
    disconnectAll(opts?: { graceful?: boolean }): Promise<void>;
    sendInterleavedBinaryChunks(
      entries: Array<{ deviceCode: string; frame?: Buffer; samples6x8?: number[][]; splitSizes?: number[] }>,
    ): Promise<void>;
    getFleetDiagnostics(): Array<Record<string, unknown>>;
  };
}

interface ReplayParsedResult {
  replay: boolean;
  simulated: boolean;
  source: string;
  fixtureName: string;
  fixtureSha256: string;
  nominalSampleRateHz: number;
  effectiveSampleRateHz: number;
  decimationFactor: number;
  rowCount: number;
  channelCount: number;
  rows: number[][];
  clinicalInterpretation: null;
}

interface ReplayModule {
  REPO_FIXTURES: Record<string, { relativePath: string; expectedRateHz: number; format: string }>;
  computeDecimationFactor(nominalRateHz: number): number;
  parseAndValidateEegCsv(
    csvText: string,
    opts?: { expectedRateHz?: number; minRows?: number; fixtureName?: string },
  ): ReplayParsedResult;
  loadRepoFixture(
    fixtureNameOrPath: string,
    opts?: { expectedRateHz?: number; minRows?: number },
  ): ReplayParsedResult;
  chunkTo197BFrames(
    parsed: ReplayParsedResult,
    opts?: { maxFrames?: number; applyDecimation?: boolean },
  ): {
    replay: boolean;
    simulated: boolean;
    source: string;
    fixtureSha256: string;
    nominalSampleRateHz: number;
    effectiveSampleRateHz: number;
    decimationFactor: number;
    frames: Buffer[];
    frameCount: number;
    samplesEncoded: number;
    clinicalInterpretation: null;
  };
  serializeCanonical8ChCsv(parsed: ReplayParsedResult, opts?: { maxRows?: number }): string;
  replayToQeegApi(
    parsed: ReplayParsedResult,
    opts?: {
      apiUrl?: string;
      headers?: Record<string, string>;
      fetchImpl?: typeof fetch;
      maxRows?: number;
    },
  ): Promise<{
    replay: boolean;
    simulated: boolean;
    source: string;
    fixtureSha256: string;
    ok: boolean;
    httpStatus: number;
    provenance: string;
    degraded: boolean;
    engineSource: string | null;
    clinicalInterpretation: null;
  }>;
}

interface ClientHwUtilsModule {
  validateTelemetryPayload(raw: unknown):
    | { valid: true; data: Record<string, unknown> }
    | { valid: false; errors: string[] };
}

async function loadSimulator(): Promise<SimulatorModule> {
  return (await import(SIMULATOR_MODULE_URL)) as SimulatorModule;
}

async function loadReplay(): Promise<ReplayModule> {
  return (await import(REPLAY_MODULE_URL)) as ReplayModule;
}

async function loadClientHwUtils(): Promise<ClientHwUtilsModule> {
  return (await import(/* @vite-ignore */ CLIENT_HW_UTILS_PATH)) as ClientHwUtilsModule;
}

// ---------------------------------------------------------------------------
// Test Helpers & Mocks
// ---------------------------------------------------------------------------

class MockWsDuplex extends EventEmitter {
  public writable = true;
  public destroyed = false;
  public readonly writtenChunks: Buffer[] = [];

  public write(chunk: string | Buffer): boolean {
    if (this.destroyed || !this.writable) return false;
    this.writtenChunks.push(
      typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk),
    );
    return true;
  }

  public end(chunk?: string | Buffer): this {
    if (chunk !== undefined) {
      this.write(chunk);
    }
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

  public getRawText(): string {
    return Buffer.concat(this.writtenChunks).toString('utf8');
  }

  public pushClientFrame(opcode: number, data: string | Buffer): void {
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const len = payload.length;
    const mask = [0x21, 0x43, 0x65, 0x87] as const;
    let hdrLen = 2;
    if (len >= 126 && len < 65536) hdrLen = 4;
    else if (len >= 65536) hdrLen = 10;

    const frame = Buffer.allocUnsafe(hdrLen + 4 + len);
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
    frame[hdrLen] = mask[0];
    frame[hdrLen + 1] = mask[1];
    frame[hdrLen + 2] = mask[2];
    frame[hdrLen + 3] = mask[3];
    for (let i = 0; i < len; i++) {
      frame[hdrLen + 4 + i] = payload[i]! ^ mask[i & 3]!;
    }
    this.emit('data', frame);
  }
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
  const now = new Date('2026-12-27T00:00:00.000Z');
  return {
    id: '00000000-0000-4000-8000-000000000401',
    ownerId: 'owner-dep4c-1',
    deviceCode: 'SIM-DEP4C.A',
    name: 'Dep4c Simulator Unit A',
    model: 'ESP32_ADS1299_V3',
    firmwareVersion: 'V3.0.0-SIM',
    montage: 'neurolink6',
    sampleRateSps: 500,
    pgaGain: 24,
    apiKeyHash: sha256(SYNTHETIC_KEY_A),
    apiKeyPrefix: SYNTHETIC_KEY_A.slice(0, 14),
    status: 'OFFLINE',
    connectionSource: 'NONE',
    ipAddress: '127.0.0.1',
    lastSeenAt: now,
    lastBatteryMv: 3920,
    lastBatteryPct: 88,
    lastAiState: 'NORMAL',
    lastAiRfProb: 0.05,
    lastAiBsi: 0.06,
    lastAiDar: 1.15,
    lastLeadOffMask: 0,
    sdRecording: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function mockPrismaDeviceStore(devices: HardwareDevice[]) {
  const byId = new Map(devices.map((d) => [d.id, { ...d }]));
  const telemetryLogs: Array<Record<string, unknown>> = [];

  vi.spyOn(prisma.hardwareDevice, 'findUnique').mockImplementation((async (args: {
    where: { id?: string; deviceCode?: string };
  }) => {
    if (args.where.id) {
      const found = byId.get(args.where.id);
      return found ? { ...found } : null;
    }
    if (args.where.deviceCode) {
      for (const dev of byId.values()) {
        if (dev.deviceCode === args.where.deviceCode) return { ...dev };
      }
    }
    return null;
  }) as unknown as typeof prisma.hardwareDevice.findUnique);

  vi.spyOn(prisma.hardwareDevice, 'findFirst').mockImplementation((async (args?: {
    where?: { apiKeyHash?: string; id?: string; deviceCode?: string };
  }) => {
    for (const dev of byId.values()) {
      if (args?.where?.apiKeyHash !== undefined && dev.apiKeyHash !== args.where.apiKeyHash) continue;
      if (args?.where?.id !== undefined && dev.id !== args.where.id) continue;
      if (args?.where?.deviceCode !== undefined && dev.deviceCode !== args.where.deviceCode) continue;
      return { ...dev };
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

  vi.spyOn(prisma.hardwareDevice, 'updateMany').mockImplementation((async (args: {
    where?: { id?: string };
    data: Partial<HardwareDevice>;
  }) => {
    let count = 0;
    for (const [id, dev] of byId.entries()) {
      if (!args.where?.id || dev.id === args.where.id) {
        byId.set(id, { ...dev, ...args.data, updatedAt: new Date() });
        count += 1;
      }
    }
    return { count };
  }) as unknown as typeof prisma.hardwareDevice.updateMany);

  vi.spyOn(prisma.deviceTelemetryLog, 'create').mockImplementation((async (args: {
    data: Record<string, unknown>;
  }) => {
    const row = { id: `tlog-${telemetryLogs.length + 1}`, ...args.data };
    telemetryLogs.push(row);
    return row;
  }) as unknown as typeof prisma.deviceTelemetryLog.create);

  vi.spyOn(prisma.deviceTelemetryLog, 'findFirst').mockImplementation((async (args?: {
    where?: { deviceId?: string };
  }) => {
    const matches = telemetryLogs.filter(
      (r) => !args?.where?.deviceId || r.deviceId === args.where.deviceId,
    );
    return matches.length > 0 ? matches[matches.length - 1] : null;
  }) as unknown as typeof prisma.deviceTelemetryLog.findFirst);

  vi.spyOn(prisma.deviceTelemetryLog, 'findMany').mockResolvedValue([]);
  vi.spyOn(prisma.deviceRecordingSession, 'findFirst').mockResolvedValue(
    null as unknown as DeviceRecordingSession,
  );
  vi.spyOn(prisma.deviceAlert, 'findFirst').mockResolvedValue(null as unknown as DeviceAlert);
  vi.spyOn(prisma.deviceAlert, 'create').mockImplementation((async (args: {
    data: Record<string, unknown>;
  }) => ({
    id: `alert-${Date.now()}`,
    acknowledged: false,
    acknowledgedAt: null,
    createdAt: new Date(),
    ...args.data,
  })) as unknown as typeof prisma.deviceAlert.create);

  vi.spyOn(prisma, '$transaction').mockImplementation((async (arg: unknown) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    if (typeof arg === 'function') return arg(prisma);
    return arg;
  }) as unknown as typeof prisma.$transaction);

  return { byId, telemetryLogs, updateSpy };
}

function buildValid197BFrame(fill = 12.5): Buffer {
  const buf = Buffer.alloc(197);
  buf[0] = 0xa5;
  buf[1] = 0xc2;
  buf[2] = 0x11;
  buf[3] = 0xd3;
  for (let s = 0; s < 6; s++) {
    for (let ch = 0; ch < 8; ch++) {
      buf.writeFloatLE(fill + s * 0.1 + ch * 0.01, 4 + (s * 8 + ch) * 4);
    }
  }
  buf[196] = 0x5a;
  return buf;
}

async function startLoopbackWsServer(): Promise<{
  server: http.Server;
  wsUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  attachHardwareWebSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral loopback port');
  }
  return {
    server,
    wsUrl: `ws://127.0.0.1:${addr.port}/ws/hardware`,
    close: async () => {
      closeAllHardwareWsConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

afterEach(() => {
  closeAllHardwareWsConnections();
  gatewayEpochTracker.reset();
  packetDiagnosticsTracker.reset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Phase 5D-DEP-4C Wave 3 — Hardware Infra Unit & Contract Suite (No PG)', () => {
  // -------------------------------------------------------------------------
  // 1. Simulator unit tests
  // -------------------------------------------------------------------------
  describe('1. Hardware Simulator (RNG determinism, multi-device identities, scenarios, provenance)', () => {
    it('createRng is strictly deterministic per seed and diverges across seeds', async () => {
      const sim = await loadSimulator();
      const rngA1 = sim.createRng(2026);
      const rngA2 = sim.createRng(2026);
      const rngB = sim.createRng(9999);

      const seqA1 = [rngA1(), rngA1.int(1, 50), rngA1.float(-5, 5), rngA1.normal(0, 2)];
      const seqA2 = [rngA2(), rngA2.int(1, 50), rngA2.float(-5, 5), rngA2.normal(0, 2)];
      const seqB = [rngB(), rngB.int(1, 50), rngB.float(-5, 5), rngB.normal(0, 2)];

      expect(seqA1).toEqual(seqA2);
      expect(seqA1).not.toEqual(seqB);
    });

    it('supports multi-device identities in SimulatorFleet and rejects invalid device codes', async () => {
      const sim = await loadSimulator();
      const fleet = new sim.SimulatorFleet();
      const devA = fleet.addDevice({
        deviceCode: 'sim-dep4c.a',
        deviceKey: SYNTHETIC_KEY_A,
        nominalRateSps: 2000,
      });
      const devB = fleet.addDevice({
        deviceCode: 'SIM-DEP4C.B',
        deviceKey: SYNTHETIC_KEY_B,
        nominalRateSps: 500,
      });

      expect(devA.deviceCode).toBe('SIM-DEP4C.A');
      expect(devB.deviceCode).toBe('SIM-DEP4C.B');
      expect(fleet.getDevice('sim-dep4c.b')).toBe(devB);
      expect(fleet.getFleetDiagnostics()).toHaveLength(2);
      expect(
        fleet.getFleetDiagnostics().every((d) => d.simulated === true && d.source === 'SIMULATOR'),
      ).toBe(true);

      expect(() => new sim.SimulatedDevice({ deviceCode: '!INVALID', deviceKey: SYNTHETIC_KEY_A })).toThrow();
      expect(() => new sim.SimulatedDevice({ deviceCode: 'X', deviceKey: SYNTHETIC_KEY_A })).toThrow();
    });

    it('generates normal, low_battery, lead_off, stroke_alert, and high_dar scenarios tagged simulated:true & source:SIMULATOR', async () => {
      const sim = await loadSimulator();

      const normal = sim.createSimulatedTelemetry({
        deviceCode: 'NL-SIM-01',
        scenario: 'normal',
        rng: sim.createRng(1),
      });
      expect(normal).toMatchObject({
        deviceCode: 'NL-SIM-01',
        ai_state: 'NORMAL',
        loff_p: 0,
        simulated: true,
        source: 'SIMULATOR',
      });

      const lowBat = sim.createSimulatedTelemetry({
        deviceCode: 'NL-SIM-01',
        scenario: 'low_battery',
        rng: sim.createRng(2),
      });
      expect([3300, 3400]).toContain(lowBat.vbat_mv);
      expect([7, 12]).toContain(lowBat.bat_pct);
      expect(lowBat.simulated).toBe(true);
      expect(lowBat.source).toBe('SIMULATOR');

      const leadOff = sim.createSimulatedTelemetry({
        deviceCode: 'NL-SIM-01',
        scenario: 'lead_off',
        rng: sim.createRng(3),
      });
      expect(leadOff).toMatchObject({
        loff_p: 0x05,
        loff_n: 0x03,
        ai_usable_ch: 5,
        simulated: true,
        source: 'SIMULATOR',
      });

      const stroke = sim.createSimulatedTelemetry({
        deviceCode: 'NL-SIM-01',
        scenario: 'stroke_alert',
        rng: sim.createRng(4),
      });
      expect(stroke.ai_state).toBe('STROKE_ALERT');
      expect(Number(stroke.ai_rf_prob)).toBeGreaterThanOrEqual(0.88);
      expect(Number(stroke.ai_dar)).toBeGreaterThanOrEqual(4.1);
      expect(stroke.simulated).toBe(true);
      expect(stroke.source).toBe('SIMULATOR');

      const highDar = sim.createSimulatedTelemetry({
        deviceCode: 'NL-SIM-01',
        scenario: 'high_dar',
        rng: sim.createRng(5),
      });
      expect(highDar.ai_state).toBe('STROKE_ALERT');
      expect(Number(highDar.ai_dar)).toBeGreaterThan(100);
      expect(highDar.simulated).toBe(true);
      expect(highDar.source).toBe('SIMULATOR');

      const eegRows = sim.generateSyntheticEegSamples(2, { scenario: 'stroke_alert', rng: sim.createRng(7) });
      expect(eegRows).toHaveLength(12);
      const frame = sim.build197BFrame(eegRows.slice(0, 6));
      expect(frame.length).toBe(197);
      expect([...frame.subarray(0, 4)]).toEqual([0xa5, 0xc2, 0x11, 0xd3]);
      expect(frame[196]).toBe(0x5a);
      expect(decodeEsp32BinaryFrames(frame)).toHaveLength(6);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Auth tests
  // -------------------------------------------------------------------------
  describe('2. WebSocket & Ingest Auth (headers, banned query keys, invalid & mismatch)', () => {
    it('accepts valid x-device-code + x-device-key upgrade and first-frame auth', async () => {
      const devA = makeDevice({ id: 'dev-auth-a', deviceCode: 'SIM-DEP4C.A' });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware', {
          'x-device-code': 'sim-dep4c.a',
          'x-device-key': SYNTHETIC_KEY_A,
        }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(sock.destroyed).toBe(false);
      expect(sock.getRawText()).toContain('HTTP/1.1 101 Switching Protocols');

      sock.pushClientFrame(
        0x01,
        JSON.stringify({ type: 'auth', deviceCode: 'SIM-DEP4C.A', deviceKey: SYNTHETIC_KEY_A }),
      );
      expect(sock.getRawText()).toContain('"type":"auth_result"');
      expect(sock.getRawText()).toContain('"ok":true');
    });

    it('rejects ?token=, ?key=, and ?apiKey= with 401 QUERY_KEY_AUTH_DISABLED', async () => {
      for (const param of ['token', 'key', 'apiKey']) {
        const req = createUpgradeReq(`/ws/hardware?${param}=leaked-secret`, {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': SYNTHETIC_KEY_A,
        });
        const extracted = extractWsDeviceApiKey(req, new URL(req.url!, 'http://localhost'));
        expect(extracted).toEqual({
          ok: false,
          status: 401,
          reason: 'Unauthorized',
          code: 'QUERY_KEY_AUTH_DISABLED',
        });

        const sock = new MockWsDuplex();
        await handleUpgrade(req, sock as unknown as Duplex, Buffer.alloc(0));
        expect(sock.destroyed).toBe(true);
        expect(sock.getRawText()).toContain('HTTP/1.1 401 Unauthorized');
        expect(sock.getRawText()).toContain('QUERY_KEY_AUTH_DISABLED');
      }
    });

    it('rejects invalid credentials and device identity mismatches across WS & ingest auth', async () => {
      const devA = makeDevice({
        id: 'dev-auth-a',
        deviceCode: 'SIM-DEP4C.A',
        apiKeyHash: sha256(SYNTHETIC_KEY_A),
      });
      const devB = makeDevice({
        id: 'dev-auth-b',
        deviceCode: 'SIM-DEP4C.B',
        apiKeyHash: sha256(SYNTHETIC_KEY_B),
      });
      mockPrismaDeviceStore([devA, devB]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      // Invalid key
      const badSock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware', {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': 'wrong-synthetic-key-xyz',
        }),
        badSock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(badSock.destroyed).toBe(true);
      expect(badSock.getRawText()).toContain('401 Unauthorized');
      expect(badSock.getRawText()).toContain('DEVICE_AUTH_FAILED');

      // Key belonging to B used to authenticate A -> 401 + diagnostics records DEVICE_IDENTITY_MISMATCH
      const mismatchSock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware', {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': SYNTHETIC_KEY_B,
        }),
        mismatchSock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(mismatchSock.destroyed).toBe(true);
      expect(mismatchSock.getRawText()).toContain('DEVICE_AUTH_FAILED');
      expect(packetDiagnosticsTracker.getDiagnostics('SIM-DEP4C.A').authFailedCount).toBeGreaterThanOrEqual(2);

      // Query deviceCode vs x-device-code mismatch -> 400 INVALID_DEVICE_CODE
      const headerQueryMismatchSock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=SIM-DEP4C.B', {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': SYNTHETIC_KEY_A,
        }),
        headerQueryMismatchSock as unknown as Duplex,
        Buffer.alloc(0),
      );
      expect(headerQueryMismatchSock.destroyed).toBe(true);
      expect(headerQueryMismatchSock.getRawText()).toContain('400 Bad Request');
      expect(headerQueryMismatchSock.getRawText()).toContain('INVALID_DEVICE_CODE');

      // First-frame auth mismatch -> DEVICE_IDENTITY_MISMATCH
      const frameMismatchSock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware', {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': SYNTHETIC_KEY_A,
        }),
        frameMismatchSock as unknown as Duplex,
        Buffer.alloc(0),
      );
      frameMismatchSock.pushClientFrame(
        0x01,
        JSON.stringify({ type: 'auth', deviceCode: 'SIM-DEP4C.B', deviceKey: SYNTHETIC_KEY_A }),
      );
      expect(frameMismatchSock.getRawText()).toContain('DEVICE_IDENTITY_MISMATCH');
      expect(frameMismatchSock.writable).toBe(false);
      expect(Buffer.concat(frameMismatchSock.writtenChunks)).toSatisfy((buf: Buffer) =>
        buf.includes(Buffer.from([0x0f, 0xa3])) || buf.toString('utf8').includes('DEVICE_IDENTITY_MISMATCH'),
      );

      // HTTP ingest deviceKey mismatch against deviceCodeHint
      await expect(
        authenticateIngestRequest({
          deviceKey: SYNTHETIC_KEY_B,
          deviceCodeHint: 'SIM-DEP4C.A',
        }),
      ).rejects.toThrow(/does not match/i);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Packet framing tests
  // -------------------------------------------------------------------------
  describe('3. 197B Binary Packet Framing, Resync & Non-Finite Rejection', () => {
    it('decodes cross-WS-frame split chunks cleanly without losing samples', () => {
      const f1 = buildValid197BFrame(10);
      const f2 = buildValid197BFrame(20);
      const combined = Buffer.concat([f1, f2]);

      const c1 = combined.subarray(0, 73);
      const c2 = combined.subarray(73, 210);
      const c3 = combined.subarray(210);

      const r1 = decodeEsp32BinaryStream(Buffer.alloc(0), c1);
      expect(r1.samples).toHaveLength(0);
      expect(r1.nextRemainder.length).toBe(73);

      const r2 = decodeEsp32BinaryStream(r1.nextRemainder, c2);
      expect(r2.samples).toHaveLength(6);
      expect(r2.nextRemainder.length).toBe(210 - 197);

      const r3 = decodeEsp32BinaryStream(r2.nextRemainder, c3);
      expect(r3.samples).toHaveLength(6);
      expect(r3.nextRemainder.length).toBe(0);
      expect(r3.skippedBytes).toBe(0);
      expect(r3.nonFiniteFrames).toBe(0);
    });

    it('resyncs after junk prefix bytes, increments recordResync, and rejects NaN/Infinity with NON_FINITE_FLOAT32 (no 0 coercion)', async () => {
      const junk = Buffer.from([0xde, 0xad, 0xa5, 0x00, 0xbe, 0xef]); // includes false 0xA5
      const valid = buildValid197BFrame(15);
      const nanFrame = buildValid197BFrame(15);
      nanFrame.writeFloatLE(Number.NaN, 4);
      const infFrame = buildValid197BFrame(15);
      infFrame.writeFloatLE(Number.POSITIVE_INFINITY, 8);
      const negInfFrame = buildValid197BFrame(15);
      negInfFrame.writeFloatLE(Number.NEGATIVE_INFINITY, 12);

      // Direct decoder assertions
      const decoded = decodeEsp32BinaryStream(
        Buffer.alloc(0),
        Buffer.concat([junk, valid, nanFrame, infFrame, negInfFrame]),
      );
      expect(decoded.skippedBytes).toBe(junk.length);
      expect(decoded.nonFiniteFrames).toBe(3);
      expect(decoded.samples).toHaveLength(6); // Only the 1 valid frame, NEVER 0-coerced samples!
      expect(decoded.samples[0]![0]).toBeCloseTo(15, 2);

      // End-to-end WS binary handler -> PacketDiagnosticsTracker assertions
      const devA = makeDevice({ id: 'dev-frame-a', deviceCode: 'SIM-DEP4C.A' });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware', {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': SYNTHETIC_KEY_A,
        }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );

      // Send junk + NaN frame first -> zero samples ingested, NON_FINITE_FLOAT32 + resync recorded
      sock.pushClientFrame(0x02, Buffer.concat([junk, nanFrame]));
      await new Promise((r) => setTimeout(r, 20));

      const diagAfterNan = packetDiagnosticsTracker.getDiagnostics('SIM-DEP4C.A');
      expect(diagAfterNan.resyncCount).toBeGreaterThanOrEqual(1);
      expect(diagAfterNan.resyncSkippedBytes).toBeGreaterThanOrEqual(junk.length);
      expect(diagAfterNan.nonFiniteFrameCount).toBe(1);
      expect(diagAfterNan.validationFailureCount).toBe(1);
      expect(diagAfterNan.lastValidationFailureReason).toBe('NON_FINITE_FLOAT32');
      expect(diagAfterNan.failureReasons.NON_FINITE_FLOAT32).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Heartbeat / session stale guards
  // -------------------------------------------------------------------------
  describe('4. Heartbeat & Session Stale Guards (gatewayBootId / sessionSeq)', () => {
    it('GatewayEpochTracker + ingestTelemetry + ingestSamples + handleIngestHeartbeat reject stale boots & seq regressions', async () => {
      const tracker = new GatewayEpochTracker();
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-1', gatewayBootId: 'boot-1', sessionSeq: 1 })).toEqual({
        ok: true,
        bootRank: 1,
      });
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-1', gatewayBootId: 'boot-2', sessionSeq: 1 })).toEqual({
        ok: true,
        bootRank: 2,
      });
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-1', gatewayBootId: 'boot-1', sessionSeq: 5 })).toEqual({
        ok: false,
        reason: 'STALE_SESSION',
        detail: 'STALE_GENERATION',
      });
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-1', gatewayBootId: 'boot-2', sessionSeq: 0 })).toEqual({
        ok: false,
        reason: 'STALE_SESSION',
        detail: 'STALE_SESSION_SEQ',
      });

      const devA = makeDevice({ id: 'dev-epoch-a', deviceCode: 'SIM-DEP4C.A' });
      const { telemetryLogs } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      // Boot 1 -> Boot 2
      const hb1 = await handleIngestHeartbeat({
        deviceCode: 'SIM-DEP4C.A',
        status: 'ONLINE',
        gatewayBootId: 'gw-boot-old',
        sessionSeq: 1,
      });
      expect(hb1.ignored).toBeUndefined();

      const hb2 = await handleIngestHeartbeat({
        deviceCode: 'SIM-DEP4C.A',
        status: 'ONLINE',
        gatewayBootId: 'gw-boot-new',
        sessionSeq: 2,
      });
      expect(hb2.ignored).toBeUndefined();

      // Stale boot on ingestTelemetry -> ignored, no telemetry row created
      const staleTel = await ingestTelemetry({
        deviceCode: 'SIM-DEP4C.A',
        gatewayBootId: 'gw-boot-old',
        sessionSeq: 99,
        telemetry: { vbat_mv: 3200, sps: 500 },
      });
      expect(staleTel).toMatchObject({
        ok: true,
        ignored: true,
        reason: 'STALE_SESSION',
        detail: 'STALE_GENERATION',
      });
      expect(telemetryLogs).toHaveLength(0);

      // Seq regression on current boot in ingestTelemetry -> ignored
      const regressTel = await ingestTelemetry({
        deviceCode: 'SIM-DEP4C.A',
        gatewayBootId: 'gw-boot-new',
        sessionSeq: 1,
        telemetry: { vbat_mv: 3200, sps: 500 },
      });
      expect(regressTel).toMatchObject({
        ok: true,
        ignored: true,
        reason: 'STALE_SESSION',
        detail: 'STALE_SESSION_SEQ',
      });
      expect(telemetryLogs).toHaveLength(0);

      // Stale boot on ingestSamples -> ignored, 0 samples ingested
      const staleSamples = await ingestSamples({
        deviceCode: 'SIM-DEP4C.A',
        gatewayBootId: 'gw-boot-old',
        sessionSeq: 100,
        samples: [[1, 2, 3, 4, 5, 6, 7, 8]],
      });
      expect(staleSamples).toMatchObject({
        ok: true,
        ignored: true,
        reason: 'STALE_SESSION',
        detail: 'STALE_GENERATION',
        samplesIngested: 0,
      });

      // Seq regression on ingestSamples -> ignored
      const regressSamples = await ingestSamples({
        deviceCode: 'SIM-DEP4C.A',
        gatewayBootId: 'gw-boot-new',
        sessionSeq: 1,
        samples: [[1, 2, 3, 4, 5, 6, 7, 8]],
      });
      expect(regressSamples).toMatchObject({
        ok: true,
        ignored: true,
        reason: 'STALE_SESSION',
        detail: 'STALE_SESSION_SEQ',
        samplesIngested: 0,
      });
    });
  });

  // -------------------------------------------------------------------------
  // 5. Command lifecycle & compatibility tests
  // -------------------------------------------------------------------------
  describe('5. Command Lifecycle, Compatibility, 8-Slot Dedup & Session Replaced (4001)', () => {
    it('distinguishes FIRMWARE_CONFIRMED_COMMANDS from gateway-only IDEMPOTENT_COMMANDS', () => {
      expect(FIRMWARE_CONFIRMED_COMMANDS.has('REC_START')).toBe(true);
      expect(FIRMWARE_CONFIRMED_COMMANDS.has('RATE')).toBe(true);
      expect(FIRMWARE_CONFIRMED_COMMANDS.has('WIFI_SET')).toBe(true);
      expect(IDEMPOTENT_COMMANDS.has('STATUS')).toBe(true);
      expect(FIRMWARE_CONFIRMED_COMMANDS.has('STATUS')).toBe(false);

      expect(getCommandFirmwareSupport('REC_START')).toEqual({
        firmwareSupported: true,
        idempotent: false,
        category: 'recording',
      });
      expect(getCommandFirmwareSupport('RATE 2000')).toEqual({
        firmwareSupported: true,
        idempotent: false,
        category: 'acquisition',
      });
      expect(getCommandFirmwareSupport('STATUS')).toEqual({
        firmwareSupported: false,
        idempotent: true,
        category: 'legacy_gateway',
      });
      expect(getCommandFirmwareSupport('UNKNOWN_CMD_99')).toEqual({
        firmwareSupported: false,
        idempotent: false,
        category: 'unsupported',
      });
    });

    it('exercises SimulatedDevice ack|fail|timeout|duplicate|late|wrong_device, 8-slot dedup & 4001 session_replaced over loopback WS', async () => {
      const sim = await loadSimulator();
      const devA = makeDevice({
        id: '00000000-0000-4000-8000-000000000411',
        deviceCode: 'SIM-DEP4C.A',
        sdRecording: false,
      });
      const { byId } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const loop = await startLoopbackWsServer();
      const simDev = new sim.SimulatedDevice({
        url: loop.wsUrl,
        deviceCode: 'SIM-DEP4C.A',
        deviceKey: SYNTHETIC_KEY_A,
        ackMode: 'ack',
      });

      try {
        await simDev.connect();

        // 1) ack mode -> REC_START -> ACKNOWLEDGED + sdRecording=true
        const cmdAck = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'REC_START');
        expect(cmdAck.status).toBe('SENT');
        await new Promise((r) => setTimeout(r, 60));
        expect(commandTracker.get(cmdAck.commandId)?.status).toBe('ACKNOWLEDGED');
        expect(byId.get(devA.id)?.sdRecording).toBe(true);

        // 2) fail mode -> FAILED (DEVICE_NACK)
        simDev.setAckMode('fail');
        const cmdFail = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'MKR');
        await new Promise((r) => setTimeout(r, 60));
        expect(commandTracker.get(cmdFail.commandId)?.status).toBe('FAILED');
        expect(commandTracker.get(cmdFail.commandId)?.errorCode).toBe('DEVICE_NACK');

        // 3) duplicate mode -> accepts 1st ACK, remains ACKNOWLEDGED even with 2nd ACK sent
        simDev.setAckMode('duplicate');
        const prevAcks = simDev.stats.acksSent ?? 0;
        const cmdDup = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'AI');
        await new Promise((r) => setTimeout(r, 60));
        expect(commandTracker.get(cmdDup.commandId)?.status).toBe('ACKNOWLEDGED');
        expect((simDev.stats.acksSent ?? 0) - prevAcks).toBe(2);

        // 4) wrong_device mode -> ACK with WRONG-DEV-999 rejected, command remains SENT until swept
        simDev.setAckMode('wrong_device');
        const cmdWrong = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'PWR');
        await new Promise((r) => setTimeout(r, 60));
        expect(commandTracker.get(cmdWrong.commandId)?.status).toBe('SENT');
        commandTracker.sweepTimeouts(Date.now() + 60_000);
        expect(commandTracker.get(cmdWrong.commandId)?.status).toBe('TIMEOUT');

        // 5) timeout mode -> ignored by SimulatedDevice -> TIMEOUT
        simDev.setAckMode('timeout');
        const cmdTimeout = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'SD_LIST');
        await new Promise((r) => setTimeout(r, 40));
        expect(commandTracker.get(cmdTimeout.commandId)?.status).toBe('SENT');
        commandTracker.sweepTimeouts(Date.now() + 60_000);
        expect(commandTracker.get(cmdTimeout.commandId)?.status).toBe('TIMEOUT');

        // 6) late mode -> sweep TIMEOUT first, then late ACK arrives -> LATE_ACK recorded, stays TIMEOUT
        simDev.setAckMode('late');
        (simDev as unknown as { lateAckDelayMs: number }).lateAckDelayMs = 80;
        const cmdLate = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'WIFI_STATUS');
        commandTracker.sweepTimeouts(Date.now() + 60_000);
        expect(commandTracker.get(cmdLate.commandId)?.status).toBe('TIMEOUT');
        await new Promise((r) => setTimeout(r, 140));
        expect(commandTracker.get(cmdLate.commandId)?.status).toBe('TIMEOUT');
        expect(commandTracker.get(cmdLate.commandId)?.lateAckAt).toBeTypeOf('number');

        // 7) 8-slot dedup ring on SimulatedDevice
        simDev.setAckMode('ack');
        simDev.cmdDedupRing.length = 0;
        simDev.stats.dedupHits = 0;
        const pushServerCmd = (id: string, cmd: string) =>
          (simDev as unknown as { socket: Duplex }).socket.push?.(Buffer.alloc(0));
        void pushServerCmd;
        const dedupTracker = new CommandTracker();
        // Send 8 distinct commands via raw WS frames from server side or sendDeviceCommand
        const sentIds: string[] = [];
        for (let i = 0; i < sim.CMD_DEDUP_RING_SIZE; i++) {
          const r = await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'MKR');
          sentIds.push(r.commandId);
        }
        await new Promise((r) => setTimeout(r, 80));
        expect(simDev.cmdDedupRing).toHaveLength(8);
        // Replay first commandId -> hits 8-slot dedup ring
        const firstId = sentIds[0]!;
        const { sendStructuredCommandToWsDevice } = await import(
          '../src/modules/devices/hardware.ws.js'
        );
        sendStructuredCommandToWsDevice(devA.id, {
          type: 'cmd',
          commandId: firstId,
          deviceCode: devA.deviceCode,
          command: 'MKR',
        });
        await new Promise((r) => setTimeout(r, 40));
        expect(simDev.stats.dedupHits).toBe(1);
        // Send a 9th command -> evicts firstId from 8-slot ring
        await sendDeviceCommand(devA.ownerId, 'USER', devA.id, 'MKR');
        await new Promise((r) => setTimeout(r, 40));
        expect(simDev.cmdDedupRing).toHaveLength(8);
        expect(simDev.cmdDedupRing.some((e) => e.commandId === firstId)).toBe(false);
        // Replay firstId again -> evicted, so dedupHits stays 1
        sendStructuredCommandToWsDevice(devA.id, {
          type: 'cmd',
          commandId: firstId,
          deviceCode: devA.deviceCode,
          command: 'MKR',
        });
        await new Promise((r) => setTimeout(r, 40));
        expect(simDev.stats.dedupHits).toBe(1);

        // 8) session_replaced / close 4001 immediately suppresses reconnect loop
        const simReplacement = new sim.SimulatedDevice({
          url: loop.wsUrl,
          deviceCode: 'SIM-DEP4C.A',
          deviceKey: SYNTHETIC_KEY_A,
        });
        await simReplacement.connect();
        await new Promise((r) => setTimeout(r, 60));

        expect(simDev.sessionReplaced).toBe(true);
        expect(simDev.autoReconnectSuppressed).toBe(true);
        expect(simDev.lastCloseCode).toBe(4001);
        expect(simDev.lastCloseReason).toBe('SESSION_REPLACED');
        const retry = await simDev.reconnect();
        expect(retry).toEqual({ reconnected: false, reason: 'SESSION_REPLACED' });

        await simReplacement.disconnect({ graceful: true });
        void dedupTracker;
      } finally {
        await simDev.disconnect({ graceful: false });
        await loop.close();
      }
    });
  });

  // -------------------------------------------------------------------------
  // 6. Sampling rate (CRIT-03) & ai_dar bounds
  // -------------------------------------------------------------------------
  describe('6. CRIT-03 Sampling Rate Preservation, actualSps [0,16000] & ai_dar [0,1e12]', () => {
    it('preserves nominal HardwareDevice.sampleRateSps=2000 across decimated telemetry & sample ingestion', async () => {
      const devA = makeDevice({
        id: 'dev-rate-a',
        deviceCode: 'SIM-DEP4C.A',
        sampleRateSps: 2000,
      });
      const { byId, telemetryLogs } = mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const telRes = await ingestTelemetry({
        deviceCode: 'SIM-DEP4C.A',
        telemetry: { rate_sps: 500, sps: 500, ai_dar: 250.5 },
      });
      expect(byId.get(devA.id)?.sampleRateSps).toBe(2000);
      expect(telRes.device.sampleRateSps).toBe(2000);
      expect(telRes.device.actualSps).toBe(500);
      expect(telemetryLogs[0]?.actualSps).toBe(500);
      expect(telRes.device.lastAiDar).toBe(250.5);

      await ingestSamples({
        deviceCode: 'SIM-DEP4C.A',
        sampleRateSps: 500,
        samples: [[1, 2, 3, 4, 5, 6, 7, 8]],
      });
      expect(byId.get(devA.id)?.sampleRateSps).toBe(2000);
    });

    it('matches Zod ingestTelemetrySchema & frontend hardwareUtils.ts bounds for actualSps [0,16000] and ai_dar [0,1e12]', async () => {
      const clientUtils = await loadClientHwUtils();

      // Valid boundary actualSps & flat-Alpha high ai_dar
      for (const sps of [0, 500, 16000]) {
        expect(ingestTelemetrySchema.safeParse({ deviceCode: 'SIM-DEP4C.A', sps }).success).toBe(true);
        expect(clientUtils.validateTelemetryPayload({ deviceCode: 'SIM-DEP4C.A', actualSps: sps }).valid).toBe(true);
      }
      for (const badSps of [-0.1, 16000.1, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(ingestTelemetrySchema.safeParse({ deviceCode: 'SIM-DEP4C.A', sps: badSps }).success).toBe(false);
        expect(clientUtils.validateTelemetryPayload({ deviceCode: 'SIM-DEP4C.A', actualSps: badSps }).valid).toBe(false);
      }

      // ai_dar [0, 1e12] accepts flat-Alpha values like 250.5, 1e9, 1e12
      for (const dar of [0, 250.5, 1e9, 1e12]) {
        expect(ingestTelemetrySchema.safeParse({ deviceCode: 'SIM-DEP4C.A', ai_dar: dar }).success).toBe(true);
        expect(clientUtils.validateTelemetryPayload({ deviceCode: 'SIM-DEP4C.A', aiDar: dar }).valid).toBe(true);
      }
      for (const badDar of [-1, 1e12 + 1e7, Number.NaN, Number.NEGATIVE_INFINITY]) {
        expect(ingestTelemetrySchema.safeParse({ deviceCode: 'SIM-DEP4C.A', ai_dar: badDar }).success).toBe(false);
        expect(clientUtils.validateTelemetryPayload({ deviceCode: 'SIM-DEP4C.A', aiDar: badDar }).valid).toBe(false);
      }
      expect(clientUtils.validateTelemetryPayload({ deviceCode: 'SIM-DEP4C.A', lastAiDar: -1 }).valid).toBe(false);
      expect(clientUtils.validateTelemetryPayload({ deviceCode: 'SIM-DEP4C.A', lastAiDar: 1e12 + 1e7 }).valid).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 7. CRIT-02 wifiSetCommand & protocol_contract.json check
  // -------------------------------------------------------------------------
  describe('7. CRIT-02 wifiSetCommand & protocol_contract.json Format Check', () => {
    it('emits canonical pipe-delimited WIFI_SET ...|/ws/hardware|...|... with zero query-string deviceCode or secrets', async () => {
      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(null);
      vi.spyOn(prisma.hardwareDevice, 'create').mockImplementation((async (args: {
        data: Record<string, unknown>;
      }) =>
        makeDevice({
          id: 'dev-reg-1',
          ownerId: String(args.data.ownerId),
          deviceCode: String(args.data.deviceCode),
          apiKeyHash: String(args.data.apiKeyHash),
          apiKeyPrefix: String(args.data.apiKeyPrefix),
        })) as unknown as typeof prisma.hardwareDevice.create);

      const created = await registerDevice('owner-dep4c-1', {
        name: 'CRIT-02 Check Unit',
        deviceCode: 'NL-CRIT02-01',
        model: 'ESP32_ADS1299_V3',
        firmwareVersion: 'V3.0.0',
        montage: 'neurolink6',
        sampleRateSps: 500,
        pgaGain: 24,
      });

      expect(created.wifiSetCommand).toMatch(
        /^WIFI_SET <SSID>\|<PASS>\|<GATEWAY_HOST>\|\d+\|\/ws\/hardware\|NL-CRIT02-01\|<DEVICE_KEY_FROM_ABOVE>$/,
      );
      expect(created.wifiSetCommand).not.toContain('?deviceCode=');
      expect(created.wifiSetCommand).not.toContain('key=');
      expect(created.wifiSetCommand).not.toContain(created.apiKey);

      const contract = JSON.parse(readFileSync(PROTOCOL_CONTRACT_PATH, 'utf8')) as {
        wifiSetCliFormat: { canonical: string; defaultPath: string };
        authentication: { queryStringBan: { bannedParams: string[]; serverRejectCode: string } };
      };
      expect(contract.wifiSetCliFormat.canonical).toMatch(
        /^WIFI_SET .+?<GATEWAY_HOST>\|<GATEWAY_PORT>\|\/ws\/hardware\|<DEVICE_CODE>\|<DEVICE_KEY>$/,
      );
      expect(contract.wifiSetCliFormat.canonical).not.toContain('?deviceCode=');
      expect(contract.authentication.queryStringBan.bannedParams).toEqual(
        expect.arrayContaining(['key', 'apiKey', 'token']),
      );
      expect(contract.authentication.queryStringBan.serverRejectCode).toBe('QUERY_KEY_AUTH_DISABLED');
    });
  });

  // -------------------------------------------------------------------------
  // 8. EEG replay tests
  // -------------------------------------------------------------------------
  describe('8. Deterministic EEG CSV Replay & qEEG Provenance Integrity', () => {
    it('loads, validates, and chunks all 3 real repo CSV fixtures with REPLAY_FIXTURE provenance & clinicalInterpretation:null', async () => {
      const replay = await loadReplay();
      const fixtureKeys = Object.keys(replay.REPO_FIXTURES);
      expect(fixtureKeys).toEqual(
        expect.arrayContaining([
          'ads1299_500hz_sample.csv',
          'live_2ksps_short.csv',
          'live_capture_test.csv',
        ]),
      );

      for (const key of fixtureKeys) {
        const parsed = replay.loadRepoFixture(key);
        expect(parsed.replay).toBe(true);
        expect(parsed.simulated).toBe(true);
        expect(parsed.source).toBe('REPLAY_FIXTURE');
        expect(parsed.clinicalInterpretation).toBeNull();
        expect(parsed.fixtureSha256).toMatch(/^[0-9a-f]{64}$/);
        expect(parsed.effectiveSampleRateHz).toBeLessThanOrEqual(500);

        const chunked = replay.chunkTo197BFrames(parsed, { maxFrames: 3 });
        expect(chunked.source).toBe('REPLAY_FIXTURE');
        expect(chunked.clinicalInterpretation).toBeNull();
        expect(chunked.frameCount).toBeGreaterThanOrEqual(1);
        const decoded = decodeEsp32BinaryFrames(Buffer.concat(chunked.frames));
        expect(decoded).toHaveLength(chunked.samplesEncoded);
      }

      const twoKsps = replay.loadRepoFixture('live_2ksps_short.csv');
      expect(twoKsps.nominalSampleRateHz).toBe(2000);
      expect(twoKsps.decimationFactor).toBe(4);
      expect(twoKsps.effectiveSampleRateHz).toBe(500);
    });

    it('rejects malformed, empty, short, NaN, non-monotonic, and bad-rate CSV inputs', async () => {
      const replay = await loadReplay();
      const header = 'F3,F4,C3,C4,O1,O2,T3,T4';
      const validRow = '1.1,2.2,3.3,4.4,5.5,6.6,7.7,8.8';

      expect(() => replay.parseAndValidateEegCsv('')).toThrow(/empty/i);
      expect(() => replay.parseAndValidateEegCsv(`${header}\n${validRow}`)).toThrow(/Insufficient EEG rows/i);

      const nanRows = [header, ...Array.from({ length: 31 }, () => validRow), '1,2,NaN,4,5,6,7,8'].join('\n');
      expect(() => replay.parseAndValidateEegCsv(nanRows)).toThrow(/Malformed numeric/i);

      const malformedCols = [header, ...Array.from({ length: 32 }, () => '1,2,3')].join('\n');
      expect(() => replay.parseAndValidateEegCsv(malformedCols)).toThrow(/column count mismatch/i);

      const validCsv = [header, ...Array.from({ length: 32 }, () => validRow)].join('\n');
      expect(() => replay.parseAndValidateEegCsv(validCsv, { expectedRateHz: 50 })).toThrow(/outside \[125, 16000\]/);
      expect(() => replay.parseAndValidateEegCsv(validCsv, { expectedRateHz: 20000 })).toThrow(/outside \[125, 16000\]/);
      expect(() => replay.computeDecimationFactor(64)).toThrow(/outside \[125, 16000\]/);

      // Non-monotonic timestamp_s rejection
      const metaHeader = 'timestamp_s,sample_idx,CH1,CH2,CH3,CH4,CH5,CH6,CH7,CH8';
      const metaRows = Array.from({ length: 32 }, (_, idx) => {
        const ts = idx === 5 ? 0.001 : idx * 0.002;
        return `${ts.toFixed(6)},${idx},${validRow}`;
      });
      expect(() => replay.parseAndValidateEegCsv([metaHeader, ...metaRows].join('\n'))).toThrow(
        /Non-monotonic timestamp_s/i,
      );
    });

    it('replayToQeegApi distinguishes PYTHON_QEEG vs TS_DSP_FALLBACK vs ERROR and blocks disguised fallback', async () => {
      const replay = await loadReplay();
      const parsed = replay.loadRepoFixture('ads1299_500hz_sample.csv');

      const pyRes = await replay.replayToQeegApi(parsed, {
        maxRows: 64,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 'SUCCESS',
              provenance: 'PYTHON_QEEG',
              degraded: false,
              engineSource: 'python_qeeg_service',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      });
      expect(pyRes).toMatchObject({
        ok: true,
        httpStatus: 200,
        provenance: 'PYTHON_QEEG',
        degraded: false,
        engineSource: 'python_qeeg_service',
        source: 'REPLAY_FIXTURE',
        clinicalInterpretation: null,
      });

      const tsRes = await replay.replayToQeegApi(parsed, {
        maxRows: 64,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 'SUCCESS',
              provenance: 'TS_DSP_FALLBACK',
              degraded: true,
              engineSource: 'ts_dsp_fallback',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      });
      expect(tsRes).toMatchObject({
        ok: true,
        httpStatus: 200,
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
      });

      const errRes = await replay.replayToQeegApi(parsed, {
        maxRows: 64,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              error: 'QEEG_SERVICE_UNAVAILABLE',
              provenance: 'ERROR',
              degraded: true,
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          ),
      });
      expect(errRes).toMatchObject({
        ok: false,
        httpStatus: 503,
        provenance: 'ERROR',
        degraded: true,
      });

      // Provenance integrity violation if PYTHON_QEEG is paired with degraded:true
      await expect(
        replay.replayToQeegApi(parsed, {
          maxRows: 64,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                provenance: 'PYTHON_QEEG',
                degraded: true,
                engineSource: 'ts_dsp_fallback',
              }),
              { status: 200 },
            ),
        }),
      ).rejects.toThrow(/Provenance integrity violation/i);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Diagnostics tracker & endpoint tests
  // -------------------------------------------------------------------------
  describe('9. PacketDiagnosticsTracker Ring Cap 20, Non-Secret Output & Diagnostics Authz', () => {
    it('caps reconnectHistory at 20 events and emits zero secrets in tracker & getDeviceDiagnostics', async () => {
      const tracker = new PacketDiagnosticsTracker({ maxReconnectHistory: 20 });
      for (let i = 1; i <= 25; i++) {
        tracker.recordLifecycleEvent('SIM-DEP4C.A', 'CONNECT', `CONN_${i}`, i, 'boot-1', 1000 + i);
      }
      const snap = tracker.getDiagnostics('SIM-DEP4C.A');
      expect(snap.connectCount).toBe(25);
      expect(snap.reconnectHistory).toHaveLength(20);
      expect(snap.reconnectHistory[0]?.detail).toBe('CONN_6');
      expect(snap.reconnectHistory[19]?.detail).toBe('CONN_25');

      const devA = makeDevice({
        id: '00000000-0000-4000-8000-000000000491',
        deviceCode: 'SIM-DEP4C.A',
        sampleRateSps: 2000,
      });
      mockPrismaDeviceStore([devA]);

      const diag = await getDeviceDiagnostics({ userId: devA.ownerId, role: 'USER' }, devA.id);
      const serialized = JSON.stringify(diag);
      expect(serialized).not.toContain(devA.apiKeyHash);
      expect(serialized).not.toContain(SYNTHETIC_KEY_A);
      expect(serialized).not.toContain(SYNTHETIC_NODERED_SECRET);
      expect(diag.device.sampleRateSps).toBe(2000);
    });

    it('GET /api/devices/:id/diagnostics allows owner & ADMIN (200) and rejects non-owner (403)', async () => {
      const devA = makeDevice({
        id: '00000000-0000-4000-8000-000000000492',
        ownerId: 'owner-user-dep4c',
        deviceCode: 'SIM-DEP4C.A',
      });
      mockPrismaDeviceStore([devA]);

      const ownerToken = 'dep4c-owner-session-token-123456';
      const otherToken = 'dep4c-other-session-token-123456';
      const adminToken = 'dep4c-admin-session-token-123456';
      const sessions = new Map<string, { id: string; role: 'USER' | 'ADMIN' }>([
        [sha256(ownerToken), { id: 'owner-user-dep4c', role: 'USER' }],
        [sha256(otherToken), { id: 'other-user-dep4c', role: 'USER' }],
        [sha256(adminToken), { id: 'admin-user-dep4c', role: 'ADMIN' }],
      ]);

      vi.spyOn(prisma.session, 'findUnique').mockImplementation((async (args: {
        where: { tokenHash?: string };
      }) => {
        const u = args.where.tokenHash ? sessions.get(args.where.tokenHash) : undefined;
        if (!u) return null;
        return {
          id: `sid-${u.id}`,
          userId: u.id,
          tokenHash: args.where.tokenHash,
          csrfToken: `csrf-${u.id}`,
          lastUsedAt: new Date(),
          expiresAt: new Date(Date.now() + 60_000),
          user: {
            id: u.id,
            role: u.role,
            username: u.id,
            displayName: u.id,
            status: 'ACTIVE',
          },
        };
      }) as unknown as typeof prisma.session.findUnique);

      const app = createApp();

      const ownerRes = await request(app)
        .get(`/api/devices/${devA.id}/diagnostics`)
        .set('Cookie', [`pbl4_sid=${ownerToken}`])
        .expect(200);
      expect(ownerRes.body.device.deviceCode).toBe('SIM-DEP4C.A');
      expect(JSON.stringify(ownerRes.body)).not.toContain(devA.apiKeyHash);

      await request(app)
        .get(`/api/devices/${devA.id}/diagnostics`)
        .set('Cookie', [`pbl4_sid=${adminToken}`])
        .expect(200);

      await request(app)
        .get(`/api/devices/${devA.id}/diagnostics`)
        .set('Cookie', [`pbl4_sid=${otherToken}`])
        .expect(403);
    });

    it('getDeviceDiagnostics() nested JSON payload conforms to client/src/api/types.ts DeviceDiagnosticsResponse contract', async () => {
      const devA = makeDevice({
        id: '00000000-0000-4000-8000-000000000493',
        ownerId: 'owner-user-parity',
        deviceCode: 'SIM-DEP4C.A',
        sampleRateSps: 2000,
        status: 'STREAMING',
        connectionSource: 'WS_DIRECT',
      });
      mockPrismaDeviceStore([devA]);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware', {
          'x-device-code': 'SIM-DEP4C.A',
          'x-device-key': SYNTHETIC_KEY_A,
        }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );

      gatewayEpochTracker.registerBoot('SIM-DEP4C.A', 'boot-parity-1');
      gatewayEpochTracker.checkAndAccept({
        deviceCode: 'SIM-DEP4C.A',
        gatewayBootId: 'boot-parity-1',
        sessionSeq: 7,
      });
      packetDiagnosticsTracker.recordLifecycleEvent(
        'SIM-DEP4C.A',
        'CONNECT',
        'WS_UPGRADE_OK',
        7,
        'boot-parity-1',
      );
      packetDiagnosticsTracker.recordValidationFailure('SIM-DEP4C.A', 'NON_FINITE_FLOAT32', {
        nonFinite: true,
      });
      packetDiagnosticsTracker.recordResync('SIM-DEP4C.A', 6);
      const rec = commandTracker.create({
        deviceId: devA.id,
        deviceCode: devA.deviceCode,
        command: 'REC_START',
        via: 'WS_DIRECT',
        timeoutMs: 10_000,
      });
      commandTracker.markSent(rec.commandId, 'WS_DIRECT', 'sess-parity-1');

      const diag = await getDeviceDiagnostics({ userId: devA.ownerId, role: 'USER' }, devA.id);

      expect(Object.keys(diag).sort()).toEqual([
        'activeWsSession',
        'actualSps',
        'commands',
        'device',
        'gatewayEpoch',
        'packetDiagnostics',
        'processingDegraded',
        'processingEngineSource',
        'processingProvenance',
      ]);
      expect(diag.device.status).toBe('ONLINE');
      expect(diag.device.connectionSource).toBe('WS_DIRECT');
      expect(diag.device.sampleRateSps).toBe(2000);
      expect(diag.gatewayEpoch).toMatchObject({
        currentBootId: 'boot-parity-1',
        lastSeq: 7,
      });
      expect(diag.activeWsSession).not.toBeNull();
      expect(Object.keys(diag.activeWsSession!).sort()).toEqual([
        'connectedAt',
        'ipAddress',
        'lastSeenAt',
        'sessionId',
      ]);
      expect(diag.packetDiagnostics.validationFailureCount).toBe(1);
      expect(diag.packetDiagnostics.nonFiniteFrameCount).toBe(1);
      expect(diag.packetDiagnostics.resyncCount).toBe(1);
      expect(diag.packetDiagnostics.lastValidationFailureReason).toBe('NON_FINITE_FLOAT32');
      expect(diag.packetDiagnostics.reconnectHistory.length).toBeGreaterThanOrEqual(1);
      const lastEv = diag.packetDiagnostics.reconnectHistory.at(-1)!;
      expect(Object.keys(lastEv).sort()).toEqual([
        'detail',
        'event',
        'gatewayBootId',
        'sessionSeq',
        'timestamp',
      ]);
      expect(lastEv).toMatchObject({
        event: 'CONNECT',
        detail: 'WS_UPGRADE_OK',
        sessionSeq: 7,
        gatewayBootId: 'boot-parity-1',
      });
      expect(diag.commands).toHaveLength(1);
      expect(Object.keys(diag.commands[0]!).sort()).toEqual([
        'acknowledgedAt',
        'command',
        'commandCategory',
        'commandId',
        'createdAt',
        'errorCode',
        'expiresAt',
        'firmwareSupported',
        'idempotent',
        'sentAt',
        'status',
      ]);

      const clientTypesSrc = readFileSync(CLIENT_TYPES_PATH, 'utf8');
      const diagInterfaceMatch = clientTypesSrc.match(
        /export interface DeviceDiagnosticsResponse \{[\s\S]*?\n\}/,
      );
      expect(diagInterfaceMatch).not.toBeNull();
      const diagInterfaceBody = diagInterfaceMatch![0];
      for (const field of [
        'device: HardwareDeviceItem;',
        'actualSps: number | null;',
        'processingProvenance:',
        'processingDegraded:',
        'processingEngineSource:',
        'packetDiagnostics: DevicePacketDiagnostics;',
        'gatewayEpoch: DeviceGatewayEpochState | null;',
        'activeWsSession: DeviceActiveWsSession | null;',
        'commands: DeviceDiagnosticsCommandSummary[];',
      ]) {
        expect(diagInterfaceBody).toContain(field);
      }
      for (const staleField of [
        'packetValidationFailures',
        'nonFiniteRejected',
        'resyncEvents',
        'nominalSampleRateSps',
        'recentCommands',
        'lastHeartbeatAt',
      ]) {
        expect(diagInterfaceBody).not.toContain(staleField);
      }

      const reconnectInterfaceMatch = clientTypesSrc.match(
        /export interface DeviceDiagnosticsReconnectEvent \{[\s\S]*?\n\}/,
      );
      expect(reconnectInterfaceMatch).not.toBeNull();
      expect(reconnectInterfaceMatch![0]).toContain('detail: string | null;');
      expect(reconnectInterfaceMatch![0]).not.toContain('reason?:');
    });
  });
});
