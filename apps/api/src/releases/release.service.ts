import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  type AppRelease,
  type ReleaseArtifact,
  type ReleaseChannel,
  type ShareToken,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';

import {
  ERROR_CODES,
  RELEASE_STATUSES,
  type ArtifactUploadTicket,
  type CheckUpdateQuery,
  type CheckUpdateResponse,
  type ConfirmArtifactUploadDto,
  type CreateChannelDto,
  type CreateReleaseDto,
  type CreateShareTokenDto,
  type ListPublicReleasesQuery,
  type ListPublicReleasesResponse,
  type ListReleasesQuery,
  type ListReleasesResponse,
  type PresignArtifactUploadDto,
  type PublicReleaseSummary,
  type ReleaseArtifactSummary,
  type ReleaseChannelSummary,
  type ReleaseCompareResponse,
  type ReleaseDetail,
  type ReleaseStatsResponse,
  type ReleaseSummary,
  type ShareTokenReleaseResponse,
  type ShareTokenSummary,
  type UpdateChannelDto,
  type UpdateReleaseDto,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { AppEnv } from '../config/env.schema';

type ReleaseWithCounts = AppRelease & {
  channel: ReleaseChannel | null;
  _count: { artifacts: number; downloadLogs: number };
};

type ReleaseWithRelations = AppRelease & {
  channel: ReleaseChannel | null;
  artifacts: ReleaseArtifact[];
  shareTokens: ShareToken[];
  _count: { downloadLogs: number };
};

export interface DownloadArtifactResult {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string | null;
  stream: NodeJS.ReadableStream;
}

@Injectable()
export class ReleaseService {
  private readonly logger = new Logger(ReleaseService.name);
  private readonly publicApiBaseUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.publicApiBaseUrl = config.get('PUBLIC_API_BASE_URL', { infer: true }).replace(/\/+$/, '');
  }

  // ═══════════════════ Channels ═══════════════════

  async createChannel(dto: CreateChannelDto): Promise<ReleaseChannelSummary> {
    if (dto.isDefault) {
      await this.prisma.releaseChannel.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      });
    }
    const row = await this.prisma.releaseChannel.create({
      data: {
        name: dto.name,
        description: dto.description ?? null,
        isDefault: dto.isDefault ?? false,
      },
    });
    return this.toChannelSummary(row);
  }

  async updateChannel(id: string, dto: UpdateChannelDto): Promise<ReleaseChannelSummary> {
    const existing = await this.prisma.releaseChannel.findUnique({ where: { id } });
    if (!existing) throw this.notFound('ReleaseChannel');

    if (dto.isDefault) {
      await this.prisma.releaseChannel.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      });
    }

    const row = await this.prisma.releaseChannel.update({
      where: { id },
      data: {
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
      },
    });
    return this.toChannelSummary(row);
  }

  async listChannels(): Promise<ReleaseChannelSummary[]> {
    const rows = await this.prisma.releaseChannel.findMany({
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => this.toChannelSummary(r));
  }

  async deleteChannel(id: string): Promise<void> {
    const existing = await this.prisma.releaseChannel.findUnique({ where: { id } });
    if (!existing) throw this.notFound('ReleaseChannel');
    await this.prisma.releaseChannel.delete({ where: { id } });
  }

  // ═══════════════════ Releases CRUD ═══════════════════

  async create(createdById: string, dto: CreateReleaseDto): Promise<ReleaseDetail> {
    const existing = await this.prisma.appRelease.findUnique({
      where: { version_platform: { version: dto.version, platform: dto.platform } },
    });
    if (existing) {
      throw new ConflictException({
        code: ERROR_CODES.RELEASE_VERSION_EXISTS,
        message: `Version ${dto.version} already exists for platform ${dto.platform}.`,
      });
    }

    if (dto.channelId) {
      const channel = await this.prisma.releaseChannel.findUnique({ where: { id: dto.channelId } });
      if (!channel) throw this.notFound('ReleaseChannel');
    }

    const row = await this.prisma.appRelease.create({
      data: {
        version: dto.version,
        platform: dto.platform,
        channelId: dto.channelId ?? null,
        title: dto.title,
        changelog: dto.changelog ?? null,
        releaseNotes: dto.releaseNotes ?? null,
        isForced: dto.isForced ?? false,
        createdById,
      },
      include: {
        channel: true,
        artifacts: true,
        shareTokens: true,
        _count: { select: { downloadLogs: true } },
      },
    });
    return this.toDetail(row);
  }

  async list(query: ListReleasesQuery): Promise<ListReleasesResponse> {
    const where: Prisma.AppReleaseWhereInput = {};
    if (query.platform) where.platform = query.platform;
    if (query.channelId) where.channelId = query.channelId;
    if (query.status) where.status = query.status;

    const rows = await this.prisma.appRelease.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
      include: {
        channel: true,
        _count: { select: { artifacts: true, downloadLogs: true } },
      },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((r) => this.toSummary(r));
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return { items, nextCursor };
  }

  async findDetail(id: string): Promise<ReleaseDetail> {
    const row = await this.prisma.appRelease.findUnique({
      where: { id },
      include: {
        channel: true,
        artifacts: true,
        shareTokens: true,
        _count: { select: { downloadLogs: true } },
      },
    });
    if (!row) throw this.notFound('AppRelease');
    return this.toDetail(row);
  }

  async update(id: string, dto: UpdateReleaseDto): Promise<ReleaseDetail> {
    const existing = await this.prisma.appRelease.findUnique({ where: { id } });
    if (!existing) throw this.notFound('AppRelease');

    if (dto.channelId !== undefined && dto.channelId !== null) {
      const channel = await this.prisma.releaseChannel.findUnique({ where: { id: dto.channelId } });
      if (!channel) throw this.notFound('ReleaseChannel');
    }

    const data: Prisma.AppReleaseUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.changelog !== undefined) data.changelog = dto.changelog;
    if (dto.releaseNotes !== undefined) data.releaseNotes = dto.releaseNotes;
    if (dto.isForced !== undefined) data.isForced = dto.isForced;
    if (dto.channelId !== undefined) {
      data.channel = dto.channelId
        ? { connect: { id: dto.channelId } }
        : { disconnect: true };
    }

    const row = await this.prisma.appRelease.update({
      where: { id },
      data,
      include: {
        channel: true,
        artifacts: true,
        shareTokens: true,
        _count: { select: { downloadLogs: true } },
      },
    });
    return this.toDetail(row);
  }

  async publish(id: string): Promise<ReleaseDetail> {
    const existing = await this.prisma.appRelease.findUnique({
      where: { id },
      include: { _count: { select: { artifacts: true } } },
    });
    if (!existing) throw this.notFound('AppRelease');
    if (existing.status !== RELEASE_STATUSES.DRAFT) {
      throw new BadRequestException({
        code: ERROR_CODES.RELEASE_NOT_DRAFT,
        message: 'Only DRAFT releases can be published.',
      });
    }
    if (existing._count.artifacts === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Upload at least one release artifact before publishing.',
      });
    }

    const row = await this.prisma.appRelease.update({
      where: { id },
      data: { status: RELEASE_STATUSES.PUBLISHED, publishedAt: new Date() },
      include: {
        channel: true,
        artifacts: true,
        shareTokens: true,
        _count: { select: { downloadLogs: true } },
      },
    });
    return this.toDetail(row);
  }

  async archive(id: string): Promise<void> {
    const existing = await this.prisma.appRelease.findUnique({ where: { id } });
    if (!existing) throw this.notFound('AppRelease');
    await this.prisma.appRelease.update({
      where: { id },
      data: { status: RELEASE_STATUSES.ARCHIVED },
    });
  }

  // ═══════════════════ Artifacts ═══════════════════

  async presignArtifactUpload(
    releaseId: string,
    dto: PresignArtifactUploadDto,
  ): Promise<ArtifactUploadTicket> {
    const release = await this.prisma.appRelease.findUnique({ where: { id: releaseId } });
    if (!release) throw this.notFound('AppRelease');

    const storageKey = `releases/${release.platform.toLowerCase()}/${release.version}/${Date.now()}-${dto.filename}`;

    const presigned = await this.storage.presignPut({
      key: storageKey,
      contentType: dto.mimeType,
      contentLength: dto.sizeBytes,
    });

    const expiresAt = new Date(Date.now() + presigned.expiresInSec * 1000);

    return {
      storageKey,
      uploadUrl: presigned.url,
      method: 'PUT',
      headers: presigned.headers,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async confirmArtifactUpload(
    releaseId: string,
    dto: ConfirmArtifactUploadDto,
  ): Promise<ReleaseArtifactSummary> {
    const release = await this.prisma.appRelease.findUnique({ where: { id: releaseId } });
    if (!release) throw this.notFound('AppRelease');

    const head = await this.storage.headObject(dto.storageKey);
    if (!head.exists) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Object not found in storage. Upload may have failed.',
      });
    }

    const artifact = await this.prisma.releaseArtifact.create({
      data: {
        releaseId,
        filename: dto.filename,
        storageKey: dto.storageKey,
        mimeType: dto.mimeType,
        sizeBytes: head.contentLength ?? dto.sizeBytes,
        checksum: dto.checksum ?? null,
      },
    });

    return this.toArtifactSummary(artifact);
  }

  async deleteArtifact(releaseId: string, artifactId: string): Promise<void> {
    const artifact = await this.prisma.releaseArtifact.findUnique({
      where: { id: artifactId },
    });
    if (!artifact || artifact.releaseId !== releaseId) throw this.notFound('ReleaseArtifact');

    await this.storage.deleteObject(artifact.storageKey).catch((err) => {
      this.logger.warn(`Failed to delete S3 object ${artifact.storageKey}: ${(err as Error).message}`);
    });
    await this.prisma.releaseArtifact.delete({ where: { id: artifactId } });
  }

  // ═══════════════════ Share Tokens ═══════════════════

  async createShareToken(releaseId: string, dto: CreateShareTokenDto): Promise<ShareTokenSummary> {
    const release = await this.prisma.appRelease.findUnique({ where: { id: releaseId } });
    if (!release) throw this.notFound('AppRelease');

    const token = randomBytes(12).toString('base64url');
    const expiresAt = new Date(Date.now() + (dto.expiresInHours ?? 168) * 3600 * 1000);

    const row = await this.prisma.shareToken.create({
      data: {
        token,
        releaseId,
        expiresAt,
        maxDownloads: dto.maxDownloads ?? null,
      },
    });
    return this.toShareTokenSummary(row);
  }

  async listShareTokens(releaseId: string): Promise<ShareTokenSummary[]> {
    const rows = await this.prisma.shareToken.findMany({
      where: { releaseId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.toShareTokenSummary(r));
  }

  async revokeShareToken(releaseId: string, tokenId: string): Promise<void> {
    const row = await this.prisma.shareToken.findUnique({ where: { id: tokenId } });
    if (!row || row.releaseId !== releaseId) throw this.notFound('ShareToken');
    await this.prisma.shareToken.update({ where: { id: tokenId }, data: { isActive: false } });
  }

  // ═══════════════════ Public endpoints ═══════════════════

  async listPublicReleases(query: ListPublicReleasesQuery): Promise<ListPublicReleasesResponse> {
    const where: Prisma.AppReleaseWhereInput = {
      status: RELEASE_STATUSES.PUBLISHED,
    };
    if (query.platform) where.platform = query.platform;
    if (query.channelId) where.channelId = query.channelId;

    const rows = await this.prisma.appRelease.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { publishedAt: 'desc' },
      include: { channel: true, artifacts: true },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = await Promise.all(sliced.map((r) => this.toPublicRelease(r)));
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return { items, nextCursor };
  }

  async findPublicRelease(id: string): Promise<PublicReleaseSummary> {
    const row = await this.prisma.appRelease.findUnique({
      where: { id },
      include: { channel: true, artifacts: true },
    });
    if (!row || row.status !== RELEASE_STATUSES.PUBLISHED) throw this.notFound('AppRelease');
    return this.toPublicRelease(row);
  }

  async getLatestRelease(platform: string, channelId?: string): Promise<PublicReleaseSummary | null> {
    const where: Prisma.AppReleaseWhereInput = {
      status: RELEASE_STATUSES.PUBLISHED,
      platform: platform as Prisma.EnumPlatformFilter,
    };
    if (channelId) where.channelId = channelId;

    const row = await this.prisma.appRelease.findFirst({
      where,
      orderBy: { publishedAt: 'desc' },
      include: { channel: true, artifacts: true },
    });
    if (!row) return null;
    return this.toPublicRelease(row);
  }

  async downloadArtifact(
    releaseId: string,
    artifactId: string,
    ip?: string,
    userAgent?: string,
    shareToken?: string,
  ): Promise<DownloadArtifactResult> {
    const now = new Date();
    const artifactForDownload = await this.prisma.$transaction(async (tx) => {
      const artifact = await tx.releaseArtifact.findUnique({
        where: { id: artifactId },
        include: { release: true },
      });
      if (!artifact || artifact.releaseId !== releaseId) throw this.notFound('ReleaseArtifact');
      if (artifact.release.status !== RELEASE_STATUSES.PUBLISHED) throw this.notFound('AppRelease');

      let shareTokenId: string | null = null;
      if (shareToken) {
        const tokenRow = await tx.shareToken.findFirst({
          where: {
            OR: [{ token: shareToken }, { id: shareToken }],
          },
        });

        if (!tokenRow || tokenRow.releaseId !== releaseId || !tokenRow.isActive) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Share link not found or has been revoked.',
          });
        }
        if (tokenRow.expiresAt <= now) {
          throw new BadRequestException({
            code: ERROR_CODES.SHARE_TOKEN_EXPIRED,
            message: 'This share link has expired.',
          });
        }
        if (tokenRow.maxDownloads !== null && tokenRow.downloadCount >= tokenRow.maxDownloads) {
          throw new BadRequestException({
            code: ERROR_CODES.SHARE_TOKEN_EXHAUSTED,
            message: 'This share link has reached its download limit.',
          });
        }

        const reserved = await tx.shareToken.updateMany({
          where: {
            id: tokenRow.id,
            isActive: true,
            expiresAt: { gt: now },
            ...(tokenRow.maxDownloads !== null
              ? { downloadCount: { lt: tokenRow.maxDownloads } }
              : {}),
          },
          data: { downloadCount: { increment: 1 } },
        });
        if (reserved.count === 0) {
          throw new BadRequestException({
            code: ERROR_CODES.SHARE_TOKEN_EXHAUSTED,
            message: 'This share link has reached its download limit.',
          });
        }
        shareTokenId = tokenRow.id;
      }

      await tx.downloadLog.create({
        data: {
          releaseId,
          artifactId,
          shareTokenId,
          ip: ip ?? null,
          userAgent: userAgent ?? null,
        },
      });

      return {
        storageKey: artifact.storageKey,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
        sizeBytes: artifact.sizeBytes,
        checksum: artifact.checksum,
      };
    });

    const object = await this.storage.getObjectStream(artifactForDownload.storageKey);
    return {
      filename: artifactForDownload.filename,
      mimeType: artifactForDownload.mimeType || object.contentType || 'application/octet-stream',
      sizeBytes: artifactForDownload.sizeBytes || object.contentLength || 0,
      checksum: artifactForDownload.checksum,
      stream: object.body,
    };
  }

  async resolveShareToken(token: string): Promise<ShareTokenReleaseResponse> {
    const row = await this.prisma.shareToken.findUnique({
      where: { token },
      include: {
        release: {
          include: { channel: true, artifacts: true },
        },
      },
    });

    if (!row || !row.isActive) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Share link not found or has been revoked.',
      });
    }

    if (row.expiresAt < new Date()) {
      throw new BadRequestException({
        code: ERROR_CODES.SHARE_TOKEN_EXPIRED,
        message: 'This share link has expired.',
      });
    }

    if (row.maxDownloads !== null && row.downloadCount >= row.maxDownloads) {
      throw new BadRequestException({
        code: ERROR_CODES.SHARE_TOKEN_EXHAUSTED,
        message: 'This share link has reached its download limit.',
      });
    }

    if (row.release.status !== RELEASE_STATUSES.PUBLISHED) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Share link release is not available.',
      });
    }

    const release = await this.toPublicRelease(
      row.release as AppRelease & { channel: ReleaseChannel | null; artifacts: ReleaseArtifact[] },
      { shareToken: row.token },
    );

    return {
      release,
      shareToken: {
        expiresAt: row.expiresAt.toISOString(),
        remainingDownloads: row.maxDownloads !== null ? row.maxDownloads - row.downloadCount : null,
      },
    };
  }

  async checkUpdate(query: CheckUpdateQuery): Promise<CheckUpdateResponse> {
    const latest = await this.getLatestRelease(query.platform, query.channelId);
    if (!latest) {
      return {
        hasUpdate: false,
        isForced: false,
        latestVersion: null,
        title: null,
        changelog: null,
        downloadUrl: null,
        publishedAt: null,
      };
    }

    const hasUpdate = this.compareSemver(latest.version, query.currentVersion) > 0;
    const downloadUrl = hasUpdate ? latest.artifacts[0]?.downloadUrl ?? null : null;

    return {
      hasUpdate,
      isForced: hasUpdate ? latest.isForced : false,
      latestVersion: latest.version,
      title: latest.title,
      changelog: latest.changelog,
      downloadUrl,
      publishedAt: latest.publishedAt,
    };
  }

  // ═══════════════════ Compare & Stats ═══════════════════

  async compare(fromId: string, toId: string): Promise<ReleaseCompareResponse> {
    const [from, to] = await Promise.all([
      this.prisma.appRelease.findUnique({ where: { id: fromId } }),
      this.prisma.appRelease.findUnique({ where: { id: toId } }),
    ]);
    if (!from || !to) throw this.notFound('AppRelease');

    // Collect all changelogs between from and to (by publishedAt or createdAt)
    const [older, newer] = from.createdAt < to.createdAt ? [from, to] : [to, from];
    const between = await this.prisma.appRelease.findMany({
      where: {
        platform: from.platform,
        createdAt: { gt: older.createdAt, lte: newer.createdAt },
      },
      orderBy: { createdAt: 'asc' },
      select: { changelog: true, version: true },
    });

    return {
      from: { id: from.id, version: from.version, title: from.title },
      to: { id: to.id, version: to.version, title: to.title },
      changelogDiff: between
        .filter((r) => r.changelog)
        .map((r) => `## ${r.version}\n${r.changelog}`),
    };
  }

  async getStats(releaseId: string): Promise<ReleaseStatsResponse> {
    const release = await this.prisma.appRelease.findUnique({ where: { id: releaseId } });
    if (!release) throw this.notFound('AppRelease');

    const totalDownloads = await this.prisma.downloadLog.count({
      where: { releaseId },
    });

    // Daily downloads for last 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const dailyRaw = await this.prisma.$queryRaw<
      { date: string; count: bigint }[]
    >`
      SELECT DATE("createdAt") as date, COUNT(*)::bigint as count
      FROM "DownloadLog"
      WHERE "releaseId" = ${releaseId} AND "createdAt" >= ${thirtyDaysAgo}
      GROUP BY DATE("createdAt")
      ORDER BY date ASC
    `;

    const dailyDownloads = dailyRaw.map((r) => ({
      date: String(r.date),
      count: Number(r.count),
    }));

    // Per-artifact downloads
    const artifactRaw = await this.prisma.$queryRaw<
      { artifactId: string; filename: string; count: bigint }[]
    >`
      SELECT d."artifactId", a."filename", COUNT(*)::bigint as count
      FROM "DownloadLog" d
      JOIN "ReleaseArtifact" a ON a."id" = d."artifactId"
      WHERE d."releaseId" = ${releaseId} AND d."artifactId" IS NOT NULL
      GROUP BY d."artifactId", a."filename"
      ORDER BY count DESC
    `;

    const artifactDownloads = artifactRaw.map((r) => ({
      artifactId: r.artifactId,
      filename: r.filename,
      count: Number(r.count),
    }));

    return { totalDownloads, dailyDownloads, artifactDownloads };
  }

  // ═══════════════════ Mappers ═══════════════════

  private toChannelSummary(row: ReleaseChannel): ReleaseChannelSummary {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isDefault: row.isDefault,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toSummary(row: ReleaseWithCounts): ReleaseSummary {
    return {
      id: row.id,
      version: row.version,
      platform: row.platform,
      channelId: row.channelId,
      channelName: row.channel?.name ?? null,
      title: row.title,
      status: row.status,
      isForced: row.isForced,
      artifactCount: row._count.artifacts,
      downloadCount: row._count.downloadLogs,
      createdById: row.createdById,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetail(row: ReleaseWithRelations): ReleaseDetail {
    return {
      id: row.id,
      version: row.version,
      platform: row.platform,
      channelId: row.channelId,
      channelName: row.channel?.name ?? null,
      title: row.title,
      status: row.status,
      isForced: row.isForced,
      artifactCount: row.artifacts.length,
      downloadCount: row._count.downloadLogs,
      createdById: row.createdById,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      changelog: row.changelog,
      releaseNotes: row.releaseNotes,
      artifacts: row.artifacts.map((a) => this.toArtifactSummary(a)),
      shareTokens: row.shareTokens.map((t) => this.toShareTokenSummary(t)),
    };
  }

  private toArtifactSummary(row: ReleaseArtifact): ReleaseArtifactSummary {
    return {
      id: row.id,
      filename: row.filename,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      checksum: row.checksum,
      downloadUrl: null, // populated on demand
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toShareTokenSummary(row: ShareToken): ShareTokenSummary {
    return {
      id: row.id,
      token: row.token,
      expiresAt: row.expiresAt.toISOString(),
      maxDownloads: row.maxDownloads,
      downloadCount: row.downloadCount,
      isActive: row.isActive && row.expiresAt > new Date(),
      shareUrl: `/releases/share/${row.token}`,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async toPublicRelease(
    row: AppRelease & { channel: ReleaseChannel | null; artifacts: ReleaseArtifact[] },
    options: { shareToken?: string } = {},
  ): Promise<PublicReleaseSummary> {
    const artifacts: ReleaseArtifactSummary[] = [];
    for (const a of row.artifacts) {
      artifacts.push({
        id: a.id,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        checksum: a.checksum,
        downloadUrl: this.buildDownloadUrl(row.id, a.id, options.shareToken),
        createdAt: a.createdAt.toISOString(),
      });
    }
    return {
      id: row.id,
      version: row.version,
      platform: row.platform,
      channelName: row.channel?.name ?? null,
      title: row.title,
      changelog: row.changelog,
      isForced: row.isForced,
      artifacts,
      publishedAt: row.publishedAt?.toISOString() ?? null,
    };
  }

  // ═══════════════════ Helpers ═══════════════════

  /**
   * Compare two semver strings. Returns >0 if a > b, <0 if a < b, 0 if equal.
   */
  private compareSemver(a: string, b: string): number {
    const pa = a.replace(/-.*$/, '').split('.').map(Number);
    const pb = b.replace(/-.*$/, '').split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (diff !== 0) return diff;
    }
    // Pre-release comparison: no prerelease > with prerelease
    const preA = a.includes('-') ? a.split('-')[1] : null;
    const preB = b.includes('-') ? b.split('-')[1] : null;
    if (!preA && preB) return 1;
    if (preA && !preB) return -1;
    if (preA && preB) return preA.localeCompare(preB);
    return 0;
  }

  private notFound(entity: string): NotFoundException {
    return new NotFoundException({
      code: ERROR_CODES.NOT_FOUND,
      message: `${entity} not found.`,
    });
  }

  private buildDownloadUrl(releaseId: string, artifactId: string, shareToken?: string): string {
    const url = new URL(
      `${this.publicApiBaseUrl}/public/releases/${encodeURIComponent(releaseId)}/download/${encodeURIComponent(artifactId)}`,
    );
    if (shareToken) url.searchParams.set('shareToken', shareToken);
    return url.toString();
  }
}
