import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  Prisma,
  type DeviceAlert,
  type DeviceRecordingSession,
  type HardwareDevice,
} from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { ensureDbRecovery, isPrismaConnectionError, prisma } from '../src/lib/prisma.js';
import {
  CommandTracker,
  commandTracker,
  EXPRESS_BOOT_TAG,
  GatewayEpochTracker,
  gatewayEpochTracker,
  isFromPreviousBoot,
  isValidDeviceCode,
  normalizeDeviceCode,
} from '../src/modules/devices/device-protocol.js';
import {
  deviceCodeSchema,
  createDeviceSchema,
  gatewayVerifyAuthSchema,
  ingestCommandAckSchema,
  ingestHeartbeatSchema,
} from '../src/modules/devices/devices.schemas.js';
import {
  acknowledgeAlert,
  getDeviceCommandStatus,
  handleIngestCommandAck,
  handleIngestHeartbeat,
  ingestAlert,
  ingestEpoch,
  reconcileDevicesOnStartup,
  registerDevice,
} from '../src/modules/devices/devices.service.js';
import { realtimeBus } from '../src/modules/realtime/realtime.bus.js';
import { JsonCommunityRepository } from '../src/modules/state-store/json-community.repository.js';
import { JsonEegDatasetRepository } from '../src/modules/state-store/json-eeg-dataset.repository.js';
import { PrismaCommunityRepository } from '../src/modules/state-store/prisma-community.repository.js';
import { PrismaEegDatasetRepository } from '../src/modules/state-store/prisma-eeg-dataset.repository.js';
import { createStateStoreBundle } from '../src/modules/state-store/state-store.registry.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const NODERED_SETTINGS_PATH = path.resolve(REPO_ROOT, 'node_red/settings.js');
const NODERED_FLOWS_PATH = path.resolve(REPO_ROOT, 'node_red/flows.json');
const require = createRequire(import.meta.url);

const TEST_NODERED_SECRET = 'dep2d1-synthetic-nodered-secret-01';

interface FlowNode {
  id: string;
  type: string;
  name?: string;
  func?: string;
  finalize?: string;
  once?: boolean;
  repeat?: string;
  wires?: string[][];
}

function readFlows(): FlowNode[] {
  return JSON.parse(readFileSync(NODERED_FLOWS_PATH, 'utf8')) as FlowNode[];
}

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

function createNodeContext(
  globalMap: Record<string, unknown> = {},
  flowMap: Record<string, unknown> = {},
  contextMap: Record<string, unknown> = {},
) {
  const node = {
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
    status: vi.fn(),
    send: vi.fn(),
  };

  function makeSandbox(msg: Record<string, unknown>) {
    return {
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
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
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
      node,
      msg,
    };
  }

  return {
    globalMap,
    flowMap,
    contextMap,
    node,
    run(nodeId: string, msg: Record<string, unknown> = {}) {
      const target = readFlows().find((n) => n.id === nodeId && n.type === 'function');
      if (!target?.func) {
        throw new Error(`Node-RED function node "${nodeId}" not found in flows.json`);
      }
      const sandbox = makeSandbox({ ...msg });
      const wrapped = `(function(){\n${target.func}\n})()`;
      return vm.runInNewContext(wrapped, sandbox, { filename: `${nodeId}.js` });
    },
    runFinalize(nodeId: string) {
      const target = readFlows().find((n) => n.id === nodeId && n.type === 'function');
      if (!target?.finalize) {
        throw new Error(`Node-RED function node "${nodeId}" has no finalize hook`);
      }
      const sandbox = makeSandbox({});
      const wrapped = `(function(){\n${target.finalize}\n})()`;
      return vm.runInNewContext(wrapped, sandbox, { filename: `${nodeId}.finalize.js` });
    },
  };
}

function makeFakeDevice(overrides: Partial<HardwareDevice> = {}): HardwareDevice {
  const now = new Date('2026-12-27T00:00:00.000Z');
  return {
    id: '11111111-1111-4111-8111-111111111111',
    ownerId: 'owner-1',
    deviceCode: 'DEV-01',
    name: 'NeuroLink Test Unit',
    model: 'ESP32_ADS1299_V3',
    firmwareVersion: 'V3.0.0',
    montage: 'neurolink6',
    sampleRateSps: 500,
    pgaGain: 24,
    apiKeyHash: 'hash-placeholder',
    apiKeyPrefix: 'nldev_test1234',
    status: 'ONLINE',
    connectionSource: 'NODERED_HTTP',
    ipAddress: '127.0.0.1',
    lastSeenAt: now,
    lastBatteryMv: 3900,
    lastBatteryPct: 85,
    lastAiState: 'NORMAL',
    lastAiRfProb: 0.1,
    lastAiBsi: 0.05,
    lastAiDar: 1.1,
    lastLeadOffMask: 0,
    sdRecording: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePreviousBootCommandId(): string {
  const firstChar = EXPRESS_BOOT_TAG[0]?.toLowerCase() === 'a' ? 'b' : 'a';
  const otherBootTag = `${firstChar}${EXPRESS_BOOT_TAG.slice(1)}`;
  return `cmd-${otherBootTag}-11111111-2222-4333-8444-555555555555`;
}

describe('DEP-2D.1 Remediation Unit Suite (No PG)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    gatewayEpochTracker.reset();
    commandTracker.dispose();
  });

  // -------------------------------------------------------------------------
  // 1. G1: GatewayEpochTracker + Node-RED settings.js / flows.json
  // -------------------------------------------------------------------------
  describe('1. G1: GatewayEpochTracker & Node-RED gatewayBootId', () => {
    it('accepts sessionSeq=1 on a new gatewayBootId after higher prior boot, rejects old boot as STALE_GENERATION, and handles duplicate boot registration safely', () => {
      const tracker = new GatewayEpochTracker();

      const rank1 = tracker.registerBoot('DEV-01', 'boot-aaa');
      expect(rank1).toBe(1);
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-aaa', sessionSeq: 42 }),
      ).toEqual({ ok: true, bootRank: 1 });

      // New Node-RED boot resets its sessionSeq back to 1
      const rank2 = tracker.registerBoot('DEV-01', 'boot-bbb');
      expect(rank2).toBe(2);
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-bbb', sessionSeq: 1 }),
      ).toEqual({ ok: true, bootRank: 2 });

      // Duplicate registration of the active boot does not wipe lastSeq or mint a new rank
      expect(tracker.registerBoot('DEV-01', 'boot-bbb')).toBe(2);
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-bbb', sessionSeq: 0 }),
      ).toEqual({ ok: false, reason: 'STALE_SESSION', detail: 'STALE_SESSION_SEQ' });
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-bbb', sessionSeq: 2 }),
      ).toEqual({ ok: true, bootRank: 2 });

      // Delayed packet from superseded boot is rejected as STALE_GENERATION even with huge sessionSeq
      expect(
        tracker.checkAndAccept({
          deviceCode: 'DEV-01',
          gatewayBootId: 'boot-aaa',
          sessionSeq: 9999,
        }),
      ).toEqual({ ok: false, reason: 'STALE_SESSION', detail: 'STALE_GENERATION' });
    });

    it('isolates two devices restarting independently and retains scalar fallback when gatewayBootId is omitted', () => {
      const tracker = new GatewayEpochTracker();

      tracker.registerBoot('DEV-01', 'boot-1');
      tracker.registerBoot('DEV-02', 'boot-1');
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-1', sessionSeq: 5 }),
      ).toMatchObject({ ok: true });
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-02', gatewayBootId: 'boot-1', sessionSeq: 5 }),
      ).toMatchObject({ ok: true });

      // Only DEV-01 restarts onto boot-2; DEV-02 stays valid on boot-1
      tracker.registerBoot('DEV-01', 'boot-2');
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-2', sessionSeq: 1 }),
      ).toMatchObject({ ok: true });
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-01', gatewayBootId: 'boot-1', sessionSeq: 9 }),
      ).toEqual({ ok: false, reason: 'STALE_SESSION', detail: 'STALE_GENERATION' });
      expect(
        tracker.checkAndAccept({ deviceCode: 'DEV-02', gatewayBootId: 'boot-1', sessionSeq: 6 }),
      ).toMatchObject({ ok: true });

      // Scalar fallback when gatewayBootId is omitted
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-SCALAR', sessionSeq: 10 })).toEqual({
        ok: true,
      });
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-SCALAR', sessionSeq: 9 })).toEqual({
        ok: false,
        reason: 'STALE_SESSION',
        detail: 'STALE_SESSION_SEQ',
      });
      expect(tracker.checkAndAccept({ deviceCode: 'DEV-SCALAR', sessionSeq: 11 })).toEqual({
        ok: true,
      });
    });

    it('rejects old gatewayBootId heartbeat and ACK in devices.service and embeds per-boot gatewayBootId in Node-RED settings/flows', async () => {
      const dev = makeFakeDevice({ deviceCode: 'DEV-01' });
      const findUniqueSpy = vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(dev);
      const updateSpy = vi.spyOn(prisma.hardwareDevice, 'update').mockResolvedValue(dev);

      gatewayEpochTracker.registerBoot('DEV-01', 'boot-old');
      gatewayEpochTracker.registerBoot('DEV-01', 'boot-new');

      const staleHb = await handleIngestHeartbeat({
        deviceCode: 'DEV-01',
        status: 'ONLINE',
        gatewayBootId: 'boot-old',
        sessionSeq: 50,
      });
      expect(staleHb).toMatchObject({
        ok: true,
        ignored: true,
        reason: 'STALE_SESSION',
        detail: 'STALE_GENERATION',
      });
      expect(updateSpy).not.toHaveBeenCalled();

      const cmd = commandTracker.create({
        deviceId: dev.id,
        deviceCode: dev.deviceCode,
        command: 'PING',
        via: 'NODERED_HTTP',
      });
      commandTracker.markSent(cmd.commandId, 'NODERED_HTTP');

      const staleAck = await handleIngestCommandAck({
        deviceCode: 'DEV-01',
        commandId: cmd.commandId,
        status: 'ACKNOWLEDGED',
        gatewayBootId: 'boot-old',
      });
      expect(staleAck).toEqual({
        ok: false,
        accepted: false,
        reason: 'STALE_SESSION',
        detail: 'STALE_GENERATION',
        record: null,
      });
      expect(findUniqueSpy).toHaveBeenCalled();

      // Node-RED settings.js generates unique gatewayBootId per load and flows forward it
      const s1 = loadNodeRedSettings({ NODE_ENV: 'test', NODERED_INGEST_SECRET: TEST_NODERED_SECRET });
      const s2 = loadNodeRedSettings({ NODE_ENV: 'test', NODERED_INGEST_SECRET: TEST_NODERED_SECRET });
      const boot1 = (s1.functionGlobalContext as Record<string, unknown>).gatewayBootId;
      const boot2 = (s2.functionGlobalContext as Record<string, unknown>).gatewayBootId;
      expect(typeof boot1).toBe('string');
      expect((boot1 as string).length).toBeGreaterThan(8);
      expect(boot1).not.toBe(boot2);

      const ctx = createNodeContext({
        ingestSecret: TEST_NODERED_SECRET,
        apiBaseUrl: 'http://127.0.0.1:4000',
        gatewayBootId: boot1,
        gwSessionsById: {
          'sess-1': {
            sessionId: 'sess-1',
            deviceCode: 'DEV-01',
            authenticated: true,
            sessionSeq: 1,
            connectedAt: Date.now(),
            lastSeenAt: Date.now(),
            status: 'ONLINE',
          },
        },
        gwSessionByDevice: { 'DEV-01': 'sess-1' },
      });
      const hbOut = ctx.run('fn-decode-esp32', {
        _session: { id: 'sess-1' },
        payload: { type: 'heartbeat', deviceCode: 'DEV-01', seq: 1 },
      }) as Array<Array<{ topic: string; payload: Record<string, unknown> }>>;
      expect(hbOut[0]?.[0]?.topic).toBe('heartbeat');
      expect(hbOut[0]?.[0]?.payload.gatewayBootId).toBe(boot1);
    });
  });

  // -------------------------------------------------------------------------
  // 2. H7: prisma.ts + errorHandler.ts + app.ts health
  // -------------------------------------------------------------------------
  describe('2. H7: Prisma connection classification, single-flight recovery, errorHandler & health routes', () => {
    it('classifies connection/init errors as true and query/constraint/validation errors as false', () => {
      const p1017 = new Prisma.PrismaClientKnownRequestError('Server closed the connection', {
        code: 'P1017',
        clientVersion: '6.19.3',
      });
      const p1001 = new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
        code: 'P1001',
        clientVersion: '6.19.3',
      });
      const initErr = new Prisma.PrismaClientInitializationError('Unable to initialize', '6.19.3');

      const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '6.19.3',
      });
      const p2003 = new Prisma.PrismaClientKnownRequestError('FK constraint', {
        code: 'P2003',
        clientVersion: '6.19.3',
      });
      const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '6.19.3',
      });
      const valErr = new Prisma.PrismaClientValidationError('Invalid argument', {
        clientVersion: '6.19.3',
      });

      expect(isPrismaConnectionError(p1017)).toBe(true);
      expect(isPrismaConnectionError(p1001)).toBe(true);
      expect(isPrismaConnectionError(initErr)).toBe(true);

      expect(isPrismaConnectionError(p2002)).toBe(false);
      expect(isPrismaConnectionError(p2003)).toBe(false);
      expect(isPrismaConnectionError(p2025)).toBe(false);
      expect(isPrismaConnectionError(valErr)).toBe(false);
    });

    it('coalesces concurrent ensureDbRecovery calls in single-flight, respects maxAttempts, and never spawns extra PrismaClient', async () => {
      const disconnectSpy = vi.spyOn(prisma, '$disconnect').mockResolvedValue(undefined);
      let connectCalls = 0;
      const connectSpy = vi.spyOn(prisma, '$connect').mockImplementation(async () => {
        connectCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        if (connectCalls === 1) {
          const err = new Error('Connection reset');
          (err as Error & { code?: string }).code = 'P1001';
          throw err;
        }
      });
      const querySpy = vi.spyOn(prisma, '$queryRaw').mockResolvedValue([{ '?column?': 1 }]);

      const [r1, r2, r3] = await Promise.all([
        ensureDbRecovery({ maxAttempts: 3, baseDelayMs: 10 }),
        ensureDbRecovery({ maxAttempts: 3, baseDelayMs: 10 }),
        ensureDbRecovery({ maxAttempts: 3, baseDelayMs: 10 }),
      ]);

      expect(r1).toEqual({ recovered: true, attempts: 2 });
      expect(r2).toEqual(r1);
      expect(r3).toEqual(r1);
      expect(connectSpy).toHaveBeenCalledTimes(2);
      expect(disconnectSpy).toHaveBeenCalledTimes(2);
      expect(querySpy).toHaveBeenCalledTimes(1);

      // Respects maxAttempts on persistent outage
      connectSpy.mockRejectedValue(
        Object.assign(new Error("Can't reach database server"), { code: 'P1001' }),
      );
      const failed = await ensureDbRecovery({ maxAttempts: 2, baseDelayMs: 10 });
      expect(failed).toEqual({ recovered: false, attempts: 2, lastErrorCode: 'P1001' });

      // Ensure prisma.ts source creates only the single module-level PrismaClient
      const prismaSrc = readFileSync(path.resolve(REPO_ROOT, 'server/src/lib/prisma.ts'), 'utf8');
      expect(prismaSrc.match(/new\s+PrismaClient\s*\(/g)?.length ?? 0).toBe(1);
    });

    it('returns 503 DATABASE_UNAVAILABLE from errorHandler and keeps /api/health/live 200 while /api/health & /api/health/ready return 503 when DB is down', async () => {
      vi.spyOn(prisma, '$disconnect').mockResolvedValue(undefined);
      vi.spyOn(prisma, '$connect').mockRejectedValue(
        Object.assign(new Error('ECONNREFUSED'), { code: 'P1001' }),
      );
      vi.spyOn(prisma, '$queryRaw').mockRejectedValue(
        Object.assign(new Error('ECONNREFUSED'), { code: 'P1001' }),
      );
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const statusMock = vi.fn().mockReturnThis();
      const jsonMock = vi.fn();
      const res = { status: statusMock, json: jsonMock } as unknown as Response;
      const req = { method: 'GET', path: '/api/test', originalUrl: '/api/test' } as Request;
      const p1017 = new Prisma.PrismaClientKnownRequestError('Server closed the connection', {
        code: 'P1017',
        clientVersion: '6.19.3',
      });

      errorHandler(p1017, req, res, vi.fn() as NextFunction);
      expect(statusMock).toHaveBeenCalledWith(503);
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'DATABASE_UNAVAILABLE' }),
      );
      expect(warnSpy).toHaveBeenCalled();

      const app = createApp();
      const liveRes = await request(app).get('/api/health/live').expect(200);
      expect(liveRes.body).toMatchObject({ status: 'ok', liveness: true });

      const healthRes = await request(app).get('/api/health').expect(503);
      expect(healthRes.body).toMatchObject({ status: 'degraded', db: 'unavailable' });

      const readyRes = await request(app).get('/api/health/ready').expect(503);
      expect(readyRes.body).toMatchObject({ status: 'degraded', db: 'unavailable' });

      // Drain any background recovery triggered by errorHandler/probe before next test
      await ensureDbRecovery({ maxAttempts: 1, baseDelayMs: 10 });
    });
  });

  // -------------------------------------------------------------------------
  // 3. G2: EXPRESS_BOOT_TAG, isFromPreviousBoot, reconcileDevicesOnStartup
  // -------------------------------------------------------------------------
  describe('3. G2: Boot-tagged commandId lifecycle & startup device reconciliation', () => {
    it('tags commandIds with EXPRESS_BOOT_TAG and distinguishes prior-boot IDs vs fabricated IDs on ACK and status poll', async () => {
      const tracker = new CommandTracker({ maxRecords: 20 });
      const created = tracker.create({
        deviceId: '11111111-1111-4111-8111-111111111111',
        deviceCode: 'DEV-01',
        command: 'PING',
        via: 'WS_DIRECT',
      });

      expect(created.commandId.startsWith(`cmd-${EXPRESS_BOOT_TAG}-`)).toBe(true);
      expect(isFromPreviousBoot(created.commandId)).toBe(false);

      const priorBootId = makePreviousBootCommandId();
      expect(isFromPreviousBoot(priorBootId)).toBe(true);
      expect(isFromPreviousBoot('fabricated-cmd-123')).toBe(false);

      const dev = makeFakeDevice({ id: '11111111-1111-4111-8111-111111111111', deviceCode: 'DEV-01' });
      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(dev);

      const ackPrior = await handleIngestCommandAck({
        deviceCode: 'DEV-01',
        commandId: priorBootId,
        status: 'ACKNOWLEDGED',
      });
      expect(ackPrior).toEqual({
        ok: false,
        accepted: false,
        reason: 'UNKNOWN_OR_LOST_AFTER_RESTART',
        record: null,
      });

      const ackFabricated = await handleIngestCommandAck({
        deviceCode: 'DEV-01',
        commandId: 'fabricated-cmd-123',
        status: 'ACKNOWLEDGED',
      });
      expect(ackFabricated).toEqual({
        ok: false,
        accepted: false,
        reason: 'UNKNOWN_COMMAND_ID',
        record: null,
      });

      await expect(
        getDeviceCommandStatus(dev.ownerId, 'USER', dev.id, priorBootId),
      ).rejects.toMatchObject({
        status: 404,
        code: 'COMMAND_LOST_AFTER_RESTART',
      });

      await expect(
        getDeviceCommandStatus(dev.ownerId, 'USER', dev.id, 'fabricated-cmd-123'),
      ).rejects.toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });

      tracker.dispose();
    });

    it('reconcileDevicesOnStartup resets ONLINE/STREAMING devices to OFFLINE/NONE without touching DeviceAlert', async () => {
      const updateManySpy = vi
        .spyOn(prisma.hardwareDevice, 'updateMany')
        .mockResolvedValue({ count: 3 });
      const alertUpdateSpy = vi.spyOn(prisma.deviceAlert, 'updateMany');
      const alertDeleteSpy = vi.spyOn(prisma.deviceAlert, 'deleteMany');

      const res = await reconcileDevicesOnStartup();
      expect(res).toEqual({ resetCount: 3 });
      expect(updateManySpy).toHaveBeenCalledWith({
        where: {
          OR: [{ status: { in: ['ONLINE', 'STREAMING'] } }, { connectionSource: { not: 'NONE' } }],
        },
        data: {
          status: 'OFFLINE',
          connectionSource: 'NONE',
        },
      });
      expect(alertUpdateSpy).not.toHaveBeenCalled();
      expect(alertDeleteSpy).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // 4. D1: createDebouncedAlert per-process mutex & post-ACK reset
  // -------------------------------------------------------------------------
  describe('4. D1: createDebouncedAlert concurrency mutex, device isolation & post-ACK creation', () => {
    it('serializes 10 concurrent identical ingestAlert calls to 1 created alert, isolates distinct devices, and creates a new alert after ACK', async () => {
      const devA = makeFakeDevice({ id: 'dev-a-uuid', deviceCode: 'DEV-A', ownerId: 'owner-a' });
      const devB = makeFakeDevice({ id: 'dev-b-uuid', deviceCode: 'DEV-B', ownerId: 'owner-b' });

      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockImplementation((async (args: {
        where: { id?: string; deviceCode?: string };
      }) => {
        if (args.where.id === devA.id || args.where.deviceCode === devA.deviceCode) return devA;
        if (args.where.id === devB.id || args.where.deviceCode === devB.deviceCode) return devB;
        return null;
      }) as unknown as typeof prisma.hardwareDevice.findUnique);

      const alertsStore: DeviceAlert[] = [];
      let createCount = 0;

      vi.spyOn(prisma, '$transaction').mockImplementation((async (
        cb: (tx: unknown) => Promise<unknown>,
      ) => {
        const fakeTx = {
          $executeRaw: vi.fn().mockResolvedValue(1),
          deviceAlert: {
            findFirst: async (args: {
              where: { deviceId: string; code: string; acknowledged: boolean };
            }) => {
              await new Promise((r) => setTimeout(r, 4));
              return (
                alertsStore.find(
                  (a) =>
                    a.deviceId === args.where.deviceId &&
                    a.code === args.where.code &&
                    a.acknowledged === args.where.acknowledged,
                ) ?? null
              );
            },
            create: async (args: {
              data: {
                deviceId: string;
                severity: DeviceAlert['severity'];
                code: string;
                message: string;
              };
            }) => {
              createCount += 1;
              const created: DeviceAlert = {
                id: `alert-${createCount}`,
                deviceId: args.data.deviceId,
                severity: args.data.severity,
                code: args.data.code,
                message: args.data.message,
                acknowledged: false,
                acknowledgedAt: null,
                createdAt: new Date(),
              };
              alertsStore.push(created);
              return created;
            },
          },
        };
        return cb(fakeTx);
      }) as unknown as typeof prisma.$transaction);

      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      // 10 concurrent identical alerts on DEV-A -> strictly 1 created
      const resultsA = await Promise.all(
        Array.from({ length: 10 }, () =>
          ingestAlert({
            deviceCode: 'DEV-A',
            severity: 'WARNING',
            code: 'LEAD_OFF',
            message: 'Electrode disconnected',
          }),
        ),
      );
      const createdA = resultsA.filter((r) => !r.deduplicated);
      expect(createdA).toHaveLength(1);
      expect(createCount).toBe(1);
      expect(emitSpy).toHaveBeenCalledTimes(1);

      // Distinct device DEV-B is isolated and creates its own alert
      const resB = await ingestAlert({
        deviceCode: 'DEV-B',
        severity: 'WARNING',
        code: 'LEAD_OFF',
        message: 'Electrode disconnected',
      });
      expect(resB.deduplicated).toBe(false);
      expect(createCount).toBe(2);

      // Acknowledge DEV-A's alert, then ingest again -> new alert created
      vi.spyOn(prisma.deviceAlert, 'findFirst').mockResolvedValue(alertsStore[0] ?? null);
      vi.spyOn(prisma.deviceAlert, 'update').mockImplementation((async (args: {
        where: { id: string };
      }) => {
        const target = alertsStore.find((a) => a.id === args.where.id)!;
        target.acknowledged = true;
        target.acknowledgedAt = new Date();
        return target;
      }) as unknown as typeof prisma.deviceAlert.update);

      await acknowledgeAlert(devA.ownerId, 'USER', devA.id, alertsStore[0]!.id);

      const afterAck = await ingestAlert({
        deviceCode: 'DEV-A',
        severity: 'WARNING',
        code: 'LEAD_OFF',
        message: 'Electrode disconnected again',
      });
      expect(afterAck.deduplicated).toBe(false);
      expect(createCount).toBe(3);
    });
  });

  // -------------------------------------------------------------------------
  // 5. E2: qeeg.routes.ts + ingestEpoch + Node-RED fn-wrap-epoch
  // -------------------------------------------------------------------------
  describe('5. E2: qEEG fail-closed auth/error provenance & Node-RED/Express epoch guards', () => {
    it('returns 502 ERROR on FastAPI 401/403 even with QEEG_ALLOW_TS_FALLBACK=true', async () => {
      await withTempEnvAsync(
        { QEEG_INTERNAL_TOKEN: 'unit-qeeg-tok-123456', QEEG_ALLOW_TS_FALLBACK: 'true' },
        async () => {
          vi.resetModules();
          const { createApp: buildApp } = await import('../src/app.js');
          const { env: loadedEnv } = await import('../src/config/env.js');
          const app = buildApp();

          for (const status of [401, 403] as const) {
            vi.stubGlobal(
              'fetch',
              vi.fn().mockResolvedValue(new Response('Forbidden', { status })),
            );
            const res = await request(app)
              .post('/api/qeeg/analyze-case')
              .set('x-nodered-secret', loadedEnv.NODERED_INGEST_SECRET)
              .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
              .expect(502);

            expect(res.body).toMatchObject({
              error: 'QEEG_UPSTREAM_AUTH_FAILED',
              provenance: 'ERROR',
              degraded: true,
              engineSource: 'none',
            });
          }
        },
      );
    });

    it('returns 503 ERROR on 500/network when QEEG_ALLOW_TS_FALLBACK=false and 200 TS_DSP_FALLBACK (degraded:true) when true', async () => {
      // Case A: QEEG_ALLOW_TS_FALLBACK = false -> 503 ERROR
      await withTempEnvAsync({ QEEG_ALLOW_TS_FALLBACK: 'false' }, async () => {
        vi.resetModules();
        const { createApp: buildApp } = await import('../src/app.js');
        const { env: loadedEnv } = await import('../src/config/env.js');
        const app = buildApp();

        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue(new Response('Internal Error', { status: 500 })),
        );
        const res500 = await request(app)
          .post('/api/qeeg/analyze-case')
          .set('x-nodered-secret', loadedEnv.NODERED_INGEST_SECRET)
          .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
          .expect(503);
        expect(res500.body).toMatchObject({
          error: 'QEEG_SERVICE_UNAVAILABLE',
          provenance: 'ERROR',
          degraded: true,
        });

        vi.resetModules();
        const { createApp: buildAppNet } = await import('../src/app.js');
        const { env: envNet } = await import('../src/config/env.js');
        const appNet = buildAppNet();
        vi.stubGlobal(
          'fetch',
          vi.fn().mockRejectedValue(new Error('fetch failed: ECONNREFUSED')),
        );
        const resNet = await request(appNet)
          .post('/api/qeeg/analyze-case')
          .set('x-nodered-secret', envNet.NODERED_INGEST_SECRET)
          .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
          .expect(503);
        expect(resNet.body).toMatchObject({
          error: 'QEEG_SERVICE_UNAVAILABLE',
          provenance: 'ERROR',
          degraded: true,
        });
      });

      // Case B: QEEG_ALLOW_TS_FALLBACK = true -> 200 TS_DSP_FALLBACK degraded: true
      await withTempEnvAsync({ QEEG_ALLOW_TS_FALLBACK: 'true' }, async () => {
        vi.resetModules();
        const { createApp: buildApp } = await import('../src/app.js');
        const { env: loadedEnv } = await import('../src/config/env.js');
        const app = buildApp();

        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue(new Response('Internal Error', { status: 500 })),
        );
        const res500 = await request(app)
          .post('/api/qeeg/analyze-case')
          .set('x-nodered-secret', loadedEnv.NODERED_INGEST_SECRET)
          .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
          .expect(200);
        expect(res500.body).toMatchObject({
          provenance: 'TS_DSP_FALLBACK',
          degraded: true,
          engineSource: 'ts_dsp_fallback',
          fallbackReason: 'UPSTREAM_ERROR',
        });

        vi.resetModules();
        const { createApp: buildAppNet } = await import('../src/app.js');
        const { env: envNet } = await import('../src/config/env.js');
        const appNet = buildAppNet();
        vi.stubGlobal(
          'fetch',
          vi.fn().mockRejectedValue(new Error('fetch failed: ECONNREFUSED')),
        );
        const resNet = await request(appNet)
          .post('/api/qeeg/analyze-case')
          .set('x-nodered-secret', envNet.NODERED_INGEST_SECRET)
          .send({ caseId: 'case_ich_hemorrhage', timeWindowSec: 6, notch50Hz: true })
          .expect(200);
        expect(resNet.body).toMatchObject({
          provenance: 'TS_DSP_FALLBACK',
          degraded: true,
          engineSource: 'ts_dsp_fallback',
          fallbackReason: 'NETWORK_OR_TIMEOUT',
        });
      });
    });

    it('ingestEpoch rejects provenance=ERROR with 422 and persists provenance/degraded in qeegResultJson', async () => {
      const dev = makeFakeDevice({ deviceCode: 'DEV-01' });
      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(dev);
      const createSessionSpy = vi
        .spyOn(prisma.deviceRecordingSession, 'create')
        .mockImplementation((async (args: { data: Record<string, unknown> }) => ({
          id: 'sess-rec-1',
          ...args.data,
          startedAt: new Date(),
          endedAt: new Date(),
        })) as unknown as typeof prisma.deviceRecordingSession.create);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      await expect(
        ingestEpoch({
          deviceCode: 'DEV-01',
          provenance: 'ERROR',
          degraded: true,
          sampleCount: 100,
          durationSec: 4,
        }),
      ).rejects.toMatchObject({
        status: 422,
        code: 'QEEG_ERROR_RESULT_REJECTED',
      });
      expect(createSessionSpy).not.toHaveBeenCalled();

      const okRes = await ingestEpoch({
        deviceCode: 'DEV-01',
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
        fallbackReason: 'UPSTREAM_ERROR',
        sampleCount: 2000,
        durationSec: 4,
        qeegResultJson: { status: 'SUCCESS', biomarkers: { meanDar: 1.2 } },
      });

      expect(okRes.ok).toBe(true);
      expect(createSessionSpy).toHaveBeenCalledTimes(1);
      const createdCall = createSessionSpy.mock.calls[0]?.[0] as {
        data: { qeegResultJson: Record<string, unknown> };
      };
      expect(createdCall.data.qeegResultJson).toMatchObject({
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
        fallbackReason: 'UPSTREAM_ERROR',
      });
      const storedSession = okRes.session as DeviceRecordingSession;
      expect(storedSession.id).toBe('sess-rec-1');
    });

    it('Node-RED fn-wrap-epoch rejects provenance=ERROR / non-2xx and forwards provenance & degraded on valid responses', () => {
      const ctx = createNodeContext({
        ingestSecret: TEST_NODERED_SECRET,
        apiBaseUrl: 'http://127.0.0.1:4000',
      });
      const epochMeta = {
        deviceCode: 'DEV-01',
        montage: 'neurolink6',
        sampleRateSps: 500,
        sampleCount: 2000,
        durationSec: 4,
        channelNames: ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'],
        csvSummary: 'F3,F4\n1,2',
      };

      // Rejects provenance: 'ERROR'
      const rejectedProv = ctx.run('fn-wrap-epoch', {
        statusCode: 200,
        payload: { status: 'ERROR', provenance: 'ERROR', degraded: true },
        _epochMeta: epochMeta,
      });
      expect(rejectedProv).toBeNull();
      expect(ctx.node.error).toHaveBeenCalled();

      // Rejects HTTP 502 error response
      const rejectedStatus = ctx.run('fn-wrap-epoch', {
        statusCode: 502,
        payload: { error: 'QEEG_UPSTREAM_AUTH_FAILED', provenance: 'ERROR', degraded: true },
        _epochMeta: epochMeta,
      });
      expect(rejectedStatus).toBeNull();

      // Forwards TS_DSP_FALLBACK + degraded: true
      const forwarded = ctx.run('fn-wrap-epoch', {
        statusCode: 200,
        payload: {
          status: 'SUCCESS',
          provenance: 'TS_DSP_FALLBACK',
          degraded: true,
          engineSource: 'ts_dsp_fallback',
        },
        _epochMeta: epochMeta,
      }) as { url: string; payload: Record<string, unknown> };

      expect(forwarded.url).toBe('http://127.0.0.1:4000/api/devices/ingest/epoch');
      expect(forwarded.payload).toMatchObject({
        deviceCode: 'DEV-01',
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
      });
    });
  });

  // -------------------------------------------------------------------------
  // 6. F-SWEEP: flows.json + settings.js TTL sweep
  // -------------------------------------------------------------------------
  describe('6. F-SWEEP: Dynamic TTL sweep scheduler & settings.js clamping', () => {
    it('inj-ttl-sweep has once:true, repeat:"" and fn-ttl-scheduler clamps [500,60000], clears prior timer, and cleans up on finalize', () => {
      const flows = readFlows();
      const injectNode = flows.find((n) => n.id === 'inj-ttl-sweep');
      expect(injectNode).toBeDefined();
      expect(injectNode?.once).toBe(true);
      expect(injectNode?.repeat).toBe('');

      vi.useFakeTimers();
      const clearSpy = vi.spyOn(globalThis, 'clearInterval');

      const ctxLow = createNodeContext({ ttlSweepMs: 10 });
      ctxLow.run('fn-ttl-scheduler');
      expect(ctxLow.node.status).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'every 500ms' }),
      );
      vi.advanceTimersByTime(500);
      expect(ctxLow.node.send).toHaveBeenCalledTimes(1);

      // Re-running clears prior timer and clamps high bound 999999 -> 60000
      ctxLow.globalMap.ttlSweepMs = 999999;
      ctxLow.run('fn-ttl-scheduler');
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(ctxLow.node.status).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: 'every 60000ms' }),
      );

      // finalize cleans up active timer
      ctxLow.runFinalize('fn-ttl-scheduler');
      expect(clearSpy).toHaveBeenCalledTimes(2);
      expect(ctxLow.contextMap.sweepTimer).toBeNull();
    });

    it('settings.js clamps invalid NODERED_TTL_SWEEP_MS values (abc / -5 / 999999)', () => {
      const sInvalid = loadNodeRedSettings({
        NODE_ENV: 'test',
        NODERED_INGEST_SECRET: TEST_NODERED_SECRET,
        NODERED_TTL_SWEEP_MS: 'abc',
      });
      expect((sInvalid.functionGlobalContext as Record<string, unknown>).ttlSweepMs).toBe(5000);

      const sNeg = loadNodeRedSettings({
        NODE_ENV: 'test',
        NODERED_INGEST_SECRET: TEST_NODERED_SECRET,
        NODERED_TTL_SWEEP_MS: '-5',
      });
      expect((sNeg.functionGlobalContext as Record<string, unknown>).ttlSweepMs).toBe(500);

      const sHigh = loadNodeRedSettings({
        NODE_ENV: 'test',
        NODERED_INGEST_SECRET: TEST_NODERED_SECRET,
        NODERED_TTL_SWEEP_MS: '999999',
      });
      expect((sHigh.functionGlobalContext as Record<string, unknown>).ttlSweepMs).toBe(60000);
    });
  });

  // -------------------------------------------------------------------------
  // 7. F-CLOSE: fn-ws-status, fn-decode-esp32 disconnect, handleIngestHeartbeat WS_CLOSED
  // -------------------------------------------------------------------------
  describe('7. F-CLOSE: Instant WS disconnect detection & immediate command failure', () => {
    it('fn-ws-status preserves remaining live sessions on count=1 and evicts all sessions emitting WS_CLOSED on count=0', () => {
      const ctx = createNodeContext({
        ingestSecret: TEST_NODERED_SECRET,
        apiBaseUrl: 'http://127.0.0.1:4000',
        gatewayBootId: 'boot-ws-1',
        gwSessionsById: {
          s1: { sessionId: 's1', deviceCode: 'DEV-1', authenticated: true, sessionSeq: 1 },
          s2: { sessionId: 's2', deviceCode: 'DEV-2', authenticated: true, sessionSeq: 2 },
        },
        gwSessionByDevice: { 'DEV-1': 's1', 'DEV-2': 's2' },
        gwRxBySession: { s1: 1, s2: 1 },
      });

      const partialOut = ctx.run('fn-ws-status', { status: { text: 'connected 1' } });
      expect(partialOut).toBeNull();
      expect(Object.keys(ctx.globalMap.gwSessionsById as Record<string, unknown>)).toEqual([
        's1',
        's2',
      ]);

      const zeroOut = ctx.run('fn-ws-status', { status: { text: 'connected 0' } }) as Array<
        Array<{ payload: Record<string, unknown> }>
      >;
      expect(Array.isArray(zeroOut)).toBe(true);
      const events = zeroOut[0]!;
      expect(events).toHaveLength(2);
      expect(events.map((e) => e.payload)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            deviceCode: 'DEV-1',
            status: 'OFFLINE',
            disconnectReason: 'WS_CLOSED',
            gatewayBootId: 'boot-ws-1',
          }),
          expect.objectContaining({
            deviceCode: 'DEV-2',
            status: 'OFFLINE',
            disconnectReason: 'WS_CLOSED',
            gatewayBootId: 'boot-ws-1',
          }),
        ]),
      );
      expect(Object.keys(ctx.globalMap.gwSessionsById as Record<string, unknown>)).toHaveLength(0);
      expect(Object.keys(ctx.globalMap.gwSessionByDevice as Record<string, unknown>)).toHaveLength(0);
    });

    it('fn-decode-esp32 handles graceful disconnect and handleIngestHeartbeat WS_CLOSED fails in-flight commands immediately with DEVICE_DISCONNECTED', async () => {
      const ctx = createNodeContext({
        ingestSecret: TEST_NODERED_SECRET,
        apiBaseUrl: 'http://127.0.0.1:4000',
        gatewayBootId: 'boot-graceful-1',
        gwSessionsById: {
          'sess-g1': {
            sessionId: 'sess-g1',
            deviceCode: 'DEV-01',
            authenticated: true,
            sessionSeq: 7,
            connectedAt: Date.now(),
            lastSeenAt: Date.now(),
          },
        },
        gwSessionByDevice: { 'DEV-01': 'sess-g1' },
      });

      const out = ctx.run('fn-decode-esp32', {
        _session: { id: 'sess-g1' },
        payload: { type: 'disconnect', deviceCode: 'DEV-01' },
      }) as { topic: string; url: string; payload: Record<string, unknown> };

      expect(out.topic).toBe('heartbeat');
      expect(out.url).toBe('http://127.0.0.1:4000/api/devices/ingest/heartbeat');
      expect(out.payload).toMatchObject({
        deviceCode: 'DEV-01',
        sessionSeq: 7,
        status: 'OFFLINE',
        disconnectReason: 'WS_CLOSED',
        gatewayBootId: 'boot-graceful-1',
      });
      expect(ctx.globalMap.gwSessionsById).toEqual({});

      // Backend handleIngestHeartbeat with WS_CLOSED fails in-flight commands immediately as DEVICE_DISCONNECTED
      const dev = makeFakeDevice({ deviceCode: 'DEV-01', status: 'ONLINE' });
      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(dev);
      vi.spyOn(prisma.hardwareDevice, 'update').mockResolvedValue({
        ...dev,
        status: 'OFFLINE',
        connectionSource: 'NONE',
      });
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const cmd = commandTracker.create({
        deviceId: dev.id,
        deviceCode: dev.deviceCode,
        command: 'REC_START',
        via: 'NODERED_HTTP',
      });
      commandTracker.markSent(cmd.commandId, 'NODERED_HTTP');

      await handleIngestHeartbeat({
        deviceCode: 'DEV-01',
        status: 'OFFLINE',
        disconnectReason: 'WS_CLOSED',
      });

      const updatedCmd = commandTracker.get(cmd.commandId);
      expect(updatedCmd?.status).toBe('FAILED');
      expect(updatedCmd?.errorCode).toBe('DEVICE_DISCONNECTED');
    });
  });

  // -------------------------------------------------------------------------
  // 8. STATE-BOOT: createStateStoreBundle
  // -------------------------------------------------------------------------
  describe('8. STATE-BOOT: createStateStoreBundle repository isolation', () => {
    it('postgres mode instantiates zero JSON repos, json mode instantiates only JSON repos, and invalid backend throws INVALID_STATE_STORE_BACKEND', async () => {
      const pgBundle = createStateStoreBundle({
        config: {
          backend: 'postgres',
          postgresOptIn: true,
          shadowLogLimitPerMinute: 50,
          nodeEnv: 'development',
          databaseUrl: 'postgresql://unused_unit_only@127.0.0.1:5432/unused',
        },
        prismaClient: prisma,
      });
      expect(pgBundle.mode).toBe('postgres');
      expect(pgBundle.eegRepo).toBeInstanceOf(PrismaEegDatasetRepository);
      expect(pgBundle.communityRepo).toBeInstanceOf(PrismaCommunityRepository);
      expect(pgBundle.eegRepo).not.toBeInstanceOf(JsonEegDatasetRepository);
      expect(pgBundle.communityRepo).not.toBeInstanceOf(JsonCommunityRepository);

      const jsonBundle = createStateStoreBundle({
        config: {
          backend: 'json',
          postgresOptIn: false,
          shadowLogLimitPerMinute: 50,
          nodeEnv: 'test',
          databaseUrl: '',
        },
        prismaClient: prisma,
      });
      expect(jsonBundle.mode).toBe('json');
      expect(jsonBundle.eegRepo).toBeInstanceOf(JsonEegDatasetRepository);
      expect(jsonBundle.communityRepo).toBeInstanceOf(JsonCommunityRepository);
      expect(jsonBundle.eegRepo).not.toBeInstanceOf(PrismaEegDatasetRepository);
      expect(jsonBundle.communityRepo).not.toBeInstanceOf(PrismaCommunityRepository);

      // Verify zero JSON constructor invocations via spy module isolation
      vi.resetModules();
      const jsonEegCtor = vi.fn();
      const jsonCommCtor = vi.fn();
      vi.doMock('../src/modules/state-store/json-eeg-dataset.repository.js', () => ({
        JsonEegDatasetRepository: jsonEegCtor,
      }));
      vi.doMock('../src/modules/state-store/json-community.repository.js', () => ({
        JsonCommunityRepository: jsonCommCtor,
      }));
      const { createStateStoreBundle: isolatedCreate } = await import(
        '../src/modules/state-store/state-store.registry.js'
      );
      isolatedCreate({
        config: {
          backend: 'postgres',
          postgresOptIn: true,
          shadowLogLimitPerMinute: 50,
          nodeEnv: 'development',
          databaseUrl: 'postgresql://unused',
        },
        prismaClient: prisma,
      });
      expect(jsonEegCtor).not.toHaveBeenCalled();
      expect(jsonCommCtor).not.toHaveBeenCalled();
      vi.doUnmock('../src/modules/state-store/json-eeg-dataset.repository.js');
      vi.doUnmock('../src/modules/state-store/json-community.repository.js');

      expect(() =>
        createStateStoreBundle({
          config: {
            backend: 'invalid_backend' as unknown as 'json',
            postgresOptIn: false,
            shadowLogLimitPerMinute: 50,
            nodeEnv: 'test',
            databaseUrl: '',
          },
          prismaClient: prisma,
        }),
      ).toThrow(/INVALID_STATE_STORE_BACKEND/);
    });
  });

  // -------------------------------------------------------------------------
  // 9. BIND: env.ts HOST default & override
  // -------------------------------------------------------------------------
  describe('9. BIND: env.ts HOST default & explicit override', () => {
    it('defaults HOST to 127.0.0.1 and honors explicit override', async () => {
      await withTempEnvAsync({ HOST: undefined }, async () => {
        vi.resetModules();
        const { env: envDefault } = await import('../src/config/env.js');
        expect(envDefault.HOST).toBe('127.0.0.1');
      });

      await withTempEnvAsync({ HOST: '0.0.0.0' }, async () => {
        vi.resetModules();
        const { env: envOverride } = await import('../src/config/env.js');
        expect(envOverride.HOST).toBe('0.0.0.0');
      });
    });
  });

  // -------------------------------------------------------------------------
  // 10. CM08: deviceCode validation across protocol, schemas & Node-RED
  // -------------------------------------------------------------------------
  describe('10. CM08: Unified deviceCode validation & normalization', () => {
    it('accepts DEV.01, SIM-DEP2D.A, and normalizes lowercase dev-01 -> DEV-01 while rejecting 1-char and 41-char IDs everywhere', async () => {
      const validIds = ['DEV.01', 'SIM-DEP2D.A', 'dev-01'];
      const invalidIds = ['A', 'A'.repeat(41)];

      const nrSettings = loadNodeRedSettings({
        NODE_ENV: 'test',
        NODERED_INGEST_SECRET: TEST_NODERED_SECRET,
      });
      const nrRegex = (nrSettings.functionGlobalContext as Record<string, unknown>)
        .deviceCodeRegex as RegExp;

      for (const code of validIds) {
        expect(isValidDeviceCode(code)).toBe(true);
        expect(deviceCodeSchema.safeParse(code).success).toBe(true);
        expect(createDeviceSchema.safeParse({ name: 'Test Dev', deviceCode: code }).success).toBe(
          true,
        );
        expect(
          gatewayVerifyAuthSchema.safeParse({ deviceCode: code, deviceKey: '12345678' }).success,
        ).toBe(true);
        expect(ingestHeartbeatSchema.safeParse({ deviceCode: code }).success).toBe(true);
        expect(
          ingestCommandAckSchema.safeParse({
            deviceCode: code,
            commandId: 'cmd-1',
            status: 'OK',
          }).success,
        ).toBe(true);
        expect(nrRegex.test(code)).toBe(true);
      }

      expect(normalizeDeviceCode('dev-01')).toBe('DEV-01');

      // registerDevice normalizes lowercase dev-01 -> DEV-01
      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(null);
      const createSpy = vi
        .spyOn(prisma.hardwareDevice, 'create')
        .mockImplementation((async (args: { data: { deviceCode: string } }) =>
          makeFakeDevice({ deviceCode: args.data.deviceCode })) as unknown as typeof prisma.hardwareDevice.create);

      const registered = await registerDevice(
        'owner-1',
        createDeviceSchema.parse({ name: 'Lowercase Unit', deviceCode: 'dev-01' }),
      );
      expect(registered.device.deviceCode).toBe('DEV-01');
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ deviceCode: 'DEV-01' }) }),
      );

      for (const badCode of invalidIds) {
        expect(isValidDeviceCode(badCode)).toBe(false);
        expect(deviceCodeSchema.safeParse(badCode).success).toBe(false);
        expect(createDeviceSchema.safeParse({ name: 'Bad Dev', deviceCode: badCode }).success).toBe(
          false,
        );
        expect(
          gatewayVerifyAuthSchema.safeParse({ deviceCode: badCode, deviceKey: '12345678' }).success,
        ).toBe(false);
        expect(ingestHeartbeatSchema.safeParse({ deviceCode: badCode }).success).toBe(false);
        expect(
          ingestCommandAckSchema.safeParse({
            deviceCode: badCode,
            commandId: 'cmd-1',
            status: 'OK',
          }).success,
        ).toBe(false);
        expect(nrRegex.test(badCode)).toBe(false);
      }
    });
  });
});
