'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useAlerts } from '@/hooks/use-alerts';
import { useNow } from '@/hooks/use-now';
import { usePageTitle } from '@/hooks/use-page-title';
import { leaveTime } from '@/lib/alerts';
import { type Arrival, arrivalKey, type LuasDirection, type StopArrivals } from '@/lib/api';
import { busOf, canBoard, emptyMessage, stillExpected } from '@/lib/arrivals';
import { DIRECTION_NAMES, formatAge, formatLeave, isNormalService } from '@/lib/format';
import { isSameBus } from '@/lib/kept-alerts';
import { AlertSheet } from './alert-sheet';
import { ArrivalRow, NextArrival, type Reminder } from './arrival-times';
import { DataCredits } from './data-credits';
import { BackIcon } from './icons';
import { SaveButton } from './save-button';
import { StopsMap } from './stops-map';
import { StopKind } from './ui';

const STOP_ZOOM = 16;
/** A bus closer than this has no reminder: the shortest walk is a minute, plus one to get ready. */
const SHORTEST_NOTICE_SECONDS = 120;

/** The arrivals of a stop under a small map, counting down every second. */
export function ArrivalsBoard({
  data,
  receivedAt,
  clockOffsetMs,
  stale,
}: {
  data: StopArrivals;
  receivedAt: number;
  clockOffsetMs: number;
  stale: boolean;
}) {
  const now = useNow();
  const serverNow = now + clockOffsetMs;
  const secondsUntil = (arrival: Arrival) =>
    (Date.parse(arrival.expectedArrival) - serverNow) / 1000;

  const upcoming = stillExpected(data.arrivals, serverNow);
  const next = upcoming.find(canBoard);
  const rest = upcoming.filter((arrival) => arrival !== next);
  const { stop, luas } = data;
  usePageTitle(stop.name);
  // A live Luas forecast splits the trams by direction; the timetable fallback does not.
  const byDirection = luas?.source === 'forecast';
  const empty = emptyMessage(luas, stale);
  // This component renders every second: the same array keeps the map from drawing again.
  const mapStops = useMemo(() => [{ ...stop, luas }], [stop, luas]);
  const updated = (
    <p className={`text-[13px] ${stale ? 'text-danger' : 'text-muted'}`}>
      {stale
        ? `Offline · updated ${formatAge((now - receivedAt) / 1000)}`
        : `Updated ${formatAge((now - receivedAt) / 1000)}`}
    </p>
  );

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <div className="relative h-[240px] shrink-0 bg-surface">
        <StopsMap
          label={`Map showing ${stop.name}`}
          className="absolute inset-0"
          interactive={false}
          initialCentre={[stop.lon, stop.lat]}
          initialZoom={STOP_ZOOM}
          stops={mapStops}
          selectedId={stop.id}
        />
        <Link
          href="/"
          aria-label="Back to the map"
          className="absolute top-4 left-4 flex size-11 items-center justify-center rounded-full bg-white shadow-float"
        >
          <BackIcon size={22} />
        </Link>
        <div className="absolute top-4 right-4">
          <SaveButton stop={stop} />
        </div>
      </div>

      <div className="relative z-10 -mt-5 flex flex-1 flex-col gap-3.5 rounded-t-[20px] bg-paper px-4 pt-2.5 pb-8 shadow-sheet">
        <span aria-hidden="true" className="h-[5px] w-10 self-center rounded-full bg-[#d6d6d6]" />
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[28px] leading-tight font-bold tracking-tight">
            {stop.name}
          </h1>
          <p className="text-[15px] text-muted">
            <StopKind stop={{ ...stop, luas }} />
          </p>
        </div>

        {luas?.message && <LineMessage message={luas.message} />}

        {byDirection ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold">Next trams</h2>
              {updated}
            </div>
            {(['inbound', 'outbound'] as const).map((direction) => (
              <DirectionSection
                key={direction}
                direction={direction}
                arrivals={upcoming.filter((arrival) => arrival.direction === direction)}
                empty={empty}
                stale={stale}
                secondsUntil={secondsUntil}
              />
            ))}
          </>
        ) : (
          <TimetableArrivals
            stopId={stop.id}
            serverNow={serverNow}
            next={next}
            rest={rest}
            updated={updated}
            empty={empty}
            stale={stale}
            secondsUntil={secondsUntil}
          />
        )}

        <div className="mt-auto pt-3">
          <DataCredits />
        </div>
      </div>
    </main>
  );
}

/**
 * The next arrival as a countdown, then the others, for a bus stop or a station. Each bus can
 * have a "time to leave" alert.
 */
function TimetableArrivals({
  stopId,
  serverNow,
  next,
  rest,
  updated,
  empty,
  stale,
  secondsUntil,
}: {
  stopId: string;
  serverNow: number;
  next: Arrival | undefined;
  rest: Arrival[];
  updated: React.ReactNode;
  empty: string;
  stale: boolean;
  secondsUntil: (arrival: Arrival) => number;
}) {
  const alerts = useAlerts();
  /** The key of the arrival whose sheet is open. */
  const [openKey, setOpenKey] = useState<string | null>(null);

  const findAlert = (arrival: Arrival) => {
    const bus = busOf(arrival, stopId);
    return { bus, alert: bus ? alerts.find((alert) => isSameBus(alert, bus)) : undefined };
  };
  const reminderOf = (arrival: Arrival): Reminder | undefined => {
    const { bus, alert } = findAlert(arrival);
    const isLate = secondsUntil(arrival) < SHORTEST_NOTICE_SECONDS;
    // Without a connection a new alert has no way to the server.
    if (!bus || (!alert && (isLate || stale))) return undefined;
    return {
      label: alert ? formatLeave(leaveTime(arrival, alert.walkMinutes), serverNow) : null,
      onOpen: () => setOpenKey(arrivalKey(arrival)),
    };
  };
  const reminders = rest.map(reminderOf);

  const open = [...(next ? [next] : []), ...rest].find((each) => arrivalKey(each) === openKey);
  const { bus, alert } = open ? findAlert(open) : {};

  return (
    <>
      {next ? (
        <NextArrival
          arrival={next}
          seconds={secondsUntil(next)}
          stale={stale}
          reminder={reminderOf(next)}
        />
      ) : (
        <p className="rounded-2xl bg-surface p-4 text-[15px]">{empty}</p>
      )}

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Next arrivals</h2>
        {updated}
      </div>

      {rest.length > 0 ? (
        <ul className="-mt-1.5 flex flex-col">
          {rest.map((arrival, index) => (
            <ArrivalRow
              key={arrivalKey(arrival)}
              arrival={arrival}
              seconds={secondsUntil(arrival)}
              stale={stale}
              reminder={reminders[index]}
              alignTime={reminders.some(Boolean)}
            />
          ))}
        </ul>
      ) : (
        !stale && <p className="text-sm text-muted">No other arrivals in the next two hours.</p>
      )}

      {open && bus && (
        <AlertSheet
          bus={bus}
          arrival={open}
          alert={alert}
          stale={stale}
          serverNow={serverNow}
          onClose={() => setOpenKey(null)}
        />
      )}
    </>
  );
}

/** One direction of a Luas stop: its next tram as a countdown, then the others. */
function DirectionSection({
  direction,
  arrivals,
  empty,
  stale,
  secondsUntil,
}: {
  direction: LuasDirection;
  arrivals: Arrival[];
  empty: string;
  stale: boolean;
  secondsUntil: (arrival: Arrival) => number;
}) {
  const [first, ...others] = arrivals;
  const { title, detail } = DIRECTION_NAMES[direction];
  const headingId = `direction-${direction}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2">
        <h3 id={headingId} className="font-display text-base font-bold">
          {title}
        </h3>
        <span className="text-[13px] text-muted">{detail}</span>
      </div>
      {first ? (
        <>
          <NextArrival arrival={first} seconds={secondsUntil(first)} stale={stale} />
          {others.length > 0 && (
            <ul className="flex flex-col">
              {others.map((arrival) => (
                <ArrivalRow
                  key={arrivalKey(arrival)}
                  arrival={arrival}
                  seconds={secondsUntil(arrival)}
                  stale={stale}
                />
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="rounded-2xl bg-surface p-4 text-[15px]">{empty}</p>
      )}
    </section>
  );
}

/** The Luas line's service message: quiet when all is well, boxed when there is a problem. */
function LineMessage({ message }: { message: string }) {
  if (isNormalService(message)) {
    return <p className="-mt-1.5 text-sm text-muted">{message}</p>;
  }
  return (
    <p role="status" className="rounded-2xl border-2 border-ink p-4 text-[15px] font-semibold">
      {message}
    </p>
  );
}
