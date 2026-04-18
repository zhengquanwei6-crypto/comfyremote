import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import IORedis, { type Redis } from 'ioredis';

import type { AppEnv } from '../config/env.schema';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client!: Redis;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  onModuleInit(): void {
    const url = this.config.get('REDIS_URL', { infer: true });
    this.client = new IORedis(url, {
      maxRetriesPerRequest: null, // required by BullMQ
      enableReadyCheck: true,
      lazyConnect: false,
    });
    this.client.on('error', (err) => {
      this.logger.error(`redis error: ${err.message}`);
    });
    this.client.on('ready', () => this.logger.log('Redis ready'));
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit();
      this.logger.log('Redis disconnected');
    }
  }

  getClient(): Redis {
    return this.client;
  }

  /**
   * Create a duplicate connection with the same options. Useful for
   * components (e.g. BullMQ Queue/Worker) that require a dedicated
   * connection not shared with general-purpose commands.
   */
  duplicate(): Redis {
    const url = this.config.get('REDIS_URL', { infer: true });
    return new IORedis(url, { maxRetriesPerRequest: null });
  }
}
