'use client';

import { RefreshCw, TriangleAlert } from 'lucide-react';

export type FailedPollStripProps = {
  /**
   * What went wrong, in the user's terms.
   *
   * The default deliberately does NOT name a cause. Frame 13 draws "GitHub rate limit" because that
   * is the scenario it illustrates, but a strip whose whole job is being honest about failure must
   * not assert a specific reason it doesn't know — a GraphQL error, a dead token and a rate limit
   * are different problems with different fixes. Callers that know the reason should pass it.
   */
  message?: string;
  onRetry: () => void;
};

/**
 * The failed-poll band — design.pen §3.12 state 3, as applied on frame 13.
 *
 * Frame 0 also carries a specimen of this strip (a rounded inset card with icon-less Retry). That
 * specimen is stale; frame 13 is what the screen actually draws, so this is the full-bleed band.
 *
 * It sits between the ListHeader and the list, and the list underneath keeps rendering the last
 * good read — a failed poll never blanks the screen, it just says so.
 */
export function FailedPollStrip({
  message = 'Last poll failed. Showing the last good read.',
  onRetry,
}: FailedPollStripProps) {
  return (
    <div className="flex w-full items-center justify-between gap-[10px] border-b border-border bg-warn-bg px-[16px] py-[10px]">
      <div className="flex items-center gap-[7px]">
        <TriangleAlert size={14} aria-hidden className="shrink-0 text-st-offboard" />
        {/* 225px is the drawn width — it is what breaks the message onto two lines at 390. Capped
            rather than fixed so the strip survives a narrower viewport. */}
        <p className="max-w-[225px] text-[12px] leading-[1.35] font-normal text-warn-tx">
          {message}
        </p>
      </div>

      <button
        type="button"
        onClick={() => onRetry()}
        className="flex shrink-0 items-center gap-[5px] rounded-[6px] border border-st-offboard bg-bg px-[10px] py-[5px] text-[12px] font-semibold text-st-offboard"
      >
        <RefreshCw size={12} aria-hidden />
        Retry
      </button>
    </div>
  );
}
