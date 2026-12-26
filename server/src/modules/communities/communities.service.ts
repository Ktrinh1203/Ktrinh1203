import { prisma } from '../../lib/prisma.js';
import { notFound } from '../../lib/errors.js';
import { assertVerifiedProfessional } from '../contributions/contributions.service.js';
import type {
  CommunityCategory,
  CommunityDomainRecord,
} from '../state-store/community.repository.js';
import { getCommunityRepository } from '../state-store/state-store.registry.js';

export type { CommunityCategory };

export interface CommunityRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  category: CommunityCategory;
  specialtyLabel: string;
  baseMembersCount: number;
  discussionsCount: number;
  activeProtocolsCount: number;
  isVerifiedOnly: boolean;
  leadInstitution: string;
  memberUsernames: Set<string>;
  memberUserIds: Set<string>;
}

export interface CommunityItemDto {
  id: string;
  code: string;
  name: string;
  description: string;
  category: CommunityCategory;
  specialtyLabel: string;
  membersCount: number;
  discussionsCount: number;
  activeProtocolsCount: number;
  isMember: boolean;
  isVerifiedOnly: boolean;
  leadInstitution: string;
}

export function resetCommunityStore() {
  getCommunityRepository().resetForTesting?.();
}

function isUserMember(
  rec: CommunityDomainRecord,
  user: { id: string; username: string },
): boolean {
  const lowerUsername = user.username.toLowerCase();
  return (
    rec.memberUserIds.includes(user.id) ||
    rec.memberUsernames.some((u) => u.toLowerCase() === lowerUsername)
  );
}

function toDto(
  rec: CommunityDomainRecord,
  user: { id: string; username: string },
): CommunityItemDto {
  return {
    id: rec.id,
    code: rec.code,
    name: rec.name,
    description: rec.description,
    category: rec.category,
    specialtyLabel: rec.specialtyLabel,
    membersCount: rec.baseMembersCount + rec.dynamicMembersCount,
    discussionsCount: rec.discussionsCount,
    activeProtocolsCount: rec.activeProtocolsCount,
    isMember: isUserMember(rec, user),
    isVerifiedOnly: rec.isVerifiedOnly,
    leadInstitution: rec.leadInstitution,
  };
}

/**
 * Lists all communities from the unified platform store for both General Mode and Professional Mode.
 */
export async function listCommunities(
  userId: string,
  query?: { category?: string; q?: string },
): Promise<CommunityItemDto[]> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  const repo = getCommunityRepository();
  const records = await repo.listAll(query);
  return records.map((rec) => toDto(rec, user));
}

/**
 * Joins a community.
 * SECURITY INVARIANT: If the community is a verified-only professional board (`isVerifiedOnly === true`),
 * the backend independently validates that the user holds a VERIFIED professional credential.
 */
export async function joinCommunity(
  communityId: string,
  userId: string,
): Promise<CommunityItemDto> {
  const repo = getCommunityRepository();
  const rec = await repo.findById(communityId);
  if (!rec) throw notFound('Cộng đồng / Hội đồng không tồn tại');

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  if (rec.isVerifiedOnly) {
    await assertVerifiedProfessional(userId);
  }

  const updated = await repo.addMember(communityId, {
    id: user.id,
    username: user.username,
  });
  return toDto(updated, user);
}

/**
 * Leaves a community.
 */
export async function leaveCommunity(
  communityId: string,
  userId: string,
): Promise<CommunityItemDto> {
  const repo = getCommunityRepository();
  const rec = await repo.findById(communityId);
  if (!rec) throw notFound('Cộng đồng / Hội đồng không tồn tại');

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound('User not found');

  const updated = await repo.removeMember(communityId, {
    id: user.id,
    username: user.username,
  });
  return toDto(updated, user);
}
