import type { Arrival } from '@/lib/api';
import { BusIcon } from './icons';

/** A route number in a rounded box: black on light backgrounds, white on black. */
export function RouteBadge({
  route,
  tone = 'light',
  size = 'md',
}: {
  route: Arrival['route'];
  tone?: 'light' | 'dark' | 'inverse';
  size?: 'sm' | 'md' | 'lg';
}) {
  const colours = {
    light: 'bg-surface text-ink',
    dark: 'bg-ink text-white',
    inverse: 'bg-white text-ink',
  }[tone];
  const sizes = {
    sm: 'px-1.5 py-0.5 text-sm',
    md: 'min-w-11 px-1.5 py-1.5 text-[15px]',
    lg: 'px-2.5 py-0.5 text-[17px]',
  }[size];
  return (
    <span
      className={`shrink-0 rounded-md text-center font-display font-extrabold ${colours} ${sizes}`}
    >
      {route.shortName ?? route.id}
    </span>
  );
}

/** The app's name in a white pill, for the top of the map. */
export function BrandPill() {
  return (
    <span className="flex h-10 items-center gap-2 rounded-full bg-white pr-3.5 pl-1.5 shadow-float">
      <span className="flex size-7 items-center justify-center rounded-full bg-ink text-white">
        <BusIcon size={14} strokeWidth="2.6" />
      </span>
      <span className="font-display text-[15px] font-bold tracking-tight">Dublin Transit</span>
    </span>
  );
}

/** A round icon in a light circle, at the start of a list row. */
export function RowIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface">
      {children}
    </span>
  );
}
