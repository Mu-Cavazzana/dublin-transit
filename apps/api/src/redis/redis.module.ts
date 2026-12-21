import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { Env } from '../config/env.validation';
import { REDIS_CLIENT } from './redis.constants';

/** Gives up on a command that Redis does not answer. Long enough to save a whole feed. */
const COMMAND_TIMEOUT_MS = 1000;

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const logger = new Logger('Redis');
        const client = new Redis(config.get('REDIS_URL', { infer: true }), {
          // The API can answer without Redis, so a command fails at once while Redis is down
          // instead of making the rider wait for it to come back.
          enableOfflineQueue: false,
          commandTimeout: COMMAND_TIMEOUT_MS,
          maxRetriesPerRequest: 1,
          // onModuleInit connects, so the first command already finds Redis ready.
          lazyConnect: true,
        });
        // Without a listener, ioredis prints "Unhandled error event" on every retry.
        client.on('error', (error: Error) => logger.warn(error.message));
        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnModuleInit, OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.redis.connect();
    } catch {
      // Already logged by the listener. The API starts anyway and ioredis keeps retrying.
    }
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      // Redis is down or does not answer: drop the connection and stop retrying.
      this.redis.disconnect();
    }
  }
}
