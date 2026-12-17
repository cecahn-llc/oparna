'use client';

import { RefreshCw } from 'lucide-react';
import { useFormStatus } from 'react-dom';

/**
 * "Look again, now" — the header control from Phase 0 take H.
 *
 * **A control beside the freshness stamp rather than the stamp itself.** The stamp already states
 * the data's age and is about to state staleness; making it also the refresh control was drawn
 * (take G) and declined, because its failed state put "Couldn't refresh" directly above the band
 * already saying "Last poll failed" — two amber warnings, stacked, each with its own affordance. The
 * cost of this take is a third control in a header that carries two; the benefit is that the stamp
 * keeps doing one job and the existing failure treatment is untouched.
 *
 * **The only client boundary #28 adds, and only because of the pending state.** `useFormStatus`
 * reads it from the enclosing form rather than holding state of its own, which is why this stays a
 * button in a server-rendered form instead of turning the header into a client component. The
 * plane's rule holds: a client island exists where something genuinely accumulates, and here that
 * is one boolean owned by the form.
 *
 * **There is no failure state to draw.** A refresh that fails leaves each repo's poll state recording it, so the
 * stamp goes stale as it already does and the failed-poll band appears and says what went wrong. The
 * list still renders from the mirror throughout, so the previous data stays on screen — it is never
 * a blank list.
 */
export function RefreshButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      // The label changes with the state because the glyph alone cannot say which of the two it is,
      // and "refreshing" is the half a screen reader would otherwise miss entirely.
      aria-label={pending ? 'Refreshing' : 'Refresh now'}
      className="rounded-[7px] border border-border-strong bg-bg px-[7px] py-[6px]"
    >
      <RefreshCw
        size={15}
        aria-hidden
        className={pending ? 'animate-spin text-accent' : 'text-text-dim'}
      />
    </button>
  );
}
