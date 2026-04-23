import { z } from 'zod';

import {
  INBOX_MESSAGE_TYPES,
  PAGINATION,
  PLAN_TIERS,
  ROLES,
  type InboxMessageType,
} from '../constants';

const inboxMessageTypeValues = Object.values(
  INBOX_MESSAGE_TYPES,
) as [string, ...string[]];

const planTierValues = Object.values(PLAN_TIERS) as [string, ...string[]];
const roleValues = Object.values(ROLES) as [string, ...string[]];

export const inboxMessageTypeSchema = z.enum(inboxMessageTypeValues);

export const listMessagesQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: z.string().min(1).optional(),
    unreadOnly: z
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
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

export const listAdminMessagesQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: z.string().min(1).optional(),
    userId: z.string().min(1).optional(),
    type: inboxMessageTypeSchema.optional(),
    unreadOnly: z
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
export type ListAdminMessagesQuery = z.infer<typeof listAdminMessagesQuerySchema>;

export const createAdminMessageDtoSchema = z
  .object({
    type: inboxMessageTypeSchema.default(INBOX_MESSAGE_TYPES.ADMIN),
    title: z.string().trim().min(1).max(160),
    content: z.string().trim().min(1).max(5000),
    linkUrl: z.string().trim().max(500).optional(),
    audience: z.enum(['ALL', 'PLAN_TIER', 'ROLE', 'USER_IDS']),
    planTier: z.enum(planTierValues).optional(),
    role: z.enum(roleValues).optional(),
    userIds: z.array(z.string().min(1)).max(500).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.audience === 'PLAN_TIER' && !value.planTier) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'planTier is required when audience=PLAN_TIER',
        path: ['planTier'],
      });
    }
    if (value.audience === 'ROLE' && !value.role) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'role is required when audience=ROLE',
        path: ['role'],
      });
    }
    if (value.audience === 'USER_IDS' && (!value.userIds || value.userIds.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'userIds is required when audience=USER_IDS',
        path: ['userIds'],
      });
    }
  });
export type CreateAdminMessageDto = z.infer<typeof createAdminMessageDtoSchema>;

export interface InboxMessageSummary {
  id: string;
  userId: string;
  userEmail: string | null;
  type: InboxMessageType;
  title: string;
  content: string;
  linkUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  sourceType: string | null;
  sourceId: string | null;
  createdById: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface ListMessagesResponse {
  items: InboxMessageSummary[];
  nextCursor: string | null;
  unreadCount: number;
}

export interface CreateAdminMessageResult {
  recipientCount: number;
}
