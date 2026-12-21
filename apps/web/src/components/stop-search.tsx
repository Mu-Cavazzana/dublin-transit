'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { searchStops, type StopSummary } from '@/lib/api';

/** Waits this long after the last keystroke before searching. */
export const SEARCH_DELAY_MS = 250;

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; query: string; stops: StopSummary[] }
  | { status: 'error' };

/** The API needs a stop number or at least two letters. */
export function isSearchable(query: string): boolean {
  const trimmed = query.trim();
  return trimmed.length >= 2 || /^\d+$/.test(trimmed);
}

export function StopSearch() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const resultsId = useId();

  useEffect(() => {
    const trimmed = query.trim();
    if (!isSearchable(trimmed)) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState({ status: 'loading' });
      searchStops(trimmed, controller.signal)
        .then(({ stops }) => setState({ status: 'done', query: trimmed, stops }))
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            console.error(error);
            setState({ status: 'error' });
          }
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const shown: SearchState = isSearchable(query) ? state : { status: 'idle' };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex h-13 items-center gap-2.5 rounded-2xl border-[1.5px] border-ink bg-card px-4 focus-within:ring-4 focus-within:ring-bus/60">
        <SearchIcon />
        <span className="sr-only">Search stops</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Stop name or number"
          autoComplete="off"
          aria-controls={resultsId}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
        />
      </label>

      <div id={resultsId} aria-live="polite">
        {shown.status === 'loading' && <p className="px-1 text-sm text-muted">Searching…</p>}
        {shown.status === 'error' && (
          <p className="px-1 text-sm text-danger">
            Could not reach the server. Check your connection and try again.
          </p>
        )}
        {shown.status === 'done' && shown.stops.length === 0 && (
          <p className="px-1 text-sm text-muted">No stops match “{shown.query}”.</p>
        )}
        {shown.status === 'done' && shown.stops.length > 0 && (
          <ul className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
            {shown.stops.map((stop) => (
              <li key={stop.id} className="border-line not-last:border-b">
                <Link
                  href={`/stops/${encodeURIComponent(stop.id)}`}
                  className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-paper focus-visible:bg-paper focus-visible:outline-none"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold">{stop.name}</span>
                    <span className="text-sm text-muted">
                      {stop.isStation ? 'Station' : stop.code ? `Stop ${stop.code}` : 'Stop'}
                    </span>
                  </span>
                  <ChevronIcon />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-muted"
      aria-hidden="true"
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}
