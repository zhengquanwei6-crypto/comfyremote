import { z } from 'zod';

// Shared URL validator — accepts http(s). Length capped at 512 to prevent
// abuse. Trimmed and normalized (trailing slashes stripped by callers if needed).
const comfyUrlSchema = z
  .string()
  .trim()
  .url()
  .max(512)
  .refine((u) => /^https?:\/\//i.test(u), {
    message: 'must start with http:// or https://',
  });

// ---------- DTO schemas ----------

/** Admin-only: set the system default. */
export const updateSystemComfyDtoSchema = z
  .object({
    // `null` explicitly clears the system default (falls back to env var).
    baseUrl: comfyUrlSchema.nullable(),
  })
  .strict();
export type UpdateSystemComfyDto = z.infer<typeof updateSystemComfyDtoSchema>;

/** Self: set/clear the per-user override. */
export const updateUserComfyDtoSchema = z
  .object({
    // `null` = use system default.
    baseUrl: comfyUrlSchema.nullable(),
  })
  .strict();
export type UpdateUserComfyDto = z.infer<typeof updateUserComfyDtoSchema>;

// ---------- Response types ----------

/**
 * Effective ComfyUI config resolution for the current user.
 *
 * Precedence: user override → system default → env var (`COMFYUI_BASE_URL`).
 * `source` indicates which tier won.
 */
export interface ComfyConfigView {
  effective: {
    baseUrl: string;
    wsUrl: string;
    source: 'user' | 'system' | 'env';
  };
  user: { baseUrl: string | null };
  /** Only populated for ADMIN callers — others see `null` to keep it opaque. */
  system: { baseUrl: string | null } | null;
}

export interface ComfyResourcesResponse {
  source: 'object_info' | 'unavailable';
  checkpoints: string[];
  checkpointConfigs: string[];
  loras: string[];
  vaes: string[];
  controlnets: string[];
  error?: string;
}

/** Derive the ws(s):// URL from an http(s):// base URL. */
export function deriveComfyWsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  const scheme = /^https:\/\//i.test(trimmed) ? 'wss' : 'ws';
  const hostPath = trimmed.replace(/^https?:\/\//i, '');
  return `${scheme}://${hostPath}/ws`;
}
