import { z } from 'zod';

import {
  BILLING_ORDER_SOURCES,
  BILLING_ORDER_STATUSES,
  PAGINATION,
  PLAN_GRANT_STATUSES,
  PLAN_TIERS,
  type BillingOrderSource,
  type BillingOrderStatus,
  type PlanGrantStatus,
  type PlanTier,
} from '../constants';

const planTierValues = Object.values(PLAN_TIERS) as [string, ...string[]];
const billingOrderStatusValues = Object.values(
  BILLING_ORDER_STATUSES,
) as [string, ...string[]];
const billingOrderSourceValues = Object.values(
  BILLING_ORDER_SOURCES,
) as [string, ...string[]];
const planGrantStatusValues = Object.values(
  PLAN_GRANT_STATUSES,
) as [string, ...string[]];

export const listBillingHistoryQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: z.string().min(1).optional(),
  })
  .strict();
export type ListBillingHistoryQuery = z.infer<typeof listBillingHistoryQuerySchema>;

export const billingOrderStatusSchema = z.enum(billingOrderStatusValues);
export const billingOrderSourceSchema = z.enum(billingOrderSourceValues);
export const planGrantStatusSchema = z.enum(planGrantStatusValues);

export const adminGrantPlanDtoSchema = z
  .object({
    planTier: z
      .enum([PLAN_TIERS.PRO_INTERNAL, PLAN_TIERS.PRO_ADVANCED])
      .default(PLAN_TIERS.PRO_INTERNAL),
    durationDays: z.coerce.number().int().min(1).max(366).optional(),
    expiresAt: z.string().datetime().optional(),
    amountCents: z.coerce.number().int().min(0).max(10_000_000).default(0),
    currency: z.string().trim().min(3).max(8).default('CNY'),
    title: z.string().trim().min(1).max(120).default('付费内测资格'),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.expiresAt && value.durationDays !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only one of durationDays or expiresAt can be provided.',
        path: ['durationDays'],
      });
    }
  });
export type AdminGrantPlanDto = z.infer<typeof adminGrantPlanDtoSchema>;

export const adminRevokePlanDtoSchema = z
  .object({
    reason: z.string().trim().max(2000).optional(),
  })
  .strict();
export type AdminRevokePlanDto = z.infer<typeof adminRevokePlanDtoSchema>;

export const billingPlanIdSchema = z.enum([
  'pro_internal_30d',
  'pro_internal_90d',
  'pro_internal_365d',
  'pro_advanced_30d',
  'pro_advanced_90d',
  'pro_advanced_365d',
]);
export type BillingPlanId = z.infer<typeof billingPlanIdSchema>;

export const createRechargeOrderDtoSchema = z
  .object({
    planId: billingPlanIdSchema,
    paymentMethod: z
      .enum(['WECHAT', 'ALIPAY', 'BANK_TRANSFER', 'MANUAL'])
      .default('MANUAL'),
    paymentAccount: z.string().trim().max(120).optional(),
    remark: z.string().trim().max(1000).optional(),
  })
  .strict();
export type CreateRechargeOrderDto = z.infer<typeof createRechargeOrderDtoSchema>;

export const listAdminBillingOrdersQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: z.string().min(1).optional(),
    status: billingOrderStatusSchema.optional(),
    userId: z.string().min(1).optional(),
  })
  .strict();
export type ListAdminBillingOrdersQuery = z.infer<
  typeof listAdminBillingOrdersQuerySchema
>;

export const adminConfirmBillingOrderDtoSchema = z
  .object({
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();
export type AdminConfirmBillingOrderDto = z.infer<
  typeof adminConfirmBillingOrderDtoSchema
>;

export const adminCancelBillingOrderDtoSchema = z
  .object({
    reason: z.string().trim().max(2000).optional(),
  })
  .strict();
export type AdminCancelBillingOrderDto = z.infer<
  typeof adminCancelBillingOrderDtoSchema
>;

export interface BillingPlanSummary {
  id: BillingPlanId;
  planTier: PlanTier;
  name: string;
  description: string;
  durationDays: number;
  amountCents: number;
  currency: string;
  features: string[];
  recommended: boolean;
}

export interface BillingOrderSummary {
  id: string;
  userId: string;
  userEmail?: string | null;
  userDisplayName?: string | null;
  planTier: PlanTier;
  title: string;
  status: BillingOrderStatus;
  source: BillingOrderSource;
  amountCents: number;
  currency: string;
  notes: string | null;
  paidAt: string | null;
  startsAt: string | null;
  endsAt: string | null;
  createdById: string | null;
  createdByEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanGrantSummary {
  id: string;
  userId: string;
  planTier: PlanTier;
  status: PlanGrantStatus;
  source: BillingOrderSource;
  startsAt: string;
  expiresAt: string | null;
  notes: string | null;
  orderId: string | null;
  grantedById: string | null;
  grantedByEmail: string | null;
  revokedById: string | null;
  revokedByEmail: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillingStatusSummary {
  userId: string;
  currentPlanTier: PlanTier;
  isPaidActive: boolean;
  planExpiresAt: string | null;
  activeGrantId: string | null;
  activeGrantSource: BillingOrderSource | null;
  activeGrantCreatedAt: string | null;
  canSubmitCustomNodes: boolean;
}

export interface BillingOverview {
  status: BillingStatusSummary;
  recentOrders: BillingOrderSummary[];
  recentGrants: PlanGrantSummary[];
}

export interface ListBillingOrdersResponse {
  items: BillingOrderSummary[];
  nextCursor: string | null;
}
