import { z } from 'zod';

import { JOB_STATUSES, PLAN_TIERS } from '../constants';
import type { Me } from './auth';

// ---------- Admin: User management ----------

export const listUsersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().min(1).optional(),
    search: z.string().trim().min(1).max(120).optional(),
    role: z.enum(['USER', 'ADMIN']).optional(),
    planTier: z
      .enum([PLAN_TIERS.FREE, PLAN_TIERS.PRO_INTERNAL, PLAN_TIERS.PRO_ADVANCED])
      .optional(),
    isActive: z
      .preprocess((v) => {
        if (typeof v === 'boolean') return v;
        if (typeof v === 'string') {
          const n = v.toLowerCase().trim();
          if (['true', '1', 'yes', 'on'].includes(n)) return true;
          if (['false', '0', 'no', 'off'].includes(n)) return false;
        }
        return v;
      }, z.boolean())
      .optional(),
  })
  .strict();
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export interface ListUsersResponse {
  items: Me[];
  nextCursor: string | null;
}

export interface AdminUserUsage {
  userId: string;
  jobs: {
    total: number;
    queued: number;
    running: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    successRate: number;
  };
  workflows: {
    total: number;
    active: number;
    shared: number;
  };
  assets: {
    total: number;
    outputs: number;
    ready: number;
    totalBytes: number;
  };
  lastJobAt: string | null;
  generatedAt: string;
}

export const updateUserDtoSchema = z
  .object({
    displayName: z.string().trim().min(1).max(64).optional(),
    role: z.enum(['USER', 'ADMIN']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, {
    message: 'At least one field must be provided.',
  });
export type UpdateUserDto = z.infer<typeof updateUserDtoSchema>;

// ---------- Admin: Job management ----------

export const listAdminJobsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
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
  })
  .strict();
export type ListAdminJobsQuery = z.infer<typeof listAdminJobsQuerySchema>;

// ---------- Admin: Audit logs ----------

export const listAuditLogsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().min(1).optional(),
    action: z.string().trim().min(1).max(120).optional(),
    userId: z.string().min(1).optional(),
    targetType: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;

export interface AuditLogSummary {
  id: string;
  action: string;
  userId: string | null;
  targetType: string | null;
  targetId: string | null;
  requestId: string | null;
  ip: string | null;
  userAgent: string | null;
  payload: unknown;
  createdAt: string;
}

export interface ListAuditLogsResponse {
  items: AuditLogSummary[];
  nextCursor: string | null;
}

// ---------- Admin: System stats ----------

export interface AdminSystemStats {
  users: {
    total: number;
    active: number;
    disabled: number;
    admins: number;
  };
  jobs: {
    total: number;
    queued: number;
    running: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    successRate: number;
  };
  workflows: {
    total: number;
    active: number;
    shared: number;
  };
  assets: {
    total: number;
    ready: number;
    pending: number;
    failed: number;
    totalBytes: number;
  };
  queue: {
    waiting: number;
    active: number;
    delayed: number;
    completed: number;
    failed: number;
  };
  comfy: {
    status: 'up' | 'down';
    baseUrl: string;
    error: string | null;
  };
  release: {
    version: string | null;
    title: string | null;
    publishedAt: string | null;
  };
  ai: {
    provider: string | null;
    model: string | null;
    totalRequests: number;
    successRequests: number;
    failedRequests: number;
    successRate: number;
    totalTokens: number;
    promptTokens: number;
    completionTokens: number;
    workflowAnalysisRequests: number;
    promptAssistRequests: number;
    diagnoseRequests: number;
    lastUsedAt: string | null;
  };
  generatedAt: string;
}
