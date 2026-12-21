'use client';

import { useEffect } from 'react';
import { MessagePage, RetryButton } from '@/components/message-page';

/** Takes the place of a page that failed. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <MessagePage title="Something went wrong">
      This page could not be shown.
      <RetryButton onClick={retry} />
    </MessagePage>
  );
}
