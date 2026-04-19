import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Job as PrismaJob } from '@prisma/client';

import {
  ERROR_CODES,
  JOB_STATUSES,
  ROLES,
  TERMINAL_JOB_STATUSES,
  WS_TOPICS,
  type CreateJobDto,
  type JobDetail,
  type JobStatus,
  type JobSummary,
  type ListJobsQuery,
  type ListJobsResponse,
  type Me,
  type ParamBindings,
  type ParamField,
  type ParamSchema,
} from '@comfyremote/shared';

import { AssetService } from '../assets/asset.service';
import { ComfyGateway } from '../comfy/comfy.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { WorkflowService } from '../workflows/workflow.service';
import { EventsGateway } from '../ws/events.gateway';

import { JobQueue } from './job.queue';

interface NormalizedParams {
  values: Record<string, string | number | boolean | null>;
  assetBindings: Array<{ paramKey: string; assetId: string }>;
}

@Injectable()
export class JobService {
  private readonly logger = new Logger(JobService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly workflows: WorkflowService,
    private readonly assets: AssetService,
    private readonly queue: JobQueue,
    private readonly comfy: ComfyGateway,
    private readonly ws: EventsGateway,
    private readonly settings: SettingsService,
  ) {}

  async create(userId: string, dto: CreateJobDto): Promise<JobDetail> {
    const template = await this.workflows.findForJobSubmission(dto.workflowTemplateId, userId);
    const schema = template.paramSchema as unknown as ParamSchema;
    const bindings = template.paramBindings as unknown as ParamBindings;

    const normalized = this.normalizeAndValidateParams(schema, dto.params);
    const assetIds = normalized.assetBindings.map((b) => b.assetId);
    await this.assets.assertReadyInputs(userId, assetIds);

    // Build inputs (JobInput rows)
    const inputs = normalized.assetBindings.map((b) => ({
      paramKey: b.paramKey,
      assetId: b.assetId,
    }));

    const created = await this.prisma.job.create({
      data: {
        userId,
        workflowTemplateId: template.id,
        workflowVersion: template.version,
        status: JOB_STATUSES.QUEUED,
        params: normalized.values as unknown as Prisma.InputJsonValue,
        note: dto.note ?? null,
        inputs: inputs.length > 0 ? { create: inputs } : undefined,
      },
      include: { inputs: true, outputs: true },
    });

    await this.queue.enqueue(created.id);

    return this.toDetail(created, { inputs, outputIds: [] });
  }

  /**
   * Delete a terminal job owned by the user. Cascade rules:
   *
   * - `JobInput` rows are removed by Prisma (`onDelete: Cascade` in
   *   the schema).
   * - `Asset` rows linked via `JobOutputs` (optional `asset.jobId`)
   *   have no cascade, so we disconnect them in the same transaction.
   *   The underlying image data stays in object storage and remains
   *   visible to the user via the future "my outputs" gallery; we're
   *   only severing the job reference here.
   *
   * Active jobs (QUEUED/RUNNING) are rejected with `JOB_NOT_DELETABLE`
   * to avoid racing with the worker — cancel them first.
   */
  async deleteOne(userId: string, jobId: string): Promise<void> {
    const existing = await this.prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, userId: true, status: true },
    });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Job not found.',
      });
    }
    if (!TERMINAL_JOB_STATUSES.includes(existing.status as JobStatus)) {
      throw new ConflictException({
        code: ERROR_CODES.JOB_NOT_DELETABLE,
        message: `Job is ${existing.status}; cancel it before deleting.`,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.asset.updateMany({
        where: { jobId },
        data: { jobId: null },
      });
      await tx.job.delete({ where: { id: jobId } });
    });
  }

  /**
   * Cancel many jobs by id, returning a per-id outcome. Each id is
   * processed independently so a single bad apple never fails the
   * whole batch — callers surface the skipped list to the user.
   */
  async bulkCancel(
    userId: string,
    ids: string[],
  ): Promise<{ succeeded: string[]; skipped: Array<{ id: string; reason: string }> }> {
    const succeeded: string[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
      try {
        await this.cancel(userId, id);
        succeeded.push(id);
      } catch (err) {
        skipped.push({ id, reason: this.readableSkipReason(err) });
      }
    }
    return { succeeded, skipped };
  }

  /**
   * Delete many terminal jobs by id, collecting skip reasons for any
   * that couldn't be touched (active, not owned, already gone …).
   */
  async bulkDelete(
    userId: string,
    ids: string[],
  ): Promise<{ succeeded: string[]; skipped: Array<{ id: string; reason: string }> }> {
    const succeeded: string[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
      try {
        await this.deleteOne(userId, id);
        succeeded.push(id);
      } catch (err) {
        skipped.push({ id, reason: this.readableSkipReason(err) });
      }
    }
    return { succeeded, skipped };
  }

  /**
   * "Clear my queue" — cancels every QUEUED or RUNNING job the user
   * currently owns. This is the one-tap button on the mobile Jobs
   * screen; it maps the user's intent ("make my workspace calm")
   * onto the existing per-job cancellation semantics so the same
   * race-safe guards apply to each one.
   */
  async clearQueue(
    userId: string,
  ): Promise<{ succeeded: string[]; skipped: Array<{ id: string; reason: string }> }> {
    const rows = await this.prisma.job.findMany({
      where: {
        userId,
        status: { in: [JOB_STATUSES.QUEUED, JOB_STATUSES.RUNNING] },
      },
      select: { id: true },
    });
    return this.bulkCancel(
      userId,
      rows.map((r) => r.id),
    );
  }

  private readableSkipReason(err: unknown): string {
    if (err instanceof NotFoundException) return 'not_found';
    if (err instanceof ConflictException) {
      const body = (err.getResponse() as { code?: string } | null) ?? {};
      return body.code ?? 'conflict';
    }
    if (err instanceof Error) return err.message;
    return 'unknown_error';
  }

  async list(user: Me, query: ListJobsQuery): Promise<ListJobsResponse> {
    const where: Prisma.JobWhereInput = {};
    // Regular users always see only their own jobs; admins can optionally see all.
    if (user.role !== ROLES.ADMIN || query.mineOnly !== false) where.userId = user.id;
    if (query.status) where.status = query.status;

    const rows = await this.prisma.job.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((r) => this.toSummary(r));
    const nextCursor =
      hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return { items, nextCursor };
  }

  async findForUser(userId: string, jobId: string): Promise<JobDetail> {
    const row = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { inputs: true, outputs: { select: { id: true } } },
    });
    if (!row || row.userId !== userId) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Job not found.',
      });
    }
    return this.toDetail(row, {
      inputs: row.inputs.map((i) => ({ paramKey: i.paramKey, assetId: i.assetId })),
      outputIds: row.outputs.map((o) => o.id),
    });
  }

  // ---------- Worker-facing mutations ----------

  async findRaw(jobId: string) {
    return this.prisma.job.findUnique({
      where: { id: jobId },
      include: { inputs: { include: { asset: true } }, workflowTemplate: true },
    });
  }

  /**
   * Worker-side state transitions. All three are **guarded** against
   * terminal states: if the job has already been marked SUCCEEDED,
   * FAILED, or CANCELLED (e.g. because the user cancelled while the
   * worker was still finalising), the write becomes a no-op and the
   * Boolean return tells the caller it no longer "owns" the job.
   *
   * This is the lynchpin of cancellation correctness — without it the
   * worker would clobber a `CANCELLED` row with `FAILED` on its way out.
   */
  async markRunning(jobId: string, comfyPromptId: string): Promise<boolean> {
    const res = await this.prisma.job.updateMany({
      where: { id: jobId, status: { notIn: [...TERMINAL_JOB_STATUSES] } },
      data: {
        status: JOB_STATUSES.RUNNING,
        comfyPromptId,
        startedAt: new Date(),
      },
    });
    return res.count > 0;
  }

  async updateProgress(
    jobId: string,
    progress: number,
    currentNode: string | null,
  ): Promise<void> {
    await this.prisma.job.updateMany({
      where: { id: jobId, status: { notIn: [...TERMINAL_JOB_STATUSES] } },
      data: { progress: Math.max(0, Math.min(1, progress)), currentNode },
    });
  }

  async markSucceeded(jobId: string, outputAssetIds: string[]): Promise<boolean> {
    const result = await this.prisma.$transaction(async (tx) => {
      // Attach outputs to the job regardless of cancellation state so the
      // images aren't orphaned in storage; the guarded status update below
      // is the only thing that won't fire if the job was cancelled.
      if (outputAssetIds.length > 0) {
        await tx.asset.updateMany({
          where: { id: { in: outputAssetIds } },
          data: { jobId },
        });
      }
      const upd = await tx.job.updateMany({
        where: { id: jobId, status: { notIn: [...TERMINAL_JOB_STATUSES] } },
        data: {
          status: JOB_STATUSES.SUCCEEDED,
          progress: 1,
          completedAt: new Date(),
        },
      });
      return upd.count > 0;
    });
    return result;
  }

  async markFailed(jobId: string, error: string): Promise<boolean> {
    const res = await this.prisma.job.updateMany({
      where: { id: jobId, status: { notIn: [...TERMINAL_JOB_STATUSES] } },
      data: {
        status: JOB_STATUSES.FAILED,
        error,
        completedAt: new Date(),
      },
    });
    return res.count > 0;
  }

  // ---------- Cancel ----------

  /**
   * Cancel a non-terminal job.
   *
   * - `QUEUED` → remove the BullMQ job before any worker can claim it.
   * - `RUNNING` → ask ComfyUI to interrupt; the worker will observe the
   *   cancellation on its next tick and stop persisting outputs.
   *
   * The DB state transition uses a guarded `updateMany(where status in
   * (QUEUED, RUNNING))` so it cannot clobber a terminal status written by
   * the worker in a race.
   */
  async cancel(userId: string, jobId: string): Promise<JobDetail> {
    const existing = await this.prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, userId: true, status: true, comfyPromptId: true },
    });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Job not found.',
      });
    }
    const status = existing.status as JobStatus;
    if (TERMINAL_JOB_STATUSES.includes(status)) {
      throw new ConflictException({
        code: ERROR_CODES.JOB_NOT_CANCELLABLE,
        message: `Job is already ${status}.`,
      });
    }

    if (status === JOB_STATUSES.QUEUED) {
      await this.queue.removeJob(jobId);
    } else if (status === JOB_STATUSES.RUNNING) {
      // Best-effort: even if ComfyUI is unreachable we still mark the row
      // CANCELLED so the UI is correct; the worker will raise on its next
      // poll and a FAILED write will be blocked by the guarded updateMany.
      const comfyBaseUrl = await this.settings.resolveBaseUrlForUser(userId);
      await this.comfy.interruptRunning(comfyBaseUrl);
    }

    const now = new Date();
    const guarded = await this.prisma.job.updateMany({
      where: {
        id: jobId,
        status: { in: [JOB_STATUSES.QUEUED, JOB_STATUSES.RUNNING] },
      },
      data: {
        status: JOB_STATUSES.CANCELLED,
        completedAt: now,
      },
    });
    if (guarded.count === 0) {
      // Worker won the race and transitioned to a terminal state first.
      throw new ConflictException({
        code: ERROR_CODES.JOB_NOT_CANCELLABLE,
        message: 'Job already completed before cancellation took effect.',
      });
    }

    this.ws.broadcastToTopic(
      WS_TOPICS.JOB(jobId),
      {
        type: 'job.status',
        jobId,
        status: JOB_STATUSES.CANCELLED,
        comfyPromptId: existing.comfyPromptId,
        startedAt: null,
        completedAt: now.toISOString(),
        error: null,
      },
      { toUserIds: [userId] },
    );

    return this.findForUser(userId, jobId);
  }

  // ---------- helpers ----------

  private normalizeAndValidateParams(
    schema: ParamSchema,
    raw: Record<string, unknown>,
  ): NormalizedParams {
    const values: NormalizedParams['values'] = {};
    const assetBindings: NormalizedParams['assetBindings'] = [];

    for (const field of schema) {
      const v = raw[field.key];
      if (v === undefined || v === null || v === '') {
        if (field.required) {
          throw new BadRequestException({
            code: ERROR_CODES.JOB_INVALID_PARAMS,
            message: `Missing required param "${field.key}".`,
          });
        }
        if (field.default !== undefined) {
          values[field.key] = field.default as string | number | boolean;
        } else if (field.type !== 'asset') {
          values[field.key] = null;
        }
        continue;
      }
      const parsed = this.parseFieldValue(field, v);
      if (field.type === 'asset') {
        assetBindings.push({ paramKey: field.key, assetId: parsed as string });
      } else {
        values[field.key] = parsed as string | number | boolean;
      }
    }
    return { values, assetBindings };
  }

  private parseFieldValue(
    field: ParamField,
    raw: unknown,
  ): string | number | boolean {
    switch (field.type) {
      case 'string': {
        if (typeof raw !== 'string') {
          throw this.invalid(field.key, 'must be a string');
        }
        return raw;
      }
      case 'number': {
        const n = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(n)) throw this.invalid(field.key, 'must be a number');
        if (field.min !== undefined && n < field.min) throw this.invalid(field.key, `must be >= ${field.min}`);
        if (field.max !== undefined && n > field.max) throw this.invalid(field.key, `must be <= ${field.max}`);
        return n;
      }
      case 'boolean': {
        if (typeof raw === 'boolean') return raw;
        if (raw === 'true') return true;
        if (raw === 'false') return false;
        throw this.invalid(field.key, 'must be a boolean');
      }
      case 'enum': {
        if (typeof raw !== 'string') throw this.invalid(field.key, 'must be a string from options');
        if (!field.options?.includes(raw)) throw this.invalid(field.key, `must be one of ${field.options?.join('|')}`);
        return raw;
      }
      case 'asset': {
        if (typeof raw !== 'string') throw this.invalid(field.key, 'must be an asset id string');
        return raw;
      }
    }
  }

  private invalid(key: string, why: string): BadRequestException {
    return new BadRequestException({
      code: ERROR_CODES.JOB_INVALID_PARAMS,
      message: `Param "${key}" ${why}.`,
    });
  }

  private toSummary(row: PrismaJob): JobSummary {
    return {
      id: row.id,
      userId: row.userId,
      workflowTemplateId: row.workflowTemplateId,
      workflowVersion: row.workflowVersion,
      status: row.status as JobStatus,
      progress: row.progress,
      currentNode: row.currentNode,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      startedAt: row.startedAt ? row.startedAt.toISOString() : null,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    };
  }

  private toDetail(
    row: PrismaJob,
    extras: {
      inputs: Array<{ paramKey: string; assetId: string }>;
      outputIds: string[];
    },
  ): JobDetail {
    return {
      ...this.toSummary(row),
      params: (row.params as unknown) as Record<string, unknown>,
      note: row.note,
      comfyPromptId: row.comfyPromptId,
      inputAssetIds: extras.inputs.map((i) => i.assetId),
      outputAssetIds: extras.outputIds,
    };
  }

  isTerminal(status: JobStatus): boolean {
    return TERMINAL_JOB_STATUSES.includes(status);
  }
}
