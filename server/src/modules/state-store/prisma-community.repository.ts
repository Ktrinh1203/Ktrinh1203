import type {
  CommunityCategory as PrismaCommunityCategory,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { notFound } from '../../lib/errors.js';
import type {
  CommunityCategory,
  CommunityDomainRecord,
  ICommunityRepository,
} from './community.repository.js';

const DOMAIN_TO_PRISMA_CATEGORY: Record<CommunityCategory, PrismaCommunityCategory> = {
  clinical: 'CLINICAL',
  research: 'RESEARCH',
  patient: 'PATIENT',
  general: 'GENERAL',
};

const PRISMA_TO_DOMAIN_CATEGORY: Record<PrismaCommunityCategory, CommunityCategory> = {
  CLINICAL: 'clinical',
  RESEARCH: 'research',
  PATIENT: 'patient',
  GENERAL: 'general',
};

const COMMUNITY_INCLUDE = {
  members: {
    include: {
      user: { select: { id: true, username: true } },
    },
  },
} satisfies Prisma.CommunityInclude;

type CommunityWithMembers = Prisma.CommunityGetPayload<{
  include: typeof COMMUNITY_INCLUDE;
}>;

function mapCommunityRowToDomain(row: CommunityWithMembers): CommunityDomainRecord {
  const memberUsernames = row.members
    .map((m) => m.user.username.toLowerCase())
    .sort();
  const memberUserIds = row.members.map((m) => m.userId).sort();

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    category: PRISMA_TO_DOMAIN_CATEGORY[row.category],
    specialtyLabel: row.specialtyLabel,
    baseMembersCount: row.baseMembersCount,
    discussionsCount: row.discussionsCount,
    activeProtocolsCount: row.activeProtocolsCount,
    isVerifiedOnly: row.isVerifiedOnly,
    leadInstitution: row.leadInstitution,
    memberUsernames,
    memberUserIds,
    dynamicMembersCount: row.members.length,
  };
}

export class PrismaCommunityRepository implements ICommunityRepository {
  readonly adapterName = 'prisma';

  constructor(private readonly prismaClient: PrismaClient) {}

  async listAll(query?: { category?: string; q?: string }): Promise<CommunityDomainRecord[]> {
    const where: Prisma.CommunityWhereInput = {};

    if (query?.category && query.category !== 'all') {
      const mappedCategory =
        DOMAIN_TO_PRISMA_CATEGORY[query.category as CommunityCategory];
      if (!mappedCategory) {
        return [];
      }
      where.category = mappedCategory;
    }

    if (query?.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { specialtyLabel: { contains: q, mode: 'insensitive' } },
        { code: { contains: q, mode: 'insensitive' } },
      ];
    }

    const rows = await this.prismaClient.community.findMany({
      where,
      include: COMMUNITY_INCLUDE,
      orderBy: { id: 'asc' },
    });

    return rows.map(mapCommunityRowToDomain);
  }

  async findById(communityId: string): Promise<CommunityDomainRecord | null> {
    const row = await this.prismaClient.community.findUnique({
      where: { id: communityId },
      include: COMMUNITY_INCLUDE,
    });
    return row ? mapCommunityRowToDomain(row) : null;
  }

  async addMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord> {
    return this.prismaClient.$transaction(async (tx) => {
      const existing = await tx.community.findUnique({
        where: { id: communityId },
        select: { id: true },
      });
      if (!existing) {
        throw notFound('Cộng đồng / Hội đồng không tồn tại');
      }

      await tx.communityMember.upsert({
        where: {
          communityId_userId: { communityId, userId: user.id },
        },
        create: {
          communityId,
          userId: user.id,
          role: 'MEMBER',
        },
        update: {},
      });

      const updated = await tx.community.findUniqueOrThrow({
        where: { id: communityId },
        include: COMMUNITY_INCLUDE,
      });
      return mapCommunityRowToDomain(updated);
    });
  }

  async removeMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord> {
    return this.prismaClient.$transaction(async (tx) => {
      const existing = await tx.community.findUnique({
        where: { id: communityId },
        select: { id: true },
      });
      if (!existing) {
        throw notFound('Cộng đồng / Hội đồng không tồn tại');
      }

      await tx.communityMember.deleteMany({
        where: { communityId, userId: user.id },
      });

      const updated = await tx.community.findUniqueOrThrow({
        where: { id: communityId },
        include: COMMUNITY_INCLUDE,
      });
      return mapCommunityRowToDomain(updated);
    });
  }
}
