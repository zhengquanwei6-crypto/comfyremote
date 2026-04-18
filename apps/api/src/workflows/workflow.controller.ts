import {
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
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  ROLES,
  createWorkflowTemplateDtoSchema,
  listWorkflowTemplatesQuerySchema,
  updateWorkflowTemplateDtoSchema,
  type CreateWorkflowTemplateDto,
  type ListWorkflowTemplatesQuery,
  type ListWorkflowTemplatesResponse,
  type Me,
  type UpdateWorkflowTemplateDto,
  type WorkflowTemplateDetail,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { WorkflowService } from './workflow.service';

@Controller('workflows')
export class WorkflowController {
  constructor(
    private readonly workflows: WorkflowService,
    private readonly audit: AuditService,
  ) {}

  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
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
  ): Promise<ListWorkflowTemplatesResponse> {
    return this.workflows.list(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<WorkflowTemplateDetail> {
    return this.workflows.findDetail(id);
  }

  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateWorkflowTemplateDtoSchema))
    dto: UpdateWorkflowTemplateDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<WorkflowTemplateDetail> {
    const wf = await this.workflows.update(id, dto);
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

  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<void> {
    await this.workflows.remove(id);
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
