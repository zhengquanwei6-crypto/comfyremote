/**
 * Shared constants — single source of truth across API, Worker, Web.
 */

// ---------- Roles ----------
export const ROLES = {
  USER: 'USER',
  ADMIN: 'ADMIN',
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

// ---------- Job statuses ----------
export const JOB_STATUSES = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;
export type JobStatus = (typeof JOB_STATUSES)[keyof typeof JOB_STATUSES];

export const TERMINAL_JOB_STATUSES: readonly JobStatus[] = [
  JOB_STATUSES.SUCCEEDED,
  JOB_STATUSES.FAILED,
  JOB_STATUSES.CANCELLED,
];

// ---------- Asset types (matches Prisma AssetType enum) ----------
export const ASSET_TYPES = {
  INPUT: 'INPUT',
  MASK: 'MASK',
  OUTPUT: 'OUTPUT',
  THUMBNAIL: 'THUMBNAIL',
} as const;
export type AssetType = (typeof ASSET_TYPES)[keyof typeof ASSET_TYPES];

// ---------- Asset statuses ----------
export const ASSET_STATUSES = {
  PENDING: 'PENDING',
  READY: 'READY',
  FAILED: 'FAILED',
} as const;
export type AssetStatus = (typeof ASSET_STATUSES)[keyof typeof ASSET_STATUSES];

// ---------- Error codes (API + Web alignment) ----------
export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',

  // auth
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  EMAIL_IN_USE: 'EMAIL_IN_USE',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  TOKEN_INVALID: 'TOKEN_INVALID',

  // asset
  ASSET_NOT_READY: 'ASSET_NOT_READY',
  ASSET_UPLOAD_FAILED: 'ASSET_UPLOAD_FAILED',

  // job
  JOB_INVALID_PARAMS: 'JOB_INVALID_PARAMS',
  JOB_NOT_CANCELLABLE: 'JOB_NOT_CANCELLABLE',
  JOB_NOT_DELETABLE: 'JOB_NOT_DELETABLE',

  // workflow upload / analysis
  WORKFLOW_INVALID_GRAPH: 'WORKFLOW_INVALID_GRAPH',
  WORKFLOW_NO_EDITABLE_PARAMS: 'WORKFLOW_NO_EDITABLE_PARAMS',

  // comfy
  COMFY_UNREACHABLE: 'COMFY_UNREACHABLE',
  COMFY_REJECTED: 'COMFY_REJECTED',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

// ---------- Pagination defaults ----------
export const PAGINATION = {
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
} as const;

// ---------- WebSocket event topics ----------
export const WS_TOPICS = {
  /** Subscribe to this topic to receive progress/status/output events for a specific job. */
  JOB: (jobId: string) => `job:${jobId}`,
} as const;

// ---------- Request headers ----------
export const REQUEST_ID_HEADER = 'x-request-id';
