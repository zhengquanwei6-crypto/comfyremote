import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { ERROR_CODES, type Me, type Role } from '@comfyremote/shared';

import { ROLES_KEY } from './auth.decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: Me }>();
    const user = req.user;
    if (!user) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Authentication required.',
      });
    }
    if (!required.includes(user.role)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: `Role ${user.role} cannot access this resource.`,
      });
    }
    return true;
  }
}
