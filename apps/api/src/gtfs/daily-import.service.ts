import { Injectable, Logger } from '@nestjs/common';
import { retryDelayMs } from './daily-schedule';
import { TimetableUpdaterService } from './timetable-updater.service';

/**
 * Keeps the timetable up to date, one step at a time: check() has to be called every minute or
 * so. There is no long timer on purpose, because it would stop while the computer sleeps.
 */
@Injectable()
export class DailyImportService {
  private readonly logger = new Logger(DailyImportService.name);
  /** Failures in a row. */
  private failures = 0;
  private retryAt = 0;

  constructor(private readonly updater: TimetableUpdaterService) {}

  /** Updates the timetable if it is time to. Errors are logged, never thrown. */
  async check(): Promise<void> {
    if (Date.now() < this.retryAt) {
      return;
    }
    try {
      if (await this.updater.isDue()) {
        await this.updater.update({ onlyIfNew: true });
      }
      this.failures = 0;
    } catch (error) {
      this.failures += 1;
      const delay = retryDelayMs(this.failures);
      this.retryAt = Date.now() + delay;
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Could not update the timetable: ${reason}. Trying again in ${delay / 60_000} minutes`,
      );
    }
  }
}
