import { HealthIndicatorService } from '@nestjs/terminus';
import type { PrismaService } from '../prisma/prisma.service';
import { TimetableHealthIndicator } from './timetable.health';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms);

describe('TimetableHealthIndicator', () => {
  const findFirst = jest.fn();
  const check = async () => {
    const prisma = { gtfsImport: { findFirst } } as unknown as PrismaService;
    const indicator = new TimetableHealthIndicator(new HealthIndicatorService(), prisma);
    return (await indicator.check('timetable')).timetable;
  };

  beforeEach(() => jest.useFakeTimers({ now: NOW, doNotFake: ['performance'] }));

  afterEach(() => jest.useRealTimers());

  it('is up while a new timetable is looked for every day', async () => {
    findFirst.mockResolvedValue({ startedAt: ago(20 * DAY), checkedAt: ago(47 * HOUR) });

    expect(await check()).toMatchObject({
      status: 'up',
      importedAt: ago(20 * DAY),
      checkedAt: ago(47 * HOUR),
    });
  });

  it.each([
    ['nothing was imported yet', null, 'No timetable was imported yet'],
    [
      'the last check is more than two days old',
      { startedAt: ago(3 * DAY), checkedAt: ago(2 * DAY + 1) },
      'The last check for a new timetable was at 2026-12-20T11:59:59.999Z',
    ],
    [
      'a migration asked for a new import',
      { startedAt: ago(HOUR), checkedAt: null },
      'The timetable has to be imported again',
    ],
    [
      'the source had nothing new for more than 30 days',
      { startedAt: ago(30 * DAY + 1), checkedAt: ago(HOUR) },
      'The timetable is from 2026-11-22T11:59:59.999Z, and the source had no newer one since',
    ],
  ])('is degraded when %s', async (_case, current, message) => {
    findFirst.mockResolvedValue(current);

    expect(await check()).toMatchObject({ status: 'degraded', message });
  });

  it('is degraded, not down, when the database fails', async () => {
    findFirst.mockRejectedValue(new Error('connection refused'));

    expect(await check()).toMatchObject({ status: 'degraded', message: 'connection refused' });
  });
});
