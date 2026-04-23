import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import {
  ERROR_CODES,
  type CreateWorkflowPresetDto,
  type ListWorkflowPresetsResponse,
  type Me,
  type UpdateWorkflowPresetDto,
  type WorkflowPresetSummary,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

import { WorkflowService } from './workflow.service';

@Injectable()
export class WorkflowPresetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflows: WorkflowService,
  ) {}

  async list(
    workflowTemplateId: string,
    user: Me,
  ): Promise<ListWorkflowPresetsResponse> {
    await this.workflows.findDetail(workflowTemplateId, user);
    const rows = await this.prisma.userWorkflowPreset.findMany({
      where: { userId: user.id, workflowTemplateId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return { items: rows.map((row) => this.toSummary(row)) };
  }

  async create(
    workflowTemplateId: string,
    user: Me,
    dto: CreateWorkflowPresetDto,
  ): Promise<WorkflowPresetSummary> {
    await this.workflows.findDetail(workflowTemplateId, user);
    const created = await this.prisma.userWorkflowPreset.create({
      data: {
        userId: user.id,
        workflowTemplateId,
        name: dto.name,
        params: dto.params as Prisma.InputJsonValue,
        isDefault: dto.isDefault ?? false,
      },
    });
    return this.toSummary(created);
  }

  async remove(presetId: string, user: Me): Promise<void> {
    await this.findOwnedPreset(presetId, user.id);
    await this.prisma.userWorkflowPreset.delete({ where: { id: presetId } });
  }

  async update(
    presetId: string,
    user: Me,
    dto: UpdateWorkflowPresetDto,
  ): Promise<WorkflowPresetSummary> {
    await this.findOwnedPreset(presetId, user.id);
    const updated = await this.prisma.userWorkflowPreset.update({
      where: { id: presetId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.params !== undefined
          ? { params: dto.params as Prisma.InputJsonValue }
          : {}),
        ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
      },
    });
    return this.toSummary(updated);
  }

  private async findOwnedPreset(presetId: string, userId: string) {
    const row = await this.prisma.userWorkflowPreset.findUnique({
      where: { id: presetId },
      select: { id: true, userId: true },
    });
    if (!row || row.userId !== userId) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Preset not found.',
      });
    }
    return row;
  }

  private toSummary(row: {
    id: string;
    workflowTemplateId: string;
    name: string;
    params: Prisma.JsonValue;
    isDefault: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): WorkflowPresetSummary {
    return {
      id: row.id,
      workflowTemplateId: row.workflowTemplateId,
      name: row.name,
      params: row.params as Record<string, unknown>,
      isDefault: row.isDefault,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
