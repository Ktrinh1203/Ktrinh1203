import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { notFound } from '../../lib/errors.js';
import type {
  ConsentedProfessionalEntry,
  CreateEegDatasetRepoInput,
  EegAccessHistoryEntry,
  EegDatasetRecord,
  GrantEegConsentRepoInput,
  IEegDatasetRepository,
  RecordEegAccessRepoInput,
  RevokeEegConsentRepoInput,
} from './eeg-dataset.repository.js';

const LEGACY_POLICY_SUMMARY =
  'Baseline consent policy version representing clinical review consents migrated from server/storage/state/eeg_datasets.json.';

const LEGACY_POLICY_DOCUMENT_SHA256 = crypto
  .createHash('sha256')
  .update(
    `v1.0-legacy-json|Legacy JSON State Consent Policy (Pre-Phase 5 Migration)|${LEGACY_POLICY_SUMMARY}`,
    'utf8',
  )
  .digest('hex')
  .toLowerCase();

const LEGACY_POLICY_EFFECTIVE_FROM = new Date('2026-01-01T00:00:00.000Z');

const LEGACY_AUDIT_ACTIONS = new Set<string>([
  'DATASET_REGISTERED',
  'CONSENT_GRANTED',
  'CONSENT_REVOKED',
  'DATASET_ACCESSED',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseDurationSec(durationStr: string): number | null {
  const trimmed = durationStr.trim();
  const minsAndSecs = /^(\d+(?:\.\d+)?)\s*phút(?:\s+(\d+(?:\.\d+)?)\s*giây)?$/i.exec(trimmed);
  if (minsAndSecs && minsAndSecs[1]) {
    const mins = Number(minsAndSecs[1]);
    const secs = minsAndSecs[2] ? Number(minsAndSecs[2]) : 0;
    if (!Number.isFinite(mins) || !Number.isFinite(secs)) return null;
    return mins * 60 + secs;
  }

  const secsOnly = /^(\d+(?:\.\d+)?)\s*giây$/i.exec(trimmed);
  if (secsOnly && secsOnly[1]) {
    const secs = Number(secsOnly[1]);
    return Number.isFinite(secs) ? secs : null;
  }

  return null;
}

function parseSamplingRateHz(rateStr: string): number | null {
  const match = /^\s*(\d+)\s*Hz\s*$/i.exec(rateStr);
  if (!match || !match[1]) return null;
  const hz = Number(match[1]);
  return Number.isInteger(hz) && hz > 0 ? hz : null;
}

function buildDatasetInclude(now: Date) {
  return {
    owner: {
      select: { id: true, username: true, displayName: true },
    },
    consentGrants: {
      where: {
        status: 'ACTIVE' as const,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        granteeUser: {
          select: {
            id: true,
            username: true,
            displayName: true,
            professionalProfiles: {
              where: { verificationStatus: 'VERIFIED' as const },
              select: { title: true, specialty: true },
              take: 1,
            },
          },
        },
      },
      orderBy: { grantedAt: 'asc' as const },
    },
    accessAuditLogs: {
      orderBy: { occurredAt: 'desc' as const },
    },
  } satisfies Prisma.EegDatasetInclude;
}

type DatasetWithRelations = Prisma.EegDatasetGetPayload<{
  include: ReturnType<typeof buildDatasetInclude>;
}>;

function mapDatasetRowToDomain(row: DatasetWithRelations): EegDatasetRecord {
  const seenGranteeIds = new Set<string>();
  const consentedProfessionals: ConsentedProfessionalEntry[] = [];

  for (const grant of row.consentGrants) {
    const grantee = grant.granteeUser;
    if (!grantee || seenGranteeIds.has(grantee.id)) continue;
    seenGranteeIds.add(grantee.id);

    const verifiedProfile = grantee.professionalProfiles[0];
    consentedProfessionals.push({
      userId: grantee.id,
      username: grantee.username,
      displayName: grantee.displayName,
      title: grant.granteeTitleSnapshot ?? verifiedProfile?.title ?? '',
      specialty: grant.granteeSpecialtySnapshot ?? verifiedProfile?.specialty ?? '',
      grantedAt: grant.grantedAt.toISOString(),
    });
  }

  const accessHistory: EegAccessHistoryEntry[] = [];
  for (const log of row.accessAuditLogs) {
    if (!LEGACY_AUDIT_ACTIONS.has(log.action)) continue;
    const entry: EegAccessHistoryEntry = {
      id: log.legacyEntryId ?? log.id,
      action: log.action as EegAccessHistoryEntry['action'],
      actorUsername: log.actorUsernameSnapshot,
      actorDisplayName: log.actorDisplayNameSnapshot,
      timestamp: log.occurredAt.toISOString(),
      note: log.note,
    };
    if (log.targetLabelSnapshot) {
      entry.targetProfessional = log.targetLabelSnapshot;
    }
    accessHistory.push(entry);
  }

  return {
    id: row.id,
    ownerId: row.ownerId,
    ownerUsername: row.owner.username,
    patientCode: row.patientCode,
    title: row.title,
    date: row.displayDate,
    duration: row.durationLabel,
    samplingRate: row.samplingRateLabel,
    channelsCount: row.channelsCount,
    montage: row.montage,
    filter: row.filterConfig,
    status: row.status,
    clinicalNote: row.clinicalNote,
    consentedProfessionals,
    accessHistory,
  };
}

async function ensureDefaultPolicyVersion(tx: Prisma.TransactionClient) {
  return tx.consentPolicyVersion.upsert({
    where: { versionCode: 'v1.0-legacy-json' },
    create: {
      versionCode: 'v1.0-legacy-json',
      title: 'Legacy JSON State Consent Policy (Pre-Phase 5 Migration)',
      summary: LEGACY_POLICY_SUMMARY,
      documentSha256: LEGACY_POLICY_DOCUMENT_SHA256,
      effectiveFrom: LEGACY_POLICY_EFFECTIVE_FROM,
      isActive: true,
    },
    update: {},
    select: { id: true },
  });
}

export class PrismaEegDatasetRepository implements IEegDatasetRepository {
  readonly adapterName = 'prisma';

  constructor(private readonly prismaClient: PrismaClient) {}

  async listByOwner(owner: { id: string; username: string }): Promise<EegDatasetRecord[]> {
    const now = new Date();
    const rows = await this.prismaClient.eegDataset.findMany({
      where: {
        deletedAt: null,
        OR: [{ ownerId: owner.id }, { owner: { username: owner.username } }],
      },
      include: buildDatasetInclude(now),
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapDatasetRowToDomain);
  }

  async listAccessibleByProfessional(professional: {
    id: string;
    username: string;
  }): Promise<EegDatasetRecord[]> {
    const now = new Date();
    const rows = await this.prismaClient.eegDataset.findMany({
      where: {
        deletedAt: null,
        OR: [
          { ownerId: professional.id },
          { owner: { username: professional.username } },
          {
            consentGrants: {
              some: {
                granteeUserId: professional.id,
                status: 'ACTIVE',
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              },
            },
          },
        ],
      },
      include: buildDatasetInclude(now),
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapDatasetRowToDomain);
  }

  // Intentionally do NOT implement removeUnreferencedForCompensation on PrismaEegDatasetRepository:
  // PostgreSQL uses a single atomic $transaction in saveQeegAnalysisToPlatform because
  // EegAccessAuditLog enforces onDelete: Restrict + trg_immutable_eeg_access_audit_log.

  private async loadDatasetById(
    client: PrismaClient | Prisma.TransactionClient,
    datasetId: string,
  ): Promise<EegDatasetRecord | null> {
    const now = new Date();
    const row = await client.eegDataset.findFirst({
      where: { id: datasetId, deletedAt: null },
      include: buildDatasetInclude(now),
    });
    return row ? mapDatasetRowToDomain(row) : null;
  }

  async findById(datasetId: string): Promise<EegDatasetRecord | null> {
    return this.loadDatasetById(this.prismaClient, datasetId);
  }

  async findByIdWithTransaction(
    tx: Prisma.TransactionClient,
    datasetId: string,
    options?: { lockForShare?: boolean },
  ): Promise<EegDatasetRecord | null> {
    if (options?.lockForShare) {
      await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "EegDataset"
        WHERE id = ${datasetId} AND "deletedAt" IS NULL
        FOR SHARE
      `;
    }
    return this.loadDatasetById(tx, datasetId);
  }

  async createWithTransaction(
    tx: Prisma.TransactionClient,
    input: CreateEegDatasetRepoInput,
  ): Promise<EegDatasetRecord> {
    await tx.eegDataset.create({
      data: {
        id: input.id,
        ownerId: input.owner.id,
        patientCode: input.patientCode,
        title: input.title,
        recordedAt: input.recordedAt,
        displayDate: input.date,
        durationLabel: input.duration,
        durationSec: parseDurationSec(input.duration),
        samplingRateLabel: input.samplingRate,
        samplingRateHz: parseSamplingRateHz(input.samplingRate),
        channelsCount: input.channelsCount,
        montage: input.montage,
        filterConfig: input.filter,
        status: input.status,
        clinicalNote: input.clinicalNote,
        sourceOrigin: 'PLATFORM',
      },
    });

    await tx.eegAccessAuditLog.create({
      data: {
        legacyEntryId: `hist-${crypto.randomUUID().slice(0, 8)}`,
        datasetId: input.id,
        actorUserId: input.owner.id,
        actorUsernameSnapshot: input.owner.username,
        actorDisplayNameSnapshot: input.owner.displayName,
        action: 'DATASET_REGISTERED',
        note: input.registrationNote,
        occurredAt: input.registeredAt,
      },
    });

    const created = await tx.eegDataset.findUniqueOrThrow({
      where: { id: input.id },
      include: buildDatasetInclude(input.registeredAt),
    });
    return mapDatasetRowToDomain(created);
  }

  async create(input: CreateEegDatasetRepoInput): Promise<EegDatasetRecord> {
    return this.prismaClient.$transaction((tx) => this.createWithTransaction(tx, input));
  }

  async recordProfessionalAccess(input: RecordEegAccessRepoInput): Promise<EegDatasetRecord> {
    return this.prismaClient.$transaction(async (tx) => {
      const existing = await tx.eegDataset.findFirst({
        where: { id: input.datasetId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) {
        throw notFound('Bản ghi EEG không tồn tại');
      }

      await tx.eegAccessAuditLog.create({
        data: {
          legacyEntryId: `hist-${crypto.randomUUID().slice(0, 8)}`,
          datasetId: input.datasetId,
          actorUserId: input.actor.id,
          actorUsernameSnapshot: input.actor.username,
          actorDisplayNameSnapshot: input.actor.displayName,
          action: 'DATASET_ACCESSED',
          note: input.note,
          occurredAt: input.occurredAt,
        },
      });

      const updated = await tx.eegDataset.findUniqueOrThrow({
        where: { id: input.datasetId },
        include: buildDatasetInclude(input.occurredAt),
      });
      return mapDatasetRowToDomain(updated);
    });
  }

  async grantConsent(input: GrantEegConsentRepoInput): Promise<EegDatasetRecord> {
    return this.prismaClient.$transaction(async (tx) => {
      const dataset = await tx.eegDataset.findFirst({
        where: { id: input.datasetId, deletedAt: null },
        select: { id: true, ownerId: true },
      });
      if (!dataset) {
        throw notFound('Bản ghi EEG không tồn tại');
      }

      const policy = await ensureDefaultPolicyVersion(tx);

      const activeGrant = await tx.eegConsentGrant.findFirst({
        where: {
          datasetId: input.datasetId,
          granteeUserId: input.grantee.id,
          scope: 'CLINICAL_REVIEW',
          status: 'ACTIVE',
          OR: [{ expiresAt: null }, { expiresAt: { gt: input.grantedAt } }],
        },
        select: { id: true },
      });

      if (!activeGrant) {
        const createdGrant = await tx.eegConsentGrant.create({
          data: {
            datasetId: input.datasetId,
            ownerId: dataset.ownerId,
            granteeUserId: input.grantee.id,
            policyVersionId: policy.id,
            scope: 'CLINICAL_REVIEW',
            purpose: 'Clinical EEG review authorized by data owner',
            status: 'ACTIVE',
            grantedAt: input.grantedAt,
            granteeTitleSnapshot: input.grantee.title,
            granteeSpecialtySnapshot: input.grantee.specialty,
          },
        });

        await tx.eegAccessAuditLog.create({
          data: {
            legacyEntryId: `hist-${crypto.randomUUID().slice(0, 8)}`,
            datasetId: input.datasetId,
            actorUserId: input.actor.id,
            actorUsernameSnapshot: input.actor.username,
            actorDisplayNameSnapshot: input.actor.displayName,
            targetUserId: input.grantee.id,
            targetLabelSnapshot: `${input.grantee.displayName} (@${input.grantee.username})`,
            consentGrantId: createdGrant.id,
            action: 'CONSENT_GRANTED',
            note: input.note,
            occurredAt: input.grantedAt,
          },
        });
      }

      const updated = await tx.eegDataset.findUniqueOrThrow({
        where: { id: input.datasetId },
        include: buildDatasetInclude(input.grantedAt),
      });
      return mapDatasetRowToDomain(updated);
    });
  }

  async revokeConsent(input: RevokeEegConsentRepoInput): Promise<EegDatasetRecord> {
    return this.prismaClient.$transaction(async (tx) => {
      const dataset = await tx.eegDataset.findFirst({
        where: { id: input.datasetId, deletedAt: null },
        select: { id: true },
      });
      if (!dataset) {
        throw notFound('Bản ghi EEG không tồn tại');
      }

      const target = input.professionalIdOrUsername;
      const isUuid = UUID_RE.test(target);
      const activeGrants = await tx.eegConsentGrant.findMany({
        where: {
          datasetId: input.datasetId,
          status: 'ACTIVE',
          ...(isUuid
            ? {
                OR: [
                  { granteeUserId: target },
                  {
                    granteeUser: {
                      is: { username: { equals: target, mode: 'insensitive' } },
                    },
                  },
                ],
              }
            : {
                granteeUser: {
                  is: { username: { equals: target, mode: 'insensitive' } },
                },
              }),
        },
        include: {
          granteeUser: {
            select: { id: true, username: true, displayName: true },
          },
        },
      });

      if (activeGrants.length > 0) {
        await tx.eegConsentGrant.updateMany({
          where: { id: { in: activeGrants.map((g) => g.id) } },
          data: {
            status: 'REVOKED',
            revokedAt: input.revokedAt,
            revokedByUserId: input.actor.id,
          },
        });

        const primaryGrant = activeGrants[0]!;
        const targetLabel = primaryGrant.granteeUser
          ? `${primaryGrant.granteeUser.displayName} (@${primaryGrant.granteeUser.username})`
          : null;

        await tx.eegAccessAuditLog.create({
          data: {
            legacyEntryId: `hist-${crypto.randomUUID().slice(0, 8)}`,
            datasetId: input.datasetId,
            actorUserId: input.actor.id,
            actorUsernameSnapshot: input.actor.username,
            actorDisplayNameSnapshot: input.actor.displayName,
            targetUserId: primaryGrant.granteeUser?.id ?? null,
            targetLabelSnapshot: targetLabel,
            consentGrantId: primaryGrant.id,
            action: 'CONSENT_REVOKED',
            note: input.note,
            occurredAt: input.revokedAt,
          },
        });
      }

      const updated = await tx.eegDataset.findUniqueOrThrow({
        where: { id: input.datasetId },
        include: buildDatasetInclude(input.revokedAt),
      });
      return mapDatasetRowToDomain(updated);
    });
  }
}
