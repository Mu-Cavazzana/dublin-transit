import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import { LuasClient, LuasUnreachableError } from './luas.client';
import { LuasParseError } from './luas-xml';

const URL = 'https://luas.example.test/xml/get.ashx';
const fixture = (name: string) =>
  readFileSync(resolve(__dirname, '../../test/fixtures/luas', name), 'utf8');
const STOPS_XML = fixture('stops.xml');

function createClient(): LuasClient {
  const values: Partial<Env> = { LUAS_API_URL: URL };
  const config = { get: (key: keyof Env) => values[key] } as ConfigService<Env, true>;
  return new LuasClient(config);
}

describe('LuasClient', () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('asks for the stop list without encryption and parses it', async () => {
    fetchMock.mockResolvedValue(new Response(STOPS_XML));

    const stops = await createClient().fetchStops();

    expect(stops).toHaveLength(7);
    const [url] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(`${URL}?action=stops&encrypt=false`);
  });

  it('asks for the forecast of a stop and parses it', async () => {
    fetchMock.mockResolvedValue(new Response(fixture('forecast-ran.xml')));

    const forecast = await createClient().fetchForecast('RAN');

    expect(forecast.trams).toHaveLength(7);
    const [url] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(`${URL}?action=forecast&stop=RAN&encrypt=false`);
  });

  it('throws on an error status', async () => {
    fetchMock.mockResolvedValue(new Response('Server error', { status: 503 }));

    const request = createClient().fetchStops();

    await expect(request).rejects.toThrow('Luas API answered 503');
    await expect(request).rejects.not.toThrow(LuasUnreachableError);
  });

  it('throws when the API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(createClient().fetchStops()).rejects.toThrow(LuasUnreachableError);
  });

  it('throws when the answer stops halfway', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<stopInfo'));
        controller.error(new DOMException('The operation timed out', 'TimeoutError'));
      },
    });
    fetchMock.mockResolvedValue(new Response(body));

    await expect(createClient().fetchForecast('RAN')).rejects.toThrow(LuasUnreachableError);
  });

  it('gives up on a forecast after a few seconds, since a rider is waiting for it', async () => {
    const timeout = new AbortController();
    const createTimeout = jest.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const request = createClient().fetchForecast('RAN');
    timeout.abort();

    await expect(request).rejects.toThrow(LuasUnreachableError);
    expect(createTimeout).toHaveBeenCalledWith(4000);
  });

  it('throws when the answer is not a stop list', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Maintenance</html>'));

    await expect(createClient().fetchStops()).rejects.toThrow(LuasParseError);
  });
});
