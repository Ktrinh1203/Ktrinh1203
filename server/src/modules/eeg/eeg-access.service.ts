import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { AppError, badRequest, notFound } from '../../lib/errors.js';
import { assertVerifiedProfessional } from '../contributions/contributions.service.js';
import {
  DATASET_ID_FORMAT_REGEX,
  datasetIdSchema,
  type ConsentedProfessionalEntry,
  type CreateEegDatasetRepoInput,
  type EegAccessHistoryEntry,
  type EegDatasetRecord,
  type IEegDatasetRepository,
} from '../state-store/eeg-dataset.repository.js';
import { PrismaEegDatasetRepository } from '../state-store/prisma-eeg-dataset.repository.js';
import {
  getEegDatasetRepository,
  getStateStoreBundle,
  getStateStoreConfig,
} from '../state-store/state-store.registry.js';

export { DATASET_ID_FORMAT_REGEX, datasetIdSchema };
export type {
  ConsentedProfessionalEntry,
  EegAccessHistoryEntry,
  EegDatasetRecord,
};

export function resetEegDatasetStore() {
  getEegDatasetRepository().resetForTesting?.();
}

export function isDataOwner(
  dataset: EegDatasetRecord,
  user: { id: string; username: string },
): boolean {
  return dataset.ownerId === user.id || dataset.ownerUsername === user.username;
}

export type DatasetReferencePolicy = 'OWNER_ONLY' | 'OWNER_OR_CONSENTED_VERIFIED_PRO';

export interface AssertDatasetReferenceOptions {
  datasetId: string;
  actorUserId: string;
  policy?: DatasetReferencePolicy;
  errorCode?: string;
  errorMessage?: string;
  tx?: Prisma.TransactionClient;
  lockForShare?: boolean;
  repository?: IEegDatasetRepository;
}

/**
 * Centralized application-level referential integrity & authorization validator
 * for any child entity referencing an EegDataset by datasetId.
 * Returns uniform 403 anti-enumeration error whether missing or unauthorized.
 */
export async function assertAuthorizedDatasetReference(
  options: AssertDatasetReferenceOptions,
): Promise<EegDatasetRecord> {
  const trimmed = options.datasetId.trim();
  if (!DATASET_ID_FORMAT_REGEX.test(trimmed)) {
    throw new AppError(400, 'INVALID_DATASET_ID', 'Mã bản ghi EEG (datasetId) không hợp lệ.');
  }

  const policy = options.policy ?? 'OWNER_ONLY';
  const errorCode = options.errorCode ?? 'DATASET_REFERENCE_FORBIDDEN';
  const errorMessage =
    options.errorMessage ??
    'Bản ghi EEG không tồn tại hoặc bạn không có quyền tham chiếu bản ghi này.';
  const db = options.tx ?? prisma;

  const actor = await db.user.findUnique({
    where: { id: options.actorUserId },
    select: { id: true, username: true },
  });
  if (!actor) {
    throw new AppError(403, errorCode, errorMessage);
  }

  const resolvedRepo = options.repository ?? getEegDatasetRepository();
  const isPgMode =
    getStateStoreBundle().mode === 'postgres' ||
    getStateStoreConfig().backend === 'postgres';

  let dataset: EegDatasetRecord | null;
  if (options.tx && resolvedRepo instanceof PrismaEegDatasetRepository) {
    dataset = await resolvedRepo.findByIdWithTransaction(options.tx, trimmed, {
      lockForShare: options.lockForShare ?? true,
    });
  } else if (options.tx && !options.repository && isPgMode) {
    dataset = await new PrismaEegDatasetRepository(prisma).findByIdWithTransaction(
      options.tx,
      trimmed,
      { lockForShare: options.lockForShare ?? true },
    );
  } else {
    dataset = await resolvedRepo.findById(trimmed);
  }

  if (!dataset) {
    throw new AppError(403, errorCode, errorMessage);
  }

  if (policy === 'OWNER_ONLY') {
    if (!isDataOwner(dataset, actor)) {
      throw new AppError(403, errorCode, errorMessage);
    }
    return dataset;
  }

  if (isDataOwner(dataset, actor)) {
    return dataset;
  }

  try {
    await assertVerifiedProfessional(options.actorUserId);
  } catch {
    throw new AppError(403, errorCode, errorMessage);
  }

  if (!hasActiveConsent(dataset, actor)) {
    throw new AppError(403, errorCode, errorMessage);
  }

  return dataset;
}

/**
 * Read-only dataset ownership check for Data Bank listing publication.
 * Does NOT log a DATASET_ACCESSED event.
 */
export async function assertDatasetOwnershipForListing(
  datasetId: string,
  authorId: string,
  options?: { tx?: Prisma.TransactionClient },
): Promise<void> {
  await assertAuthorizedDatasetReference({
    datasetId,
    actorUserId: authorId,
    policy: 'OWNER_ONLY',
    errorCode: 'DATA_OWNER_CONSENT_REQUIRED',
    errorMessage:
      'Chỉ chủ sở hữu dữ liệu gốc (hoặc người có đồng thuận hợp lệ) mới được phép đăng bán/công bố bộ dữ liệu EEG này.',
    tx: options?.tx,
    lockForShare: Boolean(options?.tx),
  });
}

function hasActiveConsent(
  dataset: EegDatasetRecord,
  professional: { id: string; username: string },
): boolean {
  return dataset.consentedProfessionals.some(
    (c) => c.userId === professional.id || c.username === professional.username,
  );
}

/**
 * Lists personal EEG datasets owned by the authenticated user (General Mode: My EEG).
 */
export async function getMyPersonalDatasets(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  const repo = getEegDatasetRepository();
  return repo.listByOwner({ id: user.id, username: user.username });
}

export interface PersonalDatasetCreateInput {
  title: string;
  duration?: string;
  samplingRate?: string;
  channelsCount?: number;
  montage?: string;
  filter?: string;
  clinicalNote?: string;
}

/**
 * Builds normalized personal EEG dataset repository input for reuse across
 * standard creation and atomic qEEG platform save transactions.
 */
export async function preparePersonalDatasetCreateInput(
  userId: string,
  input: PersonalDatasetCreateInput,
  opts?: { strictPersist?: boolean; tx?: Prisma.TransactionClient },
): Promise<CreateEegDatasetRepoInput> {
  const db = opts?.tx ?? prisma;
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  const now = new Date();
  const id = `rec-${randomUUID().slice(0, 8)}`;

  return {
    id,
    owner: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
    },
    patientCode: `BN-****${Math.floor(10 + Math.random() * 89)} (Ẩn danh)`,
    title: input.title.trim(),
    date: now.toLocaleDateString('vi-VN'),
    recordedAt: now,
    duration: input.duration || '15 phút 00 giây',
    samplingRate: input.samplingRate || '250 Hz',
    channelsCount: input.channelsCount ?? 8,
    montage: input.montage || 'Hệ thống quốc tế 10-20 (C3, C4, Cz, Fz, Pz, O1, O2)',
    filter: input.filter || '0.5 - 70 Hz · Notch 50 Hz',
    status: 'RAW_RECORDING',
    clinicalNote:
      input.clinicalNote ||
      'Bản ghi điện não đồ cá nhân mới tải lên. Chờ chủ sở hữu cấp quyền cho bác sĩ chuyên khoa đọc kết quả.',
    registrationNote: 'Người dùng tạo bản ghi EEG cá nhân (Mặc định khoá riêng tư 100%)',
    registeredAt: now,
    ...(opts?.strictPersist !== undefined ? { strictPersist: opts.strictPersist } : {}),
  };
}

/**
 * Registers a new personal EEG dataset record owned by the authenticated user.
 * Starts with zero consented professionals (explicit consent required before any professional can view).
 */
export async function createPersonalDataset(
  userId: string,
  input: PersonalDatasetCreateInput,
  opts?: { strictPersist?: boolean },
) {
  const repoInput = await preparePersonalDatasetCreateInput(userId, input, opts);
  return getEegDatasetRepository().create(repoInput);
}

/**
 * Idempotent compensation for non-transactional stores (e.g. JSON) when a downstream
 * save step fails after personal dataset creation.
 */
export async function compensateCreatedPersonalDataset(
  datasetId: string,
  ownerId: string,
): Promise<boolean> {
  return (
    (await getEegDatasetRepository().removeUnreferencedForCompensation?.({
      datasetId,
      ownerId,
    })) ?? false
  );
}

/**
 * Lists EEG datasets accessible in the Professional EEG Workspace.
 *
 * SECURITY INVARIANTS:
 * 1. Caller MUST be a verified professional (assertVerifiedProfessional).
 * 2. Professional status does NOT automatically grant access to every patient's EEG data.
 *    Only datasets where the data owner has explicitly granted consent to this professional
 *    (or datasets owned by the professional themselves) are returned.
 */
export async function getWorkspaceDatasetsForProfessional(userId: string) {
  // Independent backend verification check (ignores frontend mode state)
  await assertVerifiedProfessional(userId);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  const repo = getEegDatasetRepository();
  return repo.listAccessibleByProfessional({ id: user.id, username: user.username });
}

/**
 * Retrieves a single EEG dataset by ID, enforcing strict ownership or verified professional + explicit consent.
 */
export async function getDatasetByIdWithConsentCheck(datasetId: string, userId: string) {
  const repo = getEegDatasetRepository();
  const dataset = await repo.findById(datasetId);
  if (!dataset) throw notFound('Bản ghi EEG không tồn tại');

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  // 1. Data owner always has access to their own dataset
  if (isDataOwner(dataset, user)) {
    return dataset;
  }

  // 2. Non-owner MUST be a verified professional
  await assertVerifiedProfessional(userId);

  // 3. Verified professional MUST hold explicit data-owner consent for this specific dataset
  if (!hasActiveConsent(dataset, user)) {
    throw new AppError(
      403,
      'EEG_CONSENT_REQUIRED',
      'Trạng thái Chuyên gia không tự động cấp quyền xem mọi dữ liệu EEG của bệnh nhân. Bạn cần được chủ sở hữu dữ liệu cấp quyền (Data-Owner Consent) cho bản ghi này.',
    );
  }

  // Record access in immutable dataset history
  return repo.recordProfessionalAccess({
    datasetId,
    actor: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
    },
    occurredAt: new Date(),
    note: `Chuyên gia @${user.username} đã truy cập xem đạo trình EEG theo uỷ quyền`,
  });
}

/**
 * Grants explicit data-owner consent to a verified professional.
 * ONLY the dataset owner may grant consent.
 */
export async function grantDatasetConsent(
  datasetId: string,
  actorUserId: string,
  professionalUsernameOrId: string,
) {
  const repo = getEegDatasetRepository();
  const dataset = await repo.findById(datasetId);
  if (!dataset) throw notFound('Bản ghi EEG không tồn tại');

  const actor = await prisma.user.findUnique({ where: { id: actorUserId } });
  if (!actor) throw notFound('User not found');

  if (!isDataOwner(dataset, actor)) {
    throw new AppError(
      403,
      'ONLY_DATA_OWNER_CAN_MANAGE_CONSENT',
      'Chỉ chủ sở hữu dữ liệu EEG mới có quyền cấp hoặc thu hồi quyền truy cập của chuyên gia.',
    );
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    professionalUsernameOrId,
  );
  const targetUser = await prisma.user.findFirst({
    where: isUuid
      ? { id: professionalUsernameOrId }
      : { username: professionalUsernameOrId.toLowerCase() },
    include: {
      professionalProfiles: {
        where: { verificationStatus: 'VERIFIED' },
      },
    },
  });

  if (!targetUser) {
    throw notFound('Không tìm thấy tài khoản chuyên gia');
  }

  const verifiedProfile = targetUser.professionalProfiles[0];
  if (!verifiedProfile) {
    throw badRequest(
      'TARGET_NOT_VERIFIED_PROFESSIONAL: Chỉ có thể cấp quyền truy cập EEG cho Bác sĩ hoặc Nhà nghiên cứu đã được xác minh tích xanh.',
    );
  }

  if (hasActiveConsent(dataset, targetUser)) {
    return dataset;
  }

  return repo.grantConsent({
    datasetId,
    actor: {
      id: actor.id,
      username: actor.username,
      displayName: actor.displayName,
    },
    grantee: {
      id: targetUser.id,
      username: targetUser.username,
      displayName: targetUser.displayName,
      title: verifiedProfile.title,
      specialty: verifiedProfile.specialty,
    },
    grantedAt: new Date(),
    note: `Chủ sở hữu dữ liệu cấp quyền truy cập cho ${verifiedProfile.title} ${targetUser.displayName}`,
  });
}

/**
 * Revokes a professional's consent to access an EEG dataset.
 * ONLY the dataset owner may revoke consent.
 */
export async function revokeDatasetConsent(
  datasetId: string,
  actorUserId: string,
  professionalUsernameOrId: string,
) {
  const repo = getEegDatasetRepository();
  const dataset = await repo.findById(datasetId);
  if (!dataset) throw notFound('Bản ghi EEG không tồn tại');

  const actor = await prisma.user.findUnique({ where: { id: actorUserId } });
  if (!actor) throw notFound('User not found');

  if (!isDataOwner(dataset, actor)) {
    throw new AppError(
      403,
      'ONLY_DATA_OWNER_CAN_MANAGE_CONSENT',
      'Chỉ chủ sở hữu dữ liệu EEG mới có quyền thu hồi quyền truy cập của chuyên gia.',
    );
  }

  const targetLower = professionalUsernameOrId.toLowerCase();
  const removedTarget = dataset.consentedProfessionals.find(
    (c) =>
      c.userId === professionalUsernameOrId || c.username.toLowerCase() === targetLower,
  );

  if (!removedTarget) {
    return dataset;
  }

  return repo.revokeConsent({
    datasetId,
    actor: {
      id: actor.id,
      username: actor.username,
      displayName: actor.displayName,
    },
    professionalIdOrUsername: professionalUsernameOrId,
    revokedAt: new Date(),
    note: `Chủ sở hữu dữ liệu đã thu hồi quyền truy cập của @${removedTarget.username}`,
  });
}
