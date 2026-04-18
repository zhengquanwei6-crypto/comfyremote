import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Request } from 'express';

import type { Me, Role } from '@comfyremote/shared';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'auth:roles';
export const Roles = (
  ...roles: Role[]
): MethodDecorator & ClassDecorator => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Me => {
    const req = ctx.switchToHttp().getRequest<Request & { user?: Me }>();
    if (!req.user) {
      throw new Error(
        'CurrentUser decorator used on a route where JwtAuthGuard did not attach req.user; check that the route is not marked @Public().',
      );
    }
    return req.user;
  },
);
