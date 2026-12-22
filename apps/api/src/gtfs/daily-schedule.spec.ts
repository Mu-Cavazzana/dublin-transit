import { lastDailyTime, retryDelayMs } from './daily-schedule';

describe('lastDailyTime', () => {
  const at = (now: string) => lastDailyTime(new Date(now)).toISOString();

  it('is 4:30 of today once that has passed', () => {
    expect(at('2026-12-22T04:30:00Z')).toBe('2026-12-22T04:30:00.000Z');
    expect(at('2026-12-22T23:59:00Z')).toBe('2026-12-22T04:30:00.000Z');
  });

  it('is 4:30 of yesterday before that', () => {
    expect(at('2026-12-22T04:29:59Z')).toBe('2026-12-21T04:30:00.000Z');
  });

  it('follows the clock of Dublin in summer', () => {
    // Half past midnight on 2 July in Dublin, still 1 July in UTC.
    expect(at('2027-07-01T23:30:00Z')).toBe('2027-07-01T03:30:00.000Z');
    expect(at('2027-07-02T03:30:00Z')).toBe('2027-07-02T03:30:00.000Z');
  });
});

describe('retryDelayMs', () => {
  it('doubles from 5 minutes up to 4 hours', () => {
    const minutes = [1, 2, 3, 4, 5, 6, 7, 100].map((failures) => retryDelayMs(failures) / 60_000);

    expect(minutes).toEqual([5, 10, 20, 40, 80, 160, 240, 240]);
  });
});
