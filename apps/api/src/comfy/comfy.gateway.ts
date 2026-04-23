import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { AppEnv } from '../config/env.schema';

export interface ComfyPromptResult {
  prompt_id: string;
  number: number;
  node_errors: Record<string, unknown>;
}

export interface ComfyHistoryEntry {
  prompt: unknown;
  outputs: Record<string, { images?: Array<{ filename: string; subfolder: string; type: string }> }>;
  status: {
    status_str: 'success' | 'error' | string;
    completed: boolean;
    messages: unknown[];
  };
}

export interface ComfyResources {
  checkpoints: string[];
  checkpointConfigs: string[];
  loras: string[];
  vaes: string[];
  controlnets: string[];
}

/**
 * Thin HTTP client for a single ComfyUI instance. Not a NestJS WebSocket
 * Gateway — "Gateway" here in the DDD sense of "anti-corruption layer at
 * the boundary". Consumed by JobProcessor.
 *
 * Stateless: every method takes an explicit `baseUrl` because ComfyUI
 * endpoint resolution is per-user at runtime (see `SettingsService`).
 */
@Injectable()
export class ComfyGateway {
  private readonly logger = new Logger(ComfyGateway.name);
  private readonly timeoutMs: number;

  constructor(config: ConfigService<AppEnv, true>) {
    this.timeoutMs = config.get('COMFYUI_TIMEOUT_MS', { infer: true });
  }

  private normalize(baseUrl: string): string {
    return baseUrl.replace(/\/+$/, '');
  }

  /**
   * Submit a prompt (graph). Returns the comfy prompt id which is then
   * used to correlate progress events and fetch history.
   */
  async submitPrompt(
    baseUrl: string,
    params: { graph: Record<string, unknown>; clientId: string },
  ): Promise<ComfyPromptResult> {
    const res = await this.fetchJson(`${this.normalize(baseUrl)}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: params.graph, client_id: params.clientId }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`ComfyUI rejected prompt (${res.status}): ${text}`);
    }
    return (await res.json()) as ComfyPromptResult;
  }

  /**
   * Upload an image to ComfyUI's input folder. Used for user-provided inputs.
   * ComfyUI stores the uploaded file under its inputs/ dir; the returned name
   * is what should be referenced by LoadImage-style nodes.
   */
  async uploadImage(
    baseUrl: string,
    params: {
      filename: string;
      mimeType: string;
      bytes: Buffer;
      subfolder?: string;
      overwrite?: boolean;
    },
  ): Promise<{ name: string; subfolder: string; type: string }> {
    const form = new FormData();
    form.append(
      'image',
      new Blob([params.bytes], { type: params.mimeType }),
      params.filename,
    );
    if (params.subfolder) form.append('subfolder', params.subfolder);
    form.append('type', 'input');
    if (params.overwrite) form.append('overwrite', 'true');

    const res = await this.fetchJson(`${this.normalize(baseUrl)}/upload/image`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`ComfyUI upload rejected (${res.status}): ${text}`);
    }
    return (await res.json()) as { name: string; subfolder: string; type: string };
  }

  /**
   * Fetch the history entry for a specific prompt id. Returns null while
   * the prompt is still pending/running.
   */
  async getHistory(baseUrl: string, promptId: string): Promise<ComfyHistoryEntry | null> {
    const res = await this.fetchJson(`${this.normalize(baseUrl)}/history/${promptId}`);
    if (!res.ok) return null;
    const body = (await res.json()) as Record<string, ComfyHistoryEntry>;
    return body?.[promptId] ?? null;
  }

  /**
   * Interrupt whatever prompt is currently executing on the ComfyUI server.
   * ComfyUI does not distinguish "interrupt prompt X" from "interrupt current";
   * callers must verify afterwards that the right prompt was affected (or rely
   * on the fact that our Worker concurrency matches ComfyUI's concurrency).
   *
   * Non-throwing: returns false on any network/HTTP failure so callers can
   * still flip the DB status to CANCELLED even when ComfyUI is unreachable.
   */
  async interruptRunning(baseUrl: string): Promise<boolean> {
    try {
      const res = await this.fetchJson(`${this.normalize(baseUrl)}/interrupt`, {
        method: 'POST',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Download a single output image from ComfyUI.
   */
  async viewImage(
    baseUrl: string,
    params: {
      filename: string;
      subfolder: string;
      type: string;
    },
  ): Promise<{ bytes: Buffer; contentType: string | null }> {
    const q = new URLSearchParams({
      filename: params.filename,
      subfolder: params.subfolder,
      type: params.type,
    });
    const res = await this.fetchJson(`${this.normalize(baseUrl)}/view?${q.toString()}`);
    if (!res.ok) {
      throw new Error(`ComfyUI /view failed (${res.status}) for ${params.filename}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { bytes: buf, contentType: res.headers.get('content-type') };
  }

  /**
   * Lightweight reachability probe — used by the settings UI to verify a URL
   * before saving. Returns the parsed `/system_stats` body on success.
   */
  async probe(baseUrl: string): Promise<{ ok: true; stats: unknown } | { ok: false; error: string }> {
    try {
      const res = await this.fetchJson(`${this.normalize(baseUrl)}/system_stats`);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const stats = await res.json();
      return { ok: true, stats };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  async getResources(
    baseUrl: string,
  ): Promise<{ ok: true; resources: ComfyResources } | { ok: false; error: string }> {
    try {
      const infoResult = await this.getObjectInfo(baseUrl);
      if (!infoResult.ok) return infoResult;
      const info = infoResult.objectInfo;
      return {
        ok: true,
        resources: {
          checkpoints: readOptions(info, 'CheckpointLoaderSimple', 'ckpt_name'),
          checkpointConfigs: readOptions(info, 'CheckpointLoader', 'config_name'),
          loras: readOptions(info, 'LoraLoader', 'lora_name'),
          vaes: readOptions(info, 'VAELoader', 'vae_name'),
          controlnets: readOptions(info, 'ControlNetLoader', 'control_net_name'),
        },
      };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  async getObjectInfo(
    baseUrl: string,
  ): Promise<{ ok: true; objectInfo: Record<string, unknown> } | { ok: false; error: string }> {
    try {
      const res = await this.fetchJson(`${this.normalize(baseUrl)}/object_info`);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const info = (await res.json()) as Record<string, unknown>;
      return { ok: true, objectInfo: info };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  private async fetchJson(url: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(url, { ...(init ?? {}), signal: controller.signal });
    } catch (err) {
      this.logger.error(`fetch ${url} failed: ${(err as Error).message}`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

function readOptions(
  objectInfo: Record<string, unknown>,
  nodeType: string,
  inputKey: string,
): string[] {
  const node = objectInfo[nodeType];
  if (!node || typeof node !== 'object') return [];
  const input = (node as { input?: unknown }).input;
  if (!input || typeof input !== 'object') return [];
  const required = (input as { required?: unknown }).required;
  const optional = (input as { optional?: unknown }).optional;
  const spec =
    readInputSpec(required, inputKey) ?? readInputSpec(optional, inputKey);
  const options = Array.isArray(spec?.[0]) ? spec[0] : [];
  return options.filter((v): v is string => typeof v === 'string');
}

function readInputSpec(container: unknown, key: string): unknown[] | null {
  if (!container || typeof container !== 'object') return null;
  const spec = (container as Record<string, unknown>)[key];
  return Array.isArray(spec) ? spec : null;
}
