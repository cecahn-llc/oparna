'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CircleCheck, CircleMinus, ExternalLink, RotateCcw } from 'lucide-react';

import { setIssueState, setTag } from '@/app/issues/actions';
import { StateGlyph } from '@/components/StateGlyph';
import type { ItemState } from '@/lib/design';
import { menuGroups, type MenuInput } from '@/lib/rowMenu';
import { TAG_NAME } from '@/lib/tags';

/**
 * The all-in-one row control — brought over from an earlier app (#53).
 *
 * A glyph on the left of the row says where the issue stands (`itemStateOf`), and tapping it opens
 * one grouped menu: Close (Done / Not planned) or Reopen, then the Later / Discuss toggles (#72),
 * then Open on GitHub. Status and Priority
 * went with the boards in #71. What each group offers is decided in `menuGroups`, not here, so the
 * rules are tested without a DOM.
 *
 * **Every entry is a `<form>` bound to an existing server action**, the same way the pickers are —
 * so a tap writes the mirror, re-renders and tells GitHub afterwards, with nothing new on the write
 * path except `setIssueState`. `returnTo` decides where you land: the list for the row variant, the
 * open sheet for the `sheet` variant, which is what keeps the sheet open after an action (#54).
 *
 * **It is positioned against the viewport and portalled to `body`.** The row sits inside scrolling
 * groups and the sheet inside a fixed dialog; either would clip or under-layer a menu drawn in
 * place. It flips upward when there is no room below, never rises above the pinned list header, and
 * closes on Escape, a tap outside, or a scroll of the page.
 */
export type RowMenuProps = {
  itemId: string;
  number: number;
  item: MenuInput;
  state: ItemState;
  returnTo: string;
  variant?: 'row' | 'sheet';
};

const GAP = 4;
const EDGE = 8;
/** How far the page must really scroll before an open menu closes — see the scroll handler. */
const SCROLL_CLOSE_PX = 24;

export function RowMenu({
  itemId,
  number,
  item,
  state,
  returnTo,
  variant = 'row',
}: RowMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const groups = menuGroups(item);

  // Measure after the menu has rendered (hidden) so its real height decides which way it opens, then
  // place it — a direct DOM write, before paint, so it never flashes at the wrong spot.
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const t = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = menu.offsetWidth;

    // The pinned list header is the ceiling for a row menu. Inside the sheet it is under the scrim,
    // so there the ceiling is just the screen edge.
    const header = variant === 'row' ? document.querySelector('header.sticky') : null;
    const ceiling = (header ? header.getBoundingClientRect().bottom : 0) + EDGE;
    const maxHeight = vh - ceiling - EDGE;
    const h = Math.min(menu.scrollHeight, maxHeight);

    let top: number;
    if (variant === 'sheet') {
      top = t.top - h - GAP * 2;
    } else {
      const below = t.bottom + GAP;
      top = below + h <= vh - EDGE ? below : t.top - h - GAP;
    }
    top = Math.max(ceiling, Math.min(top, vh - EDGE - h));
    const left = Math.max(EDGE, Math.min(t.left, vw - w - EDGE));

    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.style.maxHeight = `${maxHeight}px`;
    menu.style.visibility = 'visible';
  }, [open, variant]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    // A real page scroll moves the row out from under a viewport-fixed menu, so close rather than
    // leave it pointing at nothing — but ONLY a real one. On a phone, scroll events fire from things
    // that aren't the user scrolling: the address bar collapsing, momentum left over from flicking
    // the list. Closing on any of them closed the menu in the same instant the tap opened it, which
    // read as "tapping the circle does nothing". So: window scrolls only (not the sheet body or the
    // menu's own list), and only once the page has actually moved a meaningful distance.
    const startY = window.scrollY;
    const onScroll = (e: Event) => {
      if (e.target !== document && e.target !== document.documentElement) return;
      if (Math.abs(window.scrollY - startY) < SCROLL_CLOSE_PX) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  // Close a frame after submitting — closing in the submit handler itself would unmount the form
  // before React has dispatched its action.
  const closeSoon = () => requestAnimationFrame(() => setOpen(false));

  const trigger =
    variant === 'sheet' ? (
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex flex-1 items-center justify-center gap-[8px] rounded-[9px] border border-border-strong bg-bg py-[12px] text-[15px] font-semibold text-text"
      >
        <StateGlyph state={state} size={16} />
        Actions
      </button>
    ) : (
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for #${number}`}
        onClick={() => setOpen((o) => !o)}
        className="flex size-[32px] shrink-0 items-center justify-center rounded-full hover:bg-raised"
      >
        <StateGlyph state={state} size={17} />
      </button>
    );

  return (
    <>
      {trigger}
      {open
        ? createPortal(
            <>
              {/* The tap-outside target: a real button, as the sheet's scrim is. */}
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-[60] cursor-default"
              />
              <div
                ref={menuRef}
                role="menu"
                aria-label={`Actions for #${number}`}
                className="fixed z-[61] w-[240px] overflow-y-auto rounded-[12px] border border-border-strong bg-surface-sunken py-[4px] shadow-lg"
                style={{ top: 0, left: 0, visibility: 'hidden' }}
              >
                {groups.state === 'close' ? (
                  <Group label="Close">
                    <form
                      action={setIssueState.bind(null, itemId, 'COMPLETED', returnTo)}
                      onSubmit={closeSoon}
                    >
                      <Entry
                        glyph={<CircleCheck size={15} className="text-st-done" aria-hidden />}
                        label="Done"
                      />
                    </form>
                    <form
                      action={setIssueState.bind(null, itemId, 'NOT_PLANNED', returnTo)}
                      onSubmit={closeSoon}
                    >
                      <Entry
                        glyph={<CircleMinus size={15} className="text-st-dropped" aria-hidden />}
                        label="Not planned"
                      />
                    </form>
                  </Group>
                ) : groups.state === 'reopen' ? (
                  <Group label="Closed">
                    <form
                      action={setIssueState.bind(null, itemId, 'OPEN', returnTo)}
                      onSubmit={closeSoon}
                    >
                      <Entry glyph={<RotateCcw size={15} aria-hidden />} label="Reopen" />
                    </form>
                  </Group>
                ) : null}

                {groups.tags.length > 0 ? (
                  <Group label="Tag">
                    {groups.tags.map(({ tag, on }) => (
                      <form
                        key={tag}
                        action={setTag.bind(null, itemId, tag, !on, returnTo)}
                        onSubmit={closeSoon}
                      >
                        <Entry
                          glyph={on ? <Check size={15} aria-hidden className="text-text" /> : null}
                          label={TAG_NAME[tag]}
                          checked={on}
                        />
                      </form>
                    ))}
                  </Group>
                ) : null}

                {groups.github ? (
                  <Group>
                    <a
                      role="menuitem"
                      href={groups.github}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => setOpen(false)}
                      className="flex w-full items-center gap-[9px] px-[14px] py-[9px] text-[14px] text-text hover:bg-raised"
                    >
                      <ExternalLink size={15} aria-hidden className="text-text-dim" />
                      Open on GitHub
                    </a>
                  </Group>
                ) : null}
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}

function Group({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-border py-[2px] last:border-b-0">
      {label ? (
        <p className="px-[14px] pt-[7px] pb-[3px] text-[10px] font-semibold tracking-[0.06em] text-text-faint uppercase">
          {label}
        </p>
      ) : null}
      {children}
    </div>
  );
}

function Entry({
  glyph,
  label,
  checked,
}: {
  glyph?: React.ReactNode;
  label: string;
  /** Set for a toggle: the entry is a checkbox item, and its glyph slot is kept even when empty. */
  checked?: boolean;
}) {
  const toggle = checked !== undefined;
  return (
    <button
      type="submit"
      role={toggle ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={toggle ? checked : undefined}
      className="flex w-full items-center gap-[9px] px-[14px] py-[9px] text-left text-[14px] text-text hover:bg-raised"
    >
      {glyph || toggle ? (
        <span className="flex w-[15px] shrink-0 justify-center text-text-dim">{glyph}</span>
      ) : null}
      {label}
    </button>
  );
}
