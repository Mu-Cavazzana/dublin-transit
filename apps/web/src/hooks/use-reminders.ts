'use client';

import { useState } from 'react';
import type { Reminder } from '@/components/arrival-times';
import { leaveTime } from '@/lib/alerts';
import type { Arrival, StopArrivals } from '@/lib/api';
import { type AlertRide, findRide, hasNoSignal, rideOf } from '@/lib/arrivals';
import { formatLeave } from '@/lib/format';
import type { KeptAlert } from '@/lib/kept-alerts';
import { useAlerts } from './use-alerts';

/** Closer than this there is no reminder: the shortest walk is a minute, plus one to get ready. */
const SHORTEST_NOTICE_MS = 120_000;

/** What the sheet of a reminder shows. */
interface OpenReminder {
  arrival: Arrival;
  ride: AlertRide;
  /** The alert that this device already has for it. */
  alert: KeptAlert | undefined;
}

/** The "time to leave" alerts of the arrivals of a stop, and the one whose sheet is open. */
export function useReminders(
  { stop, generatedAt }: StopArrivals,
  { arrivals, serverNow, stale }: { arrivals: Arrival[]; serverNow: number; stale: boolean },
): {
  reminderOf: (arrival: Arrival) => Reminder | undefined;
  open: OpenReminder | null;
  close: () => void;
} {
  const alerts = useAlerts(stop.id, generatedAt).filter(({ stopId }) => stopId === stop.id);
  const [openRide, setOpenRide] = useState<AlertRide | null>(null);

  const alertOf = (arrival: Arrival) =>
    alerts.find((alert) => findRide(arrivals, alert) === arrival);

  const reminderOf = (arrival: Arrival): Reminder | undefined => {
    const ride = rideOf(arrival, stop.id);
    const alert = alertOf(arrival);
    const isLate = Date.parse(arrival.expectedArrival) - serverNow < SHORTEST_NOTICE_MS;
    // Without a connection a new alert has no way to the server, and without a live signal the
    // server does not know when to send it.
    if (!ride || (!alert && (isLate || stale || hasNoSignal(arrival)))) return undefined;
    return {
      label: alert ? formatLeave(leaveTime(arrival, alert.walkMinutes), serverNow) : null,
      onOpen: () => setOpenRide(ride),
    };
  };

  const arrival = openRide && findRide(arrivals, openRide);
  const ride = arrival && rideOf(arrival, stop.id);
  if (openRide && !ride) {
    // It is gone. Otherwise the sheet would open by itself if a forecast has the tram again.
    setOpenRide(null);
  }
  return {
    reminderOf,
    open: arrival && ride ? { arrival, ride, alert: alertOf(arrival) } : null,
    close: () => setOpenRide(null),
  };
}
