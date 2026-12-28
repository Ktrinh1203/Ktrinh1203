import multer from 'multer';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { getAuth, requireAuth } from '../../middleware/auth.js';
import { qeegComputeLimiter } from '../../middleware/rateLimit.js';
import { authenticateIngestRequest } from '../devices/devices.service.js';
import { clinicalCategories } from '../neural-db/neural-db.schemas.js';
import {
  saveQeegAnalysisToPlatform,
  saveToPlatformSchema,
} from './qeeg-save.service.js';
import {
  analyzeCaseTs,
  analyzeCsvTs,
  CLINICAL_CATEGORIES,
  generateClinicalPdfFallback,
  getBuiltInCases,
  PY_FEATURE_SCHEMA_VERSION,
  resolveCaseId,
  type QeegAnalysisResult,
} from './qeeg-dsp.engine.js';

export const qeegRouter = Router();

export const MAX_CONCURRENT_QEEG_JOBS = 4;
export const MAX_QEEG_QUEUE_SIZE = 12;
const PYTHON_UPSTREAM_TIMEOUT_MS = 15000;
const PYTHON_PROBE_TIMEOUT_MS = 1200;
const PYTHON_CIRCUIT_COOLDOWN_MS = 60_000;
const CASE_TS_CACHE_MAX_SIZE = 32;

export type QeegProvenance = 'PYTHON_QEEG' | 'TS_DSP_FALLBACK' | 'DEGRADED' | 'ERROR';

export type QeegProxyFailureKind =
  | 'AUTH_ERROR'
  | 'CLIENT_ERROR'
  | 'UPSTREAM_ERROR'
  | 'NETWORK_OR_TIMEOUT'
  | 'CIRCUIT_OPEN';

export type QeegProxyResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; kind: 'AUTH_ERROR'; status: 401 | 403; message: string }
  | { ok: false; kind: 'CLIENT_ERROR'; status: number; data: unknown }
  | { ok: false; kind: 'UPSTREAM_ERROR'; status: number; message: string }
  | { ok: false; kind: 'NETWORK_OR_TIMEOUT'; status: 503 | 504; message: string }
  | { ok: false; kind: 'CIRCUIT_OPEN'; status: 503; message: string };

export type QeegBinaryPayload = {
  buffer: Buffer;
  contentType: string;
  disposition?: string;
};

let pythonDownUntil = 0;
const caseTsCache = new Map<string, QeegAnalysisResult>();

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  if (err.message.toLowerCase().includes('timeout')) return true;
  const errWithCode = err as Error & { code?: string; cause?: { code?: string } };
  const code = errWithCode.code ?? errWithCode.cause?.code;
  return code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT';
}

function isNetworkOrTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (isTimeoutError(err)) return true;
  const msg = err.message.toLowerCase();
  if (msg.includes('fetch failed') || msg.includes('econnrefused')) {
    return true;
  }
  const errWithCode = err as Error & { code?: string; cause?: { code?: string } };
  const code = errWithCode.code ?? errWithCode.cause?.code;
  return (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH'
  );
}

function isValidQeegAnalysisPayload(value: unknown): value is QeegAnalysisResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<QeegAnalysisResult>;
  return (
    candidate.status === 'SUCCESS' &&
    Array.isArray(candidate.featureVector80) &&
    candidate.featureVector80.length > 0 &&
    Boolean(candidate.biomarkers) &&
    Number.isFinite(candidate.biomarkers?.meanDar)
  );
}

function analyzeCaseTsCached(params: {
  caseId: string;
  timeWindowSec?: number;
  notch50Hz?: boolean;
  fastScore?: number;
}): (QeegAnalysisResult & { analyzedAt: string }) | null {
  const normalizedId = resolveCaseId(params.caseId);
  const timeWindowSec = params.timeWindowSec ?? 10;
  const notch50Hz = params.notch50Hz ?? true;
  const fastScoreKey = params.fastScore ?? '';
  const cacheKey = `${normalizedId}|${timeWindowSec}|${notch50Hz}|${fastScoreKey}`;

  const cached = caseTsCache.get(cacheKey);
  if (cached) {
    caseTsCache.delete(cacheKey);
    caseTsCache.set(cacheKey, cached);
    return { ...cached, analyzedAt: new Date().toISOString() };
  }

  const computed = analyzeCaseTs({
    caseId: normalizedId,
    timeWindowSec,
    notch50Hz,
  });
  if (!computed) {
    return null;
  }

  if (caseTsCache.size >= CASE_TS_CACHE_MAX_SIZE) {
    const oldestKey = caseTsCache.keys().next().value;
    if (oldestKey !== undefined) {
      caseTsCache.delete(oldestKey);
    }
  }
  caseTsCache.set(cacheKey, computed);
  return { ...computed, analyzedAt: new Date().toISOString() };
}

let activeQeegJobs = 0;
const qeegWaitQueue: Array<() => void> = [];

export function getQeegConcurrencyStats() {
  return {
    activeJobs: activeQeegJobs,
    queuedJobs: qeegWaitQueue.length,
    maxConcurrent: MAX_CONCURRENT_QEEG_JOBS,
    maxQueue: MAX_QEEG_QUEUE_SIZE,
  };
}

async function runWithQeegSemaphore<T>(task: () => Promise<T>): Promise<T> {
  if (activeQeegJobs >= MAX_CONCURRENT_QEEG_JOBS) {
    if (qeegWaitQueue.length >= MAX_QEEG_QUEUE_SIZE) {
      throw new AppError(
        429,
        'RATE_LIMITED',
        'Hệ thống phân tích qEEG đang quá tải luồng xử lý, vui lòng thử lại sau giây lát.',
      );
    }
    await new Promise<void>((resolve) => {
      qeegWaitQueue.push(resolve);
    });
  } else {
    activeQeegJobs += 1;
  }

  try {
    return await task();
  } finally {
    const nextWaiter = qeegWaitQueue.shift();
    if (nextWaiter) {
      nextWaiter();
    } else {
      activeQeegJobs = Math.max(0, activeQeegJobs - 1);
    }
  }
}

function buildQeegInternalHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (env.QEEG_INTERNAL_TOKEN.trim().length > 0) {
    headers['x-qeeg-internal-token'] = env.QEEG_INTERNAL_TOKEN;
  }
  return headers;
}

async function proxyJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = PYTHON_UPSTREAM_TIMEOUT_MS,
): Promise<QeegProxyResult<T>> {
  if (Date.now() < pythonDownUntil) {
    return {
      ok: false,
      kind: 'CIRCUIT_OPEN',
      status: 503,
      message: 'Python qEEG circuit breaker is open',
    };
  }
  try {
    const base = env.QEEG_SERVICE_URL.replace(/\/+$/, '');
    const extraHeaders: Record<string, string> = {};
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => {
        extraHeaders[key] = value;
      });
    }
    const headers = buildQeegInternalHeaders(extraHeaders);
    const res = await fetch(`${base}${path}`, {
      ...init,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401 || res.status === 403) {
      console.error('[qEEG] Internal authentication rejected by FastAPI service', {
        path,
        status: res.status,
      });
      return {
        ok: false,
        kind: 'AUTH_ERROR',
        status: res.status,
        message: 'Upstream qEEG authentication rejected',
      };
    }
    if (res.status >= 400 && res.status < 500) {
      pythonDownUntil = 0;
      const data = await res.json().catch(() => null);
      return {
        ok: false,
        kind: 'CLIENT_ERROR',
        status: res.status,
        data,
      };
    }
    if (!res.ok) {
      // An unavailable private M62-B bundle is local to the review endpoint.
      if (path !== '/api/qeeg/review-recording' || res.status !== 503) {
        pythonDownUntil = Date.now() + PYTHON_CIRCUIT_COOLDOWN_MS;
      }
      return {
        ok: false,
        kind: 'UPSTREAM_ERROR',
        status: res.status,
        message: `Python qEEG upstream returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as T;
    pythonDownUntil = 0;
    return { ok: true, status: res.status, data };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    if (isNetworkOrTimeoutError(err) || err instanceof Error) {
      pythonDownUntil = Date.now() + PYTHON_CIRCUIT_COOLDOWN_MS;
    }
    return {
      ok: false,
      kind: 'NETWORK_OR_TIMEOUT',
      status: timedOut ? 504 : 503,
      message: timedOut ? 'Python qEEG upstream timed out' : 'Python qEEG upstream unreachable',
    };
  }
}

async function proxyBinary(path: string): Promise<QeegProxyResult<QeegBinaryPayload>> {
  if (Date.now() < pythonDownUntil) {
    return {
      ok: false,
      kind: 'CIRCUIT_OPEN',
      status: 503,
      message: 'Python qEEG circuit breaker is open',
    };
  }
  try {
    const base = env.QEEG_SERVICE_URL.replace(/\/+$/, '');
    const headers = buildQeegInternalHeaders();
    const res = await fetch(`${base}${path}`, {
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      signal: AbortSignal.timeout(PYTHON_UPSTREAM_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      console.error('[qEEG] Internal authentication rejected by FastAPI service', {
        path,
        status: res.status,
      });
      return {
        ok: false,
        kind: 'AUTH_ERROR',
        status: res.status,
        message: 'Upstream qEEG authentication rejected',
      };
    }
    if (res.status >= 400 && res.status < 500) {
      pythonDownUntil = 0;
      const data = await res.json().catch(() => null);
      return {
        ok: false,
        kind: 'CLIENT_ERROR',
        status: res.status,
        data,
      };
    }
    if (!res.ok) {
      pythonDownUntil = Date.now() + PYTHON_CIRCUIT_COOLDOWN_MS;
      return {
        ok: false,
        kind: 'UPSTREAM_ERROR',
        status: res.status,
        message: `Python qEEG upstream returned HTTP ${res.status}`,
      };
    }
    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length < 100) {
      pythonDownUntil = Date.now() + PYTHON_CIRCUIT_COOLDOWN_MS;
      return {
        ok: false,
        kind: 'UPSTREAM_ERROR',
        status: 502,
        message: 'Python qEEG upstream returned incomplete binary payload',
      };
    }
    pythonDownUntil = 0;
    return {
      ok: true,
      status: res.status,
      data: {
        buffer,
        contentType: res.headers.get('content-type') || 'application/pdf',
        disposition: res.headers.get('content-disposition') || undefined,
      },
    };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    if (isNetworkOrTimeoutError(err) || err instanceof Error) {
      pythonDownUntil = Date.now() + PYTHON_CIRCUIT_COOLDOWN_MS;
    }
    return {
      ok: false,
      kind: 'NETWORK_OR_TIMEOUT',
      status: timedOut ? 504 : 503,
      message: timedOut ? 'Python qEEG upstream timed out' : 'Python qEEG upstream unreachable',
    };
  }
}

const analyzeCaseSchema = z.object({
  caseId: z.string().trim().min(1, 'Vui lòng chọn mã ca bệnh qEEG').max(100),
  timeWindowSec: z.number().min(2).max(30).optional().default(10),
  notch50Hz: z.boolean().optional().default(true),
  fastScore: z.number().int().min(0).max(6).optional(),
});

const analyzeCsvSchema = z.object({
  filename: z.string().trim().min(1, 'Thiếu tên tệp CSV').max(255),
  csvText: z.string().min(16, 'Nội dung CSV quá ngắn').max(1_800_000),
  samplingRateHz: z.number().min(50).max(4000).optional(),
  forceSamplingRate: z.boolean().optional(),
  clinicalCategory: z.enum(clinicalCategories).optional().default('HARDWARE_BCI'),
});

async function requireQeegAuthOrIngest(req: Request, res: Response, next: NextFunction) {
  if (req.auth) {
    return next();
  }

  const nodeRedSecret = req.header('x-nodered-secret') ?? undefined;
  const deviceKey = req.header('x-device-key') ?? undefined;
  if (nodeRedSecret !== undefined || deviceKey !== undefined) {
    try {
      await authenticateIngestRequest({ nodeRedSecret, deviceKey });
      return next();
    } catch {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
      return;
    }
  }

  res.status(401).json({
    error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
  });
}

qeegRouter.get('/health', async (req, res) => {
  const py = await proxyJson<{ status: string; engineSource?: string; categories?: string[] }>(
    '/api/qeeg/health',
    undefined,
    PYTHON_PROBE_TIMEOUT_MS,
  );
  const allowTsFallback = env.QEEG_ALLOW_TS_FALLBACK === 'true';
  const isAdmin = req.auth?.role === 'ADMIN';

  if (py.ok && py.data.status === 'ok') {
    res.status(200).json({
      status: 'ok',
      provenance: 'PYTHON_QEEG' as QeegProvenance,
      degraded: false,
      pythonServiceAvailable: true,
      allowTsFallback,
      engineSource: 'python_qeeg_service',
      categories: Array.isArray(py.data.categories) ? py.data.categories : CLINICAL_CATEGORIES,
      ...(isAdmin ? { concurrency: getQeegConcurrencyStats() } : {}),
    });
    return;
  }

  if (!py.ok && py.kind === 'AUTH_ERROR') {
    res.status(502).json({
      status: 'error',
      error: 'QEEG_UPSTREAM_AUTH_FAILED',
      provenance: 'ERROR' as QeegProvenance,
      degraded: true,
      pythonServiceAvailable: false,
      allowTsFallback,
      engineSource: 'none',
      reason: py.kind,
      categories: CLINICAL_CATEGORIES,
      ...(isAdmin ? { concurrency: getQeegConcurrencyStats() } : {}),
    });
    return;
  }

  const failureReason = py.ok ? 'UPSTREAM_UNHEALTHY' : py.kind;
  if (allowTsFallback) {
    res.status(200).json({
      status: 'degraded',
      provenance: 'TS_DSP_FALLBACK' as QeegProvenance,
      degraded: true,
      pythonServiceAvailable: false,
      allowTsFallback: true,
      engineSource: 'ts_dsp_fallback',
      fallbackReason: failureReason,
      categories: CLINICAL_CATEGORIES,
      ...(isAdmin ? { concurrency: getQeegConcurrencyStats() } : {}),
    });
    return;
  }

  res.status(503).json({
    status: 'degraded',
    error: 'QEEG_SERVICE_UNAVAILABLE',
    provenance: 'DEGRADED' as QeegProvenance,
    degraded: true,
    pythonServiceAvailable: false,
    allowTsFallback: false,
    engineSource: 'none',
    reason: failureReason,
    categories: CLINICAL_CATEGORIES,
    ...(isAdmin ? { concurrency: getQeegConcurrencyStats() } : {}),
  });
});

qeegRouter.get('/cases', requireQeegAuthOrIngest, async (_req, res) => {
  const py = await proxyJson<{ cases?: unknown[] }>(
    '/api/qeeg/cases',
    undefined,
    PYTHON_PROBE_TIMEOUT_MS,
  );
  if (py.ok && Array.isArray(py.data.cases) && py.data.cases.length > 0) {
    res.status(200).json({
      cases: py.data.cases,
      provenance: 'PYTHON_QEEG' as QeegProvenance,
      degraded: false,
      engineSource: 'python_qeeg_service',
    });
    return;
  }

  if (!py.ok && py.kind === 'AUTH_ERROR') {
    res.status(502).json({
      error: 'QEEG_UPSTREAM_AUTH_FAILED',
      provenance: 'ERROR' as QeegProvenance,
      degraded: true,
      engineSource: 'none',
    });
    return;
  }

  if (!py.ok && py.kind === 'CLIENT_ERROR') {
    res.status(py.status).json(
      py.data ?? {
        error: 'QEEG_CLIENT_ERROR',
        provenance: 'ERROR' as QeegProvenance,
        degraded: false,
      },
    );
    return;
  }

  const failureReason = py.ok ? 'EMPTY_UPSTREAM_CASES' : py.kind;
  if (env.QEEG_ALLOW_TS_FALLBACK === 'true') {
    res.status(200).json({
      cases: getBuiltInCases(),
      provenance: 'TS_DSP_FALLBACK' as QeegProvenance,
      degraded: true,
      engineSource: 'ts_dsp_fallback',
      fallbackReason: failureReason,
    });
    return;
  }

  const status = !py.ok && py.kind === 'NETWORK_OR_TIMEOUT' ? py.status : 503;
  res.status(status).json({
    error: 'QEEG_SERVICE_UNAVAILABLE',
    provenance: 'ERROR' as QeegProvenance,
    degraded: true,
    reason: failureReason,
  });
});

qeegRouter.post('/analyze-case', requireQeegAuthOrIngest, qeegComputeLimiter, async (req, res) => {
  const input = analyzeCaseSchema.parse(req.body);
  const outcome = await runWithQeegSemaphore(async () => {
    const py = await proxyJson<QeegAnalysisResult>('/api/qeeg/analyze-case', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (py.ok) {
      if (isValidQeegAnalysisPayload(py.data)) {
        return {
          status: 200,
          body: {
            ...py.data,
            provenance: 'PYTHON_QEEG' as QeegProvenance,
            degraded: false,
            engineSource: 'python_qeeg_service' as const,
            featureSchemaVersion: py.data.featureSchemaVersion ?? PY_FEATURE_SCHEMA_VERSION,
          },
        };
      }
      return {
        status: 502,
        body: {
          error: 'QEEG_INVALID_UPSTREAM_RESPONSE',
          provenance: 'ERROR' as QeegProvenance,
          degraded: true,
          engineSource: 'none',
        },
      };
    }

    if (py.kind === 'AUTH_ERROR') {
      return {
        status: 502,
        body: {
          error: 'QEEG_UPSTREAM_AUTH_FAILED',
          provenance: 'ERROR' as QeegProvenance,
          degraded: true,
          engineSource: 'none',
        },
      };
    }

    if (py.kind === 'CLIENT_ERROR') {
      return {
        status: py.status,
        body: py.data ?? {
          error: 'QEEG_CLIENT_ERROR',
          provenance: 'ERROR' as QeegProvenance,
          degraded: false,
        },
      };
    }

    if (env.QEEG_ALLOW_TS_FALLBACK === 'true') {
      const tsResult = analyzeCaseTsCached(input);
      if (!tsResult) {
        throw badRequest(`Mã kịch bản qEEG không hợp lệ: ${input.caseId}`);
      }
      if (!isValidQeegAnalysisPayload(tsResult)) {
        return {
          status: 502,
          body: {
            error: 'QEEG_FALLBACK_INVALID',
            provenance: 'ERROR' as QeegProvenance,
            degraded: true,
            engineSource: 'none',
          },
        };
      }
      return {
        status: 200,
        body: {
          ...tsResult,
          provenance: 'TS_DSP_FALLBACK' as QeegProvenance,
          degraded: true,
          engineSource: 'ts_dsp_fallback' as const,
          fallbackReason: py.kind,
        },
      };
    }

    return {
      status: py.kind === 'NETWORK_OR_TIMEOUT' ? py.status : 503,
      body: {
        error: 'QEEG_SERVICE_UNAVAILABLE',
        provenance: 'ERROR' as QeegProvenance,
        degraded: true,
        reason: py.kind,
      },
    };
  });

  res.status(outcome.status).json(outcome.body);
});

// Keep named headband recordings separate from the six-channel DSP and demo flows.
const reviewUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
}).single('recording');

const reviewResult = z.object({
  model: z.literal('M62-B-full-f0'),
  sampleCount: z.number().int().min(30000).max(150000),
  clock: z.enum(['SAMPLE', 'TIME_S', 'UNVERIFIED']),
  quality: z.array(z.boolean()).min(24).max(120),
  reviewSeconds: z.array(z.number().int().min(4)).max(120),
  status: z.enum(['REVIEW', 'INCOMPLETE', 'NO_MARK']),
}).refine(({ sampleCount, quality, status, reviewSeconds }) =>
  quality.length === Math.floor(sampleCount / 1250) &&
  (quality.some(Boolean) || reviewSeconds.length === 0) &&
  reviewSeconds.every((t, i) => t <= quality.length * 5 && (!i || t - reviewSeconds[i - 1]! >= 60)) &&
  status === (!quality.some(Boolean) ? 'INCOMPLETE' : reviewSeconds.length ? 'REVIEW' : quality.every(Boolean) ? 'NO_MARK' : 'INCOMPLETE')
);

const reviewErrors = new Map([
  ['CHANNELS', 'Cần đủ 8 cột điện cực đúng tên. Không tự đổi CH1–CH8 nếu chưa xác minh dây.'],
  ['DURATION', 'Chọn bản ghi dài từ 2 đến 10 phút ở 250 Hz.'],
  ['TIMING', 'Mốc thời gian hoặc số mẫu bị gián đoạn. Hãy kiểm tra lại bản gốc.'],
  ['FORMAT', 'Kiểm tra CSV UTF-8, dấu phẩy giữa các cột, dấu chấm thập phân và các ô trống.'],
]);

qeegRouter.post('/review-recording', requireAuth, qeegComputeLimiter, reviewUpload, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const data = req.file?.buffer;
  if (!data?.length) throw badRequest('Vui lòng chọn một bản ghi CSV.');
  const py = await runWithQeegSemaphore(() => proxyJson<unknown>('/api/qeeg/review-recording', {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv' },
    body: new Uint8Array(data),
  }));
  if (!py.ok) {
    if (py.kind === 'CLIENT_ERROR' && py.status === 422) {
      const detail = z.object({ detail: z.string() }).safeParse(py.data);
      const message = detail.success ? reviewErrors.get(detail.data.detail) : undefined;
      throw new AppError(422, 'INVALID_RECORDING', message ?? 'Không đọc được bản ghi này.');
    }
    throw new AppError(503, 'REVIEW_UNAVAILABLE', 'Máy chủ AI chưa sẵn sàng. Hãy thử lại sau.');
  }
  const result = reviewResult.safeParse(py.data);
  if (!result.success) throw new AppError(502, 'INVALID_REVIEW', 'Kết quả AI chưa đầy đủ. Hãy thử lại.');
  res.json(result.data);
});

qeegRouter.post('/analyze-csv', requireQeegAuthOrIngest, qeegComputeLimiter, async (req, res) => {
  const input = analyzeCsvSchema.parse(req.body);
  const outcome = await runWithQeegSemaphore(async () => {
    const py = await proxyJson<QeegAnalysisResult>('/api/qeeg/analyze-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (py.ok) {
      if (isValidQeegAnalysisPayload(py.data)) {
        return {
          status: 200,
          body: {
            ...py.data,
            provenance: 'PYTHON_QEEG' as QeegProvenance,
            degraded: false,
            engineSource: 'python_qeeg_service' as const,
            featureSchemaVersion: py.data.featureSchemaVersion ?? PY_FEATURE_SCHEMA_VERSION,
          },
        };
      }
      return {
        status: 502,
        body: {
          error: 'QEEG_INVALID_UPSTREAM_RESPONSE',
          provenance: 'ERROR' as QeegProvenance,
          degraded: true,
          engineSource: 'none',
        },
      };
    }

    if (py.kind === 'AUTH_ERROR') {
      return {
        status: 502,
        body: {
          error: 'QEEG_UPSTREAM_AUTH_FAILED',
          provenance: 'ERROR' as QeegProvenance,
          degraded: true,
          engineSource: 'none',
        },
      };
    }

    if (py.kind === 'CLIENT_ERROR') {
      return {
        status: py.status,
        body: py.data ?? {
          error: 'QEEG_CLIENT_ERROR',
          provenance: 'ERROR' as QeegProvenance,
          degraded: false,
        },
      };
    }

    if (env.QEEG_ALLOW_TS_FALLBACK === 'true') {
      let tsResult: QeegAnalysisResult;
      try {
        tsResult = analyzeCsvTs(input);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể phân tích file CSV điện não';
        throw badRequest(msg);
      }
      if (!isValidQeegAnalysisPayload(tsResult)) {
        return {
          status: 502,
          body: {
            error: 'QEEG_FALLBACK_INVALID',
            provenance: 'ERROR' as QeegProvenance,
            degraded: true,
            engineSource: 'none',
          },
        };
      }
      return {
        status: 200,
        body: {
          ...tsResult,
          provenance: 'TS_DSP_FALLBACK' as QeegProvenance,
          degraded: true,
          engineSource: 'ts_dsp_fallback' as const,
          fallbackReason: py.kind,
        },
      };
    }

    return {
      status: py.kind === 'NETWORK_OR_TIMEOUT' ? py.status : 503,
      body: {
        error: 'QEEG_SERVICE_UNAVAILABLE',
        provenance: 'ERROR' as QeegProvenance,
        degraded: true,
        reason: py.kind,
      },
    };
  });

  res.status(outcome.status).json(outcome.body);
});

qeegRouter.get('/export-pdf-summary', requireQeegAuthOrIngest, qeegComputeLimiter, async (req, res) => {
  const rawCaseId = typeof req.query.caseId === 'string' ? req.query.caseId.trim() : '';
  if (!rawCaseId) {
    throw badRequest('Thiếu tham số caseId để xuất báo cáo PDF.');
  }
  const normalizedId = resolveCaseId(rawCaseId);

  const outcome = await runWithQeegSemaphore(async () => {
    const pyPdf = await proxyBinary(
      `/api/qeeg/export-pdf-summary?caseId=${encodeURIComponent(normalizedId)}`,
    );

    if (pyPdf.ok) {
      return {
        kind: 'binary' as const,
        provenance: 'PYTHON_QEEG' as QeegProvenance,
        degraded: false,
        buffer: pyPdf.data.buffer,
        contentType: pyPdf.data.contentType,
        disposition:
          pyPdf.data.disposition || `attachment; filename="NeuroLink_qEEG_${normalizedId}.pdf"`,
      };
    }

    if (pyPdf.kind === 'AUTH_ERROR') {
      return {
        kind: 'json' as const,
        status: 502,
        body: {
          error: 'QEEG_UPSTREAM_AUTH_FAILED',
          provenance: 'ERROR' as QeegProvenance,
          degraded: true,
          engineSource: 'none',
        },
      };
    }

    if (pyPdf.kind === 'CLIENT_ERROR') {
      if (pyPdf.status === 404) {
        throw new AppError(
          404,
          'QEEG_CASE_NOT_FOUND',
          `Không tìm thấy ca chuẩn '${rawCaseId}' để xuất báo cáo PDF.`,
        );
      }
      if (pyPdf.status === 400) {
        throw badRequest(`Tham số xuất báo cáo PDF không hợp lệ: ${rawCaseId}`);
      }
      return {
        kind: 'json' as const,
        status: pyPdf.status,
        body: pyPdf.data ?? {
          error: 'QEEG_CLIENT_ERROR',
          provenance: 'ERROR' as QeegProvenance,
          degraded: false,
        },
      };
    }

    if (env.QEEG_ALLOW_TS_FALLBACK === 'true') {
      const fallbackAnalysis = analyzeCaseTsCached({ caseId: normalizedId });
      if (!fallbackAnalysis) {
        throw new AppError(
          404,
          'QEEG_CASE_NOT_FOUND',
          `Không tìm thấy ca chuẩn '${rawCaseId}' để xuất báo cáo PDF.`,
        );
      }
      const pdfBuffer = generateClinicalPdfFallback(fallbackAnalysis);
      if (
        !Buffer.isBuffer(pdfBuffer) ||
        pdfBuffer.length < 100 ||
        !pdfBuffer.subarray(0, 5).toString('latin1').startsWith('%PDF-')
      ) {
        return {
          kind: 'json' as const,
          status: 502,
          body: {
            error: 'QEEG_FALLBACK_INVALID',
            provenance: 'ERROR' as QeegProvenance,
            degraded: true,
            engineSource: 'none',
          },
        };
      }
      return {
        kind: 'binary' as const,
        provenance: 'TS_DSP_FALLBACK' as QeegProvenance,
        degraded: true,
        fallbackReason: pyPdf.kind,
        buffer: pdfBuffer,
        contentType: 'application/pdf',
        disposition: `attachment; filename="NeuroLink_qEEG_${fallbackAnalysis.caseId}.pdf"`,
      };
    }

    return {
      kind: 'json' as const,
      status: pyPdf.kind === 'NETWORK_OR_TIMEOUT' ? pyPdf.status : 503,
      body: {
        error: 'QEEG_SERVICE_UNAVAILABLE',
        provenance: 'ERROR' as QeegProvenance,
        degraded: true,
        reason: pyPdf.kind,
      },
    };
  });

  if (outcome.kind === 'json') {
    res.status(outcome.status).json(outcome.body);
    return;
  }

  res.setHeader('Content-Type', outcome.contentType);
  res.setHeader('Content-Disposition', outcome.disposition);
  res.setHeader('X-Qeeg-Provenance', outcome.provenance);
  res.setHeader('X-Qeeg-Degraded', String(outcome.degraded));
  if (outcome.fallbackReason) {
    res.setHeader('X-Qeeg-Fallback-Reason', outcome.fallbackReason);
  }
  res.status(200).send(outcome.buffer);
});

qeegRouter.post('/save-to-platform', requireAuth, async (req, res) => {
  const auth = getAuth(req);
  const input = saveToPlatformSchema.parse(req.body);
  const { dataset, sample } = await saveQeegAnalysisToPlatform(auth.userId, input);
  res.status(201).json({ dataset, sample });
});
