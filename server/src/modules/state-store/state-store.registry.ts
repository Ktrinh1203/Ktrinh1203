import type { PrismaClient } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import type { ICommunityRepository } from './community.repository.js';
import type { IEegDatasetRepository } from './eeg-dataset.repository.js';
import { JsonCommunityRepository } from './json-community.repository.js';
import { JsonEegDatasetRepository } from './json-eeg-dataset.repository.js';
import { PrismaCommunityRepository } from './prisma-community.repository.js';
import { PrismaEegDatasetRepository } from './prisma-eeg-dataset.repository.js';
import {
  ShadowVerificationTelemetry,
  ShadowVerifyingCommunityRepository,
  ShadowVerifyingEegDatasetRepository,
} from './shadow-verifier.js';
import {
  resolveStateStoreConfig,
  type StateStoreBackend,
  type StateStoreConfig,
} from './state-store.config.js';

export interface StateStoreBundle {
  mode: StateStoreBackend;
  eegRepo: IEegDatasetRepository;
  communityRepo: ICommunityRepository;
  shadowTelemetry: ShadowVerificationTelemetry;
}

export function createStateStoreBundle(opts: {
  config: StateStoreConfig;
  prismaClient: PrismaClient;
  jsonEegRepo?: JsonEegDatasetRepository;
  jsonCommunityRepo?: JsonCommunityRepository;
  shadowTelemetry?: ShadowVerificationTelemetry;
}): StateStoreBundle {
  const shadowTelemetry =
    opts.shadowTelemetry ??
    new ShadowVerificationTelemetry({
      maxLogsPerMinute: opts.config.shadowLogLimitPerMinute,
    });

  switch (opts.config.backend) {
    case 'json': {
      const jsonEeg = opts.jsonEegRepo ?? new JsonEegDatasetRepository();
      const jsonComm = opts.jsonCommunityRepo ?? new JsonCommunityRepository();
      return {
        mode: 'json',
        eegRepo: jsonEeg,
        communityRepo: jsonComm,
        shadowTelemetry,
      };
    }

    case 'postgres': {
      // 'postgres' mode: pure Prisma, ZERO Json*Repository instantiation and ZERO silent fallback
      const prismaEeg = new PrismaEegDatasetRepository(opts.prismaClient);
      const prismaComm = new PrismaCommunityRepository(opts.prismaClient);
      return {
        mode: 'postgres',
        eegRepo: prismaEeg,
        communityRepo: prismaComm,
        shadowTelemetry,
      };
    }

    case 'shadow_verify': {
      const jsonEeg = opts.jsonEegRepo ?? new JsonEegDatasetRepository();
      const jsonComm = opts.jsonCommunityRepo ?? new JsonCommunityRepository();
      const prismaEeg = new PrismaEegDatasetRepository(opts.prismaClient);
      const prismaComm = new PrismaCommunityRepository(opts.prismaClient);
      return {
        mode: 'shadow_verify',
        eegRepo: new ShadowVerifyingEegDatasetRepository(jsonEeg, prismaEeg, shadowTelemetry),
        communityRepo: new ShadowVerifyingCommunityRepository(
          jsonComm,
          prismaComm,
          shadowTelemetry,
        ),
        shadowTelemetry,
      };
    }

    default: {
      const exhaustiveCheck: never = opts.config.backend;
      throw new Error(
        `INVALID_STATE_STORE_BACKEND: Unsupported state store backend "${String(exhaustiveCheck)}"`,
      );
    }
  }
}

let defaultConfig: StateStoreConfig | null = null;
let defaultBundle: StateStoreBundle | null = null;
let testingBundleOverride: StateStoreBundle | null = null;

export function getStateStoreConfig(): StateStoreConfig {
  defaultConfig ??= resolveStateStoreConfig(process.env);
  return defaultConfig;
}

export function getStateStoreBundle(): StateStoreBundle {
  if (testingBundleOverride) {
    return testingBundleOverride;
  }
  defaultBundle ??= createStateStoreBundle({
    config: getStateStoreConfig(),
    prismaClient: prisma,
  });
  return defaultBundle;
}

export function getEegDatasetRepository(): IEegDatasetRepository {
  return getStateStoreBundle().eegRepo;
}

export function getCommunityRepository(): ICommunityRepository {
  return getStateStoreBundle().communityRepo;
}

export function getShadowTelemetry(): ShadowVerificationTelemetry {
  return getStateStoreBundle().shadowTelemetry;
}

export function setStateStoreBundleForTesting(bundle: StateStoreBundle | null): void {
  testingBundleOverride = bundle;
}
