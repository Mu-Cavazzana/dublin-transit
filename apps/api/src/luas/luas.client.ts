import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import {
  type LuasForecast,
  type LuasStopData,
  parseLuasForecast,
  parseLuasStops,
} from './luas-xml';

/** Gives up on a request that hangs. */
const REQUEST_TIMEOUT_MS = 10_000;

export class LuasRequestError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LuasRequestError';
  }
}

/** Talks to the Luas forecasting API, which answers in XML and needs no key. */
@Injectable()
export class LuasClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Every Luas stop, with the code the API takes for forecasts. */
  async fetchStops(): Promise<LuasStopData[]> {
    return parseLuasStops(await this.get({ action: 'stops' }));
  }

  /** The next trams at a stop, by its code (e.g. RAN). */
  async fetchForecast(code: string): Promise<LuasForecast> {
    return parseLuasForecast(await this.get({ action: 'forecast', stop: code }));
  }

  private async get(params: Record<string, string>): Promise<string> {
    const url = new URL(this.config.get('LUAS_API_URL', { infer: true }));
    for (const [name, value] of Object.entries({ ...params, encrypt: 'false' })) {
      url.searchParams.set(name, value);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new LuasRequestError('Could not reach the Luas API', { cause: error });
    }

    if (!response.ok) {
      throw new LuasRequestError(`Luas API answered ${response.status} ${response.statusText}`);
    }
    return response.text();
  }
}
