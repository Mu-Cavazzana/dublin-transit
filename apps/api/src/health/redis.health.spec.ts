import { HealthIndicatorService } from '@nestjs/terminus';
import type Redis from 'ioredis';
import { RedisHealthIndicator } from './redis.health';

describe('RedisHealthIndicator', () => {
  const createIndicator = (ping: jest.Mock) =>
    new RedisHealthIndicator(new HealthIndicatorService(), { ping } as unknown as Redis);

  it('reports up when Redis answers PING', async () => {
    const indicator = createIndicator(jest.fn().mockResolvedValue('PONG'));

    const result = await indicator.pingCheck('redis');

    expect(result.redis.status).toBe('up');
  });

  it('reports down with the error message when PING fails', async () => {
    const indicator = createIndicator(jest.fn().mockRejectedValue(new Error('connection refused')));

    const result = await indicator.pingCheck('redis');

    expect(result.redis).toMatchObject({ status: 'down', message: 'connection refused' });
  });
});
