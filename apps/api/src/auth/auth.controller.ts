import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

import {
  loginDtoSchema,
  registerDtoSchema,
  type AuthMeResponse,
  type AuthSessionResponse,
  type LoginDto,
  type Me,
  type RegisterDto,
} from '@comfyremote/shared';

import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

import { AuthService } from './auth.service';
import { CurrentUser, Public } from './auth.decorators';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @UseGuards(ThrottlerGuard)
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

  @Get('me')
  me(@CurrentUser() user: Me): AuthMeResponse {
    return { user };
  }
}
