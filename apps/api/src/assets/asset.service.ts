import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Asset as PrismaAsset, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';

import {
  ASSET_STATUSES,
  ASSET_TYPES,
  ERROR_CODES,
  type Asset,
  type AssetUploadTicket,
  type BulkOutputMutationResult,
  type ClearOutputGalleryResult,
  type CompleteAssetUploadDto,
  type CreateAssetUploadDto,
  type ListOutputGalleryResponse,
  type OutputGalleryScope,
  type OutputGalleryItem,
} from '@comfyremote/shared';

import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

const SAFE_EXT_RE = /^\.[a-z0-9]{1,8}$/i;

function safeExt(filename: string, mime: string): string {
  const ext = extname(filename).toLowerCase();
  if (ext && SAFE_EXT_RE.test(ext)) return ext;
  if (mime === 'image/png') return '.png';
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'image/webp') return '.webp';
  return '.bin';
}

@Injectable()
export class AssetService {
  private readonly logger = new Logger(AssetService.name);
  private readonly maxUploadSizeBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.maxUploadSizeBytes =
      config.get('MAX_UPLOAD_SIZE_MB', { infer: true }) * 1024 * 1024;
  }

  async requestUpload(
    userId: string,
    dto: CreateAssetUploadDto,
  ): Promise<AssetUploadTicket> {
    if (dto.sizeBytes > this.maxUploadSizeBytes) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: `sizeBytes exceeds the configured limit of ${this.maxUploadSizeBytes} bytes.`,
      });
    }

    const ext = safeExt(dto.filename, dto.mimeType);
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(now.getUTCDate()).padStart(2, '0');
    const storageKey = `uploads/${yyyy}/${mm}/${dd}/${userId}/${randomUUID()}${ext}`;

    const asset = await this.prisma.asset.create({
      data: {
        userId,
        type: dto.type,
        status: ASSET_STATUSES.PENDING,
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        storageKey,
        filename: dto.filename,
      },
    });

    const presigned = await this.storage.presignPut({
      key: storageKey,
      contentType: dto.mimeType,
      contentLength: dto.sizeBytes,
    });

    const expiresAt = new Date(Date.now() + presigned.expiresInSec * 1000);

    return {
      assetId: asset.id,
      uploadUrl: presigned.url,
      method: 'PUT',
      headers: presigned.headers,
      storageKey,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async complete(
    userId: string,
    assetId: string,
    dto: CompleteAssetUploadDto,
  ): Promise<Asset> {
    const asset = await this.prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Asset not found.',
      });
    }
    if (asset.userId !== userId) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Cannot complete another user\'s asset.',
      });
    }
    if (asset.status === ASSET_STATUSES.READY) {
      return this.toAsset(asset);
    }

    const head = await this.storage.headObject(asset.storageKey);
    if (!head.exists) {
      await this.prisma.asset.update({
        where: { id: asset.id },
        data: { status: ASSET_STATUSES.FAILED },
      });
      throw new BadRequestException({
        code: ERROR_CODES.ASSET_UPLOAD_FAILED,
        message: 'Object not found in storage. Upload may have failed.',
      });
    }

    const updated = await this.prisma.asset.update({
      where: { id: asset.id },
      data: {
        status: ASSET_STATUSES.READY,
        sizeBytes: head.contentLength ?? asset.sizeBytes,
        checksum: dto.checksum ?? null,
        width: dto.width ?? null,
        height: dto.height ?? null,
      },
    });
    return this.toAsset(updated);
  }

  async findForUser(userId: string, assetId: string): Promise<PrismaAsset> {
    const asset = await this.prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Asset not found.',
      });
    }
    if (asset.userId !== userId) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Cannot access another user\'s asset.',
      });
    }
    return asset;
  }

  async findDetailForUser(userId: string, assetId: string): Promise<Asset> {
    const row = await this.findForUser(userId, assetId);
    return this.toAssetWithDownloadUrl(row);
  }

  async listOutputsForUser(
    userId: string,
    query: { limit?: number; cursor?: string },
  ): Promise<ListOutputGalleryResponse> {
    const limit = Math.max(1, Math.min(100, query.limit ?? 50));
    const rows = await this.prisma.asset.findMany({
      where: {
        userId,
        type: ASSET_TYPES.OUTPUT,
        status: ASSET_STATUSES.READY,
        deletedAt: null,
      },
      take: limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        job: {
          select: {
            id: true,
            workflowTemplateId: true,
            workflowVersion: true,
            createdAt: true,
            workflowTemplate: { select: { name: true } },
          },
        },
      },
    });
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = await Promise.all(
      sliced.map(async (row): Promise<OutputGalleryItem> => {
        const asset = await this.toAssetWithDownloadUrl(row);
        return {
          ...asset,
          job: row.job
            ? {
                id: row.job.id,
                workflowTemplateId: row.job.workflowTemplateId,
                workflowName: row.job.workflowTemplate.name,
                workflowVersion: row.job.workflowVersion,
                createdAt: row.job.createdAt.toISOString(),
              }
            : null,
        };
      }),
    );
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  async updateOutputPrivacy(
    userId: string,
    assetId: string,
    isPrivate: boolean,
  ): Promise<Asset> {
    const row = await this.assertMutableOutput(userId, assetId);
    const updated = await this.prisma.asset.update({
      where: { id: row.id },
      data: { isPrivate },
    });
    return this.toAsset(updated);
  }

  async deleteOutput(userId: string, assetId: string): Promise<Asset> {
    const row = await this.assertMutableOutput(userId, assetId);
    const deleted = await this.softDeleteOutputRow(row);
    return this.toAsset(deleted);
  }

  async bulkDeleteOutputs(
    userId: string,
    ids: string[],
  ): Promise<BulkOutputMutationResult> {
    const result: BulkOutputMutationResult = { succeeded: [], skipped: [] };
    const rows = await this.prisma.asset.findMany({
      where: { id: { in: ids }, userId },
    });
    const byId = new Map(rows.map((row) => [row.id, row] as const));

    for (const id of ids) {
      const row = byId.get(id);
      if (!row) {
        result.skipped.push({ id, reason: 'not_found' });
        continue;
      }
      if (row.type !== ASSET_TYPES.OUTPUT) {
        result.skipped.push({ id, reason: 'not_output' });
        continue;
      }
      if (row.deletedAt) {
        result.skipped.push({ id, reason: 'already_deleted' });
        continue;
      }
      await this.softDeleteOutputRow(row);
      result.succeeded.push(id);
    }

    return result;
  }

  async bulkUpdateOutputPrivacy(
    userId: string,
    ids: string[],
    isPrivate: boolean,
  ): Promise<BulkOutputMutationResult> {
    const result: BulkOutputMutationResult = { succeeded: [], skipped: [] };
    const rows = await this.prisma.asset.findMany({
      where: { id: { in: ids }, userId },
    });
    const byId = new Map(rows.map((row) => [row.id, row] as const));

    for (const id of ids) {
      const row = byId.get(id);
      if (!row) {
        result.skipped.push({ id, reason: 'not_found' });
        continue;
      }
      if (row.type !== ASSET_TYPES.OUTPUT) {
        result.skipped.push({ id, reason: 'not_output' });
        continue;
      }
      if (row.deletedAt) {
        result.skipped.push({ id, reason: 'already_deleted' });
        continue;
      }
      await this.prisma.asset.update({
        where: { id: row.id },
        data: { isPrivate },
      });
      result.succeeded.push(id);
    }

    return result;
  }

  async clearOutputGallery(
    userId: string,
    scope: OutputGalleryScope,
  ): Promise<ClearOutputGalleryResult> {
    const where: Prisma.AssetWhereInput = {
      userId,
      type: ASSET_TYPES.OUTPUT,
      deletedAt: null,
    };
    if (scope === 'main') where.isPrivate = false;
    if (scope === 'private') where.isPrivate = true;

    const rows = await this.prisma.asset.findMany({ where });
    for (const row of rows) {
      await this.softDeleteOutputRow(row);
    }
    return { deletedCount: rows.length };
  }

  async assertReadyInputs(
    userId: string,
    assetIds: string[],
  ): Promise<PrismaAsset[]> {
    if (assetIds.length === 0) return [];
    const rows = await this.prisma.asset.findMany({
      where: { id: { in: assetIds }, userId },
    });
    const byId = new Map(rows.map((r) => [r.id, r] as const));
    for (const id of assetIds) {
      const row = byId.get(id);
      if (!row) {
        throw new BadRequestException({
          code: ERROR_CODES.JOB_INVALID_PARAMS,
          message: `Asset ${id} not found or not owned by current user.`,
        });
      }
      if (row.deletedAt) {
        throw new BadRequestException({
          code: ERROR_CODES.JOB_INVALID_PARAMS,
          message: `Asset ${id} has been deleted.`,
        });
      }
      if (row.status !== ASSET_STATUSES.READY) {
        throw new BadRequestException({
          code: ERROR_CODES.ASSET_NOT_READY,
          message: `Asset ${id} is not ready.`,
        });
      }
      if (row.type !== ASSET_TYPES.INPUT && row.type !== ASSET_TYPES.MASK) {
        throw new BadRequestException({
          code: ERROR_CODES.JOB_INVALID_PARAMS,
          message: `Asset ${id} has type ${row.type}; only INPUT/MASK allowed as job input.`,
        });
      }
    }
    return rows;
  }

  async toAssetWithDownloadUrl(row: PrismaAsset): Promise<Asset> {
    const base = this.toAsset(row);
    if (
      row.status === ASSET_STATUSES.READY &&
      !row.deletedAt &&
      row.type !== ASSET_TYPES.THUMBNAIL
    ) {
      try {
        base.downloadUrl = await this.storage.presignGet(row.storageKey);
      } catch (err) {
        this.logger.warn(
          `presignGet failed asset=${row.id}: ${(err as Error).message}`,
        );
      }
    }
    return base;
  }

  toAsset(row: PrismaAsset): Asset {
    return {
      id: row.id,
      userId: row.userId,
      type: row.type,
      status: row.status,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      storageKey: row.storageKey,
      filename: row.filename,
      downloadUrl: null,
      width: row.width,
      height: row.height,
      checksum: row.checksum,
      jobId: row.jobId,
      outputIndex: row.outputIndex,
      batchIndex: row.batchIndex,
      outputNodeId: row.outputNodeId,
      isPrivate: row.isPrivate,
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      isDeleted: Boolean(row.deletedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async assertMutableOutput(
    userId: string,
    assetId: string,
  ): Promise<PrismaAsset> {
    const row = await this.findForUser(userId, assetId);
    if (row.type !== ASSET_TYPES.OUTPUT) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Only output assets can be managed from the gallery.',
      });
    }
    if (row.deletedAt) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Output asset has already been deleted.',
      });
    }
    return row;
  }

  private async softDeleteOutputRow(row: PrismaAsset): Promise<PrismaAsset> {
    const updated = await this.prisma.asset.update({
      where: { id: row.id },
      data: { deletedAt: new Date() },
    });
    try {
      await this.storage.deleteObject(row.storageKey);
    } catch (err) {
      this.logger.warn(
        `failed to delete storage object for asset=${row.id}: ${(err as Error).message}`,
      );
    }
    return updated;
  }
}
