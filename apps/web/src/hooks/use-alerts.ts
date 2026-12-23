'use client';

import { useEffect, useState } from 'react';
import { alertSupport, followTrams } from '@/lib/alerts';
import { type KeptAlert, readAlerts, subscribeAlerts } from '@/lib/kept-alerts';

/**
 * The alerts that this device waits for, kept in sync with other tabs and the service worker. The
 * trams at this stop also follow the server each time that `updatedAt` changes.
 */
export function useAlerts(stopId: string, updatedAt: string): KeptAlert[] {
  const [alerts, setAlerts] = useState<KeptAlert[]>([]);

  useEffect(() => {
    // The browsers that cannot get alerts may not have the storage for them either.
    if (alertSupport() !== 'ready') return;
    const load = () => void readAlerts().then(setAlerts).catch(console.error);
    load();
    return subscribeAlerts(load);
  }, []);

  useEffect(() => {
    if (alertSupport() !== 'ready') return;
    followTrams(stopId).catch(console.error);
  }, [stopId, updatedAt]);

  return alerts;
}
