import { FeedIds } from './feed-ids';
import { GtfsParseError } from './gtfs-parsers';

describe('FeedIds', () => {
  const trips = { name: 'trips.txt', id: ['trip_id'], needs: { route_id: 'routes.txt' } };
  const dates = { name: 'calendar_dates.txt', id: ['service_id', 'date'] };
  let ids: FeedIds;

  beforeEach(() => {
    ids = new FeedIds();
    ids.add({ name: 'routes.txt', id: ['route_id'] }, { route_id: '46A' });
    ids.leaveOut({ name: 'routes.txt', id: ['route_id'] }, { route_id: 'CORK' });
  });

  it('accepts a row whose references are in the feed', () => {
    expect(ids.isLeftOut(trips, { trip_id: 'T1', route_id: '46A' })).toBe(false);
    expect(() => ids.add(trips, { trip_id: 'T1', route_id: '46A' })).not.toThrow();
  });

  it('rejects a row that points to something missing', () => {
    expect(() => ids.add(trips, { trip_id: 'T1', route_id: 'X' })).toThrow(
      new GtfsParseError('route_id "X" is not in routes.txt'),
    );
  });

  it('rejects a repeated id, comparing every field of it', () => {
    ids.add(dates, { service_id: '1', date: '20261225' });
    ids.add(dates, { service_id: '1', date: '20261226' });

    expect(() => ids.add(dates, { service_id: '1', date: '20261225' })).toThrow(
      new GtfsParseError('service_id, date "1, 20261225" is repeated'),
    );
  });

  it('leaves out what depends on something left out', () => {
    const trip = { trip_id: 'T2', route_id: 'CORK' };
    expect(ids.isLeftOut(trips, trip)).toBe(true);
    ids.leaveOut(trips, trip);

    const stopTimes = { name: 'stop_times.txt', needs: { trip_id: 'trips.txt' } };
    expect(ids.isLeftOut(stopTimes, { trip_id: 'T2' })).toBe(true);
  });
});
