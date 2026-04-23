import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common';

import {
  diagnoseJobErrorDtoSchema,
  promptAssistDtoSchema,
  updateAiSettingsDtoSchema,
  type AiEntitlementResponse,
  type AiModelId,
  type DiagnoseJobErrorDto,
  type DiagnoseJobErrorResponse,
  type Me,
  type PromptAssistDto,
  type PromptAssistResponse,
  type UpdateAiSettingsDto,
} from '@comfyremote/shared';

import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { LlmService } from './llm.service';

@Controller('ai')
export class AiController {
  constructor(private readonly llm: LlmService) {}

  @Get('entitlement')
  entitlement(@CurrentUser() user: Me): Promise<AiEntitlementResponse> {
    return this.llm.getAiEntitlement(user);
  }

  @Post('prompt-assist')
  @HttpCode(HttpStatus.OK)
  async promptAssist(
    @Body(new ZodValidationPipe(promptAssistDtoSchema)) dto: PromptAssistDto,
    @CurrentUser() user: Me,
  ): Promise<PromptAssistResponse> {
    const access = await this.resolveAiAccess(user, {
      feature: `prompt_${dto.mode}`,
      modelId: dto.modelId,
    });
    if ('error' in access) {
      return {
        available: false,
        text: dto.text,
        reason: access.error,
        quota: access.quota,
      };
    }

    try {
      const text = await this.generatePromptAssistText(dto, access.modelId, user.id);
      return { available: true, text, modelId: access.modelId };
    } catch (err) {
      return {
        available: false,
        text: dto.text,
        reason: (err as Error).message || 'LLM_UNAVAILABLE',
      };
    }
  }

  @Post('diagnose-job-error')
  @HttpCode(HttpStatus.OK)
  async diagnoseJobError(
    @Body(new ZodValidationPipe(diagnoseJobErrorDtoSchema))
    dto: DiagnoseJobErrorDto,
    @CurrentUser() user: Me,
  ): Promise<DiagnoseJobErrorResponse> {
    const access = await this.resolveAiAccess(user, {
      feature: 'job_error_diagnosis',
      modelId: dto.modelId,
    });
    if ('error' in access) {
      return {
        available: false,
        summary: dto.error,
        suggestions: ['AI 诊断需要有效付费内测资格，或当前每日 AI 额度已用完。'],
        reason: access.error,
        quota: access.quota,
      };
    }

    try {
      const payload = (await this.llm.completeJson({
        feature: 'job_error_diagnosis',
        userId: user.id,
        modelId: access.modelId,
        system:
          'You diagnose ComfyUI execution errors. Return JSON only: {summary:string,suggestions:string[]}. Use Simplified Chinese.',
        user: JSON.stringify(dto),
      })) as { summary?: unknown; suggestions?: unknown };

      return {
        available: true,
        modelId: access.modelId,
        summary:
          typeof payload.summary === 'string' && payload.summary.trim()
            ? payload.summary.trim()
            : dto.error,
        suggestions: Array.isArray(payload.suggestions)
          ? payload.suggestions.filter((value): value is string => typeof value === 'string')
          : [],
      };
    } catch (err) {
      return {
        available: false,
        summary: dto.error,
        suggestions: ['AI 诊断暂不可用，请先根据原始错误排查。'],
        reason: (err as Error).message || 'LLM_UNAVAILABLE',
      };
    }
  }

  @Roles('ADMIN')
  @Patch('settings')
  updateSettings(
    @Body(new ZodValidationPipe(updateAiSettingsDtoSchema)) dto: UpdateAiSettingsDto,
    @CurrentUser() admin: Me,
  ): Promise<AiEntitlementResponse> {
    return this.llm.updateDefaultModel(dto.defaultModelId, admin.id);
  }

  private async generatePromptAssistText(
    dto: PromptAssistDto,
    modelId: AiModelId,
    userId: string,
  ): Promise<string> {
    const baseline = normalizePromptText(dto.text);
    const prompts = buildPromptAssistPrompts(dto);

    for (const system of prompts) {
      const payload = (await this.llm.completeJson({
        feature: `prompt_${dto.mode}`,
        userId,
        modelId,
        system,
        user: JSON.stringify(dto),
      })) as { text?: unknown };

      const text = typeof payload.text === 'string' ? normalizePromptText(payload.text) : '';
      if (isMeaningfullyDifferent(text, baseline)) {
        return text;
      }
    }

    throw new Error('LLM_NO_MEANINGFUL_RESULT');
  }

  private async resolveAiAccess(
    user: Me,
    options: { feature: string; modelId?: AiModelId },
  ) {
    try {
      return await this.llm.requireAiAccess(user, options);
    } catch (err) {
      const entitlement = await this.llm.getAiEntitlement(user);
      return {
        error: readErrorCode(err) ?? entitlement.reason ?? 'LLM_UNAVAILABLE',
        quota: entitlement.quota,
      };
    }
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

function buildPromptAssistPrompts(dto: PromptAssistDto): string[] {
  const base =
    'You are a ComfyUI prompt assistant. Return JSON only in the shape {text:string}. Return only the rewritten prompt text, without markdown, explanations, code fences, or extra keys.';

  switch (dto.mode) {
    case 'optimize_positive':
      return [
        `${base} Rewrite the positive prompt into a richer, clearer version for image generation. Preserve the user intent, but improve wording, structure, and useful detail. The result must differ from the input.`,
        `${base} The previous answer was unusable. Produce a fresh optimized positive prompt with the same subject and intent, but do not echo the input unchanged.`,
      ];
    case 'generate_negative':
      return [
        `${base} Generate a negative prompt that complements the user's positive prompt. Output only the negative prompt text. Never repeat the original positive prompt.`,
        `${base} The previous answer was unusable. Produce a concise negative prompt focused on common image defects and prompt-specific risks. Do not copy the input.`,
      ];
    case 'style_rewrite': {
      const style = dto.style?.trim();
      const styleHint = style ? ` using the style "${style}"` : ' in a visibly different style';
      return [
        `${base} Rewrite the prompt${styleHint}. Keep the same core subject, but change wording and stylistic framing. The result must differ from the input.`,
        `${base} The previous answer was unusable. Rewrite the prompt${styleHint} and ensure the output is observably different from the original text.`,
      ];
    }
    default:
      return [base];
  }
}

function normalizePromptText(value: string): string {
  return value.replace(/\r\n/g, '\n').trim();
}

function isMeaningfullyDifferent(next: string, baseline: string): boolean {
  if (!next) return false;
  if (next === baseline) return false;

  const collapse = (value: string) =>
    value
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/[，。、”“‘’：；！？,.!?;:'"()[\]{}]/g, '')
      .trim();

  return collapse(next) !== collapse(baseline);
}
