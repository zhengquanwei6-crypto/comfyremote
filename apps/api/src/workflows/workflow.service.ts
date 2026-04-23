import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type WorkflowTemplate } from '@prisma/client';

import {
  ERROR_CODES,
  JOB_STATUSES,
  ROLES,
  type CreateWorkflowTemplateDto,
  type ListWorkflowTemplatesQuery,
  type ListWorkflowTemplatesResponse,
  type Me,
  type ParamBindings,
  type ParamSchema,
  type UpdateWorkflowTemplateDto,
  type WorkflowGraph,
  type WorkflowTemplateDetail,
  type WorkflowTemplateSummary,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

interface WorkflowUsageStats {
  totalJobs: number;
  succeededJobs: number;
  failedJobs: number;
  successRate: number;
}

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ownership check used by mutating endpoints: the row's creator OR
   * any ADMIN can modify/delete a template. Regular USERs can only
   * touch their own uploads.
   */
  private assertCanMutate(row: WorkflowTemplate, user: Me): void {
    if (user.role === ROLES.ADMIN) return;
    if (row.createdById === user.id) return;
    throw new ForbiddenException({
      code: ERROR_CODES.FORBIDDEN,
      message: 'You can only modify workflows you created.',
    });
  }

  async create(
    createdById: string,
    dto: CreateWorkflowTemplateDto,
  ): Promise<WorkflowTemplateDetail> {
    const row = await this.prisma.workflowTemplate.create({
      data: {
        name: dto.name,
        description: dto.description ?? null,
        graph: dto.graph as unknown as Prisma.InputJsonValue,
        paramSchema: dto.paramSchema as unknown as Prisma.InputJsonValue,
        paramBindings: dto.paramBindings as unknown as Prisma.InputJsonValue,
        createdById,
      },
    });
    return this.toDetail(row);
  }

  async list(
    query: ListWorkflowTemplatesQuery,
    user: Me,
  ): Promise<ListWorkflowTemplatesResponse> {
    const where: Prisma.WorkflowTemplateWhereInput = {};
    if (!query.includeInactive) where.isActive = true;
    // Regular users see their own workflows + shared ones; admins see all.
    if (user.role !== ROLES.ADMIN) {
      where.OR = [
        { createdById: user.id },
        { isShared: true },
      ];
    }

    const rows = await this.prisma.workflowTemplate.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const usageMap = await this.buildUsageMap(sliced.map((r) => r.id));
    const items = sliced.map((r) => this.toSummary(r, usageMap.get(r.id)));
    const nextCursor =
      hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return { items, nextCursor };
  }

  async findDetail(id: string, user: Me): Promise<WorkflowTemplateDetail> {
    const row = await this.prisma.workflowTemplate.findUnique({
      where: { id },
    });
    if (!row) throw this.notFound();
    // Regular users can view their own workflows + shared ones.
    if (user.role !== ROLES.ADMIN && row.createdById !== user.id && !row.isShared) throw this.notFound();
    return this.toDetail(row);
  }

  async findForJobSubmission(id: string, userId: string): Promise<WorkflowTemplate> {
    const row = await this.prisma.workflowTemplate.findUnique({
      where: { id },
    });
    if (!row || !row.isActive) throw this.notFound();
    // Allow using own workflows or shared workflows.
    if (row.createdById !== userId && !row.isShared) throw this.notFound();
    return row;
  }

  async update(
    id: string,
    dto: UpdateWorkflowTemplateDto,
    user: Me,
  ): Promise<WorkflowTemplateDetail> {
    const existing = await this.prisma.workflowTemplate.findUnique({
      where: { id },
    });
    if (!existing) throw this.notFound();
    this.assertCanMutate(existing, user);

    const coreChanged =
      dto.graph !== undefined ||
      dto.paramSchema !== undefined ||
      dto.paramBindings !== undefined;

    const data: Prisma.WorkflowTemplateUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.graph !== undefined)
      data.graph = dto.graph as unknown as Prisma.InputJsonValue;
    if (dto.paramSchema !== undefined)
      data.paramSchema = dto.paramSchema as unknown as Prisma.InputJsonValue;
    if (dto.paramBindings !== undefined)
      data.paramBindings = dto.paramBindings as unknown as Prisma.InputJsonValue;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    // Only admins can toggle sharing.
    if (dto.isShared !== undefined && user.role === ROLES.ADMIN) data.isShared = dto.isShared;
    if (coreChanged) data.version = { increment: 1 };

    const row = await this.prisma.workflowTemplate.update({
      where: { id },
      data,
    });
    return this.toDetail(row);
  }

  async remove(id: string, user: Me): Promise<void> {
    const existing = await this.prisma.workflowTemplate.findUnique({
      where: { id },
    });
    if (!existing) throw this.notFound();
    this.assertCanMutate(existing, user);
    await this.prisma.workflowTemplate.update({
      where: { id },
      data: { isActive: false },
    });
  }

  toSummary(
    row: WorkflowTemplate,
    usage: WorkflowUsageStats = zeroWorkflowUsage(),
  ): WorkflowTemplateSummary {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      version: row.version,
      isActive: row.isActive,
      isShared: row.isShared,
      usage,
      createdById: row.createdById,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  toDetail(row: WorkflowTemplate): WorkflowTemplateDetail {
    return {
      ...this.toSummary(row),
      graph: row.graph as unknown as WorkflowGraph,
      paramSchema: row.paramSchema as unknown as ParamSchema,
      paramBindings: row.paramBindings as unknown as ParamBindings,
    };
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      code: ERROR_CODES.NOT_FOUND,
      message: 'WorkflowTemplate not found.',
    });
  }

  private async buildUsageMap(ids: string[]): Promise<Map<string, WorkflowUsageStats>> {
    const map = new Map<string, WorkflowUsageStats>();
    for (const id of ids) map.set(id, zeroWorkflowUsage());
    if (ids.length === 0) return map;

    const rows = await this.prisma.job.groupBy({
      by: ['workflowTemplateId', 'status'],
      where: { workflowTemplateId: { in: ids } },
      _count: { _all: true },
    });

    for (const row of rows) {
      const usage = map.get(row.workflowTemplateId) ?? zeroWorkflowUsage();
      const count = row._count._all;
      usage.totalJobs += count;
      if (row.status === JOB_STATUSES.SUCCEEDED) usage.succeededJobs += count;
      if (row.status === JOB_STATUSES.FAILED) usage.failedJobs += count;
      map.set(row.workflowTemplateId, usage);
    }

    for (const [id, usage] of map) {
      const completed = usage.succeededJobs + usage.failedJobs;
      map.set(id, {
        ...usage,
        successRate:
          completed > 0
            ? Math.round((usage.succeededJobs / completed) * 100) / 100
            : 0,
      });
    }
    return map;
  }
}

function zeroWorkflowUsage(): WorkflowUsageStats {
  return {
    totalJobs: 0,
    succeededJobs: 0,
    failedJobs: 0,
    successRate: 0,
  };
}
