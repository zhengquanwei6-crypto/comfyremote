import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

import {
  bulkJobActionDtoSchema,
  createJobDtoSchema,
  listJobsQuerySchema,
  type BulkJobActionDto,
  type BulkJobActionResult,
  type CreateJobDto,
  type JobDetail,
  type ListJobsQuery,
  type ListJobsResponse,
  type Me,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { JobService } from './job.service';

@Controller('jobs')
export class JobController {
  constructor(
    private readonly jobs: JobService,
    private readonly audit: AuditService,
  ) {}

  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ default: true, login: true, upload: true, public: true })
  @Throttle({ submit: { ttl: 60_000, limit: 30 } })
  @Post()
  async create(
    @Body(new ZodValidationPipe(createJobDtoSchema)) dto: CreateJobDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<JobDetail> {
    const job = await this.jobs.create(user.id, dto);
    await this.audit.record({
      action: 'job.submit',
      userId: user.id,
      targetType: 'job',
      targetId: job.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        workflowTemplateId: job.workflowTemplateId,
        workflowVersion: job.workflowVersion,
      },
    });
    return job;
  }

  @Get()
  list(
    @Query(new ZodValidationPipe(listJobsQuerySchema)) query: ListJobsQuery,
    @CurrentUser() user: Me,
  ): Promise<ListJobsResponse> {
    return this.jobs.list(user, query);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<JobDetail> {
    return this.jobs.findForUser(user.id, id);
  }

  @Post(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<JobDetail> {
    const job = await this.jobs.cancel(user.id, id);
    await this.audit.record({
      action: 'job.cancel',
      userId: user.id,
      targetType: 'job',
      targetId: job.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        previousStatus: null,
        comfyPromptId: job.comfyPromptId,
      },
    });
    return job;
  }

  /**
   * Delete a single terminal job. Active jobs must be cancelled first
   * (enforced inside the service with `JOB_NOT_DELETABLE`).
   */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<void> {
    await this.jobs.deleteOne(user.id, id);
    await this.audit.record({
      action: 'job.delete',
      userId: user.id,
      targetType: 'job',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  /**
   * Bulk cancel. Each id is evaluated independently so one bad id
   * cannot fail the whole batch; the response enumerates skipped
   * entries with reasons so the client can surface a summary toast.
   */
  @Post('bulk/cancel')
  async bulkCancel(
    @Body(new ZodValidationPipe(bulkJobActionDtoSchema)) dto: BulkJobActionDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<BulkJobActionResult> {
    const result = await this.jobs.bulkCancel(user.id, dto.ids);
    await this.audit.record({
      action: 'job.bulk_cancel',
      userId: user.id,
      targetType: 'job',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        requested: dto.ids.length,
        succeeded: result.succeeded.length,
        skipped: result.skipped.length,
      },
    });
    return result;
  }

  /** Bulk delete (terminal jobs only, per-id skip reasons). */
  @Post('bulk/delete')
  async bulkDelete(
    @Body(new ZodValidationPipe(bulkJobActionDtoSchema)) dto: BulkJobActionDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<BulkJobActionResult> {
    const result = await this.jobs.bulkDelete(user.id, dto.ids);
    await this.audit.record({
      action: 'job.bulk_delete',
      userId: user.id,
      targetType: 'job',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        requested: dto.ids.length,
        succeeded: result.succeeded.length,
        skipped: result.skipped.length,
      },
    });
    return result;
  }

  /**
   * One-tap "clear my queue" — cancels every QUEUED/RUNNING job this
   * user currently owns. Uses the same race-safe cancel path under
   * the hood so worker state stays consistent.
   */
  @Post('queue/clear')
  async clearQueue(
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<BulkJobActionResult> {
    const result = await this.jobs.clearQueue(user.id);
    await this.audit.record({
      action: 'job.queue_clear',
      userId: user.id,
      targetType: 'job',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        succeeded: result.succeeded.length,
        skipped: result.skipped.length,
      },
    });
    return result;
  }
}
