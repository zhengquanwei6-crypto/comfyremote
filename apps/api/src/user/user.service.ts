import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PlanGrantStatus, type User } from '@prisma/client';
import { randomBytes } from 'node:crypto';

import {
  ERROR_CODES,
  type ListUsersQuery,
  type ListUsersResponse,
  type Me,
  PLAN_TIERS,
  type UpdateUserDto,
} from '@comfyremote/shared';

import { PrismaService } from '../prisma/prisma.service';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName?: string | null;
  inviteCode?: string | null;
}

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<User | null> {
    await this.syncBillingSnapshots();
    return this.prisma.user.findUnique({ where: { id } });
  }

  async findActiveById(id: string): Promise<User | null> {
    await this.syncBillingSnapshots();
    return this.prisma.user.findFirst({ where: { id, isActive: true } });
  }

  async findByEmail(email: string): Promise<User | null> {
    await this.syncBillingSnapshots();
    return this.prisma.user.findUnique({
      where: { email: this.normalizeEmail(email) },
    });
  }

  async create(input: CreateUserInput): Promise<User> {
    const normalizedInviteCode = input.inviteCode
      ? this.normalizeInviteCode(input.inviteCode)
      : null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const newInviteCode = this.generateInviteCode();
      try {
        return await this.prisma.$transaction(async (tx) => {
          const inviter = normalizedInviteCode
            ? await tx.user.findUnique({
                where: { inviteCode: normalizedInviteCode },
              })
            : null;

          if (normalizedInviteCode && !inviter) {
            throw new BadRequestException({
              code: ERROR_CODES.BAD_REQUEST,
              message: 'Invalid invite code.',
            });
          }

          const user = await tx.user.create({
            data: {
              email: this.normalizeEmail(input.email),
              passwordHash: input.passwordHash,
              displayName: input.displayName ?? null,
              planTier: PLAN_TIERS.FREE,
              inviteCode: newInviteCode,
            },
          });

          if (inviter && inviter.id !== user.id) {
            await tx.userReferral.create({
              data: {
                inviterId: inviter.id,
                inviteeId: user.id,
                inviteCode: normalizedInviteCode!,
              },
            });
          }

          return user;
        });
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          const target = Array.isArray(err.meta?.target)
            ? err.meta.target.join(',')
            : String(err.meta?.target ?? '');
          if (target.includes('inviteCode')) continue;
          throw new ConflictException({
            code: ERROR_CODES.EMAIL_IN_USE,
            message: 'Email already registered.',
          });
        }
        throw err;
      }
    }

    throw new ConflictException({
      code: ERROR_CODES.CONFLICT,
      message: 'Could not allocate invite code. Please try again.',
    });
  }

  touchLastLoginAt(id: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  }

  updatePasswordHash(id: string, newHash: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { passwordHash: newHash },
    });
  }

  toMe(user: User): Me {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      planTier: user.planTier,
      planExpiresAt: user.planExpiresAt ? user.planExpiresAt.toISOString() : null,
      isActive: user.isActive,
      capabilities: {
        canSubmitCustomNodes: this.canSubmitCustomNodes(user),
      },
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    };
  }

  // ---------- Self-service profile ----------

  async updateProfile(id: string, data: { displayName?: string }): Promise<Me> {
    const updateData: Prisma.UserUpdateInput = {};
    if (data.displayName !== undefined) updateData.displayName = data.displayName;

    const updated = await this.prisma.user.update({ where: { id }, data: updateData });
    return this.toMe(updated);
  }

  // ---------- Admin management ----------

  async listAll(query: ListUsersQuery): Promise<ListUsersResponse> {
    await this.syncBillingSnapshots();
    const where: Prisma.UserWhereInput = {};
    if (query.search) {
      where.OR = [
        { email: { contains: query.search, mode: 'insensitive' } },
        { displayName: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.role) where.role = query.role;
    if (query.planTier) where.planTier = query.planTier;
    if (query.isActive !== undefined) where.isActive = query.isActive;

    const rows = await this.prisma.user.findMany({
      where,
      take: query.limit + 1,
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const items = sliced.map((r) => this.toMe(r));
    const nextCursor =
      hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return { items, nextCursor };
  }

  async updateByAdmin(id: string, dto: UpdateUserDto): Promise<Me> {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.displayName !== undefined) data.displayName = dto.displayName;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    const updated = await this.prisma.user.update({ where: { id }, data });
    if (existing.isActive && dto.isActive === false) {
      await this.prisma.refreshToken.updateMany({
        where: { userId: id, revoked: false },
        data: { revoked: true },
      });
    }
    return this.toMe(updated);
  }

  private normalizeEmail(raw: string): string {
    return raw.trim().toLowerCase();
  }

  canSubmitCustomNodes(
    user: Pick<User, 'isActive' | 'planTier' | 'planExpiresAt'>,
  ): boolean {
    if (!user.isActive) return false;
    if (user.planTier === PLAN_TIERS.FREE) return false;
    if (user.planExpiresAt && user.planExpiresAt < new Date()) return false;
    return true;
  }

  async ensureInviteCode(userId: string): Promise<string> {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { inviteCode: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User not found.',
      });
    }
    if (existing.inviteCode) return existing.inviteCode;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const inviteCode = this.generateInviteCode();
      try {
        const updated = await this.prisma.user.update({
          where: { id: userId },
          data: { inviteCode },
          select: { inviteCode: true },
        });
        return updated.inviteCode ?? inviteCode;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          continue;
        }
        throw err;
      }
    }

    throw new ConflictException({
      code: ERROR_CODES.CONFLICT,
      message: 'Could not allocate invite code. Please try again.',
    });
  }

  private normalizeInviteCode(raw: string): string {
    return raw.trim().toUpperCase();
  }

  private generateInviteCode(): string {
    return `CR${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  private async syncBillingSnapshots(): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.planGrant.updateMany({
        where: {
          status: PlanGrantStatus.ACTIVE,
          expiresAt: { lte: now },
        },
        data: {
          status: PlanGrantStatus.EXPIRED,
        },
      }),
      this.prisma.user.updateMany({
        where: {
          planTier: { not: PLAN_TIERS.FREE },
          planExpiresAt: { lte: now },
        },
        data: {
          planTier: PLAN_TIERS.FREE,
          planExpiresAt: null,
        },
      }),
    ]);
  }
}
