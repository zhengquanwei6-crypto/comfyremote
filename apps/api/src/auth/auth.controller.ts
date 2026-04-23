import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

import {
  changePasswordDtoSchema,
  loginDtoSchema,
  refreshDtoSchema,
  registerDtoSchema,
  updateProfileDtoSchema,
  type AuthMeResponse,
  type AuthSessionResponse,
  type ChangePasswordDto,
  type LoginDto,
  type Me,
  type RefreshDto,
  type RegisterDto,
  type UpdateProfileDto,
} from '@comfyremote/shared';

import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { UserService } from '../user/user.service';

import { AuthService } from './auth.service';
import { CurrentUser, Public } from './auth.decorators';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UserService,
  ) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ default: true, submit: true, upload: true, public: true })
  @Throttle({ login: { ttl: 60_000, limit: 5 } })
  @Post('register')
  register(
    @Body(new ZodValidationPipe(registerDtoSchema)) dto: RegisterDto,
    @Req() req: Request,
    @Ip() ip: string,
  ): Promise<AuthSessionResponse> {
    return this.auth.register(dto, {
      requestId: req.requestId ?? null,
      ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ default: true, submit: true, upload: true, public: true })
  @Throttle({ login: { ttl: 60_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(
    @Body(new ZodValidationPipe(loginDtoSchema)) dto: LoginDto,
    @Req() req: Request,
    @Ip() ip: string,
  ): Promise<AuthSessionResponse> {
    return this.auth.login(dto, {
      requestId: req.requestId ?? null,
      ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(
    @Body(new ZodValidationPipe(refreshDtoSchema)) dto: RefreshDto,
    @Req() req: Request,
    @Ip() ip: string,
  ): Promise<AuthSessionResponse> {
    return this.auth.refreshSession(dto.refreshToken, {
      requestId: req.requestId ?? null,
      ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(
    @Body(new ZodValidationPipe(refreshDtoSchema)) dto: RefreshDto,
  ): Promise<void> {
    await this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  me(@CurrentUser() user: Me): AuthMeResponse {
    return { user };
  }

  @Patch('profile')
  async updateProfile(
    @Body(new ZodValidationPipe(updateProfileDtoSchema)) dto: UpdateProfileDto,
    @CurrentUser() user: Me,
  ): Promise<AuthMeResponse> {
    const updated = await this.users.updateProfile(user.id, dto);
    return { user: updated };
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('change-password')
  async changePassword(
    @Body(new ZodValidationPipe(changePasswordDtoSchema)) dto: ChangePasswordDto,
    @CurrentUser() user: Me,
    @Req() req: Request,
    @Ip() ip: string,
  ): Promise<void> {
    await this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword, {
      requestId: req.requestId ?? null,
      ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }
}
