import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  build197BFrame,
  CHANNEL_LABELS,
  ESP32_CHANNELS,
  ESP32_SAMPLES_PER_FRAME,
  PROTOCOL_CONTRACT,
  SimulatedDevice,
} from './hardware_simulator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

export const REPO_FIXTURES = Object.freeze({
  'ads1299_500hz_sample.csv': {
    relativePath: 'qeeg_service/sample_data/ads1299_500hz_sample.csv',
    expectedRateHz: 500,
    format: '8ch',
  },
  'live_2ksps_short.csv': {
    relativePath: 'hardware/docs/live_2ksps_short.csv',
    expectedRateHz: 2000,
    format: '8ch+2meta',
  },
  'live_capture_test.csv': {
    relativePath: 'hardware/docs/live_capture_test.csv',
    expectedRateHz: 500,
    format: '8ch+2meta',
  },
});

const VALID_QEEG_PROVENANCES = new Set(PROTOCOL_CONTRACT.qeegProvenance.values);
const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const HEADER_CHANNEL_RE = /^(?:CH[1-8](?:_uV)?|F3|F4|C3|C4|O1|O2|T3|T4)$/i;

export function computeDecimationFactor(nominalRateHz) {
  const r = Number(nominalRateHz);
  if (!Number.isFinite(r) || r < 125 || r > 16000) {
    throw new Error(`Invalid sampling rate outside [125, 16000] Hz: ${nominalRateHz}`);
  }
  return r > 500 ? Math.floor(r / 500) : 1;
}

function parseStrictFiniteNumber(raw, rowIdx, colName) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || !STRICT_NUMBER_RE.test(trimmed)) {
    throw new Error(`Malformed numeric cell at row ${rowIdx + 1}, column ${colName}: "${trimmed}"`);
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    throw new Error(`Non-finite numeric cell at row ${rowIdx + 1}, column ${colName}: "${trimmed}"`);
  }
  return num;
}

function classifyHeader(headerCells) {
  if (headerCells.length === ESP32_CHANNELS) {
    const allChannelsValid = headerCells.every((col) => HEADER_CHANNEL_RE.test(col));
    if (!allChannelsValid) {
      throw new Error(
        `Malformed 8-channel CSV header: [${headerCells.join(', ')}]`,
      );
    }
    return {
      hasMeta: false,
      channelStartIdx: 0,
      rawChannelHeaders: [...headerCells],
    };
  }

  if (headerCells.length === ESP32_CHANNELS + 2) {
    const [meta0, meta1, ...chCols] = headerCells;
    const validMeta0 = meta0.toLowerCase() === 'timestamp_s';
    const validMeta1 = meta1.toLowerCase() === 'sample_idx';
    const validCh = chCols.every((col) => HEADER_CHANNEL_RE.test(col));
    if (!validMeta0 || !validMeta1 || !validCh) {
      throw new Error(
        `Malformed 10-column EEG CSV header (expected timestamp_s,sample_idx,CH1..CH8): [${headerCells.join(', ')}]`,
      );
    }
    return {
      hasMeta: true,
      channelStartIdx: 2,
      rawChannelHeaders: [...chCols],
    };
  }

  throw new Error(
    `Unsupported CSV column count (${headerCells.length}); expected 8 EEG channels or timestamp_s,sample_idx + 8 channels`,
  );
}

function inferSampleRateFromTimestamps(timestampsSec) {
  if (!Array.isArray(timestampsSec) || timestampsSec.length < 2) {
    return null;
  }
  const deltas = [];
  for (let i = 1; i < timestampsSec.length; i++) {
    const dt = timestampsSec[i] - timestampsSec[i - 1];
    if (dt > 0 && Number.isFinite(dt)) {
      deltas.push(dt);
    }
  }
  if (deltas.length === 0) return null;
  deltas.sort((a, b) => a - b);
  const medianDt = deltas[Math.floor(deltas.length / 2)];
  return Math.round(1 / medianDt);
}

/**
 * Strictly parses and validates an 8-channel EEG CSV (8ch or timestamp_s,sample_idx + 8ch).
 * Always tags explicit replay/simulation provenance and clinicalInterpretation: null.
 */
export function parseAndValidateEegCsv(csvText, opts = {}) {
  const { expectedRateHz, minRows = 32, fixtureName = 'inline_csv' } = opts;

  if (typeof csvText !== 'string' || csvText.trim().length === 0) {
    throw new Error('CSV input is empty');
  }

  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV must contain a header row and at least one data row');
  }

  const headerCells = lines[0].split(',').map((cell) => cell.trim());
  const headerInfo = classifyHeader(headerCells);
  const expectedCols = headerCells.length;

  const rows = [];
  const timestampsSec = headerInfo.hasMeta ? [] : null;
  const sampleIndices = headerInfo.hasMeta ? [] : null;
  let prevTimestamp = -Infinity;
  let prevSampleIdx = -Infinity;

  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',');
    if (cells.length !== expectedCols) {
      throw new Error(
        `Row ${i + 1} column count mismatch: expected ${expectedCols}, got ${cells.length}`,
      );
    }

    if (headerInfo.hasMeta) {
      const ts = parseStrictFiniteNumber(cells[0], i, 'timestamp_s');
      const idx = parseStrictFiniteNumber(cells[1], i, 'sample_idx');
      if (ts < prevTimestamp) {
        throw new Error(`Non-monotonic timestamp_s at row ${i + 1}: ${ts} < ${prevTimestamp}`);
      }
      if (!Number.isInteger(idx) || idx < prevSampleIdx) {
        throw new Error(`Invalid sample_idx at row ${i + 1}: ${idx}`);
      }
      prevTimestamp = ts;
      prevSampleIdx = idx;
      timestampsSec.push(ts);
      sampleIndices.push(idx);
    }

    const chValues = [];
    for (let ch = 0; ch < ESP32_CHANNELS; ch++) {
      const colName = headerInfo.rawChannelHeaders[ch];
      chValues.push(parseStrictFiniteNumber(cells[headerInfo.channelStartIdx + ch], i, colName));
    }
    rows.push(chValues);
  }

  if (rows.length < minRows) {
    throw new Error(`Insufficient EEG rows (${rows.length}); minimum required is ${minRows}`);
  }

  let nominalSampleRateHz;
  const inferredRateHz = timestampsSec ? inferSampleRateFromTimestamps(timestampsSec) : null;

  if (expectedRateHz !== undefined) {
    if (typeof expectedRateHz !== 'number' || !Number.isFinite(expectedRateHz) || expectedRateHz < 125 || expectedRateHz > 16000) {
      throw new Error(`Invalid expectedRateHz outside [125, 16000] Hz: ${expectedRateHz}`);
    }
    if (inferredRateHz !== null) {
      const relDiff = Math.abs(inferredRateHz - expectedRateHz) / expectedRateHz;
      if (relDiff > 0.15) {
        throw new Error(
          `Timestamp-inferred rate (${inferredRateHz} Hz) disagrees with expectedRateHz (${expectedRateHz} Hz)`,
        );
      }
    }
    nominalSampleRateHz = Math.round(expectedRateHz);
  } else if (inferredRateHz !== null) {
    if (inferredRateHz < 125 || inferredRateHz > 16000) {
      throw new Error(`Timestamp-inferred rate outside [125, 16000] Hz: ${inferredRateHz}`);
    }
    nominalSampleRateHz = inferredRateHz;
  } else {
    nominalSampleRateHz = PROTOCOL_CONTRACT.samplingRate.nominal.defaultSps;
  }

  const decimationFactor = computeDecimationFactor(nominalSampleRateHz);
  const effectiveSampleRateHz = Math.round(nominalSampleRateHz / decimationFactor);
  const fixtureSha256 = createHash('sha256').update(csvText, 'utf8').digest('hex');

  return {
    replay: true,
    simulated: true,
    source: 'REPLAY_FIXTURE',
    fixtureName,
    fixtureSha256,
    nominalSampleRateHz,
    effectiveSampleRateHz,
    decimationFactor,
    rowCount: rows.length,
    channelCount: ESP32_CHANNELS,
    channelLabels: [...CHANNEL_LABELS],
    rawChannelHeaders: headerInfo.rawChannelHeaders,
    timestampsSec,
    sampleIndices,
    rows,
    clinicalInterpretation: null,
  };
}

export function resolveFixtureSpec(fixtureNameOrPath) {
  const known = REPO_FIXTURES[fixtureNameOrPath];
  if (known) {
    return {
      fixtureName: fixtureNameOrPath,
      filePath: path.join(REPO_ROOT, known.relativePath),
      expectedRateHz: known.expectedRateHz,
    };
  }
  const resolved = path.isAbsolute(fixtureNameOrPath)
    ? fixtureNameOrPath
    : path.resolve(REPO_ROOT, fixtureNameOrPath);
  return {
    fixtureName: path.basename(resolved),
    filePath: resolved,
    expectedRateHz: undefined,
  };
}

export function loadRepoFixture(fixtureNameOrPath, opts = {}) {
  const spec = resolveFixtureSpec(fixtureNameOrPath);
  const csvText = fs.readFileSync(spec.filePath, 'utf8');
  return parseAndValidateEegCsv(csvText, {
    expectedRateHz: opts.expectedRateHz ?? spec.expectedRateHz,
    minRows: opts.minRows ?? 32,
    fixtureName: opts.fixtureName ?? spec.fixtureName,
  });
}

/**
 * Converts validated EEG rows into 197-byte ESP32 ADS1299 binary frames (6 samples x 8 ch).
 */
export function chunkTo197BFrames(parsed, opts = {}) {
  const { maxFrames = Infinity, applyDecimation = true } = opts;
  if (!parsed || !Array.isArray(parsed.rows) || parsed.channelCount !== ESP32_CHANNELS) {
    throw new Error('chunkTo197BFrames requires output from parseAndValidateEegCsv');
  }

  const decim = applyDecimation ? (parsed.decimationFactor ?? 1) : 1;
  const sampledRows = [];
  for (let i = 0; i < parsed.rows.length; i += decim) {
    sampledRows.push(parsed.rows[i]);
  }

  const possibleFrames = Math.floor(sampledRows.length / ESP32_SAMPLES_PER_FRAME);
  const frameLimit = Number.isFinite(maxFrames) && maxFrames > 0
    ? Math.min(possibleFrames, Math.trunc(maxFrames))
    : possibleFrames;

  const frames = [];
  for (let f = 0; f < frameLimit; f++) {
    const start = f * ESP32_SAMPLES_PER_FRAME;
    const chunk6x8 = sampledRows.slice(start, start + ESP32_SAMPLES_PER_FRAME);
    frames.push(build197BFrame(chunk6x8));
  }

  const samplesEncoded = frames.length * ESP32_SAMPLES_PER_FRAME;
  return {
    replay: true,
    simulated: true,
    source: 'REPLAY_FIXTURE',
    fixtureName: parsed.fixtureName,
    fixtureSha256: parsed.fixtureSha256,
    nominalSampleRateHz: parsed.nominalSampleRateHz,
    effectiveSampleRateHz: applyDecimation
      ? parsed.effectiveSampleRateHz
      : parsed.nominalSampleRateHz,
    decimationFactor: decim,
    frames,
    frameCount: frames.length,
    samplesEncoded,
    droppedTrailingRows: sampledRows.length - samplesEncoded,
    clinicalInterpretation: null,
  };
}

export function serializeCanonical8ChCsv(parsed, { maxRows = parsed.rows.length } = {}) {
  const header = CHANNEL_LABELS.join(',');
  const limit = Math.min(parsed.rows.length, Math.max(1, Math.trunc(maxRows)));
  const lines = [header];
  for (let i = 0; i < limit; i++) {
    lines.push(parsed.rows[i].join(','));
  }
  return lines.join('\n');
}

/**
 * Replays validated EEG CSV to POST /api/qeeg/analyze-csv and validates explicit provenance
 * (never disguising TS_DSP_FALLBACK, DEGRADED, or ERROR as PYTHON_QEEG).
 */
export async function replayToQeegApi(parsed, opts = {}) {
  const {
    apiUrl = 'http://127.0.0.1:4000',
    headers = {},
    fetchImpl = globalThis.fetch,
    clinicalCategory = PROTOCOL_CONTRACT.qeegProvenance.csvRequestBounds.defaultClinicalCategory,
    forceSamplingRate,
    maxRows,
  } = opts;

  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available for replayToQeegApi');
  }
  if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
    throw new Error('replayToQeegApi requires parsed EEG fixture data');
  }

  const base = String(apiUrl).replace(/\/+$/, '');
  const endpoint = base.endsWith('/api/qeeg/analyze-csv')
    ? base
    : `${base}/api/qeeg/analyze-csv`;

  const csvText = serializeCanonical8ChCsv(parsed, { maxRows });
  const maxLen = PROTOCOL_CONTRACT.qeegProvenance.csvRequestBounds.maxCsvTextLength;
  if (csvText.length > maxLen) {
    throw new Error(`Serialized CSV exceeds max length (${csvText.length} > ${maxLen})`);
  }

  const body = {
    filename: parsed.fixtureName,
    csvText,
    samplingRateHz: Math.min(4000, Math.max(50, parsed.nominalSampleRateHz)),
    clinicalCategory,
    ...(forceSamplingRate !== undefined ? { forceSamplingRate } : {}),
  };

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });

  const payload = await res.json().catch(() => null);
  const provenance = payload && typeof payload.provenance === 'string'
    ? payload.provenance
    : null;

  if (!provenance || !VALID_QEEG_PROVENANCES.has(provenance)) {
    throw new Error(
      `Invalid or missing qEEG provenance in API response (HTTP ${res.status}): ${JSON.stringify(provenance)}`,
    );
  }

  const engineSource = payload?.engineSource ?? null;
  const degraded = Boolean(payload?.degraded);
  if (
    provenance === 'PYTHON_QEEG' &&
    (degraded || (engineSource !== null && engineSource !== 'python_qeeg_service'))
  ) {
    throw new Error(
      `Provenance integrity violation: PYTHON_QEEG reported alongside degraded=${degraded}, engineSource=${engineSource}`,
    );
  }

  return {
    replay: true,
    simulated: true,
    source: 'REPLAY_FIXTURE',
    fixtureName: parsed.fixtureName,
    fixtureSha256: parsed.fixtureSha256,
    ok: res.ok,
    httpStatus: res.status,
    provenance,
    degraded,
    engineSource,
    fallbackReason: payload?.fallbackReason ?? null,
    clinicalInterpretation: null,
    data: payload,
  };
}

export async function replayToDeviceWs(parsed, opts = {}) {
  const {
    url = 'ws://127.0.0.1:4000/ws/hardware',
    deviceCode = 'NL-SIM-01',
    deviceKey,
    keyEnv = 'NEUROLINK_DEVICE_KEY',
    maxFrames = 10,
    splitSizes = null,
  } = opts;

  const chunked = chunkTo197BFrames(parsed, { maxFrames, applyDecimation: true });
  const device = new SimulatedDevice({
    url,
    deviceCode,
    deviceKey,
    keyEnv,
    nominalRateSps: parsed.nominalSampleRateHz,
  });

  await device.connect();
  try {
    device.sendTelemetry('normal', {
      rate_sps: parsed.nominalSampleRateHz,
      sps: parsed.effectiveSampleRateHz,
    });
    for (const frame of chunked.frames) {
      await device.sendBinaryFrame(frame, { splitSizes });
    }
    return {
      replay: true,
      simulated: true,
      source: 'REPLAY_FIXTURE',
      fixtureName: parsed.fixtureName,
      fixtureSha256: parsed.fixtureSha256,
      framesSent: chunked.frameCount,
      samplesSent: chunked.samplesEncoded,
      effectiveSampleRateHz: chunked.effectiveSampleRateHz,
      clinicalInterpretation: null,
      diagnostics: device.getDiagnostics(),
    };
  } finally {
    await device.disconnect({ graceful: true });
  }
}

function parseCliArgs(argv) {
  const args = {
    help: false,
    fixture: 'ads1299_500hz_sample.csv',
    allFixtures: false,
    rate: undefined,
    maxFrames: undefined,
    apiUrl: 'http://127.0.0.1:4000',
    wsUrl: 'ws://127.0.0.1:4000/ws/hardware',
    deviceCode: 'NL-SIM-01',
    keyEnv: 'NEUROLINK_DEVICE_KEY',
    mode: 'validate',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--fixture' && next) { args.fixture = next; i++; }
    else if (arg === '--all-fixtures') args.allFixtures = true;
    else if (arg === '--rate' && next) { args.rate = Number(next); i++; }
    else if (arg === '--max-frames' && next) { args.maxFrames = Number(next); i++; }
    else if (arg === '--api-url' && next) { args.apiUrl = next; i++; }
    else if (arg === '--ws-url' && next) { args.wsUrl = next; i++; }
    else if (arg === '--device-code' && next) { args.deviceCode = next; i++; }
    else if (arg === '--key-env' && next) { args.keyEnv = next; i++; }
    else if (arg === '--mode' && next) { args.mode = next; i++; }
    else if (arg === '--key' || arg === '--device-key') {
      throw new Error('Raw secrets on CLI are forbidden. Pass --key-env <ENV_VAR_NAME> instead.');
    }
  }
  return args;
}

function printHelp() {
  console.log(`NeuroLink Deterministic EEG CSV Replay (Phase 5D-DEP-4C)

Usage:
  node tools/dep4c/eeg_replay.mjs [options]

Options:
  --help                 Show this help message
  --fixture <name|path>  Fixture key or CSV path (default: ads1299_500hz_sample.csv)
  --all-fixtures         Validate & summarize all 3 built-in repo CSV fixtures
  --rate <hz>            Override expected sample rate [125..16000]
  --max-frames <n>       Limit generated 197B frames
  --mode <mode>          validate | frames | qeeg-api | ws-stream (default: validate)
  --api-url <url>        Server base URL for qeeg-api mode (default: http://127.0.0.1:4000)
  --ws-url <ws-url>      WebSocket URL for ws-stream mode (default: ws://127.0.0.1:4000/ws/hardware)
  --device-code <code>   Device code for ws-stream mode (default: NL-SIM-01)
  --key-env <ENV_VAR>    Env var name for device key (default: NEUROLINK_DEVICE_KEY)

Built-in Fixtures:
  - ads1299_500hz_sample.csv (500 Hz, 8ch)
  - live_2ksps_short.csv     (2000 Hz, 8ch+2meta)
  - live_capture_test.csv    (500 Hz, 8ch+2meta)

Provenance:
  All outputs carry replay: true, simulated: true, source: "REPLAY_FIXTURE",
  fixtureSha256, and clinicalInterpretation: null.`);
}

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const targets = args.allFixtures ? Object.keys(REPO_FIXTURES) : [args.fixture];
  const summaries = [];

  for (const target of targets) {
    const parsed = loadRepoFixture(target, { expectedRateHz: args.rate });
    if (args.mode === 'qeeg-api') {
      const apiRes = await replayToQeegApi(parsed, { apiUrl: args.apiUrl });
      summaries.push({
        fixtureName: parsed.fixtureName,
        fixtureSha256: parsed.fixtureSha256,
        rowCount: parsed.rowCount,
        nominalSampleRateHz: parsed.nominalSampleRateHz,
        effectiveSampleRateHz: parsed.effectiveSampleRateHz,
        provenance: apiRes.provenance,
        degraded: apiRes.degraded,
        httpStatus: apiRes.httpStatus,
        replay: apiRes.replay,
        simulated: apiRes.simulated,
        source: apiRes.source,
        clinicalInterpretation: apiRes.clinicalInterpretation,
      });
    } else if (args.mode === 'ws-stream') {
      const wsRes = await replayToDeviceWs(parsed, {
        url: args.wsUrl,
        deviceCode: args.deviceCode,
        keyEnv: args.keyEnv,
        maxFrames: args.maxFrames ?? 10,
      });
      summaries.push(wsRes);
    } else {
      const chunked = chunkTo197BFrames(parsed, {
        maxFrames: args.maxFrames,
        applyDecimation: true,
      });
      summaries.push({
        replay: parsed.replay,
        simulated: parsed.simulated,
        source: parsed.source,
        fixtureName: parsed.fixtureName,
        fixtureSha256: parsed.fixtureSha256,
        rowCount: parsed.rowCount,
        channelLabels: parsed.channelLabels,
        rawChannelHeaders: parsed.rawChannelHeaders,
        nominalSampleRateHz: parsed.nominalSampleRateHz,
        effectiveSampleRateHz: parsed.effectiveSampleRateHz,
        decimationFactor: parsed.decimationFactor,
        frameCount: chunked.frameCount,
        samplesEncoded: chunked.samplesEncoded,
        droppedTrailingRows: chunked.droppedTrailingRows,
        clinicalInterpretation: parsed.clinicalInterpretation,
      });
    }
  }

  console.log(JSON.stringify(args.allFixtures ? summaries : summaries[0], null, 2));
}

const isCliEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isCliEntry) {
  runCli().catch((err) => {
    console.error(`[eeg_replay] ${err.message}`);
    process.exitCode = 1;
  });
}
