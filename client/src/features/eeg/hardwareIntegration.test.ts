import { describe, expect, it, vi } from 'vitest';
import { buildApiUrl, resolveApiBaseUrl } from '../../api/config';
import {
  calculateReconnectDelayMs,
  createRealtimeController,
  type EventSourceLike,
  type RealtimeConnectionState,
} from '../realtime/realtimeLifecycle';
import {
  applyCommandDispatchResponse,
  applyCommandStatusUpdate,
  doesWaveformEventMatchDevice,
  isCommandInFlightState,
  isTelemetryStale,
  mapCommandErrorCodeToMessage,
  pollCommandStatusUntilSettled,
  resolveConfirmedSdRecording,
  resolveQeegProvenanceMeta,
  STALE_THRESHOLD_MS,
  validateTelemetryPayload,
} from './hardwareUtils';

class MockEventSource implements EventSourceLike {
  public readyState = 0;
  public closed = false;
  public onerror: ((evt: unknown) => void) | null = null;
  public onopen: ((evt: unknown) => void) | null = null;
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  constructor(public readonly url: string) {}

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  emit(type: string, data: unknown): void {
    const evt = { data: typeof data === 'string' ? data : JSON.stringify(data) } as MessageEvent<string>;
    for (const listener of this.listeners.get(type) ?? []) {
      if (typeof listener === 'function') {
        listener(evt);
      } else {
        listener.handleEvent(evt);
      }
    }
  }

  triggerError(): void {
    this.onerror?.(new Event('error'));
  }
}

describe('Phase 5D-DEP-3 Stage C — Hardware & Realtime Integration', () => {
  // 1. API configuration
  it('resolves canonical API base URLs, builds paths without double /api/api, and rejects unsafe schemes', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('/api');
    expect(resolveApiBaseUrl('')).toBe('/api');
    expect(resolveApiBaseUrl('   ')).toBe('/api');
    expect(resolveApiBaseUrl('/api/')).toBe('/api');
    expect(resolveApiBaseUrl('https://api.neurolink.vn')).toBe('https://api.neurolink.vn/api');
    expect(resolveApiBaseUrl('https://api.neurolink.vn/')).toBe('https://api.neurolink.vn/api');
    expect(resolveApiBaseUrl('https://api.neurolink.vn/api/')).toBe('https://api.neurolink.vn/api');

    expect(buildApiUrl('/devices', { limit: 20 }, undefined)).toBe('/api/devices?limit=20');
    expect(buildApiUrl('/api/devices', undefined, '/api/')).toBe('/api/devices');
    expect(buildApiUrl('/api/realtime/stream', undefined, 'https://api.neurolink.vn/api/')).toBe(
      'https://api.neurolink.vn/api/realtime/stream',
    );
    expect(buildApiUrl('/qeeg/export-pdf-summary', { caseId: 'c1' }, 'https://api.neurolink.vn')).toBe(
      'https://api.neurolink.vn/api/qeeg/export-pdf-summary?caseId=c1',
    );

    expect(() => resolveApiBaseUrl('javascript:alert(1)')).toThrow();
    expect(() => resolveApiBaseUrl('ws://gateway.example.invalid:9999')).toThrow();
    expect(() => resolveApiBaseUrl('//evil.example.com')).toThrow();
    expect(() => resolveApiBaseUrl('ftp://example.com')).toThrow();
  });

  // 2. Authentication failure (401 probe stops reconnect loop -> ERROR + authExpired: true)
  it('stops reconnecting on 401 auth failure and sets authExpired=true in ERROR state', async () => {
    const states: RealtimeConnectionState[] = [];
    const createdSources: MockEventSource[] = [];
    const setTimerSpy = vi.fn((fn: () => void, _ms: number) => globalThis.setTimeout(fn, 1000));

    const controller = createRealtimeController({
      probeAuth: async () => ({ ok: false, status: 401 }),
      createEventSource: (url) => {
        const es = new MockEventSource(url);
        createdSources.push(es);
        return es;
      },
      setTimer: setTimerSpy,
      onStateChange: (snap) => states.push(snap.state),
    });

    await controller.connect();
    const snap = controller.getSnapshot();

    expect(snap.state).toBe('ERROR');
    expect(snap.authExpired).toBe(true);
    expect(createdSources).toHaveLength(0);
    expect(setTimerSpy).not.toHaveBeenCalled();
    expect(states).toEqual(['CONNECTING', 'AUTHENTICATING', 'ERROR']);
  });

  // 3. SSE connect/disconnect transitions
  it('transitions cleanly through DISCONNECTED -> CONNECTING -> AUTHENTICATING -> CONNECTED -> DISCONNECTED', async () => {
    const states: RealtimeConnectionState[] = [];
    const events: Array<{ name: string; payload: Record<string, unknown> }> = [];
    let activeEs: MockEventSource | null = null;

    const controller = createRealtimeController({
      streamUrl: '/api/realtime/stream',
      probeAuth: async () => ({ ok: true, status: 200 }),
      createEventSource: (url) => {
        activeEs = new MockEventSource(url);
        return activeEs;
      },
      onStateChange: (snap) => states.push(snap.state),
      onEvent: (name, payload) => events.push({ name, payload }),
    });

    expect(controller.getSnapshot().state).toBe('DISCONNECTED');
    await controller.connect();
    expect(activeEs).not.toBeNull();

    activeEs!.emit('connected', { userId: 'u-1' });
    activeEs!.emit('device:command', { commandId: 'cmd-1', status: 'ACKNOWLEDGED' });
    activeEs!.emit('device:heartbeat', { deviceCode: 'NL-DEV-01', status: 'ONLINE' });
    activeEs!.emit('device:status', { deviceCode: 'NL-DEV-01', status: 'STREAMING' });

    expect(controller.getSnapshot().state).toBe('CONNECTED');
    expect(events.map((e) => e.name)).toEqual([
      'connected',
      'device:command',
      'device:heartbeat',
      'device:status',
    ]);

    controller.disconnect();
    expect(controller.getSnapshot().state).toBe('DISCONNECTED');
    expect(activeEs!.closed).toBe(true);
    expect(states).toEqual(['CONNECTING', 'AUTHENTICATING', 'CONNECTED', 'DISCONNECTED']);
  });

  // 4. Reconnection exponential backoff with jitter & cap
  it('calculates bounded exponential backoff with jitter and enters ERROR after maxAttempts', async () => {
    expect(calculateReconnectDelayMs(0, { baseMs: 1000, factor: 2, maxMs: 30000, jitterRatio: 0.25 }, () => 0)).toBe(750);
    expect(calculateReconnectDelayMs(0, { baseMs: 1000, factor: 2, maxMs: 30000, jitterRatio: 0.25 }, () => 1)).toBe(1250);
    expect(calculateReconnectDelayMs(2, { baseMs: 1000, factor: 2, maxMs: 30000, jitterRatio: 0.25 }, () => 0.5)).toBe(4000);
    expect(calculateReconnectDelayMs(10, { baseMs: 1000, factor: 2, maxMs: 30000, jitterRatio: 0.25 }, () => 1)).toBe(30000);

    const sources: MockEventSource[] = [];
    const scheduledCallbacks: Array<() => void> = [];
    let probeCalls = 0;

    const controller = createRealtimeController({
      maxReconnectAttempts: 2,
      backoff: { baseMs: 1000, factor: 2, maxMs: 30000, jitterRatio: 0.25 },
      rng: () => 0.5,
      probeAuth: async () => {
        probeCalls += 1;
        return { ok: true, status: 200 };
      },
      createEventSource: (url) => {
        const es = new MockEventSource(url);
        sources.push(es);
        return es;
      },
      setTimer: (fn) => {
        scheduledCallbacks.push(fn);
        return 1 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: () => {},
    });

    await controller.connect();
    expect(sources).toHaveLength(1);

    // 1st disconnect -> RECONNECTING (attempt 1)
    sources[0]!.triggerError();
    await vi.waitFor(() => expect(controller.getSnapshot().state).toBe('RECONNECTING'));
    expect(controller.getSnapshot().reconnectAttempt).toBe(1);
    expect(scheduledCallbacks).toHaveLength(1);

    // Trigger retry 1
    scheduledCallbacks.shift()!();
    await vi.waitFor(() => expect(sources).toHaveLength(2));

    // 2nd disconnect -> RECONNECTING (attempt 2)
    sources[1]!.triggerError();
    await vi.waitFor(() => expect(controller.getSnapshot().reconnectAttempt).toBe(2));
    scheduledCallbacks.shift()!();
    await vi.waitFor(() => expect(sources).toHaveLength(3));

    // 3rd disconnect -> exceeds maxReconnectAttempts (2) -> ERROR
    sources[2]!.triggerError();
    await vi.waitFor(() => expect(controller.getSnapshot().state).toBe('ERROR'));
    expect(controller.getSnapshot().authExpired).toBe(false);
    expect(probeCalls).toBeGreaterThanOrEqual(3);
  });

  // 5. Controller unmount/dispose cleanup
  it('closes EventSource, clears retry timer, and prevents post-dispose state writes', async () => {
    const onStateChange = vi.fn();
    const sources: MockEventSource[] = [];
    const clearedHandles: unknown[] = [];
    let pendingTimerFn: (() => void) | null = null;

    const controller = createRealtimeController({
      probeAuth: async () => ({ ok: true, status: 200 }),
      createEventSource: (url) => {
        const es = new MockEventSource(url);
        sources.push(es);
        return es;
      },
      setTimer: (fn) => {
        pendingTimerFn = fn;
        return 999 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: (handle) => {
        clearedHandles.push(handle);
        pendingTimerFn = null;
      },
      onStateChange,
    });

    await controller.connect();
    sources[0]!.triggerError();
    await vi.waitFor(() => expect(controller.getSnapshot().state).toBe('RECONNECTING'));

    const callsBeforeDispose = onStateChange.mock.calls.length;
    controller.dispose();

    expect(sources[0]!.closed).toBe(true);
    expect(clearedHandles).toContain(999);
    expect(pendingTimerFn).toBeNull();

    // Post-dispose events or reconnect calls must produce zero state writes
    sources[0]!.emit('connected', {});
    await controller.reconnectNow();
    expect(onStateChange.mock.calls.length).toBe(callsBeforeDispose);
  });

  // 6. Stale session / generation rejection
  it('drops events from closed or superseded connectionGeneration instances', async () => {
    const sources: MockEventSource[] = [];
    const received: Array<Record<string, unknown>> = [];

    const controller = createRealtimeController({
      probeAuth: async () => ({ ok: true, status: 200 }),
      createEventSource: (url) => {
        const es = new MockEventSource(url);
        sources.push(es);
        return es;
      },
      onEvent: (name, payload) => {
        if (name === 'device:telemetry') received.push(payload);
      },
    });

    await controller.connect();
    const firstGen = controller.getSnapshot().connectionGeneration;
    await controller.reconnectNow();
    const secondGen = controller.getSnapshot().connectionGeneration;

    expect(secondGen).toBeGreaterThan(firstGen);
    expect(sources).toHaveLength(2);

    // Emit on stale first EventSource -> must be ignored
    sources[0]!.emit('device:telemetry', { stale: true });
    // Emit on current second EventSource -> must be accepted
    sources[1]!.emit('device:telemetry', { stale: false });

    expect(received).toEqual([{ stale: false }]);
  });

  // 7. Telemetry validation
  it('validates telemetry strictly: rejects NaN/Infinity/invalid deviceCode/out-of-range battery and accepts valid CM08 code', () => {
    const invalidNan = validateTelemetryPayload({
      deviceCode: 'NL.DEV_01',
      vbatMv: Number.NaN,
      batPct: 80,
    });
    expect(invalidNan.valid).toBe(false);

    const invalidInf = validateTelemetryPayload({
      deviceCode: 'NL-01',
      aiDar: Number.POSITIVE_INFINITY,
    });
    expect(invalidInf.valid).toBe(false);

    const invalidCode = validateTelemetryPayload({
      deviceCode: '-bad code!',
      vbatMv: 3850,
    });
    expect(invalidCode.valid).toBe(false);

    const invalidBattery = validateTelemetryPayload({
      deviceCode: 'NL-01',
      vbatMv: 9500,
      batPct: 140,
    });
    expect(invalidBattery.valid).toBe(false);

    const valid = validateTelemetryPayload({
      deviceCode: 'NL.HOLTER_01-A',
      vbatMv: 3910,
      batPct: 88,
      rateSps: 500,
      actualSps: 499.4,
      loffMask: 0,
      aiDar: 1.24,
      aiBsi: 0.08,
      sdRec: true,
    });
    expect(valid.valid).toBe(true);
    if (valid.valid) {
      expect(valid.data.deviceCode).toBe('NL.HOLTER_01-A');
      expect(valid.data.actualSps).toBe(499.4);
      expect(valid.data.sdRec).toBe(true);
    }
  });

  // 8. Stale telemetry display helper
  it('flags telemetry as stale when lastSeenAt is null, invalid, or older than STALE_THRESHOLD_MS', () => {
    const now = 1_700_000_000_000;
    expect(isTelemetryStale(null, now)).toBe(true);
    expect(isTelemetryStale(undefined, now)).toBe(true);
    expect(isTelemetryStale('not-a-date', now)).toBe(true);
    expect(isTelemetryStale(new Date(now - STALE_THRESHOLD_MS - 1).toISOString(), now)).toBe(true);
    expect(isTelemetryStale(new Date(now - STALE_THRESHOLD_MS).toISOString(), now)).toBe(false);
    expect(isTelemetryStale(new Date(now - 5_000).toISOString(), now)).toBe(false);
  });

  // 9. Command lifecycle & terminal error code mapping
  it('tracks PENDING -> SENT -> ACKNOWLEDGED/FAILED/TIMEOUT without flipping sdRecording on SENT', () => {
    const sentState = applyCommandDispatchResponse('dev-1', 'NL-DEV-01', {
      ok: true,
      dispatched: true,
      via: 'WS_DIRECT',
      command: 'REC_START',
      commandId: 'cmd-boot1-123',
      status: 'SENT',
      deviceCode: 'NL-DEV-01',
      expiresAt: new Date(Date.now() + 10_000).toISOString(),
      ackRequired: true,
      idempotent: false,
    });

    expect(sentState.status).toBe('SENT');
    // sdRecording MUST NOT flip on SENT
    expect(resolveConfirmedSdRecording(false, sentState)).toBe(false);

    const ackState = applyCommandStatusUpdate(sentState, {
      commandId: 'cmd-boot1-123',
      deviceId: 'dev-1',
      command: 'REC_START',
      status: 'ACKNOWLEDGED',
    });
    expect(ackState?.status).toBe('ACKNOWLEDGED');
    expect(resolveConfirmedSdRecording(false, ackState)).toBe(true);

    expect(mapCommandErrorCodeToMessage('DEVICE_DISCONNECTED')).toContain('mất kết nối');
    expect(mapCommandErrorCodeToMessage('COMMAND_LOST_AFTER_RESTART')).toContain('khởi động lại');
    expect(mapCommandErrorCodeToMessage('UNKNOWN_OR_LOST_AFTER_RESTART')).toContain('khởi động lại');
  });

  // 10. Duplicate command prevention (in-flight lock & zero auto-replay)
  it('prevents duplicate concurrent command submission while PENDING/SENT and does not auto-replay', () => {
    const pendingState = applyCommandStatusUpdate(null, {
      commandId: 'cmd-1',
      deviceId: 'dev-1',
      command: 'REC_START',
      status: 'PENDING',
    });
    const sentState = applyCommandStatusUpdate(pendingState, {
      commandId: 'cmd-1',
      deviceId: 'dev-1',
      command: 'REC_START',
      status: 'SENT',
    });
    const terminalState = applyCommandStatusUpdate(sentState, {
      commandId: 'cmd-1',
      deviceId: 'dev-1',
      command: 'REC_START',
      status: 'TIMEOUT',
      errorCode: 'TIMEOUT',
    });

    expect(isCommandInFlightState(pendingState)).toBe(true);
    expect(isCommandInFlightState(sentState)).toBe(true);
    expect(isCommandInFlightState(terminalState)).toBe(false);
  });

  // 11. Server restart behavior (missing/lost commandId handled cleanly without false success)
  it('handles COMMAND_LOST_AFTER_RESTART 404 cleanly during bounded polling without false success', async () => {
    const updates: string[] = [];
    const finalState = await pollCommandStatusUntilSettled({
      deviceId: 'dev-1',
      deviceCode: 'NL-DEV-01',
      command: 'REC_START',
      commandId: 'cmd-oldboot-999',
      intervalMs: 1,
      maxPolls: 5,
      wait: async () => {},
      fetchStatus: async () => {
        throw Object.assign(new Error('Trạng thái lệnh đã bị mất'), {
          status: 404,
          code: 'COMMAND_LOST_AFTER_RESTART',
        });
      },
      onUpdate: (next) => updates.push(`${next.status}:${next.errorCode ?? ''}`),
    });

    expect(finalState.status).toBe('FAILED');
    expect(finalState.errorCode).toBe('COMMAND_LOST_AFTER_RESTART');
    expect(resolveConfirmedSdRecording(false, finalState)).toBe(false);
    expect(updates).toEqual(['FAILED:COMMAND_LOST_AFTER_RESTART']);
  });

  // 12. qEEG provenance badges & untagged waveform rejection
  it('distinguishes qEEG provenance badges accurately and rejects untagged waveform events', () => {
    const py = resolveQeegProvenanceMeta({ provenance: 'PYTHON_QEEG', engineSource: 'python_qeeg_service' });
    expect(py.provenance).toBe('PYTHON_QEEG');
    expect(py.label).toBe('Python qEEG');
    expect(py.isFallback).toBe(false);

    const fb = resolveQeegProvenanceMeta({ provenance: 'TS_DSP_FALLBACK', engineSource: 'ts_dsp_fallback', degraded: true });
    expect(fb.provenance).toBe('TS_DSP_FALLBACK');
    expect(fb.label).toContain('Dự phòng TS DSP');
    expect(fb.label).not.toBe('Python qEEG');

    const deg = resolveQeegProvenanceMeta({ provenance: 'DEGRADED', degraded: true });
    expect(deg.provenance).toBe('DEGRADED');
    expect(deg.isDegraded).toBe(true);

    const err = resolveQeegProvenanceMeta({ provenance: 'ERROR' });
    expect(err.provenance).toBe('ERROR');

    const unk = resolveQeegProvenanceMeta({});
    expect(unk.provenance).toBe('UNKNOWN');

    const selected = { id: 'dev-1', deviceCode: 'NL-DEV-01' };
    // Untagged waveform MUST be rejected
    expect(doesWaveformEventMatchDevice({ samples: [[1, 2, 3]] }, selected)).toBe(false);
    // Mismatched device rejected
    expect(doesWaveformEventMatchDevice({ deviceId: 'dev-2', samples: [[1]] }, selected)).toBe(false);
    // Case-insensitive deviceCode match accepted
    expect(doesWaveformEventMatchDevice({ deviceCode: 'nl-dev-01', samples: [[1]] }, selected)).toBe(true);
    // Exact deviceId match accepted
    expect(doesWaveformEventMatchDevice({ deviceId: 'dev-1', samples: [[1]] }, selected)).toBe(true);
  });
});
