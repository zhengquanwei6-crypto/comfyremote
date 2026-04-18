import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';

import {
  ERROR_CODES,
  type AuthSessionResponse,
  type LoginDto,
  type RegisterDto,
  type Role,
  type Session,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import type { AppEnv } from '../config/env.schema';
import { UserService } from '../user/user.service';

import { PasswordService } from './password.service';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: Role;
  typ: 'access';
}

export interface AuthContext {
  requestId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accessSecret: string;
  private readonly accessTtlSec: number;

  constructor(
    private readonly users: UserService,
    private readonly passwords: PasswordService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.accessSecret = config.get('JWT_ACCESS_SECRET', { infer: true });
    this.accessTtlSec = config.get('JWT_ACCESS_TTL_SEC', { infer: true });
  }

  async register(dto: RegisterDto, ctx: AuthContext): Promise<AuthSessionResponse> {
    const passwordHash = await this.passwords.hash(dto.password);
    const user = await this.users.create({
      email: dto.email,
      passwordHash,
      displayName: dto.displayName ?? null,
    });

    await this.audit.record({
      action: 'auth.register',
      userId: user.id,
      targetType: 'user',
      targetId: user.id,
      requestId: ctx.requestId ?? null,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
      payload: { email: dto.email },
    });

    const session = this.signAccess(user);
    return { user: this.users.toMe(user), session };
  }

  async login(dto: LoginDto, ctx: AuthContext): Promise<AuthSessionResponse> {
    const user = await this.users.findByEmail(dto.email);

    if (!user) {
      await this.audit.record({
        action: 'auth.login.failed',
        userId: null,
        targetType: 'user',
        targetId: null,
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
        payload: { email: dto.email, reason: 'NOT_FOUND' },
      });
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: 'Invalid email or password.',
      });
    }

    const ok = await this.passwords.verify(dto.password, user.passwordHash);
    if (!ok) {
      await this.audit.record({
        action: 'auth.login.failed',
        userId: user.id,
        targetType: 'user',
        targetId: user.id,
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
        payload: { email: dto.email, reason: 'BAD_PASSWORD' },
      });
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: 'Invalid email or password.',
      });
    }

    if (!user.isActive) {
      await this.audit.record({
        action: 'auth.login.failed',
        userId: user.id,
        targetType: 'user',
        targetId: user.id,
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
        payload: { email: dto.email, reason: 'ACCOUNT_DISABLED' },
      });
      throw new ForbiddenException({
        code: ERROR_CODES.ACCOUNT_DISABLED,
        message: 'Account is disabled.',
      });
    }

    if (this.passwords.needsRehash(user.passwordHash)) {
      try {
        const newHash = await this.passwords.hash(dto.password);
        await this.users.updatePasswordHash(user.id, newHash);
      } catch (err) {
        this.logger.warn(
          `rehash failed user=${user.id}: ${(err as Error).message}`,
        );
      }
    }

    const updated = await this.users.touchLastLoginAt(user.id);

    await this.audit.record({
      action: 'auth.login.success',
      userId: user.id,
      targetType: 'user',
      targetId: user.id,
      requestId: ctx.requestId ?? null,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });

    const session = this.signAccess(updated);
    return { user: this.users.toMe(updated), session };
  }

  signAccess(user: User): Session {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      typ: 'access',
    };
    const accessToken = this.jwt.sign(payload, {
      secret: this.accessSecret,
      expiresIn: this.accessTtlSec,
    });
    const expiresAt = new Date(Date.now() + this.accessTtlSec * 1000);
    return {
      accessToken,
      accessTokenExpiresAt: expiresAt.toISOString(),
      tokenType: 'Bearer',
    };
  }

  verifyAccess(token: string): AccessTokenPayload {
    const decoded = this.jwt.verify<AccessTokenPayload>(token, {
      secret: this.accessSecret,
    });
    if (!decoded || decoded.typ !== 'access') {
      const err = new Error('wrong token type');
      err.name = 'JsonWebTokenError';
      throw err;
    }
    return decoded;
  }
}
