import { addDays, localDateAt, serviceDayStart } from '../arrivals/service-day';

/** When the daily import runs, in seconds after midnight in Dublin: 4:30, when few buses run. */
const DAILY_TIME_SECONDS = 4.5 * 3600;

const FIRST_RETRY_MINUTES = 5;
const MAX_RETRY_MINUTES = 4 * 60;

/** The last time the daily import had to run, today or yesterday. */
export function lastDailyTime(now: Date): Date {
  const nowSeconds = now.getTime() / 1000;
  const today = localDateAt(nowSeconds);
  // An hour off on the two days a year when the clocks change, which does no harm.
  const time = serviceDayStart(today) + DAILY_TIME_SECONDS;
  return new Date(
    (time <= nowSeconds ? time : serviceDayStart(addDays(today, -1)) + DAILY_TIME_SECONDS) * 1000,
  );
}

/**
 * How long to wait after a number of failures in a row. The first waits are short, because the
 * network may only be starting, and the next ones do not insist on a server that refuses.
 */
export function retryDelayMs(failures: number): number {
  return Math.min(FIRST_RETRY_MINUTES * 2 ** (failures - 1), MAX_RETRY_MINUTES) * 60_000;
}
