import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';

import {
  deriveComfyWsUrl,
  PLATFORMS,
  RELEASE_STATUSES,
  ROLES,
  type ComfyConfigView,
  type Me,
} from '@comfyremote/shared';

import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';

const SYSTEM_KEY_COMFY = 'comfy';
const SYSTEM_KEY_APP_VERSION = 'app_version';

export interface AppVersionInfo {
  minVersion: string;
  downloadUrl: string;
}

interface ComfySystemValue {
  baseUrl: string;
}

/**
 * Runtime-configurable ComfyUI endpoint resolution.
 *
 * Precedence (highest first):
 *   1. User override      — `User.comfyBaseUrl`
 *   2. System default     — `SystemSetting.value.baseUrl` with key="comfy"
 *   3. Env fallback       — `COMFYUI_BASE_URL`
 *
 * The WebSocket URL is always derived from the resolved base URL so users
 * don't have to remember to set two values.
 */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private readonly envBaseUrl: string;
  private readonly publicApiBaseUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.envBaseUrl = config.get('COMFYUI_BASE_URL', { infer: true }).replace(/\/+$/, '');
    this.publicApiBaseUrl = config.get('PUBLIC_API_BASE_URL', { infer: true }).replace(/\/+$/, '');
  }

  /**
   * Return the effective base URL for a given userId. Used by the worker
   * and any server-side job-action paths that don't have the user entity
   * in hand (e.g. cancelling while only knowing job.userId).
   */
  async resolveBaseUrlForUser(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { comfyBaseUrl: true },
    });
    if (user?.comfyBaseUrl) return this.normalize(user.comfyBaseUrl);

    const sys = await this.readSystem();
    if (sys?.baseUrl) return this.normalize(sys.baseUrl);

    return this.envBaseUrl;
  }

  async resolveDefaultBaseUrl(): Promise<string> {
    const sys = await this.readSystem();
    if (sys?.baseUrl) return this.normalize(sys.baseUrl);
    return this.envBaseUrl;
  }

  /**
   * Build the full view used by the mobile settings screen. Admins see the
   * current system default; non-admins get `system: null` to keep it opaque.
   */
  async getConfigView(user: Me): Promise<ComfyConfigView> {
    const row = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { comfyBaseUrl: true },
    });
    const userBase = row?.comfyBaseUrl ?? null;
    const sys = await this.readSystem();
    const systemBase = sys?.baseUrl ?? null;

    let effectiveBase: string;
    let source: 'user' | 'system' | 'env';
    if (userBase) {
      effectiveBase = this.normalize(userBase);
      source = 'user';
    } else if (systemBase) {
      effectiveBase = this.normalize(systemBase);
      source = 'system';
    } else {
      effectiveBase = this.envBaseUrl;
      source = 'env';
    }

    return {
      effective: {
        baseUrl: effectiveBase,
        wsUrl: deriveComfyWsUrl(effectiveBase),
        source,
      },
      user: { baseUrl: userBase },
      system: user.role === ROLES.ADMIN ? { baseUrl: systemBase } : null,
    };
  }

  /** Admin-only: set or clear the system default URL. */
  async setSystemBaseUrl(baseUrl: string | null, adminId: string): Promise<void> {
    if (baseUrl === null) {
      await this.prisma.systemSetting.deleteMany({ where: { key: SYSTEM_KEY_COMFY } });
      this.logger.log(`system comfy URL cleared by admin=${adminId}`);
      return;
    }
    const value: ComfySystemValue = { baseUrl: this.normalize(baseUrl) };
    // Cast: Prisma.InputJsonValue requires an index-signature object; our
    // fixed-shape `ComfySystemValue` is structurally compatible at runtime.
    const json = value as unknown as Prisma.InputJsonValue;
    await this.prisma.systemSetting.upsert({
      where: { key: SYSTEM_KEY_COMFY },
      create: { key: SYSTEM_KEY_COMFY, value: json, updatedById: adminId },
      update: { value: json, updatedById: adminId },
    });
    this.logger.log(`system comfy URL set to ${value.baseUrl} by admin=${adminId}`);
  }

  /** Self-service: user sets or clears their personal override. */
  async setUserBaseUrl(userId: string, baseUrl: string | null): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { comfyBaseUrl: baseUrl === null ? null : this.normalize(baseUrl) },
    });
  }

  // ---------- App version ----------

  async getAppVersion(): Promise<AppVersionInfo | null> {
    const latest = await this.prisma.appRelease.findFirst({
      where: {
        platform: PLATFORMS.ANDROID,
        status: RELEASE_STATUSES.PUBLISHED,
      },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        artifacts: {
          orderBy: { createdAt: 'asc' },
          take: 1,
        },
      },
    });
    const artifact = latest?.artifacts[0];
    if (latest && artifact) {
      return {
        minVersion: latest.version,
        downloadUrl: this.buildReleaseDownloadUrl(latest.id, artifact.id),
      };
    }

    const row = await this.prisma.systemSetting.findUnique({
      where: { key: SYSTEM_KEY_APP_VERSION },
    });
    if (!row) return null;
    const v = row.value as unknown;
    if (
      v &&
      typeof v === 'object' &&
      'minVersion' in v &&
      'downloadUrl' in v &&
      typeof (v as AppVersionInfo).minVersion === 'string' &&
      typeof (v as AppVersionInfo).downloadUrl === 'string'
    ) {
      return { minVersion: (v as AppVersionInfo).minVersion, downloadUrl: (v as AppVersionInfo).downloadUrl };
    }
    return null;
  }

  async setAppVersion(info: AppVersionInfo, adminId: string): Promise<AppVersionInfo> {
    const json = info as unknown as Prisma.InputJsonValue;
    await this.prisma.systemSetting.upsert({
      where: { key: SYSTEM_KEY_APP_VERSION },
      create: { key: SYSTEM_KEY_APP_VERSION, value: json, updatedById: adminId },
      update: { value: json, updatedById: adminId },
    });
    this.logger.log(`app version set to min=${info.minVersion} url=${info.downloadUrl} by admin=${adminId}`);
    return info;
  }

  private async readSystem(): Promise<ComfySystemValue | null> {
    const row = await this.prisma.systemSetting.findUnique({
      where: { key: SYSTEM_KEY_COMFY },
    });
    if (!row) return null;
    const value = row.value as unknown;
    if (
      value &&
      typeof value === 'object' &&
      'baseUrl' in value &&
      typeof (value as { baseUrl: unknown }).baseUrl === 'string'
    ) {
      return { baseUrl: (value as { baseUrl: string }).baseUrl };
    }
    return null;
  }

  private normalize(url: string): string {
    return url.trim().replace(/\/+$/, '');
  }

  private buildReleaseDownloadUrl(releaseId: string, artifactId: string): string {
    return `${this.publicApiBaseUrl}/public/releases/${encodeURIComponent(releaseId)}/download/${encodeURIComponent(artifactId)}`;
  }
}
