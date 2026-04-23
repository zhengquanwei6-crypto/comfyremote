import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ASSET_TYPES,
  PLATFORMS,
  RELEASE_STATUSES,
  type AdminSystemStats,
  type AdminUserUsage,
} from '@comfyremote/shared';

import { ComfyGateway } from '../comfy/comfy.gateway';
import type { AppEnv } from '../config/env.schema';
import { JobQueue } from '../jobs/job.queue';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { UserStats } from './stats.controller';

@Injectable()
export class StatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: JobQueue,
    private readonly comfy: ComfyGateway,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async getUserStats(userId: string): Promise<UserStats> {
    const [total, succeeded, failed, cancelled, running, queued] =
      await Promise.all([
        this.prisma.job.count({ where: { userId } }),
        this.prisma.job.count({ where: { userId, status: 'SUCCEEDED' } }),
        this.prisma.job.count({ where: { userId, status: 'FAILED' } }),
        this.prisma.job.count({ where: { userId, status: 'CANCELLED' } }),
        this.prisma.job.count({ where: { userId, status: 'RUNNING' } }),
        this.prisma.job.count({ where: { userId, status: 'QUEUED' } }),
      ]);

    const completed = succeeded + failed;
    const successRate = completed > 0 ? succeeded / completed : 0;

    return {
      totalJobs: total,
      succeededJobs: succeeded,
      failedJobs: failed,
      cancelledJobs: cancelled,
      runningJobs: running,
      queuedJobs: queued,
      successRate: Math.round(successRate * 100) / 100,
    };
  }

  async getAdminSystemStats() {
    const [
      totalUsers,
      activeUsers,
      adminUsers,
      totalJobs,
      queuedJobs,
      runningJobs,
      succeededJobs,
      failedJobs,
      cancelledJobs,
      totalWorkflows,
      activeWorkflows,
      sharedWorkflows,
      totalAssets,
      readyAssets,
      pendingAssets,
      failedAssets,
      assetBytes,
      queueCounts,
      latestRelease,
      comfyStatus,
      aiAggregates,
      workflowAiCount,
      promptAssistCount,
      diagnoseCount,
      lastAiLog,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.user.count({ where: { role: 'ADMIN' } }),
      this.prisma.job.count(),
      this.prisma.job.count({ where: { status: 'QUEUED' } }),
      this.prisma.job.count({ where: { status: 'RUNNING' } }),
      this.prisma.job.count({ where: { status: 'SUCCEEDED' } }),
      this.prisma.job.count({ where: { status: 'FAILED' } }),
      this.prisma.job.count({ where: { status: 'CANCELLED' } }),
      this.prisma.workflowTemplate.count(),
      this.prisma.workflowTemplate.count({ where: { isActive: true } }),
      this.prisma.workflowTemplate.count({ where: { isShared: true } }),
      this.prisma.asset.count(),
      this.prisma.asset.count({ where: { status: 'READY' } }),
      this.prisma.asset.count({ where: { status: 'PENDING' } }),
      this.prisma.asset.count({ where: { status: 'FAILED' } }),
      this.prisma.asset.aggregate({ _sum: { sizeBytes: true } }),
      this.queue.getCounts().catch(() => ({
        waiting: 0,
        active: 0,
        delayed: 0,
        completed: 0,
        failed: 0,
      })),
      this.prisma.appRelease.findFirst({
        where: {
          platform: PLATFORMS.ANDROID,
          status: RELEASE_STATUSES.PUBLISHED,
        },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        select: { version: true, title: true, publishedAt: true },
      }),
      this.getComfyStatus(),
      this.prisma.aiUsageLog.aggregate({
        _count: { _all: true },
        _sum: {
          promptTokens: true,
          completionTokens: true,
          totalTokens: true,
        },
      }),
      this.prisma.aiUsageLog.count({
        where: { feature: { startsWith: 'workflow_analysis' } },
      }),
      this.prisma.aiUsageLog.count({
        where: { feature: { startsWith: 'prompt_' } },
      }),
      this.prisma.aiUsageLog.count({
        where: { feature: 'job_error_diagnosis' },
      }),
      this.prisma.aiUsageLog.findFirst({
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, model: true },
      }),
    ]);

    const completed = succeededJobs + failedJobs;
    const successRate = completed > 0 ? succeededJobs / completed : 0;
    const totalAiRequests = aiAggregates._count._all;
    const failedAiRequests = await this.prisma.aiUsageLog.count({
      where: { success: false },
    });
    const successAiRequests = totalAiRequests - failedAiRequests;
    const aiSuccessRate = totalAiRequests > 0 ? successAiRequests / totalAiRequests : 0;

    return {
      users: {
        total: totalUsers,
        active: activeUsers,
        disabled: totalUsers - activeUsers,
        admins: adminUsers,
      },
      jobs: {
        total: totalJobs,
        queued: queuedJobs,
        running: runningJobs,
        succeeded: succeededJobs,
        failed: failedJobs,
        cancelled: cancelledJobs,
        successRate: Math.round(successRate * 100) / 100,
      },
      workflows: {
        total: totalWorkflows,
        active: activeWorkflows,
        shared: sharedWorkflows,
      },
      assets: {
        total: totalAssets,
        ready: readyAssets,
        pending: pendingAssets,
        failed: failedAssets,
        totalBytes: assetBytes._sum.sizeBytes ?? 0,
      },
      queue: queueCounts,
      comfy: comfyStatus,
      release: {
        version: latestRelease?.version ?? null,
        title: latestRelease?.title ?? null,
        publishedAt: latestRelease?.publishedAt?.toISOString() ?? null,
      },
      ai: {
        provider: this.config.get('LLM_PROVIDER', { infer: true }),
        model: lastAiLog?.model ?? null,
        totalRequests: totalAiRequests,
        successRequests: successAiRequests,
        failedRequests: failedAiRequests,
        successRate: Math.round(aiSuccessRate * 100) / 100,
        totalTokens: aiAggregates._sum.totalTokens ?? 0,
        promptTokens: aiAggregates._sum.promptTokens ?? 0,
        completionTokens: aiAggregates._sum.completionTokens ?? 0,
        workflowAnalysisRequests: workflowAiCount,
        promptAssistRequests: promptAssistCount,
        diagnoseRequests: diagnoseCount,
        lastUsedAt: lastAiLog?.createdAt?.toISOString() ?? null,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private async getComfyStatus(): Promise<AdminSystemStats['comfy']> {
    const baseUrl = await this.settings.resolveDefaultBaseUrl();
    const probe = await this.comfy.probe(baseUrl);
    if (probe.ok) {
      return { status: 'up', baseUrl, error: null };
    }
    return { status: 'down', baseUrl, error: probe.error };
  }

  async getAdminUserUsage(userId: string): Promise<AdminUserUsage> {
    const [
      totalJobs,
      queuedJobs,
      runningJobs,
      succeededJobs,
      failedJobs,
      cancelledJobs,
      workflowTotal,
      activeWorkflows,
      sharedWorkflows,
      totalAssets,
      outputAssets,
      readyAssets,
      assetBytes,
      lastJob,
    ] = await Promise.all([
      this.prisma.job.count({ where: { userId } }),
      this.prisma.job.count({ where: { userId, status: 'QUEUED' } }),
      this.prisma.job.count({ where: { userId, status: 'RUNNING' } }),
      this.prisma.job.count({ where: { userId, status: 'SUCCEEDED' } }),
      this.prisma.job.count({ where: { userId, status: 'FAILED' } }),
      this.prisma.job.count({ where: { userId, status: 'CANCELLED' } }),
      this.prisma.workflowTemplate.count({ where: { createdById: userId } }),
      this.prisma.workflowTemplate.count({
        where: { createdById: userId, isActive: true },
      }),
      this.prisma.workflowTemplate.count({
        where: { createdById: userId, isShared: true },
      }),
      this.prisma.asset.count({ where: { userId } }),
      this.prisma.asset.count({ where: { userId, type: ASSET_TYPES.OUTPUT } }),
      this.prisma.asset.count({ where: { userId, status: 'READY' } }),
      this.prisma.asset.aggregate({
        where: { userId },
        _sum: { sizeBytes: true },
      }),
      this.prisma.job.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);

    const completed = succeededJobs + failedJobs;
    const successRate = completed > 0 ? succeededJobs / completed : 0;

    return {
      userId,
      jobs: {
        total: totalJobs,
        queued: queuedJobs,
        running: runningJobs,
        succeeded: succeededJobs,
        failed: failedJobs,
        cancelled: cancelledJobs,
        successRate: Math.round(successRate * 100) / 100,
      },
      workflows: {
        total: workflowTotal,
        active: activeWorkflows,
        shared: sharedWorkflows,
      },
      assets: {
        total: totalAssets,
        outputs: outputAssets,
        ready: readyAssets,
        totalBytes: assetBytes._sum.sizeBytes ?? 0,
      },
      lastJobAt: lastJob?.createdAt.toISOString() ?? null,
      generatedAt: new Date().toISOString(),
    };
  }
}
