import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BillingOrderSource as PrismaBillingOrderSource,
  BillingOrderStatus as PrismaBillingOrderStatus,
  PlanGrantStatus as PrismaPlanGrantStatus,
  PlanTier as PrismaPlanTier,
} from '@prisma/client';
import type {
  Prisma,
} from '@prisma/client';

import {
  BILLING_ORDER_SOURCES,
  BILLING_ORDER_STATUSES,
  ERROR_CODES,
  INBOX_MESSAGE_TYPES,
  PLAN_GRANT_STATUSES,
  PLAN_TIERS,
  type AdminGrantPlanDto,
  type AdminCancelBillingOrderDto,
  type AdminConfirmBillingOrderDto,
  type AdminRevokePlanDto,
  type BillingPlanId,
  type BillingPlanSummary,
  type BillingOrderSource,
  type BillingOrderStatus,
  type BillingOrderSummary,
  type BillingOverview,
  type BillingStatusSummary,
  type CreateRechargeOrderDto,
  type ListAdminBillingOrdersQuery,
  type ListBillingOrdersResponse,
  type PlanGrantStatus,
  type PlanGrantSummary,
} from '@comfyremote/shared';

import { MessageService } from '../messages/message.service';
import { PrismaService } from '../prisma/prisma.service';
import { UserService } from '../user/user.service';

const billingOrderInclude = {
  createdBy: { select: { email: true } },
  user: { select: { email: true, displayName: true } },
} satisfies Prisma.BillingOrderInclude;

const planGrantInclude = {
  grantedBy: { select: { email: true } },
  revokedBy: { select: { email: true } },
} satisfies Prisma.PlanGrantInclude;

type BillingOrderWithCreator = Prisma.BillingOrderGetPayload<{
  include: typeof billingOrderInclude;
}>;

type PlanGrantWithActors = Prisma.PlanGrantGetPayload<{
  include: typeof planGrantInclude;
}>;

const BILLING_PLANS: Record<BillingPlanId, BillingPlanSummary> = {
  pro_internal_30d: {
    id: 'pro_internal_30d',
    planTier: PLAN_TIERS.PRO_INTERNAL,
    name: '标准订阅月卡',
    description: '适合日常工作流运行、基础 AI 辅助和常规内测功能使用。',
    durationDays: 30,
    amountCents: 2990,
    currency: 'CNY',
    recommended: false,
    features: ['开放普通硅基流动模型', '基础 AI 提示词优化与诊断', '私密图库', '站内消息通知'],
  },
  pro_internal_90d: {
    id: 'pro_internal_90d',
    planTier: PLAN_TIERS.PRO_INTERNAL,
    name: '标准订阅季卡',
    description: '适合持续使用 ComfyRemote 进行工作流管理与日常 AI 增强。',
    durationDays: 90,
    amountCents: 7990,
    currency: 'CNY',
    recommended: true,
    features: ['包含标准月卡全部权益', '更长资格周期', '更适合稳定内测用户'],
  },
  pro_internal_365d: {
    id: 'pro_internal_365d',
    planTier: PLAN_TIERS.PRO_INTERNAL,
    name: '标准订阅年卡',
    description: '适合长期运行工作流、长期保存结果和常规 AI 辅助使用者。',
    durationDays: 365,
    amountCents: 29900,
    currency: 'CNY',
    recommended: false,
    features: ['包含标准季卡全部权益', '长期资格锁定', '适合重度但非高阶模型用户'],
  },
  pro_advanced_30d: {
    id: 'pro_advanced_30d',
    planTier: PLAN_TIERS.PRO_ADVANCED,
    name: '高级订阅月卡',
    description: '适合需要调用硅基流动 Pro 级模型和更高 AI 配额的用户。',
    durationDays: 30,
    amountCents: 5990,
    currency: 'CNY',
    recommended: false,
    features: ['包含标准订阅全部权益', '开放 GLM 5.1 / DeepSeek V3.2 / MiniMax M2.5', '更高每日 AI 次数与 token 配额'],
  },
  pro_advanced_90d: {
    id: 'pro_advanced_90d',
    planTier: PLAN_TIERS.PRO_ADVANCED,
    name: '高级订阅季卡',
    description: '适合长期使用高阶模型进行复杂分析、诊断和深度 AI 增强。',
    durationDays: 90,
    amountCents: 15990,
    currency: 'CNY',
    recommended: false,
    features: ['包含高级月卡全部权益', '高阶模型默认白名单', '更适合专业用户与重度工作流场景'],
  },
  pro_advanced_365d: {
    id: 'pro_advanced_365d',
    planTier: PLAN_TIERS.PRO_ADVANCED,
    name: '高级订阅年卡',
    description: '适合高频生产用户和需要长期锁定高阶 AI 能力的团队成员。',
    durationDays: 365,
    amountCents: 59900,
    currency: 'CNY',
    recommended: false,
    features: ['包含高级季卡全部权益', '全年高阶模型资格', '面向长期生产环境'],
  },
};

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserService,
    private readonly messages: MessageService,
  ) {}

  async getMyOverview(userId: string): Promise<BillingOverview> {
    await this.syncExpiredEntitlements();
    return this.buildOverview(userId);
  }

  listPlans(): BillingPlanSummary[] {
    return Object.values(BILLING_PLANS);
  }

  async createRechargeOrder(
    userId: string,
    dto: CreateRechargeOrderDto,
  ): Promise<BillingOrderSummary> {
    await this.syncExpiredEntitlements();
    const user = await this.users.findById(userId);
    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }

    const plan = this.requirePlan(dto.planId);
    const pending = await this.prisma.billingOrder.findFirst({
      where: {
        userId,
        status: PrismaBillingOrderStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (pending) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'You already have a pending recharge order. Please wait for admin confirmation or cancel it first.',
      });
    }

    const createdAt = new Date();
    const order = await this.prisma.billingOrder.create({
      data: {
        userId,
        planTier: plan.planTier as PrismaPlanTier,
        title: plan.name,
        status: PrismaBillingOrderStatus.PENDING,
        source: 'USER_RECHARGE' as PrismaBillingOrderSource,
        amountCents: plan.amountCents,
        currency: plan.currency,
        notes: [
          `planId=${plan.id}`,
          `durationDays=${plan.durationDays}`,
          `paymentMethod=${dto.paymentMethod}`,
          dto.paymentAccount ? `paymentAccount=${dto.paymentAccount}` : null,
          dto.remark ? `remark=${dto.remark}` : null,
        ].filter(Boolean).join('\n'),
        startsAt: null,
        endsAt: new Date(createdAt.getTime() + plan.durationDays * 24 * 60 * 60 * 1000),
      },
      include: billingOrderInclude,
    });

    await this.messages.sendSystemMessages({
      userIds: [userId],
      type: INBOX_MESSAGE_TYPES.BILLING,
      title: '充值订单已提交',
      content:
        '你的 ' +
        plan.name +
        ' 充值申请已提交，金额 ' +
        plan.currency +
        ' ' +
        (plan.amountCents / 100).toFixed(2) +
        '，请等待管理员确认。',
      linkUrl: '/billing',
      sourceType: 'billingOrder',
      sourceId: order.id,
    });

    return this.toOrderSummary(order);
  }

  async getAdminUserOverview(userId: string): Promise<BillingOverview> {
    await this.syncExpiredEntitlements();
    return this.buildOverview(userId);
  }

  async listAdminOrders(
    query: ListAdminBillingOrdersQuery,
  ): Promise<ListBillingOrdersResponse> {
    await this.syncExpiredEntitlements();
    const where: Prisma.BillingOrderWhereInput = {};
    if (query.status) where.status = query.status as PrismaBillingOrderStatus;
    if (query.userId) where.userId = query.userId;

    const rows = await this.prisma.billingOrder.findMany({
      where,
      include: billingOrderInclude,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((order) => this.toOrderSummary(order));
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  async confirmRechargeOrder(
    adminId: string,
    orderId: string,
    dto: AdminConfirmBillingOrderDto,
  ): Promise<BillingOverview> {
    await this.syncExpiredEntitlements();
    const order = await this.prisma.billingOrder.findUnique({
      where: { id: orderId },
    });
    if (!order) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Billing order not found.',
      });
    }
    if (order.status !== PrismaBillingOrderStatus.PENDING) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'Only PENDING orders can be confirmed. Current status: ' + order.status + '.',
      });
    }

    const now = new Date();
    const durationMs = Math.max(
      1,
      (order.endsAt?.getTime() ?? now.getTime() + 30 * 24 * 60 * 60 * 1000) -
        order.createdAt.getTime(),
    );
    const expiresAt = new Date(now.getTime() + durationMs);

    await this.prisma.$transaction(async (tx) => {
      await tx.planGrant.updateMany({
        where: { userId: order.userId, status: PrismaPlanGrantStatus.ACTIVE },
        data: {
          status: PrismaPlanGrantStatus.REVOKED,
          revokedAt: now,
          revokedById: adminId,
          revocationReason: 'Superseded by confirmed recharge order.',
        },
      });

      await tx.billingOrder.update({
        where: { id: order.id },
        data: {
          status: PrismaBillingOrderStatus.PAID,
          paidAt: now,
          startsAt: now,
          endsAt: expiresAt,
          createdById: adminId,
          notes: [order.notes, dto.notes ? 'adminNotes=' + dto.notes : null]
            .filter(Boolean)
            .join('\n'),
        },
      });

      await tx.planGrant.create({
        data: {
          userId: order.userId,
          planTier: order.planTier,
          status: PrismaPlanGrantStatus.ACTIVE,
          source: order.source,
          startsAt: now,
          expiresAt,
          notes: dto.notes ?? order.notes ?? null,
          orderId: order.id,
          grantedById: adminId,
        },
      });

      await tx.user.update({
        where: { id: order.userId },
        data: {
          planTier: order.planTier,
          planExpiresAt: expiresAt,
        },
      });
    });

    await this.messages.sendSystemMessages({
      userIds: [order.userId],
      type: INBOX_MESSAGE_TYPES.BILLING,
      title: '充值订单已确认',
      content:
        '你的 ' +
        order.title +
        ' 已确认生效，订阅有效期至 ' +
        expiresAt.toLocaleString('zh-CN', { hour12: false }) +
        '。',
      linkUrl: '/billing',
      sourceType: 'billingOrder',
      sourceId: order.id,
      createdById: adminId,
    });

    return this.buildOverview(order.userId);
  }

  async cancelRechargeOrder(
    adminId: string,
    orderId: string,
    dto: AdminCancelBillingOrderDto,
  ): Promise<BillingOrderSummary> {
    const order = await this.prisma.billingOrder.findUnique({
      where: { id: orderId },
      include: billingOrderInclude,
    });
    if (!order) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Billing order not found.',
      });
    }
    if (order.status !== PrismaBillingOrderStatus.PENDING) {
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'Only PENDING orders can be cancelled. Current status: ' + order.status + '.',
      });
    }

    const updated = await this.prisma.billingOrder.update({
      where: { id: orderId },
      data: {
        status: PrismaBillingOrderStatus.CANCELLED,
        createdById: adminId,
        notes: [order.notes, dto.reason ? 'cancelReason=' + dto.reason : null]
          .filter(Boolean)
          .join('\n'),
      },
      include: billingOrderInclude,
    });

    await this.messages.sendSystemMessages({
      userIds: [order.userId],
      type: INBOX_MESSAGE_TYPES.BILLING,
      title: '充值订单已取消',
      content: dto.reason
        ? '你的 ' + order.title + ' 已被取消。原因：' + dto.reason
        : '你的 ' + order.title + ' 已被取消。',
      linkUrl: '/billing',
      sourceType: 'billingOrder',
      sourceId: order.id,
      createdById: adminId,
    });

    return this.toOrderSummary(updated);
  }

  async grantPlan(
    adminId: string,
    userId: string,
    dto: AdminGrantPlanDto,
  ): Promise<BillingOverview> {
    await this.syncExpiredEntitlements();
    const user = await this.users.findById(userId);
    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }

    const now = new Date();
    const startsAt = now;
    const expiresAt = dto.expiresAt
      ? new Date(dto.expiresAt)
      : new Date(now.getTime() + (dto.durationDays ?? 30) * 24 * 60 * 60 * 1000);

    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= now) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Plan expiry must be a valid future time.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.planGrant.updateMany({
        where: {
          userId,
          status: PrismaPlanGrantStatus.ACTIVE,
        },
        data: {
          status: PrismaPlanGrantStatus.REVOKED,
          revokedAt: now,
          revokedById: adminId,
          revocationReason: 'Superseded by a newer entitlement grant.',
        },
      });

      const order = await tx.billingOrder.create({
        data: {
          userId,
          planTier: dto.planTier as PrismaPlanTier,
          title: dto.title,
          status: PrismaBillingOrderStatus.PAID,
          source: PrismaBillingOrderSource.ADMIN_MANUAL,
          amountCents: dto.amountCents,
          currency: dto.currency.toUpperCase(),
          notes: dto.notes ?? null,
          paidAt: now,
          startsAt,
          endsAt: expiresAt,
          createdById: adminId,
        },
      });

      await tx.planGrant.create({
        data: {
          userId,
          planTier: dto.planTier as PrismaPlanTier,
          status: PrismaPlanGrantStatus.ACTIVE,
          source: PrismaBillingOrderSource.ADMIN_MANUAL,
          startsAt,
          expiresAt,
          notes: dto.notes ?? null,
          orderId: order.id,
          grantedById: adminId,
        },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          planTier: dto.planTier as PrismaPlanTier,
          planExpiresAt: expiresAt,
        },
      });
    });

    await this.messages.sendSystemMessages({
      userIds: [userId],
      type: INBOX_MESSAGE_TYPES.BILLING,
      title: '订阅资格已开通',
      content:
        '管理员已为你开通 ' +
        dto.title +
        '，资格有效期至 ' +
        expiresAt.toLocaleString('zh-CN', { hour12: false }) +
        '。',
      linkUrl: '/billing',
      sourceType: 'billing',
      sourceId: userId,
      createdById: adminId,
    });

    return this.buildOverview(userId);
  }

  async revokePlan(
    adminId: string,
    userId: string,
    dto: AdminRevokePlanDto,
  ): Promise<BillingOverview> {
    await this.syncExpiredEntitlements();
    const user = await this.users.findById(userId);
    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.planGrant.updateMany({
        where: {
          userId,
          status: PrismaPlanGrantStatus.ACTIVE,
        },
        data: {
          status: PrismaPlanGrantStatus.REVOKED,
          revokedAt: now,
          revokedById: adminId,
          revocationReason: dto.reason ?? 'Revoked by administrator.',
        },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          planTier: PLAN_TIERS.FREE,
          planExpiresAt: null,
        },
      });
    });

    await this.messages.sendSystemMessages({
      userIds: [userId],
      type: INBOX_MESSAGE_TYPES.BILLING,
      title: '订阅资格已回收',
      content: dto.reason
        ? '管理员已回收你的订阅资格。原因：' + dto.reason
        : '管理员已回收你的订阅资格。',
      linkUrl: '/billing',
      sourceType: 'billing',
      sourceId: userId,
      createdById: adminId,
    });

    return this.buildOverview(userId);
  }

  async syncExpiredEntitlements(): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.planGrant.updateMany({
        where: {
          status: PrismaPlanGrantStatus.ACTIVE,
          expiresAt: { lte: now },
        },
        data: {
          status: PrismaPlanGrantStatus.EXPIRED,
        },
      }),
      this.prisma.user.updateMany({
        where: {
          planTier: { not: PLAN_TIERS.FREE },
          planExpiresAt: { lte: now },
        },
        data: {
          planTier: PLAN_TIERS.FREE,
          planExpiresAt: null,
        },
      }),
    ]);
  }

  private async buildOverview(userId: string): Promise<BillingOverview> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        planTier: true,
        planExpiresAt: true,
        isActive: true,
      },
    });
    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }

    const [orders, grants] = await Promise.all([
      this.prisma.billingOrder.findMany({
        where: { userId },
        include: billingOrderInclude,
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.planGrant.findMany({
        where: { userId },
        include: planGrantInclude,
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const activeGrant = grants.find((grant) => grant.status === PrismaPlanGrantStatus.ACTIVE) ?? null;

    return {
      status: this.toStatus(user, activeGrant),
      recentOrders: orders.map((order) => this.toOrderSummary(order)),
      recentGrants: grants.map((grant) => this.toGrantSummary(grant)),
    };
  }

  private toStatus(
    user: {
      id: string;
      planTier: PrismaPlanTier;
      planExpiresAt: Date | null;
      isActive: boolean;
    },
    activeGrant: PlanGrantWithActors | null,
  ): BillingStatusSummary {
    return {
      userId: user.id,
      currentPlanTier: user.planTier,
      isPaidActive:
        user.isActive &&
        user.planTier !== PLAN_TIERS.FREE &&
        (!user.planExpiresAt || user.planExpiresAt > new Date()),
      planExpiresAt: user.planExpiresAt?.toISOString() ?? null,
      activeGrantId: activeGrant?.id ?? null,
      activeGrantSource: activeGrant ? (activeGrant.source as BillingOrderSource) : null,
      activeGrantCreatedAt: activeGrant?.createdAt.toISOString() ?? null,
      canSubmitCustomNodes: this.users.canSubmitCustomNodes(user),
    };
  }

  private toOrderSummary(order: BillingOrderWithCreator): BillingOrderSummary {
    return {
      id: order.id,
      userId: order.userId,
      userEmail: order.user?.email ?? null,
      userDisplayName: order.user?.displayName ?? null,
      planTier: order.planTier,
      title: order.title,
      status: order.status as BillingOrderStatus,
      source: order.source as BillingOrderSource,
      amountCents: order.amountCents,
      currency: order.currency,
      notes: order.notes,
      paidAt: order.paidAt?.toISOString() ?? null,
      startsAt: order.startsAt?.toISOString() ?? null,
      endsAt: order.endsAt?.toISOString() ?? null,
      createdById: order.createdById,
      createdByEmail: order.createdBy?.email ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    };
  }

  private toGrantSummary(grant: PlanGrantWithActors): PlanGrantSummary {
    return {
      id: grant.id,
      userId: grant.userId,
      planTier: grant.planTier,
      status: grant.status as PlanGrantStatus,
      source: grant.source as BillingOrderSource,
      startsAt: grant.startsAt.toISOString(),
      expiresAt: grant.expiresAt?.toISOString() ?? null,
      notes: grant.notes,
      orderId: grant.orderId,
      grantedById: grant.grantedById,
      grantedByEmail: grant.grantedBy?.email ?? null,
      revokedById: grant.revokedById,
      revokedByEmail: grant.revokedBy?.email ?? null,
      revokedAt: grant.revokedAt?.toISOString() ?? null,
      revocationReason: grant.revocationReason,
      createdAt: grant.createdAt.toISOString(),
      updatedAt: grant.updatedAt.toISOString(),
    };
  }

  private requirePlan(planId: BillingPlanId): BillingPlanSummary {
    return BILLING_PLANS[planId];
  }
}
