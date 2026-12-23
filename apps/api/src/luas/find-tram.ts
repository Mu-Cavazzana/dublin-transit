import type { CachedForecast } from './luas-forecast.service';
import type { LuasTram } from './luas-xml';

/** What is known about a tram from an older forecast. */
export type KnownTram = Pick<LuasTram, 'direction' | 'destination'> & {
  /** When that forecast expected it, in seconds since the Unix epoch. */
  expectedTime: number;
};

/**
 * How much the time of a tram can change from one forecast to the next. A larger change means
 * another tram: some leave a forecast and are back in the next one.
 */
const MAX_CHANGE_SECONDS = 3 * 60;

/** When a tram of a forecast arrives, in seconds since the Unix epoch. */
export const tramTime = ({ fetchedAt }: CachedForecast, { dueMinutes }: LuasTram) =>
  fetchedAt + dueMinutes * 60;

/**
 * Finds a tram again in a newer forecast, or null when it is not there. A forecast gives no names
 * to its trams, so this is the one to the same place whose time is the closest.
 */
export function findTram(
  forecast: CachedForecast,
  { direction, destination, expectedTime }: KnownTram,
): LuasTram | null {
  const changeOf = (tram: LuasTram) => Math.abs(tramTime(forecast, tram) - expectedTime);
  const [closest] = forecast.trams
    .filter((tram) => tram.direction === direction && tram.destination === destination)
    .filter((tram) => changeOf(tram) <= MAX_CHANGE_SECONDS)
    .sort((a, b) => changeOf(a) - changeOf(b));
  return closest ?? null;
}
