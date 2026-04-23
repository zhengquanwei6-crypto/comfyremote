import type { ClientEvent, ServerEvent } from '@comfyremote/shared';

type Handler = (event: ServerEvent) => void;

function getWsUrl(): string {
  const url = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:4000/ws';
  return url.replace(/\/+$/, '');
}

export interface WsSubscription {
  readonly topic: string;
  close(): void;
}

export class WsClient {
  private socket: WebSocket | null = null;
  private readonly handlers = new Set<Handler>();
  private readonly pendingSends: string[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(private readonly token: string) {}

  start(): void {
    if (this.socket) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.socket?.close();
    } catch {
      // noop
    }
    this.socket = null;
  }

  on(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  send(event: ClientEvent): void {
    const raw = JSON.stringify({ event: event.type, data: event });
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(raw);
    } else {
      this.pendingSends.push(raw);
    }
  }

  subscribe(topic: string): WsSubscription {
    this.send({ type: 'subscribe', topic });
    return {
      topic,
      close: () => this.send({ type: 'unsubscribe', topic }),
    };
  }

  private connect(): void {
    const url = getWsUrl();
    const ws = new WebSocket(url);
    this.socket = ws;

    ws.onopen = () => {
      // Authenticate via first message instead of URL query param.
      ws.send(JSON.stringify({ event: 'authenticate', data: { type: 'authenticate', token: this.token } }));
      for (const raw of this.pendingSends.splice(0)) {
        ws.send(raw);
      }
    };

    ws.onmessage = (e) => {
      try {
        const raw = JSON.parse(String(e.data));
        // NestJS platform-ws sends messages as { event, data } for pattern messages,
        // but our gateway uses @SubscribeMessage which expects { event, data }.
        // For server-initiated events we use socket.send(JSON.stringify(event))
        // directly in EventsGateway, so the payload is a ServerEvent.
        const ev: ServerEvent = raw?.type ? (raw as ServerEvent) : raw?.data;
        if (ev && typeof ev === 'object' && 'type' in ev) {
          this.handlers.forEach((h) => {
            try {
              h(ev);
            } catch {
              // ignore handler errors
            }
          });
        }
      } catch {
        // ignore unparseable frames
      }
    };

    ws.onclose = () => {
      this.socket = null;
      if (this.stopped) return;
      // simple backoff: try reconnecting in 2s
      this.reconnectTimer = setTimeout(() => this.connect(), 2_000);
    };

    ws.onerror = () => {
      // will trigger onclose next tick
    };
  }
}
