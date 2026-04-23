const DEFAULT_AI_ERROR = '\u0041\u0049\u0020\u670d\u52a1\u6682\u65f6\u4e0d\u53ef\u7528\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002';

export function formatAiReason(reason?: string | null): string | undefined {
  if (!reason) return undefined;

  const normalized = reason.trim();
  if (!normalized) return undefined;

  if (normalized === 'LLM_DISABLED') {
    return '\u0041\u0049\u529f\u80fd\u6682\u672a\u5f00\u542f\u3002';
  }
  if (normalized === 'LLM_API_KEY_MISSING') {
    return '\u0041\u0049\u670d\u52a1\u914d\u7f6e\u5c1a\u672a\u5b8c\u6210\u3002';
  }
  if (normalized === 'PLAN_REQUIRED') {
    return '\u8be5 AI \u529f\u80fd\u9700\u8981\u4ed8\u8d39\u5185\u6d4b\u8d44\u683c\u624d\u80fd\u4f7f\u7528\u3002';
  }
  if (normalized === 'LLM_NO_MEANINGFUL_RESULT') {
    return '\u8fd9\u6b21\u6ca1\u6709\u751f\u6210\u53ef\u7528\u7684\u65b0\u5185\u5bb9\uff0c\u53ef\u4ee5\u76f4\u63a5\u91cd\u8bd5\u4e00\u6b21\u3002';
  }
  if (/LLM_HTTP_401/i.test(normalized)) {
    return '\u0041\u0049\u670d\u52a1\u8ba4\u8bc1\u5931\u8d25\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002';
  }
  if (/LLM_HTTP_403/i.test(normalized)) {
    return '\u0041\u0049\u670d\u52a1\u5f53\u524d\u6ca1\u6709\u8bbf\u95ee\u6743\u9650\u3002';
  }
  if (/LLM_HTTP_408/i.test(normalized) || /timeout/i.test(normalized)) {
    return '\u0041\u0049\u54cd\u5e94\u8d85\u65f6\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002';
  }
  if (/LLM_HTTP_429/i.test(normalized)) {
    return '\u0041\u0049\u670d\u52a1\u8f83\u5fd9\uff0c\u8bf7\u7a0d\u540e\u518d\u8bd5\u3002';
  }
  if (/LLM_HTTP_5\d{2}/i.test(normalized)) {
    return DEFAULT_AI_ERROR;
  }
  if (/AbortError/i.test(normalized) || /This operation was aborted/i.test(normalized)) {
    return '\u0041\u0049\u54cd\u5e94\u8d85\u65f6\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002';
  }
  if (/LLM_EMPTY_RESPONSE/i.test(normalized)) {
    return '\u0041\u0049\u6ca1\u6709\u8fd4\u56de\u53ef\u7528\u7ed3\u679c\uff0c\u8bf7\u91cd\u65b0\u751f\u6210\u3002';
  }
  if (/LLM_INVALID_JSON/i.test(normalized)) {
    return '\u0041\u0049\u8fd4\u56de\u683c\u5f0f\u5f02\u5e38\uff0c\u8bf7\u91cd\u65b0\u751f\u6210\u3002';
  }

  return normalized.length > 120 ? DEFAULT_AI_ERROR : normalized;
}

export function buildAiFallbackCopy(reason?: string | null): string {
  const friendly = formatAiReason(reason);
  if (!friendly) {
    return '\u0041\u0049\u6682\u4e0d\u53ef\u7528\uff0c\u5df2\u81ea\u52a8\u5207\u6362\u5230\u57fa\u7840\u6a21\u5f0f\u3002';
  }
  return `\u0041\u0049\u6682\u4e0d\u53ef\u7528\uff0c\u5df2\u81ea\u52a8\u5207\u6362\u5230\u57fa\u7840\u6a21\u5f0f\uff1a${friendly}`;
}
