'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Re-render the page every `ms` while `active` — the progress view of an Add repo clone (#77).
 *
 * The job lives on the server, so the page is the status: `router.refresh` re-reads it without a
 * navigation or a route handler of its own. Stops by itself once the page says the job is done.
 */
export function RefreshWhile({ active, ms = 1500 }: { active: boolean; ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [active, ms, router]);
  return null;
}
