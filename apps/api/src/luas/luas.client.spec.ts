import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import { LuasClient, LuasRequestError } from './luas.client';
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

    await expect(createClient().fetchStops()).rejects.toThrow('Luas API answered 503');
  });

  it('throws when the API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(createClient().fetchStops()).rejects.toThrow(LuasRequestError);
  });

  it('throws when the answer is not a stop list', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Maintenance</html>'));

    await expect(createClient().fetchStops()).rejects.toThrow(LuasParseError);
  });
});
