'use client';

import { useEffect } from 'react';

/**
 * Drop one-shot query params from the address once the page that read them has rendered.
 *
 * For a message that belongs to the moment — "Session up" after a start (#61). The banner stays
 * on screen, but a reload, a reopened tab or a history visit hours later gets the clean URL instead
 * of announcing a start that is long over.
 *
 * The state passed is `null` on purpose. Next's patched `replaceState` treats a state carrying its
 * own `__NA` marker as internal and skips syncing its router — so passing `history.state` back
 * cleaned the address bar while the router kept the old URL and wrote it back on the next
 * refresh, banner and all. With `null`, Next adopts the new URL as its own, without a refetch.
 */
export function ForgetParams({ keys }: { keys: string[] }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of keys) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) window.history.replaceState(null, '', url);
  }, [keys]);
  return null;
}
