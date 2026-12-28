import { createHash, timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type { Request as ExpressRequest } from 'express';
import type { DeviceStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { sha256 } from '../../lib/crypto.js';
import { env } from '../../config/env.js';
import { isAllowedOrigin } from '../../middleware/csrf.js';
import { realtimeBus } from '../realtime/realtime.bus.js';
import {
  commandTracker,
  getDeviceProtocolConfig,
  isValidDeviceCode,
  normalizeDeviceCode,
  packetDiagnosticsTracker,
  SessionEpochGuard,
} from './device-protocol.js';
import {
  emitDeviceStatus,
  ingestSamples,
  ingestTelemetry,
  onCommandAckAccepted,
} from './devices.service.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_PAYLOAD_BYTES = 256 * 1024;
const MAX_RING_BUFFER_SAMPLES = 2000;
const WS_PONG_HEARTBEAT_SSE_DEBOUNCE_MS = 1_000;

const ESP32_FRAME_SIZE = 197;
const MAX_BINARY_REMAINDER_BYTES = 3940;
const ESP32_HEADER_0 = 0xa5;
const ESP32_HEADER_1 = 0xc2;
const ESP32_HEADER_2 = 0x11;
const ESP32_HEADER_3 = 0xd3;
const ESP32_TAIL = 0x5a;
const ESP32_SAMPLES_PER_FRAME = 6;
const ESP32_CHANNELS = 8;

interface LiveWsClient {
  socket: Duplex;
  deviceId: string;
  deviceCode: string;
  ownerId: string;
  apiKeyHash: string;
  ipAddress: string | null;
  sessionId: string;
  sessionSeq: number;
  status: DeviceStatus;
  connectedAt: number;
  lastSeenAt: number;
  lastDbTouchAt: number;
  lastPongSseAt: number;
  pingTimer: ReturnType<typeof setInterval> | null;
  rxRemainder: Buffer;
  closed: boolean;
}

export interface ActiveWsSessionInfo {
  sessionId: string;
  deviceId: string;
  deviceCode: string;
  ipAddress: string | null;
  connectedAt: number;
  lastSeenAt: number;
}

// Per-device in-memory ring buffer storing the latest 2,000 (8-channel uV) samples
const sampleRingBuffers = new Map<string, number[][]>();

// Active RFC 6455 WebSocket sessions keyed by normalized deviceCode (single active session per device)
const activeSessionsByCode = new Map<string, LiveWsClient>();
const sessionEpochGuard = new SessionEpochGuard();
const attachedServers = new WeakSet<http.Server>();
let ttlSweepTimer: ReturnType<typeof setInterval> | null = null;

export function appendBufferedSamples(deviceCode: string, samples: number[][]): number {
  const key = normalizeDeviceCode(deviceCode);
  let buf = sampleRingBuffers.get(key);
  if (!buf) {
    buf = [];
    sampleRingBuffers.set(key, buf);
  }

  for (const row of samples) {
    buf.push(row);
  }

  if (buf.length > MAX_RING_BUFFER_SAMPLES) {
    buf.splice(0, buf.length - MAX_RING_BUFFER_SAMPLES);
  }
  return buf.length;
}

export function getBufferedSamples(deviceCode: string): number[][] {
  const key = normalizeDeviceCode(deviceCode);
  const buf = sampleRingBuffers.get(key);
  return buf ? [...buf] : [];
}

export function clearBufferedSamples(deviceCode: string): void {
  sampleRingBuffers.delete(normalizeDeviceCode(deviceCode));
}

export function syncWsClientStatus(deviceCode: string, status: DeviceStatus): void {
  const client = activeSessionsByCode.get(normalizeDeviceCode(deviceCode));
  if (
    client &&
    !client.closed &&
    sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)
  ) {
    client.status = status;
  }
}

export function getLiveConnectedDeviceCodes(): string[] {
  const codes: string[] = [];
  for (const [code, client] of activeSessionsByCode.entries()) {
    if (
      !client.closed &&
      !client.socket.destroyed &&
      sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)
    ) {
      codes.push(code);
    }
  }
  return codes;
}

export function isDeviceWsConnected(deviceCode: string): boolean {
  const client = activeSessionsByCode.get(normalizeDeviceCode(deviceCode));
  return Boolean(
    client &&
      !client.closed &&
      !client.socket.destroyed &&
      sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId),
  );
}

export function getActiveWsSession(deviceCode: string): ActiveWsSessionInfo | null {
  const client = activeSessionsByCode.get(normalizeDeviceCode(deviceCode));
  if (
    !client ||
    client.closed ||
    client.socket.destroyed ||
    !sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)
  ) {
    return null;
  }
  return {
    sessionId: client.sessionId,
    deviceId: client.deviceId,
    deviceCode: client.deviceCode,
    ipAddress: client.ipAddress,
    connectedAt: client.connectedAt,
    lastSeenAt: client.lastSeenAt,
  };
}

function encodeWsServerFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let headerLen = 2;
  if (len >= 126 && len < 65536) {
    headerLen = 4;
  } else if (len >= 65536) {
    headerLen = 10;
  }

  const frame = Buffer.allocUnsafe(headerLen + len);
  frame[0] = 0x80 | (opcode & 0x0f);

  if (len < 126) {
    frame[1] = len;
  } else if (len < 65536) {
    frame[1] = 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
  }

  payload.copy(frame, headerLen);
  return frame;
}

function encodeWsCloseFrame(code: number, reason: string): Buffer {
  const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 123);
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  return encodeWsServerFrame(0x08, payload);
}

function sendJsonFrame(socket: Duplex, payload: unknown): boolean {
  if (socket.destroyed || !socket.writable) return false;
  try {
    socket.write(encodeWsServerFrame(0x01, Buffer.from(JSON.stringify(payload), 'utf8')));
    return true;
  } catch {
    return false;
  }
}

function clearClientTimers(client: LiveWsClient): void {
  if (client.pingTimer) {
    clearInterval(client.pingTimer);
    client.pingTimer = null;
  }
}

function closeClientSocket(client: LiveWsClient, code: number, reason: string): void {
  try {
    if (client.socket.writable && !client.socket.destroyed) {
      client.socket.write(encodeWsCloseFrame(code, reason));
    }
    client.socket.end();
  } catch {
    // Ignore close race
  }
}

export function sendCommandToWsDevice(deviceCode: string, command: string): boolean {
  const key = normalizeDeviceCode(deviceCode);
  const client = activeSessionsByCode.get(key);
  if (
    !client ||
    client.closed ||
    !sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)
  ) {
    return false;
  }
  if (client.socket.destroyed || !client.socket.writable) {
    unregisterClient(client);
    return false;
  }
  try {
    const frame = encodeWsServerFrame(0x01, Buffer.from(command, 'utf8'));
    client.socket.write(frame);
    return true;
  } catch {
    unregisterClient(client);
    return false;
  }
}

export function sendStructuredCommandToWsDevice(
  deviceId: string,
  envelope: Record<string, unknown>,
): boolean {
  let target: LiveWsClient | undefined = activeSessionsByCode.get(normalizeDeviceCode(deviceId));
  if (!target) {
    for (const client of activeSessionsByCode.values()) {
      if (client.deviceId === deviceId) {
        target = client;
        break;
      }
    }
  }

  if (
    !target ||
    target.closed ||
    !sessionEpochGuard.isCurrent(target.deviceCode, target.sessionId)
  ) {
    return false;
  }

  if (target.socket.destroyed || !target.socket.writable) {
    unregisterClient(target);
    return false;
  }

  try {
    const frame = encodeWsServerFrame(0x01, Buffer.from(JSON.stringify(envelope), 'utf8'));
    target.socket.write(frame);
    return true;
  } catch {
    unregisterClient(target);
    return false;
  }
}

export function stopWsHeartbeatSweeper(): void {
  if (ttlSweepTimer) {
    clearInterval(ttlSweepTimer);
    ttlSweepTimer = null;
  }
}

export async function runWsTtlSweep(now = Date.now()): Promise<string[]> {
  commandTracker.sweepTimeouts(now);

  const { offlineTtlMs } = getDeviceProtocolConfig();
  const expiredDeviceCodes: string[] = [];

  for (const [key, client] of [...activeSessionsByCode.entries()]) {
    if (now - client.lastSeenAt <= offlineTtlMs) {
      continue;
    }

    if (!sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)) {
      continue;
    }

    client.closed = true;
    client.rxRemainder = Buffer.alloc(0);
    clearClientTimers(client);
    commandTracker.failBySession(client.sessionId, 'DEVICE_OFFLINE', now);
    packetDiagnosticsTracker.recordLifecycleEvent(
      client.deviceCode,
      'HEARTBEAT_TIMEOUT',
      'HEARTBEAT_TIMEOUT',
      client.sessionSeq,
      null,
      now,
    );

    if (sessionEpochGuard.clearIfCurrent(client.deviceCode, client.sessionId)) {
      activeSessionsByCode.delete(key);
    }

    closeClientSocket(client, 4000, 'HEARTBEAT_TIMEOUT');
    expiredDeviceCodes.push(client.deviceCode);

    const previousStatus = client.status;
    client.status = 'OFFLINE';
    const lastSeenIso = new Date(client.lastSeenAt).toISOString();
    const updatedIso = new Date(now).toISOString();

    await prisma.hardwareDevice
      .updateMany({
        where: { id: client.deviceId },
        data: { status: 'OFFLINE', connectionSource: 'NONE' },
      })
      .catch(() => undefined);

    realtimeBus.emitToUser(client.ownerId, 'device:heartbeat', {
      deviceId: client.deviceId,
      deviceCode: client.deviceCode,
      sessionId: client.sessionId,
      sessionSeq: client.sessionSeq,
      lastSeenAt: lastSeenIso,
      connectionSource: 'WS_DIRECT',
      status: 'OFFLINE',
    });

    emitDeviceStatus({
      ownerId: client.ownerId,
      deviceId: client.deviceId,
      deviceCode: client.deviceCode,
      status: 'OFFLINE',
      previousStatus,
      connectionSource: 'NONE',
      lastSeenAt: lastSeenIso,
      sessionId: client.sessionId,
      sessionSeq: client.sessionSeq,
      gatewayBootId: null,
      reason: 'HEARTBEAT_TIMEOUT',
      updatedAt: updatedIso,
    });
  }

  return expiredDeviceCodes;
}

export function closeAllHardwareWsConnections(): void {
  stopWsHeartbeatSweeper();
  const closeFrame = encodeWsServerFrame(0x08, Buffer.alloc(0));
  for (const client of activeSessionsByCode.values()) {
    client.closed = true;
    client.rxRemainder = Buffer.alloc(0);
    clearClientTimers(client);
    commandTracker.failBySession(client.sessionId, 'DEVICE_DISCONNECTED');
    try {
      if (client.socket.writable && !client.socket.destroyed) {
        client.socket.write(closeFrame);
      }
      client.socket.end();
    } catch {
      // Ignore close race
    }
  }
  activeSessionsByCode.clear();
  sessionEpochGuard.clearAll();
}

export interface Esp32BinaryDecodeResult {
  samples: number[][];
  nextRemainder: Buffer;
  skippedBytes: number;
  nonFiniteFrames: number;
}

/**
 * Decodes 197-byte ESP32 ADS1299 binary frames across WebSocket message boundaries,
 * resynchronizing byte-by-byte on corrupt prefixes and rejecting any frame containing NaN/Infinity.
 */
export function decodeEsp32BinaryStream(
  remainder: Buffer,
  payload: Buffer,
): Esp32BinaryDecodeResult {
  const buf = remainder.length > 0 ? Buffer.concat([remainder, payload]) : payload;
  const samples: number[][] = [];
  let offset = 0;
  let skippedBytes = 0;
  let nonFiniteFrames = 0;

  while (offset < buf.length) {
    if (buf[offset] !== ESP32_HEADER_0) {
      offset += 1;
      skippedBytes += 1;
      continue;
    }

    const avail = buf.length - offset;
    if (avail < ESP32_FRAME_SIZE) {
      if (avail >= 2 && buf[offset + 1] !== ESP32_HEADER_1) {
        offset += 1;
        skippedBytes += 1;
        continue;
      }
      if (avail >= 3 && buf[offset + 2] !== ESP32_HEADER_2) {
        offset += 1;
        skippedBytes += 1;
        continue;
      }
      if (avail >= 4 && buf[offset + 3] !== ESP32_HEADER_3) {
        offset += 1;
        skippedBytes += 1;
        continue;
      }
      break;
    }

    if (
      buf[offset + 1] === ESP32_HEADER_1 &&
      buf[offset + 2] === ESP32_HEADER_2 &&
      buf[offset + 3] === ESP32_HEADER_3 &&
      buf[offset + ESP32_FRAME_SIZE - 1] === ESP32_TAIL
    ) {
      const floatBase = offset + 4;
      const frameRows: number[][] = [];
      let hasNonFinite = false;

      for (let s = 0; s < ESP32_SAMPLES_PER_FRAME; s++) {
        const row: number[] = [];
        for (let ch = 0; ch < ESP32_CHANNELS; ch++) {
          const val = buf.readFloatLE(floatBase + (s * ESP32_CHANNELS + ch) * 4);
          if (!Number.isFinite(val)) {
            hasNonFinite = true;
            break;
          }
          row.push(Math.round(val * 1000) / 1000);
        }
        if (hasNonFinite) break;
        frameRows.push(row);
      }

      if (hasNonFinite) {
        nonFiniteFrames += 1;
      } else {
        for (const row of frameRows) {
          samples.push(row);
        }
      }
      offset += ESP32_FRAME_SIZE;
    } else {
      offset += 1;
      skippedBytes += 1;
    }
  }

  let nextRemainder = offset < buf.length ? Buffer.from(buf.subarray(offset)) : Buffer.alloc(0);
  if (nextRemainder.length > MAX_BINARY_REMAINDER_BYTES) {
    const excess = nextRemainder.length - MAX_BINARY_REMAINDER_BYTES;
    skippedBytes += excess;
    nextRemainder = Buffer.from(nextRemainder.subarray(excess));
  }

  return {
    samples,
    nextRemainder,
    skippedBytes,
    nonFiniteFrames,
  };
}

/**
 * Decodes one or more 197-byte ESP32 ADS1299 binary frames:
 * [0xA5, 0xC2, 0x11, 0xD3] + 48 x float32 LE (6 samples x 8 ch in uV) + [0x5A].
 * Rejects any frame containing NaN or Infinity samples.
 */
export function decodeEsp32BinaryFrames(payload: Buffer): number[][] {
  return decodeEsp32BinaryStream(Buffer.alloc(0), payload).samples;
}

export type WsOriginEvaluation =
  | { allowed: true }
  | {
      allowed: false;
      status: 403;
      reason: 'Forbidden';
      code: 'WS_ORIGIN_FORBIDDEN' | 'WS_ORIGIN_REQUIRED';
    };

export type WsApiKeyExtraction =
  | { ok: true; apiKey: string | null }
  | {
      ok: false;
      status: 401;
      reason: 'Unauthorized';
      code: 'QUERY_KEY_AUTH_DISABLED';
    };

function getSingleHeader(req: http.IncomingMessage, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

function toOriginCheckRequest(req: http.IncomingMessage): ExpressRequest {
  return {
    get(headerName: string) {
      return getSingleHeader(req, headerName);
    },
  } as unknown as ExpressRequest;
}

function hasDeviceAuthHeader(req: http.IncomingMessage): boolean {
  const deviceKey = req.headers['x-device-key'];
  if (typeof deviceKey === 'string' && deviceKey.trim().length > 0) {
    return true;
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+\S+/i.test(auth.trim())) {
    return true;
  }
  return false;
}

export function evaluateWsUpgradeOrigin(req: http.IncomingMessage): WsOriginEvaluation {
  const rawOrigin = req.headers.origin;
  if (rawOrigin !== undefined) {
    if (typeof rawOrigin !== 'string') {
      return {
        allowed: false,
        status: 403,
        reason: 'Forbidden',
        code: 'WS_ORIGIN_FORBIDDEN',
      };
    }
    const origin = rawOrigin.trim();
    if (!origin || !isAllowedOrigin(origin, toOriginCheckRequest(req))) {
      return {
        allowed: false,
        status: 403,
        reason: 'Forbidden',
        code: 'WS_ORIGIN_FORBIDDEN',
      };
    }
    return { allowed: true };
  }

  const requireOrigin = (process.env.WS_REQUIRE_ORIGIN ?? '').trim().toLowerCase() === 'true';
  const hasCookieOrFetchSite =
    req.headers.cookie !== undefined || req.headers['sec-fetch-site'] !== undefined;
  const prodUnauthenticated = env.NODE_ENV === 'production' && !hasDeviceAuthHeader(req);

  if (requireOrigin || hasCookieOrFetchSite || prodUnauthenticated) {
    return {
      allowed: false,
      status: 403,
      reason: 'Forbidden',
      code: 'WS_ORIGIN_REQUIRED',
    };
  }

  return { allowed: true };
}

export function extractWsDeviceApiKey(
  req: http.IncomingMessage,
  parsedUrl: URL,
): WsApiKeyExtraction {
  for (const paramName of parsedUrl.searchParams.keys()) {
    const lower = paramName.toLowerCase();
    if (lower === 'key' || lower === 'apikey' || lower === 'token') {
      return {
        ok: false,
        status: 401,
        reason: 'Unauthorized',
        code: 'QUERY_KEY_AUTH_DISABLED',
      };
    }
  }

  const rawDeviceKey = req.headers['x-device-key'];
  if (typeof rawDeviceKey === 'string' && rawDeviceKey.trim()) {
    return { ok: true, apiKey: rawDeviceKey.trim() };
  }

  const rawAuth = req.headers.authorization;
  if (typeof rawAuth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(rawAuth.trim());
    if (match?.[1]?.trim()) {
      return { ok: true, apiKey: match[1].trim() };
    }
  }

  return { ok: true, apiKey: null };
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function rejectHttpUpgrade(
  socket: Duplex,
  statusCode: number,
  reason: string,
  errorCode?: string,
): void {
  try {
    if (errorCode) {
      const body = JSON.stringify({ error: errorCode });
      socket.write(
        `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`,
      );
    } else {
      socket.write(
        `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
    }
  } catch {
    // Ignore write error on closed socket
  }
  socket.destroy();
}

async function resolveUpgradeDevice(req: http.IncomingMessage, parsedUrl: URL) {
  const queryCode = parsedUrl.searchParams.get('deviceCode')?.trim() ?? '';
  const headerCode = getSingleHeader(req, 'x-device-code')?.trim() ?? '';
  const candidateCode = headerCode || queryCode;

  const keyExtraction = extractWsDeviceApiKey(req, parsedUrl);
  if (!keyExtraction.ok) {
    if (candidateCode && isValidDeviceCode(candidateCode)) {
      packetDiagnosticsTracker.recordLifecycleEvent(candidateCode, 'AUTH_FAILED', keyExtraction.code);
    }
    return {
      error: {
        status: keyExtraction.status,
        reason: keyExtraction.reason,
        code: keyExtraction.code,
      },
    };
  }

  if (queryCode && headerCode && normalizeDeviceCode(queryCode) !== normalizeDeviceCode(headerCode)) {
    return {
      error: {
        status: 400,
        reason: 'Bad Request',
        code: 'INVALID_DEVICE_CODE',
      },
    };
  }

  const deviceCode = candidateCode;
  if (!deviceCode || !isValidDeviceCode(deviceCode)) {
    return {
      error: {
        status: 400,
        reason: 'Bad Request',
        code: 'INVALID_DEVICE_CODE',
      },
    };
  }

  const apiKey = keyExtraction.apiKey;
  if (!apiKey) {
    packetDiagnosticsTracker.recordLifecycleEvent(deviceCode, 'AUTH_FAILED', 'MISSING_DEVICE_KEY');
    return {
      error: {
        status: 401,
        reason: 'Unauthorized',
        code: 'MISSING_DEVICE_KEY',
      },
    };
  }

  const normalizedCode = normalizeDeviceCode(deviceCode);
  const device =
    (await prisma.hardwareDevice.findUnique({ where: { deviceCode: normalizedCode } })) ??
    (normalizedCode !== deviceCode
      ? await prisma.hardwareDevice.findUnique({ where: { deviceCode } })
      : null);

  if (!device) {
    packetDiagnosticsTracker.recordLifecycleEvent(deviceCode, 'AUTH_FAILED', 'DEVICE_AUTH_FAILED');
    return {
      error: {
        status: 401,
        reason: 'Unauthorized',
        code: 'DEVICE_AUTH_FAILED',
      },
    };
  }

  if (!device.apiKeyHash) {
    packetDiagnosticsTracker.recordLifecycleEvent(device.deviceCode, 'AUTH_FAILED', 'DEVICE_KEY_REVOKED');
    return {
      error: {
        status: 401,
        reason: 'Unauthorized',
        code: 'DEVICE_KEY_REVOKED',
      },
    };
  }

  const providedHash = sha256(apiKey);
  if (!timingSafeHexEqual(providedHash, device.apiKeyHash)) {
    const otherDevice = await prisma.hardwareDevice
      .findFirst({ where: { apiKeyHash: providedHash }, select: { id: true } })
      .catch(() => null);
    const auditTag =
      otherDevice && otherDevice.id !== device.id
        ? 'DEVICE_IDENTITY_MISMATCH'
        : 'DEVICE_AUTH_FAILED';
    console.warn(`[hardware-ws] auth rejected tag=${auditTag} deviceCode=${device.deviceCode}`);
    packetDiagnosticsTracker.recordLifecycleEvent(device.deviceCode, 'AUTH_FAILED', auditTag);

    return {
      error: {
        status: 401,
        reason: 'Unauthorized',
        code: 'DEVICE_AUTH_FAILED',
      },
    };
  }

  return { device };
}

function registerClient(client: LiveWsClient): void {
  const key = normalizeDeviceCode(client.deviceCode);
  const previous = activeSessionsByCode.get(key);

  sessionEpochGuard.register(client.deviceCode, client.sessionId);
  activeSessionsByCode.set(key, client);

  if (previous && previous.sessionId !== client.sessionId) {
    previous.closed = true;
    previous.rxRemainder = Buffer.alloc(0);
    clearClientTimers(previous);
    commandTracker.failBySession(previous.sessionId, 'SESSION_REPLACED');
    packetDiagnosticsTracker.recordLifecycleEvent(
      previous.deviceCode,
      'SESSION_REPLACED',
      'SESSION_REPLACED',
      previous.sessionSeq,
    );
    closeClientSocket(previous, 4001, 'SESSION_REPLACED');
  }
}

function unregisterClient(client: LiveWsClient): void {
  clearClientTimers(client);
  client.rxRemainder = Buffer.alloc(0);
  client.closed = true;

  if (!sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)) {
    return;
  }

  const key = normalizeDeviceCode(client.deviceCode);
  sessionEpochGuard.clearIfCurrent(client.deviceCode, client.sessionId);
  activeSessionsByCode.delete(key);

  commandTracker.failBySession(client.sessionId, 'DEVICE_DISCONNECTED');
  packetDiagnosticsTracker.recordLifecycleEvent(
    client.deviceCode,
    'DISCONNECT',
    'WS_DISCONNECTED',
    client.sessionSeq,
  );

  const previousStatus = client.status;
  client.status = 'OFFLINE';
  const lastSeenIso = new Date(client.lastSeenAt).toISOString();
  const updatedIso = new Date().toISOString();

  // Even when status === 'ALERT', mark device OFFLINE while preserving unacked DeviceAlert rows.
  prisma.hardwareDevice
    .updateMany({
      where: { id: client.deviceId },
      data: { status: 'OFFLINE', connectionSource: 'NONE' },
    })
    .catch(() => undefined);

  realtimeBus.emitToUser(client.ownerId, 'device:heartbeat', {
    deviceId: client.deviceId,
    deviceCode: client.deviceCode,
    sessionId: client.sessionId,
    sessionSeq: client.sessionSeq,
    lastSeenAt: lastSeenIso,
    connectionSource: 'WS_DIRECT',
    status: 'OFFLINE',
  });

  emitDeviceStatus({
    ownerId: client.ownerId,
    deviceId: client.deviceId,
    deviceCode: client.deviceCode,
    status: 'OFFLINE',
    previousStatus,
    connectionSource: 'NONE',
    lastSeenAt: lastSeenIso,
    sessionId: client.sessionId,
    sessionSeq: client.sessionSeq,
    gatewayBootId: null,
    reason: 'WS_DISCONNECTED',
    updatedAt: updatedIso,
  });
}

function touchSessionActivity(client: LiveWsClient, now = Date.now()): void {
  if (client.closed || !sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)) {
    return;
  }
  client.lastSeenAt = now;

  const { heartbeatIntervalMs } = getDeviceProtocolConfig();
  if (now - client.lastDbTouchAt >= Math.min(10_000, heartbeatIntervalMs)) {
    client.lastDbTouchAt = now;
    prisma.hardwareDevice
      .update({
        where: { id: client.deviceId },
        data: { lastSeenAt: new Date(now) },
      })
      .catch(() => undefined);
  }
}

function startClientPingTimer(client: LiveWsClient): void {
  clearClientTimers(client);
  const { heartbeatIntervalMs } = getDeviceProtocolConfig();
  const timer = setInterval(() => {
    if (
      client.closed ||
      !sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId) ||
      client.socket.destroyed ||
      !client.socket.writable
    ) {
      clearClientTimers(client);
      return;
    }
    try {
      client.socket.write(encodeWsServerFrame(0x09, Buffer.from(String(Date.now()), 'utf8')));
    } catch {
      unregisterClient(client);
    }
  }, heartbeatIntervalMs);
  timer.unref?.();
  client.pingTimer = timer;
}

function ensureTtlSweeperRunning(): void {
  if (ttlSweepTimer) return;
  const { ttlSweepIntervalMs } = getDeviceProtocolConfig();
  ttlSweepTimer = setInterval(() => {
    void runWsTtlSweep();
  }, ttlSweepIntervalMs);
  ttlSweepTimer.unref?.();
}

export function attachHardwareWebSocketServer(httpServer: http.Server): void {
  ensureTtlSweeperRunning();
  if (attachedServers.has(httpServer)) return;
  attachedServers.add(httpServer);

  httpServer.on('upgrade', (req, socket, head) => {
    void handleUpgrade(req, socket, head);
  });

  httpServer.on('close', () => {
    stopWsHeartbeatSweeper();
  });
}

export async function handleUpgrade(
  req: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
): Promise<void> {
  const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
  if (!parsedUrl.pathname.startsWith('/ws/hardware')) {
    return;
  }

  const upgradeHeader = String(req.headers.upgrade ?? '').toLowerCase();
  const wsKey =
    typeof req.headers['sec-websocket-key'] === 'string'
      ? req.headers['sec-websocket-key'].trim()
      : '';
  if (upgradeHeader !== 'websocket' || !wsKey) {
    rejectHttpUpgrade(socket, 400, 'Bad Request');
    return;
  }

  const originEval = evaluateWsUpgradeOrigin(req);
  if (!originEval.allowed) {
    rejectHttpUpgrade(socket, originEval.status, originEval.reason, originEval.code);
    return;
  }

  const keyExtraction = extractWsDeviceApiKey(req, parsedUrl);
  if (!keyExtraction.ok) {
    rejectHttpUpgrade(socket, keyExtraction.status, keyExtraction.reason, keyExtraction.code);
    return;
  }

  let resolved: Awaited<ReturnType<typeof resolveUpgradeDevice>>;
  try {
    resolved = await resolveUpgradeDevice(req, parsedUrl);
  } catch (err) {
    console.error('[hardware-ws] device resolution failed', err);
    rejectHttpUpgrade(socket, 500, 'Internal Server Error');
    return;
  }

  if ('error' in resolved && resolved.error) {
    const errorCode = 'code' in resolved.error ? resolved.error.code : undefined;
    rejectHttpUpgrade(socket, resolved.error.status, resolved.error.reason, errorCode);
    return;
  }

  const device = resolved.device;
  const remoteAddress =
    typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim() ?? null
      : req.socket.remoteAddress ?? null;

  const previousStatus = device.status;
  const nextStatus: DeviceStatus = previousStatus === 'ALERT' ? 'ALERT' : 'ONLINE';
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const client: LiveWsClient = {
    socket,
    deviceId: device.id,
    deviceCode: device.deviceCode,
    ownerId: device.ownerId,
    apiKeyHash: device.apiKeyHash,
    ipAddress: remoteAddress,
    sessionId: sessionEpochGuard.nextSessionId(),
    sessionSeq: 0,
    status: nextStatus,
    connectedAt: now,
    lastSeenAt: now,
    lastDbTouchAt: now,
    lastPongSseAt: 0,
    pingTimer: null,
    rxRemainder: Buffer.alloc(0),
    closed: false,
  };

  registerClient(client);
  packetDiagnosticsTracker.recordLifecycleEvent(
    client.deviceCode,
    'CONNECT',
    'WS_CONNECTED',
    client.sessionSeq,
    null,
    now,
  );
  startClientPingTimer(client);

  await prisma.hardwareDevice
    .update({
      where: { id: device.id },
      data: {
        status: nextStatus,
        connectionSource: 'WS_DIRECT',
        ipAddress: remoteAddress,
        lastSeenAt: new Date(now),
      },
    })
    .catch(() => undefined);

  const accept = createHash('sha1').update(`${wsKey}${WS_GUID}`).digest('base64');
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n'),
  );

  realtimeBus.emitToUser(client.ownerId, 'device:heartbeat', {
    deviceId: client.deviceId,
    deviceCode: client.deviceCode,
    sessionId: client.sessionId,
    sessionSeq: client.sessionSeq,
    lastSeenAt: nowIso,
    connectionSource: 'WS_DIRECT',
    status: client.status,
  });

  emitDeviceStatus({
    ownerId: client.ownerId,
    deviceId: client.deviceId,
    deviceCode: client.deviceCode,
    status: client.status,
    previousStatus,
    connectionSource: 'WS_DIRECT',
    lastSeenAt: nowIso,
    sessionId: client.sessionId,
    sessionSeq: client.sessionSeq,
    gatewayBootId: null,
    reason: 'WS_CONNECTED',
    updatedAt: nowIso,
  });

  let recvBuf: Buffer = Buffer.alloc(0);
  let fragmentedOpcode: number | null = null;
  let fragmentedChunks: Buffer[] = [];

  const cleanup = () => {
    if (client.closed) return;
    unregisterClient(client);
  };

  const handleCompleteMessage = (opcode: number, payload: Buffer) => {
    if (opcode === 0x08) {
      // Close
      try {
        if (socket.writable && !socket.destroyed) {
          socket.write(encodeWsServerFrame(0x08, Buffer.alloc(0)));
        }
        socket.end();
      } catch {
        // Ignore
      }
      cleanup();
      return;
    }

    if (opcode === 0x09) {
      // Ping -> Pong
      touchSessionActivity(client);
      try {
        if (socket.writable && !socket.destroyed) {
          socket.write(encodeWsServerFrame(0x0a, payload));
        }
      } catch {
        // Ignore
      }
      return;
    }

    if (opcode === 0x0a) {
      // Pong
      const now = Date.now();
      touchSessionActivity(client, now);
      if (
        !client.closed &&
        sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId) &&
        now - client.lastPongSseAt >= WS_PONG_HEARTBEAT_SSE_DEBOUNCE_MS
      ) {
        client.lastPongSseAt = now;
        realtimeBus.emitToUser(client.ownerId, 'device:heartbeat', {
          deviceId: client.deviceId,
          deviceCode: client.deviceCode,
          sessionId: client.sessionId,
          sessionSeq: client.sessionSeq,
          lastSeenAt: new Date(client.lastSeenAt).toISOString(),
          connectionSource: 'WS_DIRECT',
          status: client.status,
        });
      }
      return;
    }

    if (opcode === 0x02) {
      // Binary 197-byte ADS1299 frame(s) with cross-WS-frame resync buffer
      const decoded = decodeEsp32BinaryStream(client.rxRemainder, payload);
      client.rxRemainder = decoded.nextRemainder;

      if (decoded.skippedBytes > 0) {
        packetDiagnosticsTracker.recordResync(client.deviceCode, decoded.skippedBytes);
      }
      for (let i = 0; i < decoded.nonFiniteFrames; i++) {
        packetDiagnosticsTracker.recordValidationFailure(client.deviceCode, 'NON_FINITE_FLOAT32', {
          nonFinite: true,
        });
      }

      if (decoded.samples.length > 0) {
        touchSessionActivity(client);
        void ingestSamples({
          deviceId: client.deviceId,
          deviceCode: client.deviceCode,
          samples: decoded.samples,
          source: 'WS_DIRECT',
          ipAddress: client.ipAddress ?? undefined,
        }).catch((err) => {
          console.error('[hardware-ws] ingestSamples failed', err);
        });
      }
      return;
    }

    if (opcode === 0x01) {
      const text = payload.toString('utf8').trim();
      if (!text.startsWith('{')) return;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') return;

        if (parsed.type === 'auth') {
          const frameCode = typeof parsed.deviceCode === 'string' ? parsed.deviceCode.trim() : '';
          if (
            !frameCode ||
            !isValidDeviceCode(frameCode) ||
            normalizeDeviceCode(frameCode) !== normalizeDeviceCode(client.deviceCode)
          ) {
            packetDiagnosticsTracker.recordLifecycleEvent(
              client.deviceCode,
              'AUTH_FAILED',
              'DEVICE_IDENTITY_MISMATCH',
              client.sessionSeq,
            );
            sendJsonFrame(socket, {
              type: 'auth_result',
              ok: false,
              error: 'DEVICE_IDENTITY_MISMATCH',
            });
            closeClientSocket(client, 4003, 'DEVICE_IDENTITY_MISMATCH');
            cleanup();
            return;
          }

          const frameKey =
            typeof parsed.apiKey === 'string'
              ? parsed.apiKey.trim()
              : typeof parsed.deviceKey === 'string'
                ? parsed.deviceKey.trim()
                : '';

          if (frameKey && !timingSafeHexEqual(sha256(frameKey), client.apiKeyHash)) {
            packetDiagnosticsTracker.recordLifecycleEvent(
              client.deviceCode,
              'AUTH_FAILED',
              'DEVICE_AUTH_FAILED',
              client.sessionSeq,
            );
            sendJsonFrame(socket, {
              type: 'auth_result',
              ok: false,
              error: 'DEVICE_AUTH_FAILED',
            });
            closeClientSocket(client, 4003, 'DEVICE_AUTH_FAILED');
            cleanup();
            return;
          }

          touchSessionActivity(client);
          sendJsonFrame(socket, {
            type: 'auth_result',
            ok: true,
            deviceCode: client.deviceCode,
            sessionId: client.sessionId,
          });
          return;
        }

        if (parsed.type === 'heartbeat') {
          const frameCode = typeof parsed.deviceCode === 'string' ? parsed.deviceCode.trim() : '';
          if (
            !frameCode ||
            !isValidDeviceCode(frameCode) ||
            normalizeDeviceCode(frameCode) !== normalizeDeviceCode(client.deviceCode)
          ) {
            sendJsonFrame(socket, {
              type: 'heartbeat_ack',
              ok: false,
              error: 'DEVICE_IDENTITY_MISMATCH',
            });
            return;
          }

          const now = Date.now();
          const seq = typeof parsed.seq === 'number' && Number.isFinite(parsed.seq) ? parsed.seq : null;
          if (seq !== null) {
            client.sessionSeq = seq;
          }
          touchSessionActivity(client, now);
          if (!client.closed && sessionEpochGuard.isCurrent(client.deviceCode, client.sessionId)) {
            realtimeBus.emitToUser(client.ownerId, 'device:heartbeat', {
              deviceId: client.deviceId,
              deviceCode: client.deviceCode,
              sessionId: client.sessionId,
              sessionSeq: seq ?? client.sessionSeq,
              lastSeenAt: new Date(client.lastSeenAt).toISOString(),
              connectionSource: 'WS_DIRECT',
              status: client.status,
              seq,
            });
          }
          sendJsonFrame(socket, {
            type: 'heartbeat_ack',
            ok: true,
            deviceCode: client.deviceCode,
            seq,
            serverTimeMs: Date.now(),
          });
          return;
        }

        if (parsed.type === 'ack') {
          const frameCode = typeof parsed.deviceCode === 'string' ? parsed.deviceCode.trim() : '';
          const commandId = typeof parsed.commandId === 'string' ? parsed.commandId.trim() : '';

          if (
            !frameCode ||
            !isValidDeviceCode(frameCode) ||
            normalizeDeviceCode(frameCode) !== normalizeDeviceCode(client.deviceCode)
          ) {
            sendJsonFrame(socket, {
              type: 'ack_result',
              ok: false,
              commandId: commandId || null,
              reason: 'DEVICE_IDENTITY_MISMATCH',
            });
            return;
          }

          const rawStatus =
            typeof parsed.status === 'string' ? parsed.status.trim().toUpperCase() : '';
          const ackStatus =
            rawStatus === 'FAILED' ||
            rawStatus === 'ERROR' ||
            rawStatus === 'NACK' ||
            parsed.ok === false
              ? 'FAILED'
              : 'ACKNOWLEDGED';

          const ackResult = commandTracker.applyAck({
            commandId,
            deviceCode: frameCode,
            status: ackStatus,
            command: typeof parsed.command === 'string' ? parsed.command : undefined,
            detail: typeof parsed.detail === 'string' ? parsed.detail : undefined,
          });

          touchSessionActivity(client);

          if (ackResult.accepted) {
            void onCommandAckAccepted(ackResult.record).catch((err) => {
              console.error('[hardware-ws] onCommandAckAccepted failed', err);
            });
          }

          sendJsonFrame(socket, {
            type: 'ack_result',
            ok: ackResult.accepted,
            commandId: commandId || null,
            reason: ackResult.reason,
          });
          return;
        }

        if (
          parsed.type === 'telemetry' ||
          'vbat_mv' in parsed ||
          'vbatMv' in parsed ||
          'ai_state' in parsed ||
          'aiState' in parsed ||
          'rate_sps' in parsed ||
          'rateSps' in parsed
        ) {
          if (
            typeof parsed.deviceCode === 'string' &&
            parsed.deviceCode.trim() &&
            (!isValidDeviceCode(parsed.deviceCode.trim()) ||
              normalizeDeviceCode(parsed.deviceCode) !== normalizeDeviceCode(client.deviceCode))
          ) {
            return;
          }
          touchSessionActivity(client);
          void ingestTelemetry({
            deviceId: client.deviceId,
            deviceCode: client.deviceCode,
            telemetry: parsed,
            source: 'WS_DIRECT',
            ipAddress: client.ipAddress ?? undefined,
          }).catch((err) => {
            console.error('[hardware-ws] ingestTelemetry failed', err);
          });
        }
      } catch {
        // Ignore non-JSON text frames
      }
    }
  };

  const processBuffer = () => {
    while (recvBuf.length >= 2) {
      const b0 = recvBuf[0]!;
      const b1 = recvBuf[1]!;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (recvBuf.length < 4) return;
        payloadLen = recvBuf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (recvBuf.length < 10) return;
        const lenBig = recvBuf.readBigUInt64BE(2);
        if (lenBig > BigInt(MAX_WS_PAYLOAD_BYTES)) {
          socket.destroy();
          cleanup();
          return;
        }
        payloadLen = Number(lenBig);
        offset = 10;
      }

      if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
        socket.destroy();
        cleanup();
        return;
      }

      const maskBytes = masked ? 4 : 0;
      const totalFrameLen = offset + maskBytes + payloadLen;
      if (recvBuf.length < totalFrameLen) return;

      const payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        const m0 = recvBuf[offset]!;
        const m1 = recvBuf[offset + 1]!;
        const m2 = recvBuf[offset + 2]!;
        const m3 = recvBuf[offset + 3]!;
        const mask = [m0, m1, m2, m3];
        const dataStart = offset + 4;
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = recvBuf[dataStart + i]! ^ mask[i & 3]!;
        }
      } else {
        recvBuf.copy(payload, 0, offset, offset + payloadLen);
      }

      recvBuf = recvBuf.subarray(totalFrameLen);

      // Control frames (0x08..0x0A) cannot be fragmented per RFC 6455
      if (opcode >= 0x08) {
        handleCompleteMessage(opcode, payload);
        if (client.closed) return;
        continue;
      }

      if (opcode === 0x00) {
        // Continuation frame
        if (fragmentedOpcode === null) continue;
        fragmentedChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragmentedChunks);
          const op = fragmentedOpcode;
          fragmentedOpcode = null;
          fragmentedChunks = [];
          handleCompleteMessage(op, full);
        }
      } else if (!fin) {
        fragmentedOpcode = opcode;
        fragmentedChunks = [payload];
      } else {
        fragmentedOpcode = null;
        fragmentedChunks = [];
        handleCompleteMessage(opcode, payload);
      }
    }
  };

  socket.on('data', (chunk: Buffer) => {
    recvBuf = recvBuf.length === 0 ? chunk : Buffer.concat([recvBuf, chunk]);
    processBuffer();
  });

  socket.on('close', cleanup);
  socket.on('end', cleanup);
  socket.on('error', cleanup);

  if (head && head.length > 0) {
    recvBuf = Buffer.from(head);
    processBuffer();
  }
}
