import {
  distanceMetres,
  matchPlatforms,
  normaliseName,
  type TramPlatform,
} from './luas-platform-matcher';
import type { LuasStopData } from './luas-xml';

const luasStop = (
  code: string,
  name: string,
  line: LuasStopData['line'],
  lat: number,
  lon: number,
): LuasStopData => ({ code, name, line, lat, lon, parkRide: false, cycleRide: false });

// Positions from the Luas forecasting API.
const ABBEY_STREET = luasStop('ABB', 'Abbey Street', 'red', 53.3485888888889, -6.25817222222222);
const MARLBOROUGH = luasStop('MAR', 'Marlborough', 'green', 53.34924219, -6.25773649);
const STEPHENS_GREEN = luasStop(
  'STS',
  "St. Stephen's Green",
  'green',
  53.3390722222222,
  -6.26133333333333,
);
const RANELAGH = luasStop('RAN', 'Ranelagh', 'green', 53.3264333333333, -6.25620277777778);
const LUAS_STOPS = [ABBEY_STREET, MARLBOROUGH, STEPHENS_GREEN, RANELAGH];

const platform = (
  id: string,
  name: string,
  lat: number,
  lon: number,
  line: TramPlatform['line'] = 'green',
): TramPlatform => ({ id, name, lat, lon, line });

describe('distanceMetres', () => {
  it('measures short distances in Dublin', () => {
    // Abbey Street to Marlborough: about 78 metres.
    expect(distanceMetres(ABBEY_STREET, MARLBOROUGH)).toBeCloseTo(78, -1);
    expect(distanceMetres(RANELAGH, RANELAGH)).toBe(0);
  });
});

describe('normaliseName', () => {
  it('ignores case, accents, spaces and punctuation', () => {
    expect(normaliseName("St. Stephen's Green")).toBe(normaliseName('St Stephens Green'));
    expect(normaliseName('Busáras')).toBe('busaras');
  });
});

describe('matchPlatforms', () => {
  it('links both platforms of a stop to it', () => {
    const result = matchPlatforms(LUAS_STOPS, [
      platform('GA74', 'Ranelagh', 53.32646, -6.25612),
      platform('GA75', 'Ranelagh', 53.32639, -6.25628),
    ]);

    expect(result.links).toEqual([
      { stopId: 'GA74', luasCode: 'RAN' },
      { stopId: 'GA75', luasCode: 'RAN' },
    ]);
    expect(result.unmatchedPlatforms).toEqual([]);
  });

  it('matches by name even when the platform is further than usual', () => {
    // 400 metres south of the Luas position, but with the same name.
    const result = matchPlatforms(LUAS_STOPS, [
      platform('GA01', 'St Stephens Green', 53.3355, -6.26133),
    ]);

    expect(result.links).toEqual([{ stopId: 'GA01', luasCode: 'STS' }]);
  });

  it('falls back to the closest stop of the same line when the names differ', () => {
    const result = matchPlatforms(LUAS_STOPS, [
      platform('GA02', 'Ranelagh Luas Stop', 53.3265, -6.2563),
    ]);

    expect(result.links).toEqual([{ stopId: 'GA02', luasCode: 'RAN' }]);
  });

  it('does not link a platform to a closer stop of the other line', () => {
    // Right next to Abbey Street (Red), but served by the Green line.
    const result = matchPlatforms(LUAS_STOPS, [
      platform('GA03', 'Some Platform', 53.34862, -6.25815, 'green'),
    ]);

    expect(result.links).toEqual([{ stopId: 'GA03', luasCode: 'MAR' }]);
  });

  it('considers every line when the platform line is unknown', () => {
    const result = matchPlatforms(LUAS_STOPS, [
      platform('GA04', 'Some Platform', 53.34862, -6.25815, null),
    ]);

    expect(result.links).toEqual([{ stopId: 'GA04', luasCode: 'ABB' }]);
  });

  it('reports platforms and stops it could not match', () => {
    const far = platform('GA05', 'Nowhere', 53.2, -6.1);

    const result = matchPlatforms(LUAS_STOPS, [
      platform('GA74', 'Ranelagh', 53.32646, -6.25612),
      far,
    ]);

    expect(result.unmatchedPlatforms).toEqual([far]);
    expect(result.stopsWithoutPlatforms).toEqual(['ABB', 'MAR', 'STS']);
  });
});
