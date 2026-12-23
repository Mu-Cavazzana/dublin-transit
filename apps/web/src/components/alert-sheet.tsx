'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Arrival } from '@/lib/api';
import {
  type AlertError,
  type AlertSupport,
  alertSupport,
  keepWalkMinutes,
  leaveTime,
  MAX_WALK_MINUTES,
  readWalkMinutes,
  setAlert,
  unsetAlert,
} from '@/lib/alerts';
import type { AlertRide } from '@/lib/arrivals';
import { describeStatus, formatClock, formatLeave, formatWhen } from '@/lib/format';
import type { KeptAlert } from '@/lib/kept-alerts';
import { ChevronIcon, CloseIcon } from './icons';
import { RouteBadge } from './ui';

const WALKS = Array.from({ length: MAX_WALK_MINUTES }, (_, index) => index + 1);

interface AlertSheetProps {
  /** The bus or tram, as the server knows it. */
  ride: AlertRide;
  arrival: Arrival;
  /** The alert that this device already has for it. */
  alert: KeptAlert | undefined;
  stale: boolean;
  serverNow: number;
  onClose: () => void;
}

/** Sets, changes or cancels the "time to leave" alert of a bus or tram. */
export function AlertSheet({ ride, arrival, alert, stale, serverNow, onClose }: AlertSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  // Closing it this way gives the focus back to the button that opened it.
  const close = () => dialog.current?.close();

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // Only the area around the sheet is the dialog itself.
        if (event.target === event.currentTarget) close();
      }}
      className="mx-auto mt-auto mb-0 w-full max-w-xl rounded-t-[20px] bg-paper text-ink shadow-sheet backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-4 px-4 pt-4 pb-8">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 id={titleId} className="flex min-w-0 items-center gap-2.5">
              <RouteBadge route={arrival.route} tone="dark" size="lg" />
              <span className="truncate font-display text-[22px] font-bold tracking-tight">
                {arrival.headsign ?? arrival.route.longName}
              </span>
            </h2>
            <p className="text-[15px] text-muted">
              Arrives at {formatClock(arrival.expectedArrival)} ·{' '}
              {describeStatus(arrival, stale).label}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <AlertForm
          ride={ride}
          arrival={arrival}
          alert={alert}
          serverNow={serverNow}
          onDone={close}
        />
      </div>
    </dialog>
  );
}

function AlertForm({
  ride,
  arrival,
  alert,
  serverNow,
  onDone,
}: Omit<AlertSheetProps, 'stale' | 'onClose'> & { onDone: () => void }) {
  const [walkMinutes, setWalkMinutes] = useState(() => alert?.walkMinutes ?? readWalkMinutes());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // It can change with the answer of the user, or in the settings of the browser.
  const support = alertSupport();
  if (support !== 'ready') {
    return <SupportHelp support={support} />;
  }

  const leaveAt = leaveTime(arrival, walkMinutes);
  const wait = formatWhen((leaveAt - serverNow) / 1000, new Date(leaveAt).toISOString());
  const isLate = leaveAt <= serverNow;
  const isSame = walkMinutes === alert?.walkMinutes;
  const vehicle = 'tripId' in ride ? 'bus' : 'tram';

  /** Runs a change, then closes the sheet or says what went wrong. */
  const run = async (change: Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await change;
      onDone();
    } catch (failure) {
      setError((failure as AlertError).message);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    keepWalkMinutes(walkMinutes);
    void run(setAlert({ ...ride, walkMinutes }, alert?.id));
  };

  return (
    <>
      <label className="flex min-h-14 items-center justify-between gap-3 border-y border-line py-2">
        <span className="font-semibold">Walk to the stop</span>
        <span className="relative flex items-center">
          <select
            value={walkMinutes}
            onChange={(event) => setWalkMinutes(Number(event.target.value))}
            className="h-11 appearance-none rounded-xl bg-surface pr-10 pl-4 font-display text-lg font-bold tabular-nums"
          >
            {WALKS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} min
              </option>
            ))}
          </select>
          <ChevronIcon size={16} className="pointer-events-none absolute right-3.5 rotate-90" />
        </span>
      </label>

      {isLate && !isSame ? (
        <p className="text-[15px] text-danger">
          Too late for a {walkMinutes} min walk: this {vehicle} is almost here.
        </p>
      ) : (
        <div className="flex flex-col gap-0.5">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-display text-[22px] font-bold">
              {formatLeave(leaveAt, serverNow)}
            </span>
            {wait.unit && (
              <span className="text-[15px] text-muted">
                in {wait.value} {wait.unit}
              </span>
            )}
          </p>
          <p className="text-[15px] text-muted">
            You get a notification then, even with the app closed. If the {vehicle} runs late or
            early, the time follows it.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[15px] font-semibold text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          onClick={save}
          disabled={busy || isLate || isSame}
          className="h-13 rounded-xl bg-ink font-semibold text-white disabled:bg-surface disabled:text-muted"
        >
          {busy ? 'One moment…' : alert ? 'Update alert' : 'Remind me'}
        </button>
        {alert && (
          <button
            type="button"
            onClick={() => void run(unsetAlert(alert.id))}
            disabled={busy}
            className="h-13 rounded-xl font-semibold text-danger disabled:text-muted"
          >
            Cancel alert
          </button>
        )}
      </div>
    </>
  );
}

const HELP: Record<Exclude<AlertSupport, 'ready'>, { title: string; text: string }> = {
  blocked: {
    title: 'Notifications are blocked',
    text: 'This alert is a notification. Allow them for this app in the settings of your browser or phone, then come back here.',
  },
  insecure: {
    title: 'This address cannot send notifications',
    text: 'Browsers allow them only on addresses with HTTPS, and on the computer that runs the app.',
  },
  'not-installed': {
    title: 'First, add the app to your Home Screen',
    text: 'On an iPhone or iPad, only apps on the Home Screen can send notifications. In Safari, tap Share, then Add to Home Screen. Open the app from there and come back to this stop.',
  },
  outdated: {
    title: 'Your iPhone or iPad needs an update',
    text: 'Notifications from this app need iOS 16.4 or later.',
  },
  unsupported: {
    title: 'This browser has no notifications',
    text: 'Open the app in another one, such as Chrome, Edge, Firefox or Safari.',
  },
};

/** Why this browser cannot get alerts, and what to do about it. */
function SupportHelp({ support }: { support: keyof typeof HELP }) {
  const { title, text } = HELP[support];
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-surface p-4">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-[15px] text-muted">{text}</p>
    </div>
  );
}
