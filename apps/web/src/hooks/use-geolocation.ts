'use client';

import { useCallback, useState } from 'react';
import type { LngLat } from '@/lib/geo';

export type Geolocation =
  | { status: 'idle' }
  | { status: 'locating' }
  | { status: 'found'; position: LngLat }
  | { status: 'denied' }
  | { status: 'unavailable' };

/** Asks the browser where the user is, only when they ask for it. */
export function useGeolocation(): { location: Geolocation; locate: () => Promise<LngLat | null> } {
  const [location, setLocation] = useState<Geolocation>({ status: 'idle' });

  const locate = useCallback(
    () =>
      new Promise<LngLat | null>((resolve) => {
        if (!('geolocation' in navigator)) {
          setLocation({ status: 'unavailable' });
          resolve(null);
          return;
        }
        setLocation({ status: 'locating' });
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            const position: LngLat = [coords.longitude, coords.latitude];
            setLocation({ status: 'found', position });
            resolve(position);
          },
          (error) => {
            setLocation({
              status: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable',
            });
            resolve(null);
          },
          { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
        );
      }),
    [],
  );

  return { location, locate };
}
