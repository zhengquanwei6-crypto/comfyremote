import type { ClientEvent, ServerEvent } from '@comfyremote/shared';

import { API_WS_URL } from './config';

type Listener = (event: ServerEvent) => void;

/** Max reconnection delay in ms. */
const MAX_BACKOFF_MS = 60_000;

/**
 * Thin WebSocket wrapper matching the Web client's surface area.
 *
 * Authentication: the client connects to the plain WS URL and sends an
 * `authenticate` message containing the JWT as the first frame. This
 * avoids leaking the token in URL query strings / server logs.
 *
 * Semantics:
 *   - `start()` opens one connection for the lifetime of the client.
 *   - `subscribe(topic)` returns a handle with `.close()` so consumers can
 *     unsubscribe deterministically.
 *   - Reconnection uses exponential backoff (2 s → 4 s → … → 60 s max).
 */
export class WsClient {
  private ws: WebSocket | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly topics = new Set<string>();
  private stopped = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly accessToken: string) {}

  start(): void {
    if (this.ws) return;
    this.stopped = false;
    this.reconnectAttempt = 0;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.listeners.clear();
    this.topics.clear();
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribe(topic: string): { close: () => void } {
    this.topics.add(topic);
    this.sendSafe({ type: 'subscribe', topic });
    return {
      close: () => {
        if (this.topics.delete(topic)) {
          this.sendSafe({ type: 'unsubscribe', topic });
        }
      },
    };
  }

  private open(): void {
    const ws = new WebSocket(API_WS_URL);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      // Authenticate via first message instead of URL query param.
      this.sendRaw(JSON.stringify({ type: 'authenticate', token: this.accessToken }));
      // Re-subscribe to any topics that were registered before the
      // connection fully opened (or across a reconnect).
      for (const topic of this.topics) {
        this.sendSafe({ type: 'subscribe', topic });
      }
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string) as ServerEvent;
        for (const l of this.listeners) l(data);
      } catch {
        // ignore non-JSON frames
      }
    };

    ws.onclose = () => {
      this.ws = null;
      if (this.stopped) return;
      // Exponential backoff: 2s, 4s, 8s, … capped at MAX_BACKOFF_MS.
      const delay = Math.min(2_000 * Math.pow(2, this.reconnectAttempt), MAX_BACKOFF_MS);
      this.reconnectAttempt++;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.open();
      }, delay);
    };

    ws.onerror = () => {
      // Let onclose handle cleanup / retry.
    };
  }

  private sendSafe(event: ClientEvent): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(event));
    }
  }

  private sendRaw(raw: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    }
  }
}
