import {
  addDays,
  localDateAt,
  serviceDayStart,
  serviceDayStartingAt,
  toDbDate,
  toGtfsDate,
  weekdayOf,
} from './service-day';

const epoch = (iso: string) => Date.parse(iso) / 1000;

describe('service day helpers', () => {
  describe('localDateAt', () => {
    it('uses Irish time: GMT in winter', () => {
      expect(localDateAt(epoch('2026-12-16T23:30:00Z'))).toEqual({
        year: 2026,
        month: 12,
        day: 16,
      });
    });

    it('uses Irish time: GMT+1 in summer', () => {
      expect(localDateAt(epoch('2026-07-01T23:30:00Z'))).toEqual({ year: 2026, month: 7, day: 2 });
    });
  });

  describe('serviceDayStart', () => {
    it('is local midnight on a normal winter day', () => {
      expect(serviceDayStart({ year: 2026, month: 12, day: 17 })).toBe(
        epoch('2026-12-17T00:00:00Z'),
      );
    });

    it('is local midnight on a normal summer day', () => {
      expect(serviceDayStart({ year: 2026, month: 7, day: 1 })).toBe(epoch('2026-06-30T23:00:00Z'));
    });

    it('is noon minus 12 hours on the day the clocks go forward', () => {
      // 28 March 2027: noon is 11:00 UTC, so GTFS times count from 23:00 UTC the day before.
      expect(serviceDayStart({ year: 2027, month: 3, day: 28 })).toBe(
        epoch('2027-03-27T23:00:00Z'),
      );
    });
  });

  describe('serviceDayStartingAt', () => {
    it.each([
      ['in winter', { year: 2026, month: 12, day: 17 }],
      ['in summer', { year: 2026, month: 7, day: 1 }],
      ['when the clocks go forward', { year: 2027, month: 3, day: 28 }],
      ['when the clocks go back', { year: 2026, month: 10, day: 25 }],
    ])('finds the day %s', (_case, date) => {
      expect(serviceDayStartingAt(serviceDayStart(date))).toEqual(date);
    });

    it('finds none when no day starts at that time', () => {
      expect(serviceDayStartingAt(epoch('2026-12-17T00:01:00Z'))).toBeNull();
    });
  });

  it('adds days across months and years', () => {
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
    expect(addDays({ year: 2027, month: 3, day: 1 }, -1)).toEqual({
      year: 2027,
      month: 2,
      day: 28,
    });
  });

  it('formats dates for the database and for GTFS-Realtime', () => {
    const date = { year: 2026, month: 1, day: 5 };

    expect(toDbDate(date).toISOString()).toBe('2026-01-05T00:00:00.000Z');
    expect(toGtfsDate(date)).toBe('20260105');
  });

  it.each([
    [14, 'monday'],
    [15, 'tuesday'],
    [16, 'wednesday'],
    [17, 'thursday'],
    [18, 'friday'],
    [19, 'saturday'],
    [20, 'sunday'],
  ])('names %i December 2026 as calendar.txt does: %s', (day, weekday) => {
    expect(weekdayOf({ year: 2026, month: 12, day })).toBe(weekday);
  });
});
