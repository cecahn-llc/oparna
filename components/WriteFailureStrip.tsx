import { TriangleAlert } from 'lucide-react';

import type { WriteFailure } from '@/db/schema';

/**
 * What a rolled-back write says for itself.
 *
 * Writes are optimistic, so a failure arrives after the user has moved on and the value has already
 * been put back. Without this the row would simply revert and read as a bug — which is the
 * "optimism that silently swallows a failure" #10 rejects by name.
 *
 * It reuses `FailedPollStrip`'s treatment (amber on `warn-bg`, a triangle, an action on the right)
 * because the two say the same kind of thing: something oparna tried did not work, here is what,
 * and here is what you can do. A second visual language for that would be noise.
 */
export type WriteFailureStripProps = {
  failures: WriteFailure[];
  onDismiss: () => void;
};

const WHAT: Record<string, string> = {
  owner: 'owner',
  state: 'the issue',
};

export function WriteFailureStrip({ failures, onDismiss }: WriteFailureStripProps) {
  if (failures.length === 0) return null;

  const [first, ...rest] = failures;

  return (
    <div className="flex w-full items-start justify-between gap-[10px] border-b border-border bg-warn-bg px-[16px] py-[10px]">
      <div className="flex items-start gap-[7px]">
        <TriangleAlert size={14} aria-hidden className="mt-[2px] shrink-0 text-st-offboard" />
        <div className="flex flex-col gap-[2px]">
          <p className="text-[12px] leading-[1.35] font-semibold text-warn-tx">
            {/* Name the field and the value that didn't stick — a generic "write failed" would
                leave you guessing which of your last few taps to redo. */}
            {first.what === 'label'
              ? `Couldn't ${first.attempted ?? 'change the tags'}. It has been put back.`
              : first.attempted
                ? `Couldn't set ${WHAT[first.what] ?? first.what} to ${first.attempted}. It has been put back.`
                : `Couldn't clear ${WHAT[first.what] ?? first.what}. It has been put back.`}
          </p>
          <p className="text-[11px] leading-[1.35] text-warn-tx opacity-80">{first.error}</p>
          {rest.length > 0 ? (
            <p className="text-[11px] text-warn-tx opacity-80">
              and {rest.length} other {rest.length === 1 ? 'write' : 'writes'}
            </p>
          ) : null}
        </div>
      </div>

      <form action={onDismiss}>
        <button
          type="submit"
          className="shrink-0 rounded-[6px] border border-st-offboard bg-bg px-[10px] py-[5px] text-[12px] font-semibold text-st-offboard"
        >
          Dismiss
        </button>
      </form>
    </div>
  );
}
