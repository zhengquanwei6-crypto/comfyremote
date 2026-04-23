import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  createAdminMessageDtoSchema,
  listAdminMessagesQuerySchema,
  listMessagesQuerySchema,
  type CreateAdminMessageDto,
  type CreateAdminMessageResult,
  type InboxMessageSummary,
  type ListAdminMessagesQuery,
  type ListMessagesQuery,
  type ListMessagesResponse,
  type Me,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { MessageService } from './message.service';

@Controller('messages')
export class MessageController {
  constructor(
    private readonly messages: MessageService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  listMine(
    @CurrentUser() user: Me,
    @Query(new ZodValidationPipe(listMessagesQuerySchema))
    query: ListMessagesQuery,
  ): Promise<ListMessagesResponse> {
    return this.messages.listMine(user.id, query);
  }

  @Patch(':id/read')
  async markRead(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<InboxMessageSummary> {
    const message = await this.messages.markRead(user.id, id);
    await this.audit.record({
      action: 'message.read',
      userId: user.id,
      targetType: 'inboxMessage',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return message;
  }

  @Post('read-all')
  async markAllRead(
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<{ updatedCount: number }> {
    const result = await this.messages.markAllRead(user.id);
    await this.audit.record({
      action: 'message.read_all',
      userId: user.id,
      targetType: 'inboxMessage',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { updatedCount: result.updatedCount },
    });
    return result;
  }
}

@Roles('ADMIN')
@Controller('admin/messages')
export class AdminMessageController {
  constructor(
    private readonly messages: MessageService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listAdminMessagesQuerySchema))
    query: ListAdminMessagesQuery,
  ): Promise<ListMessagesResponse> {
    return this.messages.listAdmin(query);
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createAdminMessageDtoSchema))
    dto: CreateAdminMessageDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<CreateAdminMessageResult> {
    const result = await this.messages.createAdminBroadcast(admin.id, dto);
    await this.audit.record({
      action: 'admin.message.create',
      userId: admin.id,
      targetType: 'inboxMessage',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        title: dto.title,
        audience: dto.audience,
        recipientCount: result.recipientCount,
      },
    });
    return result;
  }
}
