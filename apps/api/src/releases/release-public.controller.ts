import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import {
  checkUpdateQuerySchema,
  listPublicReleasesQuerySchema,
  type CheckUpdateQuery,
  type CheckUpdateResponse,
  type ListPublicReleasesQuery,
  type ListPublicReleasesResponse,
  type PublicReleaseSummary,
  type ShareTokenReleaseResponse,
} from '@comfyremote/shared';

import { Public } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { ReleaseService } from './release.service';

@Public()
@UseGuards(ThrottlerGuard)
@SkipThrottle({ default: true, login: true, submit: true, upload: true })
@Throttle({ public: { ttl: 60_000, limit: 120 } })
@Controller('public/releases')
export class ReleasePublicController {
  constructor(private readonly releases: ReleaseService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listPublicReleasesQuerySchema))
    query: ListPublicReleasesQuery,
  ): Promise<ListPublicReleasesResponse> {
    return this.releases.listPublicReleases(query);
  }

  @Get('latest')
  async latest(
    @Query('platform') platform?: string,
    @Query('channelId') channelId?: string,
  ): Promise<PublicReleaseSummary | null> {
    return this.releases.getLatestRelease(platform ?? 'ANDROID', channelId);
  }

  @Get('check-update')
  checkUpdate(
    @Query(new ZodValidationPipe(checkUpdateQuerySchema))
    query: CheckUpdateQuery,
  ): Promise<CheckUpdateResponse> {
    return this.releases.checkUpdate(query);
  }

  @Get('share/:token')
  resolveShareToken(
    @Param('token') token: string,
  ): Promise<ShareTokenReleaseResponse> {
    return this.releases.resolveShareToken(token);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<PublicReleaseSummary> {
    return this.releases.findPublicRelease(id);
  }

  @Get(':id/download/:artifactId')
  async download(
    @Param('id') releaseId: string,
    @Param('artifactId') artifactId: string,
    @Query('shareToken') shareToken: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const artifact = await this.releases.downloadArtifact(
      releaseId,
      artifactId,
      req.ip ?? undefined,
      req.headers['user-agent'] ?? undefined,
      shareToken,
    );
    const safeFilename = artifact.filename.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', artifact.mimeType || 'application/octet-stream');
    if (artifact.sizeBytes > 0) {
      res.setHeader('Content-Length', String(artifact.sizeBytes));
    }
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    if (artifact.checksum) {
      res.setHeader('X-APK-SHA256', artifact.checksum);
    }

    artifact.stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });
    artifact.stream.pipe(res);
  }
}
