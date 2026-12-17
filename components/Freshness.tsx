import { ClockAlert } from 'lucide-react';

import type { Freshness as FreshnessState } from '@/lib/design';

export type FreshnessProps = {
  freshness: FreshnessState;
};

/**
 * The freshness stamp that sits in a list header — design.pen §3.12, states 1 and 2.
 *
 * Two renderings for three states: `failed` draws the same alert treatment as `stale`, because
 * frame 13 puts the header in the stale state while the FailedPollStrip carries the actual
 * failure. The list never blanks, so the stamp always names when the last good read was, whatever
 * the poll is doing now.
 */
export function Freshness({ freshness }: FreshnessProps) {
  // Anything that is not fresh gets weight and the offboard amber. Quiet is the reward for fresh.
  const alert = freshness.state !== 'fresh';

  return (
    <div className="flex items-center gap-[4px]">
      {alert ? <ClockAlert size={12} aria-hidden className="shrink-0 text-st-offboard" /> : null}
      <span
        className={
          alert
            ? 'text-[11px] font-semibold text-st-offboard'
            : 'text-[11px] font-normal text-text-faint'
        }
      >
        {freshness.label}
      </span>
    </div>
  );
}
