import type { ClientEvent, ServerEvent } from '@comfyremote/shared';

import { API_WS_URL } from './config';

type Listener = (event: ServerEvent) => void;

/**
 * Thin WebSocket wrapper matching the Web client's surface area. The
 * connection carries its JWT access token as a query parameter because
 * React Native's WebSocket (like the browser's) cannot set arbitrary
 * headers during the handshake.
 *
 * Semantics:
 *   - `start()` opens one connection for the lifetime of the client.
 *   - `subscribe(topic)` returns a handle with `.close()` so consumers can
 *     unsubscribe deterministically.
 *   - Reconnection is best-effort: a single automatic retry is attempted
 *     300 ms after an unexpected close. The caller is expected to drive
 *     the long-running loop (e.g. invalidate the list view periodically).
 */
export class WsClient {
  private ws: WebSocket | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly topics = new Set<string>();
  private stopped = false;
  private retried = false;

  constructor(private readonly accessToken: string) {}

  start(): void {
    if (this.ws) return;
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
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
    const url = `${API_WS_URL}?token=${encodeURIComponent(this.accessToken)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.retried = false;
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
      if (!this.retried) {
        this.retried = true;
        setTimeout(() => this.open(), 300);
      }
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
}
