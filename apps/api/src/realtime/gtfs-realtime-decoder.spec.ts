import { transit_realtime } from 'gtfs-realtime-bindings';
import { decodeTripUpdatesFeed, GtfsRealtimeDecodeError } from './gtfs-realtime-decoder';

const { FeedMessage, FeedHeader, TripDescriptor, TripUpdate } = transit_realtime;

/** Builds an encoded feed, the way the NTA API sends it. */
function encodeFeed(entity: transit_realtime.IFeedEntity[], timestamp = 1_797_436_800): Uint8Array {
  return FeedMessage.encode(
    FeedMessage.fromObject({
      header: {
        gtfsRealtimeVersion: '2.0',
        incrementality: FeedHeader.Incrementality.FULL_DATASET,
        timestamp,
      },
      entity,
    }),
  ).finish();
}

describe('decodeTripUpdatesFeed', () => {
  it('decodes trip updates with their stop time updates', () => {
    const buffer = encodeFeed([
      {
        id: '1',
        tripUpdate: {
          trip: { tripId: 'T1', routeId: 'R1', startDate: '20261216' },
          timestamp: 1_797_436_790,
          stopTimeUpdate: [
            { stopSequence: 1, stopId: 'S1', departure: { delay: 60 } },
            { stopSequence: 2, stopId: 'S2', arrival: { delay: 90, time: 1_797_437_000 } },
          ],
        },
      },
    ]);

    expect(decodeTripUpdatesFeed(buffer)).toEqual({
      timestamp: 1_797_436_800,
      tripUpdates: [
        {
          tripId: 'T1',
          routeId: 'R1',
          startDate: '20261216',
          scheduleRelationship: 'SCHEDULED',
          delay: null,
          timestamp: 1_797_436_790,
          stopTimeUpdates: [
            {
              stopSequence: 1,
              stopId: 'S1',
              arrival: null,
              departure: { delay: 60, time: null },
              scheduleRelationship: 'SCHEDULED',
            },
            {
              stopSequence: 2,
              stopId: 'S2',
              arrival: { delay: 90, time: 1_797_437_000 },
              departure: null,
              scheduleRelationship: 'SCHEDULED',
            },
          ],
        },
      ],
    });
  });

  it('keeps canceled trips and skipped stops', () => {
    const buffer = encodeFeed([
      {
        id: '1',
        tripUpdate: {
          trip: {
            tripId: 'T1',
            scheduleRelationship: TripDescriptor.ScheduleRelationship.CANCELED,
          },
        },
      },
      {
        id: '2',
        tripUpdate: {
          trip: { tripId: 'T2' },
          stopTimeUpdate: [
            {
              stopSequence: 3,
              scheduleRelationship: TripUpdate.StopTimeUpdate.ScheduleRelationship.SKIPPED,
            },
          ],
        },
      },
    ]);

    const { tripUpdates } = decodeTripUpdatesFeed(buffer);

    expect(tripUpdates[0]).toMatchObject({ tripId: 'T1', scheduleRelationship: 'CANCELED' });
    expect(tripUpdates[1].stopTimeUpdates[0]).toMatchObject({
      stopSequence: 3,
      stopId: null,
      scheduleRelationship: 'SKIPPED',
    });
  });

  it('ignores deleted entities, vehicle positions and trips without a trip_id', () => {
    const buffer = encodeFeed([
      { id: '1', isDeleted: true, tripUpdate: { trip: { tripId: 'T1' } } },
      { id: '2', vehicle: { trip: { tripId: 'T2' } } },
      { id: '3', tripUpdate: { trip: { routeId: 'R1' } } },
      { id: '4', tripUpdate: { trip: { tripId: 'T4' } } },
    ]);

    const { tripUpdates } = decodeTripUpdatesFeed(buffer);

    expect(tripUpdates.map((update) => update.tripId)).toEqual(['T4']);
  });

  it('rejects bytes that are not a GTFS-Realtime feed', () => {
    expect(() => decodeTripUpdatesFeed(new Uint8Array([0xff, 0xff, 0xff]))).toThrow(
      GtfsRealtimeDecodeError,
    );
  });

  it('rejects a feed without a header timestamp', () => {
    const buffer = FeedMessage.encode(
      FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '2.0' }, entity: [] }),
    ).finish();

    expect(() => decodeTripUpdatesFeed(buffer)).toThrow('Feed header has no timestamp');
  });
});
