'use client';

import Link from 'next/link';
import { useFavourites } from '@/hooks/use-favourites';
import { useNow } from '@/hooks/use-now';
import { useStopArrivals } from '@/hooks/use-stop-arrivals';
import { canCountOn, hasNoSignal, laterArrival, stillExpected } from '@/lib/arrivals';
import type { FavouriteStop } from '@/lib/favourites';
import { formatClock, formatDay, formatWhen, stopKind } from '@/lib/format';
import { ChevronIcon, StarIcon } from './icons';
import { ArrivalSource, LuasLineDot, RowIcon } from './ui';

/** The stops saved on this device, each with its next bus or tram. */
export function SavedStops() {
  const favourites = useFavourites();

  return (
    <div className="flex flex-col">
      <h2 className="mb-1 font-display text-lg font-bold">Saved</h2>
      {favourites.length === 0 ? (
        <p className="pb-1 text-sm text-muted">
          Tap Save on a stop to keep it here with its next bus.
        </p>
      ) : (
        <ul className="flex flex-col">
          {favourites.map((stop) => (
            <SavedStopRow key={stop.id} stop={stop} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SavedStopRow({ stop }: { stop: FavouriteStop }) {
  const { state } = useStopArrivals(stop.id);
  const now = useNow();
  const luas = state.status === 'ready' ? state.data.luas : null;
  // What was saved does not tell a station from a stop, only its arrivals do.
  const { isStation } = state.status === 'ready' ? state.data.stop : { isStation: !stop.code };
  const label = stopKind({ code: stop.code, isStation, luas });

  let detail = label;
  let when: { value: string; source: React.ReactNode } | null = null;
  if (state.status === 'ready') {
    const serverNow = now + state.clockOffsetMs;
    const upcoming = stillExpected(state.data.arrivals, serverNow);
    // A bus without a live signal only when there is no other to wait for.
    const next = upcoming.find(canCountOn) ?? upcoming.find(hasNoSignal);
    const later = laterArrival(state.data, serverNow);
    if (next) {
      const seconds = (Date.parse(next.expectedArrival) - serverNow) / 1000;
      const time = hasNoSignal(next)
        ? { value: formatClock(next.expectedArrival), unit: '' }
        : formatWhen(seconds, next.expectedArrival);
      detail = `${label} · ${next.route.shortName ?? next.route.id} ${next.headsign ?? ''}`.trim();
      when = {
        value: time.unit ? `${time.value} ${time.unit}` : time.value,
        source: <ArrivalSource arrival={next} stale={state.stale} />,
      };
    } else if (later) {
      detail =
        `${label} · ${later.route.shortName ?? later.route.id} ${later.headsign ?? ''}`.trim();
      when = {
        value: formatClock(later.scheduledArrival),
        source: (
          <span className="text-xs font-semibold text-muted">
            {formatDay(later.scheduledArrival, serverNow)}
          </span>
        ),
      };
    } else if (state.stale) {
      detail = `${label} · Offline`;
    } else if (luas?.source === 'forecast') {
      detail = `${label} · No trams forecast`;
    } else {
      detail = `${label} · Nothing in the next two hours`;
    }
  } else if (state.status === 'not-found') {
    detail = `${label} · Not in the timetable`;
  } else if (state.status === 'error') {
    detail = `${label} · Could not load arrivals`;
  }

  return (
    <li className="border-b border-line">
      <Link
        href={`/stops/${encodeURIComponent(stop.id)}`}
        className="flex min-h-16 items-center gap-3.5 py-2"
      >
        <RowIcon>
          <StarIcon filled />
        </RowIcon>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-semibold">{stop.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
            {luas && <LuasLineDot line={luas.line} />}
            <span className="truncate">{detail}</span>
          </span>
        </span>
        {when ? (
          <span className="flex shrink-0 flex-col items-end">
            <span className="font-display text-[17px] font-bold tabular-nums">{when.value}</span>
            {when.source}
          </span>
        ) : (
          <ChevronIcon size={18} className="text-muted" />
        )}
      </Link>
    </li>
  );
}
