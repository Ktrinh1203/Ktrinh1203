import type { ClinicalCategory, NeuralLabel, PrismaClient } from '@prisma/client';
import type { IEegDatasetRepository } from '../state-store/eeg-dataset.repository.js';
import type { StateStoreBackend } from '../state-store/state-store.config.js';
import { getEegDatasetRepository } from '../state-store/state-store.registry.js';

export const TRAINING_ELIGIBILITY_POLICY_VERSION = 'nl-training-eligibility-v1';

export type TrainingModality = 'EEG' | 'ECG';

export type TrainingEligibilityExclusionCode =
  | 'UNVERIFIED_SAMPLE'
  | 'SELF_VERIFIED_SAMPLE'
  | 'MISSING_PROVENANCE'
  | 'INVALID_ENGINE_SOURCE'
  | 'MISSING_DATASET_PROVENANCE'
  | 'MISSING_SCHEMA_VERSION'
  | 'UNSUPPORTED_MODALITY'
  | 'INCOMPATIBLE_SCHEMA_VERSION'
  | 'INCOMPATIBLE_ENGINE_SCHEMA_PAIR'
  | 'CORRUPTED_SIGNAL_JSON'
  | 'INCOMPLETE_FEATURE_VECTOR'
  | 'INVALID_SPECTRAL_BANDS'
  | 'INVALID_BIOMARKERS'
  | 'INVALID_SIGNAL_METADATA'
  | 'CORRUPTED_WAVEFORM_PREVIEW'
  | 'INVALID_CATEGORY_LABEL_PAIR'
  | 'DEIDENTIFICATION_NOT_CONFIRMED'
  | 'CONSENT_NOT_GRANTED'
  | 'CONSENT_REVOKED'
  | 'CONSENT_EXPIRED'
  | 'CONSENT_METADATA_UNAVAILABLE';

export interface SupportedTrainingSchemaSpec {
  readonly modality: 'EEG';
  readonly engineSource: 'python_qeeg_service' | 'ts_dsp_fallback';
  readonly featureVectorLength: number;
  readonly minChannels: number;
}

/**
 * Canonical EEG training feature schemas.
 * Non-EEG modalities (e.g. ECG) are intentionally absent and fail closed.
 */
export const SUPPORTED_EEG_TRAINING_SCHEMAS: Readonly<
  Record<string, SupportedTrainingSchemaSpec>
> = {
  py_v1_6ch10_asym6_wpli6_glob8: {
    modality: 'EEG',
    engineSource: 'python_qeeg_service',
    featureVectorLength: 80,
    minChannels: 6,
  },
  ts_v1_6ch11_glob14: {
    modality: 'EEG',
    engineSource: 'ts_dsp_fallback',
    featureVectorLength: 80,
    minChannels: 6,
  },
};

export const ALLOWED_CATEGORY_LABELS: Readonly<
  Record<ClinicalCategory, readonly NeuralLabel[]>
> = {
  VASCULAR_STROKE: ['CONTROL', 'ISCHEMIC_STROKE', 'HEMORRHAGIC_STROKE'],
  EPILEPSY_ICU: ['CONTROL', 'EPILEPTIFORM_SLOWING'],
  SLEEP_COGNITIVE: ['CONTROL', 'COGNITIVE_FATIGUE'],
  HARDWARE_BCI: ['CONTROL', 'COGNITIVE_FATIGUE'],
};

export type ConsentEvaluationContext =
  | { status: 'ACTIVE'; scope: 'AI_TRAINING'; expiresAt: Date | null }
  | { status: 'REVOKED' }
  | { status: 'EXPIRED' }
  | { status: 'MISSING' }
  | { status: 'UNAVAILABLE'; reason: string };

export interface TrainingEligibilityCandidate {
  id: string;
  datasetId: string | null;
  uploaderId: string;
  verifiedById: string | null;
  subjectCode: string;
  clinicalCategory: ClinicalCategory | string;
  groundTruthLabel: NeuralLabel | string;
  samplingRateHz: number;
  channelsCount: number;
  montage: string;
  signalQualityScore: number;
  dar: number;
  bsi: number;
  tar: number;
  pri: number;
  wpli: number;
  spectralBandsJson: string;
  featureVectorJson: string;
  waveformPreviewJson: string;
  deidentifiedConfirmed: boolean;
  modality?: TrainingModality;
}

export interface TrainingEligibilityDecision {
  eligible: boolean;
  policyVersion: string;
  engineSource: string;
  featureSchemaVersion: string;
  reasons: TrainingEligibilityExclusionCode[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isFiniteUnitInterval(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function safeParseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

export function evaluateTrainingEligibility(
  candidate: TrainingEligibilityCandidate,
  consentContext: ConsentEvaluationContext,
  opts?: { datasetExists?: boolean; now?: Date },
): TrainingEligibilityDecision {
  const reasonSet = new Set<TrainingEligibilityExclusionCode>();
  const addReason = (code: TrainingEligibilityExclusionCode) => {
    reasonSet.add(code);
  };

  // 1. Modality
  const modality = candidate.modality ?? 'EEG';
  if (modality !== 'EEG') {
    addReason('UNSUPPORTED_MODALITY');
  }

  // 2. Peer Clinical Verification
  if (!candidate.verifiedById || candidate.verifiedById.trim().length === 0) {
    addReason('UNVERIFIED_SAMPLE');
  } else if (candidate.verifiedById === candidate.uploaderId) {
    addReason('SELF_VERIFIED_SAMPLE');
  }

  // 3. Provenance
  if (
    typeof candidate.montage !== 'string' ||
    candidate.montage.trim().length === 0 ||
    typeof candidate.subjectCode !== 'string' ||
    candidate.subjectCode.trim().length === 0
  ) {
    addReason('MISSING_PROVENANCE');
  }
  if (candidate.datasetId !== null && opts?.datasetExists === false) {
    addReason('MISSING_DATASET_PROVENANCE');
  }

  // 4. Engine & Schema (strictly parsed from spectralBandsJson._meta)
  let engineSource = 'legacy_unspecified';
  let featureSchemaVersion = 'legacy_unspecified';
  let schemaSpec: SupportedTrainingSchemaSpec | undefined;

  const parsedSpectral = safeParseJson(candidate.spectralBandsJson);
  if (!parsedSpectral.ok || !isPlainObject(parsedSpectral.value)) {
    addReason('CORRUPTED_SIGNAL_JSON');
    addReason('INVALID_SPECTRAL_BANDS');
    addReason('MISSING_PROVENANCE');
    addReason('MISSING_SCHEMA_VERSION');
  } else {
    const spectralObj = parsedSpectral.value;
    const rawMeta = isPlainObject(spectralObj._meta) ? spectralObj._meta : undefined;

    const rawEngine =
      typeof rawMeta?.engineSource === 'string' ? rawMeta.engineSource.trim() : '';
    const rawSchema =
      typeof rawMeta?.featureSchemaVersion === 'string'
        ? rawMeta.featureSchemaVersion.trim()
        : '';

    const isKnownEngine =
      rawEngine === 'python_qeeg_service' || rawEngine === 'ts_dsp_fallback';

    if (rawEngine.length === 0 || rawEngine === 'legacy_unspecified') {
      addReason('MISSING_PROVENANCE');
      engineSource = 'legacy_unspecified';
    } else if (!isKnownEngine) {
      addReason('INVALID_ENGINE_SOURCE');
      engineSource = rawEngine;
    } else {
      engineSource = rawEngine;
    }

    if (rawSchema.length === 0 || rawSchema === 'legacy_unspecified') {
      addReason('MISSING_SCHEMA_VERSION');
      featureSchemaVersion = 'legacy_unspecified';
    } else if (!Object.hasOwn(SUPPORTED_EEG_TRAINING_SCHEMAS, rawSchema)) {
      addReason('INCOMPATIBLE_SCHEMA_VERSION');
      featureSchemaVersion = rawSchema;
    } else {
      schemaSpec = SUPPORTED_EEG_TRAINING_SCHEMAS[rawSchema];
      featureSchemaVersion = rawSchema;
    }

    if (schemaSpec && isKnownEngine && rawEngine !== schemaSpec.engineSource) {
      addReason('INCOMPATIBLE_ENGINE_SCHEMA_PAIR');
    }

    // 5b. Spectral bands (delta, theta, alpha, beta)
    const { delta, theta, alpha, beta } = spectralObj;
    if (
      !isFiniteNonNegative(delta) ||
      !isFiniteNonNegative(theta) ||
      !isFiniteNonNegative(alpha) ||
      !isFiniteNonNegative(beta) ||
      delta + theta + alpha + beta <= 0
    ) {
      addReason('INVALID_SPECTRAL_BANDS');
    }
  }

  // 5a. Feature vector integrity
  const parsedFeatureVector = safeParseJson(candidate.featureVectorJson);
  if (!parsedFeatureVector.ok || !Array.isArray(parsedFeatureVector.value)) {
    addReason('CORRUPTED_SIGNAL_JSON');
  } else {
    const vec = parsedFeatureVector.value;
    const allFinite = vec.every((v) => typeof v === 'number' && Number.isFinite(v));
    const hasExpectedLength = schemaSpec
      ? vec.length === schemaSpec.featureVectorLength
      : vec.length >= 1;
    if (!allFinite || !hasExpectedLength) {
      addReason('INCOMPLETE_FEATURE_VECTOR');
    }
  }

  // 5c. Biomarkers
  if (
    !isFiniteNonNegative(candidate.dar) ||
    !isFiniteUnitInterval(candidate.bsi) ||
    !isFiniteNonNegative(candidate.tar) ||
    !isFiniteNonNegative(candidate.pri) ||
    !isFiniteUnitInterval(candidate.wpli)
  ) {
    addReason('INVALID_BIOMARKERS');
  }

  // 5d. Signal metadata
  const minChannels = schemaSpec?.minChannels ?? 6;
  if (
    !Number.isInteger(candidate.samplingRateHz) ||
    candidate.samplingRateHz <= 0 ||
    !Number.isInteger(candidate.channelsCount) ||
    candidate.channelsCount < minChannels ||
    typeof candidate.signalQualityScore !== 'number' ||
    !Number.isFinite(candidate.signalQualityScore) ||
    candidate.signalQualityScore <= 0 ||
    candidate.signalQualityScore > 1
  ) {
    addReason('INVALID_SIGNAL_METADATA');
  }

  // 5e. Waveform preview integrity
  const parsedWaveform = safeParseJson(candidate.waveformPreviewJson);
  if (!parsedWaveform.ok || !isPlainObject(parsedWaveform.value)) {
    addReason('CORRUPTED_WAVEFORM_PREVIEW');
  } else {
    const wp = parsedWaveform.value;
    const timeArr = wp.time;
    const channelsArr = wp.channels;
    const filteredObj = wp.filtered;

    const timeValid =
      Array.isArray(timeArr) &&
      timeArr.length > 0 &&
      timeArr.every((t) => typeof t === 'number' && Number.isFinite(t));

    const channelsValid =
      Array.isArray(channelsArr) &&
      channelsArr.length >= minChannels &&
      channelsArr.every((ch): ch is string => typeof ch === 'string' && ch.trim().length > 0);

    const filteredValid =
      timeValid &&
      channelsValid &&
      isPlainObject(filteredObj) &&
      channelsArr.every((ch) => {
        if (!Object.hasOwn(filteredObj, ch)) return false;
        const series = filteredObj[ch];
        return (
          Array.isArray(series) &&
          series.length === timeArr.length &&
          series.every((v) => typeof v === 'number' && Number.isFinite(v))
        );
      });

    if (!filteredValid) {
      addReason('CORRUPTED_WAVEFORM_PREVIEW');
    }
  }

  // 6. Category <-> Label consistency
  const allowedLabels = Object.hasOwn(ALLOWED_CATEGORY_LABELS, candidate.clinicalCategory)
    ? ALLOWED_CATEGORY_LABELS[candidate.clinicalCategory as ClinicalCategory]
    : undefined;
  if (!allowedLabels || !allowedLabels.includes(candidate.groundTruthLabel as NeuralLabel)) {
    addReason('INVALID_CATEGORY_LABEL_PAIR');
  }

  // 7. De-identification confirmation
  if (candidate.deidentifiedConfirmed !== true) {
    addReason('DEIDENTIFICATION_NOT_CONFIRMED');
  }

  // 8. Consent (FAIL CLOSED)
  const now = opts?.now ?? new Date();
  switch (consentContext.status) {
    case 'ACTIVE': {
      if (
        consentContext.scope !== 'AI_TRAINING' ||
        (consentContext.expiresAt !== null &&
          consentContext.expiresAt.getTime() <= now.getTime())
      ) {
        addReason('CONSENT_EXPIRED');
      }
      break;
    }
    case 'REVOKED':
      addReason('CONSENT_REVOKED');
      break;
    case 'EXPIRED':
      addReason('CONSENT_EXPIRED');
      break;
    case 'MISSING':
      addReason('CONSENT_NOT_GRANTED');
      break;
    case 'UNAVAILABLE':
      addReason('CONSENT_METADATA_UNAVAILABLE');
      break;
  }

  const reasons = Array.from(reasonSet);
  return {
    eligible: reasons.length === 0,
    policyVersion: TRAINING_ELIGIBILITY_POLICY_VERSION,
    engineSource,
    featureSchemaVersion,
    reasons,
  };
}

export async function resolveTrainingConsentContext(
  sample: { datasetId: string | null },
  opts: {
    backend: StateStoreBackend;
    prismaClient: PrismaClient;
    now?: Date;
    datasetRepo?: Pick<IEegDatasetRepository, 'findById'>;
  },
): Promise<{ consent: ConsentEvaluationContext; datasetExists?: boolean }> {
  if (sample.datasetId === null) {
    return {
      consent: {
        status: 'UNAVAILABLE',
        reason: 'NO_LINKED_DATASET_CONSENT_RECORD',
      },
    };
  }

  if (opts.backend !== 'postgres') {
    const repo = opts.datasetRepo ?? getEegDatasetRepository();
    const dataset = await repo.findById(sample.datasetId);
    return {
      datasetExists: Boolean(dataset),
      consent: {
        status: 'UNAVAILABLE',
        reason: 'JSON_MODE_LACKS_AI_TRAINING_CONSENT_SCOPE',
      },
    };
  }

  const now = opts.now ?? new Date();
  const dataset = await opts.prismaClient.eegDataset.findFirst({
    where: { id: sample.datasetId, deletedAt: null },
    select: { id: true },
  });

  if (!dataset) {
    return {
      datasetExists: false,
      consent: { status: 'MISSING' },
    };
  }

  const grants = await opts.prismaClient.eegConsentGrant.findMany({
    where: { datasetId: sample.datasetId, scope: 'AI_TRAINING' },
    orderBy: { grantedAt: 'desc' },
    select: { status: true, expiresAt: true },
  });

  const activeGrant = grants.find(
    (g) =>
      g.status === 'ACTIVE' &&
      (g.expiresAt === null || g.expiresAt.getTime() > now.getTime()),
  );
  if (activeGrant) {
    return {
      datasetExists: true,
      consent: {
        status: 'ACTIVE',
        scope: 'AI_TRAINING',
        expiresAt: activeGrant.expiresAt,
      },
    };
  }

  if (grants.some((g) => g.status === 'REVOKED')) {
    return {
      datasetExists: true,
      consent: { status: 'REVOKED' },
    };
  }

  if (
    grants.some(
      (g) =>
        g.status === 'EXPIRED' ||
        (g.status === 'ACTIVE' &&
          g.expiresAt !== null &&
          g.expiresAt.getTime() <= now.getTime()),
    )
  ) {
    return {
      datasetExists: true,
      consent: { status: 'EXPIRED' },
    };
  }

  return {
    datasetExists: true,
    consent: { status: 'MISSING' },
  };
}
