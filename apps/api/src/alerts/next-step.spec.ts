import type { ArrivalPrediction } from '../arrivals/arrival-prediction';
import { nextStep } from './next-step';

const NOW = 100_000;
const minutes = (count: number) => count * 60;

/** A bus that arrives this many seconds from now. */
const arrivesIn = (
  seconds: number,
  status: ArrivalPrediction['status'] = 'realtime',
): ArrivalPrediction => ({ status, expectedTime: NOW + seconds, delay: null });

describe('nextStep', () => {
  it('waits while there is time', () => {
    expect(nextStep(arrivesIn(minutes(20)), 7, NOW)).toBe('wait');
  });

  it('tells the rider to leave when the walk takes as long as the bus', () => {
    expect(nextStep(arrivesIn(minutes(7)), 7, NOW)).toBe('leave');
  });

  // The next check comes 30 seconds later, and then it would be late.
  it('would rather be early than late', () => {
    expect(nextStep(arrivesIn(minutes(7) + 29), 7, NOW)).toBe('leave');
    expect(nextStep(arrivesIn(minutes(7) + 30), 7, NOW)).toBe('wait');
  });

  it('still tells the rider when the bus is suddenly much closer', () => {
    expect(nextStep(arrivesIn(minutes(2)), 7, NOW)).toBe('leave');
  });

  it.each(['canceled', 'skipped'] as const)('says at once that a bus is %s', (status) => {
    expect(nextStep(arrivesIn(minutes(60), status), 7, NOW)).toBe(status);
  });

  // For example when the server was off at the time to leave.
  it.each(['realtime', 'scheduled', 'canceled'] as const)(
    'gives up on a bus that is gone (%s)',
    (status) => {
      expect(nextStep(arrivesIn(-1, status), 7, NOW)).toBe('give up');
    },
  );
});
