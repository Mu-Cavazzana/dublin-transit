'use client';

import Link from 'next/link';
import { useFavourites } from '@/hooks/use-favourites';
import { useNow } from '@/hooks/use-now';
import { useStopArrivals } from '@/hooks/use-stop-arrivals';
import type { FavouriteStop } from '@/lib/favourites';
import { formatWhen, stopKind } from '@/lib/format';
import { ChevronIcon, StarIcon } from './icons';
import { LuasLineDot, RowIcon } from './ui';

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
  const label = stopKind({ code: stop.code, isStation: !stop.code, luas });

  let detail = label;
  let when: { value: string; live: boolean } | null = null;
  if (state.status === 'ready') {
    const serverNow = now + state.clockOffsetMs;
    const next = state.data.arrivals.find(
      (arrival) =>
        (arrival.status === 'realtime' || arrival.status === 'scheduled') &&
        Date.parse(arrival.expectedArrival) > serverNow - 30_000,
    );
    if (next) {
      const time = formatWhen(
        (Date.parse(next.expectedArrival) - serverNow) / 1000,
        next.expectedArrival,
      );
      detail = `${label} · ${next.route.shortName ?? next.route.id} ${next.headsign ?? ''}`.trim();
      when = {
        value: time.unit ? `${time.value} ${time.unit}` : time.value,
        live: next.status === 'realtime',
      };
    } else {
      detail = `${label} · Nothing in the next two hours`;
    }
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
            <span className={`text-xs font-semibold ${when.live ? 'text-live' : 'text-muted'}`}>
              {when.live ? 'Live' : 'Scheduled'}
            </span>
          </span>
        ) : (
          <ChevronIcon size={18} className="text-muted" />
        )}
      </Link>
    </li>
  );
}
