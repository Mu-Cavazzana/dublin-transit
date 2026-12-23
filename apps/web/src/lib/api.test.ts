import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  cancelAlert,
  createAlert,
  type NewAlert,
  REQUEST_TIMEOUT_MS,
  searchStops,
} from './api';

describe('searchStops', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('calls GET /stops with the query and a limit', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ stops: [], truncated: false }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(searchStops('dún laoghaire')).resolves.toEqual({ stops: [], truncated: false });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/stops?q=d%C3%BAn+laoghaire&limit=10',
      expect.objectContaining({ headers: { accept: 'application/json' } }),
    );
  });

  it('throws an ApiError when the API answers with an error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 400 })));

    await expect(searchStops('x')).rejects.toBeInstanceOf(ApiError);
  });

  it('also when the error comes from a proxy, which does not write JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));

    await expect(searchStops('x')).rejects.toMatchObject({
      status: 502,
      message: 'The API answered 502 for /stops?q=x&limit=10',
    });
  });

  describe('when the API does not answer', () => {
    let requestSignal: AbortSignal;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, { signal }: { signal: AbortSignal }) => {
          requestSignal = signal;
          return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason as Error));
          });
        }),
      );
    });

    it('gives up after a while', async () => {
      const search = expect(searchStops('dún')).rejects.toThrow(/did not answer/);

      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      expect(requestSignal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      await search;
    });

    it('gives up as soon as the caller does', async () => {
      const controller = new AbortController();
      const search = expect(searchStops('dún', controller.signal)).rejects.toHaveProperty(
        'name',
        'AbortError',
      );

      controller.abort();

      await search;
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not ask when the caller has already given up', async () => {
      await expect(searchStops('dún', AbortSignal.abort())).rejects.toHaveProperty(
        'name',
        'AbortError',
      );
    });
  });
});

describe('alerts', () => {
  const alert: NewAlert = {
    stopId: '8220DB000319',
    tripId: 'T1',
    scheduledArrival: '2026-12-21T22:55:00.000Z',
    walkMinutes: 5,
    subscription: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
      keys: { p256dh: 'key', auth: 'secret' },
    },
  };

  afterEach(() => vi.unstubAllGlobals());

  it('sends a new alert as JSON', async () => {
    const answer = { id: 'a', expectedArrival: alert.scheduledArrival, leaveAt: 'then' };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(answer, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createAlert(alert)).resolves.toEqual(answer);
    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/alerts');
    expect(request.method).toBe('POST');
    expect(request.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
    });
    expect(JSON.parse(request.body as string)).toEqual(alert);
  });

  it('tells why the API refuses one', async () => {
    const message = 'It is too late to walk to the stop for this bus';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ message, statusCode: 409 }, { status: 409 })),
    );

    const refusal = createAlert(alert).catch((error: unknown) => error);
    expect(await refusal).toBeInstanceOf(ApiError);
    expect(await refusal).toMatchObject({ status: 409, message });
  });

  it('cancels one, which has an answer without a body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(cancelAlert('a/b')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/alerts/a%2Fb',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
