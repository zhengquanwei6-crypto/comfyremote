import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { ERROR_CODES, type Me } from '@comfyremote/shared';

import { UserService } from '../user/user.service';

import { type AccessTokenPayload, AuthService } from './auth.service';
import { IS_PUBLIC_KEY } from './auth.decorators';

function extractBearer(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h || typeof h !== 'string') return null;
  const [scheme, token] = h.split(' ');
  if (!scheme || !token) return null;
  if (scheme.toLowerCase() !== 'bearer') return null;
  return token.trim() || null;
}

function classifyJwtError(err: unknown): {
  code: string;
  message: string;
} {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name: unknown }).name)
      : '';
  if (name === 'TokenExpiredError') {
    return {
      code: ERROR_CODES.TOKEN_EXPIRED,
      message: 'Access token expired.',
    };
  }
  return {
    code: ERROR_CODES.TOKEN_INVALID,
    message: 'Access token invalid.',
  };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly users: UserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: Me }>();
    const token = extractBearer(req);
    if (!token) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Missing access token.',
      });
    }

    let payload: AccessTokenPayload;
    try {
      payload = this.auth.verifyAccess(token);
    } catch (err) {
      const { code, message } = classifyJwtError(err);
      throw new UnauthorizedException({ code, message });
    }

    const user = await this.users.findActiveById(payload.sub);
    if (!user) {
      throw new ForbiddenException({
        code: ERROR_CODES.ACCOUNT_DISABLED,
        message: 'Account is disabled or not found.',
      });
    }

    req.user = this.users.toMe(user);
    return true;
  }
}
