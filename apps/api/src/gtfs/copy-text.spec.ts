import { toCopyLine } from './copy-text';
import { GtfsParseError } from './gtfs-parsers';

describe('toCopyLine', () => {
  it('separates the values with tabs and ends the line', () => {
    expect(toCopyLine(['46A', 3, -6.261, null, undefined])).toBe('46A\t3\t-6.261\t\\N\t\\N\n');
  });

  it('writes flags and dates the way PostgreSQL reads them', () => {
    expect(toCopyLine([true, false, new Date('2026-12-25T00:00:00Z')])).toBe('t\tf\t2026-12-25\n');
  });

  it('escapes what would end a value or a line', () => {
    expect(toCopyLine(['a\tb\nc\rd\\N'])).toBe('a\\tb\\nc\\rd\\\\N\n');
  });

  it('rejects a null character, which PostgreSQL cannot store', () => {
    expect(() => toCopyLine(['a\0b'])).toThrow(GtfsParseError);
  });
});
