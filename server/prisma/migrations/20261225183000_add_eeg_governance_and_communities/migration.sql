-- Phase 5A: Additive EEG Governance, Raw Artifacts & Communities Migration

-- CreateEnum
CREATE TYPE "EegDatasetStatus" AS ENUM ('RAW_RECORDING', 'REVIEW_PENDING', 'ANALYZED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EegConsentScope" AS ENUM ('CLINICAL_REVIEW', 'CONSULTATION', 'RESEARCH_DEIDENTIFIED', 'MARKETPLACE_LISTING', 'AI_TRAINING');

-- CreateEnum
CREATE TYPE "EegConsentStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "EegAuditAction" AS ENUM ('DATASET_REGISTERED', 'CONSENT_GRANTED', 'CONSENT_REVOKED', 'CONSENT_EXPIRED', 'DATASET_ACCESSED', 'DATASET_EXPORTED', 'MARKETPLACE_LISTED', 'RAW_ARTIFACT_UPLOADED', 'RAW_ARTIFACT_DELETED');

-- CreateEnum
CREATE TYPE "EegArtifactFormat" AS ENUM ('CSV', 'EDF_PLUS', 'BDF_PLUS');

-- CreateEnum
CREATE TYPE "EegStorageProvider" AS ENUM ('LOCAL_PRIVATE', 'S3_COMPATIBLE');

-- CreateEnum
CREATE TYPE "CommunityCategory" AS ENUM ('CLINICAL', 'RESEARCH', 'PATIENT', 'GENERAL');

-- CreateEnum
CREATE TYPE "CommunityMemberRole" AS ENUM ('MEMBER', 'MODERATOR', 'LEAD');

-- CreateTable
CREATE TABLE "EegDataset" (
    "id" VARCHAR(80) NOT NULL,
    "ownerId" UUID NOT NULL,
    "patientCode" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "recordedAt" TIMESTAMP(3),
    "displayDate" VARCHAR(40) NOT NULL,
    "durationLabel" VARCHAR(60) NOT NULL,
    "durationSec" DOUBLE PRECISION,
    "samplingRateLabel" VARCHAR(40) NOT NULL,
    "samplingRateHz" INTEGER,
    "channelsCount" INTEGER NOT NULL,
    "montage" VARCHAR(200) NOT NULL,
    "filterConfig" VARCHAR(160) NOT NULL,
    "status" "EegDatasetStatus" NOT NULL DEFAULT 'RAW_RECORDING',
    "clinicalNote" TEXT NOT NULL DEFAULT '',
    "deidentifiedAttested" BOOLEAN NOT NULL DEFAULT false,
    "deidentifiedAttestedAt" TIMESTAMP(3),
    "deidentificationVerified" BOOLEAN NOT NULL DEFAULT false,
    "sourceOrigin" VARCHAR(40) NOT NULL DEFAULT 'PLATFORM',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "EegDataset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentPolicyVersion" (
    "id" UUID NOT NULL,
    "versionCode" VARCHAR(40) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" TEXT NOT NULL,
    "documentSha256" VARCHAR(64) NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "supersededAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentPolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EegConsentGrant" (
    "id" UUID NOT NULL,
    "datasetId" VARCHAR(80) NOT NULL,
    "ownerId" UUID NOT NULL,
    "granteeUserId" UUID,
    "policyVersionId" UUID NOT NULL,
    "scope" "EegConsentScope" NOT NULL DEFAULT 'CLINICAL_REVIEW',
    "purpose" VARCHAR(500) NOT NULL,
    "status" "EegConsentStatus" NOT NULL DEFAULT 'ACTIVE',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" UUID,
    "revocationReason" VARCHAR(500),
    "granteeTitleSnapshot" VARCHAR(120),
    "granteeSpecialtySnapshot" VARCHAR(160),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EegConsentGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EegAccessAuditLog" (
    "id" UUID NOT NULL,
    "legacyEntryId" VARCHAR(80),
    "datasetId" VARCHAR(80) NOT NULL,
    "actorUserId" UUID,
    "actorUsernameSnapshot" VARCHAR(80) NOT NULL,
    "actorDisplayNameSnapshot" VARCHAR(160) NOT NULL,
    "targetUserId" UUID,
    "targetLabelSnapshot" VARCHAR(200),
    "consentGrantId" UUID,
    "action" "EegAuditAction" NOT NULL,
    "note" VARCHAR(1000) NOT NULL,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(300),
    "metadataJson" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EegAccessAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EegRawArtifact" (
    "id" UUID NOT NULL,
    "datasetId" VARCHAR(80) NOT NULL,
    "uploadedById" UUID NOT NULL,
    "format" "EegArtifactFormat" NOT NULL,
    "storageProvider" "EegStorageProvider" NOT NULL DEFAULT 'LOCAL_PRIVATE',
    "storageBucket" VARCHAR(120) NOT NULL,
    "objectKey" VARCHAR(500) NOT NULL,
    "originalFilename" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "byteSize" BIGINT NOT NULL,
    "sha256Checksum" VARCHAR(64) NOT NULL,
    "encryptionAlgorithm" VARCHAR(40) NOT NULL DEFAULT 'AES-256-GCM',
    "kmsKeyVersion" VARCHAR(80),
    "sampleRateHz" INTEGER,
    "channelsCount" INTEGER,
    "durationSec" DOUBLE PRECISION,
    "isTruncated" BOOLEAN NOT NULL DEFAULT false,
    "retentionUntil" TIMESTAMP(3),
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "purgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EegRawArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Community" (
    "id" VARCHAR(80) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "category" "CommunityCategory" NOT NULL,
    "specialtyLabel" VARCHAR(160) NOT NULL,
    "baseMembersCount" INTEGER NOT NULL DEFAULT 0,
    "discussionsCount" INTEGER NOT NULL DEFAULT 0,
    "activeProtocolsCount" INTEGER NOT NULL DEFAULT 0,
    "isVerifiedOnly" BOOLEAN NOT NULL DEFAULT false,
    "leadInstitution" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Community_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommunityMember" (
    "id" UUID NOT NULL,
    "communityId" VARCHAR(80) NOT NULL,
    "userId" UUID NOT NULL,
    "role" "CommunityMemberRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EegDataset_ownerId_createdAt_idx" ON "EegDataset"("ownerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "EegDataset_status_createdAt_idx" ON "EegDataset"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "EegDataset_deletedAt_idx" ON "EegDataset"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentPolicyVersion_versionCode_key" ON "ConsentPolicyVersion"("versionCode");

-- CreateIndex
CREATE INDEX "ConsentPolicyVersion_isActive_effectiveFrom_idx" ON "ConsentPolicyVersion"("isActive", "effectiveFrom" DESC);

-- CreateIndex
CREATE INDEX "EegConsentGrant_datasetId_status_idx" ON "EegConsentGrant"("datasetId", "status");

-- CreateIndex
CREATE INDEX "EegConsentGrant_granteeUserId_status_idx" ON "EegConsentGrant"("granteeUserId", "status");

-- CreateIndex
CREATE INDEX "EegConsentGrant_ownerId_status_idx" ON "EegConsentGrant"("ownerId", "status");

-- CreateIndex
CREATE INDEX "EegConsentGrant_expiresAt_idx" ON "EegConsentGrant"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "EegAccessAuditLog_legacyEntryId_key" ON "EegAccessAuditLog"("legacyEntryId");

-- CreateIndex
CREATE INDEX "EegAccessAuditLog_datasetId_occurredAt_idx" ON "EegAccessAuditLog"("datasetId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "EegAccessAuditLog_actorUserId_occurredAt_idx" ON "EegAccessAuditLog"("actorUserId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "EegAccessAuditLog_action_occurredAt_idx" ON "EegAccessAuditLog"("action", "occurredAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "EegRawArtifact_objectKey_key" ON "EegRawArtifact"("objectKey");

-- CreateIndex
CREATE INDEX "EegRawArtifact_datasetId_createdAt_idx" ON "EegRawArtifact"("datasetId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "EegRawArtifact_sha256Checksum_idx" ON "EegRawArtifact"("sha256Checksum");

-- CreateIndex
CREATE INDEX "EegRawArtifact_retentionUntil_idx" ON "EegRawArtifact"("retentionUntil");

-- CreateIndex
CREATE UNIQUE INDEX "Community_code_key" ON "Community"("code");

-- CreateIndex
CREATE INDEX "Community_category_isVerifiedOnly_idx" ON "Community"("category", "isVerifiedOnly");

-- CreateIndex
CREATE INDEX "CommunityMember_userId_joinedAt_idx" ON "CommunityMember"("userId", "joinedAt" DESC);

-- CreateIndex
CREATE INDEX "CommunityMember_communityId_role_idx" ON "CommunityMember"("communityId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "CommunityMember_communityId_userId_key" ON "CommunityMember"("communityId", "userId");

-- AddForeignKey
ALTER TABLE "EegDataset" ADD CONSTRAINT "EegDataset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegConsentGrant" ADD CONSTRAINT "EegConsentGrant_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegConsentGrant" ADD CONSTRAINT "EegConsentGrant_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegConsentGrant" ADD CONSTRAINT "EegConsentGrant_granteeUserId_fkey" FOREIGN KEY ("granteeUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegConsentGrant" ADD CONSTRAINT "EegConsentGrant_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "ConsentPolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegConsentGrant" ADD CONSTRAINT "EegConsentGrant_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegAccessAuditLog" ADD CONSTRAINT "EegAccessAuditLog_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegAccessAuditLog" ADD CONSTRAINT "EegAccessAuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegAccessAuditLog" ADD CONSTRAINT "EegAccessAuditLog_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegAccessAuditLog" ADD CONSTRAINT "EegAccessAuditLog_consentGrantId_fkey" FOREIGN KEY ("consentGrantId") REFERENCES "EegConsentGrant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegRawArtifact" ADD CONSTRAINT "EegRawArtifact_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "EegDataset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EegRawArtifact" ADD CONSTRAINT "EegRawArtifact_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityMember" ADD CONSTRAINT "CommunityMember_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityMember" ADD CONSTRAINT "CommunityMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===========================================================================
-- Companion Custom PostgreSQL Partial Unique Indexes, CHECK Constraints & Trigger
-- ===========================================================================

-- 1. Partial Unique Indexes on EegConsentGrant
CREATE UNIQUE INDEX "uq_eeg_consent_active_grant"
  ON "EegConsentGrant"("datasetId", "granteeUserId", "scope")
  WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NOT NULL;

CREATE UNIQUE INDEX "uq_eeg_consent_active_broad_scope"
  ON "EegConsentGrant"("datasetId", "scope")
  WHERE "status" = 'ACTIVE' AND "granteeUserId" IS NULL;

-- 2. CHECK Constraints
ALTER TABLE "EegDataset"
  ADD CONSTRAINT "eeg_dataset_positive_dimensions"
  CHECK (
    "channelsCount" > 0
    AND ("samplingRateHz" IS NULL OR "samplingRateHz" > 0)
    AND ("durationSec" IS NULL OR "durationSec" >= 0)
  );

ALTER TABLE "ConsentPolicyVersion"
  ADD CONSTRAINT "consent_policy_version_integrity"
  CHECK (
    char_length("documentSha256") = 64
    AND ("supersededAt" IS NULL OR "supersededAt" >= "effectiveFrom")
  );

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_no_self_grant"
  CHECK ("granteeUserId" IS NULL OR "granteeUserId" <> "ownerId");

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_grantee_required_for_named_scopes"
  CHECK (
    "scope" IN ('RESEARCH_DEIDENTIFIED', 'MARKETPLACE_LISTING', 'AI_TRAINING')
    OR "granteeUserId" IS NOT NULL
  );

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_revoked_consistency"
  CHECK (
    ("status" = 'REVOKED' AND "revokedAt" IS NOT NULL)
    OR ("status" <> 'REVOKED' AND "revokedAt" IS NULL)
  );

ALTER TABLE "EegConsentGrant"
  ADD CONSTRAINT "eeg_consent_expiry_after_grant"
  CHECK ("expiresAt" IS NULL OR "expiresAt" > "grantedAt");

ALTER TABLE "EegRawArtifact"
  ADD CONSTRAINT "eeg_raw_artifact_positive_dimensions"
  CHECK (
    "byteSize" > 0
    AND char_length("sha256Checksum") = 64
    AND ("sampleRateHz" IS NULL OR "sampleRateHz" > 0)
    AND ("channelsCount" IS NULL OR "channelsCount" > 0)
    AND ("durationSec" IS NULL OR "durationSec" >= 0)
  );

ALTER TABLE "Community"
  ADD CONSTRAINT "community_non_negative_counts"
  CHECK (
    "baseMembersCount" >= 0
    AND "discussionsCount" >= 0
    AND "activeProtocolsCount" >= 0
  );

-- 3. Immutable Append-Only Audit Trigger on EegAccessAuditLog
CREATE OR REPLACE FUNCTION enforce_immutable_eeg_access_audit_log()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows cannot be deleted';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'IMMUTABLE_EEG_AUDIT_VIOLATION: EegAccessAuditLog rows are strictly append-only and cannot be updated';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_eeg_access_audit_log ON "EegAccessAuditLog";
CREATE TRIGGER trg_immutable_eeg_access_audit_log
BEFORE UPDATE OR DELETE ON "EegAccessAuditLog"
FOR EACH ROW
EXECUTE FUNCTION enforce_immutable_eeg_access_audit_log();
