'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useNow } from '@/hooks/use-now';
import { usePageTitle } from '@/hooks/use-page-title';
import { useReminders } from '@/hooks/use-reminders';
import { LIST_COUNT } from '@/hooks/use-stop-arrivals';
import { type Arrival, arrivalKey, type LuasDirection, type StopArrivals } from '@/lib/api';
import {
  canCountOn,
  emptyMessage,
  hasNoSignal,
  laterArrival,
  lineOf,
  linesOf,
  stillExpected,
} from '@/lib/arrivals';
import { DIRECTION_NAMES, formatAge, isNormalService } from '@/lib/format';
import { AlertSheet } from './alert-sheet';
import { ArrivalRow, LaterArrival, NextArrival, NoSignalBox, type Reminder } from './arrival-times';
import { DataCredits } from './data-credits';
import { BackIcon } from './icons';
import { LineFilter } from './line-filter';
import { SaveButton } from './save-button';
import { StopsMap } from './stops-map';
import { StopKind } from './ui';

const STOP_ZOOM = 16;

/**
 * The arrivals of a stop under a small map, counting down every second. Each bus or tram can have
 * a "time to leave" alert. Where many lines stop, the user can choose to see only one. The next one
 * is the first that riders can count on, after a warning about the ones before it.
 */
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
  const [line, setLine] = useState<string | null>(null);
  // The chosen line stays on the page after its last bus.
  const lines = linesOf(upcoming, line);
  const shown = upcoming
    .filter((arrival) => line === null || lineOf(arrival) === line)
    .slice(0, line === null ? LIST_COUNT : undefined);
  const next = shown.find(canCountOn);
  const lost = shown.slice(0, next && shown.indexOf(next)).filter(hasNoSignal);
  const rest = shown.filter((arrival) => arrival !== next && !lost.includes(arrival));
  const { stop, luas } = data;
  usePageTitle(stop.name);
  const { reminderOf, open, close } = useReminders(data, { arrivals: upcoming, serverNow, stale });
  // A live Luas forecast splits the trams by direction; the timetable fallback does not.
  const byDirection = luas?.source === 'forecast';
  const empty =
    lost.length > 0
      ? `No other ${line ?? 'buses or trams'} in the next two hours.`
      : emptyMessage(luas, stale, line);
  const later = laterArrival(data, serverNow);
  const nothingComing = (
    <div className="flex flex-col gap-3.5 rounded-2xl bg-surface p-4">
      <p className="text-[15px]">{empty}</p>
      {later && (line === null || lineOf(later) === line) && (
        <LaterArrival next={later} serverNow={serverNow} />
      )}
    </div>
  );
  // Without any live times, a warning about each bus would say nothing about that bus.
  const noLiveTimes = !stale && luas === null && data.realtimeUpdatedAt === null;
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

        {(lines.length > 1 || line !== null) && (
          <LineFilter lines={lines} chosen={line} onChoose={setLine} />
        )}

        {noLiveTimes && upcoming.length > 0 && (
          <p role="status" className="rounded-2xl bg-surface px-4 py-3.5 text-[15px]">
            <strong className="font-semibold">No live times right now.</strong> The times below are
            from the timetable.
          </p>
        )}

        {lost.length > 0 && (
          <NoSignalBox arrivals={lost} serverNow={serverNow} reminderOf={reminderOf} />
        )}

        {byDirection ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold">Next trams</h2>
              {updated}
            </div>
            {upcoming.length === 0
              ? nothingComing
              : (['inbound', 'outbound'] as const).map((direction) => (
                  <DirectionSection
                    key={direction}
                    direction={direction}
                    arrivals={upcoming.filter((arrival) => arrival.direction === direction)}
                    empty={empty}
                    stale={stale}
                    secondsUntil={secondsUntil}
                    reminderOf={reminderOf}
                  />
                ))}
          </>
        ) : (
          <TimetableArrivals
            next={next}
            rest={rest}
            line={line}
            updated={updated}
            nothingComing={nothingComing}
            stale={stale}
            secondsUntil={secondsUntil}
            reminderOf={reminderOf}
          />
        )}

        <div className="mt-auto pt-3">
          <DataCredits />
        </div>
      </div>

      {open && <AlertSheet {...open} stale={stale} serverNow={serverNow} onClose={close} />}
    </main>
  );
}

/** The next arrival as a countdown, then the others, for a bus stop or a station. */
function TimetableArrivals({
  next,
  rest,
  line,
  updated,
  nothingComing,
  stale,
  secondsUntil,
  reminderOf,
}: {
  next: Arrival | undefined;
  rest: Arrival[];
  /** The only line on the page, or null for all of them. */
  line: string | null;
  updated: React.ReactNode;
  /** What to show without a next arrival. */
  nothingComing: React.ReactNode;
  stale: boolean;
  secondsUntil: (arrival: Arrival) => number;
  reminderOf: (arrival: Arrival) => Reminder | undefined;
}) {
  const reminders = rest.map(reminderOf);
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
        nothingComing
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
        !stale && (
          <p className="text-sm text-muted">No other {line ?? 'arrivals'} in the next two hours.</p>
        )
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
  reminderOf,
}: {
  direction: LuasDirection;
  arrivals: Arrival[];
  empty: string;
  stale: boolean;
  secondsUntil: (arrival: Arrival) => number;
  reminderOf: (arrival: Arrival) => Reminder | undefined;
}) {
  const [first, ...others] = arrivals;
  const reminders = others.map(reminderOf);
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
          <NextArrival
            arrival={first}
            seconds={secondsUntil(first)}
            stale={stale}
            reminder={reminderOf(first)}
          />
          {others.length > 0 && (
            <ul className="flex flex-col">
              {others.map((arrival, index) => (
                <ArrivalRow
                  // The time of a tram changes with every forecast. As a key it would make a new
                  // row each time, and take the focus away from its button.
                  key={index}
                  arrival={arrival}
                  seconds={secondsUntil(arrival)}
                  stale={stale}
                  reminder={reminders[index]}
                  alignTime={reminders.some(Boolean)}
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
