import { HttpStatus, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Express, NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Env } from './config/env.validation';

/** Settings shared by the running API and the end-to-end tests. */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService<Env, true>);
  const express = app.getHttpAdapter().getInstance() as Express;

  app.enableShutdownHooks();
  express.disable('x-powered-by');
  // One proxy: the address of the visitor is the last one in X-Forwarded-For, the one that the
  // proxy saw. The ones before it are only what the visitor says.
  express.set('trust proxy', config.get('TRUST_PROXY', { infer: true }) ? 1 : false);

  app.use(securityHeaders);
  // The web app runs on another origin, so browsers need CORS to call the API.
  app.enableCors({
    origin: config.get('WEB_ORIGIN', { infer: true }),
    methods: ['GET', 'POST', 'DELETE'],
  });
  // After CORS, so that the web app can read a refusal.
  app.use(requestLimit(config.get('RATE_LIMIT_PER_MINUTE', { infer: true })));
}

/** The API answers only JSON, so a browser never has to run or frame anything from it. */
function securityHeaders(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  next();
}

/**
 * Limits the requests of each visitor, so that nobody can keep the database busy alone. A visitor
 * is an IPv4 address or an IPv6 network. The counts are only in the memory of the API: they need
 * no Redis, and the addresses are never written to disk.
 */
function requestLimit(perMinute: number) {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // The same fields as the other errors of the API.
    message: {
      message: `Too many requests: the limit is ${perMinute} per minute. Try again later`,
      error: 'Too Many Requests',
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
    },
  });
}
