import type { ConfigService } from '@nestjs/config';
import { transit_realtime } from 'gtfs-realtime-bindings';
import type { Env } from '../config/env.validation';
import { NtaRealtimeClient, NtaRequestError } from './nta-realtime.client';

const URL = 'https://api.example.test/gtfsr/v2/TripUpdates';

function createClient(apiKey: string | undefined): NtaRealtimeClient {
  const values: Partial<Env> = { NTA_API_KEY: apiKey, GTFSR_TRIP_UPDATES_URL: URL };
  const config = { get: (key: keyof Env) => values[key] } as ConfigService<Env, true>;
  return new NtaRealtimeClient(config);
}

function feedBytes(): Uint8Array {
  return transit_realtime.FeedMessage.encode(
    transit_realtime.FeedMessage.fromObject({
      header: { gtfsRealtimeVersion: '2.0', timestamp: 1_797_436_800 },
      entity: [{ id: '1', tripUpdate: { trip: { tripId: 'T1' } } }],
    }),
  ).finish();
}

describe('NtaRealtimeClient', () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends the API key and decodes the feed', async () => {
    fetchMock.mockResolvedValue(new Response(feedBytes()));

    const feed = await createClient('secret').fetchTripUpdates();

    expect(feed.timestamp).toBe(1_797_436_800);
    expect(feed.tripUpdates.map((update) => update.tripId)).toEqual(['T1']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(URL);
    expect(init?.headers).toMatchObject({ 'x-api-key': 'secret' });
  });

  it('throws on an error status', async () => {
    fetchMock.mockResolvedValue(new Response('Access denied', { status: 401 }));

    await expect(createClient('wrong').fetchTripUpdates()).rejects.toThrow('NTA API answered 401');
  });

  it('wraps network errors', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(createClient('secret').fetchTripUpdates()).rejects.toThrow(NtaRequestError);
  });

  it('does not call the API without a key', async () => {
    const client = createClient('');

    expect(client.isConfigured).toBe(false);
    await expect(client.fetchTripUpdates()).rejects.toThrow('NTA_API_KEY is not set');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
