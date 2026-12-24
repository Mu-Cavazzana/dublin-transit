'use client';

import { use } from 'react';
import { EVERY_ARRIVAL, useStopArrivals } from '@/hooks/use-stop-arrivals';
import { ArrivalsBoard } from './arrivals-board';
import { MessagePage, RetryButton } from './message-page';

/** The page of a stop: its next arrivals, or why they cannot be shown. */
export function StopView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StopById stopId={decodeURIComponent(id)} />;
}

export function StopById({ stopId }: { stopId: string }) {
  // All of them, so that the filter by line finds the ones that the list has no room for.
  const { state, retry } = useStopArrivals(stopId, EVERY_ARRIVAL);

  if (state.status === 'loading') {
    return <StopViewSkeleton />;
  }
  if (state.status === 'not-found') {
    return (
      <MessagePage title="Stop not found">
        This stop is not in the timetable. It may have been removed or renumbered.
      </MessagePage>
    );
  }
  if (state.status === 'error') {
    return (
      <MessagePage title="Could not load arrivals">
        Check your connection and try again.
        <RetryButton onClick={retry} />
      </MessagePage>
    );
  }
  return (
    <ArrivalsBoard
      data={state.data}
      receivedAt={state.receivedAt}
      clockOffsetMs={state.clockOffsetMs}
      stale={state.stale}
    />
  );
}

export function StopViewSkeleton() {
  return (
    <main aria-busy="true" className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <span className="sr-only">Loading arrivals…</span>
      <div className="h-[240px] bg-surface" />
      <div className="relative -mt-5 flex flex-col gap-3.5 rounded-t-[20px] bg-paper px-4 pt-8">
        <div className="h-8 w-2/3 rounded-lg bg-surface" />
        <div className="h-[86px] rounded-2xl bg-surface" />
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="h-14 rounded-lg bg-surface" />
        ))}
      </div>
    </main>
  );
}
