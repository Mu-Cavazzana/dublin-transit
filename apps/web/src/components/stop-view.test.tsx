import { act, cleanup, render, screen, within } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_MS } from '@/hooks/use-stop-arrivals';
import { REQUEST_TIMEOUT_MS, type Arrival, type StopArrivals, type StopSummary } from '@/lib/api';
import { readFavourites, removeFavourite, saveFavourite } from '@/lib/favourites';
import { StopView } from './stop-view';

// MapLibre needs WebGL, which jsdom does not have. The stand-in keeps the stops it was given.
const mapStops = vi.hoisted(() => [] as unknown[]);
vi.mock('./stops-map', () => ({
  StopsMap: ({ stops }: { stops: StopSummary[] }) => {
    mapStops.push(stops);
    return null;
  },
}));

const NOW = new Date('2026-12-21T22:40:00Z');
const at = (minutes: number, seconds = 0) =>
  new Date(NOW.getTime() + minutes * 60_000 + seconds * 1000).toISOString();

const arrival = (overrides: Partial<Arrival>): Arrival => ({
  tripId: 'T1',
  route: { id: 'R46A', shortName: '46A', longName: null, type: 3 },
  headsign: 'Dún Laoghaire',
  direction: null,
  status: 'realtime',
  scheduledArrival: at(2),
  expectedArrival: at(3, 57),
  delaySeconds: 117,
  minutes: 3,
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
  generatedAt: NOW.toISOString(),
  realtimeUpdatedAt: NOW.toISOString(),
  arrivals,
  nextScheduled: null,
});

const arrivals = [
  arrival({}),
  arrival({
    tripId: 'T2',
    route: { id: 'R145', shortName: '145', longName: null, type: 3 },
    headsign: 'Heuston Station',
    status: 'scheduled',
    delaySeconds: null,
    scheduledArrival: at(11),
    expectedArrival: at(11),
  }),
  arrival({
    tripId: 'T3',
    route: { id: 'R39A', shortName: '39A', longName: null, type: 3 },
    headsign: 'UCD Belfield',
    status: 'canceled',
    delaySeconds: null,
    scheduledArrival: at(19),
    expectedArrival: at(19),
  }),
];

/** The first bus after Christmas Day, when there are none. */
const onSaturday: StopArrivals['nextScheduled'] = {
  route: { id: 'E1', shortName: 'E1', longName: null, type: 3 },
  headsign: 'Northwood',
  scheduledArrival: '2026-12-26T09:05:00Z',
};

/** A request that never gets an answer: it only ends when the caller gives up. */
const hangingRequest = (_url: string, { signal }: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason));
  });

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function renderStop(id = '8220DB000319') {
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <StopView params={Promise.resolve({ id })} />
      </Suspense>,
    );
  });
}

describe('StopView', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOW);
    localStorage.clear();
    mapStops.length = 0;
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the next arrival as a countdown and lists the others', async () => {
    fetchMock.mockResolvedValue(Response.json(board(arrivals)));
    await renderStop();

    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
    const next = screen.getByRole('region', { name: /Next: 46A to Dún Laoghaire, 3 min/ });
    expect(within(next).getByText('3:57')).toBeInTheDocument();
    expect(within(next).getByText('Live · 2 min late')).toBeInTheDocument();

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Heuston Station');
    expect(rows[0]).toHaveTextContent('Scheduled');
    expect(rows[0]).toHaveTextContent('11min');
    expect(rows[1]).toHaveTextContent('Cancelled');
    expect(rows[1]).toHaveTextContent('22:59');
  });

  describe('with buses that have no live signal', () => {
    /** Due in some minutes by the timetable. Its last live time was five minutes ago, or never. */
    const lost = (shortName: string, minutes: number, delaySeconds: number | null = null) =>
      arrival({
        tripId: `${shortName}-${minutes}`,
        route: { id: `R${shortName}`, shortName, longName: null, type: 3 },
        headsign: `${shortName} terminus`,
        status: 'scheduled',
        scheduledArrival: at(minutes),
        expectedArrival: at(minutes),
        delaySeconds: null,
        noSignal: { lastSeenAt: delaySeconds === null ? null : at(-5), delaySeconds },
      });
    const box = () => screen.getByRole('region', { name: 'No live signal' });
    const show = async (...list: Arrival[]) => {
      fetchMock.mockImplementation(async () =>
        Response.json({ ...board(list), generatedAt: new Date().toISOString() }),
      );
      await renderStop();
    };

    it('says what is known about them, above the next bus to count on', async () => {
      await show(lost('4', 2, -600), lost('7', 3), arrival({}), lost('19', 21, 120));

      const [early, never, ...others] = within(box()).getAllByRole('listitem');
      expect(others).toEqual([]);
      expect(early).toHaveTextContent('4 terminus');
      expect(early).toHaveTextContent('22:42timetable');
      expect(early).toHaveTextContent('Last signal 5 min ago: 10 min early.');
      expect(early).toHaveTextContent('It may have already passed.');
      expect(never).toHaveTextContent('It should be on its way, but it is sending no signal.');
      expect(within(box()).queryByRole('button')).not.toBeInTheDocument();

      const next = screen.getByRole('region', { name: /Next: 46A/ });
      expect(box().compareDocumentPosition(next)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      // The ones after it stay in the list.
      const row = screen.getByText('19 terminus').closest('li');
      expect(row).toHaveTextContent('No live signal · was 2 min late');
      expect(row).toHaveTextContent('23:01timetable');
    });

    it('keeps them for ten minutes after their time', async () => {
      await show(lost('4', 1), arrival({ expectedArrival: at(30) }));

      await wait(6 * 60_000);
      expect(box()).toHaveTextContent('22:415 min ago');

      await wait(5 * 60_000);
      expect(screen.queryByRole('region', { name: 'No live signal' })).not.toBeInTheDocument();
    });

    it('does not promise another bus when they are the only ones', async () => {
      const answer = { ...board([lost('4', 2)]), nextScheduled: onSaturday };
      fetchMock.mockResolvedValue(Response.json(answer));
      await renderStop();

      expect(box()).toHaveTextContent('4 terminus');
      expect(screen.queryByRole('region', { name: /^Next:/ })).not.toBeInTheDocument();
      expect(
        screen.getByText('No other buses or trams in the next two hours.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Next scheduled' })).toHaveTextContent('Sat 26 Dec');
    });

    it('warns once about the whole page when there are no live times at all', async () => {
      const timetable = arrival({ status: 'scheduled', delaySeconds: null });
      fetchMock.mockResolvedValue(
        Response.json({ ...board([timetable]), realtimeUpdatedAt: null }),
      );
      await renderStop();

      expect(screen.getByRole('status')).toHaveTextContent(
        'No live times right now. The times below are from the timetable.',
      );
      expect(screen.queryByRole('region', { name: 'No live signal' })).not.toBeInTheDocument();
    });

    it('takes the arrivals that version 1.1 kept for normal ones', async () => {
      const kept = arrival({ status: 'scheduled', delaySeconds: null });
      Reflect.deleteProperty(kept, 'noSignal');
      await show(kept);

      expect(screen.getByRole('region', { name: /Next: 46A/ })).toHaveTextContent('Scheduled');
    });
  });

  it('credits the data and links to the details', async () => {
    fetchMock.mockResolvedValue(Response.json(board(arrivals)));
    await renderStop();

    expect(screen.getByText(/National Transport Authority/)).toHaveTextContent('“as is”');
    expect(screen.getByRole('link', { name: 'Credits and privacy' })).toHaveAttribute(
      'href',
      '/credits',
    );
  });

  describe('at a Luas stop', () => {
    const tram = (direction: 'inbound' | 'outbound', headsign: string, minutes: number) =>
      arrival({
        tripId: null,
        route: { id: 'GREEN', shortName: 'Green', longName: null, type: 0 },
        headsign,
        direction,
        scheduledArrival: null,
        expectedArrival: at(minutes),
        delaySeconds: null,
        minutes,
      });
    const ranelagh = (
      arrivals: Arrival[],
      message: string | null,
      source: 'forecast' | 'timetable' = 'forecast',
    ) =>
      Response.json({
        ...board(arrivals),
        stop: {
          id: '8220GA00074',
          code: '998027',
          name: 'Ranelagh',
          lat: 53.326,
          lon: -6.256,
          isStation: true,
        },
        luas: { code: 'RAN', line: 'green', source, message },
      });

    it('lists the trams of a live forecast by direction', async () => {
      fetchMock.mockResolvedValue(
        ranelagh(
          [
            tram('outbound', 'Brides Glen', 2),
            tram('inbound', 'Broombridge', 4),
            tram('outbound', 'Sandyford', 9),
          ],
          'Green Line services operating normally',
        ),
      );
      await renderStop('8220GA00074');

      expect(screen.getByText('Luas · Green line')).toBeInTheDocument();
      expect(screen.getByText('Green Line services operating normally')).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();

      const inbound = screen.getByRole('region', { name: 'Inbound' });
      expect(
        within(inbound).getByRole('region', { name: /Next: Green to Broombridge, 4 min/ }),
      ).toBeInTheDocument();
      expect(within(inbound).queryAllByRole('listitem')).toHaveLength(0);

      const outbound = screen.getByRole('region', { name: 'Outbound' });
      const next = within(outbound).getByRole('region', { name: /Next: Green to Brides Glen/ });
      expect(within(next).getByText('Live')).toBeInTheDocument();
      const rows = within(outbound).getAllByRole('listitem');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveTextContent('Sandyford');
    });

    it('says when a direction has no trams', async () => {
      fetchMock.mockResolvedValue(ranelagh([tram('outbound', 'Brides Glen', 2)], null));
      await renderStop('8220GA00074');

      const inbound = screen.getByRole('region', { name: 'Inbound' });
      expect(within(inbound).getByText('No trams forecast.')).toBeInTheDocument();
    });

    it('says that no trams are forecast when the live forecast is empty', async () => {
      fetchMock.mockResolvedValue(ranelagh([], 'Green Line: no service until 05:30.'));
      await renderStop('8220GA00074');

      expect(screen.getByText('No trams forecast.')).toBeInTheDocument();
      expect(screen.queryByText(/next two hours/)).not.toBeInTheDocument();
    });

    it('says when the next tram of the timetable is when the live forecast is empty', async () => {
      const answer = (await ranelagh([], null).json()) as StopArrivals;
      const route = { id: 'GREEN', shortName: 'Green', longName: null, type: 0 };
      const nextScheduled = { ...onSaturday, route, headsign: 'Brides Glen' };
      fetchMock.mockResolvedValue(Response.json({ ...answer, nextScheduled }));
      await renderStop('8220GA00074');

      const later = screen.getByRole('group', { name: 'Next scheduled' });
      expect(later).toHaveTextContent('Brides Glen');
      expect(later).toHaveTextContent('Sat 26 Dec');
    });

    it('keeps a tram that is due on the page until the next refresh', async () => {
      fetchMock
        .mockResolvedValueOnce(ranelagh([tram('outbound', 'Brides Glen', 0)], null))
        .mockImplementation(hangingRequest);
      await renderStop('8220GA00074');

      // The forecast is up to 20 seconds old and the page asks again after 30.
      await wait(50_000);

      expect(screen.getByRole('region', { name: /Next: Green to Brides Glen/ })).toBeVisible();
    });

    it('puts a disruption message in a box', async () => {
      const message = 'Red Line: no service between Heuston and The Point until 21:00.';
      fetchMock.mockResolvedValue(ranelagh([tram('outbound', 'Brides Glen', 2)], message));
      await renderStop('8220GA00074');

      expect(screen.getByRole('status')).toHaveTextContent(message);
    });

    it('shows the timetable as one list when the forecast is unavailable', async () => {
      fetchMock.mockResolvedValue(ranelagh(arrivals, null, 'timetable'));
      await renderStop('8220GA00074');

      expect(screen.queryByRole('region', { name: 'Inbound' })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Next arrivals' })).toBeInTheDocument();
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });
  });

  it('names the stop in the title of the page', async () => {
    document.title = 'Stop · Dublin Transit';
    fetchMock.mockResolvedValue(Response.json(board(arrivals)));
    await renderStop();
    expect(document.title).toBe('Westmoreland Street · Dublin Transit');

    // The next page may have the same title in the code, so it needs the original one back.
    cleanup();
    expect(document.title).toBe('Stop · Dublin Transit');
  });

  it.each([
    [{ code: '4495', isStation: true }, 'Station'],
    [{ code: null, isStation: false }, 'Stop'],
  ])('tells a station from a stop without a number (%j)', async (kind, label) => {
    const data = board(arrivals);
    fetchMock.mockResolvedValue(Response.json({ ...data, stop: { ...data.stop, ...kind } }));
    await renderStop();

    const heading = screen.getByRole('heading', { name: 'Westmoreland Street' });
    expect(heading.nextElementSibling).toHaveTextContent(new RegExp(`^${label}$`));
  });

  it('counts down every second', async () => {
    fetchMock.mockResolvedValue(Response.json(board(arrivals)));
    await renderStop();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(screen.getByText('3:54')).toBeInTheDocument();
  });

  it('refreshes the arrivals every 30 seconds', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(Response.json(board(arrivals))));
    await renderStop();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/stops/8220DB000319/arrivals');
  });

  it('keeps showing the last arrivals when a refresh fails', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(board(arrivals)))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await renderStop();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(screen.getByText(/Offline · updated 30 s ago/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
  });

  it('does not call old arrivals live', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(board(arrivals)))
      .mockRejectedValue(new TypeError('Failed to fetch'));
    await renderStop();

    await wait(REFRESH_MS);

    expect(screen.queryByText(/Live/)).not.toBeInTheDocument();
    expect(screen.getByText('Last known · 2 min late')).toBeInTheDocument();
  });

  it('does not say that nothing is coming when it cannot know', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(board([arrivals[0]])))
      .mockRejectedValue(new TypeError('Failed to fetch'));
    await renderStop();

    await wait(10 * 60_000);

    expect(screen.queryByText(/next two hours/)).not.toBeInTheDocument();
    expect(screen.getByText('No arrivals left from the last update.')).toBeInTheDocument();
  });

  it('gives up on a request without an answer and asks again', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(board(arrivals)))
      .mockImplementationOnce(hangingRequest)
      .mockImplementation(() => Promise.resolve(Response.json(board(arrivals))));
    await renderStop();

    await wait(REFRESH_MS + REQUEST_TIMEOUT_MS);
    expect(screen.getByText(/Offline · updated 45 s ago/)).toBeInTheDocument();

    await wait(REFRESH_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Updated 0 s ago')).toBeInTheDocument();
  });

  it('keeps the arrivals and asks again when the stop is missing for a moment', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(board(arrivals)))
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockImplementation(() => Promise.resolve(Response.json(board(arrivals))));
    await renderStop();

    await wait(REFRESH_MS);
    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
    expect(screen.getByText(/Offline/)).toBeInTheDocument();

    await wait(REFRESH_MS);
    expect(screen.getByText('Updated 0 s ago')).toBeInTheDocument();
  });

  it('asks again as soon as the connection is back', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json(board(arrivals)));
    await renderStop();
    expect(screen.getByRole('heading', { name: 'Could not load arrivals' })).toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
  });

  it('does not draw the map again every second', async () => {
    fetchMock.mockResolvedValue(Response.json(board(arrivals)));
    await renderStop();

    await wait(3000);

    expect(mapStops.length).toBeGreaterThan(1);
    expect(new Set(mapStops).size).toBe(1);
  });

  it('says when the stop does not exist', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 404 }));
    await renderStop('UNKNOWN');

    expect(screen.getByRole('heading', { name: 'Stop not found' })).toBeInTheDocument();
  });

  it('offers to try again when the first load fails', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json(board(arrivals)));
    await renderStop();

    await act(async () => {
      screen.getByRole('button', { name: 'Try again' }).click();
    });

    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
  });

  describe('without a connection from the start', () => {
    const offline = new TypeError('Failed to fetch');

    /** Opens the stop once with a connection, and again later without one. */
    async function openTwice(minutesLater: number, secondAnswer: () => Promise<Response>) {
      fetchMock.mockResolvedValueOnce(Response.json(board(arrivals)));
      await renderStop();
      cleanup();
      vi.setSystemTime(NOW.getTime() + minutesLater * 60_000);
      fetchMock.mockImplementation(secondAnswer);
      await renderStop();
    }

    it('shows the last arrivals of a saved stop', async () => {
      saveFavourite(board([]).stop);
      await openTwice(5, () => Promise.reject(offline));

      expect(screen.getByText('Offline · updated 5 min ago')).toBeInTheDocument();
      // The 46A left after four minutes, so the 145 in eleven is now the next one.
      expect(screen.getByRole('region', { name: /Next: 145 to Heuston/ })).toHaveTextContent(
        '6:00',
      );
      expect(screen.queryByText(/Live/)).not.toBeInTheDocument();
    });

    it('replaces them as soon as the connection is back', async () => {
      saveFavourite(board([]).stop);
      await openTwice(5, () => Promise.reject(offline));
      fetchMock.mockImplementation(() => Promise.resolve(Response.json(board(arrivals))));

      await act(async () => {
        window.dispatchEvent(new Event('online'));
      });

      expect(screen.getByText('Updated 0 s ago')).toBeInTheDocument();
    });

    it('keeps nothing about a stop that is not saved', async () => {
      await openTwice(5, () => Promise.reject(offline));

      expect(screen.getByRole('heading', { name: 'Could not load arrivals' })).toBeInTheDocument();
      expect(localStorage).toHaveLength(0);
    });

    it('stops keeping them once the stop is removed', async () => {
      saveFavourite(board([]).stop);
      fetchMock.mockImplementation(() => Promise.resolve(Response.json(board(arrivals))));
      await renderStop();

      removeFavourite('8220DB000319');
      await wait(REFRESH_MS);

      expect(Object.keys(localStorage)).toEqual(['dublin-transit:favourites']);
    });

    it('does not show them for a stop that no longer exists', async () => {
      saveFavourite(board([]).stop);
      await openTwice(5, () => Promise.resolve(new Response('{}', { status: 404 })));

      expect(screen.getByRole('heading', { name: 'Stop not found' })).toBeInTheDocument();
    });
  });

  it('shows the clock time for arrivals an hour or more away', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        board([
          arrival({ scheduledArrival: at(75), expectedArrival: at(75) }),
          arrival({ tripId: 'T9', scheduledArrival: at(95), expectedArrival: at(95) }),
        ]),
      ),
    );
    await renderStop();

    const next = screen.getByRole('region', { name: /Next: 46A/ });
    expect(within(next).getByText('23:55')).toBeInTheDocument();
    expect(within(next).getByText('expected')).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('00:15');
  });

  describe('with a filter by line', () => {
    const filter = () => screen.getByRole('group', { name: 'Show only one line' });
    const chip = (name: string) => within(filter()).getByRole('button', { name });
    const choose = (name: string) => act(async () => chip(name).click());
    const bus = (shortName: string, minutes: number) =>
      arrival({
        tripId: `${shortName}-${minutes}`,
        route: { id: `R${shortName}`, shortName, longName: null, type: 3 },
        headsign: `${shortName} terminus`,
        scheduledArrival: at(minutes),
        expectedArrival: at(minutes),
        delaySeconds: 0,
        minutes,
      });

    it('shows only the buses of a line, until the user wants all of them again', async () => {
      const buses = [bus('E1', 2), bus('16', 4), bus('E1', 9), bus('16', 14)];
      fetchMock.mockResolvedValue(Response.json(board(buses)));
      await renderStop();
      expect(within(filter()).getAllByRole('button')).toHaveLength(3);
      expect(chip('All')).toHaveAttribute('aria-pressed', 'true');

      await choose('16');

      expect(chip('16')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('All')).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('region', { name: /Next: 16 to 16 terminus, 4 min/ })).toBeVisible();
      expect(screen.getByRole('listitem')).toHaveTextContent('16 terminus');

      await choose('All');

      expect(screen.getByRole('region', { name: /Next: E1 to E1 terminus, 2 min/ })).toBeVisible();
      expect(screen.getAllByRole('listitem')).toHaveLength(3);
    });

    it('shows all of them again with a second tap on the same line', async () => {
      fetchMock.mockResolvedValue(Response.json(board([bus('E1', 2), bus('16', 4)])));
      await renderStop();

      await choose('16');
      await choose('16');

      expect(screen.getByRole('region', { name: /Next: E1/ })).toBeVisible();
    });

    it('finds the buses that the full list has no room for', async () => {
      const often = Array.from({ length: 40 }, (_, index) => bus('E1', index + 2));
      fetchMock.mockResolvedValue(Response.json(board([...often, bus('16', 90)])));
      await renderStop();
      expect(String(fetchMock.mock.calls[0][0])).toContain('limit=200');
      // The next one, and 14 more.
      expect(screen.getAllByRole('listitem')).toHaveLength(14);

      await choose('16');

      expect(screen.getByRole('region', { name: /Next: 16 to 16 terminus, 90 min/ })).toBeVisible();
    });

    it('stays on the line after its last bus, and says that there are no more', async () => {
      fetchMock.mockResolvedValueOnce(Response.json(board([bus('16', 1), bus('E1', 20)])));
      fetchMock.mockImplementation(() => Promise.resolve(Response.json(board([bus('E1', 20)]))));
      await renderStop();
      await choose('16');

      await wait(3 * 60_000);

      expect(screen.getByText('No 16 in the next two hours.')).toBeInTheDocument();
      expect(screen.queryByText('E1 terminus')).not.toBeInTheDocument();
      const names = within(filter())
        .getAllByRole('button')
        .map((button) => button.textContent);
      expect(names).toEqual(['All', '16', 'E1']);
      expect(chip('16')).toHaveAttribute('aria-pressed', 'true');
    });

    it('does not offer another line as the next one', async () => {
      fetchMock.mockResolvedValueOnce(Response.json(board([bus('16', 1), bus('E1', 2)])));
      fetchMock.mockImplementation(() =>
        Promise.resolve(Response.json({ ...board([]), nextScheduled: onSaturday })),
      );
      await renderStop();
      await choose('16');

      await wait(4 * 60_000);
      expect(screen.queryByRole('group', { name: 'Next scheduled' })).not.toBeInTheDocument();

      await choose('All');
      expect(screen.getByRole('group', { name: 'Next scheduled' })).toHaveTextContent('E1');
    });

    it('is not there when the stop has a single line', async () => {
      fetchMock.mockResolvedValue(Response.json(board([bus('16', 4), bus('16', 14)])));
      await renderStop();

      expect(screen.queryByRole('group', { name: 'Show only one line' })).not.toBeInTheDocument();
    });
  });

  it('saves the stop to favourites and removes it again', async () => {
    fetchMock.mockResolvedValue(Response.json(board(arrivals)));
    await renderStop();

    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveAttribute('aria-pressed', 'false');

    await act(async () => save.click());
    expect(screen.getByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true');
    expect(readFavourites()).toEqual([
      {
        id: '8220DB000319',
        code: '319',
        name: 'Westmoreland Street',
        lat: 53.34622,
        lon: -6.25929,
      },
    ]);

    await act(async () => screen.getByRole('button', { name: 'Saved' }).click());
    expect(readFavourites()).toEqual([]);
  });

  it('says when nothing is coming', async () => {
    fetchMock.mockResolvedValue(Response.json(board([])));
    await renderStop();

    expect(screen.getByText('No buses or trams in the next two hours.')).toBeInTheDocument();
  });

  it('says when the next bus is after hours or days without any', async () => {
    fetchMock.mockResolvedValue(Response.json({ ...board([]), nextScheduled: onSaturday }));
    await renderStop();

    const later = screen.getByRole('group', { name: 'Next scheduled' });
    expect(later).toHaveTextContent('E1');
    expect(later).toHaveTextContent('Northwood');
    expect(later).toHaveTextContent('09:05');
    expect(later).toHaveTextContent('Sat 26 Dec');
  });

  it('says when the next bus is if the ones on the list are cancelled', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ ...board([arrivals[2]]), nextScheduled: onSaturday }),
    );
    await renderStop();

    expect(screen.getByRole('listitem')).toHaveTextContent('Cancelled');
    expect(screen.getByRole('group', { name: 'Next scheduled' })).toHaveTextContent('09:05');
  });
});
