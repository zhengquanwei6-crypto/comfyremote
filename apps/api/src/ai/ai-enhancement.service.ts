import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';

import type {
  AnalyzeWorkflowResponse,
  AiModelId,
  Me,
  ParamField,
} from '@comfyremote/shared';

import { LlmService } from './llm.service';

interface WorkflowNodePayload {
  nodeId?: string;
  description?: string;
  warnings?: string[];
}

interface WorkflowParamPayload {
  nodeId?: string;
  inputKey?: string;
  aiDescription?: string;
  reason?: string;
}

interface WorkflowEnhancementPayload {
  nodes?: WorkflowNodePayload[];
  params?: WorkflowParamPayload[];
  warnings?: string[];
}

@Injectable()
export class AiEnhancementService {
  private readonly logger = new Logger(AiEnhancementService.name);
  private readonly workflowCache = new Map<
    string,
    { value: AnalyzeWorkflowResponse; expiresAt: number }
  >();

  constructor(private readonly llm: LlmService) {}

  async enhanceWorkflowAnalysis(
    base: AnalyzeWorkflowResponse,
    options: {
      userId?: string;
      modelId?: AiModelId;
      graph?: Record<string, unknown>;
      objectInfo?: Record<string, unknown> | null;
    } = {},
  ): Promise<AnalyzeWorkflowResponse> {
    const unavailable = this.llm.unavailableReason();
    if (unavailable) {
      return { ...base, aiUnavailableReason: unavailable };
    }

    const focus = buildAiFocus(base);
    if (focus.nodes.length === 0 && focus.params.length === 0) {
      return base;
    }

    const cacheKey = this.buildWorkflowCacheKey(base, focus, options);
    const cached = this.getCached(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const primary = await this.requestCombinedPayload(base, focus, {
        feature: 'workflow_analysis',
        userId: options.userId,
        modelId: options.modelId,
      });
      const payload = this.normalizeCombinedPayload(primary);
      const enhanced = applyCombinedEnhancement(base, payload);
      this.setCached(cacheKey, enhanced);
      return enhanced;
    } catch (err) {
      const primaryReason = (err as Error).message || 'LLM_UNAVAILABLE';
      try {
        const repair = await this.requestCombinedPayload(base, focus, {
          feature: 'workflow_analysis_repair',
          userId: options.userId,
          modelId: options.modelId,
          repairReason: primaryReason,
        });
        const payload = this.normalizeCombinedPayload(repair);
        const enhanced = applyCombinedEnhancement(base, payload);
        this.setCached(cacheKey, enhanced);
        return enhanced;
      } catch (repairErr) {
        const reason = (repairErr as Error).message || primaryReason;
        this.logger.warn(`workflow AI enhancement skipped: ${reason}`);
        return { ...base, aiUnavailableReason: reason };
      }
    }
  }

  async requireWorkflowAnalysisAccess(
    user: Me,
    modelId?: AiModelId,
  ): Promise<
    | { ok: true; modelId: AiModelId }
    | { ok: false; reason: string }
  > {
    try {
      const access = await this.llm.requireAiAccess(user, {
        feature: 'workflow_analysis',
        modelId,
      });
      return { ok: true, modelId: access.modelId };
    } catch (err) {
      return { ok: false, reason: readErrorCode(err) ?? 'LLM_UNAVAILABLE' };
    }
  }

  private async requestCombinedPayload(
    base: AnalyzeWorkflowResponse,
    focus: ReturnType<typeof buildAiFocus>,
    options: {
      feature: string;
      userId?: string;
      modelId?: AiModelId;
      repairReason?: string;
    },
  ): Promise<unknown> {
    const task = options.repairReason
      ? `上一次返回缺少关键字段或结构不稳定，失败原因：${options.repairReason}。请重新输出合法 JSON。`
      : '请根据输入生成精简的工作流增强说明。';
    return this.llm.completeJson({
      feature: options.feature,
      userId: options.userId,
      modelId: options.modelId,
      system:
        'You analyze ComfyUI workflow nodes and parameters for a mobile-first remote client. Respond with strict JSON only.',
      user: JSON.stringify({
        task,
        contract:
          'Return {nodes:[{nodeId,description,warnings}],params:[{nodeId,inputKey,aiDescription,reason}],warnings:string[]}. Use Simplified Chinese. Keep every string concise and practical. Do not mention tokens, models, or pricing.',
        nodes: focus.nodes,
        params: focus.params,
        globalWarnings: base.warnings,
      }),
    });
  }

  private normalizeCombinedPayload(raw: unknown): WorkflowEnhancementPayload {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('LLM_INVALID_PAYLOAD');
    }
    const payload = raw as WorkflowEnhancementPayload;
    const nodes = Array.isArray(payload.nodes)
      ? payload.nodes.filter((item) => typeof item?.nodeId === 'string')
      : [];
    const params = Array.isArray(payload.params)
      ? payload.params.filter(
          (item) =>
            typeof item?.nodeId === 'string' &&
            typeof item?.inputKey === 'string',
        )
      : [];
    const warnings = Array.isArray(payload.warnings)
      ? payload.warnings.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        )
      : [];

    if (nodes.length === 0 && params.length === 0 && warnings.length === 0) {
      throw new Error('LLM_NO_MEANINGFUL_RESULT');
    }

    return { nodes, params, warnings };
  }

  private buildWorkflowCacheKey(
    base: AnalyzeWorkflowResponse,
    focus: ReturnType<typeof buildAiFocus>,
    options: {
      graph?: Record<string, unknown>;
      objectInfo?: Record<string, unknown> | null;
    },
  ): string {
    const objectInfoHash = hashJson(options.objectInfo ?? null);
    const graphHash = hashJson(options.graph ?? null);
    const focusHash = hashJson(focus);
    return [
      this.llm.getModelName(),
      graphHash,
      objectInfoHash,
      focusHash,
      base.params.length,
      base.nodes.length,
    ].join(':');
  }

  private getCached(key: string): AnalyzeWorkflowResponse | null {
    const hit = this.workflowCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt < Date.now()) {
      this.workflowCache.delete(key);
      return null;
    }
    return {
      ...hit.value,
      warnings: [...hit.value.warnings],
      params: hit.value.params.map((param) => ({ ...param, suggested: { ...param.suggested } })),
      nodes: hit.value.nodes.map((node) => ({ ...node, warnings: [...node.warnings] })),
    };
  }

  private setCached(key: string, value: AnalyzeWorkflowResponse): void {
    this.workflowCache.set(key, {
      value,
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    });
  }
}

function readErrorCode(err: unknown): string | null {
  if (
    err &&
    typeof err === 'object' &&
    'response' in err &&
    err.response &&
    typeof err.response === 'object' &&
    'code' in err.response
  ) {
    return String(err.response.code);
  }
  return err instanceof Error ? err.message : null;
}

function buildAiFocus(base: AnalyzeWorkflowResponse) {
  const nodes = base.nodes.filter(
    (node) =>
      node.riskLevel !== 'low' ||
      node.warnings.length > 0 ||
      /自定义|Custom/i.test(node.category),
  );
  const params = base.params.filter((param) => {
    const confidence = param.suggested.analysisConfidence ?? 'low';
    return (
      confidence !== 'high' ||
      param.riskLevel === 'high' ||
      param.suggested.fieldIntent === 'unknown' ||
      !param.suggested.aiDescription
    );
  });
  return {
    nodes: nodes.map((node) => ({
      nodeId: node.nodeId,
      nodeType: node.nodeType,
      title: node.title,
      category: node.category,
      description: node.description,
      riskLevel: node.riskLevel,
      warnings: node.warnings,
    })),
    params: params.map((param) => ({
      nodeId: param.nodeId,
      nodeType: param.nodeType,
      inputKey: param.inputKey,
      label: param.suggested.label,
      type: param.suggested.type,
      uiControl: param.suggested.uiControl,
      runtimeOverrideControls: param.suggested.runtimeOverrideControls,
      fieldIntent: param.suggested.fieldIntent,
      group: param.suggested.group,
      source: param.suggested.source,
      analysisConfidence: param.suggested.analysisConfidence,
      riskLevel: param.riskLevel,
      reason: param.reason,
    })),
  };
}

function applyCombinedEnhancement(
  base: AnalyzeWorkflowResponse,
  payload: WorkflowEnhancementPayload,
): AnalyzeWorkflowResponse {
  const nodeMap = new Map(
    (payload.nodes ?? []).map((node) => [node.nodeId, node] as const),
  );
  const paramMap = new Map(
    (payload.params ?? []).map(
      (param) => [`${param.nodeId}:${param.inputKey}`, param] as const,
    ),
  );

  return {
    ...base,
    analysisMode: 'AI_ENHANCED',
    nodes: base.nodes.map((node) => {
      const extra = nodeMap.get(node.nodeId);
      if (!extra) return node;
      return {
        ...node,
        description:
          typeof extra.description === 'string' && extra.description.trim()
            ? extra.description.trim()
            : node.description,
        warnings: mergeStrings(node.warnings, extra.warnings),
      };
    }),
    params: base.params.map((param) => {
      const extra = paramMap.get(`${param.nodeId}:${param.inputKey}`);
      if (!extra) return param;
      const aiDescription =
        typeof extra.aiDescription === 'string' ? extra.aiDescription.trim() : '';
      const reason = typeof extra.reason === 'string' ? extra.reason.trim() : '';
      return {
        ...param,
        reason: reason || param.reason,
        usesAiEnhancement: true,
        suggested: {
          ...param.suggested,
          ...(aiDescription ? { aiDescription } : {}),
        },
      };
    }),
    warnings: mergeStrings(base.warnings, payload.warnings),
  };
}

function mergeStrings(a: string[] = [], b: string[] = []): string[] {
  return Array.from(
    new Set(
      [...a, ...b]
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  );
}

function hashJson(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
