'use client';

import { useEffect } from 'react';

/** Installs the service worker, which browsers only allow on HTTPS sites and on localhost. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV === 'production') {
      navigator.serviceWorker
        .register(new URL('../service-worker.ts', import.meta.url), { scope: '/' })
        .catch(console.error);
    } else {
      // One from `npm start`, at the same address, would keep giving old code to `npm run dev`.
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => registrations.forEach((old) => void old.unregister()));
    }
  }, []);
  return null;
}
