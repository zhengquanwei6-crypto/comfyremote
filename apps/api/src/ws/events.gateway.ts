import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { WebSocket, WebSocketServer as WSServer } from 'ws';

import {
  ERROR_CODES,
  type ClientAuthenticateEvent,
  type ClientEvent,
  type Me,
  type ServerEvent,
} from '@comfyremote/shared';

import { AuthService, type AccessTokenPayload } from '../auth/auth.service';
import type { AppEnv } from '../config/env.schema';
import { UserService } from '../user/user.service';

interface ClientState {
  userId: string;
  me: Me;
  topics: Set<string>;
}

/** Timeout (ms) after which an unauthenticated socket is closed. */
const AUTH_TIMEOUT_MS = 10_000;

/** Server-side WS ping interval for dead-connection detection. */
const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * WebSocket gateway exposed at `/ws`. Minimal protocol:
 *   - client → server: { type: 'authenticate', token } (FIRST message)
 *   - client → server: { type: 'subscribe' | 'unsubscribe', topic }
 *   - server → client: typed ServerEvent variants
 *
 * Authentication: the client connects without credentials and sends an
 * `authenticate` message containing its JWT as the first frame. This
 * avoids leaking the token in URL query strings / server logs.
 *
 * Heartbeat: the server sends a WS-level ping every 30 s. If a client
 * fails to respond with pong the socket is terminated on the next cycle.
 *
 * Legacy backward-compat: `?token=` query param is still accepted so
 * older clients don't break immediately. It will be removed in a future
 * version.
 */
@Injectable()
@WebSocketGateway({ path: '/ws' })
export class EventsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(EventsGateway.name);
  private readonly clients = new Map<WebSocket, ClientState>();
  /** Sockets that connected but have not yet sent `authenticate`. */
  private readonly pending = new Map<WebSocket, ReturnType<typeof setTimeout>>();
  /** Tracks which sockets have responded to the last ping. */
  private readonly alive = new WeakSet<WebSocket>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  @WebSocketServer()
  server!: WSServer;

  constructor(
    private readonly auth: AuthService,
    private readonly users: UserService,
    _config: ConfigService<AppEnv, true>,
  ) {}

  onModuleInit(): void {
    this.heartbeatTimer = setInterval(() => this.heartbeat(), HEARTBEAT_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private heartbeat(): void {
    for (const [socket] of this.clients.entries()) {
      if (!this.alive.has(socket)) {
        this.logger.warn('terminating unresponsive ws connection');
        try { socket.terminate(); } catch { /* noop */ }
        continue;
      }
      this.alive.delete(socket);
      try { socket.ping(); } catch { /* noop */ }
    }
  }

  async handleConnection(socket: WebSocket, request: unknown): Promise<void> {
    // Legacy path: accept ?token= query param for backward compatibility.
    const req = request as { url?: string; headers?: Record<string, string> };
    const url = req?.url ?? '';
    const qIndex = url.indexOf('?');
    const qs = qIndex >= 0 ? new URLSearchParams(url.slice(qIndex + 1)) : new URLSearchParams();
    const legacyToken = qs.get('token');

    if (legacyToken) {
      await this.authenticateSocket(socket, legacyToken);
      return;
    }

    // New path: socket is pending until client sends `authenticate` message.
    const timer = setTimeout(() => {
      this.pending.delete(socket);
      this.sendAndClose(socket, 4408, {
        type: 'error',
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Authentication timeout — send { type: "authenticate", token } within 10 s.',
      });
    }, AUTH_TIMEOUT_MS);

    this.pending.set(socket, timer);
  }

  handleDisconnect(socket: WebSocket): void {
    // Clean up pending timer if the socket disconnects before auth.
    const timer = this.pending.get(socket);
    if (timer) {
      clearTimeout(timer);
      this.pending.delete(socket);
    }

    const state = this.clients.get(socket);
    this.clients.delete(socket);
    if (state) {
      this.logger.log(
        `ws disconnected userId=${state.userId} total=${this.clients.size}`,
      );
    }
  }

  @SubscribeMessage('authenticate')
  async handleAuthenticate(
    @ConnectedSocket() socket: WebSocket,
    @MessageBody() body: ClientAuthenticateEvent,
  ): Promise<void> {
    // Clear pending timeout.
    const timer = this.pending.get(socket);
    if (timer) {
      clearTimeout(timer);
      this.pending.delete(socket);
    }

    // Already authenticated? Ignore duplicate.
    if (this.clients.has(socket)) return;

    await this.authenticateSocket(socket, body.token);
  }

  @SubscribeMessage('subscribe')
  handleSubscribe(
    @ConnectedSocket() socket: WebSocket,
    @MessageBody() body: ClientEvent,
  ): void {
    const state = this.clients.get(socket);
    if (!state || body.type !== 'subscribe') return;
    state.topics.add(body.topic);
    this.send(socket, { type: 'subscribed', topic: body.topic });
  }

  @SubscribeMessage('unsubscribe')
  handleUnsubscribe(
    @ConnectedSocket() socket: WebSocket,
    @MessageBody() body: ClientEvent,
  ): void {
    const state = this.clients.get(socket);
    if (!state || body.type !== 'unsubscribe') return;
    state.topics.delete(body.topic);
    this.send(socket, { type: 'unsubscribed', topic: body.topic });
  }

  /**
   * Broadcast an event to every subscriber of `topic` whose `userId` is in
   * the optional `toUserIds` allow-list (or everyone when omitted).
   *
   * Called by JobProcessor when forwarding ComfyUI progress/status.
   */
  broadcastToTopic(
    topic: string,
    event: ServerEvent,
    options?: { toUserIds?: string[] },
  ): void {
    const allowed = options?.toUserIds ? new Set(options.toUserIds) : null;
    for (const [socket, state] of this.clients.entries()) {
      if (!state.topics.has(topic)) continue;
      if (allowed && !allowed.has(state.userId)) continue;
      this.send(socket, event);
    }
  }

  // ---------- internals ----------

  private async authenticateSocket(socket: WebSocket, token: string): Promise<void> {
    let payload: AccessTokenPayload;
    try {
      payload = this.auth.verifyAccess(token);
    } catch {
      this.sendAndClose(socket, 4401, {
        type: 'error',
        code: ERROR_CODES.TOKEN_INVALID,
        message: 'Invalid or expired token.',
      });
      return;
    }

    const user = await this.users.findActiveById(payload.sub);
    if (!user) {
      this.sendAndClose(socket, 4403, {
        type: 'error',
        code: ERROR_CODES.ACCOUNT_DISABLED,
        message: 'Account disabled.',
      });
      return;
    }

    const me = this.users.toMe(user);
    this.clients.set(socket, { userId: me.id, me, topics: new Set() });

    // Mark alive for heartbeat and listen for pong responses.
    this.alive.add(socket);
    socket.on('pong', () => this.alive.add(socket));

    this.send(socket, {
      type: 'connection.ready',
      userId: me.id,
      serverTime: new Date().toISOString(),
    });

    this.logger.log(`ws authenticated userId=${me.id} total=${this.clients.size}`);
  }

  private send(socket: WebSocket, event: ServerEvent): void {
    try {
      socket.send(JSON.stringify(event));
    } catch (err) {
      this.logger.warn(`ws send failed: ${(err as Error).message}`);
    }
  }

  private sendAndClose(socket: WebSocket, code: number, event: ServerEvent): void {
    try {
      socket.send(JSON.stringify(event));
    } catch {
      // noop
    }
    try {
      socket.close(code);
    } catch {
      // noop
    }
  }
}
