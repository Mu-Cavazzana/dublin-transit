import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LuasParseError, parseLuasForecast, parseLuasStops } from './luas-xml';

const fixture = (name: string) =>
  readFileSync(resolve(__dirname, '../../test/fixtures/luas', name), 'utf8');

describe('parseLuasStops', () => {
  it('reads every stop with its line, position and facilities', () => {
    const stops = parseLuasStops(fixture('stops.xml'));

    expect(stops.map((stop) => `${stop.line}:${stop.code}`)).toEqual([
      'red:TPT',
      'red:BUS',
      'red:ABB',
      'red:RED',
      'green:MAR',
      'green:STS',
      'green:RAN',
    ]);
    expect(stops.find((stop) => stop.code === 'RAN')).toEqual({
      code: 'RAN',
      name: 'Ranelagh',
      line: 'green',
      lat: 53.3264333333333,
      lon: -6.25620277777778,
      parkRide: false,
      cycleRide: true,
    });
  });

  it('keeps accents and apostrophes in names', () => {
    const names = parseLuasStops(fixture('stops.xml')).map((stop) => stop.name);

    expect(names).toContain('Busáras');
    expect(names).toContain("St. Stephen's Green");
  });

  it('reads a line with a single stop', () => {
    const xml =
      '<stops><line name="Luas Green Line"><stop abrev="ran" isParkRide="1" isCycleRide="0" ' +
      'lat="53.3" long="-6.2">Ranelagh</stop></line></stops>';

    expect(parseLuasStops(xml)).toEqual([
      {
        code: 'RAN',
        name: 'Ranelagh',
        line: 'green',
        lat: 53.3,
        lon: -6.2,
        parkRide: true,
        cycleRide: false,
      },
    ]);
  });

  it.each([
    ['an empty answer', ''],
    ['an HTML error page', '<html><body>Service unavailable</body></html>'],
    [
      'a stop without coordinates',
      '<stops><line name="Luas Red Line"><stop abrev="TPT" isParkRide="0" isCycleRide="0">The Point</stop></line></stops>',
    ],
    [
      'an unknown line',
      '<stops><line name="Luas Blue Line"><stop abrev="X" isParkRide="0" isCycleRide="0" lat="1" long="2">X</stop></line></stops>',
    ],
  ])('rejects %s', (_label, xml) => {
    expect(() => parseLuasStops(xml)).toThrow(LuasParseError);
  });
});

describe('parseLuasForecast', () => {
  it('reads the line message and the trams in both directions', () => {
    const forecast = parseLuasForecast(fixture('forecast-ran.xml'));

    expect(forecast).toMatchObject({
      stopCode: 'RAN',
      stopName: 'Ranelagh',
      message: 'Green Line services operating normally',
    });
    expect(forecast.trams).toEqual([
      { direction: 'inbound', destination: 'Broombridge', dueMinutes: 0 },
      { direction: 'inbound', destination: 'Parnell', dueMinutes: 1 },
      { direction: 'inbound', destination: 'Broombridge', dueMinutes: 3 },
      { direction: 'inbound', destination: 'Broombridge', dueMinutes: 7 },
      { direction: 'outbound', destination: 'Brides Glen', dueMinutes: 1 },
      { direction: 'outbound', destination: 'Sandyford', dueMinutes: 3 },
      { direction: 'outbound', destination: 'Brides Glen', dueMinutes: 6 },
    ]);
  });

  it('leaves out the placeholder of a direction with no trams', () => {
    const xml =
      '<stopInfo created="2026-12-21T01:10:00" stop="Ranelagh" stopAbv="RAN">' +
      '<message>Green Line services operating normally</message>' +
      '<direction name="Inbound"><tram dueMins="" destination="No trams forecast" /></direction>' +
      '<direction name="Outbound"><tram dueMins="12" destination="Brides Glen" /></direction>' +
      '</stopInfo>';

    expect(parseLuasForecast(xml).trams).toEqual([
      { direction: 'outbound', destination: 'Brides Glen', dueMinutes: 12 },
    ]);
  });

  it('accepts a stop with no message and no directions', () => {
    const xml =
      '<stopInfo created="2026-12-21T03:00:00" stop="Ranelagh" stopAbv="RAN"><message /></stopInfo>';

    expect(parseLuasForecast(xml)).toEqual({
      stopCode: 'RAN',
      stopName: 'Ranelagh',
      message: null,
      trams: [],
    });
  });

  it.each([
    ['an empty answer', ''],
    ['a stop list instead of a forecast', '<stops><line name="Luas Red Line"></line></stops>'],
  ])('rejects %s', (_label, xml) => {
    expect(() => parseLuasForecast(xml)).toThrow(LuasParseError);
  });
});
