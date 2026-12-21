'use client';

import { useFavourite } from '@/hooks/use-favourites';
import type { FavouriteStop } from '@/lib/favourites';
import { StarIcon } from './icons';

/**
 * Saves a stop to favourites or removes it. `pill` floats over a map with a label; `round` is
 * an icon button for tight spaces.
 */
export function SaveButton({
  stop,
  variant = 'pill',
}: {
  stop: FavouriteStop;
  variant?: 'pill' | 'round';
}) {
  const { saved, toggle } = useFavourite(stop);

  if (variant === 'round') {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={saved}
        aria-label={saved ? `Remove ${stop.name} from saved stops` : `Save ${stop.name}`}
        className={`flex size-11 shrink-0 items-center justify-center rounded-full ${
          saved ? 'bg-ink text-white' : 'bg-surface text-ink'
        }`}
      >
        <StarIcon filled={saved} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={saved}
      className={`flex h-11 items-center gap-2 rounded-full px-4 text-[15px] font-semibold shadow-float ${
        saved ? 'bg-ink text-white' : 'bg-white text-ink'
      }`}
    >
      <StarIcon filled={saved} />
      {saved ? 'Saved' : 'Save'}
    </button>
  );
}
