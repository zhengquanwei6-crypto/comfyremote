import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Asset as PrismaAsset } from '@prisma/client';
import { Worker, type Job as BullJob } from 'bullmq';
import { randomUUID } from 'node:crypto';

import {
  ASSET_STATUSES,
  ASSET_TYPES,
  JOB_STATUSES,
  WS_TOPICS,
  type LoraStackItem,
  type ParamBinding,
  type ParamBindings,
  type WorkflowGraph,
} from '@comfyremote/shared';

import { ComfyGateway } from '../comfy/comfy.gateway';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SettingsService } from '../settings/settings.service';
import { StorageService } from '../storage/storage.service';
import { EventsGateway } from '../ws/events.gateway';

import { JobService } from './job.service';
import { JOB_QUEUE_NAME, type JobQueuePayload } from './job.queue';

const POLL_INTERVAL_MS = 2_000;

interface ExtractedOutput {
  filename: string;
  subfolder: string;
  type: string;
  mimeType: string;
  nodeId: string | null;
}

interface PromptRunResult {
  promptId: string;
  outputs: ExtractedOutput[];
}

@Injectable()
export class JobProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobProcessor.name);
  private readonly pollMaxMs: number;
  private worker!: Worker<JobQueuePayload>;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly comfy: ComfyGateway,
    private readonly jobs: JobService,
    private readonly ws: EventsGateway,
    private readonly settings: SettingsService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.pollMaxMs = config.get('JOB_MAX_EXECUTION_MS', { infer: true });
  }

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
      const bindings = normalizeParamBindings(
        template.paramBindings as unknown as ParamBindings,
      );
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

      // 2) Materialize the graph with per-param bindings. The base graph is
      // reused for every batch run so one Job can aggregate multiple outputs.
      const preparedBase: WorkflowGraph = JSON.parse(JSON.stringify(graph));
      for (const binding of bindings) {
        const assetName = paramToComfyName.get(binding.paramKey);
        const rawValue = params[binding.paramKey];
        if (binding.kind === 'ADAPTER' && binding.adapterType === 'LORA_STACK') {
          this.applyLoraStackBinding(preparedBase, binding, rawValue);
          continue;
        }
        if (!('nodeId' in binding) || !('inputKey' in binding)) {
          continue;
        }

        const node = preparedBase[binding.nodeId] as
          | { inputs?: Record<string, unknown> }
          | undefined;
        if (!node || typeof node !== 'object') continue;
        if (!node.inputs) node.inputs = {};
        if (assetName !== undefined) {
          node.inputs[binding.inputKey] = assetName;
        } else if (binding.paramKey in params) {
          const v = rawValue;
          node.inputs[binding.inputKey] =
            v === null ? '' : (v as string | number | boolean);
        }
      }

      // 3) Run one logical Job. If the workflow has a native `batch_size`
      // input, submit once and let ComfyUI emit a batch. Otherwise submit
      // the same graph multiple times inside this worker and attach every
      // result to the same Job row.
      const outputAssetIds: string[] = [];
      let nextOutputIndex = 0;
      let lastPromptId: string | null = null;
      const batchCount = Math.max(1, Math.min(16, Math.floor(job.batchCount || 1)));
      const supportsNativeBatch = this.workflowSupportsNativeBatch(preparedBase);

      if (batchCount <= 1 || supportsNativeBatch) {
        const prepared = this.cloneGraph(preparedBase);
        this.applyBatchCount(prepared, batchCount);
        const run = await this.submitAndWaitPrompt({
          jobId,
          ownerId,
          comfyBaseUrl,
          graph: prepared,
          firstRun: true,
          progressStart: 0.08,
          progressEnd: 0.9,
          progressLabel: batchCount > 1 ? `批量生成 ${batchCount} 张` : null,
        });
        if (!run) return;
        lastPromptId = run.promptId;

        for (const [index, out] of run.outputs.entries()) {
          if (!(await this.jobs.canWorkerContinue(jobId))) {
            this.logger.log(`job=${jobId} was cancelled while outputs were being saved; stopping.`);
            return;
          }
          const asset = await this.persistOutput(ownerId, jobId, out, comfyBaseUrl, {
            outputIndex: nextOutputIndex++,
            batchIndex: batchCount > 1 ? index % batchCount : 0,
          });
          outputAssetIds.push(asset.id);
        }
      } else {
        for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
          if (!(await this.jobs.canWorkerContinue(jobId))) {
            this.logger.log(`job=${jobId} cancelled before batch ${batchIndex + 1}/${batchCount}; stopping.`);
            return;
          }

          const prepared = this.cloneGraph(preparedBase);
          this.applySeedOffset(prepared, batchIndex);

          const progressStart = 0.06 + (batchIndex / batchCount) * 0.82;
          const progressEnd = 0.06 + ((batchIndex + 1) / batchCount) * 0.82;
          const run = await this.submitAndWaitPrompt({
            jobId,
            ownerId,
            comfyBaseUrl,
            graph: prepared,
            firstRun: batchIndex === 0,
            progressStart,
            progressEnd,
            progressLabel: `第 ${batchIndex + 1}/${batchCount} 批`,
          });
          if (!run) return;
          lastPromptId = run.promptId;

          for (const out of run.outputs) {
            if (!(await this.jobs.canWorkerContinue(jobId))) {
              this.logger.log(`job=${jobId} was cancelled while batch outputs were being saved; stopping.`);
              return;
            }
            const asset = await this.persistOutput(ownerId, jobId, out, comfyBaseUrl, {
              outputIndex: nextOutputIndex++,
              batchIndex,
            });
            outputAssetIds.push(asset.id);
          }
        }
      }

      if (!(await this.jobs.canWorkerContinue(jobId))) {
        this.logger.log(`job=${jobId} completed in ComfyUI after cancellation; skipping success transition.`);
        return;
      }

      const succeeded = await this.jobs.markSucceeded(jobId, outputAssetIds);
      if (!succeeded) {
        this.logger.log(`job=${jobId} no longer active before success transition; skipping success broadcast.`);
        return;
      }
      this.ws.broadcastToTopic(
        WS_TOPICS.JOB(jobId),
        { type: 'job.output', jobId, outputAssetIds },
        { toUserIds: [ownerId] },
      );
      this.broadcastStatus(ownerId, jobId, JOB_STATUSES.SUCCEEDED, lastPromptId, null);
    } catch (err) {
      const message = (err as Error).message || 'unknown error';
      this.logger.error(`job=${jobId} failed: ${message}`);
      let failedPersisted = false;
      try {
        failedPersisted = await this.jobs.markFailed(jobId, message);
      } catch (inner) {
        this.logger.error(
          `failed to persist FAILED state for job=${jobId}: ${(inner as Error).message}`,
        );
      }
      if (ownerId && failedPersisted) {
        this.broadcastStatus(ownerId, jobId, JOB_STATUSES.FAILED, null, message);
      }
      // let BullMQ record the failure too
      throw err;
    }
  }

  private applyLoraStackBinding(
    graph: WorkflowGraph,
    binding: Extract<ParamBinding, { kind: 'ADAPTER' }>,
    rawValue: unknown,
  ): void {
    const stack = Array.isArray(rawValue)
      ? rawValue.filter(isLoraStackItem)
      : [];

    binding.slots.forEach((slot, index) => {
      const node = graph[slot.nodeId] as { inputs?: Record<string, unknown> } | undefined;
      if (!node || typeof node !== 'object') return;
      if (!node.inputs) node.inputs = {};

      const item = stack[index];
      const fallbackName =
        slot.defaultLoraName ??
        (typeof node.inputs[slot.nameInputKey] === 'string'
          ? (node.inputs[slot.nameInputKey] as string)
          : '');
      const enabled = Boolean(item?.enabled && item.loraName.trim());
      const loraName = enabled ? item.loraName.trim() : fallbackName;

      if (loraName) {
        node.inputs[slot.nameInputKey] = loraName;
      }
      node.inputs[slot.strengthModelInputKey] = enabled ? item.strengthModel : 0;
      node.inputs[slot.strengthClipInputKey] = enabled ? item.strengthClip : 0;
      if (slot.enabledInputKey) {
        node.inputs[slot.enabledInputKey] = enabled;
      }
    });
  }

  private async waitForCompletion(
    jobId: string,
    ownerId: string,
    promptId: string,
    comfyBaseUrl: string,
    options: {
      progressStart?: number;
      progressEnd?: number;
      progressLabel?: string | null;
    } = {},
  ): Promise<ExtractedOutput[]> {
    const started = Date.now();
    const progressStart = options.progressStart ?? 0.1;
    const progressEnd = options.progressEnd ?? 0.9;
    let lastProgress = progressStart;

    await this.jobs.updateProgress(jobId, progressStart, options.progressLabel ?? null);
    this.ws.broadcastToTopic(
      WS_TOPICS.JOB(jobId),
      {
        type: 'job.progress',
        jobId,
        progress: progressStart,
        currentNode: options.progressLabel ?? null,
        message: options.progressLabel ?? undefined,
      },
      { toUserIds: [ownerId] },
    );

    while (Date.now() - started < this.pollMaxMs) {
      if (!(await this.jobs.canWorkerContinue(jobId))) {
        return [];
      }

      const history = await this.comfy.getHistory(comfyBaseUrl, promptId);
      if (history) {
        if (history.status?.status_str === 'error') {
          const msg = this.extractComfyError(history);
          throw new Error(`ComfyUI reported error: ${msg}`);
        }
        if (history.status?.completed) {
          await this.jobs.updateProgress(jobId, progressEnd, options.progressLabel ?? null);
          this.ws.broadcastToTopic(
            WS_TOPICS.JOB(jobId),
            {
              type: 'job.progress',
              jobId,
              progress: progressEnd,
              currentNode: options.progressLabel ?? null,
              message: options.progressLabel ?? undefined,
            },
            { toUserIds: [ownerId] },
          );
          return this.extractImageOutputs(history);
        }
      }

      // Heuristic progress: start at 0.1, climb toward 0.9 asymptotically based on wall time
      const elapsed = Date.now() - started;
      const progress = Math.min(
        progressEnd,
        progressStart + (elapsed / this.pollMaxMs) * (progressEnd - progressStart),
      );
      if (Math.abs(progress - lastProgress) > 0.02) {
        await this.jobs.updateProgress(jobId, progress, options.progressLabel ?? null);
        this.ws.broadcastToTopic(
          WS_TOPICS.JOB(jobId),
          {
            type: 'job.progress',
            jobId,
            progress,
            currentNode: options.progressLabel ?? null,
            message: options.progressLabel ?? undefined,
          },
          { toUserIds: [ownerId] },
        );
        lastProgress = progress;
      }

      await this.sleep(POLL_INTERVAL_MS);
    }
    throw new Error(`Timed out waiting for ComfyUI prompt=${promptId} to finish.`);
  }

  private async submitAndWaitPrompt(params: {
    jobId: string;
    ownerId: string;
    comfyBaseUrl: string;
    graph: WorkflowGraph;
    firstRun: boolean;
    progressStart: number;
    progressEnd: number;
    progressLabel: string | null;
  }): Promise<PromptRunResult | null> {
    const clientId = `comfyremote-${params.jobId}-${randomUUID()}`;
    const result = await this.comfy.submitPrompt(params.comfyBaseUrl, {
      graph: params.graph as Record<string, unknown>,
      clientId,
    });
    if (!result.prompt_id) {
      throw new Error(`ComfyUI rejected: node_errors=${JSON.stringify(result.node_errors ?? {})}`);
    }

    const claimed = params.firstRun
      ? await this.jobs.markRunning(params.jobId, result.prompt_id)
      : await this.jobs.updateRunningPromptId(params.jobId, result.prompt_id);

    if (!claimed) {
      this.logger.log(
        `job=${params.jobId} no longer active after ComfyUI submission; worker will stop.`,
      );
      return null;
    }

    this.broadcastStatus(
      params.ownerId,
      params.jobId,
      JOB_STATUSES.RUNNING,
      result.prompt_id,
      null,
    );

    const outputs = await this.waitForCompletion(
      params.jobId,
      params.ownerId,
      result.prompt_id,
      params.comfyBaseUrl,
      {
        progressStart: params.progressStart,
        progressEnd: params.progressEnd,
        progressLabel: params.progressLabel,
      },
    );

    if (!(await this.jobs.canWorkerContinue(params.jobId))) {
      this.logger.log(
        `job=${params.jobId} completed in ComfyUI after cancellation; skipping output persistence.`,
      );
      return null;
    }

    return { promptId: result.prompt_id, outputs };
  }

  private extractImageOutputs(
    history: {
      outputs: Record<
        string,
        { images?: Array<{ filename: string; subfolder: string; type: string }> }
      >;
    },
  ): ExtractedOutput[] {
    const result: ExtractedOutput[] = [];
    for (const [nodeId, nodeOut] of Object.entries(history.outputs ?? {})) {
      for (const img of nodeOut.images ?? []) {
        result.push({
          filename: img.filename,
          subfolder: img.subfolder,
          type: img.type,
          mimeType: guessMimeFromFilename(img.filename),
          nodeId,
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
    out: ExtractedOutput,
    comfyBaseUrl: string,
    meta: { outputIndex: number; batchIndex: number },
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
        outputIndex: meta.outputIndex,
        batchIndex: meta.batchIndex,
        outputNodeId: out.nodeId,
      },
    });
    return asset;
  }

  private applyBatchCount(graph: WorkflowGraph, batchCount: number): void {
    const count = Math.max(1, Math.min(16, Math.floor(batchCount || 1)));
    for (const rawNode of Object.values(graph)) {
      if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) continue;
      const node = rawNode as { inputs?: Record<string, unknown> };
      if (!node.inputs || typeof node.inputs !== 'object') continue;
      if (typeof node.inputs.batch_size === 'number') {
        node.inputs.batch_size = count;
      }
    }
  }

  private workflowSupportsNativeBatch(graph: WorkflowGraph): boolean {
    for (const rawNode of Object.values(graph)) {
      if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) continue;
      const node = rawNode as { inputs?: Record<string, unknown> };
      if (!node.inputs || typeof node.inputs !== 'object') continue;
      if (typeof node.inputs.batch_size === 'number') return true;
    }
    return false;
  }

  private applySeedOffset(graph: WorkflowGraph, offset: number): void {
    if (offset <= 0) return;
    for (const rawNode of Object.values(graph)) {
      if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) continue;
      const node = rawNode as { inputs?: Record<string, unknown> };
      if (!node.inputs || typeof node.inputs !== 'object') continue;
      for (const key of ['seed', 'noise_seed']) {
        const value = node.inputs[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
          node.inputs[key] = value + offset;
        }
      }
    }
  }

  private cloneGraph(graph: WorkflowGraph): WorkflowGraph {
    return JSON.parse(JSON.stringify(graph)) as WorkflowGraph;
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

function normalizeParamBindings(bindings: ParamBindings): ParamBinding[] {
  return (Array.isArray(bindings) ? bindings : []).map((binding) => {
    if (binding && typeof binding === 'object' && 'kind' in binding) {
      return binding as ParamBinding;
    }
    const legacy = binding as {
      paramKey?: unknown;
      nodeId?: unknown;
      inputKey?: unknown;
    };
    return {
      kind: 'DIRECT',
      paramKey: String(legacy.paramKey ?? ''),
      nodeId: String(legacy.nodeId ?? ''),
      inputKey: String(legacy.inputKey ?? ''),
    };
  });
}

function isLoraStackItem(value: unknown): value is LoraStackItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.enabled === 'boolean' &&
    typeof item.loraName === 'string' &&
    typeof item.strengthModel === 'number' &&
    typeof item.strengthClip === 'number'
  );
}

function guessMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}
