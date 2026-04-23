import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AnnouncementType as PrismaAnnouncementType,
  PlanTier as PrismaPlanTier,
  Platform as PrismaPlatform,
  Prisma,
} from '@prisma/client';

import {
  ERROR_CODES,
  type AnnouncementType as SharedAnnouncementType,
  type AnnouncementSummary,
  type CreateAnnouncementDto,
  type ListAnnouncementsQuery,
  type ListAnnouncementsResponse,
  type PlanTier,
  type Platform,
  type UpdateAnnouncementDto,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

const announcementInclude = {
  createdBy: { select: { email: true } },
} satisfies Prisma.AnnouncementInclude;

type AnnouncementWithCreator = Prisma.AnnouncementGetPayload<{
  include: typeof announcementInclude;
}>;

@Injectable()
export class AnnouncementService {
  constructor(private readonly prisma: PrismaService) {}

  async listActiveForUser(
    userId: string,
    planTier: PlanTier,
    query: ListAnnouncementsQuery,
  ): Promise<ListAnnouncementsResponse> {
    const now = new Date();
    const where: Prisma.AnnouncementWhereInput = {
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      AND: [
        {
          OR: [{ platform: null }, ...(query.platform ? [{ platform: query.platform as PrismaPlatform }] : [])],
        },
        {
          OR: [{ targetPlanTier: null }, { targetPlanTier: planTier as PrismaPlanTier }],
        },
      ],
    };

    const rows = await this.prisma.announcement.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: [{ isPinned: 'desc' }, { startsAt: 'desc' }],
      include: {
        ...announcementInclude,
        acknowledgements: {
          where: { userId },
          select: { acknowledgedAt: true },
          take: 1,
        },
      },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((row) =>
      this.toSummary(row, row.acknowledgements[0]?.acknowledgedAt ?? null),
    );

    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  async acknowledge(
    userId: string,
    announcementId: string,
  ): Promise<AnnouncementSummary> {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id: announcementId },
      include: announcementInclude,
    });
    if (!announcement) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Announcement not found.',
      });
    }

    const ack = await this.prisma.announcementAck.upsert({
      where: {
        announcementId_userId: {
          announcementId,
          userId,
        },
      },
      create: {
        announcementId,
        userId,
      },
      update: {
        acknowledgedAt: new Date(),
      },
    });

    return this.toSummary(announcement, ack.acknowledgedAt);
  }

  async listAdmin(query: ListAnnouncementsQuery): Promise<ListAnnouncementsResponse> {
    const now = new Date();
    const where: Prisma.AnnouncementWhereInput = {
      ...(query.platform ? { platform: query.platform as PrismaPlatform } : {}),
    };
    if (query.activeOnly) {
      where.startsAt = { lte: now };
      where.OR = [{ endsAt: null }, { endsAt: { gt: now } }];
    }

    const rows = await this.prisma.announcement.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      include: announcementInclude,
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((row) => this.toSummary(row, null));
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  async create(
    createdById: string,
    dto: CreateAnnouncementDto,
  ): Promise<AnnouncementSummary> {
    const row = await this.prisma.announcement.create({
      data: {
        title: dto.title,
        content: dto.content,
        type: dto.type as PrismaAnnouncementType,
        platform: (dto.platform ?? null) as PrismaPlatform | null,
        targetPlanTier: (dto.targetPlanTier ?? null) as PrismaPlanTier | null,
        linkUrl: dto.linkUrl ?? null,
        isPinned: dto.isPinned ?? false,
        requiresAck: dto.requiresAck ?? false,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : new Date(),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        createdById,
      },
      include: announcementInclude,
    });
    return this.toSummary(row, null);
  }

  async update(
    id: string,
    dto: UpdateAnnouncementDto,
  ): Promise<AnnouncementSummary> {
    const existing = await this.prisma.announcement.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Announcement not found.',
      });
    }

    const row = await this.prisma.announcement.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.content !== undefined ? { content: dto.content } : {}),
        ...(dto.type !== undefined ? { type: dto.type as PrismaAnnouncementType } : {}),
        ...(dto.platform !== undefined
          ? { platform: dto.platform as PrismaPlatform | null }
          : {}),
        ...(dto.targetPlanTier !== undefined
          ? { targetPlanTier: dto.targetPlanTier as PrismaPlanTier | null }
          : {}),
        ...(dto.linkUrl !== undefined ? { linkUrl: dto.linkUrl } : {}),
        ...(dto.isPinned !== undefined ? { isPinned: dto.isPinned } : {}),
        ...(dto.requiresAck !== undefined ? { requiresAck: dto.requiresAck } : {}),
        ...(dto.startsAt !== undefined
          ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : existing.startsAt }
          : {}),
        ...(dto.endsAt !== undefined ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null } : {}),
      },
      include: announcementInclude,
    });

    return this.toSummary(row, null);
  }

  async delete(id: string): Promise<void> {
    const existing = await this.prisma.announcement.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Announcement not found.',
      });
    }
    await this.prisma.announcement.delete({ where: { id } });
  }

  private toSummary(
    row: AnnouncementWithCreator,
    acknowledgedAt: Date | null,
  ): AnnouncementSummary {
    return {
      id: row.id,
      title: row.title,
      content: row.content,
      type: row.type as SharedAnnouncementType,
      platform: row.platform as Platform | null,
      targetPlanTier: row.targetPlanTier as PlanTier | null,
      linkUrl: row.linkUrl,
      isPinned: row.isPinned,
      requiresAck: row.requiresAck,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? null,
      createdById: row.createdById,
      createdByEmail: row.createdBy?.email ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      acknowledgedAt: acknowledgedAt?.toISOString() ?? null,
    };
  }
}
