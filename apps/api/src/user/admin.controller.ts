import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  listUsersQuerySchema,
  updateUserDtoSchema,
  type ListUsersQuery,
  type ListUsersResponse,
  type Me,
  type UpdateUserDto,
} from '@comfyremote/shared';

import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { UserService } from './user.service';

@Roles('ADMIN')
@Controller('admin/users')
export class AdminController {
  constructor(
    private readonly users: UserService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listUsersQuerySchema))
    query: ListUsersQuery,
  ): Promise<ListUsersResponse> {
    return this.users.listAll(query);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserDtoSchema))
    dto: UpdateUserDto,
    @CurrentUser() admin: Me,
    @Req() req: Request,
  ): Promise<Me> {
    const user = await this.users.updateByAdmin(id, dto);
    await this.audit.record({
      action: 'admin.user.update',
      userId: admin.id,
      targetType: 'user',
      targetId: id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      payload: { fields: Object.keys(dto) },
    });
    return user;
  }
}
