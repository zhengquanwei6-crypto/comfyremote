import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  listAdminJobsQuerySchema,
  listAuditLogsQuerySchema,
  listUsersQuerySchema,
  type AdminSystemStats,
  type AdminUserUsage,
  type JobDetail,
  type ListAdminJobsQuery,
  type ListAuditLogsQuery,
  type ListAuditLogsResponse,
  type ListJobsResponse,
  updateUserDtoSchema,
  type ListUsersQuery,
  type ListUsersResponse,
  type Me,
  type UpdateUserDto,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { JobService } from '../jobs/job.service';
import { StatsService } from '../stats/stats.service';

import { UserService } from './user.service';

@Roles('ADMIN')
@Controller('admin/users')
export class AdminController {
  constructor(
    private readonly users: UserService,
    private readonly audit: AuditService,
    private readonly stats: StatsService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listUsersQuerySchema))
    query: ListUsersQuery,
  ): Promise<ListUsersResponse> {
    return this.users.listAll(query);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserDtoSchema))
    dto: UpdateUserDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<Me> {
    const user = await this.users.updateByAdmin(id, dto);
    await this.audit.record({
      action: 'admin.user.update',
      userId: admin.id,
      targetType: 'user',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { fields: Object.keys(dto) },
    });
    return user;
  }

  @Get(':id/usage')
  usage(
    @Param('id') id: string,
  ): Promise<AdminUserUsage> {
    return this.stats.getAdminUserUsage(id);
  }
}

@Roles('ADMIN')
@Controller('admin')
export class AdminOpsController {
  constructor(
    private readonly audit: AuditService,
    private readonly jobs: JobService,
    private readonly stats: StatsService,
  ) {}

  @Get('jobs')
  listJobs(
    @Query(new ZodValidationPipe(listAdminJobsQuerySchema))
    query: ListAdminJobsQuery,
    @CurrentUser() admin: Me,
  ): Promise<ListJobsResponse> {
    return this.jobs.list(admin, { ...query, mineOnly: false });
  }

  @Post('jobs/:id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelJob(
    @Param('id') id: string,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<JobDetail> {
    const job = await this.jobs.cancelAsAdmin(id);
    await this.audit.record({
      action: 'admin.job.cancel',
      userId: admin.id,
      targetType: 'job',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return job;
  }

  @Get('audit-logs')
  listAuditLogs(
    @Query(new ZodValidationPipe(listAuditLogsQuerySchema))
    query: ListAuditLogsQuery,
  ): Promise<ListAuditLogsResponse> {
    return this.audit.list(query);
  }

  @Get('stats')
  systemStats(): Promise<AdminSystemStats> {
    return this.stats.getAdminSystemStats();
  }
}
