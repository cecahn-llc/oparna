'use client';

import { useId } from 'react';
import { X } from 'lucide-react';

export type SheetProps = {
  /** Sheet title. It sits on the RIGHT, opposite Close — see the note on the header below. */
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /**
   * Sheet body bottom padding. The component's own default is 20, but every drawn instance
   * overrides it (14, 16, 18), so it is a prop rather than a constant. 18 is the common case.
   */
  bodyPaddingBottom?: number;
  /**
   * `fixed` covers the viewport, which is what the app wants. `absolute` scopes the scrim to the
   * nearest positioned ancestor, which is what a phone-sized preview frame wants.
   */
  position?: 'fixed' | 'absolute';
  /**
   * A bar pinned under the body — the issue sheet's Actions | Close (#54). With one, the body
   * scrolls on its own and the bar never moves, however long the body is.
   */
  footer?: React.ReactNode;
};

// Written out rather than interpolated so Tailwind sees both class names in the source.
const POSITION_CLASS: Record<'fixed' | 'absolute', string> = {
  fixed: 'fixed',
  absolute: 'absolute',
};

/**
 * The bottom sheet — design.pen §3.6.
 *
 * Elevation here is lightness, not shadow: the sheet is `surface-sunken`, which is *lighter* than
 * the `bg` behind it, and the only other cue is a 1px `border-strong` on the top edge alone. The
 * shipped component has no drop shadow (an early exploration did). The same inversion is what
 * makes inputs look recessed — they are `bg`, darker than the sheet they sit in.
 */
export function Sheet({
  title,
  onClose,
  children,
  bodyPaddingBottom = 18,
  position = 'fixed',
  footer,
}: SheetProps) {
  const titleId = useId();

  return (
    <div className={`${POSITION_CLASS[position]} inset-0 z-50 flex flex-col justify-end`}>
      {/* The scrim is a real button so dismiss-by-tapping-away is keyboard reachable too. */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-scrim"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[90dvh] w-full flex-col rounded-t-[18px] border-t border-border-strong bg-surface-sunken"
      >
        <SheetHeader title={title} titleId={titleId} onClose={onClose} />
        <div
          className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto"
          style={{ paddingBottom: bodyPaddingBottom }}
        >
          {children}
        </div>
        {footer ? (
          <div className="w-full border-t border-border px-[16px] pt-[10px] pb-[max(14px,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Close on the left, title on the right.
 *
 * That is not a typo and not a centred title that drifted: it is drawn this way on every sheet in
 * the file (frames 3, 5, 6, 7, 8, 9, 10) and documented nowhere else.
 */
function SheetHeader({
  title,
  titleId,
  onClose,
}: {
  title: string;
  titleId: string;
  onClose: () => void;
}) {
  return (
    <div className="flex w-full items-center justify-between border-b border-border px-[16px] py-[13px]">
      <button
        type="button"
        onClick={onClose}
        className="flex items-center gap-[5px] text-[13px] font-medium text-text-dim"
      >
        <X size={14} aria-hidden />
        Close
      </button>
      <span id={titleId} className="text-[13px] font-semibold text-text">
        {title}
      </span>
    </div>
  );
}
