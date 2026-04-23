import { z } from 'zod';

import { ASSET_STATUSES, ASSET_TYPES, type AssetStatus, type AssetType } from '../constants';

// ---------- Allowed user-uploadable types ----------

export const UPLOADABLE_ASSET_TYPES = [
  ASSET_TYPES.INPUT,
  ASSET_TYPES.MASK,
] as const;
export type UploadableAssetType = (typeof UPLOADABLE_ASSET_TYPES)[number];

export const ALLOWED_UPLOAD_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

// ---------- DTOs ----------

export const createAssetUploadDtoSchema = z
  .object({
    type: z.enum(UPLOADABLE_ASSET_TYPES),
    mimeType: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
    sizeBytes: z.number().int().positive().max(200 * 1024 * 1024),
    filename: z.string().trim().min(1).max(255),
  })
  .strict();
export type CreateAssetUploadDto = z.infer<typeof createAssetUploadDtoSchema>;

export const completeAssetUploadDtoSchema = z
  .object({
    checksum: z.string().min(1).max(128).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
  })
  .strict();
export type CompleteAssetUploadDto = z.infer<typeof completeAssetUploadDtoSchema>;

export const outputGalleryScopeSchema = z.enum(['main', 'private', 'all']);
export type OutputGalleryScope = z.infer<typeof outputGalleryScopeSchema>;

export const updateOutputPrivacyDtoSchema = z
  .object({
    isPrivate: z.boolean(),
  })
  .strict();
export type UpdateOutputPrivacyDto = z.infer<typeof updateOutputPrivacyDtoSchema>;

export const bulkOutputDeleteDtoSchema = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(200),
  })
  .strict();
export type BulkOutputDeleteDto = z.infer<typeof bulkOutputDeleteDtoSchema>;

export const bulkOutputPrivacyDtoSchema = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(200),
    isPrivate: z.boolean(),
  })
  .strict();
export type BulkOutputPrivacyDto = z.infer<typeof bulkOutputPrivacyDtoSchema>;

export const clearOutputGalleryDtoSchema = z
  .object({
    scope: outputGalleryScopeSchema.optional().default('main'),
  })
  .strict();
export type ClearOutputGalleryDto = z.infer<typeof clearOutputGalleryDtoSchema>;

// ---------- Response types ----------

export interface AssetUploadTicket {
  assetId: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  storageKey: string;
  expiresAt: string;
}

export interface Asset {
  id: string;
  userId: string;
  type: AssetType;
  status: AssetStatus;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  filename: string;
  downloadUrl: string | null;
  width: number | null;
  height: number | null;
  checksum: string | null;
  jobId: string | null;
  outputIndex?: number | null;
  batchIndex?: number | null;
  outputNodeId?: string | null;
  isPrivate?: boolean;
  deletedAt?: string | null;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OutputGalleryItem extends Asset {
  job: {
    id: string;
    workflowTemplateId: string;
    workflowName: string;
    workflowVersion: number;
    createdAt: string;
  } | null;
}

export interface ListOutputGalleryResponse {
  items: OutputGalleryItem[];
  nextCursor: string | null;
}

export interface BulkOutputMutationResult {
  succeeded: string[];
  skipped: Array<{ id: string; reason: string }>;
}

export interface ClearOutputGalleryResult {
  deletedCount: number;
}
