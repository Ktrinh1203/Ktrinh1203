import { randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';

export const DEVICE_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;
export const EXPRESS_BOOT_TAG = randomUUID().slice(0, 8);
const BOOT_TAGGED_COMMAND_ID_REGEX = /^cmd-([0-9a-f]{8})-[0-9a-f]{8}-/i;

export const IDEMPOTENT_COMMANDS = new Set<string>([
  'STATUS',
  'PING',
  'HEARTBEAT',
  'LED_ON',
  'LED_OFF',
  'INFO',
]);

export type CommandSupportCategory =
  | 'diagnostics'
  | 'acquisition'
  | 'recording'
  | 'config'
  | 'connectivity'
  | 'power'
  | 'display'
  | 'legacy_gateway'
  | 'unsupported';

export interface CommandFirmwareSupport {
  firmwareSupported: boolean;
  idempotent: boolean;
  category: CommandSupportCategory;
}

const FIRMWARE_PARAMETERLESS_COMMANDS: Record<string, CommandSupportCategory> = {
  R: 'diagnostics',
  I: 'diagnostics',
  O: 'display',
  M0: 'acquisition',
  M1: 'acquisition',
  M2: 'acquisition',
  M3: 'acquisition',
  MKR: 'recording',
  SD_INIT: 'recording',
  REC_START: 'recording',
  REC_STOP: 'recording',
  SD_LIST: 'diagnostics',
  B460800: 'config',
  B921600: 'config',
  AI: 'diagnostics',
  PWR: 'diagnostics',
  RECOVER: 'acquisition',
  CFG_SAVE: 'config',
  CFG_LOAD: 'config',
  CFG_RESET: 'config',
  WIFI_ON: 'connectivity',
  WIFI_OFF: 'connectivity',
  WIFI_STATUS: 'diagnostics',
  BLE_ON: 'connectivity',
  BLE_OFF: 'connectivity',
  BLE_STATUS: 'diagnostics',
  BLE_MODE_AUTO: 'connectivity',
  BLE_MODE_REALTIME: 'connectivity',
  BLE_BURST: 'connectivity',
  POWER_SLEEP: 'power',
  POWER_WAKE: 'power',
  POWER_STATUS: 'diagnostics',
};

const FIRMWARE_PARAMETERIZED_COMMANDS: Record<string, CommandSupportCategory> = {
  RATE: 'acquisition',
  GAIN: 'acquisition',
  LOFF: 'acquisition',
  BIAS: 'acquisition',
  CH_MASK: 'acquisition',
  WIFI_SET: 'config',
};

const FIRMWARE_CASE_INSENSITIVE_COMMANDS = new Set<string>(['R', 'I', 'O', 'AI', 'PWR']);

/**
 * Exact command roots confirmed in `esp32_ads1299_bringup.ino` (L1089-1312) and `pc_bridge.h` (L240-300).
 */
export const FIRMWARE_CONFIRMED_COMMANDS: ReadonlySet<string> = new Set<string>([
  ...Object.keys(FIRMWARE_PARAMETERLESS_COMMANDS),
  ...Object.keys(FIRMWARE_PARAMETERIZED_COMMANDS),
]);

export type CommandLifecycleStatus =
  | 'PENDING'
  | 'SENT'
  | 'ACKNOWLEDGED'
  | 'FAILED'
  | 'TIMEOUT';

export type CommandAckRejectReason =
  | 'UNKNOWN_COMMAND_ID'
  | 'UNKNOWN_OR_LOST_AFTER_RESTART'
  | 'DEVICE_IDENTITY_MISMATCH'
  | 'LATE_ACK'
  | 'DUPLICATE_ACK';

export interface DeviceProtocolConfig {
  heartbeatIntervalMs: number;
  offlineTtlMs: number;
  commandTimeoutMs: number;
  ttlSweepIntervalMs: number;
  idempotentMaxRetries: number;
}

export interface CommandRecord {
  commandId: string;
  deviceId: string;
  deviceCode: string;
  ownerId?: string;
  command: string;
  idempotent: boolean;
  status: CommandLifecycleStatus;
  via: string;
  sessionId: string | null;
  attempts: number;
  maxRetries: number;
  timeoutMs: number;
  createdAt: number;
  expiresAt: number;
  sentAt?: number;
  acknowledgedAt?: number;
  failedAt?: number;
  timedOutAt?: number;
  lateAckAt?: number;
  errorCode?: string;
  detail?: string;
}

export interface CreateCommandInput {
  deviceId: string;
  deviceCode: string;
  ownerId?: string;
  command: string;
  via: string;
  sessionId?: string | null;
  timeoutMs?: number;
  maxRetries?: number;
  now?: number;
}

export interface ApplyAckInput {
  commandId: string;
  deviceCode: string;
  status: 'ACKNOWLEDGED' | 'FAILED' | 'OK' | 'ERROR' | 'NACK';
  command?: string;
  detail?: string;
  now?: number;
}

export type ApplyAckResult =
  | { accepted: true; reason: 'ACCEPTED'; record: CommandRecord }
  | { accepted: false; reason: 'UNKNOWN_COMMAND_ID' | 'UNKNOWN_OR_LOST_AFTER_RESTART' }
  | {
      accepted: false;
      reason: Exclude<
        CommandAckRejectReason,
        'UNKNOWN_COMMAND_ID' | 'UNKNOWN_OR_LOST_AFTER_RESTART'
      >;
      record: CommandRecord;
    };

export type CommandTransitionListener = (
  record: CommandRecord,
  previousStatus: CommandLifecycleStatus | null,
) => void;

export interface CommandTrackerOptions {
  maxRecords?: number;
  onTransition?: CommandTransitionListener;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** Validates deviceCode syntax after trimming surrounding whitespace. */
export function isValidDeviceCode(code: unknown): code is string {
  return typeof code === 'string' && DEVICE_CODE_REGEX.test(code.trim());
}

/** Normalizes deviceCode to trimmed uppercase for consistent map keying and DB lookups. */
export function normalizeDeviceCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/** Returns true if a boot-tagged commandId was minted by a previous Express process boot. */
export function isFromPreviousBoot(commandId: string): boolean {
  const match = BOOT_TAGGED_COMMAND_ID_REGEX.exec(commandId.trim());
  if (!match?.[1]) return false;
  return match[1].toLowerCase() !== EXPRESS_BOOT_TAG.toLowerCase();
}

/** Returns true only for explicitly safe idempotent device commands. */
export function isIdempotentCommand(command: string): boolean {
  return IDEMPOTENT_COMMANDS.has(command.trim().toUpperCase());
}

/**
 * Reports whether a command is natively handled by ESP32 firmware (`esp32_ads1299_bringup.ino` / `pc_bridge.h`),
 * whether it is idempotent under `IDEMPOTENT_COMMANDS`, and its functional category.
 */
export function getCommandFirmwareSupport(command: string): CommandFirmwareSupport {
  const trimmed = typeof command === 'string' ? command.trim() : '';
  const idempotent = trimmed.length > 0 && isIdempotentCommand(trimmed);
  if (!trimmed) {
    return { firmwareSupported: false, idempotent: false, category: 'unsupported' };
  }

  const spaceIdx = trimmed.search(/\s/);
  const rawHead = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
  const head = rawHead.toUpperCase();
  const rest = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

  const parameterlessCategory = FIRMWARE_PARAMETERLESS_COMMANDS[head];
  if (parameterlessCategory !== undefined) {
    const exactCaseOk =
      rawHead === head || FIRMWARE_CASE_INSENSITIVE_COMMANDS.has(head);
    if (exactCaseOk && rest.length === 0) {
      return { firmwareSupported: true, idempotent, category: parameterlessCategory };
    }
  }

  const parameterizedCategory = FIRMWARE_PARAMETERIZED_COMMANDS[head];
  if (parameterizedCategory !== undefined) {
    if (rawHead === head && rest.length > 0) {
      return { firmwareSupported: true, idempotent, category: parameterizedCategory };
    }
  }

  if (idempotent) {
    return { firmwareSupported: false, idempotent: true, category: 'legacy_gateway' };
  }

  return { firmwareSupported: false, idempotent: false, category: 'unsupported' };
}

/** Returns bounded device protocol timings with offlineTtlMs >= 2 * heartbeatIntervalMs floor safety. */
export function getDeviceProtocolConfig(): DeviceProtocolConfig {
  const heartbeatIntervalMs = clampInt(env.DEVICE_HEARTBEAT_INTERVAL_MS, 1_000, 60_000);
  const rawOfflineTtlMs = clampInt(env.DEVICE_OFFLINE_TTL_MS, 3_000, 300_000);
  const offlineTtlMs = Math.min(300_000, Math.max(rawOfflineTtlMs, heartbeatIntervalMs * 2));
  const commandTimeoutMs = clampInt(env.DEVICE_COMMAND_TIMEOUT_MS, 500, 60_000);
  const ttlSweepIntervalMs = clampInt(env.DEVICE_TTL_SWEEP_INTERVAL_MS, 500, 60_000);
  const idempotentMaxRetries = clampInt(env.DEVICE_IDEMPOTENT_MAX_RETRIES, 0, 2);

  return {
    heartbeatIntervalMs,
    offlineTtlMs,
    commandTimeoutMs,
    ttlSweepIntervalMs,
    idempotentMaxRetries,
  };
}

function isTerminalCommandStatus(status: CommandLifecycleStatus): boolean {
  return status === 'ACKNOWLEDGED' || status === 'FAILED' || status === 'TIMEOUT';
}

/**
 * Pure, bounded-retention command lifecycle tracker supporting PENDING -> SENT ->
 * ACKNOWLEDGED | FAILED | TIMEOUT transitions, session/disconnect cancellation, and late-ACK detection.
 */
export class CommandTracker {
  private readonly records = new Map<string, CommandRecord>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<CommandTransitionListener>();
  private readonly maxRecords: number;

  constructor(options: CommandTrackerOptions = {}) {
    this.maxRecords = clampInt(options.maxRecords ?? 500, 10, 10_000);
    if (options.onTransition) {
      this.listeners.add(options.onTransition);
    }
  }

  public addTransitionListener(listener: CommandTransitionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public create(input: CreateCommandInput): CommandRecord {
    this.evictIfFull();

    const cfg = getDeviceProtocolConfig();
    const now = input.now ?? Date.now();
    const cleanCommand = input.command.trim();
    const idempotent = isIdempotentCommand(cleanCommand);
    const timeoutMs = clampInt(input.timeoutMs ?? cfg.commandTimeoutMs, 500, 60_000);
    const requestedRetries = input.maxRetries ?? cfg.idempotentMaxRetries;
    const maxRetries = idempotent ? clampInt(requestedRetries, 0, 2) : 0;

    const record: CommandRecord = {
      commandId: `cmd-${EXPRESS_BOOT_TAG}-${randomUUID()}`,
      deviceId: input.deviceId,
      deviceCode: normalizeDeviceCode(input.deviceCode),
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
      command: cleanCommand,
      idempotent,
      status: 'PENDING',
      via: input.via,
      sessionId: input.sessionId ?? null,
      attempts: 0,
      maxRetries,
      timeoutMs,
      createdAt: now,
      expiresAt: now + timeoutMs,
    };

    this.records.set(record.commandId, record);
    this.notifyTransition(record, null);
    return { ...record };
  }

  public markSent(
    commandId: string,
    via: string,
    sessionId?: string | null,
    now = Date.now(),
  ): CommandRecord | null {
    const record = this.records.get(commandId);
    if (!record) return null;

    const previousStatus = record.status;
    if (previousStatus === 'PENDING') {
      record.status = 'SENT';
      record.attempts = 1;
    } else if (
      previousStatus === 'SENT' &&
      record.idempotent &&
      record.attempts <= record.maxRetries
    ) {
      record.attempts += 1;
    } else {
      return null;
    }

    record.via = via;
    if (sessionId !== undefined) {
      record.sessionId = sessionId;
    }
    record.sentAt = now;
    record.expiresAt = now + record.timeoutMs;
    this.touchLru(record);

    this.armTimeoutTimer(record);
    this.notifyTransition(record, previousStatus);
    return { ...record };
  }

  public markFailed(
    commandId: string,
    errorCode: string,
    detail?: string,
    now = Date.now(),
  ): CommandRecord | null {
    const record = this.records.get(commandId);
    if (!record) return null;
    if (isTerminalCommandStatus(record.status)) return null;

    const previousStatus = record.status;
    this.clearTimer(commandId);
    record.status = 'FAILED';
    record.failedAt = now;
    record.errorCode = errorCode;
    if (detail !== undefined) {
      record.detail = detail;
    }
    this.touchLru(record);
    this.notifyTransition(record, previousStatus);
    return { ...record };
  }

  public applyAck(input: ApplyAckInput): ApplyAckResult {
    const record = this.records.get(input.commandId);
    if (!record) {
      return {
        accepted: false,
        reason: isFromPreviousBoot(input.commandId)
          ? 'UNKNOWN_OR_LOST_AFTER_RESTART'
          : 'UNKNOWN_COMMAND_ID',
      };
    }

    if (normalizeDeviceCode(input.deviceCode) !== record.deviceCode) {
      return {
        accepted: false,
        reason: 'DEVICE_IDENTITY_MISMATCH',
        record: { ...record },
      };
    }

    const now = input.now ?? Date.now();

    if (record.status === 'TIMEOUT') {
      record.lateAckAt = now;
      return {
        accepted: false,
        reason: 'LATE_ACK',
        record: { ...record },
      };
    }

    if (record.status === 'ACKNOWLEDGED' || record.status === 'FAILED') {
      return {
        accepted: false,
        reason: 'DUPLICATE_ACK',
        record: { ...record },
      };
    }

    const previousStatus = record.status;
    this.clearTimer(record.commandId);

    const normalizedAckStatus: 'ACKNOWLEDGED' | 'FAILED' =
      input.status === 'FAILED' || input.status === 'ERROR' || input.status === 'NACK'
        ? 'FAILED'
        : 'ACKNOWLEDGED';

    record.status = normalizedAckStatus;
    if (input.detail !== undefined) {
      record.detail = input.detail;
    }

    if (normalizedAckStatus === 'ACKNOWLEDGED') {
      record.acknowledgedAt = now;
    } else {
      record.failedAt = now;
      record.errorCode = 'DEVICE_NACK';
    }

    this.touchLru(record);
    this.notifyTransition(record, previousStatus);
    return {
      accepted: true,
      reason: 'ACCEPTED',
      record: { ...record },
    };
  }

  public failBySession(
    sessionId: string,
    errorCode: string,
    now = Date.now(),
  ): CommandRecord[] {
    const failed: CommandRecord[] = [];
    for (const record of this.records.values()) {
      if (record.sessionId !== sessionId) continue;
      if (record.status !== 'PENDING' && record.status !== 'SENT') continue;
      const updated = this.markFailed(record.commandId, errorCode, undefined, now);
      if (updated) failed.push(updated);
    }
    return failed;
  }

  public failByDeviceDisconnect(
    deviceCode: string,
    errorCode: string,
    now = Date.now(),
  ): CommandRecord[] {
    const normalizedCode = normalizeDeviceCode(deviceCode);
    const failed: CommandRecord[] = [];
    for (const record of this.records.values()) {
      if (record.deviceCode !== normalizedCode) continue;
      if (record.status !== 'PENDING' && record.status !== 'SENT') continue;
      const updated = this.markFailed(record.commandId, errorCode, undefined, now);
      if (updated) failed.push(updated);
    }
    return failed;
  }

  public sweepTimeouts(now = Date.now()): CommandRecord[] {
    const timedOut: CommandRecord[] = [];
    for (const record of this.records.values()) {
      if (record.status !== 'PENDING' && record.status !== 'SENT') continue;
      if (now < record.expiresAt) continue;

      const previousStatus = record.status;
      this.clearTimer(record.commandId);
      record.status = 'TIMEOUT';
      record.timedOutAt = now;
      record.errorCode = 'COMMAND_TIMEOUT';
      this.touchLru(record);
      this.notifyTransition(record, previousStatus);
      timedOut.push({ ...record });
    }
    return timedOut;
  }

  public get(commandId: string): CommandRecord | undefined {
    const record = this.records.get(commandId);
    return record ? { ...record } : undefined;
  }

  public listByDevice(deviceId: string): CommandRecord[] {
    const list: CommandRecord[] = [];
    for (const record of this.records.values()) {
      if (record.deviceId === deviceId) {
        list.push({ ...record });
      }
    }
    return list;
  }

  public canRetry(commandId: string): boolean {
    const record = this.records.get(commandId);
    if (!record) return false;
    return (
      record.idempotent &&
      record.attempts <= record.maxRetries &&
      record.status !== 'ACKNOWLEDGED' &&
      record.status !== 'FAILED'
    );
  }

  public dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private armTimeoutTimer(record: CommandRecord): void {
    this.clearTimer(record.commandId);
    const delayMs = Math.max(1, record.timeoutMs);
    const timer = setTimeout(() => {
      this.timers.delete(record.commandId);
      const current = this.records.get(record.commandId);
      if (!current || (current.status !== 'PENDING' && current.status !== 'SENT')) {
        return;
      }
      const prev = current.status;
      current.status = 'TIMEOUT';
      current.timedOutAt = Date.now();
      current.errorCode = 'COMMAND_TIMEOUT';
      this.touchLru(current);
      this.notifyTransition(current, prev);
    }, delayMs);
    timer.unref?.();
    this.timers.set(record.commandId, timer);
  }

  private clearTimer(commandId: string): void {
    const timer = this.timers.get(commandId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(commandId);
    }
  }

  private touchLru(record: CommandRecord): void {
    this.records.delete(record.commandId);
    this.records.set(record.commandId, record);
  }

  private evictIfFull(): void {
    while (this.records.size >= this.maxRecords) {
      let evictKey: string | undefined;
      for (const [id, rec] of this.records.entries()) {
        if (isTerminalCommandStatus(rec.status)) {
          evictKey = id;
          break;
        }
      }
      if (!evictKey) {
        evictKey = this.records.keys().next().value;
      }
      if (!evictKey) break;
      this.clearTimer(evictKey);
      this.records.delete(evictKey);
    }
  }

  private notifyTransition(
    record: CommandRecord,
    previousStatus: CommandLifecycleStatus | null,
  ): void {
    const snapshot = { ...record };
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot, previousStatus);
      } catch (err) {
        console.error('[device-protocol] command transition listener error', err);
      }
    }
  }
}

/**
 * Monotonic per-device session guard ensuring stale/replaced WebSocket sessions
 * cannot overwrite newer sessions' connection status or lastSeenAt timestamps.
 */
export class SessionEpochGuard {
  private seq = 0;
  private readonly currentByDevice = new Map<string, string>();

  public nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  public nextSessionId(prefix = 'sess'): string {
    return `${prefix}-${this.nextSeq()}`;
  }

  public register(deviceCode: string, sessionId: string): string | null {
    const key = normalizeDeviceCode(deviceCode);
    const previous = this.currentByDevice.get(key) ?? null;
    this.currentByDevice.set(key, sessionId);
    return previous;
  }

  public getCurrent(deviceCode: string): string | null {
    return this.currentByDevice.get(normalizeDeviceCode(deviceCode)) ?? null;
  }

  public isCurrent(deviceCode: string, sessionId: string): boolean {
    return this.currentByDevice.get(normalizeDeviceCode(deviceCode)) === sessionId;
  }

  public clearIfCurrent(deviceCode: string, sessionId: string): boolean {
    const key = normalizeDeviceCode(deviceCode);
    if (this.currentByDevice.get(key) !== sessionId) {
      return false;
    }
    this.currentByDevice.delete(key);
    return true;
  }

  public clearAll(): void {
    this.currentByDevice.clear();
  }
}

export interface GatewayEpochCheckInput {
  deviceCode: string;
  gatewayBootId?: string;
  sessionSeq?: number;
}

export type GatewayEpochCheckResult =
  | { ok: true; bootRank?: number }
  | { ok: false; reason: 'STALE_SESSION'; detail: 'STALE_GENERATION' | 'STALE_SESSION_SEQ' };

interface DeviceGatewayEpochState {
  currentBootId: string | null;
  currentBootRank: number;
  lastSeq: number;
  knownBoots: Map<string, number>;
  scalarLastSeq: number | null;
}

/**
 * Monotonic per-device gateway generation tracker (zero wall-clock dependence).
 * Rejects delayed packets from superseded Node-RED boots and out-of-order sessionSeq.
 */
export class GatewayEpochTracker {
  private globalBootCounter = 0;
  private readonly devices = new Map<string, DeviceGatewayEpochState>();
  private readonly maxDevices: number;
  private readonly maxKnownBoots: number;

  constructor(options: { maxDevices?: number; maxKnownBoots?: number } = {}) {
    this.maxDevices = clampInt(options.maxDevices ?? 500, 10, 10_000);
    this.maxKnownBoots = clampInt(options.maxKnownBoots ?? 20, 2, 200);
  }

  public registerBoot(deviceCode: string, gatewayBootId: string): number {
    const bootId = gatewayBootId.trim();
    const state = this.getOrCreateState(deviceCode);
    const existingRank = state.knownBoots.get(bootId);
    if (existingRank !== undefined) {
      return existingRank;
    }

    while (state.knownBoots.size >= this.maxKnownBoots) {
      const oldestBootId = state.knownBoots.keys().next().value;
      if (oldestBootId === undefined) break;
      state.knownBoots.delete(oldestBootId);
    }

    const rank = ++this.globalBootCounter;
    state.knownBoots.set(bootId, rank);
    state.currentBootId = bootId;
    state.currentBootRank = rank;
    state.lastSeq = 0;
    return rank;
  }

  public checkAndAccept(input: GatewayEpochCheckInput): GatewayEpochCheckResult {
    const key = normalizeDeviceCode(input.deviceCode);
    const bootId = input.gatewayBootId?.trim();

    if (bootId) {
      const state = this.getOrCreateState(key);
      const knownRank = state.knownBoots.get(bootId);

      if (knownRank !== undefined) {
        if (knownRank < state.currentBootRank) {
          return { ok: false, reason: 'STALE_SESSION', detail: 'STALE_GENERATION' };
        }
        if (input.sessionSeq !== undefined && input.sessionSeq < state.lastSeq) {
          return { ok: false, reason: 'STALE_SESSION', detail: 'STALE_SESSION_SEQ' };
        }
        if (input.sessionSeq !== undefined) {
          state.lastSeq = input.sessionSeq;
        }
        return { ok: true, bootRank: knownRank };
      }

      const newRank = this.registerBoot(key, bootId);
      if (input.sessionSeq !== undefined) {
        state.lastSeq = input.sessionSeq;
      }
      return { ok: true, bootRank: newRank };
    }

    const state = this.getOrCreateState(key);
    if (input.sessionSeq !== undefined) {
      if (state.scalarLastSeq !== null && input.sessionSeq < state.scalarLastSeq) {
        return { ok: false, reason: 'STALE_SESSION', detail: 'STALE_SESSION_SEQ' };
      }
      state.scalarLastSeq = input.sessionSeq;
    }
    return { ok: true };
  }

  public clearDevice(deviceCode: string): void {
    this.devices.delete(normalizeDeviceCode(deviceCode));
  }

  public getDeviceState(deviceCode: string): {
    currentBootId: string | null;
    currentBootRank: number;
    lastSeq: number;
    scalarLastSeq: number | null;
    knownBootCount: number;
  } | null {
    const state = this.devices.get(normalizeDeviceCode(deviceCode));
    if (!state) return null;
    return {
      currentBootId: state.currentBootId,
      currentBootRank: state.currentBootRank,
      lastSeq: state.lastSeq,
      scalarLastSeq: state.scalarLastSeq,
      knownBootCount: state.knownBoots.size,
    };
  }

  public reset(): void {
    this.devices.clear();
    this.globalBootCounter = 0;
  }

  private getOrCreateState(deviceCode: string): DeviceGatewayEpochState {
    const key = normalizeDeviceCode(deviceCode);
    const existing = this.devices.get(key);
    if (existing) {
      this.devices.delete(key);
      this.devices.set(key, existing);
      return existing;
    }

    while (this.devices.size >= this.maxDevices) {
      const oldestKey = this.devices.keys().next().value;
      if (oldestKey === undefined) break;
      this.devices.delete(oldestKey);
    }

    const created: DeviceGatewayEpochState = {
      currentBootId: null,
      currentBootRank: 0,
      lastSeq: 0,
      knownBoots: new Map<string, number>(),
      scalarLastSeq: null,
    };
    this.devices.set(key, created);
    return created;
  }
}

export type DeviceLifecycleEventType =
  | 'CONNECT'
  | 'DISCONNECT'
  | 'SESSION_REPLACED'
  | 'HEARTBEAT_TIMEOUT'
  | 'AUTH_FAILED';

export interface DeviceLifecycleEventRecord {
  event: DeviceLifecycleEventType;
  timestamp: string;
  detail: string | null;
  sessionSeq: number | null;
  gatewayBootId: string | null;
}

export interface DevicePacketDiagnostics {
  deviceCode: string;
  validationFailureCount: number;
  nonFiniteFrameCount: number;
  resyncCount: number;
  resyncSkippedBytes: number;
  lastValidationFailureReason: string | null;
  lastValidationFailureAt: string | null;
  lastResyncAt: string | null;
  connectCount: number;
  disconnectCount: number;
  sessionReplacedCount: number;
  heartbeatTimeoutCount: number;
  authFailedCount: number;
  failureReasons: Record<string, number>;
  reconnectHistory: DeviceLifecycleEventRecord[];
}

interface DevicePacketDiagnosticsState {
  validationFailureCount: number;
  nonFiniteFrameCount: number;
  resyncCount: number;
  resyncSkippedBytes: number;
  lastValidationFailureReason: string | null;
  lastValidationFailureAt: string | null;
  lastResyncAt: string | null;
  connectCount: number;
  disconnectCount: number;
  sessionReplacedCount: number;
  heartbeatTimeoutCount: number;
  authFailedCount: number;
  failureReasons: Record<string, number>;
  reconnectHistory: DeviceLifecycleEventRecord[];
}

function sanitizeDiagnosticToken(value: string | undefined, maxLen = 64): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Bounded per-device diagnostics tracker recording non-secret packet validation,
 * binary frame resync counters, and WebSocket/gateway lifecycle history.
 * Never stores keys, tokens, or raw payload bytes.
 */
export class PacketDiagnosticsTracker {
  private readonly devices = new Map<string, DevicePacketDiagnosticsState>();
  private readonly maxDevices: number;
  private readonly maxReconnectHistory: number;

  constructor(options: { maxDevices?: number; maxReconnectHistory?: number } = {}) {
    this.maxDevices = clampInt(options.maxDevices ?? 500, 10, 10_000);
    this.maxReconnectHistory = clampInt(options.maxReconnectHistory ?? 20, 2, 200);
  }

  public recordValidationFailure(
    deviceCode: string,
    reason: string,
    opts?: { nonFinite?: boolean; resync?: boolean; skippedBytes?: number; now?: number },
  ): void {
    const state = this.getOrCreateState(deviceCode);
    const nowIso = new Date(opts?.now ?? Date.now()).toISOString();
    const safeReason = sanitizeDiagnosticToken(reason, 64) ?? 'VALIDATION_FAILED';

    state.validationFailureCount += 1;
    if (opts?.nonFinite) {
      state.nonFiniteFrameCount += 1;
    }
    if (opts?.resync) {
      state.resyncCount += 1;
      state.lastResyncAt = nowIso;
      if (typeof opts.skippedBytes === 'number' && Number.isFinite(opts.skippedBytes) && opts.skippedBytes > 0) {
        state.resyncSkippedBytes += Math.trunc(opts.skippedBytes);
      }
    }

    if (
      Object.prototype.hasOwnProperty.call(state.failureReasons, safeReason) ||
      Object.keys(state.failureReasons).length < 50
    ) {
      state.failureReasons[safeReason] = (state.failureReasons[safeReason] ?? 0) + 1;
    }
    state.lastValidationFailureReason = safeReason;
    state.lastValidationFailureAt = nowIso;
  }

  public recordResync(deviceCode: string, skippedBytes: number, now = Date.now()): void {
    const state = this.getOrCreateState(deviceCode);
    state.resyncCount += 1;
    if (Number.isFinite(skippedBytes) && skippedBytes > 0) {
      state.resyncSkippedBytes += Math.trunc(skippedBytes);
    }
    state.lastResyncAt = new Date(now).toISOString();
  }

  public recordLifecycleEvent(
    deviceCode: string,
    event: DeviceLifecycleEventType,
    detail?: string,
    sessionSeq?: number | null,
    gatewayBootId?: string | null,
    now = Date.now(),
  ): void {
    const state = this.getOrCreateState(deviceCode);
    switch (event) {
      case 'CONNECT':
        state.connectCount += 1;
        break;
      case 'DISCONNECT':
        state.disconnectCount += 1;
        break;
      case 'SESSION_REPLACED':
        state.sessionReplacedCount += 1;
        break;
      case 'HEARTBEAT_TIMEOUT':
        state.heartbeatTimeoutCount += 1;
        break;
      case 'AUTH_FAILED':
        state.authFailedCount += 1;
        break;
    }

    const entry: DeviceLifecycleEventRecord = {
      event,
      timestamp: new Date(now).toISOString(),
      detail: sanitizeDiagnosticToken(detail, 80),
      sessionSeq: typeof sessionSeq === 'number' && Number.isFinite(sessionSeq) ? sessionSeq : null,
      gatewayBootId:
        typeof gatewayBootId === 'string' && gatewayBootId.trim().length > 0
          ? sanitizeDiagnosticToken(gatewayBootId, 80)
          : null,
    };

    state.reconnectHistory.push(entry);
    while (state.reconnectHistory.length > this.maxReconnectHistory) {
      state.reconnectHistory.shift();
    }
  }

  public getDiagnostics(deviceCode: string): DevicePacketDiagnostics {
    const normalized = normalizeDeviceCode(deviceCode);
    const state = this.devices.get(normalized);
    if (!state) {
      return {
        deviceCode: normalized,
        validationFailureCount: 0,
        nonFiniteFrameCount: 0,
        resyncCount: 0,
        resyncSkippedBytes: 0,
        lastValidationFailureReason: null,
        lastValidationFailureAt: null,
        lastResyncAt: null,
        connectCount: 0,
        disconnectCount: 0,
        sessionReplacedCount: 0,
        heartbeatTimeoutCount: 0,
        authFailedCount: 0,
        failureReasons: {},
        reconnectHistory: [],
      };
    }

    return {
      deviceCode: normalized,
      validationFailureCount: state.validationFailureCount,
      nonFiniteFrameCount: state.nonFiniteFrameCount,
      resyncCount: state.resyncCount,
      resyncSkippedBytes: state.resyncSkippedBytes,
      lastValidationFailureReason: state.lastValidationFailureReason,
      lastValidationFailureAt: state.lastValidationFailureAt,
      lastResyncAt: state.lastResyncAt,
      connectCount: state.connectCount,
      disconnectCount: state.disconnectCount,
      sessionReplacedCount: state.sessionReplacedCount,
      heartbeatTimeoutCount: state.heartbeatTimeoutCount,
      authFailedCount: state.authFailedCount,
      failureReasons: { ...state.failureReasons },
      reconnectHistory: state.reconnectHistory.map((item) => ({ ...item })),
    };
  }

  public clearDevice(deviceCode: string): void {
    this.devices.delete(normalizeDeviceCode(deviceCode));
  }

  public reset(): void {
    this.devices.clear();
  }

  private getOrCreateState(deviceCode: string): DevicePacketDiagnosticsState {
    const key = normalizeDeviceCode(deviceCode);
    const existing = this.devices.get(key);
    if (existing) {
      this.devices.delete(key);
      this.devices.set(key, existing);
      return existing;
    }

    while (this.devices.size >= this.maxDevices) {
      const oldestKey = this.devices.keys().next().value;
      if (oldestKey === undefined) break;
      this.devices.delete(oldestKey);
    }

    const created: DevicePacketDiagnosticsState = {
      validationFailureCount: 0,
      nonFiniteFrameCount: 0,
      resyncCount: 0,
      resyncSkippedBytes: 0,
      lastValidationFailureReason: null,
      lastValidationFailureAt: null,
      lastResyncAt: null,
      connectCount: 0,
      disconnectCount: 0,
      sessionReplacedCount: 0,
      heartbeatTimeoutCount: 0,
      authFailedCount: 0,
      failureReasons: {},
      reconnectHistory: [],
    };
    this.devices.set(key, created);
    return created;
  }
}

export const commandTracker = new CommandTracker({ maxRecords: 500 });
export const gatewayEpochTracker = new GatewayEpochTracker();
export const packetDiagnosticsTracker = new PacketDiagnosticsTracker({
  maxDevices: 500,
  maxReconnectHistory: 20,
});
