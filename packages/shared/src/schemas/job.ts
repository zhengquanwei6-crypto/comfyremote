import { z } from 'zod';

import { JOB_STATUSES, type JobStatus } from '../constants';

// ---------- DTOs ----------

/**
 * Job submission. The `params` record is validated against the
 * target WorkflowTemplate.paramSchema at the service layer (not here),
 * since zod cannot know the schema at DTO parse time.
 */
export const createJobDtoSchema = z
  .object({
    workflowTemplateId: z.string().min(1),
    params: z.record(
      z.string().min(1),
      z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.null(),
        z.array(z.union([z.string(), z.number(), z.boolean()])),
      ]),
    ),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type CreateJobDto = z.infer<typeof createJobDtoSchema>;

const stringToBoolean = z.preprocess((v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const n = v.toLowerCase().trim();
    if (['true', '1', 'yes', 'on'].includes(n)) return true;
    if (['false', '0', 'no', 'off'].includes(n)) return false;
  }
  return v;
}, z.boolean());

export const listJobsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).optional(),
    status: z
      .enum([
        JOB_STATUSES.QUEUED,
        JOB_STATUSES.RUNNING,
        JOB_STATUSES.SUCCEEDED,
        JOB_STATUSES.FAILED,
        JOB_STATUSES.CANCELLED,
      ])
      .optional(),
    mineOnly: stringToBoolean.optional().default(true),
  })
  .strict();
export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

/**
 * Request shape for the three bulk job actions (cancel / delete /
 * clear-queue). `ids` caps out at 100 to keep any single request cheap
 * to process; the client should paginate if a user somehow has more.
 */
export const bulkJobActionDtoSchema = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(100),
  })
  .strict();
export type BulkJobActionDto = z.infer<typeof bulkJobActionDtoSchema>;

// ---------- Response types ----------

export interface JobSummary {
  id: string;
  userId: string;
  workflowTemplateId: string;
  workflowVersion: number;
  status: JobStatus;
  progress: number;
  currentNode: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface JobDetail extends JobSummary {
  params: Record<string, unknown>;
  note: string | null;
  comfyPromptId: string | null;
  inputAssetIds: string[];
  outputAssetIds: string[];
}

export interface ListJobsResponse {
  items: JobSummary[];
  nextCursor: string | null;
}

/**
 * Outcome of a bulk action. `succeeded` lists job ids the operation
 * actually mutated; `skipped` explains every id it could not touch
 * (for example `not_found`, `not_terminal`, `already_cancelled`, …).
 * Clients can surface the counts directly and/or render the skipped
 * reasons when the user wants to understand partial failures.
 */
export interface BulkJobActionResult {
  succeeded: string[];
  skipped: Array<{ id: string; reason: string }>;
}
