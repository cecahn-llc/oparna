import Link from 'next/link';
import { Plus } from 'lucide-react';

/**
 * The capture affordance — chosen in Phase 0 (2026-07-31) over a `+` in the header.
 *
 * Both were drawn against the real portfolio and compared; `P0-A` and `P0-B` are still in
 * `design/oparna-design.pen`. The header variant lost on a constraint that only showed up in the
 * picture: the design assumes fixed chrome, the layout does not implement it, and on a 137-item
 * list the header scrolls away — so a `+` living in it is unreachable at exactly the moment
 * capture is for.
 *
 * The accepted cost is that this is new furniture on a surface whose argument is that the header is
 * the only chrome the list carries, and it sits over the last row.
 *
 * `sticky` rather than `fixed`: the list is a normal document flow, so this rides the bottom of the
 * viewport without needing the page to become a scroll container.
 */
export type CaptureFabProps = {
  /**
   * Where capture opens, carrying the list's position.
   *
   * Required, like every other path back to the list. This hardcoded the bare route with
   * `?capture=1`, so opening capture threw away the applied view BEFORE anything was captured —
   * the same defect #29 fixed everywhere else, in the one call site a grep for `'/issues'` missed
   * because this quote style is different. Found by driving the UI, which is the argument for
   * doing that before the review rather than after.
   */
  href: string;
};

export function CaptureFab({ href }: CaptureFabProps) {
  return (
    <div className="pointer-events-none sticky bottom-[16px] z-40 flex w-full justify-end pr-[16px]">
      <Link
        href={href}
        scroll={false}
        aria-label="New issue"
        className="pointer-events-auto flex size-[56px] items-center justify-center rounded-full bg-accent text-accent-fg shadow-[0_4px_16px_rgba(0,0,0,0.4)]"
      >
        <Plus size={26} aria-hidden />
      </Link>
    </div>
  );
}
