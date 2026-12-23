import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeCaches } from '@/testing/fake-caches';
import {
  forgetAlert,
  forgetAllAlerts,
  keepAlert,
  type KeptAlert,
  readAlerts,
  subscribeAlerts,
  updateAlert,
} from './kept-alerts';

const NOW = new Date('2026-12-21T22:40:00Z');

const alert = (id: string, scheduledArrival = '2026-12-21T22:55:00.000Z'): KeptAlert => ({
  id,
  stopId: '8220DB000319',
  tripId: `trip-${id}`,
  scheduledArrival,
  walkMinutes: 5,
});
const tramAlert = (id: string, expectedArrival = '2026-12-21T22:55:00.000Z'): KeptAlert => ({
  id,
  stopId: '8220GA00074',
  direction: 'outbound',
  headsign: 'Brides Glen',
  expectedArrival,
  walkMinutes: 5,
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

  it('takes out the one that a new alert replaces', async () => {
    await keepAlert(alert('a'));
    await keepAlert(alert('b'));
    await keepAlert(alert('c'), 'a');

    expect(await readAlerts()).toEqual([alert('b'), alert('c')]);
  });

  it('changes an alert, unless it is over by now', async () => {
    await keepAlert(tramAlert('a'));
    const moved = tramAlert('a', '2026-12-21T22:58:00.000Z');
    await updateAlert(moved);
    expect(await readAlerts()).toEqual([moved]);

    await forgetAlert('a');
    await updateAlert(moved);
    expect(await readAlerts()).toEqual([]);
  });

  it('forgets them all, for a server that no longer knows them', async () => {
    await keepAlert(alert('a'));
    await keepAlert(alert('b'));
    await forgetAllAlerts();

    expect(await readAlerts()).toEqual([]);
  });

  // The device can be offline when the notification goes out, and then nothing takes it out.
  it('forgets the ones of buses and trams that are long gone', async () => {
    await keepAlert(alert('a'));
    await keepAlert(tramAlert('t'));
    await keepAlert(alert('b', '2026-12-22T00:30:00.000Z'));

    vi.setSystemTime('2026-12-22T00:54:59Z');
    expect(await readAlerts()).toHaveLength(3);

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
