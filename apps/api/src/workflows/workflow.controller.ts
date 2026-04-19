import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
  analyzeWorkflowDtoSchema,
  createWorkflowTemplateDtoSchema,
  ERROR_CODES,
  listWorkflowTemplatesQuerySchema,
  updateWorkflowTemplateDtoSchema,
  type AnalyzeWorkflowDto,
  type AnalyzeWorkflowResponse,
  type CreateWorkflowTemplateDto,
  type ListWorkflowTemplatesQuery,
  type ListWorkflowTemplatesResponse,
  type Me,
  type UpdateWorkflowTemplateDto,
  type WorkflowTemplateDetail,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { WorkflowAnalyzerService } from './workflow-analyzer.service';
import { WorkflowService } from './workflow.service';

@Controller('workflows')
export class WorkflowController {
  constructor(
    private readonly workflows: WorkflowService,
    private readonly analyzer: WorkflowAnalyzerService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Inspect an uploaded ComfyUI graph and surface candidate params.
   * Declared BEFORE `@Get(':id')` so the router matches the literal
   * path first instead of treating "analyze" as a workflow id.
   */
  @Post('analyze')
  @HttpCode(HttpStatus.OK)
  analyze(
    @Body(new ZodValidationPipe(analyzeWorkflowDtoSchema))
    dto: AnalyzeWorkflowDto,
  ): AnalyzeWorkflowResponse {
    const response = this.analyzer.analyze(dto.graph);
    if (response.params.length === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.WORKFLOW_NO_EDITABLE_PARAMS,
        message:
          'No editable parameters were detected in this workflow. Make sure you exported via "Save (API Format)".',
      });
    }
    return response;
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createWorkflowTemplateDtoSchema))
    dto: CreateWorkflowTemplateDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<WorkflowTemplateDetail> {
    const wf = await this.workflows.create(user.id, dto);
    await this.audit.record({
      action: 'workflow.create',
      userId: user.id,
      targetType: 'workflow',
      targetId: wf.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { name: wf.name, version: wf.version },
    });
    return wf;
  }

  @Get()
  list(
    @Query(new ZodValidationPipe(listWorkflowTemplatesQuerySchema))
    query: ListWorkflowTemplatesQuery,
    @CurrentUser() user: Me,
  ): Promise<ListWorkflowTemplatesResponse> {
    return this.workflows.list(query, user);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<WorkflowTemplateDetail> {
    return this.workflows.findDetail(id, user);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateWorkflowTemplateDtoSchema))
    dto: UpdateWorkflowTemplateDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<WorkflowTemplateDetail> {
    const wf = await this.workflows.update(id, dto, user);
    await this.audit.record({
      action: 'workflow.update',
      userId: user.id,
      targetType: 'workflow',
      targetId: wf.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { fields: Object.keys(dto), version: wf.version },
    });
    return wf;
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<void> {
    await this.workflows.remove(id, user);
    await this.audit.record({
      action: 'workflow.delete',
      userId: user.id,
      targetType: 'workflow',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }
}
