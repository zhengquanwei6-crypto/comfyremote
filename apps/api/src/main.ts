import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import helmet from 'helmet';

import { AppModule } from './app.module';
import type { AppEnv } from './config/env.schema';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  const config = app.get<ConfigService<AppEnv, true>>(ConfigService);
  const logger = new Logger('Bootstrap');

  // Security headers
  app.use(helmet());

  // Body size limits — prevents oversized payloads on non-upload routes.
  // Upload routes have their own limit configured via Caddy (100 MB).
  app.useBodyParser('json', { limit: '2mb' });
  app.useBodyParser('urlencoded', { limit: '2mb' });

  app.setGlobalPrefix(config.get('API_GLOBAL_PREFIX', { infer: true }));

  const rawOrigin = config.get('CORS_ORIGIN', { infer: true });
  const corsOrigin = rawOrigin.includes(',')
    ? rawOrigin.split(',').map((s) => s.trim())
    : rawOrigin;
  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    exposedHeaders: ['x-request-id'],
  });

  app.useWebSocketAdapter(new WsAdapter(app));

  const port = config.get('API_PORT', { infer: true });
  const host = config.get('API_HOST', { infer: true });
  await app.listen(port, host);
  logger.log(`ComfyRemote API listening on http://${host}:${port}/${config.get('API_GLOBAL_PREFIX', { infer: true })}`);
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal bootstrap error:', err);
  process.exit(1);
});
