import {
  GtfsParseError,
  optional,
  parseFlag,
  parseFloatField,
  parseGtfsDate,
  parseGtfsTime,
  parseInteger,
  required,
} from './gtfs-parsers';

describe('GTFS parsers', () => {
  describe('parseGtfsTime', () => {
    it.each([
      ['00:00:00', 0],
      ['07:30:15', 7 * 3600 + 30 * 60 + 15],
      ['8:05:00', 8 * 3600 + 5 * 60],
      ['23:59:59', 86_399],
      // Trips past midnight belong to the previous service day.
      ['24:03:00', 86_400 + 180],
      ['25:10:00', 25 * 3600 + 600],
      [' 10:00:00 ', 36_000],
    ])('parses %s as %i seconds', (value, expected) => {
      expect(parseGtfsTime(value)).toBe(expected);
    });

    it.each(['', '10:00', '10:60:00', '10:00:61', 'not-a-time', '1000:00:00'])(
      'rejects %p',
      (value) => {
        expect(() => parseGtfsTime(value)).toThrow(GtfsParseError);
      },
    );
  });

  describe('parseGtfsDate', () => {
    it('parses YYYYMMDD as a UTC date', () => {
      expect(parseGtfsDate('20261225').toISOString()).toBe('2026-12-25T00:00:00.000Z');
    });

    it.each(['2026-12-25', '202612', '20270231', '20271301'])('rejects %p', (value) => {
      expect(() => parseGtfsDate(value)).toThrow(GtfsParseError);
    });
  });

  describe('field helpers', () => {
    const row = { name: '  Ranelagh ', empty: '   ' };

    it('optional trims values and turns blanks into null', () => {
      expect(optional(row, 'name')).toBe('Ranelagh');
      expect(optional(row, 'empty')).toBeNull();
      expect(optional(row, 'missing')).toBeNull();
    });

    it('required throws when the value is blank', () => {
      expect(required(row, 'name')).toBe('Ranelagh');
      expect(() => required(row, 'empty')).toThrow('Missing required field "empty"');
    });

    it('parseInteger only accepts whole numbers', () => {
      expect(parseInteger('42', 'x')).toBe(42);
      expect(() => parseInteger('4.2', 'x')).toThrow(GtfsParseError);
      // PostgreSQL's INTEGER has 32 bits.
      expect(() => parseInteger('2147483648', 'x')).toThrow(GtfsParseError);
    });

    it('parseFloatField parses coordinates', () => {
      expect(parseFloatField('-6.2610', 'stop_lon')).toBe(-6.261);
      expect(() => parseFloatField('abc', 'stop_lon')).toThrow(GtfsParseError);
      expect(() => parseFloatField('1e999', 'stop_lon')).toThrow(GtfsParseError);
    });

    it('parseFlag accepts only 0 and 1', () => {
      expect(parseFlag('1', 'monday')).toBe(true);
      expect(parseFlag('0', 'monday')).toBe(false);
      expect(() => parseFlag('yes', 'monday')).toThrow(GtfsParseError);
    });
  });
});
