import type { Prisma } from '../generated/prisma/client';
import {
  GtfsParseError,
  type GtfsRow,
  optional,
  parseFlag,
  parseFloatField,
  parseGtfsDate,
  parseGtfsTime,
  parseInteger,
  parseOptionalInteger,
  required,
} from './gtfs-parsers';

/**
 * Maps one row of each GTFS file to the matching Prisma create input.
 * Each mapper throws a GtfsParseError when the row is invalid.
 */

export function mapAgency(row: GtfsRow): Prisma.AgencyCreateManyInput {
  return {
    // agency_id is optional when the feed has a single agency.
    id: optional(row, 'agency_id') ?? 'default',
    name: required(row, 'agency_name'),
    url: required(row, 'agency_url'),
    timezone: required(row, 'agency_timezone'),
  };
}

export function mapRoute(row: GtfsRow): Prisma.RouteCreateManyInput {
  const shortName = optional(row, 'route_short_name');
  const longName = optional(row, 'route_long_name');
  if (shortName === null && longName === null) {
    throw new GtfsParseError('Route needs route_short_name or route_long_name');
  }
  return {
    id: required(row, 'route_id'),
    agencyId: optional(row, 'agency_id') ?? 'default',
    shortName,
    longName,
    type: parseInteger(required(row, 'route_type'), 'route_type'),
  };
}

export function mapStop(row: GtfsRow): Prisma.StopCreateManyInput {
  return {
    id: required(row, 'stop_id'),
    code: optional(row, 'stop_code'),
    name: required(row, 'stop_name'),
    lat: parseFloatField(required(row, 'stop_lat'), 'stop_lat'),
    lon: parseFloatField(required(row, 'stop_lon'), 'stop_lon'),
    locationType: parseOptionalInteger(row, 'location_type') ?? 0,
    parentStation: optional(row, 'parent_station'),
  };
}

export function mapCalendar(row: GtfsRow): Prisma.CalendarCreateManyInput {
  const day = (field: string) => parseFlag(required(row, field), field);
  return {
    serviceId: required(row, 'service_id'),
    monday: day('monday'),
    tuesday: day('tuesday'),
    wednesday: day('wednesday'),
    thursday: day('thursday'),
    friday: day('friday'),
    saturday: day('saturday'),
    sunday: day('sunday'),
    startDate: parseGtfsDate(required(row, 'start_date')),
    endDate: parseGtfsDate(required(row, 'end_date')),
  };
}

export function mapCalendarDate(row: GtfsRow): Prisma.CalendarDateCreateManyInput {
  return {
    serviceId: required(row, 'service_id'),
    date: parseGtfsDate(required(row, 'date')),
    exceptionType: parseInteger(required(row, 'exception_type'), 'exception_type'),
  };
}

export function mapTrip(row: GtfsRow): Prisma.TripCreateManyInput {
  return {
    id: required(row, 'trip_id'),
    routeId: required(row, 'route_id'),
    serviceId: required(row, 'service_id'),
    headsign: optional(row, 'trip_headsign'),
    directionId: parseOptionalInteger(row, 'direction_id'),
    shapeId: optional(row, 'shape_id'),
  };
}

export function mapStopTime(row: GtfsRow): Prisma.StopTimeCreateManyInput {
  // GTFS allows one of the two times to be empty; reuse the other one.
  const arrival = optional(row, 'arrival_time');
  const departure = optional(row, 'departure_time');
  const arrivalTime = arrival ?? departure;
  const departureTime = departure ?? arrival;
  if (arrivalTime === null || departureTime === null) {
    // Untimed stops (interpolated) are not supported yet: the NTA feed always has times.
    throw new GtfsParseError('Stop time has neither arrival_time nor departure_time');
  }
  return {
    tripId: required(row, 'trip_id'),
    stopSequence: parseInteger(required(row, 'stop_sequence'), 'stop_sequence'),
    stopId: required(row, 'stop_id'),
    arrivalSeconds: parseGtfsTime(arrivalTime),
    departureSeconds: parseGtfsTime(departureTime),
    stopHeadsign: optional(row, 'stop_headsign'),
    pickupType: parseOptionalInteger(row, 'pickup_type') ?? 0,
  };
}
