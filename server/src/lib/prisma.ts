import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

export const prisma = new PrismaClient({
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

const PRISMA_CONNECTION_ERROR_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1011',
  'P1017',
]);

const PRISMA_EXCLUDED_QUERY_CODES = new Set([
  'P2000',
  'P2002',
  'P2003',
  'P2011',
  'P2025',
]);

const CONNECTION_MESSAGE_PATTERNS = [
  /server closed the connection/i,
  /can't reach database server/i,
  /connection reset/i,
  /connection terminated/i,
  /terminating connection due to administrator command/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
];

let dbReady = false;
let shuttingDown = false;
let consecutiveFailures = 0;
let lastRecoveryAt: string | null = null;
let inFlightRecovery: Promise<{
  recovered: boolean;
  attempts: number;
  lastErrorCode?: string;
}> | null = null;
let activeSleepCancel: (() => void) | null = null;

function extractErrorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim().length > 0) {
      return code.trim();
    }
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string' && name.trim().length > 0) {
      return name.trim();
    }
  }
  return 'DB_UNAVAILABLE';
}

/**
 * Returns true ONLY for database connectivity/availability errors,
 * explicitly excluding query, constraint, and validation errors.
 */
export function isPrismaConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }

  const errObj = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof errObj.name === 'string' ? errObj.name : '';
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  const message =
    err instanceof Error
      ? err.message
      : typeof errObj.message === 'string'
        ? errObj.message
        : '';

  if (
    err instanceof Prisma.PrismaClientValidationError ||
    name === 'PrismaClientValidationError'
  ) {
    return false;
  }

  if (code) {
    if (PRISMA_EXCLUDED_QUERY_CODES.has(code) || /^P[234]\d{3}$/.test(code)) {
      return false;
    }
    if (PRISMA_CONNECTION_ERROR_CODES.has(code)) {
      return true;
    }
    if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT') {
      return true;
    }
  }

  if (
    err instanceof Prisma.PrismaClientInitializationError ||
    name === 'PrismaClientInitializationError'
  ) {
    return true;
  }

  if (
    err instanceof Prisma.PrismaClientRustPanicError ||
    name === 'PrismaClientRustPanicError'
  ) {
    return true;
  }

  if (
    err instanceof Prisma.PrismaClientKnownRequestError ||
    name === 'PrismaClientKnownRequestError'
  ) {
    return PRISMA_CONNECTION_ERROR_CODES.has(code);
  }

  return CONNECTION_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

function sleepAbortable(ms: number): Promise<void> {
  if (shuttingDown || ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (activeSleepCancel === finish) {
        activeSleepCancel = null;
      }
      resolve();
    };
    const timer = setTimeout(finish, ms);
    timer.unref?.();
    activeSleepCancel = finish;
  });
}

export async function probeDatabaseReady(
  timeoutMs = 2000,
): Promise<{ ok: boolean; errorCode?: string }> {
  if (shuttingDown) {
    dbReady = false;
    return { ok: false, errorCode: 'SHUTTING_DOWN' };
  }

  const boundedTimeoutMs = Math.max(50, Math.trunc(timeoutMs));
  let timer: ReturnType<typeof setTimeout> | undefined;

  const queryPromise = Promise.resolve().then(() => prisma.$queryRaw`SELECT 1`);
  queryPromise.catch(() => {});

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const timeoutErr = new Error(`Database readiness probe timed out after ${boundedTimeoutMs}ms`);
      (timeoutErr as Error & { code?: string }).code = 'ETIMEDOUT';
      reject(timeoutErr);
    }, boundedTimeoutMs);
    timer.unref?.();
  });

  try {
    await Promise.race([queryPromise, timeoutPromise]);
    dbReady = true;
    consecutiveFailures = 0;
    return { ok: true };
  } catch (err) {
    dbReady = false;
    const errorCode = extractErrorCode(err);
    if (isPrismaConnectionError(err) && !shuttingDown) {
      void ensureDbRecovery();
    }
    return { ok: false, errorCode };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function ensureDbRecovery(opts?: {
  maxAttempts?: number;
  baseDelayMs?: number;
}): Promise<{ recovered: boolean; attempts: number; lastErrorCode?: string }> {
  if (shuttingDown) {
    return { recovered: false, attempts: 0, lastErrorCode: 'SHUTTING_DOWN' };
  }

  if (inFlightRecovery) {
    return inFlightRecovery;
  }

  const maxAttempts = Math.max(1, Math.min(10, Math.trunc(opts?.maxAttempts ?? 3)));
  const baseDelayMs = Math.max(10, Math.min(10_000, Math.trunc(opts?.baseDelayMs ?? 250)));

  const recoveryTask = (async () => {
    let attempts = 0;
    let lastErrorCode: string | undefined;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (shuttingDown) {
        return {
          recovered: false,
          attempts,
          lastErrorCode: lastErrorCode ?? 'SHUTTING_DOWN',
        };
      }

      attempts += 1;
      try {
        await prisma.$disconnect().catch(() => {});
        if (shuttingDown) {
          return { recovered: false, attempts, lastErrorCode: 'SHUTTING_DOWN' };
        }
        await prisma.$connect();
        if (shuttingDown) {
          return { recovered: false, attempts, lastErrorCode: 'SHUTTING_DOWN' };
        }
        await prisma.$queryRaw`SELECT 1`;
        dbReady = true;
        consecutiveFailures = 0;
        lastRecoveryAt = new Date().toISOString();
        return { recovered: true, attempts };
      } catch (err) {
        dbReady = false;
        consecutiveFailures += 1;
        lastErrorCode = extractErrorCode(err);

        if (attempt + 1 < maxAttempts && !shuttingDown) {
          const jitterMax = Math.max(1, Math.floor(baseDelayMs * 0.25));
          const jitter = Math.floor(Math.random() * jitterMax);
          const delayMs = baseDelayMs * 2 ** attempt + jitter;
          await sleepAbortable(delayMs);
        }
      }
    }

    dbReady = false;
    return { recovered: false, attempts, lastErrorCode };
  })().finally(() => {
    if (inFlightRecovery === recoveryTask) {
      inFlightRecovery = null;
    }
  });

  inFlightRecovery = recoveryTask;
  return recoveryTask;
}

export function getDbRecoveryStatus(): {
  ready: boolean;
  recovering: boolean;
  consecutiveFailures: number;
  lastRecoveryAt: string | null;
} {
  return {
    ready: dbReady,
    recovering: inFlightRecovery !== null,
    consecutiveFailures,
    lastRecoveryAt,
  };
}

export async function shutdownPrisma(): Promise<void> {
  shuttingDown = true;
  dbReady = false;
  activeSleepCancel?.();

  if (inFlightRecovery) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        inFlightRecovery.catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 1000);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  await prisma.$disconnect().catch(() => {});
}
