import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import type { PrismaService } from '../prisma/prisma.service';
import type { AlertPredictor } from './alert-predictor.service';
import { AlertWorkerService } from './alert-worker.service';
import type { PushClient } from './push.client';

function createWorker(environment: Env['NODE_ENV'] = 'production') {
  const findMany = jest.fn().mockResolvedValue([]);
  const worker = new AlertWorkerService(
    { get: () => environment } as unknown as ConfigService<Env, true>,
    { alert: { findMany } } as unknown as PrismaService,
    {} as AlertPredictor,
    {} as PushClient,
  );
  return { worker, findMany };
}

// What it does with each alert is in test/alerts.e2e-spec.ts.
describe('AlertWorkerService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

  it('looks at the alerts when the server starts, then every 30 seconds', async () => {
    const { worker, findMany } = createWorker();

    worker.onApplicationBootstrap();
    await advance(0);
    expect(findMany).toHaveBeenCalledTimes(1);

    await advance(29_999);
    expect(findMany).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('logs a check that fails, and goes on', async () => {
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { worker, findMany } = createWorker();
    findMany.mockRejectedValueOnce(new Error('The database is down'));

    worker.onApplicationBootstrap();
    await advance(30_000);

    expect(logError).toHaveBeenCalledWith(expect.stringContaining('The database is down'));
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('stops with the app, also during a check', async () => {
    const { worker, findMany } = createWorker();
    let finish: (alerts: []) => void = () => undefined;
    findMany.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    worker.onApplicationBootstrap();
    await advance(0);
    worker.onApplicationShutdown();
    finish([]);
    await advance(60_000);

    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('stays off in tests', async () => {
    const { worker, findMany } = createWorker('test');

    worker.onApplicationBootstrap();
    await advance(60_000);

    expect(findMany).not.toHaveBeenCalled();
  });
});
