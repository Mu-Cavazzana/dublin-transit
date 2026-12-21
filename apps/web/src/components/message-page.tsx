import Link from 'next/link';
import { BackIcon } from './icons';

/** A page with only a title and a message, such as an error. It leads back to the map. */
export function MessagePage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 pt-4">
      <Link
        href="/"
        aria-label="Back to the map"
        className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-surface"
      >
        <BackIcon size={24} />
      </Link>
      <h1 className="font-display text-[26px] font-bold tracking-tight">{title}</h1>
      <div className="flex flex-col text-muted">{children}</div>
    </main>
  );
}

export function RetryButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-4 flex h-12 items-center self-start rounded-xl bg-ink px-5 font-semibold text-white"
    >
      Try again
    </button>
  );
}
