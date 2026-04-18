import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';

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
}
