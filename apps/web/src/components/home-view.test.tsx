import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_MS } from '@/hooks/use-stop-arrivals';
import { AREA_DELAY_MS } from '@/hooks/use-stops-in-area';
import type { Arrival, StopArrivals, StopSummary } from '@/lib/api';
import { readFavourites, saveFavourite } from '@/lib/favourites';
import type { LngLat } from '@/lib/geo';
import { HomeView } from './home-view';
import type { MapView } from './stops-map';

const westmoreland: StopSummary = {
  id: '8220DB000319',
  code: '319',
  name: 'Westmoreland Street',
  lat: 53.34622,
  lon: -6.25929,
  isStation: false,
  luas: null,
};
const astonQuay: StopSummary = {
  id: '8220DB000325',
  code: '325',
  name: 'Aston Quay',
  lat: 53.3467,
  lon: -6.2599,
  isStation: false,
  luas: null,
};

const cityView: MapView = {
  southWest: [-6.265, 53.344],
  northEast: [-6.255, 53.35],
  centre: [-6.26, 53.347],
  zoom: 16,
};

// A stand-in for the MapLibre map: buttons that report a view or a picked stop.
vi.mock('./stops-map', () => ({
  StopsMap: ({
    stops,
    onSelect,
    onViewChange,
    initialCentre,
  }: {
    stops: StopSummary[];
    onSelect: (stop: StopSummary) => void;
    onViewChange: (view: MapView) => void;
    initialCentre?: LngLat;
  }) => (
    <div data-testid="map" data-centre={initialCentre?.join()}>
      <button type="button" onClick={() => onViewChange(cityView)}>
        Show the city centre
      </button>
      <button type="button" onClick={() => onViewChange({ ...cityView, zoom: 11 })}>
        Zoom out
      </button>
      <button type="button" onClick={() => onViewChange({ ...cityView, northEast: [-6.2, 53.4] })}>
        Move the map
      </button>
      {stops.map((stop) => (
        <button key={stop.id} type="button" onClick={() => onSelect(stop)}>
          Map pin {stop.name}
        </button>
      ))}
    </div>
  ),
}));

const NOW = new Date('2026-12-21T22:40:00Z');

function respond(url: string) {
  if (url.includes('/stops?bbox=')) {
    return Response.json({ stops: [westmoreland, astonQuay], truncated: false });
  }
  if (url.includes('/arrivals')) {
    return Response.json({
      stop: { ...westmoreland },
      luas: null,
      generatedAt: NOW.toISOString(),
      realtimeUpdatedAt: NOW.toISOString(),
      arrivals: [
        {
          tripId: 'T1',
          route: { id: 'E2', shortName: 'E2', longName: null, type: 3 },
          headsign: 'Harristown',
          direction: null,
          status: 'realtime',
          scheduledArrival: '2026-12-21T22:49:00Z',
          expectedArrival: '2026-12-21T22:52:00Z',
          delaySeconds: 180,
          minutes: 12,
          noSignal: null,
        },
        {
          tripId: 'T2',
          route: { id: 'F2', shortName: 'F2', longName: null, type: 3 },
          headsign: 'Charlestown',
          direction: null,
          status: 'canceled',
          scheduledArrival: '2026-12-21T22:55:00Z',
          expectedArrival: '2026-12-21T22:55:00Z',
          delaySeconds: null,
          minutes: 15,
          noSignal: null,
        },
      ],
      nextScheduled: null,
    });
  }
  return new Response('{}', { status: 404 });
}

async function flush(ms = AREA_DELAY_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('HomeView', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOW);
    localStorage.clear();
    fetchMock = vi.fn((url: string) => Promise.resolve(respond(url)));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lists the stops in the part of the map on screen', async () => {
    render(<HomeView />);

    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    await flush();

    expect(String(fetchMock.mock.calls[0][0])).toContain(
      '/stops?bbox=-6.26500%2C53.34400%2C-6.25500%2C53.35000',
    );
    const list = screen.getByRole('heading', { name: 'Stops on the map' }).parentElement!;
    expect(within(list).getByRole('button', { name: /Westmoreland Street/ })).toHaveTextContent(
      'Stop 319',
    );
    expect(within(list).getByRole('button', { name: /Aston Quay/ })).toBeInTheDocument();
  });

  it('opens the map where it was on the last visit', () => {
    const { unmount } = render(<HomeView />);
    expect(screen.getByTestId('map')).not.toHaveAttribute('data-centre');
    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    unmount();

    render(<HomeView />);

    expect(screen.getByTestId('map')).toHaveAttribute('data-centre', cityView.centre.join());
  });

  it('asks to zoom in instead of loading a whole region', async () => {
    render(<HomeView />);

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await flush();

    expect(screen.getByText('Zoom in on the map to see its stops.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('previews a stop picked on the map with its next arrivals', async () => {
    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    await flush();

    fireEvent.click(screen.getByRole('button', { name: 'Map pin Westmoreland Street' }));
    await flush(0);

    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
    const arrivals = screen.getAllByRole('listitem');
    // The cancelled trip is left out of the preview.
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]).toHaveTextContent('E2');
    expect(arrivals[0]).toHaveTextContent('12 min');
    expect(arrivals[0]).toHaveTextContent('Live');
    expect(screen.getByRole('link', { name: 'See all arrivals' })).toHaveAttribute(
      'href',
      '/stops/8220DB000319',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close stop' }));
    expect(screen.getByRole('heading', { name: 'Catch your bus' })).toBeInTheDocument();
  });

  describe('for keyboards and screen readers', () => {
    const row = () => {
      const list = screen.getByRole('heading', { name: 'Stops on the map' }).parentElement!;
      return within(list).getByRole('button', { name: /Aston Quay/ });
    };

    beforeEach(async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
    });

    it('moves the focus to the stop that opens, and back to its row', async () => {
      row().focus();
      fireEvent.click(row());
      await flush(0);
      expect(screen.getByRole('heading', { name: 'Aston Quay' })).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Close stop' }));
      expect(row()).toHaveFocus();
    });

    it('moves the focus to the top when the stop is not in the list any more', async () => {
      fireEvent.click(row());
      await flush(0);
      fetchMock.mockResolvedValue(Response.json({ stops: [westmoreland], truncated: false }));
      fireEvent.click(screen.getByRole('button', { name: 'Move the map' }));
      await flush();

      fireEvent.click(screen.getByRole('button', { name: 'Close stop' }));
      expect(screen.getByRole('heading', { name: 'Catch your bus' })).toHaveFocus();
    });

    it('leaves the focus alone when the page opens', () => {
      expect(screen.getByRole('heading', { name: 'Catch your bus' })).not.toHaveFocus();
    });
  });

  describe('with the sheet down', () => {
    const showMap = () => screen.getByRole('button', { name: 'Show more of the map' });
    const showList = () => screen.getByRole('button', { name: 'Show the list of stops' });

    it('goes down and up with the handle, for those who cannot drag', () => {
      render(<HomeView />);

      fireEvent.click(showMap());
      expect(screen.queryByRole('button', { name: 'Show more of the map' })).toBeNull();

      fireEvent.click(showList());
      expect(showMap()).toBeInTheDocument();
    });

    it('says on the map why it has no stops', async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
      await flush();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();

      fireEvent.click(showMap());

      expect(screen.getByRole('status')).toHaveTextContent('Zoom in on the map to see its stops.');
    });

    it('comes up for a stop and goes back down after it', async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
      fireEvent.click(showMap());

      fireEvent.click(screen.getByRole('button', { name: 'Map pin Aston Quay' }));
      await flush(0);
      expect(screen.getByRole('heading', { name: 'Aston Quay' })).toHaveFocus();
      expect(showMap()).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Close stop' }));
      expect(showList()).toBeInTheDocument();
      // The row of the stop cannot be seen, so the focus does not go there.
      expect(screen.getByRole('link', { name: 'Find a stop' })).toHaveFocus();
    });

    it('closes the stop when its sheet goes down', async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Map pin Aston Quay' }));
      await flush(0);

      fireEvent.click(showMap());

      expect(screen.queryByRole('heading', { name: 'Aston Quay' })).not.toBeInTheDocument();
      expect(showList()).toBeInTheDocument();
    });

    it('comes up to explain that location is turned off', async () => {
      vi.stubGlobal('navigator', {
        geolocation: {
          getCurrentPosition: (
            _success: PositionCallback,
            failure: (error: Partial<GeolocationPositionError>) => void,
          ) => failure({ code: 1, PERMISSION_DENIED: 1 }),
        },
      });
      render(<HomeView />);
      fireEvent.click(showMap());

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Nearby' }));
      });

      expect(showMap()).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Location is turned off');
    });
  });

  it('lists saved stops with their next bus', async () => {
    saveFavourite(westmoreland);
    render(<HomeView />);
    await flush(0);

    const saved = screen.getByRole('heading', { name: 'Saved' }).parentElement!;
    const link = within(saved).getByRole('link', { name: /Westmoreland Street/ });
    expect(link).toHaveAttribute('href', '/stops/8220DB000319');
    expect(link).toHaveTextContent('Stop 319 · E2 Harristown');
    expect(link).toHaveTextContent('12 min');
    expect(link).toHaveTextContent('Live');
  });

  describe('with a bus that has no live signal', () => {
    /** The answer of the API, with the first bus of the list without a signal. */
    const answer = async (url: string, keep: number) => {
      const response = respond(url);
      if (!url.includes('/arrivals')) return response;
      const data = (await response.json()) as StopArrivals;
      const lost: Arrival = {
        ...data.arrivals[0],
        tripId: 'T0',
        route: { id: 'H1', shortName: 'H1', longName: null, type: 3 },
        status: 'scheduled',
        scheduledArrival: '2026-12-21T22:43:00Z',
        expectedArrival: '2026-12-21T22:43:00Z',
        delaySeconds: null,
        noSignal: { lastSeenAt: null, delaySeconds: null },
      };
      return Response.json({ ...data, arrivals: [lost, ...data.arrivals.slice(0, keep)] });
    };

    it('shows the next bus to count on for a saved stop', async () => {
      fetchMock.mockImplementation((url: string) => answer(url, 2));
      saveFavourite(westmoreland);
      render(<HomeView />);
      await flush(0);

      const link = screen.getByRole('link', { name: /Westmoreland Street/ });
      expect(link).toHaveTextContent('Stop 319 · E2 Harristown');
      expect(link).toHaveTextContent('Live');
    });

    it('says so for a saved stop without any other bus', async () => {
      fetchMock.mockImplementation((url: string) => answer(url, 0));
      saveFavourite(westmoreland);
      render(<HomeView />);
      await flush(0);

      const link = screen.getByRole('link', { name: /Westmoreland Street/ });
      expect(link).toHaveTextContent('Stop 319 · H1 Harristown');
      expect(link).toHaveTextContent('22:43No signal');
    });

    it('says so in the preview', async () => {
      fetchMock.mockImplementation((url: string) => answer(url, 2));
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Map pin Westmoreland Street' }));
      await flush(0);

      expect(screen.getByText('No signal').closest('li')).toHaveTextContent('H122:43No signal');
      expect(screen.getByText('Live').closest('li')).toHaveTextContent('E212 min');
    });
  });

  describe('at a stop without buses for hours or days', () => {
    beforeEach(() => {
      fetchMock.mockImplementation(async (url: string) => {
        const response = respond(url);
        if (!url.includes('/arrivals')) return response;
        const nextScheduled = {
          route: { id: 'E1', shortName: 'E1', longName: null, type: 3 },
          headsign: 'Northwood',
          scheduledArrival: '2026-12-26T09:05:00Z',
        };
        return Response.json({ ...(await response.json()), arrivals: [], nextScheduled });
      });
    });

    it('says when the next one is for a saved stop', async () => {
      saveFavourite(westmoreland);
      render(<HomeView />);
      await flush(0);

      const link = screen.getByRole('link', { name: /Westmoreland Street/ });
      expect(link).toHaveTextContent('Stop 319 · E1 Northwood');
      expect(link).toHaveTextContent('09:05');
      expect(link).toHaveTextContent('Sat 26 Dec');
    });

    it('says when the next one is in the preview', async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Map pin Westmoreland Street' }));
      await flush(0);

      expect(screen.getByText('No buses or trams in the next two hours.')).toBeInTheDocument();
      const later = screen.getByRole('group', { name: 'Next scheduled' });
      expect(later).toHaveTextContent('Northwood');
      expect(later).toHaveTextContent('09:05');
      expect(later).toHaveTextContent('Sat 26 Dec');
    });
  });

  describe('without a connection', () => {
    const goOffline = () => fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    it('does not call the old arrivals of a saved stop live', async () => {
      saveFavourite(westmoreland);
      render(<HomeView />);
      await flush(0);
      goOffline();

      await flush(REFRESH_MS);

      const link = screen.getByRole('link', { name: /Westmoreland Street/ });
      expect(link).toHaveTextContent('E2 Harristown');
      expect(link).toHaveTextContent('Offline');
      expect(link).not.toHaveTextContent('Live');
    });

    it('does not say that nothing is coming to a saved stop', async () => {
      saveFavourite(westmoreland);
      render(<HomeView />);
      await flush(0);
      goOffline();

      await flush(20 * 60_000);

      const link = screen.getByRole('link', { name: /Westmoreland Street/ });
      expect(link).toHaveTextContent('Stop 319 · Offline');
    });

    it('says when the arrivals of a saved stop never loaded', async () => {
      saveFavourite(westmoreland);
      goOffline();
      render(<HomeView />);
      await flush(0);

      const link = screen.getByRole('link', { name: /Westmoreland Street/ });
      expect(link).toHaveTextContent('Stop 319 · Could not load arrivals');
    });

    it('does not call the old arrivals in the preview live', async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Map pin Westmoreland Street' }));
      await flush(0);
      goOffline();

      await flush(REFRESH_MS);

      const [first] = screen.getAllByRole('listitem');
      expect(first).toHaveTextContent('E2');
      expect(first).toHaveTextContent('Offline');
      expect(first).not.toHaveTextContent('Live');
    });

    it('says when the stops of a new part of the map did not load', async () => {
      render(<HomeView />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
      await flush();
      goOffline();

      fireEvent.click(screen.getByRole('button', { name: 'Move the map' }));
      await flush();

      expect(screen.getByText(/Could not load the stops/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Stop 319/ })).not.toBeInTheDocument();
    });
  });

  it('says that a saved stop is a station once its arrivals load', async () => {
    saveFavourite({ ...westmoreland, code: '4495' });
    fetchMock.mockImplementation(async (url: string) => {
      const data = await respond(url).json();
      return Response.json({ ...data, stop: { ...data.stop, code: '4495', isStation: true } });
    });
    render(<HomeView />);
    await flush(0);

    expect(screen.getByRole('link', { name: /Westmoreland Street/ })).toHaveTextContent(
      'Station · E2 Harristown',
    );
  });

  it('says when a saved stop is not in the timetable', async () => {
    saveFavourite({ ...westmoreland, id: 'GONE' });
    fetchMock.mockResolvedValue(new Response('{}', { status: 404 }));
    render(<HomeView />);
    await flush(0);

    expect(screen.getByRole('link', { name: /Westmoreland Street/ })).toHaveTextContent(
      'Stop 319 · Not in the timetable',
    );
  });

  it('says that no trams are forecast at a Luas stop', async () => {
    saveFavourite(westmoreland);
    fetchMock.mockImplementation(async (url: string) => {
      const response = respond(url);
      if (!url.includes('/arrivals')) return response;
      return Response.json({
        ...((await response.json()) as object),
        luas: { code: 'WES', line: 'green', source: 'forecast', message: null },
        arrivals: [],
      });
    });
    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    await flush();

    expect(screen.getByRole('link', { name: /Westmoreland Street/ })).toHaveTextContent(
      'Luas · Green line · No trams forecast',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Map pin Westmoreland Street' }));
    await flush(0);
    expect(screen.getByText('No trams forecast.')).toBeInTheDocument();
  });

  it('says when the map cannot show every stop on screen', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ stops: [westmoreland], truncated: true })),
    );
    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    await flush();

    expect(screen.getByText('Too many stops to show. Zoom in to see them all.')).toBeVisible();
    expect(screen.getByRole('button', { name: /Stop 319/ })).toBeInTheDocument();
  });

  it('suggests saving stops when there are none', () => {
    render(<HomeView />);

    expect(screen.getByText(/Tap Save on a stop/)).toBeInTheDocument();
  });

  it('saves a stop from its preview', async () => {
    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Map pin Aston Quay' }));
    await flush(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save Aston Quay' }));

    expect(readFavourites().map((stop) => stop.id)).toEqual(['8220DB000325']);
    expect(
      screen.getByRole('button', { name: 'Remove Aston Quay from saved stops' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('links the search field to the search page', () => {
    render(<HomeView />);

    expect(screen.getByRole('link', { name: 'Find a stop' })).toHaveAttribute('href', '/search');
  });

  it('leads to the credits of the data', () => {
    render(<HomeView />);

    expect(screen.getByRole('link', { name: 'Credits and privacy' })).toHaveAttribute(
      'href',
      '/credits',
    );
  });

  it('explains when location is turned off', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          _success: PositionCallback,
          failure: (error: Partial<GeolocationPositionError>) => void,
        ) => failure({ code: 1, PERMISSION_DENIED: 1 }),
      },
    });
    render(<HomeView />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Nearby' }));
    });

    expect(screen.getByRole('status')).toHaveTextContent('Location is turned off');
  });

  it('shows walking times once the user shares their location', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          success: (position: { coords: Partial<GeolocationCoordinates> }) => void,
        ) => success({ coords: { longitude: -6.2603, latitude: 53.3478 } }),
      },
    });
    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the city centre' }));
    await flush();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Nearby' }));
    });

    const list = screen.getByRole('heading', { name: 'Near you' }).parentElement!;
    expect(within(list).getByRole('button', { name: /Westmoreland Street/ })).toHaveTextContent(
      /Stop 319 · \d+ min walk/,
    );
  });
});
