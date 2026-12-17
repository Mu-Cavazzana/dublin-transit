import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import { decodeTripUpdatesFeed, type RealtimeFeed } from './gtfs-realtime-decoder';

/** Gives up on a request that hangs, so one slow response never blocks the next poll. */
const REQUEST_TIMEOUT_MS = 20_000;

export class NtaRequestError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'NtaRequestError';
  }
}

/** Downloads the GTFS-Realtime TripUpdates feed from the NTA API. */
@Injectable()
export class NtaRealtimeClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  /** True when an API key is configured. */
  get isConfigured(): boolean {
    return Boolean(this.config.get('NTA_API_KEY', { infer: true }));
  }

  async fetchTripUpdates(): Promise<RealtimeFeed> {
    const apiKey = this.config.get('NTA_API_KEY', { infer: true });
    if (!apiKey) {
      throw new NtaRequestError('NTA_API_KEY is not set');
    }

    const url = this.config.get('GTFSR_TRIP_UPDATES_URL', { infer: true });
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'x-api-key': apiKey, accept: 'application/x-protobuf' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new NtaRequestError('Could not reach the NTA API', { cause: error });
    }

    if (!response.ok) {
      throw new NtaRequestError(`NTA API answered ${response.status} ${response.statusText}`);
    }

    return decodeTripUpdatesFeed(new Uint8Array(await response.arrayBuffer()));
  }
}
