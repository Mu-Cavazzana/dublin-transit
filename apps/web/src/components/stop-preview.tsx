'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { useNow } from '@/hooks/use-now';
import { useStopArrivals } from '@/hooks/use-stop-arrivals';
import { arrivalKey, type StopSummary } from '@/lib/api';
import { canBoard, emptyMessage, hasNoSignal, laterArrival, stillExpected } from '@/lib/arrivals';
import { formatClock, formatWhen } from '@/lib/format';
import { LaterArrival } from './arrival-times';
import { CloseIcon } from './icons';
import { SaveButton } from './save-button';
import { ArrivalSource, RouteBadge } from './ui';

/** How many arrivals the map preview shows. */
const PREVIEW_COUNT = 3;

/** A stop picked on the map: its next arrivals and a link to all of them. */
export function StopPreview({
  stop,
  subtitle,
  onClose,
}: {
  stop: StopSummary;
  subtitle: React.ReactNode;
  onClose: () => void;
}) {
  const { state } = useStopArrivals(stop.id);
  const now = useNow();
  const heading = useRef<HTMLHeadingElement>(null);

  // The row that opened the preview is gone: go on from the stop's name, which is read aloud.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-display text-[22px] leading-tight font-bold tracking-tight outline-none"
          >
            {stop.name}
          </h1>
          <p className="text-sm text-muted">{subtitle}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <SaveButton stop={stop} variant="round" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stop"
            className="flex size-11 items-center justify-center rounded-full bg-surface"
          >
            <CloseIcon size={18} />
          </button>
        </div>
      </div>

      <div aria-live="polite">
        {state.status === 'loading' && (
          <div className="flex gap-2" aria-label="Loading arrivals">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-[88px] flex-1 rounded-xl bg-surface" />
            ))}
          </div>
        )}
        {(state.status === 'error' || state.status === 'not-found') && (
          <p className="text-sm text-danger">Could not load the arrivals for this stop.</p>
        )}
        {state.status === 'ready' &&
          (() => {
            const serverNow = now + state.clockOffsetMs;
            const next = stillExpected(state.data.arrivals, serverNow)
              .filter(canBoard)
              .slice(0, PREVIEW_COUNT);
            if (next.length === 0) {
              const later = laterArrival(state.data, serverNow);
              return (
                <div className="flex flex-col gap-2.5">
                  <p className="text-sm text-muted">{emptyMessage(state.data.luas, state.stale)}</p>
                  {later && (
                    <div className="rounded-xl bg-surface px-3 py-2.5">
                      <LaterArrival next={later} serverNow={serverNow} />
                    </div>
                  )}
                </div>
              );
            }
            return (
              <ul className="flex gap-2">
                {next.map((arrival) => {
                  const { expectedArrival } = arrival;
                  const seconds = (Date.parse(expectedArrival) - serverNow) / 1000;
                  const when = hasNoSignal(arrival)
                    ? { value: formatClock(expectedArrival), unit: '' }
                    : formatWhen(seconds, expectedArrival);
                  return (
                    <li
                      key={arrivalKey(arrival)}
                      className="flex flex-1 flex-col gap-1.5 rounded-xl bg-surface px-3 py-2.5"
                    >
                      <span className="self-start">
                        <RouteBadge route={arrival.route} tone="dark" size="sm" />
                      </span>
                      <span className="font-display text-lg font-bold tabular-nums">
                        {when.value}
                        {when.unit && ` ${when.unit}`}
                      </span>
                      <ArrivalSource arrival={arrival} stale={state.stale} />
                    </li>
                  );
                })}
              </ul>
            );
          })()}
      </div>

      <Link
        href={`/stops/${encodeURIComponent(stop.id)}`}
        className="flex h-13 items-center justify-center rounded-xl bg-ink font-semibold text-white"
      >
        See all arrivals
      </Link>
    </div>
  );
}
