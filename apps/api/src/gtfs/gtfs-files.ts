import type { CopyValue } from './copy-text';
import type { FileIds } from './feed-ids';
import {
  mapAgency,
  mapCalendar,
  mapCalendarDate,
  mapRoute,
  mapStop,
  mapStopTime,
  mapTrip,
} from './gtfs-mappers';
import type { GtfsRow } from './gtfs-parsers';

/** How a GTFS file becomes a table of the timetable. */
export interface GtfsFile extends FileIds {
  table: string;
  required: boolean;
  /** The columns that the importer fills, in the order of the values below. */
  columns: string[];
  /** The values of a row, or a GtfsParseError when the row is invalid. */
  values: (row: GtfsRow) => CopyValue[];
}

function gtfsFile<T extends object>(
  { name, id, needs, required = true }: FileIds & { required?: boolean },
  table: string,
  map: (row: GtfsRow) => T,
  /** The field that fills each column. */
  columns: Record<string, keyof T>,
): GtfsFile {
  const fields = Object.values(columns);
  return {
    name,
    id,
    needs,
    required,
    table,
    columns: Object.keys(columns),
    values: (row) => {
      const mapped = map(row);
      return fields.map((field) => mapped[field] as CopyValue);
    },
  };
}

/** The files the importer reads, each one after the files that it needs. */
export const GTFS_FILES: GtfsFile[] = [
  gtfsFile({ name: 'agency.txt', id: ['agency_id'] }, 'agencies', mapAgency, {
    agency_id: 'id',
    agency_name: 'name',
    agency_url: 'url',
    agency_timezone: 'timezone',
  }),
  gtfsFile(
    { name: 'routes.txt', id: ['route_id'], needs: { agency_id: 'agency.txt' } },
    'routes',
    mapRoute,
    {
      route_id: 'id',
      agency_id: 'agencyId',
      route_short_name: 'shortName',
      route_long_name: 'longName',
      route_type: 'type',
    },
  ),
  gtfsFile({ name: 'stops.txt', id: ['stop_id'] }, 'stops', mapStop, {
    stop_id: 'id',
    stop_code: 'code',
    stop_name: 'name',
    stop_lat: 'lat',
    stop_lon: 'lon',
    location_type: 'locationType',
    parent_station: 'parentStation',
  }),
  gtfsFile({ name: 'calendar.txt', id: ['service_id'], required: false }, 'calendar', mapCalendar, {
    service_id: 'serviceId',
    monday: 'monday',
    tuesday: 'tuesday',
    wednesday: 'wednesday',
    thursday: 'thursday',
    friday: 'friday',
    saturday: 'saturday',
    sunday: 'sunday',
    start_date: 'startDate',
    end_date: 'endDate',
  }),
  gtfsFile(
    { name: 'calendar_dates.txt', id: ['service_id', 'date'], required: false },
    'calendar_dates',
    mapCalendarDate,
    { service_id: 'serviceId', date: 'date', exception_type: 'exceptionType' },
  ),
  gtfsFile(
    { name: 'trips.txt', id: ['trip_id'], needs: { route_id: 'routes.txt' } },
    'trips',
    mapTrip,
    {
      trip_id: 'id',
      route_id: 'routeId',
      service_id: 'serviceId',
      trip_headsign: 'headsign',
      direction_id: 'directionId',
      shape_id: 'shapeId',
    },
  ),
  gtfsFile(
    // No id here: remembering millions of rows takes too much memory, so PostgreSQL looks for
    // repeated ones after the file is loaded.
    { name: 'stop_times.txt', needs: { trip_id: 'trips.txt', stop_id: 'stops.txt' } },
    'stop_times',
    mapStopTime,
    {
      trip_id: 'tripId',
      stop_sequence: 'stopSequence',
      stop_id: 'stopId',
      arrival_seconds: 'arrivalSeconds',
      departure_seconds: 'departureSeconds',
      stop_headsign: 'stopHeadsign',
      pickup_type: 'pickupType',
    },
  ),
];
