import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

import {
  createJobDtoSchema,
  listJobsQuerySchema,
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
    return this.jobs.list(user.id, query);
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
}
