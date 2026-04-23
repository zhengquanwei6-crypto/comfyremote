import { z } from 'zod';

import {
  PLATFORMS,
  RELEASE_STATUSES,
  type Platform,
  type ReleaseStatus,
} from '../constants';

// ---------- helpers ----------

const stringToBoolean = z.preprocess((v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const n = v.toLowerCase().trim();
    if (['true', '1', 'yes', 'on'].includes(n)) return true;
    if (['false', '0', 'no', 'off'].includes(n)) return false;
  }
  return v;
}, z.boolean());

const platformValues = Object.values(PLATFORMS) as [Platform, ...Platform[]];
const releaseStatusValues = Object.values(RELEASE_STATUSES) as [ReleaseStatus, ...ReleaseStatus[]];

// ---------- Semver regex ----------

const SEMVER_REGEX = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;

// ---------- DTOs ----------

export const createReleaseDtoSchema = z
  .object({
    version: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(SEMVER_REGEX, 'Version must follow semver (e.g. 3.1.0 or 3.2.0-beta.1)'),
    platform: z.enum(platformValues),
    channelId: z.string().min(1).optional(),
    title: z.string().trim().min(1).max(200),
    changelog: z.string().max(10000).optional(),
    releaseNotes: z.string().max(5000).optional(),
    isForced: z.boolean().optional().default(false),
  })
  .strict();
export type CreateReleaseDto = z.infer<typeof createReleaseDtoSchema>;

export const updateReleaseDtoSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    changelog: z.string().max(10000).optional(),
    releaseNotes: z.string().max(5000).optional(),
    isForced: z.boolean().optional(),
    channelId: z.string().min(1).nullable().optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, {
    message: 'At least one field must be provided.',
  });
export type UpdateReleaseDto = z.infer<typeof updateReleaseDtoSchema>;

export const listReleasesQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).optional(),
    platform: z.enum(platformValues).optional(),
    channelId: z.string().min(1).optional(),
    status: z.enum(releaseStatusValues).optional(),
  })
  .strict();
export type ListReleasesQuery = z.infer<typeof listReleasesQuerySchema>;

export const listPublicReleasesQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(10),
    cursor: z.string().min(1).optional(),
    platform: z.enum(platformValues).optional(),
    channelId: z.string().min(1).optional(),
  })
  .strict();
export type ListPublicReleasesQuery = z.infer<typeof listPublicReleasesQuerySchema>;

export const presignArtifactUploadDtoSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    mimeType: z.string().min(1).max(128),
    sizeBytes: z.number().int().positive().max(2 * 1024 * 1024 * 1024), // 2GB max
  })
  .strict();
export type PresignArtifactUploadDto = z.infer<typeof presignArtifactUploadDtoSchema>;

export const confirmArtifactUploadDtoSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    storageKey: z.string().min(1),
    mimeType: z.string().min(1).max(128),
    sizeBytes: z.number().int().positive(),
    checksum: z.string().max(128).optional(),
  })
  .strict();
export type ConfirmArtifactUploadDto = z.infer<typeof confirmArtifactUploadDtoSchema>;

export const createShareTokenDtoSchema = z
  .object({
    expiresInHours: z.number().int().min(1).max(8760).optional().default(168), // default 7 days
    maxDownloads: z.number().int().min(1).max(100000).optional(),
  })
  .strict();
export type CreateShareTokenDto = z.infer<typeof createShareTokenDtoSchema>;

export const checkUpdateQuerySchema = z
  .object({
    platform: z.enum(platformValues),
    currentVersion: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(SEMVER_REGEX, 'Invalid version format'),
    channelId: z.string().min(1).optional(),
  })
  .strict();
export type CheckUpdateQuery = z.infer<typeof checkUpdateQuerySchema>;

// ---------- Channel DTOs ----------

export const createChannelDtoSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[a-z][a-z0-9-]*$/, 'Channel name must be lowercase alphanumeric with dashes'),
    description: z.string().max(500).optional(),
    isDefault: z.boolean().optional().default(false),
  })
  .strict();
export type CreateChannelDto = z.infer<typeof createChannelDtoSchema>;

export const updateChannelDtoSchema = z
  .object({
    description: z.string().max(500).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, {
    message: 'At least one field must be provided.',
  });
export type UpdateChannelDto = z.infer<typeof updateChannelDtoSchema>;

// ---------- Response types ----------

export interface ReleaseChannelSummary {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  createdAt: string;
}

export interface ReleaseArtifactSummary {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string | null;
  downloadUrl: string | null;
  createdAt: string;
}

export interface ReleaseSummary {
  id: string;
  version: string;
  platform: Platform;
  channelId: string | null;
  channelName: string | null;
  title: string;
  status: ReleaseStatus;
  isForced: boolean;
  artifactCount: number;
  downloadCount: number;
  createdById: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReleaseDetail extends ReleaseSummary {
  changelog: string | null;
  releaseNotes: string | null;
  artifacts: ReleaseArtifactSummary[];
  shareTokens: ShareTokenSummary[];
}

export interface ShareTokenSummary {
  id: string;
  token: string;
  expiresAt: string;
  maxDownloads: number | null;
  downloadCount: number;
  isActive: boolean;
  shareUrl: string;
  createdAt: string;
}

export interface ListReleasesResponse {
  items: ReleaseSummary[];
  nextCursor: string | null;
}

export interface ArtifactUploadTicket {
  storageKey: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

export interface CheckUpdateResponse {
  hasUpdate: boolean;
  isForced: boolean;
  latestVersion: string | null;
  title: string | null;
  changelog: string | null;
  downloadUrl: string | null;
  publishedAt: string | null;
}

export interface ReleaseCompareResponse {
  from: { id: string; version: string; title: string };
  to: { id: string; version: string; title: string };
  changelogDiff: string[];
}

export interface ReleaseStatsResponse {
  totalDownloads: number;
  dailyDownloads: { date: string; count: number }[];
  artifactDownloads: { artifactId: string; filename: string; count: number }[];
}

// ---------- Public release (subset of fields) ----------

export interface PublicReleaseSummary {
  id: string;
  version: string;
  platform: Platform;
  channelName: string | null;
  title: string;
  changelog: string | null;
  isForced: boolean;
  artifacts: ReleaseArtifactSummary[];
  publishedAt: string | null;
}

export interface ListPublicReleasesResponse {
  items: PublicReleaseSummary[];
  nextCursor: string | null;
}

export interface ShareTokenReleaseResponse {
  release: PublicReleaseSummary;
  shareToken: { expiresAt: string; remainingDownloads: number | null };
}
