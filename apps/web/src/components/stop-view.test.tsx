import { act, render, screen, within } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_MS } from '@/hooks/use-stop-arrivals';
import type { Arrival, StopArrivals } from '@/lib/api';
import { readFavourites } from '@/lib/favourites';
import { StopView } from './stop-view';

// MapLibre needs WebGL, which jsdom does not have.
vi.mock('./stops-map', () => ({ StopsMap: () => null }));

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
  ...overrides,
});

const board = (arrivals: Arrival[]): StopArrivals => ({
  stop: {
    id: '8220DB000319',
    code: '319',
    name: 'Westmoreland Street',
    lat: 53.34622,
    lon: -6.25929,
  },
  luas: null,
  generatedAt: NOW.toISOString(),
  realtimeUpdatedAt: NOW.toISOString(),
  arrivals,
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

  it('lists the trams of a live Luas forecast', async () => {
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
    fetchMock.mockResolvedValue(
      Response.json({
        ...board([
          tram('outbound', 'Brides Glen', 2),
          tram('inbound', 'Broombridge', 4),
          tram('outbound', 'Brides Glen', 9),
        ]),
        luas: { code: 'RAN', line: 'green', message: 'Green Line services operating normally' },
      }),
    );
    await renderStop();

    const next = screen.getByRole('region', { name: /Next: Green to Brides Glen, 2 min/ });
    expect(within(next).getByText('Live')).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Broombridge');
    expect(rows[1]).toHaveTextContent('Brides Glen');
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
});
