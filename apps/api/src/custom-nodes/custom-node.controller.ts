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
  createCustomNodeSubmissionDtoSchema,
  disableCustomNodeSubmissionDtoSchema,
  listCustomNodeSubmissionsQuerySchema,
  presignCustomNodeUploadDtoSchema,
  publishCustomNodeSubmissionDtoSchema,
  reviewCustomNodeSubmissionDtoSchema,
  type CreateCustomNodeSubmissionDto,
  type CustomNodeSubmissionDetail,
  type CustomNodeSubmissionSummary,
  type CustomNodeUploadTicket,
  type DisableCustomNodeSubmissionDto,
  type ListCustomNodeSubmissionsQuery,
  type ListCustomNodeSubmissionsResponse,
  type Me,
  type PresignCustomNodeUploadDto,
  type PublishCustomNodeSubmissionDto,
  type ReviewCustomNodeSubmissionDto,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { CustomNodeService } from './custom-node.service';

@Controller('custom-nodes')
export class CustomNodeController {
  constructor(
    private readonly customNodes: CustomNodeService,
    private readonly audit: AuditService,
  ) {}

  @Post('uploads/presign')
  async presignUpload(
    @Body(new ZodValidationPipe(presignCustomNodeUploadDtoSchema))
    dto: PresignCustomNodeUploadDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<CustomNodeUploadTicket> {
    const ticket = await this.customNodes.presignUpload(user.id, dto);
    await this.audit.record({
      action: 'customNode.upload.requested',
      userId: user.id,
      targetType: 'customNodeUpload',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        filename: dto.filename,
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
      },
    });
    return ticket;
  }

  @Post('submissions')
  async create(
    @Body(new ZodValidationPipe(createCustomNodeSubmissionDtoSchema))
    dto: CreateCustomNodeSubmissionDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.customNodes.createSubmission(user.id, dto);
    await this.audit.record({
      action: 'customNode.submission.create',
      userId: user.id,
      targetType: 'customNodeSubmission',
      targetId: submission.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        name: dto.name,
        version: dto.version,
        packageFilename: dto.packageFilename,
      },
    });
    return submission;
  }

  @Get('submissions/me')
  listMine(
    @CurrentUser() user: Me,
    @Query(new ZodValidationPipe(listCustomNodeSubmissionsQuerySchema))
    query: ListCustomNodeSubmissionsQuery,
  ): Promise<ListCustomNodeSubmissionsResponse> {
    return this.customNodes.listMine(user.id, query);
  }

  @Get('submissions/:id')
  findMineDetail(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<CustomNodeSubmissionDetail> {
    return this.customNodes.findMineDetail(user.id, id);
  }
}

@Roles('ADMIN')
@Controller('admin/custom-nodes')
export class AdminCustomNodeController {
  constructor(
    private readonly customNodes: CustomNodeService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listCustomNodeSubmissionsQuerySchema))
    query: ListCustomNodeSubmissionsQuery,
  ): Promise<ListCustomNodeSubmissionsResponse> {
    return this.customNodes.listAdmin(query);
  }

  @Get(':id')
  findDetail(
    @Param('id') id: string,
  ): Promise<CustomNodeSubmissionDetail> {
    return this.customNodes.findAdminDetail(id);
  }

  @Patch(':id/review')
  async review(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reviewCustomNodeSubmissionDtoSchema))
    dto: ReviewCustomNodeSubmissionDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.customNodes.review(id, admin.id, dto);
    await this.audit.record({
      action: 'customNode.submission.review',
      userId: admin.id,
      targetType: 'customNodeSubmission',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        decision: dto.decision,
      },
    });
    return submission;
  }

  @Patch(':id/publish')
  async publish(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(publishCustomNodeSubmissionDtoSchema))
    dto: PublishCustomNodeSubmissionDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.customNodes.publish(id, admin.id, dto);
    await this.audit.record({
      action: 'customNode.submission.publish',
      userId: admin.id,
      targetType: 'customNodeSubmission',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        isShared: dto.isShared ?? false,
      },
    });
    return submission;
  }

  @Patch(':id/disable')
  async disable(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(disableCustomNodeSubmissionDtoSchema))
    dto: DisableCustomNodeSubmissionDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<CustomNodeSubmissionSummary> {
    const submission = await this.customNodes.disable(id, admin.id, dto);
    await this.audit.record({
      action: 'customNode.submission.disable',
      userId: admin.id,
      targetType: 'customNodeSubmission',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        targetStatus: dto.targetStatus,
      },
    });
    return submission;
  }
}
