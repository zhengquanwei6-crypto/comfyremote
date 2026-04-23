import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  adminGrantPlanDtoSchema,
  adminCancelBillingOrderDtoSchema,
  adminConfirmBillingOrderDtoSchema,
  adminRevokePlanDtoSchema,
  createRechargeOrderDtoSchema,
  listAdminBillingOrdersQuerySchema,
  type AdminGrantPlanDto,
  type AdminCancelBillingOrderDto,
  type AdminConfirmBillingOrderDto,
  type AdminRevokePlanDto,
  type BillingOrderSummary,
  type BillingOverview,
  type BillingPlanSummary,
  type CreateRechargeOrderDto,
  type ListAdminBillingOrdersQuery,
  type ListBillingOrdersResponse,
  type Me,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { BillingService } from './billing.service';

@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('me')
  myOverview(@CurrentUser() user: Me): Promise<BillingOverview> {
    return this.billing.getMyOverview(user.id);
  }

  @Get('plans')
  listPlans(): BillingPlanSummary[] {
    return this.billing.listPlans();
  }

  @Post('orders')
  createRechargeOrder(
    @CurrentUser() user: Me,
    @Body(new ZodValidationPipe(createRechargeOrderDtoSchema))
    dto: CreateRechargeOrderDto,
  ): Promise<BillingOrderSummary> {
    return this.billing.createRechargeOrder(user.id, dto);
  }
}

@Roles('ADMIN')
@Controller('admin/billing/orders')
export class AdminBillingOrdersController {
  constructor(
    private readonly billing: BillingService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  listOrders(
    @Query(new ZodValidationPipe(listAdminBillingOrdersQuerySchema))
    query: ListAdminBillingOrdersQuery,
  ): Promise<ListBillingOrdersResponse> {
    return this.billing.listAdminOrders(query);
  }

  @Post(':orderId/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmOrder(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(adminConfirmBillingOrderDtoSchema))
    dto: AdminConfirmBillingOrderDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<BillingOverview> {
    const overview = await this.billing.confirmRechargeOrder(admin.id, orderId, dto);
    await this.audit.record({
      action: 'admin.billing.order.confirm',
      userId: admin.id,
      targetType: 'billingOrder',
      targetId: orderId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return overview;
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelOrder(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(adminCancelBillingOrderDtoSchema))
    dto: AdminCancelBillingOrderDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<BillingOrderSummary> {
    const order = await this.billing.cancelRechargeOrder(admin.id, orderId, dto);
    await this.audit.record({
      action: 'admin.billing.order.cancel',
      userId: admin.id,
      targetType: 'billingOrder',
      targetId: orderId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { reason: dto.reason ?? null },
    });
    return order;
  }
}

@Roles('ADMIN')
@Controller('admin/users/:userId/billing')
export class AdminBillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  overview(@Param('userId') userId: string): Promise<BillingOverview> {
    return this.billing.getAdminUserOverview(userId);
  }

  @Post('grant')
  @HttpCode(HttpStatus.OK)
  async grant(
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(adminGrantPlanDtoSchema))
    dto: AdminGrantPlanDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<BillingOverview> {
    const overview = await this.billing.grantPlan(admin.id, userId, dto);
    await this.audit.record({
      action: 'admin.billing.grant',
      userId: admin.id,
      targetType: 'user',
      targetId: userId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        planTier: dto.planTier,
        durationDays: dto.durationDays ?? null,
        expiresAt: dto.expiresAt ?? null,
        amountCents: dto.amountCents,
      },
    });
    return overview;
  }

  @Post('revoke')
  @HttpCode(HttpStatus.OK)
  async revoke(
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(adminRevokePlanDtoSchema))
    dto: AdminRevokePlanDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<BillingOverview> {
    const overview = await this.billing.revokePlan(admin.id, userId, dto);
    await this.audit.record({
      action: 'admin.billing.revoke',
      userId: admin.id,
      targetType: 'user',
      targetId: userId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        reason: dto.reason ?? null,
      },
    });
    return overview;
  }
}
