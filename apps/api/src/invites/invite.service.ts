import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';

import type {
  InviteOverview,
  InviteReferralSummary,
  ListInviteReferralsQuery,
  ListInviteReferralsResponse,
} from '@comfyremote/shared';

import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';
import { UserService } from '../user/user.service';

const referralInclude = {
  invitee: {
    select: {
      id: true,
      email: true,
      displayName: true,
      planTier: true,
    },
  },
} satisfies Prisma.UserReferralInclude;

type ReferralWithInvitee = Prisma.UserReferralGetPayload<{
  include: typeof referralInclude;
}>;

@Injectable()
export class InviteService {
  private readonly webBaseUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.webBaseUrl = config
      .get('PUBLIC_API_BASE_URL', { infer: true })
      .replace(/\/api\/v1\/?$/, '')
      .replace(/\/+$/, '');
  }

  async getOverview(userId: string): Promise<InviteOverview> {
    const inviteCode = await this.users.ensureInviteCode(userId);
    const [totalReferrals, paidReferrals, recentReferrals] = await Promise.all([
      this.prisma.userReferral.count({ where: { inviterId: userId } }),
      this.prisma.userReferral.count({
        where: {
          inviterId: userId,
          invitee: { planTier: { not: 'FREE' } },
        },
      }),
      this.prisma.userReferral.findMany({
        where: { inviterId: userId },
        include: referralInclude,
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    ]);

    return {
      inviteCode,
      inviteUrl: `${this.webBaseUrl}/register?inviteCode=${encodeURIComponent(inviteCode)}`,
      totalReferrals,
      paidReferrals,
      recentReferrals: recentReferrals.map((row) => this.toReferral(row)),
    };
  }

  async listReferrals(
    userId: string,
    query: ListInviteReferralsQuery,
  ): Promise<ListInviteReferralsResponse> {
    const rows = await this.prisma.userReferral.findMany({
      where: { inviterId: userId },
      include: referralInclude,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((row) => this.toReferral(row));
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  private toReferral(row: ReferralWithInvitee): InviteReferralSummary {
    return {
      id: row.id,
      inviteeId: row.inviteeId,
      inviteeEmail: row.invitee.email,
      inviteeDisplayName: row.invitee.displayName,
      inviteePlanTier: row.invitee.planTier,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
