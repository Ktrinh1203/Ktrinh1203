import { existsSync } from 'node:fs';
import { z } from 'zod';
import {
  resolveStateStoreConfig,
  type StateStoreBackend,
} from '../modules/state-store/state-store.config.js';

// Load server/.env (Node >= 20.12 built-in). Variables already present in
// process.env (e.g. set by the test runner or the host) take precedence.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const DEFAULT_NODERED_INGEST_SECRET = 'neurolink-nodered-dev-secret';
const DEFAULT_LEDGER_HMAC_SECRET = 'neurolink-dev-ledger-hmac-secret-change-in-prod-32b';
const DEFAULT_PAYMENT_WEBHOOK_SECRET = 'neurolink-dev-webhook-hmac-secret-change-in-prod';

function boundedIntEnv(defaultValue: number, min: number, max: number) {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return defaultValue;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return value;
    return Math.min(max, Math.max(min, Math.trunc(parsed)));
  }, z.number().int().min(min).max(max).default(defaultValue));
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  CORS_ORIGINS: z
    .string()
    .default(
      'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:4173,http://127.0.0.1:4173',
    )
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(20).default(5),
  QEEG_SERVICE_URL: z.string().default('http://127.0.0.1:8001'),
  QEEG_INTERNAL_TOKEN: z.string().default(''),
  QEEG_ALLOW_TS_FALLBACK: z.enum(['true', 'false']).default('false'),
  WS_REQUIRE_ORIGIN: z.enum(['true', 'false']).default('false'),
  NODERED_URL: z.string().default('http://127.0.0.1:1880'),
  NODERED_INGEST_SECRET: z.string().min(8).default(DEFAULT_NODERED_INGEST_SECRET),
  LEDGER_HMAC_SECRET: z.string().min(16).default(DEFAULT_LEDGER_HMAC_SECRET),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).default(DEFAULT_PAYMENT_WEBHOOK_SECRET),
  ENABLE_SANDBOX_PAYMENTS: z
    .preprocess((value) => value === true || value === 'true', z.boolean())
    .default(false),
  VIETQR_BANK_BIN: z.string().default('970422'),
  VIETQR_BANK_NAME: z.string().default('MB Bank'),
  VIETQR_ACCOUNT_NO: z.string().default('0888999777'),
  VIETQR_ACCOUNT_NAME: z.string().default('CONG TY NEUROLINK VIET NAM'),
  VND_PER_CREDIT: z.coerce.number().int().positive().default(1000),
  STATE_STORE_BACKEND: z.string().optional(),
  STATE_STORE_POSTGRES_OPT_IN: z.string().optional(),
  STATE_STORE_SHADOW_LOG_LIMIT: z.string().optional(),
  DEVICE_HEARTBEAT_INTERVAL_MS: boundedIntEnv(10_000, 1_000, 60_000),
  DEVICE_OFFLINE_TTL_MS: boundedIntEnv(30_000, 3_000, 300_000),
  DEVICE_COMMAND_TIMEOUT_MS: boundedIntEnv(5_000, 500, 60_000),
  DEVICE_TTL_SWEEP_INTERVAL_MS: boundedIntEnv(5_000, 500, 60_000),
  DEVICE_IDEMPOTENT_MAX_RETRIES: boundedIntEnv(0, 0, 2),
});

export type Env = Omit<
  z.infer<typeof envSchema>,
  'STATE_STORE_BACKEND' | 'STATE_STORE_POSTGRES_OPT_IN' | 'STATE_STORE_SHADOW_LOG_LIMIT'
> & {
  STATE_STORE_BACKEND: StateStoreBackend;
  STATE_STORE_POSTGRES_OPT_IN: boolean;
  STATE_STORE_SHADOW_LOG_LIMIT: number;
};

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const data = parsed.data;
  const stateStoreConfig = resolveStateStoreConfig({
    NODE_ENV: data.NODE_ENV,
    DATABASE_URL: data.DATABASE_URL,
    STATE_STORE_BACKEND: data.STATE_STORE_BACKEND,
    STATE_STORE_POSTGRES_OPT_IN: data.STATE_STORE_POSTGRES_OPT_IN,
    STATE_STORE_SHADOW_LOG_LIMIT: data.STATE_STORE_SHADOW_LOG_LIMIT,
  });
  if (data.NODE_ENV === 'production') {
    const insecureSecrets: string[] = [];
    if (data.LEDGER_HMAC_SECRET === DEFAULT_LEDGER_HMAC_SECRET) {
      insecureSecrets.push('LEDGER_HMAC_SECRET');
    }
    if (data.PAYMENT_WEBHOOK_SECRET === DEFAULT_PAYMENT_WEBHOOK_SECRET) {
      insecureSecrets.push('PAYMENT_WEBHOOK_SECRET');
    }
    if (data.NODERED_INGEST_SECRET === DEFAULT_NODERED_INGEST_SECRET) {
      insecureSecrets.push('NODERED_INGEST_SECRET');
    }
    if (data.QEEG_INTERNAL_TOKEN.trim().length < 16) {
      insecureSecrets.push('QEEG_INTERNAL_TOKEN');
    }
    if (insecureSecrets.length > 0) {
      throw new Error(
        `Insecure default secret(s) detected in production: ${insecureSecrets.join(', ')}. Configure real production secrets before starting the server.`,
      );
    }
  }
  return {
    ...data,
    STATE_STORE_BACKEND: stateStoreConfig.backend,
    STATE_STORE_POSTGRES_OPT_IN: stateStoreConfig.postgresOptIn,
    STATE_STORE_SHADOW_LOG_LIMIT: stateStoreConfig.shadowLogLimitPerMinute,
  };
}

export const env = loadEnv();
export const isProduction = env.NODE_ENV === 'production';
