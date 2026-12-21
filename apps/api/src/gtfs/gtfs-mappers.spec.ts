import {
  mapAgency,
  mapCalendar,
  mapCalendarDate,
  mapRoute,
  mapStop,
  mapStopTime,
  mapTrip,
} from './gtfs-mappers';
import { GtfsParseError } from './gtfs-parsers';

describe('GTFS mappers', () => {
  it('maps an agency and defaults a missing agency_id', () => {
    const row = {
      agency_name: 'Dublin Bus',
      agency_url: 'https://www.dublinbus.ie',
      agency_timezone: 'Europe/London',
    };
    expect(mapAgency(row)).toEqual({
      id: 'default',
      name: 'Dublin Bus',
      url: 'https://www.dublinbus.ie',
      timezone: 'Europe/London',
    });
  });

  it('maps a route', () => {
    expect(
      mapRoute({
        route_id: '5249_119606',
        agency_id: '7778019',
        route_short_name: '46A',
        route_long_name: '',
        route_type: '3',
      }),
    ).toEqual({
      id: '5249_119606',
      agencyId: '7778019',
      shortName: '46A',
      longName: null,
      type: 3,
    });
  });

  it('rejects a route without any name', () => {
    expect(() => mapRoute({ route_id: '1', route_type: '3' })).toThrow(GtfsParseError);
  });

  it('maps a stop with default location type', () => {
    expect(
      mapStop({
        stop_id: '8220DB000319',
        stop_code: '319',
        stop_name: "O'Connell Street Upper",
        stop_lat: '53.3522',
        stop_lon: '-6.2610',
      }),
    ).toEqual({
      id: '8220DB000319',
      code: '319',
      name: "O'Connell Street Upper",
      lat: 53.3522,
      lon: -6.261,
      locationType: 0,
      parentStation: null,
    });
  });

  it('maps a calendar', () => {
    const result = mapCalendar({
      service_id: '1',
      monday: '1',
      tuesday: '1',
      wednesday: '1',
      thursday: '1',
      friday: '1',
      saturday: '0',
      sunday: '0',
      start_date: '20261214',
      end_date: '20270131',
    });
    expect(result).toMatchObject({ serviceId: '1', monday: true, saturday: false });
    expect(result.startDate).toEqual(new Date('2026-12-14T00:00:00Z'));
  });

  it('maps a calendar date', () => {
    expect(mapCalendarDate({ service_id: '1', date: '20261225', exception_type: '2' })).toEqual({
      serviceId: '1',
      date: new Date('2026-12-25T00:00:00Z'),
      exceptionType: 2,
    });
  });

  it('maps a trip', () => {
    expect(
      mapTrip({
        route_id: '5249_119606',
        service_id: '1',
        trip_id: '5249_1001',
        trip_headsign: 'Dun Laoghaire',
        direction_id: '0',
      }),
    ).toEqual({
      id: '5249_1001',
      routeId: '5249_119606',
      serviceId: '1',
      headsign: 'Dun Laoghaire',
      directionId: 0,
      shapeId: null,
    });
  });

  describe('mapStopTime', () => {
    const base = { trip_id: 't1', stop_id: 's1', stop_sequence: '3' };

    it('converts times to seconds after midnight', () => {
      expect(
        mapStopTime({ ...base, arrival_time: '24:03:00', departure_time: '24:03:30' }),
      ).toEqual({
        tripId: 't1',
        stopId: 's1',
        stopSequence: 3,
        arrivalSeconds: 86_580,
        departureSeconds: 86_610,
        stopHeadsign: null,
        pickupType: 0,
      });
    });

    it('reads whether riders can board', () => {
      const result = mapStopTime({ ...base, arrival_time: '10:00:00', pickup_type: '1' });
      expect(result.pickupType).toBe(1);
    });

    it('reuses the other time when one of them is empty', () => {
      const result = mapStopTime({ ...base, arrival_time: '', departure_time: '10:00:00' });
      expect(result.arrivalSeconds).toBe(36_000);
      expect(result.departureSeconds).toBe(36_000);
    });

    it('rejects a stop time without any time', () => {
      expect(() => mapStopTime(base)).toThrow(GtfsParseError);
    });
  });
});
