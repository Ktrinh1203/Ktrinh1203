export type CommunityCategory = 'clinical' | 'research' | 'patient' | 'general';

export interface CommunityDomainRecord {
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
  memberUsernames: string[];
  memberUserIds: string[];
  dynamicMembersCount: number;
}

export interface ICommunityRepository {
  readonly adapterName: string;
  listAll(query?: { category?: string; q?: string }): Promise<CommunityDomainRecord[]>;
  findById(communityId: string): Promise<CommunityDomainRecord | null>;
  addMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord>;
  removeMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord>;
  resetForTesting?(): void;
}
