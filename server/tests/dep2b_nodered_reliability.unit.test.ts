import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type { DeviceAlert, HardwareDevice } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { ingestAlert, ingestTelemetry } from '../src/modules/devices/devices.service.js';
import { realtimeBus } from '../src/modules/realtime/realtime.bus.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const NODERED_SETTINGS_PATH = path.resolve(REPO_ROOT, 'node_red/settings.js');
const NODERED_FLOWS_PATH = path.resolve(REPO_ROOT, 'node_red/flows.json');
const require = createRequire(import.meta.url);

interface FlowNode {
  id: string;
  type: string;
  name?: string;
  server?: string;
  func?: string;
  wires?: string[][];
  links?: string[];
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

function loadNodeRedSettings(overrides: Record<string, string | undefined>) {
  return withTempEnv(overrides, () => {
    delete require.cache[NODERED_SETTINGS_PATH];
    return require(NODERED_SETTINGS_PATH) as Record<string, unknown>;
  });
}

function runNodeRedMiddleware(middleware: unknown, headers: Record<string, string>) {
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

function createNodeContext(
  globalMap: Record<string, unknown> = {},
  flowMap: Record<string, unknown> = {},
  contextMap: Record<string, unknown> = {},
) {
  const defaultSession = { id: 'dep2b-mock-session' };
  const rawDefaultCode =
    typeof globalMap.defaultDeviceCode === 'string' && globalMap.defaultDeviceCode.trim()
      ? globalMap.defaultDeviceCode.trim()
      : null;

  if (rawDefaultCode) {
    if (!globalMap.gwSessionsById) {
      globalMap.gwSessionsById = {
        'dep2b-mock-session': {
          sessionId: 'dep2b-mock-session',
          _session: defaultSession,
          deviceCode: rawDefaultCode,
          authenticated: true,
          authPending: false,
          sessionSeq: 1,
          connectedAt: Date.now(),
          lastSeenAt: Date.now(),
          status: 'ONLINE',
        },
      };
    }
    if (!globalMap.gwSessionByDevice) {
      globalMap.gwSessionByDevice = { [rawDefaultCode]: 'dep2b-mock-session' };
    }
  }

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
      const flows = readFlows();
      const target = flows.find((n) => n.id === nodeId && n.type === 'function');
      if (!target?.func) {
        throw new Error(`Node-RED function node "${nodeId}" not found in flows.json`);
      }

      const effectiveMsg = { ...msg };
      if (nodeId === 'fn-decode-esp32' && effectiveMsg._session === undefined) {
        effectiveMsg._session = defaultSession;
      }
      if (
        nodeId === 'fn-buffer-epoch' &&
        effectiveMsg.deviceCode === undefined &&
        effectiveMsg.topic !== 'flush' &&
        rawDefaultCode
      ) {
        effectiveMsg.deviceCode = rawDefaultCode;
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
      return fn(effectiveMsg);
    },
  };
}

function isNodeReachable(flows: FlowNode[], startId: string, targetId: string): boolean {
  const byId = new Map(flows.map((n) => [n.id, n]));
  const visited = new Set<string>();
  const queue = [startId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (currentId === targetId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const node = byId.get(currentId);
    if (!node) continue;

    if (Array.isArray(node.wires)) {
      for (const port of node.wires) {
        for (const nextId of port) {
          if (!visited.has(nextId)) queue.push(nextId);
        }
      }
    }

    if (node.type === 'link out' && Array.isArray(node.links)) {
      for (const linkId of node.links) {
        if (!visited.has(linkId)) queue.push(linkId);
      }
    }
  }

  return false;
}

function extractEmittedMessages(result: unknown): Array<Record<string, unknown>> {
  if (!result) return [];
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) {
      return first.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }
    return result.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
  }
  if (typeof result === 'object') {
    return [result as Record<string, unknown>];
  }
  return [];
}

function build197ByteFrame(fillValueOrFn: number | ((sampleIdx: number, chIdx: number) => number)): Buffer {
  const frame = Buffer.alloc(197);
  frame[0] = 0xa5;
  frame[1] = 0xc2;
  frame[2] = 0x11;
  frame[3] = 0xd3;
  for (let s = 0; s < 6; s++) {
    for (let ch = 0; ch < 8; ch++) {
      const val = typeof fillValueOrFn === 'function' ? fillValueOrFn(s, ch) : fillValueOrFn;
      frame.writeFloatLE(val, 4 + (s * 8 + ch) * 4);
    }
  }
  frame[196] = 0x5a;
  return frame;
}

function makeMockHardwareDevice(overrides: Partial<HardwareDevice> = {}): HardwareDevice {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    id: 'dev-dep2b-1',
    ownerId: 'user-dep2b-1',
    deviceCode: 'NL-HOLTER-01',
    name: 'Holter Unit DEP-2B',
    model: 'ESP32_ADS1299_V3',
    firmwareVersion: 'V3.0.0',
    montage: 'neurolink6',
    sampleRateSps: 500,
    pgaGain: 24,
    apiKeyHash: 'mock-hash',
    apiKeyPrefix: 'nldev_mock',
    status: 'ONLINE',
    connectionSource: 'NODERED',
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('DEP-2B Node-RED Reliability & Backend Alert Consistency Unit Suite (No PG)', () => {
  describe('DEFECT-1: Single WS Listener Fan-Out, Non-Mutation & Alert Evaluation', () => {
    it('attaches exactly 1 websocket-in node (ws-in-gateway) to ws-listener-hw and reaches decoder, alerts & epoch nodes', () => {
      const flows = readFlows();
      const wsInNodes = flows.filter(
        (n) => n.type === 'websocket in' && n.server === 'ws-listener-hw',
      );
      expect(wsInNodes).toHaveLength(1);
      expect(wsInNodes[0]?.id).toBe('ws-in-gateway');

      expect(isNodeReachable(flows, 'ws-in-gateway', 'fn-decode-esp32')).toBe(true);
      expect(isNodeReachable(flows, 'ws-in-gateway', 'fn-eval-alerts')).toBe(true);
      expect(isNodeReachable(flows, 'ws-in-gateway', 'fn-buffer-epoch')).toBe(true);
    });

    it('fn-decode-esp32 does not mutate incoming msg.payload object or Buffer in place', () => {
      const ctx = createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
      });

      const frozenTelemetry = Object.freeze({
        type: 'telemetry',
        deviceCode: 'NL-HOLTER-01',
        rate_sps: 500,
        vbat_mv: 3320,
        bat_pct: 10,
        ai_state: 'STROKE_ALERT',
        ai_rf_prob: 0.92,
        ai_bsi: 0.71,
        ai_dar: 5.1,
        loff_p: 2,
      });
      const snapshot = JSON.stringify(frozenTelemetry);

      const decodedObj = ctx.run('fn-decode-esp32', { payload: frozenTelemetry }) as Record<
        string,
        unknown
      >;
      expect(decodedObj).toBeTruthy();
      expect(decodedObj.topic).toBe('telemetry');
      expect(JSON.stringify(frozenTelemetry)).toBe(snapshot);

      const binFrame = build197ByteFrame(12.5);
      const binBefore = Buffer.from(binFrame);
      const decodedBin = ctx.run('fn-decode-esp32', { payload: binFrame }) as Record<
        string,
        unknown
      >;
      expect(decodedBin).toBeTruthy();
      expect(decodedBin.topic).toBe('samples');
      expect(binFrame.equals(binBefore)).toBe(true);
    });

    it('fn-eval-alerts evaluates STROKE_ALERT, LOW_BATTERY thresholds, LEAD_OFF, 30s debounce, and ignores malformed/binary', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));

      const ctx = createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
      });

      // 1) STROKE_ALERT + CRITICAL LOW_BATTERY (<3350) + LEAD_OFF
      const critRes = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: JSON.stringify({
            deviceCode: 'NL-HOLTER-01',
            ai_state: 'STROKE_ALERT',
            ai_rf_prob: 0.91,
            ai_bsi: 0.65,
            ai_dar: 4.8,
            vbat_mv: 3300,
            bat_pct: 8,
            loff_p: 0x05,
          }),
        }),
      );
      expect(critRes).toHaveLength(3);
      const byCode = new Map(
        critRes.map((m) => [
          (m.payload as { code: string }).code,
          m.payload as { deviceCode: string; severity: string; code: string; message: string },
        ]),
      );
      expect(byCode.get('STROKE_ALERT')?.severity).toBe('CRITICAL');
      expect(byCode.get('LOW_BATTERY')?.severity).toBe('CRITICAL');
      expect(byCode.get('LEAD_OFF')?.severity).toBe('WARNING');

      // 2) Duplicate within 30s suppressed
      vi.advanceTimersByTime(15_000);
      const suppressedRes = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: {
            deviceCode: 'NL-HOLTER-01',
            ai_state: 'STROKE_ALERT',
            vbat_mv: 3300,
            loff_p: 0x05,
          },
        }),
      );
      expect(suppressedRes).toHaveLength(0);

      // 3) After 30s window, WARNING LOW_BATTERY (3350-3449) emits
      vi.advanceTimersByTime(16_000);
      const warnLowRes = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: {
            deviceCode: 'NL-HOLTER-01',
            ai_state: 'NORMAL',
            vbat_mv: 3350,
            bat_pct: 15,
            loff_p: 0,
          },
        }),
      );
      expect(warnLowRes).toHaveLength(1);
      expect((warnLowRes[0]?.payload as { code: string; severity: string }).code).toBe(
        'LOW_BATTERY',
      );
      expect((warnLowRes[0]?.payload as { code: string; severity: string }).severity).toBe(
        'WARNING',
      );

      // Upper boundary 3449 -> WARNING on another device
      const warnBoundaryRes = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: {
            deviceCode: 'NL-HOLTER-02',
            ai_state: 'NORMAL',
            vbat_mv: 3449,
            bat_pct: 20,
            loff_p: 0,
          },
        }),
      );
      expect(warnBoundaryRes).toHaveLength(1);
      expect((warnBoundaryRes[0]?.payload as { severity: string }).severity).toBe('WARNING');

      // 3450 mV -> no LOW_BATTERY
      const healthyRes = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: {
            deviceCode: 'NL-HOLTER-03',
            ai_state: 'NORMAL',
            vbat_mv: 3450,
            bat_pct: 22,
            loff_p: 0,
          },
        }),
      );
      expect(healthyRes).toHaveLength(0);

      // 4) Ignores malformed JSON, missing/empty payloads, and 197B binary frames
      expect(extractEmittedMessages(ctx.run('fn-eval-alerts', { payload: '{malformed' }))).toEqual(
        [],
      );
      expect(extractEmittedMessages(ctx.run('fn-eval-alerts', { payload: '' }))).toEqual([]);
      expect(extractEmittedMessages(ctx.run('fn-eval-alerts', { payload: null }))).toEqual([]);
      expect(extractEmittedMessages(ctx.run('fn-eval-alerts', { payload: undefined }))).toEqual(
        [],
      );
      expect(
        extractEmittedMessages(ctx.run('fn-eval-alerts', { payload: build197ByteFrame(25.0) })),
      ).toEqual([]);
    });
  });

  describe('DEFECT-2: Epoch Sample-Rate Decimation Alignment & Validation', () => {
    function runSyntheticEpochForRate(rawRateSps: number, fillValue = 12.5) {
      const ctx = createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
      });

      ctx.run('fn-decode-esp32', {
        payload: JSON.stringify({
          type: 'telemetry',
          deviceCode: 'NL-HOLTER-01',
          rate_sps: rawRateSps,
        }),
      });

      const decim = rawRateSps > 500 ? Math.floor(rawRateSps / 500) : 1;
      const expectedEff = Math.round(rawRateSps / decim);
      const expectedSamples = Math.max(250, Math.round(expectedEff * 4));
      const framesNeeded = Math.ceil(expectedSamples / 6);

      let emitted: Record<string, unknown> | null = null;
      for (let i = 0; i < framesNeeded; i++) {
        const res = ctx.run('fn-buffer-epoch', {
          payload: build197ByteFrame((s, ch) => Number((fillValue + (i * 6 + s) * 0.01 + ch * 0.1).toFixed(3))),
        }) as Record<string, unknown> | null;
        if (res) {
          emitted = res;
          break;
        }
      }

      return { emitted, expectedEff, expectedSamples };
    }

    it.each([
      { rawRate: 500, expectedDecim: 1, expectedEff: 500, expectedSamples: 2000 },
      { rawRate: 1000, expectedDecim: 2, expectedEff: 500, expectedSamples: 2000 },
      { rawRate: 2000, expectedDecim: 4, expectedEff: 500, expectedSamples: 2000 },
      { rawRate: 4000, expectedDecim: 8, expectedEff: 500, expectedSamples: 2000 },
      { rawRate: 250, expectedDecim: 1, expectedEff: 250, expectedSamples: 1000 },
      { rawRate: 750, expectedDecim: 1, expectedEff: 750, expectedSamples: 3000 },
    ])(
      'computes effective rate $expectedEff SPS (decim=$expectedDecim) and $expectedSamples samples = 4.0s for raw $rawRate SPS',
      ({ rawRate, expectedEff, expectedSamples }) => {
        const { emitted } = runSyntheticEpochForRate(rawRate);
        expect(emitted).not.toBeNull();
        const payload = emitted!.payload as {
          samplingRateHz: number;
          csvText: string;
        };
        const meta = emitted!._epochMeta as {
          sampleRateSps: number;
          sampleCount: number;
          durationSec: number;
        };

        expect(payload.samplingRateHz).toBe(expectedEff);
        expect(meta.sampleRateSps).toBe(expectedEff);
        expect(meta.sampleCount).toBe(expectedSamples);
        expect(meta.durationSec).toBe(4);
        const lines = payload.csvText.trim().split('\n');
        expect(lines).toHaveLength(expectedSamples + 1);
      },
    );

    it.each([-1, 0, 99999, Number.NaN, 'bad'])(
      'rejects invalid sample rate (%s) in decoder & epoch buffer',
      (badRate) => {
        const ctx = createNodeContext({
          ingestSecret: 'dep2b-test-secret',
          neurolinkApiUrl: 'http://127.0.0.1:4000',
          defaultDeviceCode: 'NL-HOLTER-01',
          hwLastRateSps: 500,
        });

        ctx.run('fn-decode-esp32', {
          payload: {
            type: 'telemetry',
            deviceCode: 'NL-HOLTER-01',
            rate_sps: badRate,
          },
        });
        expect(ctx.globalMap.hwLastRateSps).toBe(500);

        const directBadCtx = createNodeContext({
          ingestSecret: 'dep2b-test-secret',
          neurolinkApiUrl: 'http://127.0.0.1:4000',
          defaultDeviceCode: 'NL-HOLTER-01',
          hwLastRateSps: badRate,
          gwRateByDevice: {
            'NL-HOLTER-01': {
              effectiveRateSps: badRate,
              rawRateSps: badRate,
              invalid: false,
            },
          },
        });

        let emitted: unknown = null;
        for (let i = 0; i < 340; i++) {
          const res = directBadCtx.run('fn-buffer-epoch', {
            payload: build197ByteFrame(5.0),
          });
          if (res) {
            emitted = res;
            break;
          }
        }
        expect(emitted).toBeNull();
        expect(directBadCtx.run('fn-buffer-epoch', { topic: 'flush', payload: 'flush' })).toBeNull();
      },
    );

    it('rejects empty or incomplete epochs on flush', () => {
      const ctx = createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
        hwLastRateSps: 500,
        gwRateByDevice: {
          'NL-HOLTER-01': {
            invalid: false,
            rawRateSps: 500,
            effectiveRateSps: 500,
            decimationFactor: 1,
          },
        },
      });

      // Empty flush
      expect(ctx.run('fn-buffer-epoch', { topic: 'flush', payload: 'flush' })).toBeNull();

      // Incomplete (< 64 samples, e.g. 5 frames = 30 samples)
      for (let i = 0; i < 5; i++) {
        expect(ctx.run('fn-buffer-epoch', { payload: build197ByteFrame(1.0) })).toBeNull();
      }
      expect(ctx.run('fn-buffer-epoch', { topic: 'flush', payload: 'flush' })).toBeNull();
    });

    it('resets buffer cleanly on mid-buffer sample-rate change without mixing stale samples', () => {
      const ctx = createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
      });

      // Phase 1: 500 SPS with marker value 111.5 (300 samples, below 2000 threshold)
      ctx.run('fn-decode-esp32', {
        payload: { type: 'telemetry', deviceCode: 'NL-HOLTER-01', rate_sps: 500 },
      });
      for (let i = 0; i < 50; i++) {
        expect(ctx.run('fn-buffer-epoch', { payload: build197ByteFrame(111.5) })).toBeNull();
      }

      // Phase 2: Mid-buffer rate switch to 250 SPS with marker value 222.5
      ctx.run('fn-decode-esp32', {
        payload: { type: 'telemetry', deviceCode: 'NL-HOLTER-01', rate_sps: 250 },
      });
      let emitted: Record<string, unknown> | null = null;
      for (let i = 0; i < 167; i++) {
        const res = ctx.run('fn-buffer-epoch', { payload: build197ByteFrame(222.5) }) as Record<
          string,
          unknown
        > | null;
        if (res) {
          emitted = res;
          break;
        }
      }

      expect(emitted).not.toBeNull();
      const payload = emitted!.payload as { samplingRateHz: number; csvText: string };
      const meta = emitted!._epochMeta as {
        sampleRateSps: number;
        sampleCount: number;
        durationSec: number;
      };
      expect(payload.samplingRateHz).toBe(250);
      expect(meta.sampleRateSps).toBe(250);
      expect(meta.sampleCount).toBe(1000);
      expect(meta.durationSec).toBe(4);
      expect(payload.csvText).not.toContain('111.5');
      expect(payload.csvText).toContain('222.5');
    });
  });

  describe('DEFECT-3: HTTP Status Guard, Error Handling & Bounded Timeout', () => {
    it('settings.js sets a bounded httpRequestTimeout', () => {
      const settings = loadNodeRedSettings({
        NODE_ENV: 'development',
        NODERED_INGEST_SECRET: 'dep2b-test-secret',
      });
      expect(typeof settings.httpRequestTimeout).toBe('number');
      expect(settings.httpRequestTimeout as number).toBeGreaterThan(0);
      expect(settings.httpRequestTimeout as number).toBeLessThanOrEqual(30_000);
    });

    it('fn-http-status-check and fn-wrap-epoch allow 200 valid JSON object and reject HTTP errors, timeouts, HTML/non-object & error envelopes', () => {
      const flows = readFlows();
      const statusCheckNode = flows.find(
        (n) => n.id === 'fn-http-status-check' && n.type === 'function',
      );
      expect(statusCheckNode).toBeDefined();

      const baseMeta = {
        deviceCode: 'NL-HOLTER-01',
        montage: 'neurolink6',
        sampleRateSps: 500,
        channelNames: ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'],
        sampleCount: 2000,
        durationSec: 4,
        csvSummary: 'F3,F4\n1,2',
      };

      const runGuardPair = (msg: Record<string, unknown>) => {
        const ctx = createNodeContext({
          ingestSecret: 'dep2b-test-secret',
          neurolinkApiUrl: 'http://127.0.0.1:4000',
          defaultDeviceCode: 'NL-HOLTER-01',
        });
        const checked = ctx.run('fn-http-status-check', { ...msg });
        const wrapped = ctx.run('fn-wrap-epoch', { ...msg });
        return { checked, wrapped };
      };

      // Valid 200 response passes
      const okPair = runGuardPair({
        statusCode: 200,
        payload: { engineSource: 'python_qeeg_service', summary: { ok: true } },
        _epochMeta: baseMeta,
      });
      expect(okPair.checked).not.toBeNull();
      expect(okPair.wrapped).not.toBeNull();

      // Invalid HTTP statuses, network errors, timeouts, malformed bodies, error envelopes -> ALL rejected
      const badCases: Array<Record<string, unknown>> = [
        { statusCode: 400, payload: { message: 'Bad Request' }, _epochMeta: baseMeta },
        { statusCode: 401, payload: { message: 'Unauthorized' }, _epochMeta: baseMeta },
        { statusCode: 403, payload: { message: 'Forbidden' }, _epochMeta: baseMeta },
        { statusCode: 500, payload: { message: 'Internal Server Error' }, _epochMeta: baseMeta },
        {
          statusCode: 200,
          error: { message: 'connect ECONNREFUSED 127.0.0.1:4000' },
          payload: { ok: true },
          _epochMeta: baseMeta,
        },
        {
          error: { message: 'Error: ETIMEDOUT' },
          payload: '',
          _epochMeta: baseMeta,
        },
        { statusCode: 200, payload: '<html>502 Bad Gateway</html>', _epochMeta: baseMeta },
        { statusCode: 200, payload: null, _epochMeta: baseMeta },
        { statusCode: 200, payload: undefined, _epochMeta: baseMeta },
        { statusCode: 200, payload: 12345, _epochMeta: baseMeta },
        { statusCode: 200, payload: { error: 'Upstream qEEG failure' }, _epochMeta: baseMeta },
      ];

      for (const badMsg of badCases) {
        const pair = runGuardPair(badMsg);
        expect(pair.checked).toBeNull();
        expect(pair.wrapped).toBeNull();
      }
    });
  });

  describe('DEFECT-4: Backend Alert Debounce & Severity Alignment (Mocked Prisma)', () => {
    it('ingestAlert suppresses duplicate unacked alert within 30s and allows new alert after 30s', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));

      const device = makeMockHardwareDevice();
      const storedAlerts: DeviceAlert[] = [];

      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(device);
      const updateSpy = vi
        .spyOn(prisma.hardwareDevice, 'update')
        .mockResolvedValue({ ...device, status: 'ALERT' });

      vi.spyOn(prisma.deviceAlert, 'findFirst').mockImplementation((async (args?: {
        where?: {
          deviceId?: string;
          code?: string;
          acknowledged?: boolean;
          createdAt?: { gte?: Date };
        };
      }) => {
        const where = args?.where;
        const gte = where?.createdAt?.gte;
        return (
          storedAlerts.find(
            (a) =>
              (!where?.deviceId || a.deviceId === where.deviceId) &&
              (!where?.code || a.code === where.code) &&
              (where?.acknowledged === undefined || a.acknowledged === where.acknowledged) &&
              (!gte || a.createdAt >= gte),
          ) ?? null
        );
      }) as unknown as typeof prisma.deviceAlert.findFirst);

      const createSpy = vi.spyOn(prisma.deviceAlert, 'create').mockImplementation((async (args: {
        data: {
          deviceId: string;
          severity: DeviceAlert['severity'];
          code: string;
          message: string;
        };
      }) => {
        const created: DeviceAlert = {
          id: `alert-${storedAlerts.length + 1}`,
          deviceId: args.data.deviceId,
          severity: args.data.severity,
          code: args.data.code,
          message: args.data.message,
          acknowledged: false,
          acknowledgedAt: null,
          createdAt: new Date(),
        };
        storedAlerts.push(created);
        return created;
      }) as unknown as typeof prisma.deviceAlert.create);

      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});
      const emitsByEvent = (event: string) =>
        emitSpy.mock.calls.filter(([, emittedEvent]) => emittedEvent === event);

      const first = await ingestAlert({
        deviceCode: 'NL-HOLTER-01',
        severity: 'CRITICAL',
        code: 'STROKE_ALERT',
        message: 'Stroke alert detected',
      });
      expect(first.ok).toBe(true);
      expect(first.deduplicated).toBe(false);
      expect(first.alert?.id).toBe('alert-1');
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(emitsByEvent('device:alert')).toHaveLength(1);
      expect(emitsByEvent('device:status')).toHaveLength(1);
      expect(emitsByEvent('device:status')[0]?.[2]).toMatchObject({
        deviceCode: 'NL-HOLTER-01',
        previousStatus: 'ONLINE',
        status: 'ALERT',
      });

      // Within 30s -> deduplicated, 0 extra creates, 0 extra emits
      vi.advanceTimersByTime(15_000);
      const dup = await ingestAlert({
        deviceCode: 'NL-HOLTER-01',
        severity: 'CRITICAL',
        code: 'STROKE_ALERT',
        message: 'Stroke alert detected again',
      });
      expect(dup).toEqual({ ok: true, alert: null, deduplicated: true });
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(emitsByEvent('device:alert')).toHaveLength(1);
      expect(emitSpy).toHaveBeenCalledTimes(2);

      // After 30s -> allowed again
      vi.advanceTimersByTime(16_000);
      const afterWindow = await ingestAlert({
        deviceCode: 'NL-HOLTER-01',
        severity: 'CRITICAL',
        code: 'STROKE_ALERT',
        message: 'Stroke alert after 30s',
      });
      expect(afterWindow.ok).toBe(true);
      expect(afterWindow.deduplicated).toBe(false);
      expect(afterWindow.alert?.id).toBe('alert-2');
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(emitsByEvent('device:alert')).toHaveLength(2);
    });

    it('ingestTelemetry aligns LOW_BATTERY severity with fn-eval-alerts (3300 -> CRITICAL, 3400 -> WARNING)', async () => {
      const device = makeMockHardwareDevice();
      const recordedAlerts: DeviceAlert[] = [];

      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(device);
      vi.spyOn(prisma.hardwareDevice, 'update').mockImplementation((async () =>
        device) as unknown as typeof prisma.hardwareDevice.update);
      vi.spyOn(prisma.deviceTelemetryLog, 'create').mockImplementation((async (args: {
        data: Record<string, unknown>;
      }) => ({
        id: 'tlog-1',
        ...args.data,
      })) as unknown as typeof prisma.deviceTelemetryLog.create);
      vi.spyOn(prisma, '$transaction').mockImplementation((async (ops: Promise<unknown>[]) =>
        Promise.all(ops)) as unknown as typeof prisma.$transaction);
      vi.spyOn(prisma.deviceAlert, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.deviceAlert, 'create').mockImplementation((async (args: {
        data: {
          deviceId: string;
          severity: DeviceAlert['severity'];
          code: string;
          message: string;
        };
      }) => {
        const created: DeviceAlert = {
          id: `t-alert-${recordedAlerts.length + 1}`,
          deviceId: args.data.deviceId,
          severity: args.data.severity,
          code: args.data.code,
          message: args.data.message,
          acknowledged: false,
          acknowledgedAt: null,
          createdAt: new Date(),
        };
        recordedAlerts.push(created);
        return created;
      }) as unknown as typeof prisma.deviceAlert.create);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const ctx = createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
      });

      const backend3300 = await ingestTelemetry({
        flatFields: { deviceCode: 'NL-HOLTER-01', vbat_mv: 3300, bat_pct: 8 },
      });
      const nodeRed3300 = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: { deviceCode: 'NL-HOLTER-01', vbat_mv: 3300, bat_pct: 8 },
        }),
      );
      expect(backend3300.alertsCreated[0]?.code).toBe('LOW_BATTERY');
      expect(backend3300.alertsCreated[0]?.severity).toBe('CRITICAL');
      expect((nodeRed3300[0]?.payload as { severity: string }).severity).toBe('CRITICAL');

      const backend3400 = await ingestTelemetry({
        flatFields: { deviceCode: 'NL-HOLTER-02', vbat_mv: 3400, bat_pct: 18 },
      });
      const nodeRed3400 = extractEmittedMessages(
        ctx.run('fn-eval-alerts', {
          payload: { deviceCode: 'NL-HOLTER-02', vbat_mv: 3400, bat_pct: 18 },
        }),
      );
      expect(backend3400.alertsCreated[0]?.code).toBe('LOW_BATTERY');
      expect(backend3400.alertsCreated[0]?.severity).toBe('WARNING');
      expect((nodeRed3400[0]?.payload as { severity: string }).severity).toBe('WARNING');
    });

    it('ingestTelemetry enforces exact LOW_BATTERY mV boundaries (3349 CRITICAL, 3350/3449 WARNING, 3450 none)', async () => {
      const device = makeMockHardwareDevice();
      const recordedAlerts: DeviceAlert[] = [];

      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(device);
      vi.spyOn(prisma.hardwareDevice, 'update').mockImplementation((async () =>
        device) as unknown as typeof prisma.hardwareDevice.update);
      vi.spyOn(prisma.deviceTelemetryLog, 'create').mockImplementation((async (args: {
        data: Record<string, unknown>;
      }) => ({
        id: 'tlog-boundary',
        ...args.data,
      })) as unknown as typeof prisma.deviceTelemetryLog.create);
      vi.spyOn(prisma, '$transaction').mockImplementation((async (ops: Promise<unknown>[]) =>
        Promise.all(ops)) as unknown as typeof prisma.$transaction);
      vi.spyOn(prisma.deviceAlert, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.deviceAlert, 'create').mockImplementation((async (args: {
        data: {
          deviceId: string;
          severity: DeviceAlert['severity'];
          code: string;
          message: string;
        };
      }) => {
        const created: DeviceAlert = {
          id: `t-boundary-alert-${recordedAlerts.length + 1}`,
          deviceId: args.data.deviceId,
          severity: args.data.severity,
          code: args.data.code,
          message: args.data.message,
          acknowledged: false,
          acknowledgedAt: null,
          createdAt: new Date(),
        };
        recordedAlerts.push(created);
        return created;
      }) as unknown as typeof prisma.deviceAlert.create);
      vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      const res3349 = await ingestTelemetry({
        flatFields: { deviceCode: 'NL-HOLTER-01', vbat_mv: 3349, bat_pct: 12 },
      });
      expect(res3349.alertsCreated).toHaveLength(1);
      expect(res3349.alertsCreated[0]?.code).toBe('LOW_BATTERY');
      expect(res3349.alertsCreated[0]?.severity).toBe('CRITICAL');

      const res3350 = await ingestTelemetry({
        flatFields: { deviceCode: 'NL-HOLTER-01', vbat_mv: 3350, bat_pct: 15 },
      });
      expect(res3350.alertsCreated).toHaveLength(1);
      expect(res3350.alertsCreated[0]?.code).toBe('LOW_BATTERY');
      expect(res3350.alertsCreated[0]?.severity).toBe('WARNING');

      const res3449 = await ingestTelemetry({
        flatFields: { deviceCode: 'NL-HOLTER-01', vbat_mv: 3449, bat_pct: 20 },
      });
      expect(res3449.alertsCreated).toHaveLength(1);
      expect(res3449.alertsCreated[0]?.code).toBe('LOW_BATTERY');
      expect(res3449.alertsCreated[0]?.severity).toBe('WARNING');

      const res3450 = await ingestTelemetry({
        flatFields: { deviceCode: 'NL-HOLTER-01', vbat_mv: 3450, bat_pct: 22 },
      });
      expect(res3450.alertsCreated.some((a) => a.code === 'LOW_BATTERY')).toBe(false);
      expect(res3450.alertsCreated).toHaveLength(0);
    });

    it('ingestAlert allows distinct alert code within 30s and does not update device status to ALERT on WARNING', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));

      const device = makeMockHardwareDevice();
      const storedAlerts: DeviceAlert[] = [];

      vi.spyOn(prisma.hardwareDevice, 'findUnique').mockResolvedValue(device);
      const updateSpy = vi
        .spyOn(prisma.hardwareDevice, 'update')
        .mockResolvedValue({ ...device, status: 'ALERT' });

      vi.spyOn(prisma.deviceAlert, 'findFirst').mockImplementation((async (args?: {
        where?: {
          deviceId?: string;
          code?: string;
          acknowledged?: boolean;
          createdAt?: { gte?: Date };
        };
      }) => {
        const where = args?.where;
        const gte = where?.createdAt?.gte;
        return (
          storedAlerts.find(
            (a) =>
              (!where?.deviceId || a.deviceId === where.deviceId) &&
              (!where?.code || a.code === where.code) &&
              (where?.acknowledged === undefined || a.acknowledged === where.acknowledged) &&
              (!gte || a.createdAt >= gte),
          ) ?? null
        );
      }) as unknown as typeof prisma.deviceAlert.findFirst);

      const createSpy = vi.spyOn(prisma.deviceAlert, 'create').mockImplementation((async (args: {
        data: {
          deviceId: string;
          severity: DeviceAlert['severity'];
          code: string;
          message: string;
        };
      }) => {
        const created: DeviceAlert = {
          id: `alert-distinct-${storedAlerts.length + 1}`,
          deviceId: args.data.deviceId,
          severity: args.data.severity,
          code: args.data.code,
          message: args.data.message,
          acknowledged: false,
          acknowledgedAt: null,
          createdAt: new Date(),
        };
        storedAlerts.push(created);
        return created;
      }) as unknown as typeof prisma.deviceAlert.create);

      const emitSpy = vi.spyOn(realtimeBus, 'emitToUser').mockImplementation(() => {});

      // WARNING alert does NOT update device status to 'ALERT'
      const warnFirst = await ingestAlert({
        deviceCode: 'NL-HOLTER-01',
        severity: 'WARNING',
        code: 'LEAD_OFF',
        message: 'Lead off on F3',
      });
      expect(warnFirst.ok).toBe(true);
      expect(warnFirst.deduplicated).toBe(false);
      expect(warnFirst.alert?.id).toBe('alert-distinct-1');
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).not.toHaveBeenCalled();
      expect(emitSpy).toHaveBeenCalledTimes(1);

      // Distinct alert code within 30s on same device -> NOT suppressed
      vi.advanceTimersByTime(10_000);
      const distinctWithin30s = await ingestAlert({
        deviceCode: 'NL-HOLTER-01',
        severity: 'WARNING',
        code: 'LOW_BATTERY',
        message: 'Battery at 3400 mV',
      });
      expect(distinctWithin30s.ok).toBe(true);
      expect(distinctWithin30s.deduplicated).toBe(false);
      expect(distinctWithin30s.alert?.id).toBe('alert-distinct-2');
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(updateSpy).not.toHaveBeenCalled();
      expect(emitSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('DEFECT-5: 197B Binary Parser Robustness', () => {
    function makeDecoderContext() {
      return createNodeContext({
        ingestSecret: 'dep2b-test-secret',
        neurolinkApiUrl: 'http://127.0.0.1:4000',
        defaultDeviceCode: 'NL-HOLTER-01',
        hwLastRateSps: 500,
      });
    }

    it('decodes a valid single 197B frame into 6x8 samples', () => {
      const ctx = makeDecoderContext();
      const frame = build197ByteFrame((s, ch) => Number((s * 10 + ch * 0.5).toFixed(3)));
      const res = ctx.run('fn-decode-esp32', { payload: frame }) as {
        topic: string;
        payload: { samples: number[][] };
      };
      expect(res.topic).toBe('samples');
      expect(res.payload.samples).toHaveLength(6);
      expect(res.payload.samples[0]).toHaveLength(8);
      expect(res.payload.samples[2]?.[3]).toBeCloseTo(21.5, 2);
    });

    it('drops invalid header and buffers/ignores truncated <197B chunks', () => {
      const ctx = makeDecoderContext();
      const badHeader = build197ByteFrame(1.0);
      badHeader[0] = 0x00;
      badHeader[1] = 0x00;
      expect(ctx.run('fn-decode-esp32', { payload: badHeader })).toBeNull();

      const truncated = build197ByteFrame(2.0).subarray(0, 100);
      expect(ctx.run('fn-decode-esp32', { payload: truncated })).toBeNull();
    });

    it('decodes 2 concatenated 197B frames (12 samples)', () => {
      const ctx = makeDecoderContext();
      const twoFrames = Buffer.concat([build197ByteFrame(10.0), build197ByteFrame(20.0)]);
      const res = ctx.run('fn-decode-esp32', { payload: twoFrames }) as {
        topic: string;
        payload: { samples: number[][] };
      };
      expect(res.topic).toBe('samples');
      expect(res.payload.samples).toHaveLength(12);
      expect(res.payload.samples[0]?.[0]).toBeCloseTo(10.0, 2);
      expect(res.payload.samples[6]?.[0]).toBeCloseTo(20.0, 2);
    });

    it('reconstructs a partial 197B frame split across 2 WS messages', () => {
      const ctx = makeDecoderContext();
      const frame = build197ByteFrame(33.25);
      const part1 = Buffer.from(frame.subarray(0, 100));
      const part2 = Buffer.from(frame.subarray(100));

      expect(ctx.run('fn-decode-esp32', { payload: part1 })).toBeNull();
      const res = ctx.run('fn-decode-esp32', { payload: part2 }) as {
        topic: string;
        payload: { samples: number[][] };
      };
      expect(res).not.toBeNull();
      expect(res.topic).toBe('samples');
      expect(res.payload.samples).toHaveLength(6);
      expect(res.payload.samples[0]?.[0]).toBeCloseTo(33.25, 2);
    });

    it('resynchronizes past corrupted prefix bytes (offset += 1)', () => {
      const ctx = makeDecoderContext();
      const junk = Buffer.from([0x11, 0x22, 0x33, 0x44, 0x55]);
      const valid = build197ByteFrame(44.5);
      const res = ctx.run('fn-decode-esp32', {
        payload: Buffer.concat([junk, valid]),
      }) as {
        topic: string;
        payload: { samples: number[][] };
      };
      expect(res).not.toBeNull();
      expect(res.topic).toBe('samples');
      expect(res.payload.samples).toHaveLength(6);
      expect(res.payload.samples[0]?.[0]).toBeCloseTo(44.5, 2);
    });

    it('rejects frames containing non-finite Float32 values (NaN / Infinity)', () => {
      const ctx = makeDecoderContext();
      const nanFrame = build197ByteFrame(1.0);
      nanFrame.writeFloatLE(Number.NaN, 4);
      expect(ctx.run('fn-decode-esp32', { payload: nanFrame })).toBeNull();

      const infFrame = build197ByteFrame(1.0);
      infFrame.writeFloatLE(Number.POSITIVE_INFINITY, 8);
      expect(ctx.run('fn-decode-esp32', { payload: infFrame })).toBeNull();
    });

    it('caps oversized remainder buffer and recovers cleanly on subsequent valid frame', () => {
      const ctx = makeDecoderContext();
      const garbageChunk = Buffer.alloc(32 * 1024, 0x7e);
      for (let i = 0; i < 4; i++) {
        expect(ctx.run('fn-decode-esp32', { payload: garbageChunk })).toBeNull();
      }

      for (const map of [ctx.contextMap, ctx.flowMap]) {
        for (const val of Object.values(map)) {
          if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
            expect(val.byteLength).toBeLessThanOrEqual(65_536);
          }
        }
      }

      const valid = build197ByteFrame(55.5);
      const res = ctx.run('fn-decode-esp32', { payload: valid }) as {
        topic: string;
        payload: { samples: number[][] };
      };
      expect(res).not.toBeNull();
      expect(res.payload.samples).toHaveLength(6);
      expect(res.payload.samples[0]?.[0]).toBeCloseTo(55.5, 2);
    });
  });

  describe('DEP-1 Security Regression Check', () => {
    it('enforces uiHost=127.0.0.1, httpAdminRoot=false, and httpNodeMiddleware 503/401/next', () => {
      const settingsUnset = loadNodeRedSettings({
        NODE_ENV: 'development',
        NODERED_HOST: undefined,
        NODERED_ENABLE_ADMIN: undefined,
        NODERED_ADMIN_USER: undefined,
        NODERED_ADMIN_PASS_HASH: undefined,
        NODERED_INGEST_SECRET: '',
      });
      expect(settingsUnset.uiHost).toBe('127.0.0.1');
      expect(settingsUnset.httpAdminRoot).toBe(false);

      withTempEnv({ NODERED_INGEST_SECRET: '' }, () => {
        const res503 = runNodeRedMiddleware(settingsUnset.httpNodeMiddleware, {});
        expect(res503.statusCode).toBe(503);
        expect(res503.next).not.toHaveBeenCalled();
      });

      const validSecret = 'dep2b-regression-secret-12345';
      const settingsSet = loadNodeRedSettings({
        NODE_ENV: 'development',
        NODERED_INGEST_SECRET: validSecret,
      });

      withTempEnv({ NODERED_INGEST_SECRET: validSecret }, () => {
        const resMissing = runNodeRedMiddleware(settingsSet.httpNodeMiddleware, {});
        expect(resMissing.statusCode).toBe(401);
        expect(resMissing.next).not.toHaveBeenCalled();

        const resWrong = runNodeRedMiddleware(settingsSet.httpNodeMiddleware, {
          'x-nodered-secret': 'wrong',
        });
        expect(resWrong.statusCode).toBe(401);
        expect(resWrong.next).not.toHaveBeenCalled();

        const resOk = runNodeRedMiddleware(settingsSet.httpNodeMiddleware, {
          'x-nodered-secret': validSecret,
        });
        expect(resOk.next).toHaveBeenCalledTimes(1);
      });
    });

    it('fn-build-cmd returns [null, msg] on missing/wrong secret and invalid commands ("" / 129 chars)', () => {
      const makeCmd = (command: unknown, secret?: string) => {
        const headers: Record<string, string> = {};
        if (secret !== undefined) headers['x-nodered-secret'] = secret;
        return {
          payload: { command, deviceCode: 'NL-HOLTER-01' },
          req: { headers },
        };
      };

      const ctxNoSecret = createNodeContext({ ingestSecret: '' });
      const res503 = ctxNoSecret.run('fn-build-cmd', makeCmd('STATUS', 'any')) as [
        unknown,
        { statusCode: number },
      ];
      expect(res503[0]).toBeNull();
      expect(res503[1].statusCode).toBe(503);

      const wsSession = { id: 'dep2b-cmd-session-1' };
      const ctx = createNodeContext({
        ingestSecret: 'cmd-secret-123',
        gwSessionByDevice: { 'NL-HOLTER-01': 'dep2b-cmd-session-1' },
        gwSessionsById: {
          'dep2b-cmd-session-1': {
            sessionId: 'dep2b-cmd-session-1',
            _session: wsSession,
            deviceCode: 'NL-HOLTER-01',
            authenticated: true,
            sessionSeq: 1,
            lastSeenAt: Date.now(),
          },
        },
      });
      const res401Missing = ctx.run('fn-build-cmd', makeCmd('STATUS')) as [
        unknown,
        { statusCode: number },
      ];
      expect(res401Missing[0]).toBeNull();
      expect(res401Missing[1].statusCode).toBe(401);

      const res401Wrong = ctx.run('fn-build-cmd', makeCmd('STATUS', 'bad')) as [
        unknown,
        { statusCode: number },
      ];
      expect(res401Wrong[0]).toBeNull();
      expect(res401Wrong[1].statusCode).toBe(401);

      const resEmptyCmd = ctx.run('fn-build-cmd', makeCmd('', 'cmd-secret-123')) as [
        unknown,
        { statusCode: number },
      ];
      expect(resEmptyCmd[0]).toBeNull();
      expect(resEmptyCmd[1].statusCode).toBe(400);

      const resLongCmd = ctx.run('fn-build-cmd', makeCmd('A'.repeat(129), 'cmd-secret-123')) as [
        unknown,
        { statusCode: number },
      ];
      expect(resLongCmd[0]).toBeNull();
      expect(resLongCmd[1].statusCode).toBe(400);

      const resOk = ctx.run('fn-build-cmd', makeCmd('MKR', 'cmd-secret-123')) as [
        { payload: string; _session: unknown },
        { statusCode: number; payload: { ok: boolean; commandId: string; command: string; deviceCode: string } },
      ];
      expect(resOk[0]._session).toEqual(wsSession);
      const envelope = JSON.parse(resOk[0].payload) as {
        type: string;
        commandId: string;
        deviceCode: string;
        command: string;
      };
      expect(envelope).toMatchObject({
        type: 'cmd',
        deviceCode: 'NL-HOLTER-01',
        command: 'MKR',
      });
      expect(typeof envelope.commandId).toBe('string');
      expect(envelope.commandId.length).toBeGreaterThan(0);
      expect(resOk[1].statusCode).toBe(200);
      expect(resOk[1].payload.ok).toBe(true);
      expect(resOk[1].payload.commandId).toBe(envelope.commandId);
    });

    it('fn-gateway-status enforces 503/401/200 and zero hardcoded secret fallbacks exist in flows.json & settings.js', () => {
      const makeStatusMsg = (secret?: string) => {
        const headers: Record<string, string> = {};
        if (secret !== undefined) headers['x-nodered-secret'] = secret;
        return { req: { headers } };
      };

      const ctxUnset = createNodeContext({ ingestSecret: '' });
      expect((ctxUnset.run('fn-gateway-status', makeStatusMsg('x')) as { statusCode: number }).statusCode).toBe(
        503,
      );

      const ctx = createNodeContext({ ingestSecret: 'gw-secret-123' });
      expect((ctx.run('fn-gateway-status', makeStatusMsg()) as { statusCode: number }).statusCode).toBe(401);
      expect(
        (ctx.run('fn-gateway-status', makeStatusMsg('wrong')) as { statusCode: number }).statusCode,
      ).toBe(401);

      const okRes = ctx.run('fn-gateway-status', makeStatusMsg('gw-secret-123')) as {
        statusCode: number;
        payload: { status: string };
      };
      expect(okRes.statusCode).toBe(200);
      expect(okRes.payload.status).toBe('online');

      const flowsRaw = readFileSync(NODERED_FLOWS_PATH, 'utf8');
      const settingsRaw = readFileSync(NODERED_SETTINGS_PATH, 'utf8');
      for (const content of [flowsRaw, settingsRaw]) {
        expect(content).not.toContain('neurolink-nodered-dev-secret');
        expect(content).not.toContain('neurolink-nodered-dev-cred-secret');
      }
    });
  });
});
