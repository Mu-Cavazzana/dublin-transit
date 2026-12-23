import { findTram, type KnownTram, tramTime } from './find-tram';
import type { CachedForecast } from './luas-forecast.service';
import type { LuasTram } from './luas-xml';

const NOW = 100_000;
const minutes = (count: number) => count * 60;

const tram = (
  dueMinutes: number,
  destination = 'Brides Glen',
  direction: LuasTram['direction'] = 'outbound',
): LuasTram => ({ direction, destination, dueMinutes });

const forecast = (...trams: LuasTram[]): CachedForecast => ({
  stopCode: 'RAN',
  stopName: 'Ranelagh',
  message: null,
  trams,
  fetchedAt: NOW,
});

/** The tram to Brides Glen that an older forecast expected this many minutes from now. */
const known = (dueMinutes: number): KnownTram => ({
  direction: 'outbound',
  destination: 'Brides Glen',
  expectedTime: NOW + minutes(dueMinutes),
});

describe('tramTime', () => {
  it('counts the minutes from when the forecast was downloaded', () => {
    expect(tramTime(forecast(), tram(7))).toBe(NOW + minutes(7));
  });
});

describe('findTram', () => {
  it('finds the closest one to the last time that was known', () => {
    const [early, same, late] = [tram(5), tram(12), tram(21)];

    expect(findTram(forecast(early, same, late), known(11))).toBe(same);
  });

  it('tells apart the trams that go somewhere else', () => {
    const [shorter, inbound, same] = [
      tram(12, 'Sandyford'),
      tram(12, 'Brides Glen', 'inbound'),
      tram(14),
    ];

    expect(findTram(forecast(shorter, inbound, same), known(12))).toBe(same);
  });

  // The live forecast sometimes leaves out a tram, and has it again 30 seconds later.
  it('does not take the next one for a tram that is missing', () => {
    expect(findTram(forecast(tram(5), tram(19)), known(12))).toBeNull();
    expect(findTram(forecast(), known(12))).toBeNull();
  });

  it.each([-3, 3])('follows one that moves by %i minutes', (change) => {
    const moved = tram(12 + change);

    expect(findTram(forecast(moved), known(12))).toBe(moved);
  });
});
