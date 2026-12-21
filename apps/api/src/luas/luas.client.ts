import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import {
  type LuasForecast,
  type LuasStopData,
  parseLuasForecast,
  parseLuasStops,
} from './luas-xml';

/** Gives up on a request that hangs. A rider waits for a forecast, but nobody for the stops. */
const FORECAST_TIMEOUT_MS = 4_000;
const STOPS_TIMEOUT_MS = 10_000;

export class LuasRequestError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LuasRequestError';
  }
}

/** The API could not be reached, or took too long: asking for another stop would fail too. */
export class LuasUnreachableError extends LuasRequestError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LuasUnreachableError';
  }
}

/** Talks to the Luas forecasting API, which answers in XML and needs no key. */
@Injectable()
export class LuasClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Every Luas stop, with the code the API takes for forecasts. */
  async fetchStops(): Promise<LuasStopData[]> {
    return parseLuasStops(await this.get({ action: 'stops' }, STOPS_TIMEOUT_MS));
  }

  /** The next trams at a stop, by its code (e.g. RAN). */
  async fetchForecast(code: string): Promise<LuasForecast> {
    return parseLuasForecast(
      await this.get({ action: 'forecast', stop: code }, FORECAST_TIMEOUT_MS),
    );
  }

  private async get(params: Record<string, string>, timeoutMs: number): Promise<string> {
    const url = new URL(this.config.get('LUAS_API_URL', { infer: true }));
    for (const [name, value] of Object.entries({ ...params, encrypt: 'false' })) {
      url.searchParams.set(name, value);
    }

    let response: Response;
    let body: string;
    try {
      response = await fetch(url, {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      // The timeout covers the body too, which can stop halfway.
      body = await response.text();
    } catch (error) {
      throw new LuasUnreachableError('Could not reach the Luas API', { cause: error });
    }

    if (!response.ok) {
      throw new LuasRequestError(`Luas API answered ${response.status} ${response.statusText}`);
    }
    return body;
  }
}
