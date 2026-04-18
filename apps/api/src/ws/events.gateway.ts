import { Injectable, Logger } from '@nestjs/common';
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

/**
 * WebSocket gateway exposed at `/ws`. Minimal protocol:
 *   - client → server: { type: 'subscribe' | 'unsubscribe', topic }
 *   - server → client: typed ServerEvent variants
 *
 * Authentication: JWT access token passed as `?token=` query param on connect.
 * Browsers cannot set arbitrary headers on WebSocket handshake, so query is
 * the only portable option. The token is immediately swapped for an
 * in-memory ClientState and NOT logged further.
 */
@Injectable()
@WebSocketGateway({ path: '/ws' })
export class EventsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(EventsGateway.name);
  private readonly clients = new Map<WebSocket, ClientState>();

  @WebSocketServer()
  server!: WSServer;

  constructor(
    private readonly auth: AuthService,
    private readonly users: UserService,
    _config: ConfigService<AppEnv, true>,
  ) {}

  async handleConnection(socket: WebSocket, request: unknown): Promise<void> {
    const req = request as { url?: string; headers?: Record<string, string> };
    const url = req?.url ?? '';
    const qIndex = url.indexOf('?');
    const qs = qIndex >= 0 ? new URLSearchParams(url.slice(qIndex + 1)) : new URLSearchParams();
    const token = qs.get('token');
    if (!token) {
      this.sendAndClose(socket, 4401, {
        type: 'error',
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Missing access token.',
      });
      return;
    }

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

    this.send(socket, {
      type: 'connection.ready',
      userId: me.id,
      serverTime: new Date().toISOString(),
    });

    this.logger.log(`ws connected userId=${me.id} total=${this.clients.size}`);
  }

  handleDisconnect(socket: WebSocket): void {
    const state = this.clients.get(socket);
    this.clients.delete(socket);
    this.logger.log(
      `ws disconnected userId=${state?.userId ?? '-'} total=${this.clients.size}`,
    );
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
