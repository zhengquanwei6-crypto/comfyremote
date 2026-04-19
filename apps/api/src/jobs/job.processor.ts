import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Asset as PrismaAsset } from '@prisma/client';
import { Worker, type Job as BullJob } from 'bullmq';
import { randomUUID } from 'node:crypto';

import {
  ASSET_STATUSES,
  ASSET_TYPES,
  JOB_STATUSES,
  WS_TOPICS,
  type ParamBindings,
  type WorkflowGraph,
} from '@comfyremote/shared';

import { ComfyGateway } from '../comfy/comfy.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SettingsService } from '../settings/settings.service';
import { StorageService } from '../storage/storage.service';
import { EventsGateway } from '../ws/events.gateway';

import { JobService } from './job.service';
import { JOB_QUEUE_NAME, type JobQueuePayload } from './job.queue';

const POLL_INTERVAL_MS = 2_000;
const POLL_MAX_MS = 10 * 60_000; // 10 minutes cap

@Injectable()
export class JobProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobProcessor.name);
  private worker!: Worker<JobQueuePayload>;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly comfy: ComfyGateway,
    private readonly jobs: JobService,
    private readonly ws: EventsGateway,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    const connection = this.redis.duplicate();
    this.worker = new Worker<JobQueuePayload>(
      JOB_QUEUE_NAME,
      async (bullJob) => this.process(bullJob),
      { connection, concurrency: 2 },
    );
    this.worker.on('failed', (job, err) => {
      this.logger.error(
        `worker failed bullJobId=${job?.id ?? '-'} jobId=${job?.data?.jobId ?? '-'}: ${err?.message}`,
      );
    });
    this.logger.log(`Worker ready: ${JOB_QUEUE_NAME}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  private async process(bullJob: BullJob<JobQueuePayload>): Promise<void> {
    const jobId = bullJob.data.jobId;
    this.logger.log(`processing job=${jobId}`);

    let ownerId: string | null = null;
    try {
      const job = await this.jobs.findRaw(jobId);
      if (!job) throw new Error(`job ${jobId} not found`);
      ownerId = job.userId;

      // Resolve the ComfyUI endpoint for this job's owner: user override →
      // system default → env fallback. Pinned for the whole run so a concurrent
      // settings change can't split a single job across two backends.
      const comfyBaseUrl = await this.settings.resolveBaseUrlForUser(ownerId);
      this.logger.log(`job=${jobId} owner=${ownerId} comfy=${comfyBaseUrl}`);

      const template = job.workflowTemplate;
      const graph = template.graph as unknown as WorkflowGraph;
      const bindings = template.paramBindings as unknown as ParamBindings;
      const params = (job.params ?? {}) as Record<string, unknown>;

      // 1) Upload input/mask assets into ComfyUI's input folder
      const paramToComfyName = new Map<string, string>();
      for (const input of job.inputs) {
        const asset = input.asset;
        if (!asset || asset.status !== ASSET_STATUSES.READY) {
          throw new Error(
            `input asset ${input.assetId} not ready (status=${asset?.status})`,
          );
        }
        if (asset.type !== ASSET_TYPES.INPUT && asset.type !== ASSET_TYPES.MASK) {
          throw new Error(
            `input asset ${input.assetId} has type ${asset.type}`,
          );
        }
        const bytes = await this.storage.getObjectBytes(asset.storageKey);
        const uploaded = await this.comfy.uploadImage(comfyBaseUrl, {
          filename: this.safeUploadName(asset),
          mimeType: asset.mimeType,
          bytes,
          overwrite: true,
        });
        paramToComfyName.set(input.paramKey, uploaded.name);
      }

      // 2) Materialize the graph with per-param bindings
      const prepared: WorkflowGraph = JSON.parse(JSON.stringify(graph));
      for (const binding of bindings) {
        const node = prepared[binding.nodeId] as
          | { inputs?: Record<string, unknown> }
          | undefined;
        if (!node || typeof node !== 'object') continue;
        if (!node.inputs) node.inputs = {};
        const assetName = paramToComfyName.get(binding.paramKey);
        if (assetName !== undefined) {
          node.inputs[binding.inputKey] = assetName;
        } else if (binding.paramKey in params) {
          const v = params[binding.paramKey];
          node.inputs[binding.inputKey] =
            v === null ? '' : (v as string | number | boolean);
        }
      }

      // 3) Submit to ComfyUI
      const clientId = `comfyremote-${jobId}-${randomUUID()}`;
      const result = await this.comfy.submitPrompt(comfyBaseUrl, {
        graph: prepared as Record<string, unknown>,
        clientId,
      });
      if (!result.prompt_id) {
        throw new Error(`ComfyUI rejected: node_errors=${JSON.stringify(result.node_errors ?? {})}`);
      }

      await this.jobs.markRunning(jobId, result.prompt_id);
      this.broadcastStatus(ownerId, jobId, JOB_STATUSES.RUNNING, result.prompt_id, null);

      // 4) Poll /history for completion
      const outputs = await this.waitForCompletion(jobId, ownerId, result.prompt_id, comfyBaseUrl);

      // 5) Persist outputs to S3 as OUTPUT assets
      const outputAssetIds: string[] = [];
      for (const out of outputs) {
        const asset = await this.persistOutput(ownerId, jobId, out, comfyBaseUrl);
        outputAssetIds.push(asset.id);
      }

      await this.jobs.markSucceeded(jobId, outputAssetIds);
      this.ws.broadcastToTopic(
        WS_TOPICS.JOB(jobId),
        { type: 'job.output', jobId, outputAssetIds },
        { toUserIds: [ownerId] },
      );
      this.broadcastStatus(ownerId, jobId, JOB_STATUSES.SUCCEEDED, result.prompt_id, null);
    } catch (err) {
      const message = (err as Error).message || 'unknown error';
      this.logger.error(`job=${jobId} failed: ${message}`);
      try {
        await this.jobs.markFailed(jobId, message);
      } catch (inner) {
        this.logger.error(
          `failed to persist FAILED state for job=${jobId}: ${(inner as Error).message}`,
        );
      }
      if (ownerId) {
        this.broadcastStatus(ownerId, jobId, JOB_STATUSES.FAILED, null, message);
      }
      // let BullMQ record the failure too
      throw err;
    }
  }

  private async waitForCompletion(
    jobId: string,
    ownerId: string,
    promptId: string,
    comfyBaseUrl: string,
  ): Promise<Array<{ filename: string; subfolder: string; type: string; mimeType: string }>> {
    const started = Date.now();
    let lastProgress = 0;
    while (Date.now() - started < POLL_MAX_MS) {
      const history = await this.comfy.getHistory(comfyBaseUrl, promptId);
      if (history) {
        if (history.status?.status_str === 'error') {
          const msg = this.extractComfyError(history);
          throw new Error(`ComfyUI reported error: ${msg}`);
        }
        if (history.status?.completed) {
          return this.extractImageOutputs(history);
        }
      }

      // Heuristic progress: start at 0.1, climb toward 0.9 asymptotically based on wall time
      const elapsed = Date.now() - started;
      const progress = Math.min(0.9, 0.1 + (elapsed / POLL_MAX_MS) * 0.8);
      if (Math.abs(progress - lastProgress) > 0.02) {
        await this.jobs.updateProgress(jobId, progress, null);
        this.ws.broadcastToTopic(
          WS_TOPICS.JOB(jobId),
          { type: 'job.progress', jobId, progress, currentNode: null },
          { toUserIds: [ownerId] },
        );
        lastProgress = progress;
      }

      await this.sleep(POLL_INTERVAL_MS);
    }
    throw new Error(`Timed out waiting for ComfyUI prompt=${promptId} to finish.`);
  }

  private extractImageOutputs(
    history: {
      outputs: Record<
        string,
        { images?: Array<{ filename: string; subfolder: string; type: string }> }
      >;
    },
  ): Array<{ filename: string; subfolder: string; type: string; mimeType: string }> {
    const result: Array<{ filename: string; subfolder: string; type: string; mimeType: string }> = [];
    for (const nodeOut of Object.values(history.outputs ?? {})) {
      for (const img of nodeOut.images ?? []) {
        result.push({
          filename: img.filename,
          subfolder: img.subfolder,
          type: img.type,
          mimeType: guessMimeFromFilename(img.filename),
        });
      }
    }
    return result;
  }

  private extractComfyError(history: { status: { messages: unknown[] } }): string {
    try {
      for (const msg of history.status?.messages ?? []) {
        if (Array.isArray(msg) && typeof msg[0] === 'string' && msg[0] === 'execution_error') {
          return JSON.stringify(msg[1] ?? msg);
        }
      }
      return JSON.stringify(history.status?.messages ?? 'unknown');
    } catch {
      return 'unknown error (failed to decode history.status)';
    }
  }

  private async persistOutput(
    userId: string,
    jobId: string,
    out: { filename: string; subfolder: string; type: string; mimeType: string },
    comfyBaseUrl: string,
  ): Promise<PrismaAsset> {
    const { bytes, contentType } = await this.comfy.viewImage(comfyBaseUrl, {
      filename: out.filename,
      subfolder: out.subfolder,
      type: out.type,
    });
    const mime = contentType ?? out.mimeType;
    const ext = out.filename.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '.bin';
    const storageKey = `outputs/${jobId}/${randomUUID()}${ext}`;

    await this.storage.putObject({
      key: storageKey,
      body: bytes,
      contentType: mime,
    });

    const asset = await this.prisma.asset.create({
      data: {
        userId,
        type: ASSET_TYPES.OUTPUT,
        status: ASSET_STATUSES.READY,
        mimeType: mime,
        sizeBytes: bytes.length,
        storageKey,
        filename: out.filename,
      },
    });
    return asset;
  }

  private broadcastStatus(
    userId: string,
    jobId: string,
    status: typeof JOB_STATUSES[keyof typeof JOB_STATUSES],
    comfyPromptId: string | null,
    error: string | null,
  ): void {
    this.ws.broadcastToTopic(
      WS_TOPICS.JOB(jobId),
      {
        type: 'job.status',
        jobId,
        status,
        comfyPromptId,
        startedAt: null,
        completedAt: null,
        error,
      },
      { toUserIds: [userId] },
    );
  }

  private safeUploadName(asset: PrismaAsset): string {
    const ext = asset.filename.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '.bin';
    return `${asset.id}${ext}`;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

function guessMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}
