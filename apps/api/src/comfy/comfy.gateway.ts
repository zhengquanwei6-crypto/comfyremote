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

/**
 * Thin HTTP client for a single ComfyUI instance. Not a NestJS WebSocket
 * Gateway — "Gateway" here in the DDD sense of "anti-corruption layer at
 * the boundary". Consumed by JobProcessor.
 */
@Injectable()
export class ComfyGateway {
  private readonly logger = new Logger(ComfyGateway.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService<AppEnv, true>) {
    this.baseUrl = config.get('COMFYUI_BASE_URL', { infer: true }).replace(/\/+$/, '');
    this.timeoutMs = config.get('COMFYUI_TIMEOUT_MS', { infer: true });
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  /**
   * Submit a prompt (graph). Returns the comfy prompt id which is then
   * used to correlate progress events and fetch history.
   */
  async submitPrompt(params: {
    graph: Record<string, unknown>;
    clientId: string;
  }): Promise<ComfyPromptResult> {
    const res = await this.fetchJson(`${this.baseUrl}/prompt`, {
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
  async uploadImage(params: {
    filename: string;
    mimeType: string;
    bytes: Buffer;
    subfolder?: string;
    overwrite?: boolean;
  }): Promise<{ name: string; subfolder: string; type: string }> {
    const form = new FormData();
    form.append(
      'image',
      new Blob([params.bytes], { type: params.mimeType }),
      params.filename,
    );
    if (params.subfolder) form.append('subfolder', params.subfolder);
    form.append('type', 'input');
    if (params.overwrite) form.append('overwrite', 'true');

    const res = await this.fetchJson(`${this.baseUrl}/upload/image`, {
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
  async getHistory(promptId: string): Promise<ComfyHistoryEntry | null> {
    const res = await this.fetchJson(`${this.baseUrl}/history/${promptId}`);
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
  async interruptRunning(): Promise<boolean> {
    try {
      const res = await this.fetchJson(`${this.baseUrl}/interrupt`, {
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
  async viewImage(params: {
    filename: string;
    subfolder: string;
    type: string;
  }): Promise<{ bytes: Buffer; contentType: string | null }> {
    const q = new URLSearchParams({
      filename: params.filename,
      subfolder: params.subfolder,
      type: params.type,
    });
    const res = await this.fetchJson(`${this.baseUrl}/view?${q.toString()}`);
    if (!res.ok) {
      throw new Error(`ComfyUI /view failed (${res.status}) for ${params.filename}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { bytes: buf, contentType: res.headers.get('content-type') };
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
