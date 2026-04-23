import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type {
  AuditLogSummary,
  ListAuditLogsQuery,
  ListAuditLogsResponse,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

export interface AuditEventInput {
  /** Dotted action: <domain>.<subject>[.<result>] e.g. 'auth.login.success'. */
  action: string;
  userId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  requestId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  payload?: Prisma.InputJsonValue | null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditEventInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          action: input.action,
          userId: input.userId ?? null,
          targetType: input.targetType ?? null,
          targetId: input.targetId ?? null,
          requestId: input.requestId ?? null,
          ip: input.ip ?? null,
          userAgent: input.userAgent ?? null,
          ...(input.payload !== undefined && input.payload !== null
            ? { payload: input.payload }
            : {}),
        },
      });
    } catch (err) {
      this.logger.error(
        `audit write failed action=${input.action} requestId=${input.requestId ?? '-'} userId=${input.userId ?? '-'} target=${input.targetType ?? '-'}/${input.targetId ?? '-'}: ${(err as Error).message}`,
      );
    }
  }

  async list(query: ListAuditLogsQuery): Promise<ListAuditLogsResponse> {
    const where: Prisma.AuditLogWhereInput = {};
    if (query.action) where.action = query.action;
    if (query.userId) where.userId = query.userId;
    if (query.targetType) where.targetType = query.targetType;

    const rows = await this.prisma.auditLog.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map<AuditLogSummary>((row) => ({
      id: row.id,
      action: row.action,
      userId: row.userId,
      targetType: row.targetType,
      targetId: row.targetId,
      requestId: row.requestId,
      ip: row.ip,
      userAgent: row.userAgent,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }
}
