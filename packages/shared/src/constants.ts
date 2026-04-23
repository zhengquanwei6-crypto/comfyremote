/**
 * Shared constants - single source of truth across API, worker, web, and mobile.
 */

// ---------- Roles ----------
export const ROLES = {
  USER: 'USER',
  ADMIN: 'ADMIN',
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

// ---------- Plan tiers ----------
export const PLAN_TIERS = {
  FREE: 'FREE',
  PRO_INTERNAL: 'PRO_INTERNAL',
  PRO_ADVANCED: 'PRO_ADVANCED',
} as const;
export type PlanTier = (typeof PLAN_TIERS)[keyof typeof PLAN_TIERS];

export const PLAN_TIER_LABELS: Record<PlanTier, string> = {
  [PLAN_TIERS.FREE]: '免费',
  [PLAN_TIERS.PRO_INTERNAL]: '标准订阅',
  [PLAN_TIERS.PRO_ADVANCED]: '高级订阅',
};

export function isPaidPlanTier(planTier: PlanTier): boolean {
  return planTier !== PLAN_TIERS.FREE;
}

export function isAdvancedPlanTier(planTier: PlanTier): boolean {
  return planTier === PLAN_TIERS.PRO_ADVANCED;
}

// ---------- AI models / quotas ----------
export const AI_MODEL_IDS = {
  GEMINI_3_1_FLASH_LITE: 'gemini-3.1-flash-lite-preview',
  GEMINI_3_FLASH: 'gemini-3-flash-preview',
  GEMINI_3_1_PRO: 'gemini-3.1-pro-preview',
  SILICONFLOW_GLM_4_5_AIR: 'zai-org/GLM-4.5-Air',
  SILICONFLOW_GLM_5_1: 'zai-org/GLM-5.1',
  SILICONFLOW_DEEPSEEK_V3_1: 'deepseek-ai/DeepSeek-V3.1',
  SILICONFLOW_DEEPSEEK_V3_2: 'deepseek-ai/DeepSeek-V3.2',
  SILICONFLOW_QWEN3_32B: 'Qwen/Qwen3-32B',
  SILICONFLOW_MINIMAX_M2_5: 'MiniMaxAI/MiniMax-M2.5',
} as const;
export type AiModelId = (typeof AI_MODEL_IDS)[keyof typeof AI_MODEL_IDS];

export const AI_MODEL_OPTIONS = [
  {
    id: AI_MODEL_IDS.GEMINI_3_1_FLASH_LITE,
    label: 'Gemini 3.1 Flash-Lite',
    provider: 'GEMINI',
    tier: PLAN_TIERS.PRO_INTERNAL,
    description: 'Gemini 3.1 轻量预览模型，适合提示词优化、轻量分析和低成本高频调用。',
  },
  {
    id: AI_MODEL_IDS.GEMINI_3_FLASH,
    label: 'Gemini 3 Flash',
    provider: 'GEMINI',
    tier: PLAN_TIERS.PRO_INTERNAL,
    description: 'Gemini 3 通用预览模型，速度和质量更平衡，适合大多数日常 AI 增强场景。',
  },
  {
    id: AI_MODEL_IDS.GEMINI_3_1_PRO,
    label: 'Gemini 3.1 Pro',
    provider: 'GEMINI',
    tier: PLAN_TIERS.PRO_ADVANCED,
    description: 'Gemini 3.1 高阶预览模型，适合复杂分析、深度诊断和管理员排障。',
  },
  {
    id: AI_MODEL_IDS.SILICONFLOW_GLM_4_5_AIR,
    label: 'GLM 4.5 Air',
    provider: 'SILICONFLOW',
    tier: PLAN_TIERS.PRO_INTERNAL,
    description: '硅基流动上的轻量通用模型，适合低成本文本改写、分类和工作流说明生成。',
  },
  {
    id: AI_MODEL_IDS.SILICONFLOW_DEEPSEEK_V3_1,
    label: 'DeepSeek V3.1',
    provider: 'SILICONFLOW',
    tier: PLAN_TIERS.PRO_INTERNAL,
    description: '硅基流动上的均衡模型，适合工作流分析、错误解释和中等复杂度推理。',
  },
  {
    id: AI_MODEL_IDS.SILICONFLOW_GLM_5_1,
    label: 'GLM 5.1',
    provider: 'SILICONFLOW',
    tier: PLAN_TIERS.PRO_ADVANCED,
    description: '硅基流动上的高阶 GLM 模型，适合更复杂的中文推理、总结和管理侧分析。',
  },
  {
    id: AI_MODEL_IDS.SILICONFLOW_DEEPSEEK_V3_2,
    label: 'DeepSeek V3.2',
    provider: 'SILICONFLOW',
    tier: PLAN_TIERS.PRO_ADVANCED,
    description: '硅基流动上的高阶 DeepSeek 模型，适合复杂工作流诊断、结构化分析和更深层推理。',
  },
  {
    id: AI_MODEL_IDS.SILICONFLOW_QWEN3_32B,
    label: 'Qwen3 32B',
    provider: 'SILICONFLOW',
    tier: PLAN_TIERS.PRO_INTERNAL,
    description: '硅基流动上的通用大模型，适合中文理解、提示词整理和结构化输出。',
  },
  {
    id: AI_MODEL_IDS.SILICONFLOW_MINIMAX_M2_5,
    label: 'MiniMax M2.5',
    provider: 'SILICONFLOW',
    tier: PLAN_TIERS.PRO_ADVANCED,
    description: '硅基流动上的高阶模型，适合复杂总结、深度诊断和管理员专用任务。',
  },
] as const;

export const PLAN_AI_LIMITS = {
  [PLAN_TIERS.FREE]: {
    dailyRequests: 0,
    dailyTokens: 0,
    defaultModelId: null,
    allowedModelIds: [],
  },
  [PLAN_TIERS.PRO_INTERNAL]: {
    dailyRequests: 80,
    dailyTokens: 120_000,
    defaultModelId: AI_MODEL_IDS.GEMINI_3_1_FLASH_LITE,
    allowedModelIds: [
      AI_MODEL_IDS.GEMINI_3_1_FLASH_LITE,
      AI_MODEL_IDS.GEMINI_3_FLASH,
      AI_MODEL_IDS.SILICONFLOW_GLM_4_5_AIR,
      AI_MODEL_IDS.SILICONFLOW_DEEPSEEK_V3_1,
      AI_MODEL_IDS.SILICONFLOW_QWEN3_32B,
    ],
  },
  [PLAN_TIERS.PRO_ADVANCED]: {
    dailyRequests: 220,
    dailyTokens: 400_000,
    defaultModelId: AI_MODEL_IDS.SILICONFLOW_DEEPSEEK_V3_2,
    allowedModelIds: [
      AI_MODEL_IDS.GEMINI_3_1_FLASH_LITE,
      AI_MODEL_IDS.GEMINI_3_FLASH,
      AI_MODEL_IDS.GEMINI_3_1_PRO,
      AI_MODEL_IDS.SILICONFLOW_GLM_4_5_AIR,
      AI_MODEL_IDS.SILICONFLOW_DEEPSEEK_V3_1,
      AI_MODEL_IDS.SILICONFLOW_GLM_5_1,
      AI_MODEL_IDS.SILICONFLOW_DEEPSEEK_V3_2,
      AI_MODEL_IDS.SILICONFLOW_QWEN3_32B,
      AI_MODEL_IDS.SILICONFLOW_MINIMAX_M2_5,
    ],
  },
} as const;

// ---------- Custom node submission statuses ----------
export const CUSTOM_NODE_SUBMISSION_STATUSES = {
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PUBLISHED: 'PUBLISHED',
  DISABLED: 'DISABLED',
  ROLLED_BACK: 'ROLLED_BACK',
} as const;

// ---------- Announcements ----------
export const ANNOUNCEMENT_TYPES = {
  INFO: 'INFO',
  IMPORTANT: 'IMPORTANT',
  WARNING: 'WARNING',
  UPDATE: 'UPDATE',
} as const;
export type AnnouncementType =
  (typeof ANNOUNCEMENT_TYPES)[keyof typeof ANNOUNCEMENT_TYPES];

// ---------- Inbox messages ----------
export const INBOX_MESSAGE_TYPES = {
  SYSTEM: 'SYSTEM',
  CUSTOM_NODE_REVIEW: 'CUSTOM_NODE_REVIEW',
  CUSTOM_NODE_PUBLISHED: 'CUSTOM_NODE_PUBLISHED',
  CUSTOM_NODE_DISABLED: 'CUSTOM_NODE_DISABLED',
  RELEASE_UPDATE: 'RELEASE_UPDATE',
  BILLING: 'BILLING',
  MAINTENANCE: 'MAINTENANCE',
  ADMIN: 'ADMIN',
} as const;
export type InboxMessageType =
  (typeof INBOX_MESSAGE_TYPES)[keyof typeof INBOX_MESSAGE_TYPES];

// ---------- Billing ----------
export const BILLING_ORDER_STATUSES = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
  REFUNDED: 'REFUNDED',
  EXPIRED: 'EXPIRED',
} as const;
export type BillingOrderStatus =
  (typeof BILLING_ORDER_STATUSES)[keyof typeof BILLING_ORDER_STATUSES];

export const BILLING_ORDER_SOURCES = {
  ADMIN_MANUAL: 'ADMIN_MANUAL',
  INTERNAL_TEST: 'INTERNAL_TEST',
  USER_RECHARGE: 'USER_RECHARGE',
} as const;
export type BillingOrderSource =
  (typeof BILLING_ORDER_SOURCES)[keyof typeof BILLING_ORDER_SOURCES];

export const PLAN_GRANT_STATUSES = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;
export type PlanGrantStatus =
  (typeof PLAN_GRANT_STATUSES)[keyof typeof PLAN_GRANT_STATUSES];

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

// ---------- Platforms ----------
export const PLATFORMS = {
  ANDROID: 'ANDROID',
  WEB: 'WEB',
  IOS: 'IOS',
  DESKTOP: 'DESKTOP',
} as const;
export type Platform = (typeof PLATFORMS)[keyof typeof PLATFORMS];

// ---------- Release statuses ----------
export const RELEASE_STATUSES = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[keyof typeof RELEASE_STATUSES];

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

  // release
  RELEASE_VERSION_EXISTS: 'RELEASE_VERSION_EXISTS',
  RELEASE_NOT_DRAFT: 'RELEASE_NOT_DRAFT',
  SHARE_TOKEN_EXPIRED: 'SHARE_TOKEN_EXPIRED',
  SHARE_TOKEN_EXHAUSTED: 'SHARE_TOKEN_EXHAUSTED',

  // comfy
  COMFY_UNREACHABLE: 'COMFY_UNREACHABLE',
  COMFY_REJECTED: 'COMFY_REJECTED',

  // billing / entitlement
  PLAN_REQUIRED: 'PLAN_REQUIRED',

  // custom nodes
  CUSTOM_NODE_REVIEW_INVALID_STATE: 'CUSTOM_NODE_REVIEW_INVALID_STATE',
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
