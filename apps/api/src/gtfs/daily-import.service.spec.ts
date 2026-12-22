import { Logger } from '@nestjs/common';
import { DailyImportService } from './daily-import.service';
import type { TimetableUpdaterService } from './timetable-updater.service';

const MINUTE = 60_000;

describe('DailyImportService', () => {
  const isDue = jest.fn<Promise<boolean>, []>();
  const update = jest.fn<Promise<void>, [{ onlyIfNew?: boolean }?]>();
  let daily: DailyImportService;
  let errors: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-22T04:30:00Z') });
    errors = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    isDue.mockReset().mockResolvedValue(true);
    update.mockReset().mockResolvedValue();
    daily = new DailyImportService({ isDue, update } as unknown as TimetableUpdaterService);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('updates the timetable when it is due, only if there is a new one', async () => {
    await daily.check();

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ onlyIfNew: true });
  });

  it('does nothing when it is not due', async () => {
    isDue.mockResolvedValue(false);

    await daily.check();

    expect(update).not.toHaveBeenCalled();
  });

  it('logs a failure and waits before it tries again', async () => {
    update.mockRejectedValueOnce(new Error('Download failed: 403'));

    await daily.check();
    expect(errors.mock.calls).toEqual([
      ['Could not update the timetable: Download failed: 403. Trying again in 5 minutes'],
    ]);

    jest.advanceTimersByTime(4 * MINUTE);
    await daily.check();
    expect(update).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(MINUTE);
    await daily.check();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('waits longer after each failure in a row, and starts over after a success', async () => {
    update.mockRejectedValue(new Error('offline'));
    await daily.check();
    jest.advanceTimersByTime(5 * MINUTE);
    await daily.check();
    expect(errors.mock.lastCall).toEqual([expect.stringContaining('in 10 minutes')]);

    update.mockResolvedValueOnce();
    jest.advanceTimersByTime(10 * MINUTE);
    await daily.check();
    await daily.check();
    expect(errors.mock.lastCall).toEqual([expect.stringContaining('in 5 minutes')]);
  });

  it('survives a database that is down', async () => {
    isDue.mockRejectedValue(new Error('no database'));

    await expect(daily.check()).resolves.toBeUndefined();

    expect(errors).toHaveBeenCalledTimes(1);
  });
});
