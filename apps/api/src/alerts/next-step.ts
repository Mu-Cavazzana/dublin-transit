import type { ArrivalPrediction } from '../arrivals/arrival-prediction';

/** How often the server looks at each bus again. */
export const CHECK_INTERVAL_SECONDS = 30;

/** What to do with an alert now: send one of the messages, wait or forget it. */
export type NextStep = 'leave' | 'canceled' | 'skipped' | 'wait' | 'give up';

/** When to leave for a bus, in seconds since the Unix epoch. */
export const leaveTime = (expectedTime: number, walkMinutes: number) =>
  expectedTime - walkMinutes * 60;

export function nextStep(
  { status, expectedTime }: ArrivalPrediction,
  walkMinutes: number,
  now: number,
): NextStep {
  if (expectedTime < now) {
    return 'give up';
  }
  if (status === 'canceled' || status === 'skipped') {
    return status;
  }
  // By the next check it would be too late.
  return leaveTime(expectedTime, walkMinutes) < now + CHECK_INTERVAL_SECONDS ? 'leave' : 'wait';
}
