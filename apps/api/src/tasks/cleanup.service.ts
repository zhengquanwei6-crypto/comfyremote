import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { ASSET_STATUSES } from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

/** How long a PENDING asset is allowed to exist before being considered orphaned. */
const ORPHAN_AGE_HOURS = 24;

/** How long to keep expired/revoked refresh tokens before hard-deleting them. */
const EXPIRED_TOKEN_RETENTION_DAYS = 7;

@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Delete assets stuck in PENDING status for > 24 h. These are uploads
   * where the client obtained a presigned URL but never called /complete.
   * Runs daily at 03:00 UTC.
   */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupOrphanAssets(): Promise<void> {
    const cutoff = new Date(Date.now() - ORPHAN_AGE_HOURS * 60 * 60 * 1000);
    const orphans = await this.prisma.asset.findMany({
      where: {
        status: ASSET_STATUSES.PENDING,
        createdAt: { lt: cutoff },
      },
      select: { id: true, storageKey: true },
      take: 500,
    });

    if (orphans.length === 0) return;

    this.logger.log(`cleaning up ${orphans.length} orphan assets older than ${cutoff.toISOString()}`);

    let deleted = 0;
    for (const orphan of orphans) {
      try {
        await this.storage.deleteObject(orphan.storageKey);
      } catch (err) {
        this.logger.warn(`failed to delete S3 object ${orphan.storageKey}: ${(err as Error).message}`);
      }
      try {
        await this.prisma.asset.delete({ where: { id: orphan.id } });
        deleted++;
      } catch (err) {
        this.logger.warn(`failed to delete asset row ${orphan.id}: ${(err as Error).message}`);
      }
    }

    this.logger.log(`orphan asset cleanup done: ${deleted}/${orphans.length} deleted`);
  }

  /**
   * Hard-delete expired or revoked refresh tokens older than the retention
   * period to keep the table lean. Runs daily at 04:00 UTC.
   */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanupExpiredTokens(): Promise<void> {
    const cutoff = new Date(Date.now() - EXPIRED_TOKEN_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const result = await this.prisma.refreshToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: new Date() } },
          { revoked: true, createdAt: { lt: cutoff } },
        ],
      },
    });

    if (result.count > 0) {
      this.logger.log(`cleaned up ${result.count} expired/revoked refresh tokens`);
    }
  }
}
