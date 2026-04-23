import { z } from 'zod';

import {
  ANNOUNCEMENT_TYPES,
  PAGINATION,
  PLAN_TIERS,
  PLATFORMS,
  type AnnouncementType,
} from '../constants';

const announcementTypeValues = Object.values(
  ANNOUNCEMENT_TYPES,
) as [string, ...string[]];
const platformValues = Object.values(PLATFORMS) as [string, ...string[]];
const planTierValues = Object.values(PLAN_TIERS) as [string, ...string[]];

export const announcementTypeSchema = z.enum(announcementTypeValues);

export const createAnnouncementDtoSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    content: z.string().trim().min(1).max(5000),
    type: announcementTypeSchema.default(ANNOUNCEMENT_TYPES.INFO),
    platform: z.enum(platformValues).optional().nullable(),
    targetPlanTier: z.enum(planTierValues).optional().nullable(),
    linkUrl: z.string().trim().max(500).optional(),
    isPinned: z.boolean().optional().default(false),
    requiresAck: z.boolean().optional().default(false),
    startsAt: z.string().datetime().optional(),
    endsAt: z.string().datetime().optional(),
  })
  .strict();
export type CreateAnnouncementDto = z.infer<typeof createAnnouncementDtoSchema>;

export const updateAnnouncementDtoSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    content: z.string().trim().min(1).max(5000).optional(),
    type: announcementTypeSchema.optional(),
    platform: z.enum(platformValues).nullable().optional(),
    targetPlanTier: z.enum(planTierValues).nullable().optional(),
    linkUrl: z.string().trim().max(500).nullable().optional(),
    isPinned: z.boolean().optional(),
    requiresAck: z.boolean().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, {
    message: 'At least one field must be provided.',
  });
export type UpdateAnnouncementDto = z.infer<typeof updateAnnouncementDtoSchema>;

export const listAnnouncementsQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: z.string().min(1).optional(),
    platform: z.enum(platformValues).optional(),
    activeOnly: z
      .preprocess((v) => {
        if (typeof v === 'boolean') return v;
        if (typeof v === 'string') {
          const n = v.toLowerCase().trim();
          if (['true', '1', 'yes', 'on'].includes(n)) return true;
          if (['false', '0', 'no', 'off'].includes(n)) return false;
        }
        return v;
      }, z.boolean())
      .optional(),
  })
  .strict();
export type ListAnnouncementsQuery = z.infer<typeof listAnnouncementsQuerySchema>;

export interface AnnouncementSummary {
  id: string;
  title: string;
  content: string;
  type: AnnouncementType;
  platform: string | null;
  targetPlanTier: string | null;
  linkUrl: string | null;
  isPinned: boolean;
  requiresAck: boolean;
  startsAt: string;
  endsAt: string | null;
  createdById: string;
  createdByEmail: string | null;
  createdAt: string;
  updatedAt: string;
  acknowledgedAt: string | null;
}

export interface ListAnnouncementsResponse {
  items: AnnouncementSummary[];
  nextCursor: string | null;
}
