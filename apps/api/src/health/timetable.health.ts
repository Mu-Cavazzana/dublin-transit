import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 24 * 3_600_000;
/** The daily import missed a day, and its next tries failed too. */
const MAX_CHECK_AGE_MS = 2 * DAY_MS;
/**
 * The feed changes much more often than this, so a source with nothing newer has stopped:
 * a copy of the feed can do that without giving an error.
 */
const MAX_TIMETABLE_AGE_MS = 30 * DAY_MS;

/**
 * Warns when the timetable gets old. It is never down, because the API still works: with an old
 * timetable, buses only go back to showing scheduled times.
 */
@Injectable()
export class TimetableHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly prisma: PrismaService,
  ) {}

  check<const TKey extends string>(key: TKey) {
    return this.healthIndicatorService
      .check(key)
      .attempt(() => this.findDates())
      .withSuccessData((dates) => dates)
      .withTimeout(1000)
      .degradedOnFailure();
  }

  /** When the timetable in use was imported and last checked, or an error when it is too old. */
  private async findDates() {
    const current = await this.prisma.gtfsImport.findFirst({
      where: { status: 'SUCCEEDED' },
      orderBy: { id: 'desc' },
      select: { startedAt: true, checkedAt: true },
    });
    if (!current) {
      throw new Error('No timetable was imported yet');
    }
    const { startedAt: importedAt, checkedAt } = current;
    if (!checkedAt) {
      throw new Error('The timetable has to be imported again');
    }
    if (Date.now() - checkedAt.getTime() > MAX_CHECK_AGE_MS) {
      throw new Error(`The last check for a new timetable was at ${checkedAt.toISOString()}`);
    }
    if (Date.now() - importedAt.getTime() > MAX_TIMETABLE_AGE_MS) {
      throw new Error(
        `The timetable is from ${importedAt.toISOString()}, and the source had no newer one since`,
      );
    }
    return { importedAt, checkedAt };
  }
}
