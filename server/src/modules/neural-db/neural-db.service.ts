import type {
  ClinicalCategory,
  DatasetSplit,
  NeuralLabel,
  Prisma,
  PrismaClient,
  Role,
} from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { AppError, notFound } from '../../lib/errors.js';
import { assertVerifiedProfessional } from '../contributions/contributions.service.js';
import {
  assertAuthorizedDatasetReference,
  type EegDatasetRecord,
} from '../eeg/eeg-access.service.js';
import {
  getStateStoreBundle,
  getStateStoreConfig,
} from '../state-store/state-store.registry.js';
import type { IEegDatasetRepository } from '../state-store/eeg-dataset.repository.js';
import type { StateStoreBackend } from '../state-store/state-store.config.js';
import { userSummarySelect } from '../users/users.select.js';
import type { CreateNeuralSampleInput } from './neural-db.schemas.js';
import {
  evaluateTrainingEligibility,
  resolveTrainingConsentContext,
  TRAINING_ELIGIBILITY_POLICY_VERSION,
} from './training-eligibility.policy.js';

export const NEURAL_LABEL_NUMERIC_MAP: Record<NeuralLabel, number> = {
  CONTROL: 0,
  ISCHEMIC_STROKE: 1,
  HEMORRHAGIC_STROKE: 2,
  EPILEPTIFORM_SLOWING: 3,
  COGNITIVE_FATIGUE: 4,
};

export const neuralSampleInclude = {
  uploader: { select: userSummarySelect },
  verifiedBy: { select: userSummarySelect },
} satisfies Prisma.NeuralTrainingSampleInclude;

export const neuralSampleCompactSelect = {
  id: true,
  datasetId: true,
  uploaderId: true,
  subjectCode: true,
  clinicalCategory: true,
  groundTruthLabel: true,
  split: true,
  samplingRateHz: true,
  channelsCount: true,
  montage: true,
  signalQualityScore: true,
  dar: true,
  bsi: true,
  tar: true,
  pri: true,
  wpli: true,
  tpaLockoutTriggered: true,
  spectralBandsJson: true,
  verifiedById: true,
  deidentifiedConfirmed: true,
  createdAt: true,
  uploader: { select: userSummarySelect },
  verifiedBy: { select: userSummarySelect },
} satisfies Prisma.NeuralTrainingSampleSelect;

type NeuralSampleCompactRow = Prisma.NeuralTrainingSampleGetPayload<{
  select: typeof neuralSampleCompactSelect;
}>;

type NeuralSampleRow = Prisma.NeuralTrainingSampleGetPayload<{
  include: typeof neuralSampleInclude;
}>;

type NeuralSampleFormattableRow = NeuralSampleCompactRow & {
  featureVectorJson?: string | null;
  waveformPreviewJson?: string | null;
};

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

type EngineSourceValue = 'python_qeeg_service' | 'ts_dsp_fallback' | 'legacy_unspecified';

const VALID_ENGINE_SOURCES = new Set<string>([
  'python_qeeg_service',
  'ts_dsp_fallback',
  'legacy_unspecified',
]);

interface ParsedSpectralBandsWithMeta {
  delta?: number;
  theta?: number;
  alpha?: number;
  beta?: number;
  _meta?: {
    engineSource?: unknown;
    featureSchemaVersion?: unknown;
  };
}

export function formatNeuralSample(row: NeuralSampleRow | NeuralSampleFormattableRow) {
  const parsedBands = safeJsonParse<ParsedSpectralBandsWithMeta>(row.spectralBandsJson, {});
  const rawEngineSource = parsedBands._meta?.engineSource;
  const engineSource: EngineSourceValue =
    typeof rawEngineSource === 'string' && VALID_ENGINE_SOURCES.has(rawEngineSource)
      ? (rawEngineSource as EngineSourceValue)
      : 'legacy_unspecified';
  const rawSchemaVersion = parsedBands._meta?.featureSchemaVersion;
  const featureSchemaVersion =
    typeof rawSchemaVersion === 'string' && rawSchemaVersion.trim().length > 0
      ? rawSchemaVersion.trim()
      : 'legacy_unspecified';

  const spectralBands = {
    delta: typeof parsedBands.delta === 'number' && Number.isFinite(parsedBands.delta) ? parsedBands.delta : 0.25,
    theta: typeof parsedBands.theta === 'number' && Number.isFinite(parsedBands.theta) ? parsedBands.theta : 0.25,
    alpha: typeof parsedBands.alpha === 'number' && Number.isFinite(parsedBands.alpha) ? parsedBands.alpha : 0.25,
    beta: typeof parsedBands.beta === 'number' && Number.isFinite(parsedBands.beta) ? parsedBands.beta : 0.25,
  };

  return {
    id: row.id,
    datasetId: row.datasetId,
    uploaderId: row.uploaderId,
    subjectCode: row.subjectCode,
    clinicalCategory: row.clinicalCategory,
    groundTruthLabel: row.groundTruthLabel,
    split: row.split,
    samplingRateHz: row.samplingRateHz,
    channelsCount: row.channelsCount,
    montage: row.montage,
    signalQualityScore: row.signalQualityScore,
    dar: row.dar,
    bsi: row.bsi,
    tar: row.tar,
    pri: row.pri,
    wpli: row.wpli,
    tpaLockoutTriggered: row.tpaLockoutTriggered,
    engineSource,
    featureSchemaVersion,
    spectralBands,
    featureVector: row.featureVectorJson
      ? safeJsonParse<number[]>(row.featureVectorJson, [])
      : [],
    waveformPreview: row.waveformPreviewJson
      ? safeJsonParse(row.waveformPreviewJson, {
          time: [] as number[],
          channels: [] as string[],
          filtered: {} as Record<string, number[]>,
        })
      : {
          time: [] as number[],
          channels: [] as string[],
          filtered: {} as Record<string, number[]>,
        },
    verifiedById: row.verifiedById,
    deidentifiedConfirmed: row.deidentifiedConfirmed,
    createdAt: row.createdAt,
    uploader: row.uploader,
    verifiedBy: row.verifiedBy,
  };
}

async function isVerifiedOrAdmin(userId: string, userRole?: Role): Promise<boolean> {
  if (userRole === 'ADMIN') return true;
  const verifiedProfile = await prisma.professionalProfile.findFirst({
    where: {
      userId,
      verificationStatus: 'VERIFIED',
    },
    select: { id: true },
  });
  return Boolean(verifiedProfile);
}

export async function getNeuralDbStats(requesterId: string, requesterRole?: Role) {
  if (requesterRole !== 'ADMIN') {
    await assertVerifiedProfessional(requesterId);
  }
  const [totalSamples, verifiedSamples, byLabelRows, byCategoryRows, bySplitRows, avgAgg] =
    await Promise.all([
      prisma.neuralTrainingSample.count(),
      prisma.neuralTrainingSample.count({ where: { verifiedById: { not: null } } }),
      prisma.neuralTrainingSample.groupBy({
        by: ['groundTruthLabel'],
        _count: { _all: true },
      }),
      prisma.neuralTrainingSample.groupBy({
        by: ['clinicalCategory'],
        _count: { _all: true },
      }),
      prisma.neuralTrainingSample.groupBy({
        by: ['split'],
        _count: { _all: true },
      }),
      prisma.neuralTrainingSample.aggregate({
        _avg: { dar: true, bsi: true, tar: true, wpli: true },
      }),
    ]);

  const byLabel: Record<NeuralLabel, number> = {
    CONTROL: 0,
    ISCHEMIC_STROKE: 0,
    HEMORRHAGIC_STROKE: 0,
    EPILEPTIFORM_SLOWING: 0,
    COGNITIVE_FATIGUE: 0,
  };
  for (const r of byLabelRows) {
    byLabel[r.groundTruthLabel] = r._count._all;
  }

  const byCategory: Record<ClinicalCategory, number> = {
    VASCULAR_STROKE: 0,
    EPILEPSY_ICU: 0,
    SLEEP_COGNITIVE: 0,
    HARDWARE_BCI: 0,
  };
  for (const r of byCategoryRows) {
    byCategory[r.clinicalCategory] = r._count._all;
  }

  const bySplit: Record<DatasetSplit, number> = {
    TRAIN: 0,
    VALIDATION: 0,
    TEST: 0,
    EXTERNAL_HOLDOUT: 0,
  };
  for (const r of bySplitRows) {
    bySplit[r.split] = r._count._all;
  }

  const round3 = (n: number | null | undefined) => Math.round((n ?? 0) * 1000) / 1000;

  return {
    totalSamples,
    verifiedSamples,
    byLabel,
    byCategory,
    bySplit,
    averages: {
      dar: round3(avgAgg._avg.dar),
      bsi: round3(avgAgg._avg.bsi),
      tar: round3(avgAgg._avg.tar),
      wpli: round3(avgAgg._avg.wpli),
    },
  };
}

export async function listNeuralSamples(
  requesterId: string,
  requesterRole: Role,
  filters: {
    clinicalCategory?: ClinicalCategory;
    groundTruthLabel?: NeuralLabel;
    split?: DatasetSplit;
    verifiedOnly?: boolean;
    compact?: boolean;
  },
) {
  const canViewAll = await isVerifiedOrAdmin(requesterId, requesterRole);
  const where: Prisma.NeuralTrainingSampleWhereInput = {
    ...(canViewAll ? {} : { uploaderId: requesterId }),
    ...(filters.clinicalCategory ? { clinicalCategory: filters.clinicalCategory } : {}),
    ...(filters.groundTruthLabel ? { groundTruthLabel: filters.groundTruthLabel } : {}),
    ...(filters.split ? { split: filters.split } : {}),
    ...(filters.verifiedOnly ? { verifiedById: { not: null } } : {}),
  };

  const rows = filters.compact
    ? await prisma.neuralTrainingSample.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: neuralSampleCompactSelect,
      })
    : await prisma.neuralTrainingSample.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: neuralSampleInclude,
      });

  return rows.map(formatNeuralSample);
}

export async function getNeuralSampleById(
  requesterId: string,
  sampleId: string,
  requesterRole?: Role | string,
) {
  const row = await prisma.neuralTrainingSample.findUnique({
    where: { id: sampleId },
    include: neuralSampleInclude,
  });
  if (!row) throw notFound('Mẫu dữ liệu sóng não không tồn tại');
  if (row.uploaderId !== requesterId && requesterRole !== 'ADMIN') {
    await assertVerifiedProfessional(requesterId);
  }
  return formatNeuralSample(row);
}

const DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function findRecentDuplicateNeuralSample(
  db: PrismaClient | Prisma.TransactionClient,
  uploaderId: string,
  input: Pick<
    CreateNeuralSampleInput,
    'subjectCode' | 'clinicalCategory' | 'groundTruthLabel' | 'dar' | 'bsi' | 'tar'
  >,
) {
  const normalizedSubjectCode = input.subjectCode.trim().toLowerCase();
  const roundedDar = Math.round(input.dar * 1000);
  const roundedBsi = Math.round(input.bsi * 1000);
  const roundedTar = Math.round(input.tar * 1000);
  const recentCutoff = new Date(Date.now() - DEDUP_WINDOW_MS);

  const recentCandidates = await db.neuralTrainingSample.findMany({
    where: {
      uploaderId,
      clinicalCategory: input.clinicalCategory,
      groundTruthLabel: input.groundTruthLabel,
      createdAt: { gte: recentCutoff },
    },
    orderBy: { createdAt: 'desc' },
    take: 25,
    include: neuralSampleInclude,
  });

  return (
    recentCandidates.find((existing) => {
      const sameSubject =
        normalizedSubjectCode.length > 0 &&
        existing.subjectCode.trim().toLowerCase() === normalizedSubjectCode;
      const sameDar = Math.round(existing.dar * 1000) === roundedDar;
      const sameBsi = Math.round(existing.bsi * 1000) === roundedBsi;
      const sameTar = Math.round(existing.tar * 1000) === roundedTar;

      return (sameSubject && sameDar && sameBsi) || (sameDar && sameBsi && sameTar);
    }) ?? null
  );
}

export interface CreateNeuralSampleOptions {
  tx?: Prisma.TransactionClient;
  validatedDataset?: EegDatasetRecord;
  skipDedup?: boolean;
}

export async function createNeuralSample(
  uploaderId: string,
  input: CreateNeuralSampleInput,
  options?: CreateNeuralSampleOptions,
) {
  const requestedDatasetId = input.datasetId ?? null;

  const insertSample = async (db: PrismaClient | Prisma.TransactionClient) => {
    if (!options?.skipDedup) {
      const duplicate = await findRecentDuplicateNeuralSample(db, uploaderId, input);
      if (duplicate) {
        return formatNeuralSample(duplicate);
      }
    }

    const engineSource: EngineSourceValue = input.engineSource ?? 'legacy_unspecified';
    const featureSchemaVersion = input.featureSchemaVersion?.trim() || 'legacy_unspecified';

    const row = await db.neuralTrainingSample.create({
      data: {
        datasetId: requestedDatasetId,
        uploaderId,
        subjectCode: input.subjectCode,
        clinicalCategory: input.clinicalCategory,
        groundTruthLabel: input.groundTruthLabel,
        split: input.split,
        samplingRateHz: input.samplingRateHz,
        channelsCount: input.channelsCount,
        montage: input.montage,
        signalQualityScore: input.signalQualityScore,
        dar: input.dar,
        bsi: input.bsi,
        tar: input.tar,
        pri: input.pri,
        wpli: input.wpli,
        tpaLockoutTriggered: input.tpaLockoutTriggered,
        spectralBandsJson: JSON.stringify({
          ...input.spectralBands,
          _meta: { engineSource, featureSchemaVersion },
        }),
        featureVectorJson: JSON.stringify(input.featureVector),
        waveformPreviewJson: JSON.stringify(input.waveformPreview),
        deidentifiedConfirmed: input.deidentifiedConfirmed,
      },
      include: neuralSampleInclude,
    });

    return formatNeuralSample(row);
  };

  if (options?.tx) {
    if (
      requestedDatasetId !== null &&
      (!options.validatedDataset || options.validatedDataset.id !== requestedDatasetId)
    ) {
      await assertAuthorizedDatasetReference({
        datasetId: requestedDatasetId,
        actorUserId: uploaderId,
        tx: options.tx,
        lockForShare: true,
      });
    }
    return insertSample(options.tx);
  }

  if (requestedDatasetId !== null) {
    const isPgMode =
      getStateStoreBundle().mode === 'postgres' ||
      getStateStoreConfig().backend === 'postgres';

    if (isPgMode) {
      return prisma.$transaction(async (tx) => {
        if (!options?.validatedDataset || options.validatedDataset.id !== requestedDatasetId) {
          await assertAuthorizedDatasetReference({
            datasetId: requestedDatasetId,
            actorUserId: uploaderId,
            tx,
            lockForShare: true,
          });
        }
        return insertSample(tx);
      });
    }

    if (!options?.validatedDataset || options.validatedDataset.id !== requestedDatasetId) {
      await assertAuthorizedDatasetReference({
        datasetId: requestedDatasetId,
        actorUserId: uploaderId,
      });
    }
  }

  return insertSample(prisma);
}

export async function verifyNeuralSample(
  verifierId: string,
  sampleId: string,
  input: { groundTruthLabel?: NeuralLabel; split?: DatasetSplit },
) {
  await assertVerifiedProfessional(verifierId);

  const existing = await prisma.neuralTrainingSample.findUnique({ where: { id: sampleId } });
  if (!existing) throw notFound('Mẫu dữ liệu Neural DB không tồn tại');

  if (existing.uploaderId === verifierId) {
    throw new AppError(
      403,
      'SELF_VERIFICATION_PROHIBITED',
      'Không thể tự xác minh mẫu dữ liệu do chính bạn tải lên',
    );
  }

  const updated = await prisma.neuralTrainingSample.update({
    where: { id: sampleId },
    data: {
      verifiedById: verifierId,
      ...(input.groundTruthLabel ? { groundTruthLabel: input.groundTruthLabel } : {}),
      ...(input.split ? { split: input.split } : {}),
    },
    include: neuralSampleInclude,
  });

  return formatNeuralSample(updated);
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export interface ExportNeuralDatasetDeps {
  prismaClient?: PrismaClient;
  backend?: StateStoreBackend;
  now?: Date;
  datasetRepo?: Pick<IEegDatasetRepository, 'findById'>;
}

export async function exportNeuralDataset(
  requesterId: string,
  requesterRole: Role,
  params: {
    format: 'csv' | 'jsonl';
    clinicalCategory?: ClinicalCategory;
    split?: DatasetSplit;
    schemaVersion?: string;
  },
  deps?: ExportNeuralDatasetDeps,
) {
  const db = deps?.prismaClient ?? prisma;

  if (requesterRole !== 'ADMIN') {
    if (deps?.prismaClient) {
      const verifiedProfile = await db.professionalProfile.findFirst({
        where: {
          userId: requesterId,
          verificationStatus: 'VERIFIED',
        },
        select: { id: true },
      });
      if (!verifiedProfile) {
        throw new AppError(
          403,
          'PROFESSIONAL_VERIFICATION_REQUIRED',
          'Chương trình Khen thưởng Đóng góp Chuyên môn chỉ dành cho Bác sĩ và Nhà nghiên cứu đã được xác minh tích xanh.',
        );
      }
    } else {
      await assertVerifiedProfessional(requesterId);
    }
  }

  const rows = await db.neuralTrainingSample.findMany({
    where: {
      ...(params.clinicalCategory ? { clinicalCategory: params.clinicalCategory } : {}),
      ...(params.split ? { split: params.split } : {}),
    },
    orderBy: { createdAt: 'asc' },
    include: neuralSampleInclude,
  });

  const bundle = getStateStoreBundle();
  const configBackend = getStateStoreConfig().backend;
  const backend = deps?.backend ?? (bundle.mode !== 'json' ? bundle.mode : configBackend);
  const datasetRepo = deps?.datasetRepo ?? bundle.eegRepo;
  const now = deps?.now ?? new Date();

  const eligibleCandidateRows: NeuralSampleRow[] = [];
  let excludedCount = 0;
  const exclusionCounts: Record<string, number> = {};

  for (const row of rows) {
    const { consent, datasetExists } = await resolveTrainingConsentContext(
      { datasetId: row.datasetId },
      { backend, prismaClient: db, now, datasetRepo },
    );
    const decision = evaluateTrainingEligibility(row, consent, {
      datasetExists,
      now,
    });
    if (decision.eligible) {
      eligibleCandidateRows.push(row);
    } else {
      excludedCount += 1;
      for (const reason of decision.reasons) {
        exclusionCounts[reason] = (exclusionCounts[reason] ?? 0) + 1;
      }
    }
  }

  const allEligibleFormatted = eligibleCandidateRows.map(formatNeuralSample);
  const schemaFilter = params.schemaVersion?.trim();
  const eligibleRows = schemaFilter
    ? allEligibleFormatted.filter((s) => s.featureSchemaVersion === schemaFilter)
    : allEligibleFormatted;

  const distinctSchemas = Array.from(new Set(eligibleRows.map((s) => s.featureSchemaVersion)));
  const hasMixedSchemas = distinctSchemas.length > 1;
  const exclusionSummary = Object.entries(exclusionCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, count]) => `${code}:${count}`)
    .join(',');
  const eligibilityMeta = {
    policyVersion: TRAINING_ELIGIBILITY_POLICY_VERSION,
    enforced: true as const,
    eligibleCount: eligibleRows.length,
    excludedCount,
    exclusionSummary,
  };

  if (params.format === 'jsonl') {
    const lines = eligibleRows.map((s) =>
      JSON.stringify({
        id: s.id,
        subjectCode: s.subjectCode,
        clinicalCategory: s.clinicalCategory,
        groundTruthLabel: s.groundTruthLabel,
        labelId: NEURAL_LABEL_NUMERIC_MAP[s.groundTruthLabel],
        split: s.split,
        verified: Boolean(s.verifiedById),
        samplingRateHz: s.samplingRateHz,
        channelsCount: s.channelsCount,
        engineSource: s.engineSource,
        featureSchemaVersion: s.featureSchemaVersion,
        biomarkers: {
          dar: s.dar,
          bsi: s.bsi,
          tar: s.tar,
          pri: s.pri,
          wpli: s.wpli,
          tpaLockoutTriggered: s.tpaLockoutTriggered,
        },
        spectralBands: s.spectralBands,
        featureVector: s.featureVector,
      }),
    );
    return {
      contentType: 'application/x-ndjson; charset=utf-8',
      filename: 'neurolink_neural_db.jsonl',
      body: lines.join('\n') + (lines.length ? '\n' : ''),
      distinctSchemas,
      hasMixedSchemas,
      eligibilityMeta,
    };
  }

  const maxFeatures = Math.max(
    80,
    ...eligibleRows.map((s) => (Array.isArray(s.featureVector) ? s.featureVector.length : 0)),
  );
  const featureHeaders = Array.from({ length: maxFeatures }, (_, i) => `f${i}`);
  const header = [
    'sample_id',
    'subject_code',
    'clinical_category',
    'ground_truth_label',
    'label_id',
    'split',
    'verified',
    'dar',
    'bsi',
    'tar',
    'pri',
    'wpli',
    'tpa_lockout',
    'engine_source',
    'feature_schema_version',
    ...featureHeaders,
  ].join(',');

  const csvLines = [header];
  for (const s of eligibleRows) {
    const vec = Array.from({ length: maxFeatures }, (_, idx) => {
      const val = s.featureVector[idx];
      return typeof val === 'number' && Number.isFinite(val) ? val : 0;
    });
    const cells: (string | number | boolean)[] = [
      s.id,
      s.subjectCode,
      s.clinicalCategory,
      s.groundTruthLabel,
      NEURAL_LABEL_NUMERIC_MAP[s.groundTruthLabel],
      s.split,
      Boolean(s.verifiedById),
      s.dar,
      s.bsi,
      s.tar,
      s.pri,
      s.wpli,
      s.tpaLockoutTriggered,
      s.engineSource,
      s.featureSchemaVersion,
      ...vec,
    ];
    csvLines.push(cells.map(escapeCsvCell).join(','));
  }

  return {
    contentType: 'text/csv; charset=utf-8',
    filename: 'neurolink_neural_db.csv',
    body: csvLines.join('\n') + '\n',
    distinctSchemas,
    hasMixedSchemas,
    eligibilityMeta,
  };
}
