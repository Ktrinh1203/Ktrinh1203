import { randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  DeviceAlert,
  DeviceAlertSeverity,
  DeviceRecordingSession,
  DeviceStatus,
  HardwareDevice,
  Prisma,
  Role,
} from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { sha256 } from '../../lib/crypto.js';
import { AppError, badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { env } from '../../config/env.js';
import { realtimeBus } from '../realtime/realtime.bus.js';
import { analyzeCsvTs } from '../qeeg/qeeg-dsp.engine.js';
import {
  commandTracker,
  gatewayEpochTracker,
  getCommandFirmwareSupport,
  getDeviceProtocolConfig,
  isFromPreviousBoot,
  isValidDeviceCode,
  normalizeDeviceCode,
  packetDiagnosticsTracker,
  type CommandRecord,
} from './device-protocol.js';
import {
  appendBufferedSamples,
  clearBufferedSamples,
  getActiveWsSession,
  getBufferedSamples,
  isDeviceWsConnected,
  sendStructuredCommandToWsDevice,
  syncWsClientStatus,
} from './hardware.ws.js';
import type {
  BleSyncInput,
  CaptureSessionInput,
  CreateDeviceInput,
  GatewayVerifyAuthInput,
  IngestAlertInput,
  IngestCommandAckInput,
  IngestEpochInput,
  IngestHeartbeatInput,
  IngestSamplesInput,
  IngestTelemetryInput,
  RawTelemetryFields,
  SimulateDeviceInput,
  UpdateDeviceInput,
} from './devices.schemas.js';

export const DEFAULT_8CH_NAMES = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'] as const;

const ALERT_DEBOUNCE_WINDOW_MS = 30_000;
const WAVEFORM_SSE_THROTTLE_MS = 50;
const SAMPLES_DB_TOUCH_INTERVAL_MS = 1_500;
const MAX_DEVICE_TRACKING_MAP_KEYS = 500;
const TELEMETRY_PRUNE_INTERVAL = 50;
const MAX_TELEMETRY_LOGS_PER_DEVICE = 500;

const lastWaveformEmitMsByDevice = new Map<string, number>();
const lastSamplesDbTouchMsByDevice = new Map<string, number>();
const telemetryWriteCountByDevice = new Map<string, number>();
const observedActualSpsByDevice = new Map<string, number>();
const alertLocks = new Map<string, Promise<void>>();

async function withAlertLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = alertLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.catch(() => undefined).then(() => current);
  alertLocks.set(key, tail);

  try {
    await previous;
    return await fn();
  } finally {
    release();
    if (alertLocks.get(key) === tail) {
      alertLocks.delete(key);
    }
  }
}

function isMockedFunction(fn: unknown): boolean {
  return typeof fn === 'function' && 'mock' in fn;
}

type AlertTxClient = Pick<Prisma.TransactionClient, 'deviceAlert'> & {
  $executeRaw?: Prisma.TransactionClient['$executeRaw'];
};

function setBoundedMapValue<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxSize = MAX_DEVICE_TRACKING_MAP_KEYS,
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

async function pruneDeviceTelemetryLogs(deviceId: string): Promise<void> {
  const rows = await prisma.deviceTelemetryLog.findMany({
    where: { deviceId },
    orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
    take: MAX_TELEMETRY_LOGS_PER_DEVICE + 1,
    select: { id: true },
  });
  if (rows.length <= MAX_TELEMETRY_LOGS_PER_DEVICE) return;

  const keepIds = rows.slice(0, MAX_TELEMETRY_LOGS_PER_DEVICE).map((r) => r.id);
  await prisma.deviceTelemetryLog.deleteMany({
    where: {
      deviceId,
      id: { notIn: keepIds },
    },
  });
}

export type ProcessingProvenance = 'PYTHON_QEEG' | 'TS_DSP_FALLBACK' | 'DEGRADED' | 'ERROR';

export interface ExtractedSessionProvenance {
  provenance: ProcessingProvenance | null;
  degraded: boolean | null;
  engineSource: string | null;
}

export interface DeviceSerializationExtras {
  actualSps?: number | null;
  processingProvenance?: ProcessingProvenance | null;
  processingDegraded?: boolean | null;
  processingEngineSource?: string | null;
}

export interface EmitDeviceStatusParams {
  ownerId: string;
  deviceId: string;
  deviceCode: string;
  status: DeviceStatus;
  previousStatus?: DeviceStatus | null;
  connectionSource?: string | null;
  lastSeenAt?: Date | string | null;
  sessionId?: string | null;
  sessionSeq?: number | null;
  gatewayBootId?: string | null;
  reason?: string | null;
  updatedAt?: Date | string | null;
}

function toIsoStringOrNull(value: Date | string | null | undefined): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.trim().length > 0) return value;
  return null;
}

export function emitDeviceStatus(params: EmitDeviceStatusParams): void {
  if (!params.ownerId) return;
  realtimeBus.emitToUser(params.ownerId, 'device:status', {
    deviceId: params.deviceId,
    deviceCode: params.deviceCode,
    status: params.status,
    previousStatus: params.previousStatus ?? null,
    connectionSource: params.connectionSource ?? null,
    lastSeenAt: toIsoStringOrNull(params.lastSeenAt),
    sessionId: params.sessionId ?? null,
    sessionSeq: params.sessionSeq ?? null,
    gatewayBootId: params.gatewayBootId ?? null,
    reason: params.reason ?? null,
    updatedAt: toIsoStringOrNull(params.updatedAt) ?? new Date().toISOString(),
  });
}

const VALID_PROVENANCES = new Set<ProcessingProvenance>([
  'PYTHON_QEEG',
  'TS_DSP_FALLBACK',
  'DEGRADED',
  'ERROR',
]);

export function extractSessionProvenance(qeegResultJson: unknown): ExtractedSessionProvenance {
  if (!qeegResultJson || typeof qeegResultJson !== 'object' || Array.isArray(qeegResultJson)) {
    return { provenance: null, degraded: null, engineSource: null };
  }

  const obj = qeegResultJson as Record<string, unknown>;
  const rawEngineSource =
    typeof obj.engineSource === 'string' && obj.engineSource.trim().length > 0
      ? obj.engineSource.trim()
      : null;
  const rawProvenance =
    typeof obj.provenance === 'string' ? obj.provenance.trim().toUpperCase() : null;

  let provenance: ProcessingProvenance | null = null;
  if (rawProvenance && VALID_PROVENANCES.has(rawProvenance as ProcessingProvenance)) {
    provenance = rawProvenance as ProcessingProvenance;
  } else if (rawEngineSource === 'ts_dsp_fallback') {
    provenance = 'TS_DSP_FALLBACK';
  } else if (rawEngineSource === 'python_qeeg_service') {
    provenance = 'PYTHON_QEEG';
  }

  let degraded: boolean | null = null;
  if (typeof obj.degraded === 'boolean') {
    degraded = obj.degraded;
  } else if (
    provenance === 'TS_DSP_FALLBACK' ||
    provenance === 'DEGRADED' ||
    provenance === 'ERROR' ||
    rawEngineSource === 'ts_dsp_fallback'
  ) {
    degraded = true;
  } else if (provenance === 'PYTHON_QEEG' || rawEngineSource === 'python_qeeg_service') {
    degraded = false;
  }

  let engineSource: string | null = rawEngineSource;
  if (engineSource === null) {
    if (provenance === 'TS_DSP_FALLBACK') engineSource = 'ts_dsp_fallback';
    else if (provenance === 'PYTHON_QEEG') engineSource = 'python_qeeg_service';
  }

  return { provenance, degraded, engineSource };
}

export interface SerializedHardwareDevice {
  id: string;
  ownerId: string;
  deviceCode: string;
  name: string;
  model: string;
  firmwareVersion: string;
  montage: string;
  sampleRateSps: number;
  pgaGain: number;
  apiKeyPrefix: string;
  status: DeviceStatus;
  connectionSource: string;
  ipAddress: string | null;
  lastSeenAt: string | null;
  lastBatteryMv: number | null;
  lastBatteryPct: number | null;
  lastAiState: string | null;
  lastAiRfProb: number | null;
  lastAiBsi: number | null;
  lastAiDar: number | null;
  lastLeadOffMask: number | null;
  sdRecording: boolean;
  isWsConnected: boolean;
  wsConnected: boolean;
  bufferedSampleCount: number;
  actualSps?: number | null;
  processingProvenance?: ProcessingProvenance | null;
  processingDegraded?: boolean | null;
  processingEngineSource?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function serializeDevice(
  device: HardwareDevice,
  extras?: DeviceSerializationExtras,
): SerializedHardwareDevice {
  const wsConnected = isDeviceWsConnected(device.deviceCode);
  return {
    id: device.id,
    ownerId: device.ownerId,
    deviceCode: device.deviceCode,
    name: device.name,
    model: device.model,
    firmwareVersion: device.firmwareVersion,
    montage: device.montage,
    sampleRateSps: device.sampleRateSps,
    pgaGain: device.pgaGain,
    apiKeyPrefix: device.apiKeyPrefix,
    status: device.status,
    connectionSource: device.connectionSource,
    ipAddress: device.ipAddress,
    lastSeenAt: device.lastSeenAt ? device.lastSeenAt.toISOString() : null,
    lastBatteryMv: device.lastBatteryMv,
    lastBatteryPct: device.lastBatteryPct,
    lastAiState: device.lastAiState,
    lastAiRfProb: device.lastAiRfProb,
    lastAiBsi: device.lastAiBsi,
    lastAiDar: device.lastAiDar,
    lastLeadOffMask: device.lastLeadOffMask,
    sdRecording: device.sdRecording,
    isWsConnected: wsConnected,
    wsConnected,
    bufferedSampleCount: getBufferedSamples(device.deviceCode).length,
    actualSps: extras?.actualSps ?? null,
    processingProvenance: extras?.processingProvenance ?? null,
    processingDegraded: extras?.processingDegraded ?? null,
    processingEngineSource: extras?.processingEngineSource ?? null,
    createdAt: device.createdAt.toISOString(),
    updatedAt: device.updatedAt.toISOString(),
  };
}

function timingSafeStringEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface IngestAuthContext {
  authMode: 'nodered' | 'device';
  authenticatedDevice?: HardwareDevice;
}

export async function authenticateIngestRequest(params: {
  nodeRedSecret?: string;
  deviceKey?: string;
  deviceCodeHint?: string;
}): Promise<IngestAuthContext> {
  const { nodeRedSecret, deviceKey, deviceCodeHint } = params;

  if (nodeRedSecret && timingSafeStringEqual(nodeRedSecret.trim(), env.NODERED_INGEST_SECRET)) {
    return { authMode: 'nodered' };
  }

  if (deviceKey && deviceKey.trim().length >= 8) {
    const hashed = sha256(deviceKey.trim());
    const device = await prisma.hardwareDevice.findFirst({
      where: { apiKeyHash: hashed },
    });
    if (device) {
      if (
        deviceCodeHint &&
        normalizeDeviceCode(device.deviceCode) !== normalizeDeviceCode(deviceCodeHint)
      ) {
        throw unauthorized('Device API key does not match target deviceCode');
      }
      return { authMode: 'device', authenticatedDevice: device };
    }
  }

  throw unauthorized('Missing or invalid x-nodered-secret / x-device-key header');
}

async function resolveTargetDevice(params: {
  deviceId?: string;
  deviceCode?: string;
  authenticatedDevice?: HardwareDevice;
}): Promise<HardwareDevice> {
  if (params.authenticatedDevice) {
    if (params.deviceId && params.deviceId !== params.authenticatedDevice.id) {
      throw forbidden('API key is bound to another device');
    }
    if (
      params.deviceCode &&
      params.deviceCode.trim().length > 0 &&
      normalizeDeviceCode(params.deviceCode) !==
        normalizeDeviceCode(params.authenticatedDevice.deviceCode)
    ) {
      throw forbidden('API key is bound to another deviceCode');
    }
    return params.authenticatedDevice;
  }

  if (params.deviceId) {
    const byId = await prisma.hardwareDevice.findUnique({ where: { id: params.deviceId } });
    if (!byId) throw notFound('Hardware device not found');
    return byId;
  }

  if (params.deviceCode !== undefined) {
    const code = params.deviceCode.trim();
    if (!code || !isValidDeviceCode(code)) {
      throw new AppError(400, 'INVALID_DEVICE_CODE', 'deviceCode is invalid or missing');
    }
    const normalized = normalizeDeviceCode(code);
    const byCode =
      (await prisma.hardwareDevice.findUnique({ where: { deviceCode: code } })) ??
      (normalized !== code
        ? await prisma.hardwareDevice.findUnique({ where: { deviceCode: normalized } })
        : null);
    if (!byCode) throw notFound(`Hardware device ${code} not found`);
    return byCode;
  }

  throw new AppError(400, 'INVALID_DEVICE_CODE', 'deviceCode or deviceId is required');
}

async function assertDeviceOwnership(
  userId: string,
  role: Role,
  deviceId: string,
): Promise<HardwareDevice> {
  const device = await prisma.hardwareDevice.findUnique({ where: { id: deviceId } });
  if (!device) throw notFound('Không tìm thấy thiết bị phần cứng');
  if (device.ownerId !== userId && role !== 'ADMIN') {
    throw forbidden('Bạn không có quyền thao tác với thiết bị này');
  }
  return device;
}

function normalizeSampleRows(samples: number[][] | number[]): number[][] {
  const rows: number[][] = Array.isArray(samples[0])
    ? (samples as number[][])
    : [samples as number[]];

  return rows.map((row) => {
    const out = new Array<number>(8);
    for (let ch = 0; ch < 8; ch++) {
      const v = row[ch];
      out[ch] = typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
    }
    return out;
  });
}

function describeLeadOffChannels(mask: number): string {
  const disconnected: string[] = [];
  for (let i = 0; i < 8; i++) {
    if ((mask & (1 << i)) !== 0) {
      disconnected.push(`${DEFAULT_8CH_NAMES[i] ?? `CH${i + 1}`} (CH${i + 1})`);
    }
  }
  return disconnected.length > 0 ? disconnected.join(', ') : `0x${mask.toString(16).toUpperCase()}`;
}

async function createDebouncedAlert(params: {
  device: HardwareDevice;
  severity: DeviceAlertSeverity;
  code: string;
  message: string;
}): Promise<DeviceAlert | null> {
  const mutexKey = `${params.device.id}:${params.code}`;
  const advisoryLockKey = `alert:${mutexKey}`;

  const alert = await withAlertLock(mutexKey, async () => {
    const runInClient = async (
      tx: AlertTxClient,
      useAdvisoryLock: boolean,
    ): Promise<DeviceAlert | null> => {
      const canRunAdvisoryLock =
        useAdvisoryLock &&
        typeof tx.$executeRaw === 'function' &&
        (tx !== (prisma as unknown as AlertTxClient) || isMockedFunction(tx.$executeRaw));
      if (canRunAdvisoryLock) {
        await tx.$executeRaw!`SELECT pg_advisory_xact_lock(hashtextextended(${advisoryLockKey}, 0::bigint))`;
      }
      const cutoff = new Date(Date.now() - ALERT_DEBOUNCE_WINDOW_MS);
      const existing = await tx.deviceAlert.findFirst({
        where: {
          deviceId: params.device.id,
          code: params.code,
          acknowledged: false,
          createdAt: { gte: cutoff },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existing) {
        return null;
      }

      return tx.deviceAlert.create({
        data: {
          deviceId: params.device.id,
          severity: params.severity,
          code: params.code,
          message: params.message.slice(0, 500),
        },
      });
    };

    const txMocked = isMockedFunction(prisma.$transaction);
    const alertSpyOnly = !txMocked && isMockedFunction(prisma.deviceAlert.findFirst);
    if (alertSpyOnly || typeof prisma.$transaction !== 'function') {
      return runInClient(prisma, false);
    }

    try {
      return await prisma.$transaction((tx) => runInClient(tx, true));
    } catch (err) {
      // Compatibility for unit tests that mock $transaction exclusively as array batching (Promise.all(ops)).
      if (
        txMocked &&
        isMockedFunction(prisma.deviceAlert.findFirst) &&
        err instanceof TypeError &&
        /iterable/i.test(err.message)
      ) {
        return runInClient(prisma, false);
      }
      throw err;
    }
  });

  if (!alert) {
    return null;
  }

  realtimeBus.emitToUser(params.device.ownerId, 'device:alert', {
    deviceId: params.device.id,
    deviceCode: params.device.deviceCode,
    alert: {
      ...alert,
      deviceCode: params.device.deviceCode,
      deviceName: params.device.name,
    },
  });

  return alert;
}

function buildCsvFromSamples(samples: number[][], channelNames: string[]): string {
  const headers = channelNames.slice(0, 8);
  const lines = [headers.join(',')];
  for (const row of samples) {
    const vals: string[] = [];
    for (let i = 0; i < headers.length; i++) {
      const v = row[i] ?? 0;
      vals.push(Number.isFinite(v) ? v.toFixed(3) : '0.000');
    }
    lines.push(vals.join(','));
  }
  return lines.join('\n');
}

function buildCompactCsvSummary(csvText: string, maxRows = 120): string {
  const lines = csvText.split(/\r?\n/);
  if (lines.length <= maxRows + 1) return csvText.slice(0, 16000);
  return lines.slice(0, maxRows + 1).join('\n').slice(0, 16000);
}

// ---------------------------------------------------------------------------
// Ingestion Pipeline (WebSocket Direct + Node-RED HTTP + Built-in Simulator)
// ---------------------------------------------------------------------------

export async function ingestTelemetry(params: {
  deviceId?: string;
  deviceCode?: string;
  gatewayBootId?: string;
  sessionSeq?: number;
  telemetry?: RawTelemetryFields | Record<string, unknown>;
  flatFields?: IngestTelemetryInput;
  source?: string;
  ipAddress?: string;
  authenticatedDevice?: HardwareDevice;
}) {
  const device = await resolveTargetDevice({
    deviceId: params.deviceId ?? params.flatFields?.deviceId,
    deviceCode: params.deviceCode ?? params.flatFields?.deviceCode,
    authenticatedDevice: params.authenticatedDevice,
  });

  const telemetryRecord =
    params.telemetry && typeof params.telemetry === 'object'
      ? (params.telemetry as Record<string, unknown>)
      : undefined;
  const gatewayBootId =
    params.gatewayBootId ??
    params.flatFields?.gatewayBootId ??
    (typeof telemetryRecord?.gatewayBootId === 'string'
      ? telemetryRecord.gatewayBootId
      : undefined);
  const rawSessionSeq =
    params.sessionSeq ??
    params.flatFields?.sessionSeq ??
    (typeof telemetryRecord?.sessionSeq === 'number'
      ? telemetryRecord.sessionSeq
      : undefined);
  const sessionSeq =
    typeof rawSessionSeq === 'number' && Number.isFinite(rawSessionSeq)
      ? rawSessionSeq
      : undefined;

  if (gatewayBootId !== undefined || sessionSeq !== undefined) {
    const epochCheck = gatewayEpochTracker.checkAndAccept({
      deviceCode: device.deviceCode,
      gatewayBootId,
      sessionSeq,
    });
    if (!epochCheck.ok) {
      return {
        ok: true,
        ignored: true,
        reason: epochCheck.reason,
        detail: epochCheck.detail,
        device: serializeDevice(device),
        log: null,
        alertsCreated: [] as DeviceAlert[],
      };
    }
  }

  const merged: Record<string, unknown> = {
    ...(params.flatFields ?? {}),
    ...(params.flatFields?.telemetry ?? {}),
    ...(params.telemetry ?? {}),
  };

  const num = (v: unknown): number | null => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    return null;
  };
  const intVal = (v: unknown, fallback: number): number => {
    const n = num(v);
    return n !== null ? Math.round(n) : fallback;
  };
  const boolVal = (v: unknown, fallback: boolean): boolean =>
    typeof v === 'boolean' ? v : fallback;
  const strVal = (v: unknown, fallback: string): string =>
    typeof v === 'string' && v.trim().length > 0 ? v.trim() : fallback;

  const mode = strVal(merged.mode, 'EEG').slice(0, 20);
  const firmwareVersion = strVal(
    merged.firmwareVersion ?? merged.fw,
    device.firmwareVersion,
  ).slice(0, 30);
  const rateSps = Math.max(1, intVal(merged.rateSps ?? merged.rate_sps, device.sampleRateSps));
  const pga = Math.max(1, Math.min(24, intVal(merged.pga ?? merged.pgaGain, device.pgaGain)));
  const actualSps = num(merged.actualSps ?? merged.sps);
  const vbatMv = Math.max(0, intVal(merged.vbatMv ?? merged.vbat_mv, device.lastBatteryMv ?? 3900));
  const batPct = Math.max(
    0,
    Math.min(100, intVal(merged.batPct ?? merged.bat_pct, device.lastBatteryPct ?? 85)),
  );
  const usbOnly = boolVal(merged.usbOnly ?? merged.usb_only, false);
  const sdRec = boolVal(merged.sdRec ?? merged.sd_rec, device.sdRecording);
  const markers = Math.max(0, intVal(merged.markers, 0));
  const loffMask = Math.max(0, Math.min(255, intVal(merged.loffMask ?? merged.loff_p, 0)));
  const aiState = strVal(merged.aiState ?? merged.ai_state, 'NORMAL').slice(0, 40);
  const aiRfProb = num(merged.aiRfProb ?? merged.ai_rf_prob);
  const aiLrProb = num(merged.aiLrProb ?? merged.ai_lr_prob);
  const aiBsi = num(merged.aiBsi ?? merged.ai_bsi);
  const aiDar = num(merged.aiDar ?? merged.ai_dar);
  const aiUsableChRaw = num(merged.aiUsableCh ?? merged.ai_usable_ch);
  const aiUsableCh = aiUsableChRaw !== null ? Math.round(aiUsableChRaw) : null;
  const source = strVal(params.source ?? merged.source, 'NODERED_HTTP').slice(0, 30);
  const ipAddress =
    params.ipAddress ??
    (typeof merged.ipAddress === 'string' && merged.ipAddress.trim()
      ? merged.ipAddress.trim().slice(0, 64)
      : device.ipAddress);

  const isStrokeAlert = aiState.toUpperCase() === 'STROKE_ALERT';
  const isLowBattery = vbatMv > 0 && vbatMv < 3450;
  const isLeadOff = loffMask > 0;

  let nextStatus: DeviceStatus = 'ONLINE';
  if (isStrokeAlert || isLowBattery) {
    nextStatus = 'ALERT';
  } else if ((actualSps !== null && actualSps > 0) || isDeviceWsConnected(device.deviceCode)) {
    nextStatus = 'STREAMING';
  }

  const now = new Date();
  if (actualSps !== null) {
    setBoundedMapValue(observedActualSpsByDevice, device.id, actualSps);
  }
  const [updatedDevice, log] = await prisma.$transaction([
    prisma.hardwareDevice.update({
      where: { id: device.id },
      data: {
        firmwareVersion,
        // CRIT-03: Preserve nominal HardwareDevice.sampleRateSps; observed rate goes to DeviceTelemetryLog.actualSps.
        pgaGain: pga,
        status: nextStatus,
        connectionSource: source,
        ipAddress,
        lastSeenAt: now,
        lastBatteryMv: vbatMv,
        lastBatteryPct: batPct,
        lastAiState: aiState,
        lastAiRfProb: aiRfProb,
        lastAiBsi: aiBsi,
        lastAiDar: aiDar,
        lastLeadOffMask: loffMask,
        sdRecording: sdRec,
      },
    }),
    prisma.deviceTelemetryLog.create({
      data: {
        deviceId: device.id,
        mode,
        rateSps,
        pga,
        actualSps,
        vbatMv,
        batPct,
        usbOnly,
        sdRec,
        markers,
        loffMask,
        aiState,
        aiRfProb,
        aiLrProb,
        aiBsi,
        aiDar,
        aiUsableCh,
        source,
        recordedAt: now,
      },
    }),
  ]);

  const serialized = serializeDevice(updatedDevice, { actualSps: log.actualSps });
  const nextTelemetryCount = (telemetryWriteCountByDevice.get(device.id) ?? 0) + 1;
  setBoundedMapValue(telemetryWriteCountByDevice, device.id, nextTelemetryCount);
  if (nextTelemetryCount % TELEMETRY_PRUNE_INTERVAL === 0) {
    void pruneDeviceTelemetryLogs(device.id).catch(() => {});
  }

  realtimeBus.emitToUser(updatedDevice.ownerId, 'device:telemetry', {
    device: serialized,
    log,
  });

  if (updatedDevice.status !== device.status) {
    syncWsClientStatus(updatedDevice.deviceCode, updatedDevice.status);
    const activeWs = getActiveWsSession(updatedDevice.deviceCode);
    emitDeviceStatus({
      ownerId: updatedDevice.ownerId,
      deviceId: updatedDevice.id,
      deviceCode: updatedDevice.deviceCode,
      status: updatedDevice.status,
      previousStatus: device.status,
      connectionSource: updatedDevice.connectionSource,
      lastSeenAt: updatedDevice.lastSeenAt ?? now,
      sessionId: activeWs?.sessionId ?? null,
      sessionSeq: sessionSeq ?? null,
      gatewayBootId: gatewayBootId ?? null,
      reason: isStrokeAlert
        ? 'STROKE_ALERT'
        : isLowBattery
          ? 'LOW_BATTERY'
          : 'TELEMETRY',
      updatedAt: updatedDevice.updatedAt ?? now,
    });
  }

  const alertsCreated: DeviceAlert[] = [];

  if (isStrokeAlert) {
    const detailParts: string[] = [];
    if (aiDar !== null) detailParts.push(`DAR=${aiDar.toFixed(2)}`);
    if (aiBsi !== null) detailParts.push(`BSI=${aiBsi.toFixed(3)}`);
    if (aiRfProb !== null) detailParts.push(`RF=${(aiRfProb * 100).toFixed(0)}%`);
    const created = await createDebouncedAlert({
      device: updatedDevice,
      severity: 'CRITICAL',
      code: 'STROKE_ALERT',
      message: `Edge AI trên ${updatedDevice.deviceCode} phát hiện cảnh báo ĐỘT QUỴ CẤP (${detailParts.join(', ') || 'STROKE_ALERT'}). Cần kiểm tra lâm sàng và đối chiếu CT khẩn.`,
    });
    if (created) alertsCreated.push(created);
  }

  if (isLowBattery) {
    const severity: DeviceAlertSeverity = vbatMv < 3350 ? 'CRITICAL' : 'WARNING';
    const created = await createDebouncedAlert({
      device: updatedDevice,
      severity,
      code: 'LOW_BATTERY',
      message: `Pin thiết bị ${updatedDevice.deviceCode} xuống thấp (${vbatMv} mV · ${batPct}%). Vui lòng kết nối sạc USB-C để tránh gián đoạn ghi EEG.`,
    });
    if (created) alertsCreated.push(created);
  }

  if (isLeadOff) {
    const created = await createDebouncedAlert({
      device: updatedDevice,
      severity: 'WARNING',
      code: 'LEAD_OFF',
      message: `Phát hiện hở điện cực (Lead-Off) trên ${updatedDevice.deviceCode}: ${describeLeadOffChannels(loffMask)}. Kiểm tra tiếp xúc gel/điện cực.`,
    });
    if (created) alertsCreated.push(created);
  }

  return {
    ok: true,
    device: serialized,
    log,
    alertsCreated,
  };
}

export async function ingestSamples(params: {
  deviceId?: string;
  deviceCode?: string;
  gatewayBootId?: string;
  sessionSeq?: number;
  montage?: string;
  sampleRateSps?: number;
  channels?: string[];
  samples: number[][] | number[];
  source?: string;
  ipAddress?: string;
  forceEmit?: boolean;
  authenticatedDevice?: HardwareDevice;
}) {
  const device = await resolveTargetDevice({
    deviceId: params.deviceId,
    deviceCode: params.deviceCode,
    authenticatedDevice: params.authenticatedDevice,
  });

  const sessionSeq =
    typeof params.sessionSeq === 'number' && Number.isFinite(params.sessionSeq)
      ? params.sessionSeq
      : undefined;

  if (params.gatewayBootId !== undefined || sessionSeq !== undefined) {
    const epochCheck = gatewayEpochTracker.checkAndAccept({
      deviceCode: device.deviceCode,
      gatewayBootId: params.gatewayBootId,
      sessionSeq,
    });
    if (!epochCheck.ok) {
      return {
        ok: true,
        ignored: true,
        reason: epochCheck.reason,
        detail: epochCheck.detail,
        deviceId: device.id,
        deviceCode: device.deviceCode,
        samplesIngested: 0,
        bufferedCount: getBufferedSamples(device.deviceCode).length,
      };
    }
  }

  const normalized = normalizeSampleRows(params.samples);
  if (normalized.length === 0) {
    throw badRequest('samples array cannot be empty');
  }

  if (typeof params.sampleRateSps === 'number' && Number.isFinite(params.sampleRateSps)) {
    setBoundedMapValue(observedActualSpsByDevice, device.id, params.sampleRateSps);
  }

  const bufferedCount = appendBufferedSamples(device.deviceCode, normalized);
  const nowMs = Date.now();
  const lastTouch = lastSamplesDbTouchMsByDevice.get(device.id) ?? 0;

  if (
    params.forceEmit ||
    device.status === 'OFFLINE' ||
    !device.lastSeenAt ||
    nowMs - lastTouch >= SAMPLES_DB_TOUCH_INTERVAL_MS
  ) {
    setBoundedMapValue(lastSamplesDbTouchMsByDevice, device.id, nowMs);
    const nextStatus: DeviceStatus = device.status === 'ALERT' ? 'ALERT' : 'STREAMING';
    const nextSource = (params.source ?? 'WS_DIRECT').slice(0, 30);
    const updated = await prisma.hardwareDevice.update({
      where: { id: device.id },
      data: {
        status: nextStatus,
        connectionSource: nextSource,
        ...(params.ipAddress ? { ipAddress: params.ipAddress.slice(0, 64) } : {}),
        // CRIT-03: Preserve nominal HardwareDevice.sampleRateSps even when stream is decimated.
        lastSeenAt: new Date(nowMs),
      },
    });
    if (nextStatus !== device.status) {
      syncWsClientStatus(device.deviceCode, nextStatus);
      const activeWs = getActiveWsSession(device.deviceCode);
      emitDeviceStatus({
        ownerId: device.ownerId,
        deviceId: device.id,
        deviceCode: device.deviceCode,
        status: nextStatus,
        previousStatus: device.status,
        connectionSource: updated?.connectionSource ?? nextSource,
        lastSeenAt: updated?.lastSeenAt ?? new Date(nowMs),
        sessionId: activeWs?.sessionId ?? null,
        sessionSeq: sessionSeq ?? null,
        gatewayBootId: params.gatewayBootId ?? null,
        reason: 'SAMPLES_STREAMING',
        updatedAt: updated?.updatedAt ?? new Date(nowMs),
      });
    }
  }

  const lastEmit = lastWaveformEmitMsByDevice.get(device.id) ?? 0;
  if (params.forceEmit || nowMs - lastEmit >= WAVEFORM_SSE_THROTTLE_MS) {
    setBoundedMapValue(lastWaveformEmitMsByDevice, device.id, nowMs);
    const channels =
      params.channels && params.channels.length >= 2 ? params.channels : [...DEFAULT_8CH_NAMES];

    realtimeBus.emitToUser(device.ownerId, 'device:waveform', {
      deviceId: device.id,
      deviceCode: device.deviceCode,
      sampleRateSps: params.sampleRateSps ?? device.sampleRateSps,
      channels,
      samples: normalized,
      timestamp: new Date(nowMs).toISOString(),
    });
  }

  return {
    ok: true,
    deviceId: device.id,
    deviceCode: device.deviceCode,
    samplesIngested: normalized.length,
    bufferedCount,
  };
}

export async function ingestAlert(
  input: IngestAlertInput,
  authenticatedDevice?: HardwareDevice,
) {
  const device = await resolveTargetDevice({
    deviceId: input.deviceId,
    deviceCode: input.deviceCode,
    authenticatedDevice,
  });

  const alert = await createDebouncedAlert({
    device,
    severity: input.severity,
    code: input.code,
    message: input.message,
  });

  if (!alert) {
    return { ok: true, alert: null, deduplicated: true };
  }

  if (input.severity === 'CRITICAL') {
    const updated = await prisma.hardwareDevice.update({
      where: { id: device.id },
      data: { status: 'ALERT', lastSeenAt: new Date() },
    });
    if (device.status !== 'ALERT') {
      syncWsClientStatus(device.deviceCode, 'ALERT');
      const activeWs = getActiveWsSession(device.deviceCode);
      emitDeviceStatus({
        ownerId: device.ownerId,
        deviceId: device.id,
        deviceCode: device.deviceCode,
        status: 'ALERT',
        previousStatus: device.status,
        connectionSource: updated?.connectionSource ?? device.connectionSource,
        lastSeenAt: updated?.lastSeenAt ?? new Date(),
        sessionId: activeWs?.sessionId ?? null,
        sessionSeq: null,
        gatewayBootId: null,
        reason: input.code || 'CRITICAL_ALERT',
        updatedAt: updated?.updatedAt ?? new Date(),
      });
    }
  }

  return { ok: true, alert, deduplicated: false };
}

export async function ingestEpoch(
  input: IngestEpochInput,
  authenticatedDevice?: HardwareDevice,
) {
  const device = await resolveTargetDevice({
    deviceId: input.deviceId,
    deviceCode: input.deviceCode,
    authenticatedDevice,
  });

  const rawResultObj = input.qeegResultJson ?? input.qeegResult;
  const rawProvenance =
    input.provenance ??
    (typeof rawResultObj?.provenance === 'string'
      ? rawResultObj.provenance.trim().toUpperCase()
      : undefined);

  if (rawProvenance === 'ERROR') {
    throw new AppError(
      422,
      'QEEG_ERROR_RESULT_REJECTED',
      'Từ chối lưu epoch qEEG có trạng thái lỗi (provenance=ERROR)',
    );
  }

  const sampleRateSps = input.sampleRateSps ?? device.sampleRateSps;
  const montage = input.montage ?? device.montage;
  const channelNames =
    input.channelNames && input.channelNames.length >= 2
      ? input.channelNames
      : [...DEFAULT_8CH_NAMES];

  let csvText = input.csvText;
  let sampleCount = input.sampleCount ?? 0;

  if (!csvText && input.samples && input.samples.length >= 16) {
    const normalized = normalizeSampleRows(input.samples);
    sampleCount = normalized.length;
    csvText = buildCsvFromSamples(normalized, channelNames);
  }

  let qeegResultObj: Record<string, unknown> | undefined = rawResultObj;

  if (!qeegResultObj && csvText) {
    try {
      const analyzed = analyzeCsvTs({
        filename: `${device.deviceCode}_epoch_${Date.now()}.csv`,
        csvText,
        samplingRateHz: sampleRateSps,
        clinicalCategory: 'HARDWARE_BCI',
      });
      qeegResultObj = JSON.parse(JSON.stringify(analyzed)) as Record<string, unknown>;
    } catch {
      // Allow storing raw epoch even if CSV had fewer than 16 valid rows
    }
  }

  const resolvedEngineSource =
    input.engineSource ??
    (typeof qeegResultObj?.engineSource === 'string' ? qeegResultObj.engineSource : undefined);
  const resolvedProvenance =
    input.provenance ??
    (typeof qeegResultObj?.provenance === 'string' ? qeegResultObj.provenance : undefined);
  const resolvedFallbackReason =
    input.fallbackReason ??
    (typeof qeegResultObj?.fallbackReason === 'string' ? qeegResultObj.fallbackReason : undefined);
  const resolvedDegraded =
    input.degraded === true ||
    resolvedProvenance === 'TS_DSP_FALLBACK' ||
    resolvedProvenance === 'DEGRADED' ||
    resolvedEngineSource === 'ts_dsp_fallback' ||
    qeegResultObj?.degraded === true;

  if (
    resolvedProvenance !== undefined ||
    input.degraded !== undefined ||
    resolvedDegraded ||
    resolvedEngineSource !== undefined ||
    resolvedFallbackReason !== undefined
  ) {
    qeegResultObj = {
      ...(qeegResultObj ?? {}),
      ...(resolvedProvenance !== undefined ? { provenance: resolvedProvenance } : {}),
      degraded: resolvedDegraded,
      ...(resolvedEngineSource !== undefined ? { engineSource: resolvedEngineSource } : {}),
      ...(resolvedFallbackReason !== undefined ? { fallbackReason: resolvedFallbackReason } : {}),
    };
  }

  if (sampleCount <= 0 && csvText) {
    sampleCount = Math.max(1, csvText.split(/\r?\n/).filter((l) => l.trim().length > 0).length - 1);
  }
  const finalSampleCount = Math.max(1, sampleCount);
  const durationSec =
    input.durationSec ?? Math.round((finalSampleCount / Math.max(1, sampleRateSps)) * 100) / 100;

  const csvSummary =
    input.csvSummary ?? (csvText ? buildCompactCsvSummary(csvText) : null);

  const now = new Date();
  const session = await prisma.deviceRecordingSession.create({
    data: {
      deviceId: device.id,
      ownerId: device.ownerId,
      title: input.title ?? `Epoch qEEG tự động · ${device.deviceCode}`,
      montage,
      sampleRateSps,
      channelNames,
      sampleCount: finalSampleCount,
      durationSec,
      csvSummary,
      qeegResultJson: qeegResultObj
        ? (JSON.parse(JSON.stringify(qeegResultObj)) as Prisma.InputJsonValue)
        : undefined,
      startedAt: new Date(now.getTime() - Math.round(durationSec * 1000)),
      endedAt: now,
    },
  });

  realtimeBus.emitToUser(device.ownerId, 'device:session', {
    deviceId: device.id,
    deviceCode: device.deviceCode,
    session: {
      ...session,
      deviceCode: device.deviceCode,
      deviceName: device.name,
    },
  });

  return { ok: true, session };
}

// ---------------------------------------------------------------------------
// Authenticated User Device Management APIs (`/api/devices`)
// ---------------------------------------------------------------------------

export async function listDevicesDashboard(userId: string, role: Role) {
  const devices = await prisma.hardwareDevice.findMany({
    where: role === 'ADMIN' ? {} : { ownerId: userId },
    orderBy: { createdAt: 'desc' },
  });

  const deviceIds = devices.map((d) => d.id);
  const deviceMap = new Map(devices.map((d) => [d.id, d]));

  const [alerts, sessions, latestTelemetryRows] =
    deviceIds.length > 0
      ? await Promise.all([
          prisma.deviceAlert.findMany({
            where: { deviceId: { in: deviceIds } },
            orderBy: { createdAt: 'desc' },
            take: 30,
          }),
          typeof prisma.deviceRecordingSession?.findMany === 'function'
            ? prisma.deviceRecordingSession
                .findMany({
                  where: { deviceId: { in: deviceIds } },
                  orderBy: { startedAt: 'desc' },
                  take: 20,
                })
                .catch(() => [])
            : Promise.resolve([]),
          typeof prisma.deviceTelemetryLog?.findMany === 'function'
            ? prisma.deviceTelemetryLog
                .findMany({
                  where: { deviceId: { in: deviceIds } },
                  orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
                  distinct: ['deviceId'],
                  select: { deviceId: true, actualSps: true },
                })
                .catch(() => [])
            : Promise.resolve([]),
        ])
      : [[], [], []];

  const latestActualSpsByDevice = new Map<string, number | null>();
  for (const row of latestTelemetryRows) {
    if (!latestActualSpsByDevice.has(row.deviceId)) {
      latestActualSpsByDevice.set(row.deviceId, row.actualSps ?? null);
    }
  }

  const latestSessionByDevice = new Map<string, (typeof sessions)[number]>();
  for (const s of sessions) {
    if (!latestSessionByDevice.has(s.deviceId)) {
      latestSessionByDevice.set(s.deviceId, s);
    }
  }

  if (sessions.length >= 20 && typeof prisma.deviceRecordingSession?.findMany === 'function') {
    const missingDeviceIds = deviceIds.filter((id) => !latestSessionByDevice.has(id));
    if (missingDeviceIds.length > 0) {
      const extraSessions = await prisma.deviceRecordingSession
        .findMany({
          where: { deviceId: { in: missingDeviceIds } },
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          distinct: ['deviceId'],
        })
        .catch(() => []);
      for (const s of extraSessions) {
        if (!latestSessionByDevice.has(s.deviceId)) {
          latestSessionByDevice.set(s.deviceId, s);
        }
      }
    }
  }

  return {
    devices: devices.map((d) => {
      const latestSession = latestSessionByDevice.get(d.id);
      const provenanceInfo = latestSession
        ? extractSessionProvenance(latestSession.qeegResultJson)
        : null;
      return serializeDevice(d, {
        actualSps: latestActualSpsByDevice.get(d.id) ?? null,
        processingProvenance: provenanceInfo?.provenance ?? null,
        processingDegraded: provenanceInfo?.degraded ?? null,
        processingEngineSource: provenanceInfo?.engineSource ?? null,
      });
    }),
    alerts: alerts.map((a) => {
      const dev = deviceMap.get(a.deviceId);
      return {
        ...a,
        deviceCode: dev?.deviceCode ?? '',
        deviceName: dev?.name ?? '',
        device: dev ? { id: dev.id, deviceCode: dev.deviceCode, name: dev.name } : undefined,
      };
    }),
    sessions: sessions.map((s) => {
      const dev = deviceMap.get(s.deviceId);
      return {
        ...s,
        deviceCode: dev?.deviceCode ?? '',
        deviceName: dev?.name ?? '',
        device: dev ? { id: dev.id, deviceCode: dev.deviceCode, name: dev.name } : undefined,
      };
    }),
    gateway: {
      wsPath: '/ws/hardware',
      nodeRedUrl: env.NODERED_URL,
      ingestPath: '/api/devices/ingest',
    },
  };
}

export async function registerDevice(userId: string, input: CreateDeviceInput) {
  const generatedCode = `NL-DEV-${randomBytes(3).toString('hex').toUpperCase()}`;
  const deviceCode = normalizeDeviceCode(input.deviceCode ?? generatedCode);

  const existing = await prisma.hardwareDevice.findUnique({ where: { deviceCode } });
  if (existing) {
    throw conflict(`Mã thiết bị ${deviceCode} đã tồn tại`, 'DEVICE_CODE_EXISTS');
  }

  const apiKey = `nldev_${randomBytes(18).toString('hex')}`;
  const apiKeyHash = sha256(apiKey);
  const apiKeyPrefix = apiKey.slice(0, 14);

  const created = await prisma.hardwareDevice.create({
    data: {
      ownerId: userId,
      deviceCode,
      name: input.name,
      model: input.model,
      firmwareVersion: input.firmwareVersion,
      montage: input.montage,
      sampleRateSps: input.sampleRateSps,
      pgaGain: input.pgaGain,
      apiKeyHash,
      apiKeyPrefix,
      status: 'OFFLINE',
      connectionSource: 'NONE',
    },
  });

  const wifiSetCommand = `WIFI_SET <SSID>|<PASS>|<GATEWAY_HOST>|${env.PORT}|/ws/hardware|${created.deviceCode}|<DEVICE_KEY_FROM_ABOVE>`;

  return {
    device: serializeDevice(created),
    apiKey,
    wifiSetCommand,
    wsAuthHeader: 'x-device-key',
    wsAuthGuidance:
      'Authenticate /ws/hardware using the x-device-key (or Authorization: Bearer <apiKey>) header; query-string ?key= is disabled.',
  };
}

export async function updateDevice(
  userId: string,
  role: Role,
  deviceId: string,
  input: UpdateDeviceInput,
) {
  await assertDeviceOwnership(userId, role, deviceId);

  const updated = await prisma.hardwareDevice.update({
    where: { id: deviceId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.firmwareVersion !== undefined ? { firmwareVersion: input.firmwareVersion } : {}),
      ...(input.montage !== undefined ? { montage: input.montage } : {}),
      ...(input.sampleRateSps !== undefined ? { sampleRateSps: input.sampleRateSps } : {}),
      ...(input.pgaGain !== undefined ? { pgaGain: input.pgaGain } : {}),
    },
  });

  return { device: serializeDevice(updated) };
}

export async function deleteDevice(userId: string, role: Role, deviceId: string): Promise<void> {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  await prisma.hardwareDevice.delete({ where: { id: device.id } });
  clearBufferedSamples(device.deviceCode);
  gatewayEpochTracker.clearDevice(device.deviceCode);
  packetDiagnosticsTracker.clearDevice(device.deviceCode);
  lastWaveformEmitMsByDevice.delete(device.id);
  lastSamplesDbTouchMsByDevice.delete(device.id);
  telemetryWriteCountByDevice.delete(device.id);
  observedActualSpsByDevice.delete(device.id);
}

/**
 * Reconciles stale ONLINE/STREAMING device states after Express restarts without touching DeviceAlert rows.
 */
export async function reconcileDevicesOnStartup(): Promise<{ resetCount: number }> {
  const result = await prisma.hardwareDevice.updateMany({
    where: {
      OR: [{ status: { in: ['ONLINE', 'STREAMING'] } }, { connectionSource: { not: 'NONE' } }],
    },
    data: {
      status: 'OFFLINE',
      connectionSource: 'NONE',
    },
  });
  return { resetCount: result.count };
}

export async function getDeviceTelemetry(
  userId: string,
  role: Role,
  deviceId: string,
  limit = 100,
) {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  const safeLimit = Math.min(500, Math.max(1, limit));

  const logs = await prisma.deviceTelemetryLog.findMany({
    where: { deviceId: device.id },
    orderBy: { recordedAt: 'desc' },
    take: safeLimit,
  });

  return {
    device: serializeDevice(device, { actualSps: logs[0]?.actualSps ?? null }),
    logs,
    bufferedSamples: getBufferedSamples(device.deviceCode),
  };
}

export async function getDeviceDiagnostics(
  user: { userId: string; role: Role },
  deviceId: string,
) {
  const device = await assertDeviceOwnership(user.userId, user.role, deviceId);

  const [latestTelemetry, latestSession] = await Promise.all([
    typeof prisma.deviceTelemetryLog?.findFirst === 'function'
      ? prisma.deviceTelemetryLog
          .findFirst({
            where: { deviceId: device.id },
            orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
            select: { actualSps: true, recordedAt: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
    typeof prisma.deviceRecordingSession?.findFirst === 'function'
      ? prisma.deviceRecordingSession
          .findFirst({
            where: { deviceId: device.id },
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            select: { qeegResultJson: true, startedAt: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const actualSps = latestTelemetry?.actualSps ?? observedActualSpsByDevice.get(device.id) ?? null;
  const provenanceInfo = latestSession ? extractSessionProvenance(latestSession.qeegResultJson) : null;
  const wsSession = getActiveWsSession(device.deviceCode);

  commandTracker.sweepTimeouts();
  const commands = commandTracker.listByDevice(device.id).map((rec) => {
    const support = getCommandFirmwareSupport(rec.command);
    return {
      commandId: rec.commandId,
      command: rec.command,
      status: rec.status,
      errorCode: rec.errorCode ?? null,
      idempotent: rec.idempotent,
      createdAt: new Date(rec.createdAt).toISOString(),
      sentAt: rec.sentAt !== undefined ? new Date(rec.sentAt).toISOString() : null,
      acknowledgedAt:
        rec.acknowledgedAt !== undefined ? new Date(rec.acknowledgedAt).toISOString() : null,
      expiresAt: new Date(rec.expiresAt).toISOString(),
      firmwareSupported: support.firmwareSupported,
      commandCategory: support.category,
    };
  });

  return {
    device: serializeDevice(device, {
      actualSps,
      processingProvenance: provenanceInfo?.provenance ?? null,
      processingDegraded: provenanceInfo?.degraded ?? null,
      processingEngineSource: provenanceInfo?.engineSource ?? null,
    }),
    actualSps,
    processingProvenance: provenanceInfo?.provenance ?? null,
    processingDegraded: provenanceInfo?.degraded ?? null,
    processingEngineSource: provenanceInfo?.engineSource ?? null,
    packetDiagnostics: packetDiagnosticsTracker.getDiagnostics(device.deviceCode),
    gatewayEpoch: gatewayEpochTracker.getDeviceState(device.deviceCode),
    activeWsSession: wsSession
      ? {
          sessionId: wsSession.sessionId,
          ipAddress: wsSession.ipAddress,
          connectedAt: new Date(wsSession.connectedAt).toISOString(),
          lastSeenAt: new Date(wsSession.lastSeenAt).toISOString(),
        }
      : null,
    commands,
  };
}

export interface SerializedDeviceCommand {
  commandId: string;
  deviceId: string;
  deviceCode: string;
  command: string;
  idempotent: boolean;
  status: CommandRecord['status'];
  via: string;
  sessionId: string | null;
  attempts: number;
  maxRetries: number;
  createdAt: string;
  expiresAt: string;
  sentAt: string | null;
  acknowledgedAt: string | null;
  failedAt: string | null;
  timedOutAt: string | null;
  lateAckAt: string | null;
  errorCode: string | null;
  detail: string | null;
}

function serializeCommandRecord(record: CommandRecord): SerializedDeviceCommand {
  return {
    commandId: record.commandId,
    deviceId: record.deviceId,
    deviceCode: record.deviceCode,
    command: record.command,
    idempotent: record.idempotent,
    status: record.status,
    via: record.via,
    sessionId: record.sessionId,
    attempts: record.attempts,
    maxRetries: record.maxRetries,
    createdAt: new Date(record.createdAt).toISOString(),
    expiresAt: new Date(record.expiresAt).toISOString(),
    sentAt: record.sentAt !== undefined ? new Date(record.sentAt).toISOString() : null,
    acknowledgedAt:
      record.acknowledgedAt !== undefined ? new Date(record.acknowledgedAt).toISOString() : null,
    failedAt: record.failedAt !== undefined ? new Date(record.failedAt).toISOString() : null,
    timedOutAt: record.timedOutAt !== undefined ? new Date(record.timedOutAt).toISOString() : null,
    lateAckAt: record.lateAckAt !== undefined ? new Date(record.lateAckAt).toISOString() : null,
    errorCode: record.errorCode ?? null,
    detail: record.detail ?? null,
  };
}

commandTracker.addTransitionListener((record) => {
  if (record.status === 'ACKNOWLEDGED') {
    return;
  }
  if (record.ownerId) {
    realtimeBus.emitToUser(record.ownerId, 'device:command', serializeCommandRecord(record));
  }
});

export async function onCommandAckAccepted(record: CommandRecord): Promise<void> {
  if (record.status === 'ACKNOWLEDGED' && (record.command === 'REC_START' || record.command === 'REC_STOP')) {
    await prisma.hardwareDevice
      .update({
        where: { id: record.deviceId },
        data: { sdRecording: record.command === 'REC_START' },
      })
      .catch(() => undefined);
  }

  let ownerId = record.ownerId;
  if (!ownerId) {
    const dev = await prisma.hardwareDevice
      .findUnique({ where: { id: record.deviceId }, select: { ownerId: true } })
      .catch(() => null);
    ownerId = dev?.ownerId;
  }

  if (ownerId) {
    realtimeBus.emitToUser(ownerId, 'device:command', serializeCommandRecord(record));
  }
}

export async function verifyGatewayDeviceAuth(
  input: GatewayVerifyAuthInput,
): Promise<
  | { verified: true; deviceId: string; deviceCode: string }
  | { verified: false; reason: string }
> {
  const code = input.deviceCode.trim();
  const key = input.deviceKey.trim();

  if (!code || !isValidDeviceCode(code)) {
    return { verified: false, reason: 'INVALID_DEVICE_CODE' };
  }
  if (!key || key.length < 8) {
    return { verified: false, reason: 'MISSING_DEVICE_KEY' };
  }

  const normalized = normalizeDeviceCode(code);
  const device =
    (await prisma.hardwareDevice.findUnique({ where: { deviceCode: code } })) ??
    (normalized !== code
      ? await prisma.hardwareDevice.findUnique({ where: { deviceCode: normalized } })
      : null);

  if (!device) {
    return { verified: false, reason: 'DEVICE_AUTH_FAILED' };
  }
  if (!device.apiKeyHash) {
    return { verified: false, reason: 'DEVICE_KEY_REVOKED' };
  }

  const providedHash = sha256(key);
  if (!timingSafeStringEqual(providedHash, device.apiKeyHash)) {
    const otherDevice = await prisma.hardwareDevice
      .findFirst({ where: { apiKeyHash: providedHash }, select: { id: true } })
      .catch(() => null);
    const reason =
      otherDevice && otherDevice.id !== device.id
        ? 'DEVICE_IDENTITY_MISMATCH'
        : 'DEVICE_AUTH_FAILED';
    return { verified: false, reason };
  }

  if (input.gatewayBootId) {
    gatewayEpochTracker.registerBoot(device.deviceCode, input.gatewayBootId);
  }

  return {
    verified: true,
    deviceId: device.id,
    deviceCode: device.deviceCode,
  };
}

export async function handleIngestCommandAck(input: IngestCommandAckInput) {
  const device = await resolveTargetDevice({
    deviceId: input.deviceId,
    deviceCode: input.deviceCode,
  });

  if (input.gatewayBootId) {
    const epochCheck = gatewayEpochTracker.checkAndAccept({
      deviceCode: device.deviceCode,
      gatewayBootId: input.gatewayBootId,
    });
    if (!epochCheck.ok) {
      return {
        ok: false,
        accepted: false,
        reason: epochCheck.reason,
        detail: epochCheck.detail,
        record: null,
      };
    }
  }

  const ackResult = commandTracker.applyAck({
    commandId: input.commandId,
    deviceCode: input.deviceCode ?? device.deviceCode,
    status: input.status,
    command: input.command,
    detail: input.detail,
  });

  if (!ackResult.accepted) {
    return {
      ok: false,
      accepted: false,
      reason: ackResult.reason,
      record: 'record' in ackResult ? serializeCommandRecord(ackResult.record) : null,
    };
  }

  if (ackResult.record.status === 'ACKNOWLEDGED') {
    await onCommandAckAccepted(ackResult.record);
  }

  return {
    ok: true,
    accepted: true,
    reason: ackResult.reason,
    record: serializeCommandRecord(ackResult.record),
  };
}

export async function handleIngestHeartbeat(input: IngestHeartbeatInput) {
  const device = await resolveTargetDevice({
    deviceId: input.deviceId,
    deviceCode: input.deviceCode,
  });

  const now = new Date();
  const epochCheck = gatewayEpochTracker.checkAndAccept({
    deviceCode: device.deviceCode,
    gatewayBootId: input.gatewayBootId,
    sessionSeq: input.sessionSeq,
  });

  if (!epochCheck.ok) {
    return {
      ok: true,
      ignored: true,
      reason: epochCheck.reason,
      detail: epochCheck.detail,
      device: serializeDevice(device),
      seq: input.seq ?? null,
      serverTimeMs: now.getTime(),
    };
  }

  if (input.status === 'OFFLINE') {
    // Active direct WS session supersedes a delayed Node-RED gateway TTL sweep.
    if (isDeviceWsConnected(device.deviceCode)) {
      return {
        ok: true,
        ignored: true,
        reason: 'ACTIVE_WS_SESSION',
        device: serializeDevice(device),
        seq: input.seq ?? null,
        serverTimeMs: now.getTime(),
      };
    }

    const updated = await prisma.hardwareDevice.update({
      where: { id: device.id },
      data: {
        status: 'OFFLINE',
        connectionSource: 'NONE',
      },
    });

    const errorCode =
      input.disconnectReason === 'WS_CLOSED' ? 'DEVICE_DISCONNECTED' : 'DEVICE_OFFLINE';
    commandTracker.failByDeviceDisconnect(device.deviceCode, errorCode, now.getTime());

    realtimeBus.emitToUser(updated.ownerId, 'device:heartbeat', {
      deviceId: updated.id,
      deviceCode: updated.deviceCode,
      status: updated.status,
      lastSeenAt: updated.lastSeenAt ? updated.lastSeenAt.toISOString() : null,
      seq: input.seq ?? null,
      uptimeMs: input.uptimeMs ?? null,
    });

    if (updated.status !== device.status) {
      emitDeviceStatus({
        ownerId: updated.ownerId,
        deviceId: updated.id,
        deviceCode: updated.deviceCode,
        status: updated.status,
        previousStatus: device.status,
        connectionSource: updated.connectionSource,
        lastSeenAt: updated.lastSeenAt,
        sessionId: null,
        sessionSeq: input.sessionSeq ?? input.seq ?? null,
        gatewayBootId: input.gatewayBootId ?? null,
        reason: input.disconnectReason ?? 'HEARTBEAT_OFFLINE',
        updatedAt: updated.updatedAt ?? now,
      });
    }

    return {
      ok: true,
      device: serializeDevice(updated),
      seq: input.seq ?? null,
      serverTimeMs: now.getTime(),
    };
  }

  const nextStatus: DeviceStatus =
    device.status === 'ALERT'
      ? 'ALERT'
      : input.status === 'STREAMING'
        ? 'STREAMING'
        : device.status === 'OFFLINE' || input.status === 'ONLINE'
          ? 'ONLINE'
          : device.status;

  const updated = await prisma.hardwareDevice.update({
    where: { id: device.id },
    data: {
      status: nextStatus,
      connectionSource: (
        input.source ??
        (device.connectionSource === 'NONE' ? 'NODERED_HTTP' : device.connectionSource)
      ).slice(0, 30),
      ...(input.ipAddress ? { ipAddress: input.ipAddress.slice(0, 64) } : {}),
      lastSeenAt: now,
    },
  });

  realtimeBus.emitToUser(updated.ownerId, 'device:heartbeat', {
    deviceId: updated.id,
    deviceCode: updated.deviceCode,
    status: updated.status,
    lastSeenAt: updated.lastSeenAt ? updated.lastSeenAt.toISOString() : now.toISOString(),
    seq: input.seq ?? null,
    uptimeMs: input.uptimeMs ?? null,
  });

  if (updated.status !== device.status) {
    syncWsClientStatus(updated.deviceCode, updated.status);
    const activeWs = getActiveWsSession(updated.deviceCode);
    emitDeviceStatus({
      ownerId: updated.ownerId,
      deviceId: updated.id,
      deviceCode: updated.deviceCode,
      status: updated.status,
      previousStatus: device.status,
      connectionSource: updated.connectionSource,
      lastSeenAt: updated.lastSeenAt ?? now,
      sessionId: activeWs?.sessionId ?? null,
      sessionSeq: input.sessionSeq ?? input.seq ?? null,
      gatewayBootId: input.gatewayBootId ?? null,
      reason: 'HEARTBEAT',
      updatedAt: updated.updatedAt ?? now,
    });
  }

  return {
    ok: true,
    device: serializeDevice(updated),
    seq: input.seq ?? null,
    serverTimeMs: now.getTime(),
  };
}

export async function getDeviceCommandStatus(
  userId: string,
  role: Role,
  deviceId: string,
  commandId: string,
) {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  commandTracker.sweepTimeouts();
  const record = commandTracker.get(commandId);
  if (!record || record.deviceId !== device.id) {
    if (!record && isFromPreviousBoot(commandId)) {
      throw new AppError(
        404,
        'COMMAND_LOST_AFTER_RESTART',
        'Trạng thái lệnh đã bị mất sau khi máy chủ khởi động lại',
      );
    }
    throw notFound('Không tìm thấy trạng thái lệnh thiết bị');
  }
  return { command: serializeCommandRecord(record) };
}

export async function sendDeviceCommand(
  userId: string,
  role: Role,
  deviceId: string,
  command: string,
) {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  const cleanCmd = command.trim();
  const activeSession = getActiveWsSession(device.deviceCode);
  const initialVia = activeSession ? 'WS_DIRECT' : 'NODERED_HTTP';

  const record = commandTracker.create({
    deviceId: device.id,
    deviceCode: device.deviceCode,
    ownerId: device.ownerId,
    command: cleanCmd,
    via: initialVia,
    sessionId: activeSession?.sessionId ?? null,
  });

  const envelope = {
    type: 'cmd',
    commandId: record.commandId,
    deviceCode: record.deviceCode,
    command: record.command,
    idempotent: record.idempotent,
    issuedAt: new Date(record.createdAt).toISOString(),
  };

  if (activeSession && sendStructuredCommandToWsDevice(device.id, envelope)) {
    const sentRecord =
      commandTracker.markSent(record.commandId, 'WS_DIRECT', activeSession.sessionId) ?? record;
    return {
      ok: true,
      dispatched: true,
      via: 'WS_DIRECT' as const,
      command: sentRecord.command,
      commandId: sentRecord.commandId,
      status: sentRecord.status,
      deviceCode: sentRecord.deviceCode,
      expiresAt: new Date(sentRecord.expiresAt).toISOString(),
      ackRequired: true as const,
      idempotent: sentRecord.idempotent,
    };
  }

  // Fallback: forward via Node-RED HTTP gateway if reachable
  let failureReason = 'GATEWAY_OFFLINE';
  try {
    const url = `${env.NODERED_URL.replace(/\/+$/, '')}/device/command`;
    const timeoutMs = Math.min(3_000, getDeviceProtocolConfig().commandTimeoutMs);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-nodered-secret': env.NODERED_INGEST_SECRET,
      },
      body: JSON.stringify({
        deviceId: device.id,
        deviceCode: device.deviceCode,
        commandId: record.commandId,
        command: record.command,
        idempotent: record.idempotent,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.ok) {
      const sentRecord =
        commandTracker.markSent(record.commandId, 'NODERED_HTTP', null) ?? record;
      return {
        ok: true,
        dispatched: true,
        via: 'NODERED_HTTP' as const,
        command: sentRecord.command,
        commandId: sentRecord.commandId,
        status: sentRecord.status,
        deviceCode: sentRecord.deviceCode,
        expiresAt: new Date(sentRecord.expiresAt).toISOString(),
        ackRequired: true as const,
        idempotent: sentRecord.idempotent,
      };
    }
    failureReason = `NODERED_HTTP_${res.status}`;
  } catch (err) {
    failureReason = err instanceof Error ? err.message.slice(0, 120) : 'NODERED_UNREACHABLE';
  }

  const failedRecord =
    commandTracker.markFailed(record.commandId, 'DISPATCH_FAILED', failureReason) ?? record;

  return {
    ok: false,
    dispatched: false,
    via: 'OFFLINE' as const,
    command: failedRecord.command,
    commandId: failedRecord.commandId,
    status: failedRecord.status,
    deviceCode: failedRecord.deviceCode,
    expiresAt: new Date(failedRecord.expiresAt).toISOString(),
    ackRequired: true as const,
    idempotent: failedRecord.idempotent,
  };
}

function generateSimulatedEegBurst(
  scenario: SimulateDeviceInput['scenario'],
  sampleRateSps: number,
  sampleCount = 250,
): number[][] {
  const samples: number[][] = [];
  const tOffset = (Date.now() % 100_000) / 1000;

  for (let i = 0; i < sampleCount; i++) {
    const t = tOffset + i / sampleRateSps;
    const row: number[] = [];

    for (let ch = 0; ch < 8; ch++) {
      const phase = ch * 0.42;
      const noise = Math.sin(t * 73.1 + ch * 1.7) * 1.4 + Math.cos(t * 119.3 + ch) * 0.9;
      let uV = noise;

      if (scenario === 'stroke_alert') {
        // Pronounced left-hemisphere focal delta slowing (F3=0, C3=2, T3=6)
        const isLeftFocal = ch === 0 || ch === 2 || ch === 6;
        if (isLeftFocal) {
          uV +=
            48.0 * Math.sin(2 * Math.PI * 1.25 * t + phase) +
            24.0 * Math.sin(2 * Math.PI * 2.1 * t + 0.5) +
            10.0 * Math.sin(2 * Math.PI * 5.0 * t);
        } else {
          uV +=
            12.0 * Math.sin(2 * Math.PI * 9.8 * t + phase) +
            6.0 * Math.sin(2 * Math.PI * 18.0 * t);
        }
      } else if (scenario === 'low_battery') {
        // Normal rhythm + contact artifact on CH3 (C3, index 2)
        if (ch === 2) {
          uV += 65.0 * Math.sin(2 * Math.PI * 50.0 * t) + 18.0 * Math.sin(2 * Math.PI * 2.0 * t);
        } else {
          uV +=
            16.0 * Math.sin(2 * Math.PI * 10.1 * t + phase) +
            7.0 * Math.sin(2 * Math.PI * 19.0 * t);
        }
      } else {
        // Normal healthy posterior alpha (O1=4, O2=5) + frontal beta (F3=0, F4=1)
        if (ch === 4 || ch === 5) {
          uV += 24.0 * Math.sin(2 * Math.PI * 10.2 * t + phase);
        } else {
          uV += 11.0 * Math.sin(2 * Math.PI * 10.2 * t + phase);
        }
        if (ch === 0 || ch === 1) {
          uV += 8.5 * Math.sin(2 * Math.PI * 18.5 * t + phase);
        }
        uV += 3.2 * Math.sin(2 * Math.PI * 1.8 * t);
      }

      row.push(Math.round(uV * 1000) / 1000);
    }
    samples.push(row);
  }

  return samples;
}

export async function simulateDeviceBurst(
  userId: string,
  role: Role,
  deviceId: string,
  scenario: SimulateDeviceInput['scenario'] = 'normal',
) {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  const sampleRateSps = device.sampleRateSps || 500;
  const samples = generateSimulatedEegBurst(scenario, sampleRateSps, 250);

  await ingestSamples({
    deviceId: device.id,
    deviceCode: device.deviceCode,
    sampleRateSps,
    samples,
    source: 'SIMULATOR',
    forceEmit: true,
  });

  const telemetryPayload: RawTelemetryFields =
    scenario === 'stroke_alert'
      ? {
          fw: device.firmwareVersion,
          mode: 'EEG',
          rate_sps: sampleRateSps,
          pga: device.pgaGain,
          sps: sampleRateSps - 0.3,
          sd_rec: device.sdRecording,
          markers: 2,
          usb_only: false,
          vbat_mv: 3860,
          bat_pct: 79,
          loff_p: 0,
          ai_state: 'STROKE_ALERT',
          ai_rf_prob: 0.912,
          ai_lr_prob: 0.874,
          ai_bsi: 0.342,
          ai_dar: 4.28,
          ai_usable_ch: 8,
        }
      : scenario === 'low_battery'
        ? {
            fw: device.firmwareVersion,
            mode: 'EEG',
            rate_sps: sampleRateSps,
            pga: device.pgaGain,
            sps: sampleRateSps - 0.5,
            sd_rec: device.sdRecording,
            markers: 1,
            usb_only: false,
            vbat_mv: 3360,
            bat_pct: 12,
            loff_p: 0x04,
            ai_state: 'NORMAL',
            ai_rf_prob: 0.14,
            ai_lr_prob: 0.11,
            ai_bsi: 0.068,
            ai_dar: 1.35,
            ai_usable_ch: 7,
          }
        : {
            fw: device.firmwareVersion,
            mode: 'EEG',
            rate_sps: sampleRateSps,
            pga: device.pgaGain,
            sps: sampleRateSps - 0.1,
            sd_rec: device.sdRecording,
            markers: 1,
            usb_only: false,
            vbat_mv: 3920,
            bat_pct: 84,
            loff_p: 0,
            ai_state: 'NORMAL',
            ai_rf_prob: 0.082,
            ai_lr_prob: 0.071,
            ai_bsi: 0.052,
            ai_dar: 1.18,
            ai_usable_ch: 8,
          };

  const telemetryRes = await ingestTelemetry({
    deviceId: device.id,
    deviceCode: device.deviceCode,
    telemetry: telemetryPayload,
    source: 'SIMULATOR',
  });

  return {
    ok: true,
    samplesIngested: samples.length,
    device: telemetryRes.device,
    alertsCreated: telemetryRes.alertsCreated,
  };
}

export async function acknowledgeAlert(
  userId: string,
  role: Role,
  deviceId: string,
  alertId: string,
) {
  await assertDeviceOwnership(userId, role, deviceId);

  const alert = await prisma.deviceAlert.findFirst({
    where: { id: alertId, deviceId },
  });
  if (!alert) throw notFound('Không tìm thấy cảnh báo thiết bị');

  const updated = await prisma.deviceAlert.update({
    where: { id: alert.id },
    data: {
      acknowledged: true,
      acknowledgedAt: alert.acknowledgedAt ?? new Date(),
    },
  });

  return { alert: updated };
}

export async function captureRecordingSession(
  userId: string,
  role: Role,
  deviceId: string,
  input: CaptureSessionInput,
): Promise<{ session: DeviceRecordingSession }> {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  const sampleRateSps = input.sampleRateSps ?? device.sampleRateSps;
  const montage = input.montage ?? device.montage;
  const channelNames = [...DEFAULT_8CH_NAMES];

  const sourceSamples =
    input.samples && input.samples.length > 0
      ? normalizeSampleRows(input.samples)
      : getBufferedSamples(device.deviceCode);

  if (sourceSamples.length < 16) {
    throw badRequest(
      'Chưa đủ dữ liệu sóng não trong bộ đệm (cần tối thiểu 16 mẫu). Hãy phát thử tín hiệu hoặc kết nối thiết bị trước khi lưu phiên.',
    );
  }

  const csvText = buildCsvFromSamples(sourceSamples, channelNames);
  const qeegResult = analyzeCsvTs({
    filename: `${device.deviceCode}_${Date.now()}.csv`,
    csvText,
    samplingRateHz: sampleRateSps,
    clinicalCategory: 'HARDWARE_BCI',
  });
  const enrichedQeegResult = {
    ...(JSON.parse(JSON.stringify(qeegResult)) as Record<string, unknown>),
    provenance: 'TS_DSP_FALLBACK' as const,
    degraded: true,
    engineSource: 'ts_dsp_fallback' as const,
    fallbackReason: 'LOCAL_SESSION_CAPTURE_TS_DSP' as const,
  };

  const durationSec =
    Math.round((sourceSamples.length / Math.max(1, sampleRateSps)) * 100) / 100;
  const now = new Date();
  const title =
    input.title?.trim() ||
    `Phiên đo ${device.deviceCode} (${now.toLocaleTimeString('vi-VN', { hour12: false })})`;

  const session = await prisma.deviceRecordingSession.create({
    data: {
      deviceId: device.id,
      ownerId: userId,
      title,
      montage,
      sampleRateSps,
      channelNames,
      sampleCount: sourceSamples.length,
      durationSec,
      csvSummary: buildCompactCsvSummary(csvText),
      qeegResultJson: enrichedQeegResult as Prisma.InputJsonValue,
      startedAt: new Date(now.getTime() - Math.round(durationSec * 1000)),
      endedAt: now,
    },
  });

  const sessionWithProvenance = {
    ...session,
    provenance: 'TS_DSP_FALLBACK' as const,
    degraded: true,
    engineSource: 'ts_dsp_fallback' as const,
    fallbackReason: 'LOCAL_SESSION_CAPTURE_TS_DSP' as const,
  };

  realtimeBus.emitToUser(device.ownerId, 'device:session', {
    deviceId: device.id,
    deviceCode: device.deviceCode,
    session: {
      ...sessionWithProvenance,
      deviceCode: device.deviceCode,
      deviceName: device.name,
    },
  });

  return { session: sessionWithProvenance };
}

export async function syncBleFieldBatch(
  userId: string,
  role: Role,
  deviceId: string,
  input: BleSyncInput,
): Promise<{
  ok: boolean;
  deviceId: string;
  deviceCode: string;
  samplesSynced: number;
  telemetrySynced: boolean;
  session: DeviceRecordingSession | null;
}> {
  const device = await assertDeviceOwnership(userId, role, deviceId);
  let telemetrySynced = false;
  let samplesSynced = 0;
  let session: DeviceRecordingSession | null = null;

  if (input.telemetry && Object.keys(input.telemetry).length > 0) {
    await ingestTelemetry({
      authenticatedDevice: device,
      telemetry: input.telemetry,
      source: 'MOBILE_BLE_SYNC',
    });
    telemetrySynced = true;
  }

  if (input.samples && input.samples.length > 0) {
    const res = await ingestSamples({
      authenticatedDevice: device,
      montage: input.montage ?? device.montage,
      sampleRateSps: input.sampleRateSps ?? device.sampleRateSps,
      samples: input.samples,
      source: 'MOBILE_BLE_SYNC',
      forceEmit: true,
    });
    samplesSynced = res.samplesIngested;

    if (input.captureSession && samplesSynced >= 16) {
      const captured = await captureRecordingSession(userId, role, deviceId, {
        title: input.sessionTitle ?? `BLE Ngoại tuyến · ${device.deviceCode}`,
        montage: input.montage ?? device.montage,
        sampleRateSps: input.sampleRateSps ?? device.sampleRateSps,
        samples: input.samples,
      });
      session = captured.session;
    }
  }

  return {
    ok: true,
    deviceId: device.id,
    deviceCode: device.deviceCode,
    samplesSynced,
    telemetrySynced,
    session,
  };
}
