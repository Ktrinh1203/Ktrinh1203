import type { VerificationRequestStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { AppError, notFound } from '../../lib/errors.js';
import { professionalProfileSelect } from './users.select.js';
import type { AdminVerifyProfileInput, UpsertProfessionalProfileInput } from './professional.schemas.js';

export async function upsertProfessionalProfile(
  userId: string,
  input: UpsertProfessionalProfileInput,
) {
  // Existing profile check
  const existing = await prisma.professionalProfile.findUnique({
    where: { userId_type: { userId, type: input.type } },
  });

  const nextInstitution = input.institution || null;
  const nextLicense =
    input.licenseOrOrcidNumber !== undefined
      ? input.licenseOrOrcidNumber || null
      : (existing?.licenseOrOrcidNumber ?? null);

  // Check if core credential claims changed on an already-verified profile
  const credentialsChanged =
    Boolean(existing) &&
    (existing!.title !== input.title ||
      existing!.specialty !== input.specialty ||
      (existing!.institution ?? null) !== nextInstitution ||
      (existing!.licenseOrOrcidNumber ?? null) !== nextLicense);

  // SECURITY INVARIANT: Users can never self-approve or retain VERIFIED status if core credentials are changed
  let verificationStatus = existing?.verificationStatus ?? 'UNVERIFIED';
  let resetVerificationMeta = false;

  if (existing?.verificationStatus === 'VERIFIED' && credentialsChanged) {
    verificationStatus = 'PENDING';
    resetVerificationMeta = true;
  } else if (input.requestVerification && verificationStatus !== 'VERIFIED') {
    verificationStatus = 'PENDING';
  }

  const profile = await prisma.professionalProfile.upsert({
    where: { userId_type: { userId, type: input.type } },
    create: {
      userId,
      type: input.type,
      title: input.title,
      specialty: input.specialty,
      institution: nextInstitution,
      licenseOrOrcidNumber: nextLicense,
      researchInterests: input.researchInterests,
      verificationStatus,
    },
    update: {
      title: input.title,
      specialty: input.specialty,
      institution: nextInstitution,
      licenseOrOrcidNumber: nextLicense,
      researchInterests: input.researchInterests,
      verificationStatus,
      ...(resetVerificationMeta ? { verifiedAt: null, verifiedById: null } : {}),
    },
    select: professionalProfileSelect,
  });

  return profile;
}

export async function deleteProfessionalProfile(userId: string, type: 'HEALTHCARE_PROFESSIONAL' | 'RESEARCHER') {
  const existing = await prisma.professionalProfile.findUnique({
    where: { userId_type: { userId, type } },
  });
  if (!existing) throw notFound('Professional profile not found');

  await prisma.professionalProfile.delete({
    where: { userId_type: { userId, type } },
  });
}

export async function adminVerifyProfile(
  profileId: string,
  adminId: string,
  input: AdminVerifyProfileInput,
  meta?: { ipAddress?: string | null; userAgent?: string | null },
) {
  const existing = await prisma.professionalProfile.findUnique({
    where: { id: profileId },
  });
  if (!existing) throw notFound('Professional profile not found');

  if (existing.userId === adminId) {
    throw new AppError(
      403,
      'SELF_VERIFICATION_PROHIBITED',
      'Administrators cannot verify their own professional profiles',
    );
  }

  const targetRequestStatus: VerificationRequestStatus =
    input.status === 'VERIFIED'
      ? 'VERIFIED'
      : input.status === 'REJECTED'
        ? 'REJECTED'
        : 'PENDING_REVIEW';
  const overrideNote = `[LEGACY_ADMIN_OVERRIDE] ${input.note || input.status}`.slice(0, 1000);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const updatedProfile = await tx.professionalProfile.update({
      where: { id: profileId },
      data: {
        verificationStatus: input.status,
        verificationNote: input.note || null,
        verifiedById: input.status === 'VERIFIED' ? adminId : null,
        verifiedAt: input.status === 'VERIFIED' ? now : null,
      },
      select: {
        ...professionalProfileSelect,
        verificationNote: true,
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });

    const latestRequest = await tx.verificationRequest.findFirst({
      where: { profileId },
      orderBy: { createdAt: 'desc' },
    });

    const previousState: VerificationRequestStatus | null = latestRequest?.status ?? null;

    let requestId: string;
    if (latestRequest) {
      const updatedReq = await tx.verificationRequest.update({
        where: { id: latestRequest.id },
        data: {
          status: targetRequestStatus,
          reviewerId: adminId,
          reviewedAt: now,
          reviewNotes: overrideNote,
          ...(input.status === 'REJECTED' ? { rejectionReason: overrideNote.slice(0, 500) } : {}),
        },
      });
      requestId = updatedReq.id;
    } else {
      const createdReq = await tx.verificationRequest.create({
        data: {
          profileId,
          userId: existing.userId,
          status: targetRequestStatus,
          claimedTitle: existing.title,
          claimedSpecialty: existing.specialty,
          claimedInstitution: existing.institution,
          licenseOrOrcidNumber: existing.licenseOrOrcidNumber,
          submissionNotes: '[LEGACY_ADMIN_OVERRIDE] Administrative verification record',
          reviewNotes: overrideNote,
          rejectionReason: input.status === 'REJECTED' ? overrideNote.slice(0, 500) : null,
          reviewerId: adminId,
          reviewedAt: now,
        },
      });
      requestId = createdReq.id;
    }

    await tx.verificationAuditLog.create({
      data: {
        requestId,
        actorId: adminId,
        action: 'ADMIN_LEGACY_PROFILE_OVERRIDE',
        previousState,
        newState: targetRequestStatus,
        reason: overrideNote,
        ipAddress: meta?.ipAddress ? meta.ipAddress.slice(0, 64) : null,
        userAgent: meta?.userAgent ? meta.userAgent.slice(0, 300) : null,
      },
    });

    return updatedProfile;
  });

  return updated;
}

export async function adminGetPendingVerifications() {
  const list = await prisma.professionalProfile.findMany({
    where: { verificationStatus: { in: ['PENDING', 'UNVERIFIED'] } },
    orderBy: { updatedAt: 'desc' },
    select: {
      ...professionalProfileSelect,
      verificationNote: true,
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          createdAt: true,
        },
      },
    },
  });

  return list;
}
