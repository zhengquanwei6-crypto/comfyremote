import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  InboxMessageType as PrismaInboxMessageType,
  PlanTier as PrismaPlanTier,
  Prisma,
  Role as PrismaRole,
} from '@prisma/client';

import {
  ERROR_CODES,
  INBOX_MESSAGE_TYPES,
  type CreateAdminMessageDto,
  type CreateAdminMessageResult,
  type InboxMessageSummary,
  type InboxMessageType as SharedInboxMessageType,
  type ListAdminMessagesQuery,
  type ListMessagesQuery,
  type ListMessagesResponse,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

const messageInclude = {
  user: { select: { email: true } },
  createdBy: { select: { email: true } },
} satisfies Prisma.InboxMessageInclude;

type MessageWithUsers = Prisma.InboxMessageGetPayload<{
  include: typeof messageInclude;
}>;

interface SendSystemMessagesInput {
  userIds: string[];
  type: SharedInboxMessageType;
  title: string;
  content: string;
  linkUrl?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  createdById?: string | null;
}

@Injectable()
export class MessageService {
  constructor(private readonly prisma: PrismaService) {}

  async listMine(
    userId: string,
    query: ListMessagesQuery,
  ): Promise<ListMessagesResponse> {
    const where: Prisma.InboxMessageWhereInput = {
      userId,
      ...(query.unreadOnly ? { isRead: false } : {}),
    };
    return this.listInternal(where, query.limit, query.cursor, userId);
  }

  async listAdmin(
    query: ListAdminMessagesQuery,
  ): Promise<ListMessagesResponse> {
    const where: Prisma.InboxMessageWhereInput = {
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.type ? { type: query.type as PrismaInboxMessageType } : {}),
      ...(query.unreadOnly ? { isRead: false } : {}),
    };
    return this.listInternal(where, query.limit, query.cursor);
  }

  async markRead(userId: string, messageId: string): Promise<InboxMessageSummary> {
    const row = await this.prisma.inboxMessage.findUnique({
      where: { id: messageId },
      include: messageInclude,
    });
    if (!row || row.userId !== userId) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Inbox message not found.',
      });
    }

    if (row.isRead) return this.toSummary(row);

    const updated = await this.prisma.inboxMessage.update({
      where: { id: messageId },
      data: {
        isRead: true,
        readAt: new Date(),
      },
      include: messageInclude,
    });
    return this.toSummary(updated);
  }

  async markAllRead(userId: string): Promise<{ updatedCount: number }> {
    const result = await this.prisma.inboxMessage.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: result.count };
  }

  async createAdminBroadcast(
    adminId: string,
    dto: CreateAdminMessageDto,
  ): Promise<CreateAdminMessageResult> {
    const recipients = await this.resolveRecipients(dto);
    if (recipients.length === 0) {
      return { recipientCount: 0 };
    }
    await this.createMessages({
      userIds: recipients,
      type: dto.type as SharedInboxMessageType,
      title: dto.title,
      content: dto.content,
      linkUrl: dto.linkUrl ?? null,
      createdById: adminId,
    });
    return { recipientCount: recipients.length };
  }

  async sendSystemMessages(input: SendSystemMessagesInput): Promise<void> {
    if (input.userIds.length === 0) return;
    await this.createMessages(input);
  }

  private async listInternal(
    where: Prisma.InboxMessageWhereInput,
    limit: number,
    cursor?: string,
    unreadCountUserId?: string,
  ): Promise<ListMessagesResponse> {
    const rows = await this.prisma.inboxMessage.findMany({
      where,
      take: limit + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { createdAt: 'desc' },
      include: messageInclude,
    });

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced.map((row) => this.toSummary(row));
    const unreadCount = unreadCountUserId
      ? await this.prisma.inboxMessage.count({
          where: { userId: unreadCountUserId, isRead: false },
        })
      : 0;

    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
      unreadCount,
    };
  }

  private async resolveRecipients(dto: CreateAdminMessageDto): Promise<string[]> {
    const where: Prisma.UserWhereInput = {
      isActive: true,
    };

    if (dto.audience === 'PLAN_TIER' && dto.planTier) {
      where.planTier = dto.planTier as PrismaPlanTier;
    }
    if (dto.audience === 'ROLE' && dto.role) {
      where.role = dto.role as PrismaRole;
    }
    if (dto.audience === 'USER_IDS') {
      where.id = { in: dto.userIds ?? [] };
    }

    const rows = await this.prisma.user.findMany({
      where,
      select: { id: true },
    });

    return [...new Set(rows.map((row) => row.id))];
  }

  private async createMessages(input: SendSystemMessagesInput): Promise<void> {
    const userIds = [...new Set(input.userIds)].filter(Boolean);
    if (userIds.length === 0) return;

    await this.prisma.inboxMessage.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: input.type as PrismaInboxMessageType,
        title: input.title,
        content: input.content,
        linkUrl: input.linkUrl ?? null,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        createdById: input.createdById ?? null,
      })),
    });
  }

  private toSummary(row: MessageWithUsers): InboxMessageSummary {
    return {
      id: row.id,
      userId: row.userId,
      userEmail: row.user?.email ?? null,
      type: row.type as SharedInboxMessageType,
      title: row.title,
      content: row.content,
      linkUrl: row.linkUrl,
      isRead: row.isRead,
      readAt: row.readAt?.toISOString() ?? null,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      createdById: row.createdById,
      createdByEmail: row.createdBy?.email ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
