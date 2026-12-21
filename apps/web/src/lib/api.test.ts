import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, searchStops } from './api';

describe('searchStops', () => {
  afterEach(() => vi.unstubAllGlobals());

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
});
