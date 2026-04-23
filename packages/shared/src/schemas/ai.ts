import { z } from 'zod';

import {
  AI_MODEL_OPTIONS,
  PLAN_AI_LIMITS,
  PLAN_TIERS,
  type AiModelId,
  type PlanTier,
} from '../constants';

const aiModelIdValues = AI_MODEL_OPTIONS.map((model) => model.id) as [
  AiModelId,
  ...AiModelId[],
];
export const aiModelIdSchema = z.enum(aiModelIdValues);

export const promptAssistDtoSchema = z
  .object({
    text: z.string().trim().min(1).max(4000),
    mode: z.enum(['optimize_positive', 'generate_negative', 'style_rewrite']),
    style: z.string().trim().max(120).optional(),
    modelId: aiModelIdSchema.optional(),
  })
  .strict();
export type PromptAssistDto = z.infer<typeof promptAssistDtoSchema>;

export interface PromptAssistResponse {
  available: boolean;
  text: string;
  reason?: string;
  quota?: AiQuotaStatus;
  modelId?: AiModelId;
}

export const diagnoseJobErrorDtoSchema = z
  .object({
    error: z.string().trim().min(1).max(8000),
    nodeId: z.string().trim().max(120).optional(),
    nodeType: z.string().trim().max(120).optional(),
    modelId: aiModelIdSchema.optional(),
  })
  .strict();
export type DiagnoseJobErrorDto = z.infer<typeof diagnoseJobErrorDtoSchema>;

export interface DiagnoseJobErrorResponse {
  available: boolean;
  summary: string;
  suggestions: string[];
  reason?: string;
  quota?: AiQuotaStatus;
  modelId?: AiModelId;
}

export interface AiModelOption {
  id: AiModelId;
  label: string;
  provider: string;
  tier: PlanTier | 'ADMIN';
  description: string;
}

export interface AiQuotaStatus {
  planTier: PlanTier;
  isPaidActive: boolean;
  dailyRequestsLimit: number;
  dailyRequestsUsed: number;
  dailyRequestsRemaining: number;
  dailyTokensLimit: number;
  dailyTokensUsed: number;
  dailyTokensRemaining: number;
  resetsAt: string;
  allowedModelIds: AiModelId[];
  defaultModelId: AiModelId | null;
}

export interface AiEntitlementResponse {
  available: boolean;
  reason?: string;
  quota: AiQuotaStatus;
  models: AiModelOption[];
  selectedModelId: AiModelId | null;
}

export const updateAiSettingsDtoSchema = z
  .object({
    defaultModelId: aiModelIdSchema,
  })
  .strict();
export type UpdateAiSettingsDto = z.infer<typeof updateAiSettingsDtoSchema>;

export const DEFAULT_AI_QUOTA: AiQuotaStatus = {
  planTier: PLAN_TIERS.FREE,
  isPaidActive: false,
  dailyRequestsLimit: PLAN_AI_LIMITS.FREE.dailyRequests,
  dailyRequestsUsed: 0,
  dailyRequestsRemaining: 0,
  dailyTokensLimit: PLAN_AI_LIMITS.FREE.dailyTokens,
  dailyTokensUsed: 0,
  dailyTokensRemaining: 0,
  resetsAt: new Date(0).toISOString(),
  allowedModelIds: [],
  defaultModelId: null,
};
