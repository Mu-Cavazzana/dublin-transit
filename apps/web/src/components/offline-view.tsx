'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { DataCredits } from './data-credits';
import { RetryButton } from './message-page';
import { SavedStops } from './saved-stops';
import { StopById } from './stop-view';
import { BrandPill } from './ui';

/** How often to look if the server can be reached again. */
export const CHECK_MS = 10_000;

const neverChanges = () => () => {};

/**
 * What the app shows while its server cannot be reached: the last known times of a stop at the
 * address of that stop, and of the saved stops everywhere else.
 */
export function OfflineView() {
  useReloadOnceReachable();
  // The service worker shows this page at the address of any other, which only the browser knows.
  const path = useSyncExternalStore(
    neverChanges,
    () => location.pathname,
    () => '',
  );
  const stopId = /^\/stops\/([^/]+)$/.exec(path)?.[1];
  if (stopId) {
    return <StopById stopId={decodeURIComponent(stopId)} />;
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 pt-4 pb-8">
      <div className="flex">
        <BrandPill />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[28px] leading-tight font-bold tracking-tight">
          No connection
        </h1>
        <p className="text-muted">
          The app cannot reach its server. It opens by itself as soon as it can.
        </p>
        <RetryButton onClick={() => location.reload()} />
      </div>
      <SavedStops />
      <div className="mt-auto">
        <DataCredits />
      </div>
    </main>
  );
}

/** Loads the page that the user asked for as soon as the server answers again. */
function useReloadOnceReachable(): void {
  useEffect(() => {
    const check = async () => {
      try {
        const { status } = await fetch(location.href, { method: 'HEAD', cache: 'no-store' });
        // Caddy answers 502 while the web app behind it starts or is down.
        if (status > 500) return;
      } catch {
        return;
      }
      if (location.pathname === '/offline') {
        location.replace('/');
      } else {
        location.reload();
      }
    };
    const timer = setInterval(() => void check(), CHECK_MS);
    window.addEventListener('online', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, []);
}
