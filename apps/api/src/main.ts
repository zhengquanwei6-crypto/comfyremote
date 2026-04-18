import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';

import { AppModule } from './app.module';
import type { AppEnv } from './config/env.schema';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  const config = app.get<ConfigService<AppEnv, true>>(ConfigService);
  const logger = new Logger('Bootstrap');

  app.setGlobalPrefix(config.get('API_GLOBAL_PREFIX', { infer: true }));

  app.enableCors({
    origin: config.get('CORS_ORIGIN', { infer: true }),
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
