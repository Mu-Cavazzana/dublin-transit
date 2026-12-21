'use client';

import { useEffect } from 'react';

/** Puts what the page shows in the browser tab, once it is known. */
export function usePageTitle(name: string): void {
  useEffect(() => {
    const original = document.title;
    const title = `${name} · Dublin Transit`;
    document.title = title;
    return () => {
      // By now the title can already be the one of the next page.
      if (document.title === title) {
        document.title = original;
      }
    };
  }, [name]);
}
