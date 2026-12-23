import gtfsRealtime from 'gtfs-realtime-bindings';
import { createServer } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { ZipFile } from 'yazl';

/**
 * Stands in for the servers that the data comes from: Transport for Ireland, the NTA and the Luas
 * API. The buses pass every 10 minutes, day and night, so the tests work at any time.
 */

const EVERY_MINUTES = 10;

const STOPS = [
  // In the middle of the map that the home page opens with.
  ['8220DB000319', '319', 'Westmoreland Street', 53.3472, -6.2592],
  ['8220DB000271', '271', 'Trinity College', 53.3449, -6.2589],
  // The two platforms of a Luas stop.
  ['8220GA00074', '', 'Ranelagh', 53.3264, -6.2562],
  ['8220GA00075', '', 'Ranelagh', 53.3264, -6.2561],
];

const [WESTMORELAND, TRINITY, RANELAGH_NORTH, RANELAGH_SOUTH] = STOPS.map(([id]) => id);

const LINES = [
  // Always 3 minutes late.
  { name: '46A', to: 'Dun Laoghaire', minute: 0, delay: 180, stops: [WESTMORELAND, TRINITY] },
  // Without live times.
  { name: '16', to: 'Ballinteer', minute: 6, stops: [WESTMORELAND, TRINITY] },
  { name: '145', to: 'Ballywaltrim', minute: 8, canceled: true, stops: [WESTMORELAND, TRINITY] },
  {
    name: 'Green',
    to: 'Brides Glen',
    minute: 0,
    tram: true,
    stops: [RANELAGH_NORTH, RANELAGH_SOUTH],
  },
];

const TRIPS = LINES.flatMap((line) =>
  Array.from({ length: (24 * 60) / EVERY_MINUTES }, (_, index) => {
    const start = line.minute + index * EVERY_MINUTES;
    return { ...line, id: `${line.name}-${start}`, start };
  }),
);

/** Minutes since midnight as a GTFS time, which can go past 24:00:00. */
function gtfsTime(minutes: number): string {
  const [hour, minute] = [Math.floor(minutes / 60), minutes % 60];
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
}

/** The timetable, as a GTFS zip. */
function timetable(): Promise<Buffer> {
  const files: Record<string, (string | number)[][]> = {
    'agency.txt': [
      ['agency_id', 'agency_name', 'agency_url', 'agency_timezone'],
      ['test', 'Test', 'https://example.com', 'Europe/Dublin'],
    ],
    'calendar.txt': [
      [
        'service_id',
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
        'sunday',
        'start_date',
        'end_date',
      ],
      ['daily', 1, 1, 1, 1, 1, 1, 1, '20260101', '20991231'],
    ],
    'stops.txt': [['stop_id', 'stop_code', 'stop_name', 'stop_lat', 'stop_lon'], ...STOPS],
    'routes.txt': [
      ['route_id', 'agency_id', 'route_short_name', 'route_type'],
      ...LINES.map(({ name, tram }) => [name, 'test', name, tram ? 0 : 3]),
    ],
    'trips.txt': [
      ['trip_id', 'route_id', 'service_id', 'trip_headsign'],
      ...TRIPS.map(({ id, name, to }) => [id, name, 'daily', to]),
    ],
    'stop_times.txt': [
      ['trip_id', 'stop_id', 'stop_sequence', 'arrival_time', 'departure_time'],
      ...TRIPS.flatMap(({ id, start, stops }) =>
        stops.map((stop, index) => {
          const time = gtfsTime(start + index * 5);
          return [id, stop, index + 1, time, time];
        }),
      ),
    ],
  };
  const zip = new ZipFile();
  for (const [name, rows] of Object.entries(files)) {
    zip.addBuffer(Buffer.from(rows.map((row) => row.join(',')).join('\n')), name);
  }
  zip.end();
  return buffer(zip.outputStream);
}

/** The live times of the NTA, in GTFS-Realtime. */
function liveBuses(): Uint8Array {
  const { FeedMessage, TripDescriptor } = gtfsRealtime.transit_realtime;
  const { CANCELED, SCHEDULED } = TripDescriptor.ScheduleRelationship;
  return FeedMessage.encode({
    header: { gtfsRealtimeVersion: '2.0', timestamp: Math.floor(Date.now() / 1000) },
    entity: TRIPS.filter(({ delay, canceled }) => delay || canceled).map(
      ({ id, delay, canceled }) => ({
        id,
        tripUpdate: {
          trip: { tripId: id, scheduleRelationship: canceled ? CANCELED : SCHEDULED },
          stopTimeUpdate: delay ? [{ stopSequence: 1, arrival: { delay } }] : [],
        },
      }),
    ),
  }).finish();
}

const LUAS_STOPS = `
  <stops>
    <line name="Luas Green Line">
      <stop abrev="RAN" isParkRide="0" isCycleRide="1" lat="53.3264" long="-6.2562">Ranelagh</stop>
    </line>
  </stops>`;

const LUAS_FORECAST = `
  <stopInfo stop="Ranelagh" stopAbv="RAN">
    <message>Green Line services operating normally</message>
    <direction name="Inbound">
      <tram dueMins="4" destination="Parnell" />
      <tram dueMins="15" destination="Broombridge" />
    </direction>
    <direction name="Outbound">
      <tram dueMins="DUE" destination="Brides Glen" />
      <tram dueMins="20" destination="Sandyford" />
    </direction>
  </stopInfo>`;

const server = createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost');
  switch (pathname) {
    case '/health':
      return response.end('ok');
    case '/timetable.zip':
      return void timetable().then((zip) => response.end(zip));
    case '/live-buses':
      return response.end(liveBuses());
    case '/luas':
      return response.end(searchParams.get('action') === 'stops' ? LUAS_STOPS : LUAS_FORECAST);
    default:
      return response.writeHead(404).end();
  }
});
server.listen(Number(process.env.PORT));
