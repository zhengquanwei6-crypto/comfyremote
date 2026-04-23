import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';

import {
  AI_MODEL_IDS,
  AI_MODEL_OPTIONS,
  ERROR_CODES,
  PLAN_AI_LIMITS,
  PLAN_TIERS,
  ROLES,
  type AiEntitlementResponse,
  type AiModelId,
  type AiQuotaStatus,
  type AiModelOption,
  type Me,
} from '@comfyremote/shared';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';

type LlmProvider = 'SILICONFLOW' | 'GEMINI';

type LlmUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
};

type SiliconFlowResponse = {
  choices?: Array<{
    message?: {
      content?:
        | string
        | Array<{
            type?: string;
            text?: string;
          }>;
    };
  }>;
  usage?: LlmUsage;
};

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
};

const AI_SETTINGS_KEY = 'ai';
const FALLBACK_MODEL_ID = AI_MODEL_IDS.GEMINI_3_1_FLASH_LITE;

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly enabled: boolean;
  private readonly provider: LlmProvider;
  private readonly timeoutMs: number;

  private readonly siliconFlow = {
    apiKey: undefined as string | undefined,
    baseUrl: '',
    model: '',
  };

  private readonly gemini = {
    apiKey: undefined as string | undefined,
    baseUrl: '',
    model: '',
  };

  constructor(
    config: ConfigService<AppEnv, true>,
    private readonly prisma: PrismaService,
  ) {
    this.enabled = config.get('LLM_ENABLED', { infer: true });
    this.provider = config.get('LLM_PROVIDER', { infer: true });
    this.timeoutMs = config.get('LLM_TIMEOUT_MS', { infer: true });

    this.siliconFlow.apiKey = config.get('SILICONFLOW_API_KEY', { infer: true });
    this.siliconFlow.baseUrl = config
      .get('SILICONFLOW_BASE_URL', { infer: true })
      .replace(/\/+$/, '');
    this.siliconFlow.model = config.get('SILICONFLOW_MODEL', { infer: true });

    this.gemini.apiKey = config.get('GEMINI_API_KEY', { infer: true });
    this.gemini.baseUrl = config.get('GEMINI_BASE_URL', { infer: true }).replace(/\/+$/, '');
    this.gemini.model = config.get('GEMINI_MODEL', { infer: true });
  }

  isAvailable(): boolean {
    return this.enabled && (Boolean(this.gemini.apiKey) || Boolean(this.siliconFlow.apiKey));
  }

  unavailableReason(modelId?: AiModelId): string | null {
    if (!this.enabled) return 'LLM_DISABLED';
    if (modelId) {
      const model = getModelOption(modelId);
      if (!model) return 'LLM_MODEL_UNSUPPORTED';
      if (!this.getApiKey(model.provider as LlmProvider)) return 'LLM_API_KEY_MISSING';
      return null;
    }
    if (!this.gemini.apiKey && !this.siliconFlow.apiKey) return 'LLM_API_KEY_MISSING';
    return null;
  }

  getModelName(modelId?: AiModelId): string {
    if (modelId) return modelId;
    return this.provider === 'GEMINI' ? this.gemini.model : this.siliconFlow.model;
  }

  getProvider(): LlmProvider {
    return this.provider;
  }

  async completeJson(params: {
    system: string;
    user: string;
    feature?: string;
    userId?: string;
    modelId?: AiModelId;
  }): Promise<unknown> {
    const reason = this.unavailableReason();
    if (reason) throw new Error(reason);

    const feature = params.feature ?? 'unknown';
    const timeoutMs = this.getTimeoutMs(feature);
    const maxAttempts = this.getMaxAttempts(feature);
    const started = Date.now();
    const modelId = this.resolveModelId(params.modelId);
    const model = getModelOption(modelId);

    if (!model) {
      throw new Error('LLM_MODEL_UNSUPPORTED');
    }

    let lastError: Error | null = null;
    let lastUsage: LlmUsage | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const result =
          model.provider === 'GEMINI'
            ? await this.completeWithGemini({ ...params, modelId }, controller.signal)
            : await this.completeWithSiliconFlow({ ...params, modelId }, controller.signal);

        lastUsage = result.usage;
        const parsed = parseJsonResponse(result.content);
        const latencyMs = Date.now() - started;
        this.logger.log(
          `llm provider=${this.provider} feature=${feature} completed in ${latencyMs}ms (attempt ${attempt}/${maxAttempts})`,
        );
        void this.recordUsage({
          userId: params.userId,
          feature,
          success: true,
          latencyMs,
          modelId,
          promptTokens: lastUsage?.prompt_tokens,
          completionTokens: lastUsage?.completion_tokens,
          totalTokens: lastUsage?.total_tokens,
        });
        return parsed;
      } catch (err) {
        lastError = normalizeLlmError(err);
        if (attempt < maxAttempts && shouldRetry(lastError)) {
          this.logger.warn(
            `llm provider=${this.provider} attempt ${attempt}/${maxAttempts} failed for ${feature}: ${lastError.message}; retrying`,
          );
          await delay(getRetryDelayMs(feature, attempt, lastError));
          continue;
        }
        break;
      } finally {
        clearTimeout(timer);
      }
    }

    const error = lastError ?? new Error('LLM_UNAVAILABLE');
    void this.recordUsage({
      userId: params.userId,
      feature,
      success: false,
      latencyMs: Date.now() - started,
      error: error.message,
      modelId,
      promptTokens: lastUsage?.prompt_tokens,
      completionTokens: lastUsage?.completion_tokens,
      totalTokens: lastUsage?.total_tokens,
    });
    throw error;
  }

  private async completeWithSiliconFlow(
    params: { system: string; user: string; feature?: string; modelId?: AiModelId },
    signal: AbortSignal,
  ): Promise<{ content: string; usage?: LlmUsage }> {
    const model = params.modelId ?? (this.siliconFlow.model as AiModelId);
    const res = await fetch(`${this.siliconFlow.baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${this.siliconFlow.apiKey ?? ''}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: params.system },
          { role: 'user', content: params.user },
        ],
        temperature: 0.2,
        max_tokens: this.getMaxTokens(params.feature ?? 'unknown'),
        response_format: { type: 'json_object' },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM_HTTP_${res.status}: ${text.slice(0, 240)}`);
    }

    const json = (await res.json()) as SiliconFlowResponse;
    const content = extractOpenAiLikeMessageContent(json.choices?.[0]?.message?.content);
    if (!content) throw new Error('LLM_EMPTY_RESPONSE');

    return {
      content,
      usage: json.usage,
    };
  }

  private async completeWithGemini(
    params: { system: string; user: string; feature?: string; modelId?: AiModelId },
    signal: AbortSignal,
  ): Promise<{ content: string; usage?: LlmUsage }> {
    const model = params.modelId ?? this.gemini.model;
    const endpoint = `${this.gemini.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      signal,
      headers: {
        'x-goog-api-key': this.gemini.apiKey ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.system }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: params.user }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: this.getMaxTokens(params.feature ?? 'unknown'),
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM_HTTP_${res.status}: ${text.slice(0, 240)}`);
    }

    const json = (await res.json()) as GeminiResponse;
    const content = json.candidates
      ?.flatMap((candidate) => candidate.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('\n')
      .trim();

    if (!content) throw new Error('LLM_EMPTY_RESPONSE');

    return {
      content,
      usage: {
        prompt_tokens: json.usageMetadata?.promptTokenCount,
        completion_tokens: json.usageMetadata?.candidatesTokenCount,
        total_tokens: json.usageMetadata?.totalTokenCount,
      },
    };
  }

  private getApiKey(provider?: LlmProvider): string | undefined {
    const targetProvider = provider ?? this.provider;
    return targetProvider === 'GEMINI' ? this.gemini.apiKey : this.siliconFlow.apiKey;
  }

  async getAiEntitlement(user: Me): Promise<AiEntitlementResponse> {
    const quota = await this.getQuotaStatus(user);
    const selectedModelId = await this.getConfiguredDefaultModel(user);
    const available = this.isPaidActive(user) && quota.dailyRequestsRemaining > 0 && quota.dailyTokensRemaining > 0;
    const reason = !this.isPaidActive(user)
      ? ERROR_CODES.PLAN_REQUIRED
      : quota.dailyRequestsRemaining <= 0
        ? 'AI_DAILY_REQUEST_LIMIT_REACHED'
        : quota.dailyTokensRemaining <= 0
          ? 'AI_DAILY_TOKEN_LIMIT_REACHED'
          : this.unavailableReason() ?? undefined;

    return {
      available: available && !this.unavailableReason(),
      reason: available ? this.unavailableReason() ?? undefined : reason,
      quota,
      models: this.getVisibleModels(user),
      selectedModelId,
    };
  }

  async requireAiAccess(
    user: Me,
    options: { feature: string; modelId?: AiModelId } = { feature: 'unknown' },
  ): Promise<{ modelId: AiModelId; quota: AiQuotaStatus }> {
    if (!this.isPaidActive(user)) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_REQUIRED,
        message: 'This AI feature requires an active paid internal testing plan.',
      });
    }
    const unavailable = this.unavailableReason();
    if (unavailable) {
      throw new ForbiddenException({
        code: unavailable,
        message: unavailable,
      });
    }

    const quota = await this.getQuotaStatus(user);
    if (quota.dailyRequestsRemaining <= 0) {
      throw new ForbiddenException({
        code: 'AI_DAILY_REQUEST_LIMIT_REACHED',
        message: 'Daily AI request limit reached.',
      });
    }
    if (quota.dailyTokensRemaining <= 0) {
      throw new ForbiddenException({
        code: 'AI_DAILY_TOKEN_LIMIT_REACHED',
        message: 'Daily AI token limit reached.',
      });
    }

    const modelId = await this.resolveAllowedModel(user, options.modelId);
    return { modelId, quota };
  }

  async updateDefaultModel(modelId: AiModelId, adminId: string): Promise<AiEntitlementResponse> {
    const json = { defaultModelId: modelId } as unknown as Prisma.InputJsonValue;
    await this.prisma.systemSetting.upsert({
      where: { key: AI_SETTINGS_KEY },
      create: { key: AI_SETTINGS_KEY, value: json, updatedById: adminId },
      update: { value: json, updatedById: adminId },
    });
    const admin = await this.prisma.user.findUniqueOrThrow({ where: { id: adminId } });
    return this.getAiEntitlement({
      id: admin.id,
      email: admin.email,
      displayName: admin.displayName,
      role: admin.role,
      planTier: admin.planTier,
      planExpiresAt: admin.planExpiresAt?.toISOString() ?? null,
      isActive: admin.isActive,
      capabilities: { canSubmitCustomNodes: true },
      createdAt: admin.createdAt.toISOString(),
      updatedAt: admin.updatedAt.toISOString(),
      lastLoginAt: admin.lastLoginAt?.toISOString() ?? null,
    });
  }

  private async getQuotaStatus(user: Me): Promise<AiQuotaStatus> {
    const effectivePlanTier =
      user.role === ROLES.ADMIN ? PLAN_TIERS.PRO_ADVANCED : user.planTier;
    const limit = PLAN_AI_LIMITS[effectivePlanTier] ?? PLAN_AI_LIMITS.FREE;
    const { start, end } = getLocalDayRange();
    const aggregate = await this.prisma.aiUsageLog.aggregate({
      where: {
        userId: user.id,
        createdAt: { gte: start, lt: end },
      },
      _count: { _all: true },
      _sum: { totalTokens: true },
    });
    const usedRequests = aggregate._count._all ?? 0;
    const usedTokens = aggregate._sum.totalTokens ?? 0;
    return {
      planTier: effectivePlanTier,
      isPaidActive: this.isPaidActive(user),
      dailyRequestsLimit: limit.dailyRequests,
      dailyRequestsUsed: usedRequests,
      dailyRequestsRemaining: Math.max(0, limit.dailyRequests - usedRequests),
      dailyTokensLimit: limit.dailyTokens,
      dailyTokensUsed: usedTokens,
      dailyTokensRemaining: Math.max(0, limit.dailyTokens - usedTokens),
      resetsAt: end.toISOString(),
      allowedModelIds: this.getAllowedModelIds(user),
      defaultModelId: await this.getConfiguredDefaultModel(user),
    };
  }

  private getVisibleModels(user: Me): AiModelOption[] {
    const allowed = new Set(this.getAllowedModelIds(user));
    return AI_MODEL_OPTIONS.filter(
      (model) => allowed.has(model.id) && Boolean(this.getApiKey(model.provider)),
    ).map((model) => ({ ...model }));
  }

  private getAllowedModelIds(user: Me): AiModelId[] {
    if (user.role === ROLES.ADMIN) {
      return AI_MODEL_OPTIONS.map((model) => model.id);
    }
    return [...(PLAN_AI_LIMITS[user.planTier]?.allowedModelIds ?? [])];
  }

  private async resolveAllowedModel(user: Me, requested?: AiModelId): Promise<AiModelId> {
    const allowed = this.getVisibleModels(user).map((model) => model.id);
    const configured = await this.getConfiguredDefaultModel(user);
    const candidate = requested ?? configured ?? allowed[0];
    if (!candidate || !allowed.includes(candidate)) {
      return allowed[0] ?? FALLBACK_MODEL_ID;
    }
    return candidate;
  }

  private async getConfiguredDefaultModel(user: Me): Promise<AiModelId | null> {
    const allowed = this.getVisibleModels(user).map((model) => model.id);
    if (allowed.length === 0) return null;
    const row = await this.prisma.systemSetting.findUnique({ where: { key: AI_SETTINGS_KEY } });
    const value = row?.value as { defaultModelId?: unknown } | null | undefined;
    const configured =
      typeof value?.defaultModelId === 'string' ? (value.defaultModelId as AiModelId) : null;
    if (configured && allowed.includes(configured)) return configured;
    const effectivePlanTier =
      user.role === ROLES.ADMIN ? PLAN_TIERS.PRO_ADVANCED : user.planTier;
    const tierDefault = PLAN_AI_LIMITS[effectivePlanTier]?.defaultModelId;
    if (tierDefault && allowed.includes(tierDefault)) return tierDefault;
    return allowed[0] ?? null;
  }

  private resolveModelId(modelId?: AiModelId): AiModelId {
    if (modelId) return modelId;
    const configuredProviderDefault =
      this.provider === 'GEMINI'
        ? (this.gemini.model as AiModelId)
        : (this.siliconFlow.model as AiModelId);
    if (getModelOption(configuredProviderDefault)) {
      return configuredProviderDefault;
    }
    return FALLBACK_MODEL_ID;
  }

  private isPaidActive(user: Me): boolean {
    if (!user.isActive) return false;
    if (user.role === ROLES.ADMIN) return true;
    if (user.planTier === PLAN_TIERS.FREE) return false;
    if (!user.planExpiresAt) return true;
    const expiresAt = new Date(user.planExpiresAt);
    return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > Date.now();
  }

  private getTimeoutMs(feature: string): number {
    if (feature.startsWith('workflow_analysis')) {
      return Math.max(this.timeoutMs, 18_000);
    }
    if (feature === 'job_error_diagnosis') {
      return Math.max(this.timeoutMs, 12_000);
    }
    return Math.max(this.timeoutMs, 12_000);
  }

  private getMaxAttempts(feature: string): number {
    if (feature.startsWith('workflow_analysis')) return 2;
    if (feature.startsWith('prompt_')) return 2;
    if (feature === 'job_error_diagnosis') return 2;
    return 1;
  }

  private getMaxTokens(feature: string): number {
    if (feature === 'workflow_analysis') return 1_050;
    if (feature === 'workflow_analysis_repair') return 850;
    if (feature === 'job_error_diagnosis') return 420;
    if (feature.startsWith('prompt_')) return 420;
    if (feature.startsWith('workflow_analysis')) return 1_000;
    return 520;
  }

  private async recordUsage(params: {
    userId?: string;
    feature: string;
    success: boolean;
    latencyMs?: number;
    modelId?: AiModelId;
    error?: string;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  }): Promise<void> {
    try {
      await this.prisma.aiUsageLog.create({
        data: {
          userId: params.userId,
          feature: params.feature,
          model: `${this.provider}:${params.modelId ?? this.getModelName()}`,
          success: params.success,
          latencyMs: params.latencyMs,
          error: params.error?.slice(0, 500),
          promptTokens: params.promptTokens,
          completionTokens: params.completionTokens,
          totalTokens: params.totalTokens,
        },
      });
    } catch (err) {
      this.logger.warn(`failed to record AI usage: ${(err as Error).message}`);
    }
  }
}

function extractOpenAiLikeMessageContent(
  content:
    | string
    | Array<{
        type?: string;
        text?: string;
      }>
    | undefined,
): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('\n')
    .trim();
}

function parseJsonResponse(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    const cleaned = content.trim();
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1]?.trim();
    if (fenced) {
      try {
        return JSON.parse(fenced);
      } catch {
        // fall through
      }
    }

    const objectStart = cleaned.indexOf('{');
    const objectEnd = cleaned.lastIndexOf('}');
    if (objectStart >= 0 && objectEnd > objectStart) {
      const maybeJson = cleaned.slice(objectStart, objectEnd + 1);
      try {
        return JSON.parse(maybeJson);
      } catch {
        // fall through
      }
    }

    throw new Error('LLM_INVALID_JSON');
  }
}

function normalizeLlmError(err: unknown): Error {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return new Error('LLM_TIMEOUT');
    return err;
  }
  return new Error(String(err));
}

function shouldRetry(err: Error): boolean {
  return (
    err.message === 'LLM_TIMEOUT' ||
    /This operation was aborted/i.test(err.message) ||
    /LLM_HTTP_408/i.test(err.message) ||
    /LLM_HTTP_429/i.test(err.message) ||
    /LLM_HTTP_5\d{2}/i.test(err.message) ||
    err.message === 'LLM_EMPTY_RESPONSE' ||
    err.message === 'LLM_INVALID_JSON'
  );
}

function getRetryDelayMs(feature: string, attempt: number, err: Error): number {
  const base = feature.startsWith('workflow_analysis') ? 900 : 450;
  if (/LLM_HTTP_429/i.test(err.message)) {
    return base * (attempt + 2);
  }
  if (/LLM_HTTP_5\d{2}/i.test(err.message)) {
    return base * (attempt + 1);
  }
  return base * attempt;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getLocalDayRange(): { start: Date; end: Date } {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

function getModelOption(modelId: AiModelId): AiModelOption | undefined {
  return AI_MODEL_OPTIONS.find((model) => model.id === modelId);
}
