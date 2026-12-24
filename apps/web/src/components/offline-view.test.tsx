import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StopArrivals } from '@/lib/api';
import { saveFavourite } from '@/lib/favourites';
import { keepLastArrivals } from '@/lib/last-arrivals';
import { CHECK_MS, OfflineView } from './offline-view';

vi.mock('./stops-map', () => ({ StopsMap: () => null }));

const NOW = new Date('2026-12-21T22:40:00Z');
const minutesFromNow = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const last: StopArrivals = {
  stop: {
    id: '8220DB000319',
    code: '319',
    name: 'Westmoreland Street',
    lat: 53.34622,
    lon: -6.25929,
    isStation: false,
  },
  luas: null,
  generatedAt: minutesFromNow(-10).toISOString(),
  realtimeUpdatedAt: minutesFromNow(-10).toISOString(),
  arrivals: [
    {
      tripId: 'T1',
      route: { id: 'R46A', shortName: '46A', longName: null, type: 3 },
      headsign: 'Dún Laoghaire',
      direction: null,
      status: 'realtime',
      scheduledArrival: minutesFromNow(6).toISOString(),
      expectedArrival: minutesFromNow(8).toISOString(),
      delaySeconds: 120,
      minutes: 18,
      noSignal: null,
    },
  ],
  nextScheduled: null,
};

describe('OfflineView', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const page = { reload: vi.fn(), replace: vi.fn() };

  /** Shows the page the way the service worker does: at the address of another one. */
  async function renderAt(pathname: string) {
    vi.stubGlobal('location', { ...page, pathname, href: `http://localhost${pathname}` });
    await act(async () => {
      render(<OfflineView />);
    });
  }

  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOW);
    localStorage.clear();
    saveFavourite(last.stop);
    keepLastArrivals(last.stop.id, {
      data: last,
      receivedAt: minutesFromNow(-10).getTime(),
      clockOffsetMs: 0,
    });
    fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lists the saved stops with the last known times', async () => {
    await renderAt('/');

    expect(screen.getByRole('heading', { name: 'No connection' })).toBeInTheDocument();
    const stop = screen.getByRole('link', { name: /Westmoreland Street/ });
    expect(stop).toHaveAttribute('href', '/stops/8220DB000319');
    expect(stop).toHaveTextContent('Stop 319 · 46A Dún Laoghaire');
    expect(stop).toHaveTextContent('8 min');
    expect(stop).toHaveTextContent('Offline');
  });

  it('shows the last known times of a stop at its address', async () => {
    await renderAt('/stops/8220DB000319');

    expect(screen.getByRole('heading', { name: 'Westmoreland Street' })).toBeInTheDocument();
    expect(screen.getByText('Offline · updated 10 min ago')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No connection' })).not.toBeInTheDocument();
  });

  it('loads the page again when the user asks', async () => {
    await renderAt('/');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('loads the page again by itself once the server answers', async () => {
    await renderAt('/search');
    await wait(CHECK_MS);
    expect(page.reload).not.toHaveBeenCalled();

    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 200 })));
    await wait(CHECK_MS);

    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://localhost/search',
      expect.objectContaining({ method: 'HEAD' }),
    );
  });

  it('does not wait for the next check when the connection comes back', async () => {
    await renderAt('/');
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 200 })));

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('waits while the server is starting', async () => {
    await renderAt('/');
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 502 })));

    await wait(CHECK_MS);

    expect(page.reload).not.toHaveBeenCalled();
  });

  it('leaves its own address for the map', async () => {
    await renderAt('/offline');
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 200 })));

    await wait(CHECK_MS);

    expect(page.replace).toHaveBeenCalledWith('/');
  });
});
