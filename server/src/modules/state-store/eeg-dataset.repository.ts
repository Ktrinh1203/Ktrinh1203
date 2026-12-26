import { z } from 'zod';

export const DATASET_ID_FORMAT_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;

export const datasetIdSchema = z
  .string()
  .trim()
  .min(1, 'Mã bản ghi EEG (datasetId) không được để trống.')
  .max(80, 'Mã bản ghi EEG (datasetId) tối đa 80 ký tự.')
  .regex(DATASET_ID_FORMAT_REGEX, 'Mã bản ghi EEG (datasetId) không hợp lệ.');

export interface ConsentedProfessionalEntry {
  userId: string;
  username: string;
  displayName: string;
  title: string;
  specialty: string;
  grantedAt: string;
}

export interface EegAccessHistoryEntry {
  id: string;
  action: 'DATASET_REGISTERED' | 'CONSENT_GRANTED' | 'CONSENT_REVOKED' | 'DATASET_ACCESSED';
  actorUsername: string;
  actorDisplayName: string;
  targetProfessional?: string;
  timestamp: string;
  note: string;
}

export interface EegDatasetRecord {
  id: string;
  ownerId: string;
  ownerUsername: string;
  patientCode: string;
  title: string;
  date: string;
  duration: string;
  samplingRate: string;
  channelsCount: number;
  montage: string;
  filter: string;
  status: 'RAW_RECORDING' | 'REVIEW_PENDING' | 'ANALYZED' | 'ARCHIVED';
  clinicalNote: string;
  consentedProfessionals: ConsentedProfessionalEntry[];
  accessHistory: EegAccessHistoryEntry[];
}

export interface DatasetActorRef {
  id: string;
  username: string;
  displayName: string;
}

export interface CreateEegDatasetRepoInput {
  id: string;
  owner: DatasetActorRef;
  patientCode: string;
  title: string;
  date: string;
  recordedAt: Date | null;
  duration: string;
  samplingRate: string;
  channelsCount: number;
  montage: string;
  filter: string;
  status: 'RAW_RECORDING' | 'REVIEW_PENDING' | 'ANALYZED' | 'ARCHIVED';
  clinicalNote: string;
  registrationNote: string;
  registeredAt: Date;
  strictPersist?: boolean;
}

export interface RecordEegAccessRepoInput {
  datasetId: string;
  actor: DatasetActorRef;
  occurredAt: Date;
  note: string;
}

export interface GrantEegConsentRepoInput {
  datasetId: string;
  actor: DatasetActorRef;
  grantee: {
    id: string;
    username: string;
    displayName: string;
    title: string;
    specialty: string;
  };
  grantedAt: Date;
  note: string;
}

export interface RevokeEegConsentRepoInput {
  datasetId: string;
  actor: DatasetActorRef;
  professionalIdOrUsername: string;
  revokedAt: Date;
  note: string;
}

export interface IEegDatasetRepository {
  readonly adapterName: string;
  listByOwner(owner: { id: string; username: string }): Promise<EegDatasetRecord[]>;
  listAccessibleByProfessional(professional: {
    id: string;
    username: string;
  }): Promise<EegDatasetRecord[]>;
  findById(datasetId: string): Promise<EegDatasetRecord | null>;
  create(input: CreateEegDatasetRepoInput): Promise<EegDatasetRecord>;
  recordProfessionalAccess(input: RecordEegAccessRepoInput): Promise<EegDatasetRecord>;
  grantConsent(input: GrantEegConsentRepoInput): Promise<EegDatasetRecord>;
  revokeConsent(input: RevokeEegConsentRepoInput): Promise<EegDatasetRecord>;
  /**
   * Idempotent compensation used ONLY by non-transactional stores (e.g. JSON)
   * when downstream child persistence fails. Intentionally unimplemented on
   * PrismaEegDatasetRepository (PG uses a single atomic $transaction to avoid
   * EegAccessAuditLog onDelete: Restrict + trg_immutable_eeg_access_audit_log).
   */
  removeUnreferencedForCompensation?(input: {
    datasetId: string;
    ownerId: string;
  }): Promise<boolean>;
  resetForTesting?(): void;
}
