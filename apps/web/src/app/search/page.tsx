import type { Metadata } from 'next';
import Link from 'next/link';
import { DataCredits } from '@/components/data-credits';
import { BackIcon, MapIcon } from '@/components/icons';
import { StopSearch } from '@/components/stop-search';
import { RowIcon } from '@/components/ui';

export const metadata: Metadata = { title: 'Find a stop' };

export default function SearchPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <header className="flex items-center gap-2 px-4 pt-4">
        <Link
          href="/"
          aria-label="Back to the map"
          className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-surface"
        >
          <BackIcon size={24} />
        </Link>
        <h1 className="font-display text-xl font-bold">Find a stop</h1>
      </header>
      <StopSearch
        mapLink={
          <Link href="/" className="flex min-h-16 items-center gap-3.5 px-4 font-semibold">
            <RowIcon>
              <MapIcon size={18} />
            </RowIcon>
            Find stops on the map
          </Link>
        }
      />
      <div className="mt-auto px-4 pt-6 pb-8">
        <DataCredits />
      </div>
    </main>
  );
}
