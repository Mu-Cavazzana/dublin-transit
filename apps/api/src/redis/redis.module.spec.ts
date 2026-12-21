import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.constants';
import { RedisModule } from './redis.module';

/** Starts an app that only has the Redis module, pointed at a port on this machine. */
async function startApp(port: number) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => ({ REDIS_URL: `redis://127.0.0.1:${port}` })],
      }),
      RedisModule,
    ],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, redis: app.get<Redis>(REDIS_CLIENT) };
}

async function millisecondsOf(action: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  await action();
  return performance.now() - started;
}

describe('RedisModule', () => {
  const previousUrl = process.env.REDIS_URL;
  let server: Server;
  let port: number;
  const sockets = new Set<Socket>();

  beforeAll(() => {
    // ConfigService prefers the environment over the values loaded above.
    delete process.env.REDIS_URL;
  });

  afterAll(() => {
    if (previousUrl !== undefined) process.env.REDIS_URL = previousUrl;
  });

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    // Accepts connections and never answers, like a Redis that hangs.
    server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  const stopServer = async () => {
    sockets.forEach((socket) => socket.destroy());
    sockets.clear();
    await new Promise((resolve) => server.close(resolve));
  };

  afterEach(async () => {
    await stopServer();
    jest.restoreAllMocks();
  });

  it('starts, fails commands at once and stops while Redis is down', async () => {
    await stopServer();
    const { app, redis } = await startApp(port);

    const elapsed = await millisecondsOf(() => expect(redis.get('key')).rejects.toThrow());
    await app.close();

    expect(elapsed).toBeLessThan(500);
    expect(redis.status).toBe('end');
  });

  it('starts, gives up on commands and stops while Redis does not answer', async () => {
    const { app, redis } = await startApp(port);

    const elapsed = await millisecondsOf(() => expect(redis.get('key')).rejects.toThrow());
    await app.close();

    expect(elapsed).toBeLessThan(1500);
    expect(redis.status).toBe('end');
  }, 10_000);
});
