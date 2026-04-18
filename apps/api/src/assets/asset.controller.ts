import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

import {
  completeAssetUploadDtoSchema,
  createAssetUploadDtoSchema,
  type Asset,
  type AssetUploadTicket,
  type CompleteAssetUploadDto,
  type CreateAssetUploadDto,
  type Me,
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

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<Asset> {
    return this.assets.findDetailForUser(user.id, id);
  }
}
