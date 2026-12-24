'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { searchStops, type StopSummary } from '@/lib/api';
import { ChevronIcon, PinIcon, TramIcon } from './icons';
import { RowIcon, StopKind } from './ui';

/** Waits this long after the last keystroke before searching. */
export const SEARCH_DELAY_MS = 250;

/** The API refuses longer queries. */
const MAX_QUERY_LENGTH = 100;

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; query: string; stops: StopSummary[]; truncated: boolean }
  | { status: 'error' };

/** The API needs a stop number or at least two letters. */
export function isSearchable(query: string): boolean {
  const trimmed = query.trim();
  return trimmed.length >= 2 || /^\d+$/.test(trimmed);
}

/** Search for stops by name or number. `mapLink` shows under the field before results. */
export function StopSearch({ mapLink }: { mapLink?: React.ReactNode }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const resultsId = useId();
  const field = useRef<HTMLInputElement>(null);

  // `autoFocus` only works the first time: Next.js keeps this page, hidden, for the next visit.
  useEffect(() => {
    field.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!isSearchable(trimmed)) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState({ status: 'loading' });
      searchStops(trimmed, controller.signal)
        .then((list) => setState({ status: 'done', query: trimmed, ...list }))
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
    <div className="flex flex-col">
      <div className="px-4 pt-3 pb-3 shadow-[0_1px_0_var(--color-line)]">
        <label className="flex h-13 items-center gap-2.5 rounded-xl border-2 border-transparent bg-surface pr-1.5 focus-within:border-ink pl-4">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-[2px] bg-ink" />
          <span className="sr-only">Search stops</span>
          <input
            ref={field}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Stop name or number"
            maxLength={MAX_QUERY_LENGTH}
            autoComplete="off"
            autoFocus
            aria-controls={resultsId}
            className="min-w-0 flex-1 bg-transparent text-[17px] font-medium outline-none placeholder:text-muted"
          />
        </label>
      </div>

      {mapLink && <div className="border-b-8 border-surface">{mapLink}</div>}

      <div id={resultsId} aria-live="polite" className="px-4">
        {shown.status === 'loading' && <p className="py-4 text-sm text-muted">Searching…</p>}
        {shown.status === 'error' && (
          <p className="py-4 text-sm text-danger">
            Could not reach the server. Check your connection and try again.
          </p>
        )}
        {shown.status === 'done' && shown.stops.length === 0 && (
          <p className="py-4 text-sm text-muted">No stops match “{shown.query}”.</p>
        )}
        {shown.status === 'done' && shown.stops.length > 0 && (
          <ul className="flex flex-col">
            {shown.stops.map((stop) => (
              <li key={stop.id} className="border-b border-line">
                <Link
                  href={`/stops/${encodeURIComponent(stop.id)}`}
                  className="flex min-h-[68px] items-center gap-3.5 py-2 focus-visible:bg-surface"
                >
                  <RowIcon>{stop.luas ? <TramIcon size={18} /> : <PinIcon />}</RowIcon>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-semibold">{stop.name}</span>
                    <span className="text-sm text-muted">
                      <StopKind stop={stop} />
                    </span>
                  </span>
                  <ChevronIcon size={18} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {shown.status === 'done' && shown.truncated && (
          <p className="py-4 text-sm text-muted">There are more matches. Type more of the name.</p>
        )}
      </div>
    </div>
  );
}
