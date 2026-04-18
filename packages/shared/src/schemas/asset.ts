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
  downloadUrl: string | null;
  width: number | null;
  height: number | null;
  checksum: string | null;
  jobId: string | null;
  createdAt: string;
  updatedAt: string;
}
