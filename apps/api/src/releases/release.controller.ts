import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  confirmArtifactUploadDtoSchema,
  createChannelDtoSchema,
  createReleaseDtoSchema,
  createShareTokenDtoSchema,
  listReleasesQuerySchema,
  presignArtifactUploadDtoSchema,
  updateChannelDtoSchema,
  updateReleaseDtoSchema,
  type ArtifactUploadTicket,
  type ConfirmArtifactUploadDto,
  type CreateChannelDto,
  type CreateReleaseDto,
  type CreateShareTokenDto,
  type ListReleasesQuery,
  type ListReleasesResponse,
  type Me,
  type PresignArtifactUploadDto,
  type ReleaseArtifactSummary,
  type ReleaseChannelSummary,
  type ReleaseCompareResponse,
  type ReleaseDetail,
  type ReleaseStatsResponse,
  type ShareTokenSummary,
  type UpdateChannelDto,
  type UpdateReleaseDto,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { ReleaseService } from './release.service';

@Controller('releases')
@Roles('ADMIN')
export class ReleaseController {
  constructor(
    private readonly releases: ReleaseService,
    private readonly audit: AuditService,
  ) {}

  // ═══════════════════ Channels ═══════════════════

  @Post('channels')
  async createChannel(
    @Body(new ZodValidationPipe(createChannelDtoSchema))
    dto: CreateChannelDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ReleaseChannelSummary> {
    const ch = await this.releases.createChannel(dto);
    await this.audit.record({
      action: 'release.channel.create',
      userId: user.id,
      targetType: 'releaseChannel',
      targetId: ch.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { name: ch.name },
    });
    return ch;
  }

  @Get('channels')
  listChannels(): Promise<ReleaseChannelSummary[]> {
    return this.releases.listChannels();
  }

  @Patch('channels/:id')
  async updateChannel(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateChannelDtoSchema))
    dto: UpdateChannelDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ReleaseChannelSummary> {
    const ch = await this.releases.updateChannel(id, dto);
    await this.audit.record({
      action: 'release.channel.update',
      userId: user.id,
      targetType: 'releaseChannel',
      targetId: ch.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return ch;
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('channels/:id')
  async deleteChannel(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<void> {
    await this.releases.deleteChannel(id);
    await this.audit.record({
      action: 'release.channel.delete',
      userId: user.id,
      targetType: 'releaseChannel',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  // ═══════════════════ Releases CRUD ═══════════════════

  @Post()
  async create(
    @Body(new ZodValidationPipe(createReleaseDtoSchema))
    dto: CreateReleaseDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ReleaseDetail> {
    const release = await this.releases.create(user.id, dto);
    await this.audit.record({
      action: 'release.create',
      userId: user.id,
      targetType: 'release',
      targetId: release.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { version: release.version, platform: release.platform },
    });
    return release;
  }

  @Get()
  list(
    @Query(new ZodValidationPipe(listReleasesQuerySchema))
    query: ListReleasesQuery,
  ): Promise<ListReleasesResponse> {
    return this.releases.list(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<ReleaseDetail> {
    return this.releases.findDetail(id);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateReleaseDtoSchema))
    dto: UpdateReleaseDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ReleaseDetail> {
    const release = await this.releases.update(id, dto);
    await this.audit.record({
      action: 'release.update',
      userId: user.id,
      targetType: 'release',
      targetId: release.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { fields: Object.keys(dto) },
    });
    return release;
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  async publish(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ReleaseDetail> {
    const release = await this.releases.publish(id);
    await this.audit.record({
      action: 'release.publish',
      userId: user.id,
      targetType: 'release',
      targetId: release.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { version: release.version },
    });
    return release;
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async archive(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<void> {
    await this.releases.archive(id);
    await this.audit.record({
      action: 'release.archive',
      userId: user.id,
      targetType: 'release',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  // ═══════════════════ Artifacts ═══════════════════

  @Post(':id/artifacts/presign')
  async presignArtifact(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(presignArtifactUploadDtoSchema))
    dto: PresignArtifactUploadDto,
  ): Promise<ArtifactUploadTicket> {
    return this.releases.presignArtifactUpload(id, dto);
  }

  @Post(':id/artifacts/confirm')
  async confirmArtifact(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(confirmArtifactUploadDtoSchema))
    dto: ConfirmArtifactUploadDto,
  ): Promise<ReleaseArtifactSummary> {
    return this.releases.confirmArtifactUpload(id, dto);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id/artifacts/:artifactId')
  async deleteArtifact(
    @Param('id') id: string,
    @Param('artifactId') artifactId: string,
  ): Promise<void> {
    await this.releases.deleteArtifact(id, artifactId);
  }

  // ═══════════════════ Share Tokens ═══════════════════

  @Post(':id/share')
  async createShareToken(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createShareTokenDtoSchema))
    dto: CreateShareTokenDto,
  ): Promise<ShareTokenSummary> {
    return this.releases.createShareToken(id, dto);
  }

  @Get(':id/share')
  listShareTokens(@Param('id') id: string): Promise<ShareTokenSummary[]> {
    return this.releases.listShareTokens(id);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id/share/:tokenId')
  async revokeShareToken(
    @Param('id') id: string,
    @Param('tokenId') tokenId: string,
  ): Promise<void> {
    await this.releases.revokeShareToken(id, tokenId);
  }

  // ═══════════════════ Stats & Compare ═══════════════════

  @Get(':id/stats')
  getStats(@Param('id') id: string): Promise<ReleaseStatsResponse> {
    return this.releases.getStats(id);
  }

  @Get(':id/compare/:targetId')
  compare(
    @Param('id') id: string,
    @Param('targetId') targetId: string,
  ): Promise<ReleaseCompareResponse> {
    return this.releases.compare(id, targetId);
  }
}
