import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeCaches } from '@/testing/fake-caches';
import {
  forgetAlert,
  forgetAllAlerts,
  keepAlert,
  type KeptAlert,
  readAlerts,
  subscribeAlerts,
} from './kept-alerts';

const NOW = new Date('2026-12-21T22:40:00Z');

const alert = (id: string, overrides: Partial<KeptAlert> = {}): KeptAlert => ({
  id,
  stopId: '8220DB000319',
  tripId: `trip-${id}`,
  scheduledArrival: '2026-12-21T22:55:00.000Z',
  walkMinutes: 5,
  ...overrides,
});

describe('kept alerts', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    vi.stubGlobal('caches', fakeCaches());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the alerts of this device until they are over', async () => {
    await keepAlert(alert('a'));
    await keepAlert(alert('b'));
    expect(await readAlerts()).toEqual([alert('a'), alert('b')]);

    await forgetAlert('a');
    expect(await readAlerts()).toEqual([alert('b')]);
  });

  it('has one alert for each bus: a new one takes the place of the old one', async () => {
    await keepAlert(alert('a'));
    await keepAlert(alert('b'));
    const changed = alert('c', { tripId: 'trip-a', walkMinutes: 8 });
    await keepAlert(changed);

    expect(await readAlerts()).toEqual([alert('b'), changed]);
  });

  it('forgets them all, for a server that no longer knows them', async () => {
    await keepAlert(alert('a'));
    await keepAlert(alert('b'));
    await forgetAllAlerts();

    expect(await readAlerts()).toEqual([]);
  });

  // The device can be offline when the notification goes out, and then nothing takes it out.
  it('forgets the ones of buses that are long gone', async () => {
    await keepAlert(alert('a'));
    await keepAlert(alert('b', { scheduledArrival: '2026-12-22T00:30:00.000Z' }));

    vi.setSystemTime('2026-12-22T00:54:59Z');
    expect(await readAlerts()).toHaveLength(2);

    vi.setSystemTime('2026-12-22T00:55:01Z');
    expect((await readAlerts()).map(({ id }) => id)).toEqual(['b']);
    vi.setSystemTime(NOW);
    expect((await readAlerts()).map(({ id }) => id)).toEqual(['b']);
  });

  it('tells every page and tab when they change', async () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeAlerts(onChange);

    await keepAlert(alert('a'));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    await forgetAlert('a');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));

    unsubscribe();
    await keepAlert(alert('b'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
