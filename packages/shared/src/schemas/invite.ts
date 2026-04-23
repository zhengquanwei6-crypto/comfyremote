import { z } from 'zod';

import { PAGINATION } from '../constants';

export const listInviteReferralsQuerySchema = z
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
export type ListInviteReferralsQuery = z.infer<
  typeof listInviteReferralsQuerySchema
>;

export interface InviteReferralSummary {
  id: string;
  inviteeId: string;
  inviteeEmail: string | null;
  inviteeDisplayName: string | null;
  inviteePlanTier: string | null;
  createdAt: string;
}

export interface InviteOverview {
  inviteCode: string;
  inviteUrl: string;
  totalReferrals: number;
  paidReferrals: number;
  recentReferrals: InviteReferralSummary[];
}

export interface ListInviteReferralsResponse {
  items: InviteReferralSummary[];
  nextCursor: string | null;
}
