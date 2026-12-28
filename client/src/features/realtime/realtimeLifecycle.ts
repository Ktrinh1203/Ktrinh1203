import { buildApiUrl } from '../../api/config';

export type RealtimeConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'AUTHENTICATING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'ERROR';

export type DeviceSseEventName =
  | 'device:waveform'
  | 'device:telemetry'
  | 'device:alert'
  | 'device:session'
  | 'device:command'
  | 'device:heartbeat'
  | 'device:status';

export type RealtimeSseEventName =
  | 'connected'
  | 'message:new'
  | 'notification:new'
  | 'payment:paid'
  | 'wallet:updated'
  | DeviceSseEventName;

export const DEVICE_SSE_EVENTS: readonly DeviceSseEventName[] = [
  'device:waveform',
  'device:telemetry',
  'device:alert',
  'device:session',
  'device:command',
  'device:heartbeat',
  'device:status',
];

export const ALL_REALTIME_SSE_EVENTS: readonly RealtimeSseEventName[] = [
  'connected',
  'message:new',
  'notification:new',
  'payment:paid',
  'wallet:updated',
  ...DEVICE_SSE_EVENTS,
];

export interface ReconnectBackoffOptions {
  baseMs: number;
  factor: number;
  maxMs: number;
  jitterRatio: number;
}

export const DEFAULT_RECONNECT_BACKOFF: ReconnectBackoffOptions = {
  baseMs: 1_000,
  factor: 2,
  maxMs: 30_000,
  jitterRatio: 0.25,
};

/**
 * Computes bounded exponential backoff with symmetric jitter, clamped to `[baseMs * 0.75, maxMs]`.
 */
export function calculateReconnectDelayMs(
  attempt: number,
  options: Partial<ReconnectBackoffOptions> = {},
  rng: () => number = Math.random,
): number {
  const baseMs = Math.max(100, options.baseMs ?? DEFAULT_RECONNECT_BACKOFF.baseMs);
  const factor = Math.max(1, options.factor ?? DEFAULT_RECONNECT_BACKOFF.factor);
  const maxMs = Math.max(baseMs, options.maxMs ?? DEFAULT_RECONNECT_BACKOFF.maxMs);
  const jitterRatio = Math.min(0.5, Math.max(0, options.jitterRatio ?? DEFAULT_RECONNECT_BACKOFF.jitterRatio));

  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  const exponential = Math.min(maxMs, baseMs * Math.pow(factor, safeAttempt));
  const rawRng = rng();
  const boundedRng = Number.isFinite(rawRng) ? Math.min(1, Math.max(0, rawRng)) : 0.5;
  const jitterOffset = (boundedRng * 2 - 1) * jitterRatio * exponential;
  const floorMs = Math.round(baseMs * 0.75);

  return Math.round(Math.min(maxMs, Math.max(floorMs, exponential + jitterOffset)));
}

export function parseSseData(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return {};
  }
}

export interface EventSourceLike {
  readyState: number;
  onerror: ((evt: unknown) => void) | null;
  onopen?: ((evt: unknown) => void) | null;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  close(): void;
}

export type AuthProbeResult = {
  ok: boolean;
  status: number;
};

export interface RealtimeSnapshot {
  state: RealtimeConnectionState;
  authExpired: boolean;
  reconnectAttempt: number;
  connectionGeneration: number;
  lastError: string | null;
  lastEventAt: number | null;
}

export interface RealtimeControllerOptions {
  streamUrl?: string;
  maxReconnectAttempts?: number;
  backoff?: Partial<ReconnectBackoffOptions>;
  rng?: () => number;
  now?: () => number;
  createEventSource?: (url: string) => EventSourceLike;
  probeAuth?: () => Promise<AuthProbeResult>;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
  onStateChange?: (snapshot: RealtimeSnapshot) => void;
  onEvent?: (eventName: RealtimeSseEventName, payload: Record<string, unknown>) => void;
}

export interface RealtimeStreamController {
  connect(force?: boolean): Promise<void>;
  reconnectNow(): Promise<void>;
  disconnect(): void;
  dispose(): void;
  getSnapshot(): RealtimeSnapshot;
}

async function defaultProbeAuth(): Promise<AuthProbeResult> {
  if (typeof fetch !== 'function') {
    return { ok: true, status: 200 };
  }
  const res = await fetch(buildApiUrl('/auth/me'), {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  return { ok: res.ok, status: res.status };
}

function defaultCreateEventSource(url: string): EventSourceLike {
  if (typeof EventSource === 'undefined') {
    throw new Error('EventSource is not available in this environment.');
  }
  return new EventSource(url, { withCredentials: true }) as unknown as EventSourceLike;
}

export function createRealtimeController(
  options: RealtimeControllerOptions = {},
): RealtimeStreamController {
  const streamUrl = options.streamUrl ?? buildApiUrl('/realtime/stream');
  const maxReconnectAttempts = Math.max(0, options.maxReconnectAttempts ?? 10);
  const backoff = options.backoff ?? DEFAULT_RECONNECT_BACKOFF;
  const rng = options.rng ?? Math.random;
  const now = options.now ?? Date.now;
  const createEventSource = options.createEventSource ?? defaultCreateEventSource;
  const probeAuth = options.probeAuth ?? defaultProbeAuth;
  const setTimer = options.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle) => globalThis.clearTimeout(handle));

  let disposed = false;
  let activeEs: EventSourceLike | null = null;
  let activeListeners: Array<{ name: string; listener: EventListener }> = [];
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  let snapshot: RealtimeSnapshot = {
    state: 'DISCONNECTED',
    authExpired: false,
    reconnectAttempt: 0,
    connectionGeneration: 0,
    lastError: null,
    lastEventAt: null,
  };

  const emitSnapshot = (patch: Partial<RealtimeSnapshot>, notify = true) => {
    if (disposed) return;
    const prev = snapshot;
    snapshot = { ...snapshot, ...patch };
    if (!notify) return;
    const lifecycleChanged =
      prev.state !== snapshot.state ||
      prev.authExpired !== snapshot.authExpired ||
      prev.reconnectAttempt !== snapshot.reconnectAttempt ||
      prev.connectionGeneration !== snapshot.connectionGeneration ||
      prev.lastError !== snapshot.lastError;
    if (lifecycleChanged) {
      options.onStateChange?.({ ...snapshot });
    }
  };

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      clearTimer(retryTimer);
      retryTimer = null;
    }
  };

  const teardownActiveEventSource = () => {
    const es = activeEs;
    activeEs = null;
    if (!es) return;

    es.onerror = null;
    if ('onopen' in es) {
      es.onopen = null;
    }
    for (const item of activeListeners) {
      es.removeEventListener(item.name, item.listener);
    }
    activeListeners = [];
    try {
      es.close();
    } catch {
      // Ignore close errors
    }
  };

  const isCurrentGeneration = (gen: number): boolean =>
    !disposed && gen === snapshot.connectionGeneration;

  const scheduleReconnect = (gen: number, errorMessage: string) => {
    if (!isCurrentGeneration(gen)) return;

    const nextAttempt = snapshot.reconnectAttempt + 1;
    if (nextAttempt > maxReconnectAttempts) {
      emitSnapshot({
        state: 'ERROR',
        reconnectAttempt: snapshot.reconnectAttempt,
        lastError: errorMessage,
      });
      return;
    }

    const delayMs = calculateReconnectDelayMs(nextAttempt - 1, backoff, rng);
    emitSnapshot({
      state: 'RECONNECTING',
      reconnectAttempt: nextAttempt,
      lastError: errorMessage,
    });

    clearRetryTimer();
    retryTimer = setTimer(() => {
      retryTimer = null;
      if (!isCurrentGeneration(gen)) return;
      void startConnection(true);
    }, delayMs);
  };

  const handleStreamFailure = async (gen: number) => {
    if (!isCurrentGeneration(gen)) return;
    teardownActiveEventSource();

    try {
      const authRes = await probeAuth();
      if (!isCurrentGeneration(gen)) return;
      if (authRes.status === 401) {
        emitSnapshot({
          state: 'ERROR',
          authExpired: true,
          lastError: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        });
        return;
      }
    } catch {
      if (!isCurrentGeneration(gen)) return;
    }

    scheduleReconnect(gen, 'Kết nối kênh thời gian thực bị gián đoạn.');
  };

  const startConnection = async (force = false): Promise<void> => {
    if (disposed) return;

    if (
      !force &&
      (snapshot.state === 'CONNECTING' ||
        snapshot.state === 'AUTHENTICATING' ||
        snapshot.state === 'CONNECTED')
    ) {
      return;
    }

    clearRetryTimer();
    teardownActiveEventSource();

    const gen = snapshot.connectionGeneration + 1;
    emitSnapshot({
      connectionGeneration: gen,
      state: 'CONNECTING',
      authExpired: false,
      lastError: null,
    });

    if (!isCurrentGeneration(gen)) return;
    emitSnapshot({ state: 'AUTHENTICATING' });

    try {
      const authRes = await probeAuth();
      if (!isCurrentGeneration(gen)) return;

      if (authRes.status === 401) {
        emitSnapshot({
          state: 'ERROR',
          authExpired: true,
          lastError: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        });
        return;
      }

      if (!authRes.ok) {
        scheduleReconnect(gen, `Máy chủ xác thực trả về mã ${authRes.status}.`);
        return;
      }
    } catch {
      if (!isCurrentGeneration(gen)) return;
      scheduleReconnect(gen, 'Không thể xác thực kết nối kênh thời gian thực.');
      return;
    }

    if (!isCurrentGeneration(gen)) return;

    let es: EventSourceLike;
    try {
      es = createEventSource(streamUrl);
    } catch {
      if (!isCurrentGeneration(gen)) return;
      scheduleReconnect(gen, 'Không thể khởi tạo kết nối EventSource.');
      return;
    }

    if (!isCurrentGeneration(gen)) {
      try {
        es.close();
      } catch {
        // Ignore close errors
      }
      return;
    }

    activeEs = es;
    const listeners: Array<{ name: string; listener: EventListener }> = [];

    for (const eventName of ALL_REALTIME_SSE_EVENTS) {
      const listener: EventListener = (evt) => {
        if (!isCurrentGeneration(gen) || activeEs !== es) return;

        const messageEvt = evt as MessageEvent<string>;
        const payload = parseSseData(typeof messageEvt?.data === 'string' ? messageEvt.data : '');

        if (eventName === 'connected') {
          emitSnapshot({
            state: 'CONNECTED',
            authExpired: false,
            reconnectAttempt: 0,
            lastError: null,
            lastEventAt: now(),
          });
        } else {
          // Update lastEventAt without triggering React state churn on 50ms waveform frames
          emitSnapshot({ lastEventAt: now() }, false);
        }

        options.onEvent?.(eventName, payload);
      };

      listeners.push({ name: eventName, listener });
      es.addEventListener(eventName, listener);
    }

    activeListeners = listeners;
    es.onerror = () => {
      if (!isCurrentGeneration(gen) || activeEs !== es) return;
      void handleStreamFailure(gen);
    };
  };

  return {
    connect(force = false) {
      return startConnection(force);
    },
    reconnectNow() {
      if (disposed) return Promise.resolve();
      emitSnapshot({ reconnectAttempt: 0, authExpired: false, lastError: null });
      return startConnection(true);
    },
    disconnect() {
      if (disposed) return;
      clearRetryTimer();
      teardownActiveEventSource();
      const nextGen = snapshot.connectionGeneration + 1;
      emitSnapshot({
        connectionGeneration: nextGen,
        state: 'DISCONNECTED',
        authExpired: false,
        reconnectAttempt: 0,
        lastError: null,
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearRetryTimer();
      teardownActiveEventSource();
      snapshot = {
        ...snapshot,
        connectionGeneration: snapshot.connectionGeneration + 1,
        state: 'DISCONNECTED',
      };
    },
    getSnapshot() {
      return { ...snapshot };
    },
  };
}
