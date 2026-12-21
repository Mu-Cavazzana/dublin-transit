import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LuasParseError, parseLuasStops } from './luas-xml';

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
