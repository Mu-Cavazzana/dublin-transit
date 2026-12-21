import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StopView, StopViewSkeleton } from '@/components/stop-view';

export const metadata: Metadata = { title: 'Stop' };

export default function StopPage({ params }: PageProps<'/stops/[id]'>) {
  return (
    <Suspense fallback={<StopViewSkeleton />}>
      <StopView params={params} />
    </Suspense>
  );
}
