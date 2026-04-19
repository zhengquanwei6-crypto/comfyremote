import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';

import { AssetModule } from './assets/asset.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { PasswordModule } from './auth/password.module';
import { ComfyModule } from './comfy/comfy.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { validate } from './config/configuration';
import type { AppEnv } from './config/env.schema';
import { HealthController } from './health/health.controller';
import { JobModule } from './jobs/job.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { SettingsModule } from './settings/settings.module';
import { StorageModule } from './storage/storage.module';
import { UserModule } from './user/user.module';
import { WorkflowModule } from './workflows/workflow.module';
import { WsModule } from './ws/ws.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        throttlers: [
          { name: 'default', ttl: 60_000, limit: 300 },
          {
            name: 'login',
            ttl: 60_000,
            limit: config.get('RATE_LIMIT_LOGIN_PER_MIN', { infer: true }),
          },
          {
            name: 'submit',
            ttl: 60_000,
            limit: config.get('RATE_LIMIT_SUBMIT_PER_MIN', { infer: true }),
          },
          {
            name: 'upload',
            ttl: 60_000,
            limit: config.get('RATE_LIMIT_UPLOAD_PER_MIN', { infer: true }),
          },
        ],
      }),
    }),
    PrismaModule,
    RedisModule,
    StorageModule,
    AuditModule,
    PasswordModule,
    UserModule,
    AuthModule,
    WorkflowModule,
    AssetModule,
    ComfyModule,
    WsModule,
    JobModule,
    SettingsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
