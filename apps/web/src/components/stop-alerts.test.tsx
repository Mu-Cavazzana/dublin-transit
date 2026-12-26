import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_MS } from '@/hooks/use-stop-arrivals';
import type { Arrival, StopArrivals } from '@/lib/api';
import { forgetAlert, readAlerts } from '@/lib/kept-alerts';
import { fakePush, removeFakePush } from '@/testing/fake-push';
import { StopById } from './stop-view';

vi.mock('./stops-map', () => ({ StopsMap: () => null }));

const NOW = new Date('2026-12-21T22:40:00Z');
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();

const bus = (shortName: string, minutes: number, overrides: Partial<Arrival> = {}): Arrival => ({
  tripId: `trip-${shortName}`,
  route: { id: shortName, shortName, longName: null, type: 3 },
  headsign: 'Dún Laoghaire',
  direction: null,
  status: 'realtime',
  scheduledArrival: at(minutes),
  expectedArrival: at(minutes),
  delaySeconds: 0,
  minutes,
  noSignal: null,
  ...overrides,
});

const board = (arrivals: Arrival[]): StopArrivals => ({
  stop: {
    id: '8220DB000319',
    code: '319',
    name: 'Westmoreland Street',
    lat: 53.34622,
    lon: -6.25929,
    isStation: false,
  },
  luas: null,
  generatedAt: new Date().toISOString(),
  realtimeUpdatedAt: new Date().toISOString(),
  arrivals,
  nextScheduled: null,
});

const LUAS = { id: 'G', shortName: 'Green', longName: null, type: 0 };

/** A tram of a live forecast. */
const tram = (minutes: number, headsign = 'Brides Glen'): Arrival =>
  bus('Green', minutes, {
    tripId: null,
    route: LUAS,
    headsign,
    direction: 'outbound',
    scheduledArrival: null,
    delaySeconds: null,
  });

describe('time to leave alerts on the page of a stop', () => {
  let push: ReturnType<typeof fakePush>;
  let arrivals: Arrival[];
  let online: boolean;
  /** What the API answers to an alert that it refuses. */
  let refusal: string | null;
  let posted: { walkMinutes: number; tripId?: string }[];
  /** Set at a Luas stop. */
  let luas: StopArrivals['luas'];
  /** When the server expects the tram of each alert. The others are over. */
  let expected: Record<string, string>;
  let canceled: string[];

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOW);
    localStorage.clear();
    push = fakePush();
    arrivals = [bus('46A', 12), bus('145', 20)];
    online = true;
    refusal = null;
    posted = [];
    canceled = [];
    luas = null;
    expected = {};
    vi.stubGlobal('fetch', (url: string, { method, body }: RequestInit) => {
      const { pathname } = new URL(url);
      if (!online) return Promise.reject(new TypeError('Failed to fetch'));
      if (pathname === '/alerts/key') return Promise.resolve(Response.json({ publicKey: 'AAAA' }));
      if (method === 'POST') {
        if (refusal) {
          return Promise.resolve(Response.json({ message: refusal }, { status: 409 }));
        }
        posted.push(JSON.parse(body as string) as (typeof posted)[number]);
        return Promise.resolve(Response.json({ id: `alert-${posted.length}` }, { status: 201 }));
      }
      if (method === 'DELETE') {
        canceled.push(pathname.replace('/alerts/', ''));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (pathname.startsWith('/alerts/')) {
        const expectedArrival = expected[pathname.replace('/alerts/', '')];
        return Promise.resolve(
          expectedArrival
            ? Response.json({ expectedArrival })
            : Response.json({ message: 'This alert is over' }, { status: 404 }),
        );
      }
      return Promise.resolve(Response.json({ ...board(arrivals), luas }));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    removeFakePush();
    Reflect.deleteProperty(navigator, 'standalone');
  });

  /** Lets time pass, and what does not follow the fake clock, such as the messages of a tab. */
  async function settle(ms = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 5; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    });
  }

  async function renderStop() {
    render(<StopById stopId="8220DB000319" />);
    await settle();
  }

  async function click(name: string | RegExp) {
    fireEvent.click(screen.getByRole('button', { name }));
    await settle();
  }

  const chooseWalk = (minutes: number) =>
    fireEvent.change(screen.getByLabelText('Walk to the stop'), {
      target: { value: String(minutes) },
    });

  const nextBus = () => screen.getByRole('region', { name: /^Next: 46A/ });
  const sheet = () => screen.getByRole('dialog');

  it('reminds the user when to leave for the next bus', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);

    expect(sheet()).toHaveTextContent('Leave at 22:47');
    expect(sheet()).toHaveTextContent('in 7 min');
    await click('Remind me');

    expect(push.notification.requestPermission).toHaveBeenCalled();
    expect(posted).toEqual([
      expect.objectContaining({
        stopId: '8220DB000319',
        tripId: 'trip-46A',
        scheduledArrival: at(12),
        walkMinutes: 5,
      }),
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(nextBus()).toHaveTextContent('Leave at 22:47');
  });

  it('does the same for any of the others', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 145/);
    await click('Remind me');

    expect(posted[0].tripId).toBe('trip-145');
    expect(screen.getByRole('listitem')).toHaveTextContent('Leave at 22:55');
    expect(nextBus()).not.toHaveTextContent('Leave at');
  });

  it('counts the walk of the user, and starts from it the next time', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    chooseWalk(8);
    expect(sheet()).toHaveTextContent('Leave at 22:44');
    await click('Remind me');
    expect(posted[0].walkMinutes).toBe(8);

    await click(/^Remind me when to leave for the 145/);
    expect(screen.getByLabelText('Walk to the stop')).toHaveValue('8');
  });

  it('says when there is no time left for the walk', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    chooseWalk(12);

    expect(sheet()).toHaveTextContent('Too late for a 12 min walk');
    expect(screen.getByRole('button', { name: 'Remind me' })).toBeDisabled();
  });

  it('shows the alerts of this device when the page opens again', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');
    document.body.innerHTML = '';
    await renderStop();

    expect(nextBus()).toHaveTextContent('Leave at 22:47');
  });

  it('follows the live time of the bus', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');

    arrivals = [bus('46A', 12, { expectedArrival: at(15), delaySeconds: 180 })];
    await settle(REFRESH_MS);
    expect(nextBus()).toHaveTextContent('Leave at 22:50');

    arrivals = [bus('46A', 12, { expectedArrival: at(5), delaySeconds: -420 })];
    await settle(REFRESH_MS);
    expect(nextBus()).toHaveTextContent('Time to leave');
  });

  it('keeps the alert of a bus that loses its live signal, but takes no new ones', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');

    // The server goes by the last known delay too.
    const lost = (delaySeconds: number) => ({
      status: 'scheduled' as const,
      delaySeconds: null,
      noSignal: { lastSeenAt: at(-4), delaySeconds },
    });
    arrivals = [bus('46A', 12, lost(180)), bus('145', 20, lost(0))];
    await settle(REFRESH_MS);
    const box = screen.getByRole('region', { name: 'No live signal' });
    expect(within(box).getAllByRole('button')).toHaveLength(1);
    await click(/^Leave at 22:50 for the 46A/);

    expect(sheet()).toHaveTextContent('Arrives at 22:52 · No live signal · was 3 min late');
    await click('Cancel alert');
    expect(canceled).toEqual(['alert-1']);
    expect(within(box).queryByRole('button')).not.toBeInTheDocument();
  });

  it('changes the walk of an alert', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');

    await click(/^Leave at 22:47 for the 46A/);
    expect(screen.getByRole('button', { name: 'Update alert' })).toBeDisabled();
    chooseWalk(12);
    expect(sheet()).toHaveTextContent('Too late for a 12 min walk');
    chooseWalk(3);
    await click('Update alert');

    expect(posted.map(({ walkMinutes }) => walkMinutes)).toEqual([5, 3]);
    expect(nextBus()).toHaveTextContent('Leave at 22:49');
    expect((await readAlerts()).map(({ id }) => id)).toEqual(['alert-2']);
  });

  it('cancels an alert', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');

    await click(/^Leave at 22:47 for the 46A/);
    await click('Cancel alert');

    expect(canceled).toEqual(['alert-1']);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(nextBus()).not.toHaveTextContent('Leave at');
  });

  it('is ready for another alert once the notification arrived', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');

    // As the service worker does.
    await forgetAlert('alert-1');
    await settle();

    expect(nextBus()).not.toHaveTextContent('Leave at');
    expect(
      screen.getByRole('button', { name: /^Remind me when to leave for the 46A/ }),
    ).toBeVisible();
  });

  it('says why an alert could not be set, and stays open to try again', async () => {
    refusal = 'This device already has 5 alerts';
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Remind me');

    expect(within(sheet()).getByRole('alert')).toHaveTextContent(
      'This device already has 5 alerts.',
    );

    refusal = null;
    await click('Remind me');
    expect(nextBus()).toHaveTextContent('Leave at 22:47');
  });

  it('closes without an alert', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    await click('Close');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await click(/^Remind me when to leave for the 46A/);
    // The dark area around the sheet belongs to the dialog itself.
    fireEvent.click(sheet());
    await settle();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(posted).toEqual([]);
  });

  it('closes when the bus is gone', async () => {
    await renderStop();
    await click(/^Remind me when to leave for the 46A/);
    arrivals = [bus('145', 20)];
    await settle(REFRESH_MS);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('has no button', () => {
    const buttons = () => screen.queryAllByRole('button', { name: /^Remind me when to leave/ });

    it.each([
      ['a bus that leaves no time to walk', bus('46A', 1.9)],
      ['a cancelled bus', bus('46A', 12, { status: 'canceled' })],
      ['a bus that will not stop', bus('46A', 12, { status: 'skipped' })],
      ['a tram of the timetable', bus('Green', 12, { route: LUAS })],
    ])('for %s', async (_label, arrival) => {
      arrivals = [arrival];
      await renderStop();
      expect(buttons()).toHaveLength(0);
    });

    it('without a connection', async () => {
      await renderStop();
      expect(buttons()).toHaveLength(2);

      online = false;
      await settle(REFRESH_MS);
      expect(buttons()).toHaveLength(0);
    });
  });

  describe('for trams', () => {
    const nextTram = () => screen.getByRole('region', { name: /^Next: Green/ });
    const rows = () => screen.getAllByRole('listitem').map((row) => row.textContent);

    beforeEach(() => {
      luas = { code: 'RAN', line: 'green', source: 'forecast', message: null };
      arrivals = [tram(8), tram(12), tram(15, 'Sandyford'), tram(20)];
    });

    it('reminds the user when to leave for a tram of the live forecast', async () => {
      await renderStop();
      await click('Remind me when to leave for the Green tram to Brides Glen at 22:52');

      chooseWalk(12);
      expect(sheet()).toHaveTextContent('this tram is almost here');
      chooseWalk(5);
      expect(sheet()).toHaveTextContent('Leave at 22:47');
      expect(sheet()).toHaveTextContent('If the tram runs late or early');
      await click('Remind me');

      expect(posted).toEqual([
        {
          stopId: '8220DB000319',
          direction: 'outbound',
          headsign: 'Brides Glen',
          expectedArrival: at(12),
          walkMinutes: 5,
          subscription: expect.any(Object) as object,
        },
      ]);
      expect(nextTram()).not.toHaveTextContent('Leave at');
      expect(rows()).toEqual([
        expect.stringContaining('Leave at 22:47'),
        expect.not.stringContaining('Leave at'),
        expect.not.stringContaining('Leave at'),
      ]);
    });

    it('does the same for the next one', async () => {
      await renderStop();
      await click('Remind me when to leave for the Green tram to Brides Glen at 22:48');
      await click('Remind me');

      expect(nextTram()).toHaveTextContent('Leave at 22:43');
    });

    it('knows the tram again after a long delay, from the server', async () => {
      await renderStop();
      await click(/Brides Glen at 22:52$/);
      await click('Remind me');

      // The times of the page alone would now say that it is the tram before.
      expected = { 'alert-1': at(20) };
      arrivals = [tram(13), tram(20), tram(28)];
      await settle(REFRESH_MS);

      expect(nextTram()).not.toHaveTextContent('Leave at');
      expect(rows()).toEqual([
        expect.stringContaining('Leave at 22:55'),
        expect.not.stringContaining('Leave at'),
      ]);
    });

    it('is ready for another alert when the server no longer has it', async () => {
      await renderStop();
      await click(/Brides Glen at 22:52$/);
      await click('Remind me');
      await settle(REFRESH_MS);

      expect(await readAlerts()).toEqual([]);
      expect(screen.queryByText(/^Leave at/)).not.toBeInTheDocument();
    });

    it('changes and cancels an alert while the time of the tram moves', async () => {
      await renderStop();
      await click(/Brides Glen at 22:52$/);
      await click('Remind me');

      await click('Leave at 22:47 for the Green tram to Brides Glen at 22:52');
      expected = { 'alert-1': at(13) };
      arrivals = [tram(9), tram(13), tram(21)];
      await settle(REFRESH_MS);
      expect(sheet()).toHaveTextContent('Leave at 22:48');
      chooseWalk(3);
      await click('Update alert');

      expect(posted[1]).toMatchObject({ expectedArrival: at(13), walkMinutes: 3 });
      expect((await readAlerts()).map(({ id }) => id)).toEqual(['alert-2']);

      await click(/^Leave at 22:50/);
      await click('Cancel alert');
      expect(canceled).toEqual(['alert-2']);
      expect(screen.queryByText(/^Leave at/)).not.toBeInTheDocument();
    });

    it('keeps the focus on its button when a new forecast arrives', async () => {
      await renderStop();
      const button = screen.getByRole('button', { name: /Brides Glen at 22:52$/ });
      button.focus();
      arrivals = [tram(9), tram(13)];
      await settle(REFRESH_MS);

      expect(button).toHaveFocus();
      expect(button).toHaveAccessibleName(/Brides Glen at 22:53$/);
    });
  });

  describe('when this browser cannot get them', () => {
    const onIphone = (standalone: boolean) =>
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });

    /** The browser has no notifications at all. */
    function removePush() {
      vi.stubGlobal('Notification', undefined);
      Reflect.deleteProperty(window, 'Notification');
      vi.stubGlobal('isSecureContext', true);
    }

    it('explains that an iPhone needs the app on the Home Screen', async () => {
      removePush();
      onIphone(false);
      await renderStop();
      await click(/^Remind me when to leave for the 46A/);

      expect(sheet()).toHaveTextContent('Add to Home Screen');
      expect(screen.queryByRole('button', { name: 'Remind me' })).not.toBeInTheDocument();
    });

    it('explains that an old iPhone needs an update', async () => {
      removePush();
      onIphone(true);
      await renderStop();
      await click(/^Remind me when to leave for the 46A/);

      expect(sheet()).toHaveTextContent('iOS 16.4');
    });

    it('explains that the address needs HTTPS', async () => {
      removePush();
      vi.stubGlobal('isSecureContext', false);
      await renderStop();
      await click(/^Remind me when to leave for the 46A/);

      expect(sheet()).toHaveTextContent('HTTPS');
    });

    it('explains how to allow notifications after a refusal', async () => {
      push = fakePush({ answer: 'denied' });
      await renderStop();
      await click(/^Remind me when to leave for the 46A/);
      await click('Remind me');

      expect(sheet()).toHaveTextContent('Notifications are blocked');
      expect(posted).toEqual([]);
    });
  });
});
