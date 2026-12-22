import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp } from './app.setup';
import type { Env } from './config/env.validation';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

describe('configureApp', () => {
  let app: INestApplication<App>;

  async function startApp(settings: Partial<Env> = {}): Promise<void> {
    const env: Partial<Env> = {
      WEB_ORIGIN: ['http://localhost:3001'],
      RATE_LIMIT_PER_MINUTE: 2,
      TRUST_PROXY: true,
      ...settings,
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [PingController],
      providers: [{ provide: ConfigService, useValue: { get: (name: keyof Env) => env[name] } }],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  }

  /** A request as the proxy passes it on, with the address of the visitor. */
  const visit = (address: string, path = '/ping') =>
    request(app.getHttpServer()).get(path).set('X-Forwarded-For', address);

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  describe('request limit', () => {
    it('refuses a visitor who goes over it, and says when to come back', async () => {
      await startApp();
      await visit('192.0.2.1').expect(200);
      await visit('192.0.2.1').expect(200);

      const response = await visit('192.0.2.1').expect(429);

      expect(response.body).toEqual({
        message: 'Too many requests: the limit is 2 per minute. Try again later',
        error: 'Too Many Requests',
        statusCode: 429,
      });
      const seconds = Number(response.headers['retry-after']);
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(60);
    });

    it('starts again after a minute', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('192.0.2.1').expect(200);
      await visit('192.0.2.1').expect(429);

      const now = Date.now();
      jest.spyOn(Date, 'now').mockReturnValue(now + 60_000);

      await visit('192.0.2.1').expect(200);
    });

    it('counts each visitor apart', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('192.0.2.1').expect(200);

      await visit('192.0.2.2').expect(200);
      // How Node writes an IPv4 address on a connection that also takes IPv6.
      await visit('::ffff:192.0.2.3').expect(200);
      await visit('::ffff:192.0.2.4').expect(200);
    });

    // A home gets a whole IPv6 network, so one computer can change its address at will.
    it('counts the IPv6 addresses of one network together', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('2001:db8:1:1::1').expect(200);

      await visit('2001:db8:1:1::2').expect(429);
      await visit('2001:db8:2:1::1').expect(200);
    });

    it('counts addresses that do not exist too', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('192.0.2.1', '/nothing-here').expect(404);

      await visit('192.0.2.1', '/nothing-here').expect(429);
    });

    it('goes by the address that the proxy saw, not by one that the visitor sent', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('198.51.100.1, 192.0.2.1').expect(200);

      await visit('198.51.100.2, 192.0.2.1').expect(429);
    });

    it('believes nobody about the address when there is no proxy', async () => {
      // The library warns about a header that only a proxy should send.
      jest.spyOn(console, 'error').mockImplementation();
      await startApp({ RATE_LIMIT_PER_MINUTE: 1, TRUST_PROXY: false });
      await visit('192.0.2.1').expect(200);

      await visit('192.0.2.2').expect(429);
    });

    it('lets the web app on another origin read the refusal', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('192.0.2.1').expect(200);

      const response = await visit('192.0.2.1').set('Origin', 'http://localhost:3001').expect(429);

      expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3001');
    });
  });

  describe('security headers', () => {
    it.each([
      ['an answer', '/ping', 200],
      ['an error', '/nothing-here', 404],
    ])('keep browsers from treating %s as a page', async (_case, path, status) => {
      await startApp();

      const { headers } = await visit('192.0.2.1', path).expect(status);

      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    });

    it('are on a refusal too', async () => {
      await startApp({ RATE_LIMIT_PER_MINUTE: 1 });
      await visit('192.0.2.1').expect(200);

      const { headers } = await visit('192.0.2.1').expect(429);

      expect(headers['x-content-type-options']).toBe('nosniff');
    });

    it('do not name the software of the server', async () => {
      await startApp();

      const { headers } = await visit('192.0.2.1').expect(200);

      expect(headers).not.toHaveProperty('x-powered-by');
    });
  });
});
