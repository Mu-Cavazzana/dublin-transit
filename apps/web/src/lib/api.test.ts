import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, REQUEST_TIMEOUT_MS, searchStops } from './api';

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
