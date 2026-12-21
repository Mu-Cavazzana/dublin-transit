import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './config/env.validation';

/** Settings shared by the running API and the end-to-end tests. */
export function configureApp(app: INestApplication): void {
  app.enableShutdownHooks();
  // The web app runs on another origin, so browsers need CORS to call the API.
  app.enableCors({
    origin: app.get(ConfigService<Env, true>).get('WEB_ORIGIN', { infer: true }),
    methods: ['GET'],
  });
}
