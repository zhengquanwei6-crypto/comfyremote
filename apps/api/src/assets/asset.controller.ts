import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

import {
  completeAssetUploadDtoSchema,
  createAssetUploadDtoSchema,
  type Asset,
  type AssetUploadTicket,
  type BulkOutputDeleteDto,
  type BulkOutputMutationResult,
  type BulkOutputPrivacyDto,
  type ClearOutputGalleryDto,
  type ClearOutputGalleryResult,
  type CompleteAssetUploadDto,
  type CreateAssetUploadDto,
  type ListOutputGalleryResponse,
  type Me,
  type UpdateOutputPrivacyDto,
  bulkOutputDeleteDtoSchema,
  bulkOutputPrivacyDtoSchema,
  clearOutputGalleryDtoSchema,
  updateOutputPrivacyDtoSchema,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { AssetService } from './asset.service';

@Controller('assets')
export class AssetController {
  constructor(
    private readonly assets: AssetService,
    private readonly audit: AuditService,
  ) {}

  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ default: true, login: true, submit: true, public: true })
  @Throttle({ upload: { ttl: 60_000, limit: 60 } })
  @Post()
  async requestUpload(
    @Body(new ZodValidationPipe(createAssetUploadDtoSchema))
    dto: CreateAssetUploadDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<AssetUploadTicket> {
    const ticket = await this.assets.requestUpload(user.id, dto);
    await this.audit.record({
      action: 'asset.upload.requested',
      userId: user.id,
      targetType: 'asset',
      targetId: ticket.assetId,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { type: dto.type, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes },
    });
    return ticket;
  }

  @Post(':id/complete')
  async complete(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(completeAssetUploadDtoSchema))
    dto: CompleteAssetUploadDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<Asset> {
    const asset = await this.assets.complete(user.id, id, dto);
    await this.audit.record({
      action: 'asset.upload.completed',
      userId: user.id,
      targetType: 'asset',
      targetId: asset.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { sizeBytes: asset.sizeBytes, width: asset.width, height: asset.height },
    });
    return asset;
  }

  @Get('outputs/gallery')
  async listOutputs(
    @CurrentUser() user: Me,
  ): Promise<ListOutputGalleryResponse> {
    return this.assets.listOutputsForUser(user.id, { limit: 80 });
  }

  @Patch('outputs/:id/privacy')
  async updateOutputPrivacy(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateOutputPrivacyDtoSchema))
    dto: UpdateOutputPrivacyDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<Asset> {
    const asset = await this.assets.updateOutputPrivacy(user.id, id, dto.isPrivate);
    await this.audit.record({
      action: 'asset.output.privacy',
      userId: user.id,
      targetType: 'asset',
      targetId: asset.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { isPrivate: dto.isPrivate },
    });
    return asset;
  }

  @Post('outputs/bulk-delete')
  async bulkDeleteOutputs(
    @Body(new ZodValidationPipe(bulkOutputDeleteDtoSchema))
    dto: BulkOutputDeleteDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<BulkOutputMutationResult> {
    const result = await this.assets.bulkDeleteOutputs(user.id, dto.ids);
    await this.audit.record({
      action: 'asset.output.bulk_delete',
      userId: user.id,
      targetType: 'asset',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { ids: dto.ids, succeeded: result.succeeded.length, skipped: result.skipped.length },
    });
    return result;
  }

  @Post('outputs/bulk-privacy')
  async bulkUpdateOutputPrivacy(
    @Body(new ZodValidationPipe(bulkOutputPrivacyDtoSchema))
    dto: BulkOutputPrivacyDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<BulkOutputMutationResult> {
    const result = await this.assets.bulkUpdateOutputPrivacy(
      user.id,
      dto.ids,
      dto.isPrivate,
    );
    await this.audit.record({
      action: 'asset.output.bulk_privacy',
      userId: user.id,
      targetType: 'asset',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: {
        ids: dto.ids,
        isPrivate: dto.isPrivate,
        succeeded: result.succeeded.length,
        skipped: result.skipped.length,
      },
    });
    return result;
  }

  @Delete('outputs/clear')
  async clearOutputGallery(
    @Body(new ZodValidationPipe(clearOutputGalleryDtoSchema))
    dto: ClearOutputGalleryDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ClearOutputGalleryResult> {
    const result = await this.assets.clearOutputGallery(user.id, dto.scope);
    await this.audit.record({
      action: 'asset.output.clear',
      userId: user.id,
      targetType: 'asset',
      targetId: null,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { scope: dto.scope, deletedCount: result.deletedCount },
    });
    return result;
  }

  @Delete('outputs/:id')
  async deleteOutput(
    @Param('id') id: string,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<Asset> {
    const asset = await this.assets.deleteOutput(user.id, id);
    await this.audit.record({
      action: 'asset.output.delete',
      userId: user.id,
      targetType: 'asset',
      targetId: asset.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return asset;
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<Asset> {
    return this.assets.findDetailForUser(user.id, id);
  }
}
