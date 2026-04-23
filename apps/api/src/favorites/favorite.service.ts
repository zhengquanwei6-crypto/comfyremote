import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ERROR_CODES } from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class FavoriteService {
  constructor(private readonly prisma: PrismaService) {}

  async addFavorite(userId: string, workflowTemplateId: string): Promise<void> {
    // Verify workflow exists
    const wf = await this.prisma.workflowTemplate.findUnique({
      where: { id: workflowTemplateId },
    });
    if (!wf || !wf.isActive) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'WorkflowTemplate not found.',
      });
    }

    try {
      await this.prisma.userFavorite.create({
        data: { userId, workflowTemplateId },
      });
    } catch (err: any) {
      // Unique constraint violation — already favorited
      if (err.code === 'P2002') {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Already favorited.',
        });
      }
      throw err;
    }
  }

  async removeFavorite(userId: string, workflowTemplateId: string): Promise<void> {
    const existing = await this.prisma.userFavorite.findUnique({
      where: { userId_workflowTemplateId: { userId, workflowTemplateId } },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Favorite not found.',
      });
    }
    await this.prisma.userFavorite.delete({
      where: { id: existing.id },
    });
  }

  async getFavoriteIds(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.userFavorite.findMany({
      where: { userId },
      select: { workflowTemplateId: true },
    });
    return new Set(rows.map((r) => r.workflowTemplateId));
  }

  async isFavorited(userId: string, workflowTemplateId: string): Promise<boolean> {
    const row = await this.prisma.userFavorite.findUnique({
      where: { userId_workflowTemplateId: { userId, workflowTemplateId } },
    });
    return !!row;
  }
}
