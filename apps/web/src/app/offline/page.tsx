import type { Metadata } from 'next';
import { OfflineView } from '@/components/offline-view';

export const metadata: Metadata = { title: 'No connection', robots: { index: false } };

/** The service worker keeps this page on the device and shows it when the server is away. */
export default function OfflinePage() {
  return <OfflineView />;
}
