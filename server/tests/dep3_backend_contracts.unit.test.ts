import { EventEmitter } from 'node:events';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type { DeviceAlert, DeviceRecordingSession, HardwareDevice } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../src/lib/crypto.js';
import { prisma } from '../src/lib/prisma.js';
import {
  captureRecordingSession,
  extractSessionProvenance,
  handleIngestHeartbeat,
  ingestAlert,
  ingestEpoch,
  ingestSamples,
  ingestTelemetry,
  listDevicesDashboard,
  serializeDevice,
} from '../src/modules/devices/devices.service.js';
import {
  closeAllHardwareWsConnections,
  handleUpgrade,
  runWsTtlSweep,
} from '../src/modules/devices/hardware.ws.js';
import { realtimeBus } from '../src/modules/realtime/realtime.bus.js';

const KEY_A = 'dep3-synthetic-key-a-123456';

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

  public pushClientFrame(opcode: number, data: string | Buffer): void {
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const len = payload.length;
    const mask = [0x11, 0x22, 0x33, 0x44] as const;
    const frame = Buffer.allocUnsafe(2 + 4 + len);
    frame[0] = 0x80 | (opcode & 0x0f);
    frame[1] = 0x80 | len;
    frame[2] = mask[0];
    frame[3] = mask[1];
    frame[4] = mask[2];
    frame[5] = mask[3];
    for (let i = 0; i < len; i++) {
      frame[6 + i] = payload[i]! ^ mask[i & 3]!;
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
    id: '00000000-0000-4000-8000-000000000301',
    ownerId: 'owner-dep3-1',
    deviceCode: 'DEV-DEP3-A',
    name: 'NeuroLink Dep3 Unit',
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
    lastAiBsi: 0.08,
    lastAiDar: 1.1,
    lastLeadOffMask: 0,
    sdRecording: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function mockDeviceStore(devices: HardwareDevice[]) {
  const byId = new Map(devices.map((d) => [d.id, { ...d }]));

  vi.spyOn(prisma.hardwareDevice, 'findUnique').mockImplementation((async (args: {
    where: { id?: string; deviceCode?: string };
  }) => {
    if (args.where.id) {
      const dev = byId.get(args.where.id);
      return dev ? { ...dev } : null;
    }
    if (args.where.deviceCode) {
      for (const dev of byId.values()) {
        if (dev.deviceCode === args.where.deviceCode) return { ...dev };
      }
    }
    return null;
  }) as unknown as typeof prisma.hardwareDevice.findUnique);

  vi.spyOn(prisma.hardwareDevice, 'update').mockImplementation((async (args: {
    where: { id: string };
    data: Partial<HardwareDevice>;
  }) => {
    const existing = byId.get(args.where.id);
    if (!existing) throw new Error('Mock device not found');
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

  return { byId };
}

function makeFakeSamples(count = 24): number[][] {
  return Array.from({ length: count }, (_, i) => [
    Math.sin(i * 0.2) * 15,
    Math.cos(i * 0.2) * 15,
    1.1,
    2.2,
    3.3,
    4.4,
    5.5,
    6.6,
  ]);
}

afterEach(() => {
  closeAllHardwareWsConnections();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('DEP-3 Backend Contracts (GAP-02, GAP-03, GAP-06)', () => {
  // -------------------------------------------------------------------------
  // GAP-02: device:heartbeat & device:status SSE emissions
  // -------------------------------------------------------------------------
  describe('GAP-02: WS_DIRECT & devices.service SSE device:heartbeat / device:status', () => {
    it('emits device:heartbeat + device:status on WS connect, debounces 0x0A Pong, always emits JSON heartbeat, and emits OFFLINE only for active session', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-27T09:00:00.000Z'));

      const dev = makeDevice({ status: 'OFFLINE' });
      mockDeviceStore([dev]);
      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock1 = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-DEP3-A', { 'x-device-key': KEY_A }),
        sock1 as unknown as Duplex,
        Buffer.alloc(0),
      );

      // Connect emitted device:heartbeat & device:status
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:heartbeat',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          connectionSource: 'WS_DIRECT',
          status: 'ONLINE',
          sessionSeq: 0,
        }),
      );
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          status: 'ONLINE',
          previousStatus: 'OFFLINE',
          connectionSource: 'WS_DIRECT',
          reason: 'WS_CONNECTED',
        }),
      );

      // Secret leak check
      const serializedEvents = JSON.stringify(emitSpy.mock.calls);
      expect(serializedEvents).not.toContain(dev.apiKeyHash);
      expect(serializedEvents).not.toContain(KEY_A);

      emitSpy.mockClear();

      // 0x0A Pong emits immediately once, then debounced within <1000ms, then emits again at >=1000ms
      sock1.pushClientFrame(0x0a, 'pong1');
      sock1.pushClientFrame(0x0a, 'pong2');
      const pongCallsImmediate = emitSpy.mock.calls.filter((c) => c[1] === 'device:heartbeat');
      expect(pongCallsImmediate).toHaveLength(1);

      vi.advanceTimersByTime(1000);
      sock1.pushClientFrame(0x0a, 'pong3');
      const pongCallsAfterDebounce = emitSpy.mock.calls.filter((c) => c[1] === 'device:heartbeat');
      expect(pongCallsAfterDebounce).toHaveLength(2);

      // JSON heartbeat always emits with seq
      emitSpy.mockClear();
      sock1.pushClientFrame(
        0x01,
        JSON.stringify({ type: 'heartbeat', deviceCode: dev.deviceCode, seq: 42 }),
      );
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:heartbeat',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          sessionSeq: 42,
          connectionSource: 'WS_DIRECT',
          status: 'ONLINE',
        }),
      );

      // Session replacement: sock1 becomes stale; destroying sock1 must NOT emit OFFLINE
      emitSpy.mockClear();
      const sock2 = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-DEP3-A', { 'x-device-key': KEY_A }),
        sock2 as unknown as Duplex,
        Buffer.alloc(0),
      );
      emitSpy.mockClear();
      sock1.destroy();
      expect(
        emitSpy.mock.calls.some(
          (c) =>
            (c[1] === 'device:status' || c[1] === 'device:heartbeat') &&
            (c[2] as Record<string, unknown>).status === 'OFFLINE',
        ),
      ).toBe(false);

      // Destroying active sock2 DOES emit OFFLINE device:heartbeat & device:status
      emitSpy.mockClear();
      sock2.destroy();
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:heartbeat',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          connectionSource: 'WS_DIRECT',
          status: 'OFFLINE',
        }),
      );
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          status: 'OFFLINE',
          previousStatus: 'ONLINE',
          connectionSource: 'NONE',
          reason: 'WS_DISCONNECTED',
        }),
      );
    });

    it('emits device:heartbeat and device:status (HEARTBEAT_TIMEOUT) on WS TTL sweep', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-27T09:10:00.000Z'));

      const dev = makeDevice({ status: 'ALERT' });
      mockDeviceStore([dev]);
      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const sock = new MockWsDuplex();
      await handleUpgrade(
        createUpgradeReq('/ws/hardware?deviceCode=DEV-DEP3-A', { 'x-device-key': KEY_A }),
        sock as unknown as Duplex,
        Buffer.alloc(0),
      );

      emitSpy.mockClear();
      vi.advanceTimersByTime(31_000);
      const expired = await runWsTtlSweep(Date.now());
      expect(expired).toContain(dev.deviceCode);

      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:heartbeat',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          connectionSource: 'WS_DIRECT',
          status: 'OFFLINE',
        }),
      );
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          status: 'OFFLINE',
          previousStatus: 'ALERT',
          connectionSource: 'NONE',
          reason: 'HEARTBEAT_TIMEOUT',
        }),
      );
    });

    it('emits device:status on status transitions in handleIngestHeartbeat, ingestTelemetry, ingestAlert, and ingestSamples', async () => {
      const dev = makeDevice({ status: 'OFFLINE' });
      mockDeviceStore([dev]);
      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      // 1. handleIngestHeartbeat: OFFLINE -> ONLINE (keeps device:heartbeat intact)
      await handleIngestHeartbeat({
        deviceCode: dev.deviceCode,
        status: 'ONLINE',
        sessionSeq: 3,
        gatewayBootId: 'boot-1',
      });
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:heartbeat',
        expect.objectContaining({ deviceId: dev.id, status: 'ONLINE' }),
      );
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          status: 'ONLINE',
          previousStatus: 'OFFLINE',
          sessionSeq: 3,
          gatewayBootId: 'boot-1',
          reason: 'HEARTBEAT',
        }),
      );

      // 2. handleIngestHeartbeat: ONLINE -> ONLINE (no status transition -> no device:status)
      emitSpy.mockClear();
      await handleIngestHeartbeat({ deviceCode: dev.deviceCode, status: 'ONLINE', seq: 4 });
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:heartbeat',
        expect.objectContaining({ deviceId: dev.id, status: 'ONLINE', seq: 4 }),
      );
      expect(emitSpy.mock.calls.some((c) => c[1] === 'device:status')).toBe(false);

      // 3. ingestSamples: ONLINE -> STREAMING (device:status + device:waveform with deviceId & deviceCode)
      emitSpy.mockClear();
      await ingestSamples({
        deviceCode: dev.deviceCode,
        samples: [[1, 2, 3, 4, 5, 6, 7, 8]],
        source: 'WS_DIRECT',
        forceEmit: true,
      });
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          status: 'STREAMING',
          previousStatus: 'ONLINE',
          reason: 'SAMPLES_STREAMING',
        }),
      );
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:waveform',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
        }),
      );

      // 4. ingestTelemetry: STREAMING -> ALERT (mock $transaction array batching & alert creation)
      vi.spyOn(prisma.deviceTelemetryLog, 'create').mockImplementation((async (args: {
        data: Record<string, unknown>;
      }) => ({
        id: 'tlog-1',
        ...args.data,
      })) as unknown as typeof prisma.deviceTelemetryLog.create);
      vi.spyOn(prisma, '$transaction').mockImplementation((async (arg: unknown) => {
        if (Array.isArray(arg)) return Promise.all(arg);
        if (typeof arg === 'function') return arg(prisma);
        return arg;
      }) as unknown as typeof prisma.$transaction);
      vi.spyOn(prisma.deviceAlert, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.deviceAlert, 'create').mockImplementation((async (args: {
        data: Record<string, unknown>;
      }) => ({
        id: 'alert-1',
        acknowledged: false,
        acknowledgedAt: null,
        createdAt: new Date(),
        ...args.data,
      })) as unknown as typeof prisma.deviceAlert.create);

      emitSpy.mockClear();
      const telRes = await ingestTelemetry({
        deviceCode: dev.deviceCode,
        telemetry: { ai_state: 'STROKE_ALERT', sps: 498.5, vbat_mv: 3850, bat_pct: 80 },
      });
      expect(telRes.device.actualSps).toBe(498.5);
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          status: 'ALERT',
          previousStatus: 'STREAMING',
          reason: 'STROKE_ALERT',
        }),
      );

      // 5. ingestAlert CRITICAL on an ONLINE device -> ALERT
      const devOnline = makeDevice({
        id: '00000000-0000-4000-8000-000000000302',
        deviceCode: 'DEV-DEP3-B',
        status: 'ONLINE',
      });
      mockDeviceStore([devOnline]);
      vi.spyOn(prisma.deviceAlert, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.deviceAlert, 'create').mockResolvedValue({
        id: 'alert-crit-1',
        deviceId: devOnline.id,
        severity: 'CRITICAL',
        code: 'CRIT_TEST',
        message: 'Critical test alert',
        acknowledged: false,
        acknowledgedAt: null,
        createdAt: new Date(),
      } as DeviceAlert);

      emitSpy.mockClear();
      await ingestAlert({
        deviceCode: devOnline.deviceCode,
        severity: 'CRITICAL',
        code: 'CRIT_TEST',
        message: 'Critical test alert',
      });
      expect(emitSpy).toHaveBeenCalledWith(
        devOnline.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: devOnline.id,
          deviceCode: devOnline.deviceCode,
          status: 'ALERT',
          previousStatus: 'ONLINE',
          reason: 'CRIT_TEST',
        }),
      );

      // 6. handleIngestHeartbeat OFFLINE -> emits device:status OFFLINE
      emitSpy.mockClear();
      await handleIngestHeartbeat({
        deviceCode: devOnline.deviceCode,
        status: 'OFFLINE',
        disconnectReason: 'TTL_EXPIRED',
      });
      expect(emitSpy).toHaveBeenCalledWith(
        devOnline.ownerId,
        'device:status',
        expect.objectContaining({
          deviceId: devOnline.id,
          deviceCode: devOnline.deviceCode,
          status: 'OFFLINE',
          previousStatus: 'ALERT',
          connectionSource: 'NONE',
          reason: 'TTL_EXPIRED',
        }),
      );
    });
  });

  // -------------------------------------------------------------------------
  // GAP-03: actualSps & Processing Provenance on SerializedHardwareDevice
  // -------------------------------------------------------------------------
  describe('GAP-03: extractSessionProvenance & batched listDevicesDashboard enrichment', () => {
    it('extractSessionProvenance maps ts_dsp_fallback, python_qeeg_service, explicit degraded/error, and missing/unknown', () => {
      expect(extractSessionProvenance({ engineSource: 'ts_dsp_fallback' })).toEqual({
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
      });
      expect(extractSessionProvenance({ engineSource: 'python_qeeg_service' })).toEqual({
        provenance: 'PYTHON_QEEG',
        degraded: false,
        engineSource: 'python_qeeg_service',
      });
      expect(
        extractSessionProvenance({
          provenance: 'DEGRADED',
          degraded: true,
          engineSource: 'none',
        }),
      ).toEqual({
        provenance: 'DEGRADED',
        degraded: true,
        engineSource: 'none',
      });
      expect(extractSessionProvenance(null)).toEqual({
        provenance: null,
        degraded: null,
        engineSource: null,
      });
      expect(extractSessionProvenance({ provenance: 'UNKNOWN_X' })).toEqual({
        provenance: null,
        degraded: null,
        engineSource: null,
      });
    });

    it('listDevicesDashboard batches telemetry & session queries (no N+1) and handles unmocked delegates gracefully', async () => {
      const dev1 = makeDevice({ id: 'dev-batch-1', deviceCode: 'DEV-B1' });
      const dev2 = makeDevice({ id: 'dev-batch-2', deviceCode: 'DEV-B2' });

      vi.spyOn(prisma.hardwareDevice, 'findMany').mockResolvedValue([dev1, dev2]);
      vi.spyOn(prisma.deviceAlert, 'findMany').mockResolvedValue([]);
      const sessFindMany = vi.spyOn(prisma.deviceRecordingSession, 'findMany').mockResolvedValue([
        {
          id: 'sess-1',
          deviceId: dev1.id,
          ownerId: dev1.ownerId,
          title: 'Py Session',
          montage: 'neurolink6',
          sampleRateSps: 500,
          channelNames: ['F3', 'F4'],
          sampleCount: 500,
          durationSec: 1,
          csvSummary: null,
          qeegResultJson: {
            provenance: 'PYTHON_QEEG',
            degraded: false,
            engineSource: 'python_qeeg_service',
          },
          startedAt: new Date('2026-12-27T08:00:00.000Z'),
          endedAt: new Date('2026-12-27T08:00:01.000Z'),
        } as unknown as DeviceRecordingSession,
        {
          id: 'sess-2',
          deviceId: dev2.id,
          ownerId: dev2.ownerId,
          title: 'TS Fallback Session',
          montage: 'neurolink6',
          sampleRateSps: 500,
          channelNames: ['F3', 'F4'],
          sampleCount: 500,
          durationSec: 1,
          csvSummary: null,
          qeegResultJson: {
            engineSource: 'ts_dsp_fallback',
          },
          startedAt: new Date('2026-12-27T08:00:00.000Z'),
          endedAt: new Date('2026-12-27T08:00:01.000Z'),
        } as unknown as DeviceRecordingSession,
      ]);
      const telFindMany = vi
        .spyOn(prisma.deviceTelemetryLog, 'findMany')
        .mockResolvedValue([
          { deviceId: dev1.id, actualSps: 499.2 },
          { deviceId: dev2.id, actualSps: 250.5 },
        ] as unknown as Awaited<ReturnType<typeof prisma.deviceTelemetryLog.findMany>>);

      const dashboard = await listDevicesDashboard(dev1.ownerId, 'USER');

      expect(telFindMany).toHaveBeenCalledTimes(1);
      expect(sessFindMany).toHaveBeenCalledTimes(1);
      expect(dashboard.devices).toHaveLength(2);
      expect(dashboard.devices[0]).toMatchObject({
        id: dev1.id,
        actualSps: 499.2,
        processingProvenance: 'PYTHON_QEEG',
        processingDegraded: false,
        processingEngineSource: 'python_qeeg_service',
      });
      expect(dashboard.devices[1]).toMatchObject({
        id: dev2.id,
        actualSps: 250.5,
        processingProvenance: 'TS_DSP_FALLBACK',
        processingDegraded: true,
        processingEngineSource: 'ts_dsp_fallback',
      });

      // Graceful degradation when telemetry/session delegates reject (no PG in unit tests)
      telFindMany.mockRejectedValue(new Error('PG unavailable'));
      sessFindMany.mockRejectedValue(new Error('PG unavailable'));
      const fallbackDashboard = await listDevicesDashboard(dev1.ownerId, 'USER');
      expect(fallbackDashboard.devices[0]).toMatchObject({
        id: dev1.id,
        actualSps: null,
        processingProvenance: null,
        processingDegraded: null,
        processingEngineSource: null,
      });

      // Direct serializeDevice keeps additive defaults null when omitted
      expect(serializeDevice(dev1)).toMatchObject({
        id: dev1.id,
        actualSps: null,
        processingProvenance: null,
        processingDegraded: null,
        processingEngineSource: null,
      });
    });
  });

  // -------------------------------------------------------------------------
  // GAP-06: captureRecordingSession Provenance & deviceName on ingestEpoch
  // -------------------------------------------------------------------------
  describe('GAP-06: captureRecordingSession provenance & ingestEpoch deviceName SSE', () => {
    it('captureRecordingSession stores TS_DSP_FALLBACK provenance in qeegResultJson, returned session, and SSE payload', async () => {
      const dev = makeDevice({ id: 'dev-cap-1', deviceCode: 'DEV-CAP-1', name: 'Capture Unit 1' });
      mockDeviceStore([dev]);
      const createSpy = vi
        .spyOn(prisma.deviceRecordingSession, 'create')
        .mockImplementation((async (args: { data: Record<string, unknown> }) => ({
          id: 'sess-cap-1',
          ...args.data,
          startedAt: new Date(),
          endedAt: new Date(),
        })) as unknown as typeof prisma.deviceRecordingSession.create);
      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const res = await captureRecordingSession(dev.ownerId, 'USER', dev.id, {
        samples: makeFakeSamples(32),
      });

      const createdData = createSpy.mock.calls[0]?.[0]?.data as {
        qeegResultJson: Record<string, unknown>;
      };
      expect(createdData.qeegResultJson).toMatchObject({
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
        fallbackReason: 'LOCAL_SESSION_CAPTURE_TS_DSP',
      });
      expect(res.session).toMatchObject({
        id: 'sess-cap-1',
        provenance: 'TS_DSP_FALLBACK',
        degraded: true,
        engineSource: 'ts_dsp_fallback',
        fallbackReason: 'LOCAL_SESSION_CAPTURE_TS_DSP',
      });
      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:session',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          session: expect.objectContaining({
            deviceCode: dev.deviceCode,
            deviceName: dev.name,
            provenance: 'TS_DSP_FALLBACK',
            degraded: true,
            engineSource: 'ts_dsp_fallback',
          }),
        }),
      );
    });

    it('ingestEpoch includes deviceName on device:session SSE event', async () => {
      const dev = makeDevice({ id: 'dev-epoch-1', deviceCode: 'DEV-EP-1', name: 'Epoch Unit 1' });
      mockDeviceStore([dev]);
      vi.spyOn(prisma.deviceRecordingSession, 'create').mockImplementation((async (args: {
        data: Record<string, unknown>;
      }) => ({
        id: 'sess-ep-1',
        ...args.data,
        startedAt: new Date(),
        endedAt: new Date(),
      })) as unknown as typeof prisma.deviceRecordingSession.create);
      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      await ingestEpoch({
        deviceCode: dev.deviceCode,
        provenance: 'PYTHON_QEEG',
        degraded: false,
        engineSource: 'python_qeeg_service',
        sampleCount: 500,
        durationSec: 1,
        qeegResultJson: { status: 'SUCCESS' },
      });

      expect(emitSpy).toHaveBeenCalledWith(
        dev.ownerId,
        'device:session',
        expect.objectContaining({
          deviceId: dev.id,
          deviceCode: dev.deviceCode,
          session: expect.objectContaining({
            id: 'sess-ep-1',
            deviceCode: dev.deviceCode,
            deviceName: 'Epoch Unit 1',
          }),
        }),
      );
    });
  });
});
