import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  createAnnouncementDtoSchema,
  listAnnouncementsQuerySchema,
  updateAnnouncementDtoSchema,
  type AnnouncementSummary,
  type CreateAnnouncementDto,
  type ListAnnouncementsQuery,
  type ListAnnouncementsResponse,
  type Me,
  type UpdateAnnouncementDto,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { AnnouncementService } from './announcement.service';

@Controller('announcements')
export class AnnouncementController {
  constructor(
    private readonly announcements: AnnouncementService,
    private readonly audit: AuditService,
  ) {}

  @Get('active')
  listActive(
    @CurrentUser() user: Me,
    @Query(new ZodValidationPipe(listAnnouncementsQuerySchema))
    query: ListAnnouncementsQuery,
  ): Promise<ListAnnouncementsResponse> {
    return this.announcements.listActiveForUser(user.id, user.planTier, query);
  }

  @Post(':id/ack')
  async acknowledge(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<AnnouncementSummary> {
    const announcement = await this.announcements.acknowledge(user.id, id);
    await this.audit.record({
      action: 'announcement.ack',
      userId: user.id,
      targetType: 'announcement',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return announcement;
  }
}

@Roles('ADMIN')
@Controller('admin/announcements')
export class AdminAnnouncementController {
  constructor(
    private readonly announcements: AnnouncementService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listAnnouncementsQuerySchema))
    query: ListAnnouncementsQuery,
  ): Promise<ListAnnouncementsResponse> {
    return this.announcements.listAdmin(query);
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createAnnouncementDtoSchema))
    dto: CreateAnnouncementDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<AnnouncementSummary> {
    const announcement = await this.announcements.create(admin.id, dto);
    await this.audit.record({
      action: 'announcement.create',
      userId: admin.id,
      targetType: 'announcement',
      targetId: announcement.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        title: dto.title,
        type: dto.type,
      },
    });
    return announcement;
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateAnnouncementDtoSchema))
    dto: UpdateAnnouncementDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<AnnouncementSummary> {
    const announcement = await this.announcements.update(id, dto);
    await this.audit.record({
      action: 'announcement.update',
      userId: admin.id,
      targetType: 'announcement',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { fields: Object.keys(dto) },
    });
    return announcement;
  }

  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<{ success: true }> {
    await this.announcements.delete(id);
    await this.audit.record({
      action: 'announcement.delete',
      userId: admin.id,
      targetType: 'announcement',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return { success: true };
  }
}
