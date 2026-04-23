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
  createWorkflowPresetDtoSchema,
  createWorkflowTemplateDtoSchema,
  ERROR_CODES,
  listWorkflowTemplatesQuerySchema,
  updateWorkflowPresetDtoSchema,
  updateWorkflowTemplateDtoSchema,
  type AnalyzeWorkflowDto,
  type AnalyzeWorkflowResponse,
  type CreateWorkflowPresetDto,
  type CreateWorkflowTemplateDto,
  type ListWorkflowPresetsResponse,
  type ListWorkflowTemplatesQuery,
  type ListWorkflowTemplatesResponse,
  type Me,
  type UpdateWorkflowPresetDto,
  type UpdateWorkflowTemplateDto,
  type WorkflowTemplateDetail,
  type WorkflowPresetSummary,
} from '@comfyremote/shared';

import { AiEnhancementService } from '../ai/ai-enhancement.service';
import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../auth/auth.decorators';
import { ComfyGateway } from '../comfy/comfy.gateway';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SettingsService } from '../settings/settings.service';

import { WorkflowAnalyzerService } from './workflow-analyzer.service';
import { WorkflowPresetService } from './workflow-preset.service';
import { WorkflowService } from './workflow.service';

@Controller('workflows')
export class WorkflowController {
  constructor(
    private readonly workflows: WorkflowService,
    private readonly analyzer: WorkflowAnalyzerService,
    private readonly ai: AiEnhancementService,
    private readonly presets: WorkflowPresetService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly comfy: ComfyGateway,
  ) {}

  /**
   * Inspect an uploaded ComfyUI graph and surface candidate params.
   * Declared BEFORE `@Get(':id')` so the router matches the literal
   * path first instead of treating "analyze" as a workflow id.
   */
  @Post('analyze')
  @HttpCode(HttpStatus.OK)
  async analyze(
    @Body(new ZodValidationPipe(analyzeWorkflowDtoSchema))
    dto: AnalyzeWorkflowDto,
    @CurrentUser() user: Me,
  ): Promise<AnalyzeWorkflowResponse> {
    let objectInfo: Record<string, unknown> | null = null;
    try {
      const comfyBaseUrl = await this.settings.resolveBaseUrlForUser(user.id);
      const info = await this.comfy.getObjectInfo(comfyBaseUrl);
      if (info.ok) objectInfo = info.objectInfo;
    } catch {
      objectInfo = null;
    }

    const response = this.analyzer.analyze(dto.graph, { objectInfo });
    if (response.params.length === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.WORKFLOW_NO_EDITABLE_PARAMS,
        message:
          'No editable parameters were detected in this workflow. Make sure you exported via "Save (API Format)".',
      });
    }
    const access = await this.ai.requireWorkflowAnalysisAccess(user, dto.modelId);
    if (!access.ok) return { ...response, aiUnavailableReason: access.reason };
    return this.ai.enhanceWorkflowAnalysis(response, {
      userId: user.id,
      modelId: access.modelId,
      graph: dto.graph,
      objectInfo,
    });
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

  @Get(':id/presets')
  listPresets(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<ListWorkflowPresetsResponse> {
    return this.presets.list(id, user);
  }

  @Post(':id/presets')
  async createPreset(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createWorkflowPresetDtoSchema))
    dto: CreateWorkflowPresetDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<WorkflowPresetSummary> {
    const preset = await this.presets.create(id, user, dto);
    await this.audit.record({
      action: 'workflow.preset.create',
      userId: user.id,
      targetType: 'workflow_preset',
      targetId: preset.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { workflowTemplateId: id, name: preset.name },
    });
    return preset;
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('presets/:presetId')
  async removePreset(
    @Param('presetId') presetId: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<void> {
    await this.presets.remove(presetId, user);
    await this.audit.record({
      action: 'workflow.preset.delete',
      userId: user.id,
      targetType: 'workflow_preset',
      targetId: presetId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Patch('presets/:presetId')
  async updatePreset(
    @Param('presetId') presetId: string,
    @Body(new ZodValidationPipe(updateWorkflowPresetDtoSchema))
    dto: UpdateWorkflowPresetDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<WorkflowPresetSummary> {
    const preset = await this.presets.update(presetId, user, dto);
    await this.audit.record({
      action: 'workflow.preset.update',
      userId: user.id,
      targetType: 'workflow_preset',
      targetId: presetId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { fields: Object.keys(dto) },
    });
    return preset;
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
