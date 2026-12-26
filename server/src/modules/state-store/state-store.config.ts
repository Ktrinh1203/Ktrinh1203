import type { PrismaClient } from '@prisma/client';

export type StateStoreBackend = 'json' | 'shadow_verify' | 'postgres';

export const VALID_STATE_STORE_BACKENDS = ['json', 'shadow_verify', 'postgres'] as const;

export interface StateStoreConfig {
  backend: StateStoreBackend;
  postgresOptIn: boolean;
  shadowLogLimitPerMinute: number;
  nodeEnv: string;
  databaseUrl: string;
}

export const REQUIRED_PHASE5A_TABLES = [
  'EegDataset',
  'ConsentPolicyVersion',
  'EegConsentGrant',
  'EegAccessAuditLog',
  'Community',
  'CommunityMember',
] as const;

export function resolveStateStoreConfig(
  raw: Record<string, string | undefined>,
): StateStoreConfig {
  const rawBackend = raw.STATE_STORE_BACKEND?.trim() ?? '';
  let backend: StateStoreBackend = 'json';
  if (rawBackend !== '') {
    if (!(VALID_STATE_STORE_BACKENDS as readonly string[]).includes(rawBackend)) {
      throw new Error(
        `INVALID_STATE_STORE_BACKEND: Unsupported STATE_STORE_BACKEND "${rawBackend}". Expected one of: ${VALID_STATE_STORE_BACKENDS.join(', ')}`,
      );
    }
    backend = rawBackend as StateStoreBackend;
  }

  const rawOptIn = raw.STATE_STORE_POSTGRES_OPT_IN?.trim() ?? '';
  let postgresOptIn = false;
  if (rawOptIn !== '') {
    if (rawOptIn === 'true') {
      postgresOptIn = true;
    } else if (rawOptIn === 'false') {
      postgresOptIn = false;
    } else {
      throw new Error(
        `INVALID_STATE_STORE_POSTGRES_OPT_IN: STATE_STORE_POSTGRES_OPT_IN must be "true" or "false", received "${rawOptIn}"`,
      );
    }
  }

  const rawShadowLimit = raw.STATE_STORE_SHADOW_LOG_LIMIT?.trim() ?? '';
  let shadowLogLimitPerMinute = 50;
  if (rawShadowLimit !== '') {
    if (!/^\d+$/.test(rawShadowLimit)) {
      throw new Error(
        `INVALID_STATE_STORE_SHADOW_LOG_LIMIT: STATE_STORE_SHADOW_LOG_LIMIT must be a positive integer between 1 and 1000, received "${rawShadowLimit}"`,
      );
    }
    const parsedLimit = Number(rawShadowLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 1000) {
      throw new Error(
        `INVALID_STATE_STORE_SHADOW_LOG_LIMIT: STATE_STORE_SHADOW_LOG_LIMIT must be between 1 and 1000, received "${rawShadowLimit}"`,
      );
    }
    shadowLogLimitPerMinute = parsedLimit;
  }

  const nodeEnv = raw.NODE_ENV?.trim() || 'development';
  const databaseUrl = raw.DATABASE_URL?.trim() || '';

  if (backend === 'postgres') {
    if (!postgresOptIn) {
      throw new Error(
        'POSTGRES_BACKEND_OPT_IN_REQUIRED: STATE_STORE_BACKEND=postgres requires STATE_STORE_POSTGRES_OPT_IN=true',
      );
    }
    if (nodeEnv === 'production') {
      throw new Error(
        'POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION: postgres backend cannot be enabled in production during Phase 5C',
      );
    }
    if (!databaseUrl) {
      throw new Error(
        'POSTGRES_DATABASE_URL_REQUIRED: DATABASE_URL must be configured when STATE_STORE_BACKEND=postgres',
      );
    }
  }

  if (backend === 'shadow_verify' && !databaseUrl) {
    throw new Error(
      'SHADOW_VERIFY_DATABASE_URL_REQUIRED: DATABASE_URL must be configured when STATE_STORE_BACKEND=shadow_verify',
    );
  }

  return {
    backend,
    postgresOptIn,
    shadowLogLimitPerMinute,
    nodeEnv,
    databaseUrl,
  };
}

export async function validateStateStoreStartup(
  prismaClient: PrismaClient,
  config: StateStoreConfig,
): Promise<{ backend: StateStoreBackend; verifiedTables: string[] }> {
  if (config.backend === 'json') {
    return { backend: 'json', verifiedTables: [] };
  }

  let rows: { tablename: string }[];
  try {
    rows = await prismaClient.$queryRawUnsafe<{ tablename: string }[]>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'database connection error';
    throw new Error(
      `STATE_STORE_SCHEMA_MISSING: Unable to verify Phase 5A PostgreSQL schema (${reason})`,
    );
  }

  const existing = new Set(rows.map((r) => r.tablename));
  const missing = REQUIRED_PHASE5A_TABLES.filter((tbl) => !existing.has(tbl));
  if (missing.length > 0) {
    throw new Error(
      `STATE_STORE_SCHEMA_MISSING: Missing required Phase 5A tables: ${missing.join(', ')}`,
    );
  }

  return {
    backend: config.backend,
    verifiedTables: [...REQUIRED_PHASE5A_TABLES],
  };
}
