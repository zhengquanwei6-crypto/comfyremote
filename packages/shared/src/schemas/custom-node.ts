import { z } from 'zod';

import {
  CUSTOM_NODE_SUBMISSION_STATUSES,
  PAGINATION,
} from '../constants';

export const customNodeSubmissionStatusSchema = z.enum([
  CUSTOM_NODE_SUBMISSION_STATUSES.PENDING_REVIEW,
  CUSTOM_NODE_SUBMISSION_STATUSES.APPROVED,
  CUSTOM_NODE_SUBMISSION_STATUSES.REJECTED,
  CUSTOM_NODE_SUBMISSION_STATUSES.PUBLISHED,
  CUSTOM_NODE_SUBMISSION_STATUSES.DISABLED,
  CUSTOM_NODE_SUBMISSION_STATUSES.ROLLED_BACK,
]);
export type CustomNodeSubmissionStatus = z.infer<
  typeof customNodeSubmissionStatusSchema
>;

export const presignCustomNodeUploadDtoSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().min(1).max(100 * 1024 * 1024),
  })
  .strict();
export type PresignCustomNodeUploadDto = z.infer<
  typeof presignCustomNodeUploadDtoSchema
>;

export interface CustomNodeUploadTicket {
  storageKey: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

export const createCustomNodeSubmissionDtoSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).optional(),
    version: z.string().trim().min(1).max(40),
    packageFilename: z.string().trim().min(1).max(255),
    packageMimeType: z.string().trim().min(1).max(255),
    packageSizeBytes: z.number().int().min(1).max(100 * 1024 * 1024),
    storageKey: z.string().trim().min(1).max(512),
    checksum: z.string().trim().min(1).max(128).optional(),
    dependencyNotes: z.string().trim().max(2000).optional(),
  })
  .strict();
export type CreateCustomNodeSubmissionDto = z.infer<
  typeof createCustomNodeSubmissionDtoSchema
>;

export const listCustomNodeSubmissionsQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: z.string().min(1).optional(),
    status: customNodeSubmissionStatusSchema.optional(),
    submitterId: z.string().min(1).optional(),
  })
  .strict();
export type ListCustomNodeSubmissionsQuery = z.infer<
  typeof listCustomNodeSubmissionsQuerySchema
>;

export const reviewCustomNodeSubmissionDtoSchema = z
  .object({
    decision: z.enum([
      CUSTOM_NODE_SUBMISSION_STATUSES.APPROVED,
      CUSTOM_NODE_SUBMISSION_STATUSES.REJECTED,
    ]),
    reviewNotes: z.string().trim().max(2000).optional(),
  })
  .strict();
export type ReviewCustomNodeSubmissionDto = z.infer<
  typeof reviewCustomNodeSubmissionDtoSchema
>;

export const publishCustomNodeSubmissionDtoSchema = z
  .object({
    isShared: z.boolean().optional(),
  })
  .strict();
export type PublishCustomNodeSubmissionDto = z.infer<
  typeof publishCustomNodeSubmissionDtoSchema
>;

export const disableCustomNodeSubmissionDtoSchema = z
  .object({
    targetStatus: z
      .enum([
        CUSTOM_NODE_SUBMISSION_STATUSES.DISABLED,
        CUSTOM_NODE_SUBMISSION_STATUSES.ROLLED_BACK,
      ])
      .default(CUSTOM_NODE_SUBMISSION_STATUSES.DISABLED),
    reason: z.string().trim().max(2000).optional(),
  })
  .strict();
export type DisableCustomNodeSubmissionDto = z.infer<
  typeof disableCustomNodeSubmissionDtoSchema
>;

export interface CustomNodeReviewLogEntry {
  id: string;
  action: string;
  reviewerId: string | null;
  reviewerEmail: string | null;
  notes: string | null;
  createdAt: string;
}

export interface CustomNodeSubmissionSummary {
  id: string;
  name: string;
  description: string | null;
  version: string;
  packageFilename: string;
  packageMimeType: string;
  packageSizeBytes: number;
  checksum: string | null;
  dependencyNotes: string | null;
  status: CustomNodeSubmissionStatus;
  isShared: boolean;
  submitterId: string;
  submitterEmail: string | null;
  reviewedById: string | null;
  reviewedByEmail: string | null;
  reviewNotes: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  publishedAt: string | null;
  disabledAt: string | null;
}

export interface CustomNodeSubmissionDetail extends CustomNodeSubmissionSummary {
  downloadUrl: string | null;
  reviewLogs: CustomNodeReviewLogEntry[];
}

export interface ListCustomNodeSubmissionsResponse {
  items: CustomNodeSubmissionSummary[];
  nextCursor: string | null;
}
