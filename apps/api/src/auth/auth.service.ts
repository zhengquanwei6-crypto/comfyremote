import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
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
import { PrismaService } from '../prisma/prisma.service';
import { UserService } from '../user/user.service';

import { PasswordService } from './password.service';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: Role;
  typ: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  typ: 'refresh';
  jti: string;
  family: string;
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
  private readonly refreshSecret: string;
  private readonly refreshTtlSec: number;

  constructor(
    private readonly users: UserService,
    private readonly passwords: PasswordService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.accessSecret = config.get('JWT_ACCESS_SECRET', { infer: true });
    this.accessTtlSec = config.get('JWT_ACCESS_TTL_SEC', { infer: true });
    this.refreshSecret = config.get('JWT_REFRESH_SECRET', { infer: true });
    this.refreshTtlSec = config.get('JWT_REFRESH_TTL_SEC', { infer: true });
  }

  async register(dto: RegisterDto, ctx: AuthContext): Promise<AuthSessionResponse> {
    const passwordHash = await this.passwords.hash(dto.password);
    const user = await this.users.create({
      email: dto.email,
      passwordHash,
      displayName: dto.displayName ?? null,
      inviteCode: dto.inviteCode ?? null,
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

    const session = await this.createSession(user);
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

    const session = await this.createSession(updated);
    return { user: this.users.toMe(updated), session };
  }

  /**
   * Rotate a refresh token: verify the old one, revoke it, and issue a
   * fresh access + refresh pair in the same token family. If the incoming
   * token was already revoked we treat it as a theft signal and revoke the
   * entire family.
   */
  async refreshSession(
    refreshToken: string,
    ctx: AuthContext,
  ): Promise<AuthSessionResponse> {
    let payload: RefreshTokenPayload;
    try {
      payload = this.jwt.verify<RefreshTokenPayload>(refreshToken, {
        secret: this.refreshSecret,
      });
      if (!payload || payload.typ !== 'refresh') throw new Error('wrong type');
    } catch {
      throw new UnauthorizedException({
        code: ERROR_CODES.TOKEN_INVALID,
        message: 'Refresh token invalid or expired.',
      });
    }

    const row = await this.prisma.refreshToken.findUnique({
      where: { id: payload.jti },
    });

    if (!row) {
      throw new UnauthorizedException({
        code: ERROR_CODES.TOKEN_INVALID,
        message: 'Refresh token not found.',
      });
    }

    // Reuse detection: if the token was already revoked, an attacker may
    // have stolen it. Revoke the entire family to protect the real user.
    if (row.revoked) {
      this.logger.warn(
        `refresh token reuse detected family=${row.family} user=${row.userId}`,
      );
      await this.revokeFamily(row.family);
      await this.audit.record({
        action: 'auth.refresh.reuse_detected',
        userId: row.userId,
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
        payload: { family: row.family },
      });
      throw new UnauthorizedException({
        code: ERROR_CODES.TOKEN_INVALID,
        message: 'Refresh token has been revoked. Please log in again.',
      });
    }

    if (row.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: ERROR_CODES.TOKEN_EXPIRED,
        message: 'Refresh token expired.',
      });
    }

    // Revoke the consumed token (rotation).
    await this.prisma.refreshToken.update({
      where: { id: row.id },
      data: { revoked: true },
    });

    const user = await this.users.findActiveById(row.userId);
    if (!user) {
      throw new ForbiddenException({
        code: ERROR_CODES.ACCOUNT_DISABLED,
        message: 'Account is disabled or not found.',
      });
    }

    // Issue new pair in the same family.
    const session = await this.createSession(user, row.family);

    await this.audit.record({
      action: 'auth.refresh.success',
      userId: user.id,
      requestId: ctx.requestId ?? null,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });

    return { user: this.users.toMe(user), session };
  }

  /**
   * Logout: revoke a specific refresh token (and optionally its family).
   */
  async logout(refreshToken: string): Promise<void> {
    let payload: RefreshTokenPayload;
    try {
      payload = this.jwt.verify<RefreshTokenPayload>(refreshToken, {
        secret: this.refreshSecret,
        ignoreExpiration: true,
      });
    } catch {
      // Token is malformed — nothing to revoke.
      return;
    }
    if (payload?.jti) {
      await this.prisma.refreshToken
        .update({ where: { id: payload.jti }, data: { revoked: true } })
        .catch(() => { /* already deleted or missing */ });
    }
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    ctx: AuthContext,
  ): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: 'User not found.',
      });
    }

    const ok = await this.passwords.verify(currentPassword, user.passwordHash);
    if (!ok) {
      await this.audit.record({
        action: 'auth.password.change.failed',
        userId: user.id,
        targetType: 'user',
        targetId: user.id,
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
        payload: { reason: 'BAD_CURRENT_PASSWORD' },
      });
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: 'Current password is incorrect.',
      });
    }

    const newHash = await this.passwords.hash(newPassword);
    await this.users.updatePasswordHash(user.id, newHash);
    await this.revokeAllUserTokens(user.id);

    await this.audit.record({
      action: 'auth.password.change.success',
      userId: user.id,
      targetType: 'user',
      targetId: user.id,
      requestId: ctx.requestId ?? null,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
  }

  /**
   * Revoke all refresh tokens for a user (e.g. password change, admin disable).
   */
  async revokeAllUserTokens(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true },
    });
  }

  signAccess(user: User): { accessToken: string; accessTokenExpiresAt: string } {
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
    return { accessToken, accessTokenExpiresAt: expiresAt.toISOString() };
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

  /**
   * Create a full session (access + refresh). If `family` is provided the
   * new refresh token belongs to that family (rotation); otherwise a fresh
   * family is started (initial login).
   */
  private async createSession(
    user: User,
    family?: string,
  ): Promise<Session> {
    const { accessToken, accessTokenExpiresAt } = this.signAccess(user);

    const tokenFamily = family ?? randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + this.refreshTtlSec * 1000);

    const row = await this.prisma.refreshToken.create({
      data: {
        token: randomBytes(32).toString('hex'),
        userId: user.id,
        family: tokenFamily,
        expiresAt,
      },
    });

    const refreshPayload: RefreshTokenPayload = {
      sub: user.id,
      typ: 'refresh',
      jti: row.id,
      family: tokenFamily,
    };
    const refreshToken = this.jwt.sign(refreshPayload, {
      secret: this.refreshSecret,
      expiresIn: this.refreshTtlSec,
    });

    return {
      accessToken,
      accessTokenExpiresAt,
      refreshToken,
      refreshTokenExpiresAt: expiresAt.toISOString(),
      tokenType: 'Bearer',
    };
  }

  private async revokeFamily(family: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { family, revoked: false },
      data: { revoked: true },
    });
  }
}
