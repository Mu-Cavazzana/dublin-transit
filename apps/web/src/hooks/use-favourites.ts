'use client';

import { useSyncExternalStore } from 'react';
import {
  readFavourites,
  removeFavourite,
  saveFavourite,
  serverFavourites,
  subscribeFavourites,
  type FavouriteStop,
} from '@/lib/favourites';

/** The saved stops, kept in sync across components and browser tabs. */
export function useFavourites(): FavouriteStop[] {
  return useSyncExternalStore(subscribeFavourites, readFavourites, serverFavourites);
}

/** Whether one stop is saved, and a function to save or remove it. */
export function useFavourite(stop: FavouriteStop): { saved: boolean; toggle: () => void } {
  const favourites = useFavourites();
  const saved = favourites.some((favourite) => favourite.id === stop.id);
  const toggle = () => (saved ? removeFavourite(stop.id) : saveFavourite(stop));
  return { saved, toggle };
}
