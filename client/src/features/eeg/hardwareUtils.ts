import type {
  DeviceCommandLifecycleStatus,
  DeviceCommandStatusItem,
  DeviceWaveformEventPayload,
  QeegProvenance,
  SendDeviceCommandResponse,
} from '../../api/types';

export const DEVICE_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;
export const STALE_THRESHOLD_MS = 30_000;
export const COMMAND_POLL_INTERVAL_MS = 1_000;
export const COMMAND_MAX_POLLS = 15;
export const CHANNEL_NAMES = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'] as const;

export function isValidDeviceCode(code: unknown): code is string {
  return typeof code === 'string' && DEVICE_CODE_REGEX.test(code.trim());
}

export function normalizeDeviceCode(code: string): string {
  return code.trim().toUpperCase();
}

export interface ValidatedTelemetry {
  deviceCode?: string;
  vbatMv: number | null;
  batPct: number | null;
  rateSps: number | null;
  actualSps: number | null;
  loffMask: number | null;
  aiDar: number | null;
  aiBsi: number | null;
  aiRfProb: number | null;
  aiLrProb: number | null;
  sdRec: boolean | null;
}

export type TelemetryValidationResult =
  | { valid: true; data: ValidatedTelemetry }
  | { valid: false; errors: string[] };

function isFiniteOptionalNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

/**
 * Strictly validates hardware telemetry payloads before UI rendering.
 * Rejects NaN, Infinity, malformed device codes, and out-of-bounds battery/mask metrics.
 */
export function validateTelemetryPayload(raw: unknown): TelemetryValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Payload telemetry không phải object hợp lệ.'] };
  }

  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  let deviceCode: string | undefined;
  if (obj.deviceCode !== undefined && obj.deviceCode !== null) {
    if (!isValidDeviceCode(obj.deviceCode)) {
      errors.push('Mã thiết bị (deviceCode) không đúng định dạng CM08.');
    } else {
      deviceCode = normalizeDeviceCode(obj.deviceCode);
    }
  }

  const checkBoundedNumber = (
    keys: string[],
    min: number,
    max: number,
    label: string,
  ): number | null => {
    for (const key of keys) {
      if (obj[key] !== undefined && obj[key] !== null) {
        const val = obj[key];
        if (!isFiniteOptionalNumber(val) || val < min || val > max) {
          errors.push(`${label} không hợp lệ (${String(val)}).`);
          return null;
        }
        return val;
      }
    }
    return null;
  };

  const checkFiniteOptional = (keys: string[], label: string): number | null => {
    for (const key of keys) {
      if (obj[key] !== undefined && obj[key] !== null) {
        const val = obj[key];
        if (!isFiniteOptionalNumber(val)) {
          errors.push(`${label} phải là số hữu hạn.`);
          return null;
        }
        return val;
      }
    }
    return null;
  };

  const vbatMv = checkBoundedNumber(['vbatMv', 'lastBatteryMv'], 0, 6000, 'Điện áp pin (mV)');
  const batPct = checkBoundedNumber(['batPct', 'lastBatteryPct'], 0, 100, 'Phần trăm pin');
  const rateSps = checkBoundedNumber(['rateSps', 'sampleRateSps'], 1, 4000, 'Tần số danh định');
  const actualSps = checkBoundedNumber(['actualSps'], 0, 16000, 'Tần số thực tế');
  const loffMask = checkBoundedNumber(['loffMask', 'lastLeadOffMask'], 0, 255, 'Lead-off mask');
  const aiDar = checkBoundedNumber(['aiDar', 'lastAiDar'], 0, 1e12, 'DAR');
  const aiBsi = checkFiniteOptional(['aiBsi', 'lastAiBsi'], 'BSI');
  const aiRfProb = checkBoundedNumber(['aiRfProb', 'lastAiRfProb'], 0, 1, 'RF Prob');
  const aiLrProb = checkBoundedNumber(['aiLrProb'], 0, 1, 'LR Prob');

  let sdRec: boolean | null = null;
  const rawSd = obj.sdRec ?? obj.sdRecording;
  if (rawSd !== undefined && rawSd !== null) {
    if (typeof rawSd !== 'boolean') {
      errors.push('Trạng thái thẻ nhớ SD phải là boolean.');
    } else {
      sdRec = rawSd;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      deviceCode,
      vbatMv,
      batPct,
      rateSps,
      actualSps,
      loffMask: loffMask !== null ? Math.trunc(loffMask) : null,
      aiDar,
      aiBsi,
      aiRfProb,
      aiLrProb,
      sdRec,
    },
  };
}

/** Returns true if telemetry `lastSeenAt` is missing, invalid, or older than `thresholdMs` (default 30s). */
export function isTelemetryStale(
  lastSeenAt: string | null | undefined,
  nowMs: number = Date.now(),
  thresholdMs: number = STALE_THRESHOLD_MS,
): boolean {
  if (!lastSeenAt) return true;
  const parsedMs = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsedMs)) return true;
  return nowMs - parsedMs > thresholdMs;
}

export function formatRelativeLastSeen(
  lastSeenAt: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!lastSeenAt) return 'Chưa từng kết nối';
  const parsedMs = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsedMs)) return 'Không rõ thời gian';
  const diffSec = Math.max(0, Math.floor((nowMs - parsedMs) / 1000));
  if (diffSec < 5) return 'Vừa xong';
  if (diffSec < 60) return `${diffSec} giây trước`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  return `${Math.floor(diffHour / 24)} ngày trước`;
}

/**
 * Strictly matches an incoming waveform SSE frame to the currently selected device.
 * Untargeted frames (missing both `deviceId` and `deviceCode`) are always rejected.
 */
export function doesWaveformEventMatchDevice(
  payload: DeviceWaveformEventPayload | null | undefined,
  selectedDevice: { id?: string | null; deviceCode?: string | null } | null | undefined,
): boolean {
  if (!payload || !selectedDevice) return false;

  const hasPayloadId = typeof payload.deviceId === 'string' && payload.deviceId.trim().length > 0;
  const hasPayloadCode = typeof payload.deviceCode === 'string' && payload.deviceCode.trim().length > 0;

  // Reject untagged waveform events
  if (!hasPayloadId && !hasPayloadCode) return false;

  if (hasPayloadId) {
    if (!selectedDevice.id || payload.deviceId!.trim() !== selectedDevice.id) {
      return false;
    }
  }

  if (hasPayloadCode) {
    if (
      !selectedDevice.deviceCode ||
      normalizeDeviceCode(payload.deviceCode!) !== normalizeDeviceCode(selectedDevice.deviceCode)
    ) {
      return false;
    }
  }

  return true;
}

export interface QeegProvenanceBadgeMeta {
  provenance: QeegProvenance;
  label: string;
  badgeClass: string;
  isDegraded: boolean;
  isFallback: boolean;
  engineSource: string | null;
  featureSchemaVersion: string | null;
}

export function resolveQeegProvenanceMeta(input: {
  provenance?: unknown;
  engineSource?: unknown;
  degraded?: unknown;
  featureSchemaVersion?: unknown;
} | null | undefined): QeegProvenanceBadgeMeta {
  const rawProv =
    typeof input?.provenance === 'string' ? input.provenance.trim().toUpperCase() : '';
  const engineSource =
    typeof input?.engineSource === 'string' && input.engineSource.trim()
      ? input.engineSource.trim()
      : null;
  const featureSchemaVersion =
    typeof input?.featureSchemaVersion === 'string' && input.featureSchemaVersion.trim()
      ? input.featureSchemaVersion.trim()
      : null;
  const degradedFlag = input?.degraded === true;

  if (rawProv === 'ERROR') {
    return {
      provenance: 'ERROR',
      label: 'Lỗi phân tích',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      isDegraded: true,
      isFallback: false,
      engineSource,
      featureSchemaVersion,
    };
  }

  if (rawProv === 'TS_DSP_FALLBACK' || engineSource === 'ts_dsp_fallback') {
    return {
      provenance: 'TS_DSP_FALLBACK',
      label: 'Dự phòng TS DSP (Suy giảm)',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      isDegraded: true,
      isFallback: true,
      engineSource,
      featureSchemaVersion,
    };
  }

  if (rawProv === 'DEGRADED' || degradedFlag) {
    return {
      provenance: 'DEGRADED',
      label: 'Suy giảm',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      isDegraded: true,
      isFallback: false,
      engineSource,
      featureSchemaVersion,
    };
  }

  if (rawProv === 'PYTHON_QEEG' || engineSource === 'python_qeeg_service') {
    return {
      provenance: 'PYTHON_QEEG',
      label: 'Python qEEG',
      badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
      isDegraded: false,
      isFallback: false,
      engineSource,
      featureSchemaVersion,
    };
  }

  return {
    provenance: 'UNKNOWN',
    label: 'Chưa rõ nguồn',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    isDegraded: false,
    isFallback: false,
    engineSource,
    featureSchemaVersion,
  };
}

export const COMMAND_ERROR_MESSAGES: Record<string, string> = {
  DEVICE_DISCONNECTED: 'Thiết bị đã mất kết nối WebSocket khi đang chờ thực thi lệnh.',
  DEVICE_OFFLINE: 'Thiết bị đang ngoại tuyến, không thể thực thi lệnh điều khiển.',
  COMMAND_LOST_AFTER_RESTART:
    'Trạng thái lệnh đã bị mất sau khi máy chủ khởi động lại. Vui lòng kiểm tra thiết bị và gửi lại nếu cần.',
  UNKNOWN_OR_LOST_AFTER_RESTART:
    'Lệnh không tồn tại hoặc đã bị mất do máy chủ/cổng kết nối khởi động lại.',
  TIMEOUT: 'Thiết bị không phản hồi xác nhận (ACK) trong thời gian quy định.',
  DISPATCH_FAILED: 'Không thể chuyển lệnh tới thiết bị qua WebSocket hoặc cổng trung gian.',
  DEVICE_IDENTITY_MISMATCH: 'Mã định danh thiết bị phản hồi ACK không khớp với lệnh đã gửi.',
  DEVICE_NACK: 'Thiết bị đã từ chối thực thi lệnh (NACK).',
  UNKNOWN_COMMAND_ID: 'Không tìm thấy mã lệnh trên máy chủ.',
};

export function mapCommandErrorCodeToMessage(
  errorCode?: string | null,
  detail?: string | null,
): string {
  const normalized = typeof errorCode === 'string' ? errorCode.trim().toUpperCase() : '';
  if (normalized && COMMAND_ERROR_MESSAGES[normalized]) {
    return COMMAND_ERROR_MESSAGES[normalized];
  }
  if (detail && detail.trim()) {
    return detail.trim();
  }
  return 'Lệnh điều khiển không thể hoàn tất.';
}

export interface DeviceCommandState {
  commandId: string | null;
  deviceId: string;
  deviceCode: string;
  command: string;
  status: DeviceCommandLifecycleStatus;
  errorCode: string | null;
  message: string;
  updatedAt: number;
}

export function isTerminalCommandStatus(status: DeviceCommandLifecycleStatus): boolean {
  return status === 'ACKNOWLEDGED' || status === 'FAILED' || status === 'TIMEOUT';
}

export function isCommandInFlightState(state: DeviceCommandState | null | undefined): boolean {
  if (!state) return false;
  return state.status === 'PENDING' || state.status === 'SENT';
}

/**
 * Only flip `sdRecording` after explicit `ACKNOWLEDGED` confirmation — never optimistically on send!
 */
export function resolveConfirmedSdRecording(
  currentSdRecording: boolean,
  commandState: Pick<DeviceCommandState, 'command' | 'status'> | null | undefined,
): boolean {
  if (!commandState || commandState.status !== 'ACKNOWLEDGED') {
    return currentSdRecording;
  }
  const cmd = commandState.command.trim().toUpperCase();
  if (cmd === 'REC_START') return true;
  if (cmd === 'REC_STOP') return false;
  return currentSdRecording;
}

export function applyCommandDispatchResponse(
  deviceId: string,
  deviceCode: string,
  res: SendDeviceCommandResponse,
  nowMs: number = Date.now(),
): DeviceCommandState {
  if (!res.dispatched || res.status === 'FAILED') {
    return {
      commandId: res.commandId ?? null,
      deviceId,
      deviceCode,
      command: res.command,
      status: 'FAILED',
      errorCode: res.via === 'OFFLINE' ? 'DEVICE_OFFLINE' : 'DISPATCH_FAILED',
      message: mapCommandErrorCodeToMessage(res.via === 'OFFLINE' ? 'DEVICE_OFFLINE' : 'DISPATCH_FAILED'),
      updatedAt: nowMs,
    };
  }

  return {
    commandId: res.commandId,
    deviceId,
    deviceCode,
    command: res.command,
    status: res.status,
    errorCode: null,
    message:
      res.status === 'ACKNOWLEDGED'
        ? `Thiết bị đã xác nhận thực thi lệnh ${res.command}.`
        : `Đã gửi lệnh ${res.command}, đang chờ thiết bị xác nhận (ACK)...`,
    updatedAt: nowMs,
  };
}

export function applyCommandStatusUpdate(
  prev: DeviceCommandState | null | undefined,
  incoming: Partial<DeviceCommandStatusItem> & { commandId?: string; deviceId?: string; status?: DeviceCommandLifecycleStatus },
  nowMs: number = Date.now(),
): DeviceCommandState | null {
  const status = incoming.status;
  if (!status) return prev ?? null;

  const deviceId = incoming.deviceId ?? prev?.deviceId ?? '';
  const commandId = incoming.commandId ?? prev?.commandId ?? null;
  if (prev?.commandId && commandId && prev.commandId !== commandId) {
    return prev;
  }

  const command = incoming.command ?? prev?.command ?? '';
  const deviceCode = incoming.deviceCode ?? prev?.deviceCode ?? '';
  const errorCode = incoming.errorCode ?? null;

  let message = '';
  if (status === 'ACKNOWLEDGED') {
    message = `Thiết bị đã xác nhận lệnh ${command}.`;
  } else if (status === 'TIMEOUT') {
    message = mapCommandErrorCodeToMessage(errorCode ?? 'TIMEOUT', incoming.detail);
  } else if (status === 'FAILED') {
    message = mapCommandErrorCodeToMessage(errorCode ?? 'DISPATCH_FAILED', incoming.detail);
  } else if (status === 'SENT') {
    message = `Đã chuyển lệnh ${command}, đang chờ thiết bị ACK...`;
  } else {
    message = `Đang chuẩn bị gửi lệnh ${command}...`;
  }

  return {
    commandId,
    deviceId,
    deviceCode,
    command,
    status,
    errorCode,
    message,
    updatedAt: nowMs,
  };
}

export interface PollCommandOptions {
  deviceId: string;
  deviceCode: string;
  command: string;
  commandId: string;
  fetchStatus: (deviceId: string, commandId: string) => Promise<{ command: DeviceCommandStatusItem }>;
  onUpdate: (next: DeviceCommandState) => void;
  intervalMs?: number;
  maxPolls?: number;
  signal?: AbortSignal;
  wait?: (ms: number) => Promise<void>;
}

/**
 * Bounded polling fallback when SSE `device:command` has not delivered a terminal state yet.
 * Handles 404 / COMMAND_LOST_AFTER_RESTART cleanly and enforces maxPolls timeout.
 */
export async function pollCommandStatusUntilSettled(
  options: PollCommandOptions,
): Promise<DeviceCommandState> {
  const intervalMs = options.intervalMs ?? COMMAND_POLL_INTERVAL_MS;
  const maxPolls = options.maxPolls ?? COMMAND_MAX_POLLS;
  const wait =
    options.wait ??
    ((ms: number) => new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms)));

  let current: DeviceCommandState = {
    commandId: options.commandId,
    deviceId: options.deviceId,
    deviceCode: options.deviceCode,
    command: options.command,
    status: 'SENT',
    errorCode: null,
    message: `Đang chờ thiết bị xác nhận lệnh ${options.command}...`,
    updatedAt: Date.now(),
  };

  for (let poll = 0; poll < maxPolls; poll++) {
    if (options.signal?.aborted) {
      return current;
    }

    await wait(intervalMs);

    if (options.signal?.aborted) {
      return current;
    }

    try {
      const res = await options.fetchStatus(options.deviceId, options.commandId);
      if (options.signal?.aborted) return current;

      const updated = applyCommandStatusUpdate(current, res.command);
      if (updated) {
        current = updated;
        options.onUpdate(current);
        if (isTerminalCommandStatus(current.status)) {
          return current;
        }
      }
    } catch (err) {
      if (options.signal?.aborted) return current;
      const errObj = err as { status?: number; code?: string; message?: string };
      if (
        errObj?.code === 'COMMAND_LOST_AFTER_RESTART' ||
        errObj?.code === 'UNKNOWN_OR_LOST_AFTER_RESTART' ||
        errObj?.status === 404
      ) {
        const lostCode =
          errObj.code === 'UNKNOWN_OR_LOST_AFTER_RESTART'
            ? 'UNKNOWN_OR_LOST_AFTER_RESTART'
            : 'COMMAND_LOST_AFTER_RESTART';
        current = {
          commandId: options.commandId,
          deviceId: options.deviceId,
          deviceCode: options.deviceCode,
          command: options.command,
          status: 'FAILED',
          errorCode: lostCode,
          message: mapCommandErrorCodeToMessage(lostCode, errObj.message),
          updatedAt: Date.now(),
        };
        options.onUpdate(current);
        return current;
      }
    }
  }

  current = {
    commandId: options.commandId,
    deviceId: options.deviceId,
    deviceCode: options.deviceCode,
    command: options.command,
    status: 'TIMEOUT',
    errorCode: 'TIMEOUT',
    message: mapCommandErrorCodeToMessage('TIMEOUT'),
    updatedAt: Date.now(),
  };
  options.onUpdate(current);
  return current;
}

export const MAX_DISPLAY_AI_DAR = 99.9;

/**
 * Formats AI DAR (Delta/Alpha Ratio) safely for UI display.
 * Handles null/undefined/non-finite values and clamps extreme flat-alpha spikes.
 */
export function formatAiDar(
  value: number | null | undefined,
  maxDisplay: number = MAX_DISPLAY_AI_DAR,
): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return '—';
  }
  if (value > maxDisplay) {
    return `>${maxDisplay.toFixed(1)}`;
  }
  return value.toFixed(2);
}

export function buildWifiSetCli(params: {
  wifiSetCommand?: string | null;
  deviceCode?: string | null;
  wsPath?: string | null;
}): string {
  const cleanWsPathRaw = params.wsPath && params.wsPath.trim() ? params.wsPath.trim() : '/ws/hardware';
  const cleanWsPath = cleanWsPathRaw.split('?')[0] || '/ws/hardware';
  const cleanCode = params.deviceCode && params.deviceCode.trim()
    ? params.deviceCode.trim()
    : '<DEVICE_CODE>';

  if (params.wifiSetCommand && params.wifiSetCommand.trim()) {
    const trimmed = params.wifiSetCommand.trim();
    if (trimmed.includes('?deviceCode=') && !trimmed.includes(`|${cleanWsPath}|`)) {
      return `WIFI_SET <SSID>|<PASS>|<GATEWAY_HOST>|<GATEWAY_PORT>|${cleanWsPath}|${cleanCode}|<DEVICE_KEY_PLACEHOLDER>`;
    }
    return trimmed;
  }

  return `WIFI_SET <SSID>|<PASS>|<GATEWAY_HOST>|<GATEWAY_PORT>|${cleanWsPath}|${cleanCode}|<DEVICE_KEY_PLACEHOLDER>`;
}

export function formatProvisioningCliPreview(params: {
  wifiSetCommand?: string | null;
  deviceCode?: string | null;
  wsPath?: string | null;
}): string {
  return buildWifiSetCli(params);
}
