import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  ROLES,
  updateSystemComfyDtoSchema,
  updateUserComfyDtoSchema,
  type ComfyConfigView,
  type ComfyResourcesResponse,
  type Me,
  type UpdateSystemComfyDto,
  type UpdateUserComfyDto,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ComfyGateway } from '../comfy/comfy.gateway';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { SettingsService, type AppVersionInfo } from './settings.service';

interface ProbeResult {
  ok: boolean;
  baseUrl: string;
  source: ComfyConfigView['effective']['source'];
  stats?: unknown;
  error?: string;
}

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly comfy: ComfyGateway,
    private readonly audit: AuditService,
  ) {}

  /**
   * GET /settings/comfy
   * Returns the effective ComfyUI config for the caller (per-user override →
   * system default → env fallback), plus the raw tier values. Non-admins do
   * not see the `system` block.
   */
  @Get('comfy')
  getComfy(@CurrentUser() user: Me): Promise<ComfyConfigView> {
    return this.settings.getConfigView(user);
  }

  @Get('comfy/resources')
  async getComfyResources(
    @CurrentUser() user: Me,
  ): Promise<ComfyResourcesResponse> {
    const view = await this.settings.getConfigView(user);
    const res = await this.comfy.getResources(view.effective.baseUrl);
    if (!res.ok) {
      return {
        source: 'unavailable',
        checkpoints: [],
        checkpointConfigs: [],
        loras: [],
        vaes: [],
        controlnets: [],
        error: res.error,
      };
    }
    return { source: 'object_info', ...res.resources };
  }

  /**
   * PATCH /settings/comfy/user  (self)
   * Set or clear the caller's personal ComfyUI URL override.
   */
  @Patch('comfy/user')
  async setUser(
    @Body(new ZodValidationPipe(updateUserComfyDtoSchema)) dto: UpdateUserComfyDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ComfyConfigView> {
    await this.settings.setUserBaseUrl(user.id, dto.baseUrl);
    await this.audit.record({
      action: 'settings.comfy.user',
      userId: user.id,
      targetType: 'user',
      targetId: user.id,
      requestId: req.requestId ?? null,
      payload: { baseUrl: dto.baseUrl },
    });
    return this.settings.getConfigView(user);
  }

  /**
   * PATCH /settings/comfy/system  (admin only)
   * Set or clear the system-wide default ComfyUI URL. Applies to every user
   * who has not set their own override.
   */
  @Patch('comfy/system')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  async setSystem(
    @Body(new ZodValidationPipe(updateSystemComfyDtoSchema)) dto: UpdateSystemComfyDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<ComfyConfigView> {
    await this.settings.setSystemBaseUrl(dto.baseUrl, user.id);
    await this.audit.record({
      action: 'settings.comfy.system',
      userId: user.id,
      targetType: 'system_setting',
      targetId: 'comfy',
      requestId: req.requestId ?? null,
      payload: { baseUrl: dto.baseUrl },
    });
    return this.settings.getConfigView(user);
  }

  /**
   * POST /settings/comfy/probe
   * Probe the caller's *effective* ComfyUI URL. Used by the mobile settings
   * screen's "Test" button after a save.
   */
  @Post('comfy/probe')
  @HttpCode(HttpStatus.OK)
  async probe(@CurrentUser() user: Me): Promise<ProbeResult> {
    const view = await this.settings.getConfigView(user);
    const res = await this.comfy.probe(view.effective.baseUrl);
    if (res.ok) {
      return {
        ok: true,
        baseUrl: view.effective.baseUrl,
        source: view.effective.source,
        stats: res.stats,
      };
    }
    return {
      ok: false,
      baseUrl: view.effective.baseUrl,
      source: view.effective.source,
      error: res.error,
    };
  }

  // ---------- App version ----------

  /**
   * GET /settings/app-version (public, no auth)
   * Returns the minimum required app version and download URL.
   */
  @Public()
  @Get('app-version')
  async getAppVersion(): Promise<AppVersionInfo | null> {
    return this.settings.getAppVersion();
  }

  /**
   * PATCH /settings/app-version (admin only)
   * Set the minimum required app version and download URL.
   */
  @Patch('app-version')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  async setAppVersion(
    @Body() body: { minVersion?: unknown; downloadUrl?: unknown },
    @CurrentUser() user: Me,
    @Req() req: Request,
  ): Promise<AppVersionInfo> {
    const minVersion = typeof body?.minVersion === 'string' ? body.minVersion.trim() : '';
    const downloadUrl = typeof body?.downloadUrl === 'string' ? body.downloadUrl.trim() : '';
    if (!minVersion || !downloadUrl) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'minVersion and downloadUrl are required.',
      });
    }
    const result = await this.settings.setAppVersion({ minVersion, downloadUrl }, user.id);
    await this.audit.record({
      action: 'settings.app_version',
      userId: user.id,
      targetType: 'system_setting',
      targetId: 'app_version',
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { minVersion, downloadUrl },
    });
    return result;
  }

  /**
   * POST /settings/comfy/probe-url
   * Probe an *arbitrary* URL without persisting. Useful for "verify before
   * save" UX. Body: `{ baseUrl: string }`.
   */
  @Post('comfy/probe-url')
  @HttpCode(HttpStatus.OK)
  async probeUrl(
    @Body() body: { baseUrl?: unknown },
  ): Promise<ProbeResult> {
    const raw = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : '';
    if (!/^https?:\/\//i.test(raw)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'baseUrl must start with http:// or https://',
      });
    }
    const res = await this.comfy.probe(raw);
    if (res.ok) {
      return { ok: true, baseUrl: raw, source: 'user', stats: res.stats };
    }
    return { ok: false, baseUrl: raw, source: 'user', error: res.error };
  }
}
