import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROTOCOL_CONTRACT = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'protocol_contract.json'), 'utf8'),
);

export const DEVICE_CODE_REGEX = new RegExp(PROTOCOL_CONTRACT.deviceCodeContract.regex);
export const ESP32_FRAME_SIZE = PROTOCOL_CONTRACT.binaryFrame197B.frameSizeBytes; // 197
export const ESP32_HEADER_BYTES = Uint8Array.from(PROTOCOL_CONTRACT.binaryFrame197B.headerBytes); // [0xA5, 0xC2, 0x11, 0xD3]
export const ESP32_TAIL_BYTE = PROTOCOL_CONTRACT.binaryFrame197B.trailerByte; // 0x5A
export const ESP32_SAMPLES_PER_FRAME = PROTOCOL_CONTRACT.binaryFrame197B.samplesPerFrame; // 6
export const ESP32_CHANNELS = PROTOCOL_CONTRACT.binaryFrame197B.channelsPerSample; // 8
export const CHANNEL_LABELS = Object.freeze([...PROTOCOL_CONTRACT.binaryFrame197B.channelLabels]);
export const CMD_DEDUP_RING_SIZE = PROTOCOL_CONTRACT.commandLifecycle.firmwareDedupRingSize; // 8

const NON_IDEMPOTENT_COMMANDS = new Set(
  PROTOCOL_CONTRACT.commandLifecycle.firmwareNonIdempotentCommands,
);

const FIRMWARE_EXACT_COMMANDS = new Set([
  'AI',
  'ai',
  'PWR',
  'pwr',
  'RECOVER',
  'CFG_SAVE',
  'CFG_LOAD',
  'CFG_RESET',
  'WIFI_ON',
  'WIFI_OFF',
  'WIFI_STATUS',
  'BLE_ON',
  'BLE_OFF',
  'BLE_STATUS',
  'BLE_MODE_AUTO',
  'BLE_MODE_REALTIME',
  'BLE_BURST',
  'POWER_SLEEP',
  'POWER_WAKE',
  'POWER_STATUS',
  ...PROTOCOL_CONTRACT.commandLifecycle.firmwareConfirmedCommands.pcBridgeBaseCommands,
]);

const VALID_ADS_RATES = new Set([250, 500, 1000, 2000, 4000]);
const VALID_ADS_GAINS = new Set([1, 2, 4, 6, 8, 12, 24]);

export function normalizeDeviceCode(rawCode) {
  return typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
}

export function isValidDeviceCode(code) {
  return typeof code === 'string' && DEVICE_CODE_REGEX.test(code);
}

/**
 * Seeded deterministic PRNG (Mulberry32).
 * Callable directly as `rng()` returning [0, 1), with `.int()`, `.float()`, `.normal()`.
 */
export function createRng(seed = 1337) {
  let state = (Number(seed) >>> 0) || 1;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.seed = state;
  next.next = next;
  next.float = (min = 0, max = 1) => min + next() * (max - min);
  next.int = (min, max) => Math.floor(next.float(min, max + 1));
  next.normal = (mean = 0, std = 1) => {
    const u1 = Math.max(1e-12, next());
    const u2 = next();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z * std;
  };
  return next;
}

/**
 * Builds a 197-byte ESP32 ADS1299 binary frame:
 * [0xA5, 0xC2, 0x11, 0xD3] + 48 x float32 LE (6 samples x 8 channels in uV) + [0x5A].
 */
export function build197BFrame(samples6x8, opts = {}) {
  const { corruptPrefix = false, corruptTrailer = false, injectNaN = false } = opts;
  if (!Array.isArray(samples6x8) || samples6x8.length !== ESP32_SAMPLES_PER_FRAME) {
    throw new Error(
      `build197BFrame requires exactly ${ESP32_SAMPLES_PER_FRAME} sample rows`,
    );
  }

  const buf = Buffer.allocUnsafe(ESP32_FRAME_SIZE);
  buf[0] = ESP32_HEADER_BYTES[0];
  buf[1] = ESP32_HEADER_BYTES[1];
  buf[2] = ESP32_HEADER_BYTES[2];
  buf[3] = ESP32_HEADER_BYTES[3];

  if (corruptPrefix) {
    if (Array.isArray(corruptPrefix) || Buffer.isBuffer(corruptPrefix)) {
      for (let i = 0; i < Math.min(4, corruptPrefix.length); i++) {
        buf[i] = Number(corruptPrefix[i]) & 0xff;
      }
    } else {
      buf[0] = 0x00;
      buf[1] = 0xff;
    }
  }

  for (let s = 0; s < ESP32_SAMPLES_PER_FRAME; s++) {
    const row = samples6x8[s];
    if (!Array.isArray(row) || row.length !== ESP32_CHANNELS) {
      throw new Error(`Sample row ${s} must contain ${ESP32_CHANNELS} channels`);
    }
    for (let ch = 0; ch < ESP32_CHANNELS; ch++) {
      const val = Number(row[ch]);
      if (!Number.isFinite(val) && !injectNaN && !opts.allowNonFinite) {
        throw new Error(`Non-finite sample at [${s}][${ch}]: ${row[ch]}`);
      }
      buf.writeFloatLE(val, 4 + (s * ESP32_CHANNELS + ch) * 4);
    }
  }

  if (injectNaN) {
    const nanRow = typeof injectNaN === 'object' && Number.isInteger(injectNaN.row) ? injectNaN.row : 0;
    const nanCh = typeof injectNaN === 'object' && Number.isInteger(injectNaN.ch) ? injectNaN.ch : 0;
    if (nanRow >= 0 && nanRow < ESP32_SAMPLES_PER_FRAME && nanCh >= 0 && nanCh < ESP32_CHANNELS) {
      buf.writeFloatLE(Number.NaN, 4 + (nanRow * ESP32_CHANNELS + nanCh) * 4);
    }
  }

  buf[ESP32_FRAME_SIZE - 1] = corruptTrailer ? 0x00 : ESP32_TAIL_BYTE;
  return buf;
}

/**
 * Encodes an RFC 6455 WebSocket frame (client frames masked by default).
 */
export function encodeWsFrame(opcode, payload = Buffer.alloc(0), opts = {}) {
  const { masked = true, fin = true, maskKey = null } = opts;
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = data.length;

  let lenBytes = 0;
  if (len >= 126 && len < 65536) {
    lenBytes = 2;
  } else if (len >= 65536) {
    lenBytes = 8;
  }

  const maskBytes = masked ? 4 : 0;
  const frame = Buffer.allocUnsafe(2 + lenBytes + maskBytes + len);
  frame[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);

  const maskBit = masked ? 0x80 : 0x00;
  let offset = 2;
  if (len < 126) {
    frame[1] = maskBit | len;
  } else if (len < 65536) {
    frame[1] = maskBit | 126;
    frame.writeUInt16BE(len, 2);
    offset = 4;
  } else {
    frame[1] = maskBit | 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
    offset = 10;
  }

  if (masked) {
    const mask = maskKey
      ? Buffer.from(maskKey).subarray(0, 4)
      : randomBytes(4);
    mask.copy(frame, offset);
    offset += 4;
    for (let i = 0; i < len; i++) {
      frame[offset + i] = data[i] ^ mask[i & 3];
    }
  } else {
    data.copy(frame, offset);
  }

  return frame;
}

export function encodeWsCloseFrame(code = 1000, reason = '', opts = {}) {
  const reasonBuf = Buffer.from(String(reason), 'utf8').subarray(0, 123);
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code & 0xffff, 0);
  reasonBuf.copy(payload, 2);
  return encodeWsFrame(0x08, payload, opts);
}

/**
 * Parses zero or more complete RFC 6455 WebSocket frames from `buffer`.
 * Returns `{ frames, remaining }`.
 */
export function parseWsFrames(buffer) {
  let recvBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const frames = [];

  while (recvBuf.length >= 2) {
    const b0 = recvBuf[0];
    const b1 = recvBuf[1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let offset = 2;

    if (payloadLen === 126) {
      if (recvBuf.length < 4) break;
      payloadLen = recvBuf.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (recvBuf.length < 10) break;
      const bigLen = recvBuf.readBigUInt64BE(2);
      payloadLen = Number(bigLen);
      offset = 10;
    }

    const maskBytes = masked ? 4 : 0;
    const totalLen = offset + maskBytes + payloadLen;
    if (recvBuf.length < totalLen) break;

    const payload = Buffer.allocUnsafe(payloadLen);
    if (masked) {
      const mask = recvBuf.subarray(offset, offset + 4);
      const dataStart = offset + 4;
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = recvBuf[dataStart + i] ^ mask[i & 3];
      }
    } else {
      recvBuf.copy(payload, 0, offset, offset + payloadLen);
    }

    const parsed = { fin, opcode, masked, payload };
    if (opcode === 0x08 && payload.length >= 2) {
      parsed.closeCode = payload.readUInt16BE(0);
      parsed.closeReason = payload.subarray(2).toString('utf8');
    }
    frames.push(parsed);
    recvBuf = recvBuf.subarray(totalLen);
  }

  return { frames, remaining: recvBuf };
}

/**
 * Splits a Buffer into chunks according to `chunkSizes` (e.g. `[7, 64, 126]`).
 * Any remaining bytes after the listed sizes are emitted as trailing chunks of the last size (or final slice).
 */
export function fragmentBuffer(buf, chunkSizes) {
  const input = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (input.length === 0) return [];
  if (!Array.isArray(chunkSizes) || chunkSizes.length === 0) {
    return [input];
  }

  const chunks = [];
  let offset = 0;
  let sizeIdx = 0;
  while (offset < input.length) {
    const rawSize = chunkSizes[Math.min(sizeIdx, chunkSizes.length - 1)];
    const size = Math.trunc(Number(rawSize));
    if (!Number.isFinite(size) || size <= 0) {
      throw new Error(`Invalid chunk size in fragmentBuffer: ${rawSize}`);
    }
    const end = Math.min(input.length, offset + size);
    chunks.push(input.subarray(offset, end));
    offset = end;
    if (sizeIdx < chunkSizes.length - 1) {
      sizeIdx += 1;
    }
  }
  return chunks;
}

/**
 * Generates deterministic synthetic telemetry tagged unmistakably as SIMULATOR data.
 * Scenarios: normal | low_battery | lead_off | stroke_alert | high_dar
 */
export function createSimulatedTelemetry({
  deviceCode = 'NL-SIM-01',
  nominalRateSps = 500,
  scenario = 'normal',
  seq = 1,
  rng = createRng(42),
  pga = 24,
  fw = 'V3.0.0-SIM',
} = {}) {
  const normalizedCode = normalizeDeviceCode(deviceCode);
  if (!isValidDeviceCode(normalizedCode)) {
    throw new Error(`Invalid deviceCode for telemetry: ${deviceCode}`);
  }
  const rate = Math.trunc(Number(nominalRateSps));
  if (!Number.isFinite(rate) || rate < 125 || rate > 16000) {
    throw new Error(`nominalRateSps out of [125, 16000] bounds: ${nominalRateSps}`);
  }

  const jitter = rng.float(-0.4, 0.4);
  const actualSps = Number(Math.max(125, Math.min(16000, rate + jitter)).toFixed(1));

  const base = {
    type: 'telemetry',
    fw,
    deviceCode: normalizedCode,
    mode: 'EEG',
    rate_sps: rate,
    pga,
    sps: actualSps,
    sd_rec: false,
    markers: 0,
    usb_only: false,
    vbat_mv: Math.round(rng.float(3880, 4050)),
    bat_pct: Math.round(rng.float(80, 94)),
    loff_p: 0,
    loff_n: 0,
    ai_state: 'NORMAL',
    ai_rf_prob: Number(rng.float(0.04, 0.14).toFixed(4)),
    ai_lr_prob: Number(rng.float(0.03, 0.12).toFixed(4)),
    ai_bsi: Number(rng.float(0.03, 0.08).toFixed(4)),
    ai_dar: Number(rng.float(1.05, 1.35).toFixed(2)),
    ai_usable_ch: 8,
    seq,
    simulated: true,
    source: 'SIMULATOR',
  };

  switch (scenario) {
    case 'normal':
      return base;
    case 'low_battery': {
      const vbat = rng() < 0.5 ? 3300 : 3400;
      return {
        ...base,
        vbat_mv: vbat,
        bat_pct: vbat <= 3300 ? 7 : 12,
      };
    }
    case 'lead_off':
      return {
        ...base,
        loff_p: 0x05,
        loff_n: 0x03,
        ai_usable_ch: 5,
      };
    case 'stroke_alert':
      return {
        ...base,
        ai_state: 'STROKE_ALERT',
        ai_rf_prob: Number(rng.float(0.88, 0.96).toFixed(4)),
        ai_lr_prob: Number(rng.float(0.84, 0.93).toFixed(4)),
        ai_bsi: Number(rng.float(0.31, 0.48).toFixed(4)),
        ai_dar: Number(rng.float(4.1, 5.8).toFixed(2)),
        ai_usable_ch: 8,
      };
    case 'high_dar':
      return {
        ...base,
        ai_state: 'STROKE_ALERT',
        ai_rf_prob: 0.95,
        ai_lr_prob: 0.92,
        ai_bsi: 0.65,
        ai_dar: Number(rng.float(105.0, 145.0).toFixed(2)), // High DAR (>100) flat-alpha diagnostic test case
        ai_usable_ch: 8,
      };
    default:
      throw new Error(`Unsupported telemetry scenario: ${scenario}`);
  }
}

export function generateSyntheticEegSamples(framesCount = 1, {
  nominalRateSps = 500,
  scenario = 'normal',
  rng = createRng(42),
  sampleOffset = 0,
} = {}) {
  const totalRows = framesCount * ESP32_SAMPLES_PER_FRAME;
  const rows = [];
  for (let i = 0; i < totalRows; i++) {
    const t = (sampleOffset + i) / nominalRateSps;
    const row = [];
    for (let ch = 0; ch < ESP32_CHANNELS; ch++) {
      const alpha = 14 * Math.sin(2 * Math.PI * 10.0 * t + ch * 0.4);
      const deltaBoost = scenario === 'stroke_alert' || scenario === 'high_dar'
        ? 45 * Math.sin(2 * Math.PI * 2.2 * t + (ch % 2 === 0 ? 0.0 : 1.1))
        : 6 * Math.sin(2 * Math.PI * 2.2 * t + ch * 0.3);
      const noise = rng.normal(0, 1.8);
      row.push(Number((alpha + deltaBoost + noise).toFixed(3)));
    }
    rows.push(row);
  }
  return rows;
}

function evaluateSimulatedFirmwareCommand(cmdLine) {
  const clean = String(cmdLine || '').trim();
  if (!clean) return { ok: false, detail: 'EMPTY_COMMAND' };

  if (FIRMWARE_EXACT_COMMANDS.has(clean)) {
    if (clean === 'R' || clean === 'r') return { ok: true, detail: 'POST_DONE' };
    if (clean === 'MKR') return { ok: true, detail: 'MKR_TRIGGERED' };
    if (clean === 'REC_START') return { ok: true, detail: 'REC_START' };
    if (clean === 'REC_STOP') return { ok: true, detail: 'REC_STOP' };
    if (clean === 'RECOVER') return { ok: true, detail: 'ADS_RECOVERED' };
    if (clean === 'WIFI_ON') return { ok: true, detail: 'WIFI_ON' };
    return { ok: true, detail: 'OK' };
  }
  if (clean.startsWith('RATE ')) {
    const sps = Number.parseInt(clean.slice(5), 10);
    return VALID_ADS_RATES.has(sps)
      ? { ok: true, detail: 'OK' }
      : { ok: false, detail: 'INVALID_RATE' };
  }
  if (clean.startsWith('GAIN ')) {
    const pga = Number.parseInt(clean.slice(5), 10);
    return VALID_ADS_GAINS.has(pga)
      ? { ok: true, detail: 'OK' }
      : { ok: false, detail: 'INVALID_GAIN' };
  }
  if (
    clean.startsWith('LOFF ') ||
    clean.startsWith('BIAS ') ||
    clean.startsWith('WIFI_SET ')
  ) {
    return { ok: true, detail: 'OK' };
  }
  if (clean.startsWith('CH_MASK ')) {
    const mask = Number.parseInt(clean.slice(8), 16) & 0xff;
    return mask !== 0
      ? { ok: true, detail: 'OK' }
      : { ok: false, detail: 'INVALID_CH_MASK' };
  }

  return { ok: false, detail: 'UNKNOWN_COMMAND' };
}

export class SimulatedDevice {
  #deviceKey;

  constructor(opts = {}) {
    const rawCode = opts.deviceCode ?? 'NL-SIM-01';
    const normalized = normalizeDeviceCode(rawCode);
    if (!isValidDeviceCode(normalized)) {
      throw new Error(`Invalid deviceCode: ${rawCode}`);
    }

    const resolvedKey =
      typeof opts.deviceKey === 'string' && opts.deviceKey.length > 0
        ? opts.deviceKey
        : opts.keyEnv
          ? process.env[opts.keyEnv] ?? ''
          : '';

    this.url = opts.url ?? 'ws://127.0.0.1:4000/ws/hardware';
    this.deviceCode = normalized;
    this.#deviceKey = resolvedKey;
    this.keyEnv = opts.keyEnv ?? null;
    this.nominalRateSps = opts.nominalRateSps ?? 500;
    this.seed = opts.seed ?? 42;
    this.rng = createRng(this.seed);
    this.invalidAuth = Boolean(opts.invalidAuth);
    this.ackMode = opts.ackMode ?? 'ack'; // ack | fail | timeout | duplicate | late | wrong_device
    this.lateAckDelayMs = opts.lateAckDelayMs ?? 1500;
    this.heartbeatIntervalMs = opts.heartbeatIntervalMs ?? 10000;
    this.pauseHeartbeat = Boolean(opts.pauseHeartbeat);
    this.gatewayBootId = opts.gatewayBootId ?? null;
    this.autoPong = opts.autoPong !== false;
    this.origin = opts.origin ?? null;
    this.connectTimeoutMs = opts.connectTimeoutMs ?? 5000;
    this.allowInsecureProd = Boolean(opts.allowInsecureProd);

    this.socket = null;
    this.connected = false;
    this.authenticated = false;
    this.sessionId = null;
    this.sessionSeq = 0;
    this.sampleSeq = 0;
    this.sessionReplaced = false;
    this.autoReconnectSuppressed = false;
    this.lastCloseCode = null;
    this.lastCloseReason = null;
    this.lastError = null;
    this.uptimeStartMs = Date.now();

    this.recvBuf = Buffer.alloc(0);
    this.fragmentedOpcode = null;
    this.fragmentedChunks = [];

    this.cmdDedupRing = [];
    this.commandHistory = [];
    this.reconnectHistory = [];
    this.receivedMessages = [];
    this.pendingTimers = new Set();

    this.stats = {
      connectAttempts: 0,
      authSuccesses: 0,
      authFailures: 0,
      heartbeatsSent: 0,
      telemetrySent: 0,
      binaryFramesSent: 0,
      binaryBytesSent: 0,
      pingsReceived: 0,
      pongsSent: 0,
      commandsReceived: 0,
      acksSent: 0,
      dedupHits: 0,
      sessionReplacedCount: 0,
    };

    this._pendingAuthResolve = null;
    this._pendingAuthReject = null;
    this._onMessageHandlers = new Set();
    this._onCloseHandlers = new Set();
  }

  onMessage(fn) {
    this._onMessageHandlers.add(fn);
    return () => this._onMessageHandlers.delete(fn);
  }

  onClose(fn) {
    this._onCloseHandlers.add(fn);
    return () => this._onCloseHandlers.delete(fn);
  }

  setHeartbeatPaused(paused) {
    this.pauseHeartbeat = Boolean(paused);
  }

  setAckMode(mode) {
    this.ackMode = mode;
  }

  #effectiveKey() {
    if (this.invalidAuth) {
      return `${this.#deviceKey || 'sim-key'}-INVALID-${this.seed}`;
    }
    return this.#deviceKey;
  }

  #clearPendingTimers() {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }

  #findCmdDedup(commandId) {
    if (!commandId) return null;
    return this.cmdDedupRing.find((entry) => entry.commandId === commandId) ?? null;
  }

  #recordCmdDedup(entry) {
    const existingIdx = this.cmdDedupRing.findIndex((e) => e.commandId === entry.commandId);
    if (existingIdx >= 0) {
      this.cmdDedupRing[existingIdx] = entry;
      return;
    }
    if (this.cmdDedupRing.length >= CMD_DEDUP_RING_SIZE) {
      this.cmdDedupRing.shift();
    }
    this.cmdDedupRing.push(entry);
  }

  async connect() {
    const parsedUrl = new URL(this.url);
    if (parsedUrl.protocol !== 'ws:' && parsedUrl.protocol !== 'wss:') {
      throw new Error(`Unsupported WebSocket URL scheme: ${parsedUrl.protocol}`);
    }
    for (const banned of PROTOCOL_CONTRACT.authentication.queryStringBan.bannedParams) {
      if (parsedUrl.searchParams.has(banned)) {
        throw new Error(
          `Protocol violation: query param "${banned}" is banned (${PROTOCOL_CONTRACT.authentication.queryStringBan.serverRejectCode})`,
        );
      }
    }

    const key = this.#effectiveKey();
    if (!key) {
      throw new Error(
        this.keyEnv
          ? `Missing device key in environment variable ${this.keyEnv}`
          : 'Missing device key (pass deviceKey or keyEnv)',
      );
    }

    this.stats.connectAttempts += 1;
    this.authenticated = false;
    this.sessionReplaced = false;
    this.lastError = null;
    this.recvBuf = Buffer.alloc(0);
    this.fragmentedOpcode = null;
    this.fragmentedChunks = [];

    const isTls = parsedUrl.protocol === 'wss:';
    const transport = isTls ? https : http;
    const port = parsedUrl.port ? Number(parsedUrl.port) : isTls ? 443 : 80;
    const wsKey = randomBytes(16).toString('base64');

    const headers = {
      Host: parsedUrl.host,
      Upgrade: 'websocket',
      Connection: 'Upgrade',
      'Sec-WebSocket-Key': wsKey,
      'Sec-WebSocket-Version': '13',
      'x-device-code': this.deviceCode,
      'x-device-key': key,
    };
    if (this.origin) {
      headers.Origin = this.origin;
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        this.lastError = err.message;
        reject(err);
      };

      const timeoutHandle = setTimeout(() => {
        req.destroy();
        fail(new Error(`WebSocket connect/auth timeout after ${this.connectTimeoutMs}ms`));
      }, this.connectTimeoutMs);
      timeoutHandle.unref?.();

      const req = transport.request({
        hostname: parsedUrl.hostname,
        port,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'GET',
        headers,
      });

      req.on('error', (err) => fail(err));

      req.on('response', (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          this.stats.authFailures += 1;
          fail(
            new Error(
              `WebSocket upgrade rejected with HTTP ${res.statusCode}: ${body || res.statusMessage}`,
            ),
          );
        });
      });

      req.on('upgrade', (_res, socket, head) => {
        this.socket = socket;
        this.connected = true;
        this.uptimeStartMs = Date.now();

        this._pendingAuthResolve = (authResult) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutHandle);
          resolve(authResult);
        };
        this._pendingAuthReject = (err) => fail(err);

        socket.on('data', (chunk) => this.#onSocketData(chunk));
        socket.on('close', () => this.#onSocketClose());
        socket.on('error', (err) => {
          this.lastError = err.message;
          if (!settled) fail(err);
        });

        if (head && head.length > 0) {
          this.#onSocketData(head);
        }

        // Send mandatory first-frame JSON auth handshake
        const authPayload = JSON.stringify({
          type: 'auth',
          deviceCode: this.deviceCode,
          deviceKey: key,
        });
        this.#writeRaw(encodeWsFrame(0x01, Buffer.from(authPayload, 'utf8'), { masked: true }));
      });

      req.end();
    });
  }

  #writeRaw(buf) {
    if (!this.socket || this.socket.destroyed || !this.socket.writable) {
      throw new Error(`Device ${this.deviceCode} socket is not writable`);
    }
    this.socket.write(buf);
  }

  async #writeChunks(chunks) {
    for (const chunk of chunks) {
      this.#writeRaw(chunk);
      await new Promise((r) => setImmediate(r));
    }
  }

  #onSocketData(chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    this.recvBuf = this.recvBuf.length === 0 ? buf : Buffer.concat([this.recvBuf, buf]);
    const { frames, remaining } = parseWsFrames(this.recvBuf);
    this.recvBuf = remaining;

    for (const frame of frames) {
      if (frame.opcode >= 0x08) {
        this.#handleCompleteFrame(frame.opcode, frame.payload, frame);
        continue;
      }
      if (frame.opcode === 0x00) {
        if (this.fragmentedOpcode === null) continue;
        this.fragmentedChunks.push(frame.payload);
        if (frame.fin) {
          const full = Buffer.concat(this.fragmentedChunks);
          const op = this.fragmentedOpcode;
          this.fragmentedOpcode = null;
          this.fragmentedChunks = [];
          this.#handleCompleteFrame(op, full, frame);
        }
      } else if (!frame.fin) {
        this.fragmentedOpcode = frame.opcode;
        this.fragmentedChunks = [frame.payload];
      } else {
        this.fragmentedOpcode = null;
        this.fragmentedChunks = [];
        this.#handleCompleteFrame(frame.opcode, frame.payload, frame);
      }
    }
  }

  #handleCompleteFrame(opcode, payload, frameMeta) {
    if (opcode === 0x09) {
      // Ping -> Pong (RFC 6455)
      this.stats.pingsReceived += 1;
      if (this.autoPong && this.socket && !this.socket.destroyed && this.socket.writable) {
        this.#writeRaw(encodeWsFrame(0x0a, payload, { masked: true }));
        this.stats.pongsSent += 1;
      }
      return;
    }

    if (opcode === 0x0a) {
      return;
    }

    if (opcode === 0x08) {
      const code = frameMeta?.closeCode ?? 1000;
      const reason = frameMeta?.closeReason ?? '';
      this.lastCloseCode = code;
      this.lastCloseReason = reason;
      if (code === PROTOCOL_CONTRACT.reconnectAndSessionReplaced.wsCloseCode || reason === 'SESSION_REPLACED') {
        this.#markSessionReplaced('WS_CLOSE_4001', code, reason);
      }
      if (this.socket && !this.socket.destroyed) {
        try {
          this.socket.end();
        } catch {
          // Ignore
        }
      }
      return;
    }

    if (opcode !== 0x01) return;

    const text = payload.toString('utf8').trim();
    if (!text) return;

    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      this.receivedMessages.push({ raw: text, ts: Date.now() });
      return;
    }

    this.receivedMessages.push(msg);
    for (const fn of this._onMessageHandlers) {
      try {
        fn(msg);
      } catch {
        // Isolate user callback errors
      }
    }

    if (msg.type === 'auth_result') {
      if (msg.ok === true) {
        this.authenticated = true;
        this.sessionId = msg.sessionId ?? null;
        this.stats.authSuccesses += 1;
        this._pendingAuthResolve?.({ ok: true, authResult: msg, sessionId: this.sessionId });
        this._pendingAuthResolve = null;
        this._pendingAuthReject = null;
      } else {
        this.authenticated = false;
        this.stats.authFailures += 1;
        this.lastError = msg.error ?? 'AUTH_REJECTED';
        this._pendingAuthReject?.(new Error(`First-frame auth rejected: ${this.lastError}`));
        this._pendingAuthResolve = null;
        this._pendingAuthReject = null;
      }
      return;
    }

    if (msg.type === 'session_replaced') {
      this.#markSessionReplaced('JSON_SESSION_REPLACED', 4001, 'SESSION_REPLACED');
      return;
    }

    if (msg.type === 'cmd' || (typeof msg.command === 'string' && msg.command.length > 0)) {
      this.#handleIncomingCommand(msg);
    }
  }

  #markSessionReplaced(trigger, code, reason) {
    if (this.sessionReplaced) return;
    this.sessionReplaced = true;
    this.autoReconnectSuppressed = true;
    this.stats.sessionReplacedCount += 1;
    this.#clearPendingTimers();
    this.reconnectHistory.push({
      event: 'session_replaced',
      trigger,
      code,
      reason,
      sessionId: this.sessionId,
      sessionSeq: this.sessionSeq,
      ts: Date.now(),
    });
  }

  #handleIncomingCommand(msg) {
    this.stats.commandsReceived += 1;
    const commandId = typeof msg.commandId === 'string' ? msg.commandId.trim() : '';
    const command = typeof msg.command === 'string' ? msg.command.trim() : '';
    const targetDeviceCode = typeof msg.deviceCode === 'string' ? msg.deviceCode.trim() : '';

    if (
      targetDeviceCode &&
      normalizeDeviceCode(targetDeviceCode) !== this.deviceCode &&
      this.ackMode !== 'wrong_device'
    ) {
      this.#sendAckPayload(commandId, command, 'FAILED', 'DEVICE_IDENTITY_MISMATCH');
      return;
    }

    if (this.ackMode === 'timeout') {
      this.commandHistory.push({ commandId, command, action: 'IGNORED_TIMEOUT_MODE', ts: Date.now() });
      return;
    }

    const prior = this.#findCmdDedup(commandId);
    if (prior && (NON_IDEMPOTENT_COMMANDS.has(command) || prior.command === command)) {
      this.stats.dedupHits += 1;
      this.commandHistory.push({ commandId, command, action: 'DEDUP_REPLAY', status: prior.status, ts: Date.now() });
      this.#sendAckPayload(commandId, command, prior.status, prior.detail);
      return;
    }

    let status = 'ACKNOWLEDGED';
    let detail = 'OK';
    let ackDeviceCode = this.deviceCode;

    if (this.ackMode === 'fail') {
      status = 'FAILED';
      detail = 'SIMULATED_COMMAND_FAILURE';
    } else if (this.ackMode === 'wrong_device') {
      ackDeviceCode = 'WRONG-DEV-999';
    } else {
      const evalRes = evaluateSimulatedFirmwareCommand(command);
      status = evalRes.ok ? 'ACKNOWLEDGED' : 'FAILED';
      detail = evalRes.detail;
    }

    if (commandId) {
      this.#recordCmdDedup({ commandId, command, status, detail });
    }
    this.commandHistory.push({ commandId, command, action: this.ackMode, status, detail, ts: Date.now() });

    const emitAck = () => {
      if (!this.connected || !this.socket || this.socket.destroyed) return;
      this.#sendAckPayload(commandId, command, status, detail, ackDeviceCode);
      if (this.ackMode === 'duplicate') {
        this.#sendAckPayload(commandId, command, status, detail, ackDeviceCode);
      }
    };

    if (this.ackMode === 'late') {
      const t = setTimeout(() => {
        this.pendingTimers.delete(t);
        emitAck();
      }, this.lateAckDelayMs);
      t.unref?.();
      this.pendingTimers.add(t);
    } else {
      emitAck();
    }
  }

  #sendAckPayload(commandId, command, status, detail, ackDeviceCode = this.deviceCode) {
    const ack = {
      type: 'ack',
      commandId,
      deviceCode: ackDeviceCode,
      command,
      status,
      detail,
      ts: Date.now() - this.uptimeStartMs,
    };
    this.#writeRaw(encodeWsFrame(0x01, Buffer.from(JSON.stringify(ack), 'utf8'), { masked: true }));
    this.stats.acksSent += 1;
  }

  #onSocketClose() {
    const wasConnected = this.connected;
    this.connected = false;
    this.authenticated = false;
    this.#clearPendingTimers();
    if (this._pendingAuthReject) {
      this._pendingAuthReject(
        new Error(
          `Socket closed before auth_result (code=${this.lastCloseCode}, reason=${this.lastCloseReason})`,
        ),
      );
      this._pendingAuthResolve = null;
      this._pendingAuthReject = null;
    }
    if (wasConnected) {
      for (const fn of this._onCloseHandlers) {
        try {
          fn({
            code: this.lastCloseCode,
            reason: this.lastCloseReason,
            sessionReplaced: this.sessionReplaced,
          });
        } catch {
          // Ignore callback error
        }
      }
    }
  }

  async disconnect({ graceful = true } = {}) {
    this.#clearPendingTimers();
    if (!this.socket || this.socket.destroyed) {
      this.connected = false;
      this.authenticated = false;
      return;
    }

    if (graceful) {
      try {
        if (this.authenticated && this.socket.writable) {
          const notice = JSON.stringify({
            type: 'disconnect',
            deviceCode: this.deviceCode,
          });
          this.#writeRaw(encodeWsFrame(0x01, Buffer.from(notice, 'utf8'), { masked: true }));
        }
        if (this.socket.writable) {
          this.#writeRaw(encodeWsCloseFrame(1000, 'NORMAL_DISCONNECT', { masked: true }));
        }
      } catch {
        // Ignore close write race
      }
      await new Promise((resolve) => {
        const sock = this.socket;
        const done = () => resolve();
        sock.once('close', done);
        sock.end();
        const t = setTimeout(() => {
          sock.destroy();
          done();
        }, 250);
        t.unref?.();
      });
    } else {
      this.socket.destroy();
    }

    this.connected = false;
    this.authenticated = false;
  }

  async reconnect({ force = false } = {}) {
    if (this.sessionReplaced && !force) {
      this.reconnectHistory.push({
        event: 'reconnect_suppressed',
        reason: 'SESSION_REPLACED',
        ts: Date.now(),
      });
      return { reconnected: false, reason: 'SESSION_REPLACED' };
    }

    if (this.connected) {
      await this.disconnect({ graceful: true });
    }

    const res = await this.connect();
    this.reconnectHistory.push({
      event: 'reconnected',
      sessionId: this.sessionId,
      ts: Date.now(),
    });
    return { reconnected: true, ...res };
  }

  sendHeartbeat({ sessionSeq, gatewayBootId } = {}) {
    if (this.pauseHeartbeat) {
      return { sent: false, reason: 'HEARTBEAT_PAUSED' };
    }
    if (!this.connected || !this.authenticated) {
      throw new Error(`Device ${this.deviceCode} is not connected and authenticated`);
    }

    this.sessionSeq = Number.isInteger(sessionSeq) ? sessionSeq : this.sessionSeq + 1;
    const bootId = gatewayBootId ?? this.gatewayBootId;
    const payload = {
      type: 'heartbeat',
      deviceCode: this.deviceCode,
      seq: this.sessionSeq,
      sessionSeq: this.sessionSeq,
      uptimeMs: Date.now() - this.uptimeStartMs,
      ...(bootId ? { gatewayBootId: bootId } : {}),
    };
    this.#writeRaw(encodeWsFrame(0x01, Buffer.from(JSON.stringify(payload), 'utf8'), { masked: true }));
    this.stats.heartbeatsSent += 1;
    return { sent: true, payload };
  }

  sendTelemetry(scenario = 'normal', overrides = {}) {
    if (!this.connected || !this.authenticated) {
      throw new Error(`Device ${this.deviceCode} is not connected and authenticated`);
    }
    this.sessionSeq += 1;
    const telemetry = {
      ...createSimulatedTelemetry({
        deviceCode: this.deviceCode,
        nominalRateSps: this.nominalRateSps,
        scenario,
        seq: this.sessionSeq,
        rng: this.rng,
      }),
      ...overrides,
      simulated: true,
      source: 'SIMULATOR',
    };
    this.#writeRaw(encodeWsFrame(0x01, Buffer.from(JSON.stringify(telemetry), 'utf8'), { masked: true }));
    this.stats.telemetrySent += 1;
    return telemetry;
  }

  async sendBinaryFrame(frameOrSamples, opts = {}) {
    if (!this.connected || !this.authenticated) {
      throw new Error(`Device ${this.deviceCode} is not connected and authenticated`);
    }
    const { splitSizes = null, corruptPrefix = false, injectNaN = false, duplicate = false } = opts;

    let frame;
    if (Buffer.isBuffer(frameOrSamples)) {
      frame = Buffer.from(frameOrSamples);
      if (corruptPrefix) {
        frame[0] = 0x00;
        frame[1] = 0xff;
      }
      if (injectNaN) {
        frame.writeFloatLE(Number.NaN, 4);
      }
    } else {
      frame = build197BFrame(frameOrSamples, { corruptPrefix, injectNaN });
    }

    const sendOnce = async () => {
      const wsFrame = encodeWsFrame(0x02, frame, { masked: true });
      if (Array.isArray(splitSizes) && splitSizes.length > 0) {
        const chunks = fragmentBuffer(wsFrame, splitSizes);
        await this.#writeChunks(chunks);
      } else {
        this.#writeRaw(wsFrame);
      }
      this.stats.binaryFramesSent += 1;
      this.stats.binaryBytesSent += frame.length;
    };

    await sendOnce();
    if (duplicate) {
      await sendOnce();
    }
    return frame;
  }

  async generateAndSendSamples(frameCount = 1, opts = {}) {
    const rows = generateSyntheticEegSamples(frameCount, {
      nominalRateSps: this.nominalRateSps,
      scenario: opts.scenario ?? 'normal',
      rng: this.rng,
      sampleOffset: this.sampleSeq,
    });
    this.sampleSeq += rows.length;
    const sentFrames = [];
    for (let i = 0; i < frameCount; i++) {
      const slice = rows.slice(i * ESP32_SAMPLES_PER_FRAME, (i + 1) * ESP32_SAMPLES_PER_FRAME);
      const frame = await this.sendBinaryFrame(slice, opts);
      sentFrames.push(frame);
    }
    return sentFrames;
  }

  getDiagnostics() {
    return {
      deviceCode: this.deviceCode,
      url: this.url,
      connected: this.connected,
      authenticated: this.authenticated,
      sessionId: this.sessionId,
      sessionSeq: this.sessionSeq,
      sampleSeq: this.sampleSeq,
      gatewayBootId: this.gatewayBootId,
      nominalRateSps: this.nominalRateSps,
      ackMode: this.ackMode,
      pauseHeartbeat: this.pauseHeartbeat,
      sessionReplaced: this.sessionReplaced,
      autoReconnectSuppressed: this.autoReconnectSuppressed,
      lastCloseCode: this.lastCloseCode,
      lastCloseReason: this.lastCloseReason,
      lastError: this.lastError,
      keyConfigured: Boolean(this.#deviceKey),
      keyEnv: this.keyEnv,
      simulated: true,
      source: 'SIMULATOR',
      stats: { ...this.stats },
      cmdDedupIds: this.cmdDedupRing.map((e) => e.commandId),
      commandHistoryCount: this.commandHistory.length,
      reconnectHistory: [...this.reconnectHistory],
    };
  }
}

export class SimulatorFleet {
  constructor() {
    this.devices = new Map();
  }

  addDevice(opts) {
    const dev = opts instanceof SimulatedDevice ? opts : new SimulatedDevice(opts);
    this.devices.set(dev.deviceCode, dev);
    return dev;
  }

  getDevice(deviceCode) {
    return this.devices.get(normalizeDeviceCode(deviceCode));
  }

  async connectAll() {
    const results = [];
    for (const dev of this.devices.values()) {
      results.push({ deviceCode: dev.deviceCode, ...(await dev.connect()) });
    }
    return results;
  }

  async disconnectAll({ graceful = true } = {}) {
    await Promise.all([...this.devices.values()].map((d) => d.disconnect({ graceful })));
  }

  /**
   * Interleaves fragmented binary WS chunks across multiple devices round-robin
   * to test concurrent TCP chunk reassembly isolation on the gateway.
   */
  async sendInterleavedBinaryChunks(entries) {
    const queues = entries.map((entry) => {
      const dev = this.getDevice(entry.deviceCode);
      if (!dev) throw new Error(`Unknown fleet device: ${entry.deviceCode}`);
      const frame = Buffer.isBuffer(entry.frame)
        ? entry.frame
        : build197BFrame(entry.samples6x8);
      const wsFrame = encodeWsFrame(0x02, frame, { masked: true });
      const chunks = fragmentBuffer(wsFrame, entry.splitSizes ?? [13, 64, 128]);
      return { dev, chunks, frameLen: frame.length, idx: 0 };
    });

    let active = true;
    while (active) {
      active = false;
      for (const q of queues) {
        if (q.idx < q.chunks.length) {
          q.dev.socket.write(q.chunks[q.idx]);
          q.idx += 1;
          if (q.idx === q.chunks.length) {
            q.dev.stats.binaryFramesSent += 1;
            q.dev.stats.binaryBytesSent += q.frameLen;
          }
          active = true;
        }
      }
      if (active) {
        await new Promise((r) => setImmediate(r));
      }
    }
  }

  getFleetDiagnostics() {
    return [...this.devices.values()].map((d) => d.getDiagnostics());
  }
}

function parseCliArgs(argv) {
  const args = {
    help: false,
    url: 'ws://127.0.0.1:4000/ws/hardware',
    deviceCode: 'NL-SIM-01',
    keyEnv: 'NEUROLINK_DEVICE_KEY',
    rate: 500,
    scenario: 'normal',
    seed: 42,
    mode: 'dry-run',
    frames: 2,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--url' && next) { args.url = next; i++; }
    else if (arg === '--device-code' && next) { args.deviceCode = next; i++; }
    else if (arg === '--key-env' && next) { args.keyEnv = next; i++; }
    else if (arg === '--rate' && next) { args.rate = Number(next); i++; }
    else if (arg === '--scenario' && next) { args.scenario = next; i++; }
    else if (arg === '--seed' && next) { args.seed = Number(next); i++; }
    else if (arg === '--mode' && next) { args.mode = next; i++; }
    else if (arg === '--frames' && next) { args.frames = Number(next); i++; }
    else if (arg === '--key' || arg === '--device-key') {
      throw new Error('Raw secrets on CLI are forbidden. Pass --key-env <ENV_VAR_NAME> instead.');
    }
  }
  return args;
}

function printHelp() {
  console.log(`NeuroLink Deterministic Hardware Simulator (Phase 5D-DEP-4C)

Usage:
  node tools/dep4c/hardware_simulator.mjs [options]

Options:
  --help                 Show this help message
  --url <ws-url>         WebSocket endpoint (default: ws://127.0.0.1:4000/ws/hardware)
  --device-code <code>   Device code (default: NL-SIM-01)
  --key-env <ENV_VAR>    Environment variable containing device key (default: NEUROLINK_DEVICE_KEY)
  --rate <sps>           Nominal sampling rate in [125..16000] (default: 500)
  --scenario <name>      normal | low_battery | lead_off | stroke_alert | high_dar
  --seed <int>           Deterministic PRNG seed (default: 42)
  --mode <mode>          dry-run | single | stream | heartbeat (default: dry-run)
  --frames <n>           Number of 197B frames to send (default: 2)

Security:
  Never pass raw device keys as CLI arguments. Set the env var named by --key-env.
  All outputs carry simulated: true and source: "SIMULATOR".`);
}

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  if (args.mode === 'dry-run') {
    const rng = createRng(args.seed);
    const telemetry = createSimulatedTelemetry({
      deviceCode: args.deviceCode,
      nominalRateSps: args.rate,
      scenario: args.scenario,
      seq: 1,
      rng,
    });
    const samples = generateSyntheticEegSamples(1, {
      nominalRateSps: args.rate,
      scenario: args.scenario,
      rng,
    });
    const frame = build197BFrame(samples);
    console.log(
      JSON.stringify(
        {
          mode: 'dry-run',
          simulated: true,
          source: 'SIMULATOR',
          frameBytes: frame.length,
          headerHex: [...frame.subarray(0, 4)].map((b) => `0x${b.toString(16).toUpperCase()}`),
          trailerHex: `0x${frame[frame.length - 1].toString(16).toUpperCase()}`,
          telemetry,
        },
        null,
        2,
      ),
    );
    return;
  }

  const device = new SimulatedDevice({
    url: args.url,
    deviceCode: args.deviceCode,
    keyEnv: args.keyEnv,
    nominalRateSps: args.rate,
    seed: args.seed,
  });

  await device.connect();
  try {
    device.sendHeartbeat();
    device.sendTelemetry(args.scenario);
    if (args.mode === 'single' || args.mode === 'stream') {
      await device.generateAndSendSamples(args.frames, { scenario: args.scenario });
    }
    console.log(JSON.stringify(device.getDiagnostics(), null, 2));
  } finally {
    await device.disconnect({ graceful: true });
  }
}

const isCliEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isCliEntry) {
  runCli().catch((err) => {
    console.error(`[hardware_simulator] ${err.message}`);
    process.exitCode = 1;
  });
}
