'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import { Check, CheckSquare, CircleCheck, CircleMinus, Clock, MessageCircle, X } from 'lucide-react';

import { setIssueStateMany, setTagMany } from '@/app/issues/actions';
import { BULK_LIMIT } from '@/lib/bulk';

/**
 * Multi-select on the Issues list — a select mode brought over from an earlier app
 * for #58.
 *
 * **The only client state on the list.** The page stays a server component; this is the smallest
 * island that can hold a selection: a provider around the page, a toggle in the header, a wrapper
 * around each row, and the bar. Selection is deliberately not URL state — it is a
 * few-second gesture, and making every tick a navigation is slow on the phone.
 *
 * Each selected id remembers whether it can be closed, so the bar can say how many of the selection
 * Close will skip (PRs, already closed) without asking the server.
 *
 * **A selection is only ever what is on screen.** A row that leaves it — the
 * filter changed, the tab or repo switched — drops out of the selection as it unmounts,
 * so a bulk action can never reach an item you can no longer see.
 *
 * **The action runs here, not in the bar.** Acting clears the selection, which unmounts the bar; a
 * transition started there would belong to a component that no longer exists, with nothing showing
 * that the write is still on its way. Held by the provider, `pending` outlives the bar and the
 * header toggle says "Saving…" until the list comes back.
 */
type Selection = {
  selecting: boolean;
  selected: ReadonlyMap<string, { closable: boolean }>;
  start: () => void;
  exit: () => void;
  toggle: (itemId: string, closable: boolean) => void;
  /** A row is on screen; the returned cleanup says it left. See `SelectableRow`. */
  mount: (itemId: string) => () => void;
  /** Clear the selection and run a bulk action; `pending` holds until it has re-rendered the list. */
  run: (action: () => Promise<void>) => void;
  pending: boolean;
};

const SelectionContext = createContext<Selection | null>(null);

function useSelection(): Selection {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('BulkSelect components must sit inside <SelectionProvider>');
  return ctx;
}

export function SelectionProvider({ children }: { children: React.ReactNode }) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Map<string, { closable: boolean }>>(() => new Map());

  const exit = useCallback(() => {
    setSelecting(false);
    setSelected(new Map());
  }, []);
  const start = useCallback(() => setSelecting(true), []);
  const toggle = useCallback((itemId: string, closable: boolean) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(itemId)) next.delete(itemId);
      // At the cap a tick does nothing — and the bar says why — rather than selecting something the
      // action would then quietly leave out.
      else if (next.size < BULK_LIMIT) next.set(itemId, { closable });
      return next;
    });
  }, []);

  // How many rows for each item are on screen. A row that MOVES — to another position after a
  // re-render — unmounts and remounts in the same commit, so its count dips to zero and comes back
  // before the deferred check runs. Only an item with no row left after that is dropped.
  const onScreen = useRef(new Map<string, number>());
  const mount = useCallback((itemId: string) => {
    const counts = onScreen.current;
    counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
    return () => {
      counts.set(itemId, (counts.get(itemId) ?? 1) - 1);
      window.setTimeout(() => {
        if ((counts.get(itemId) ?? 0) > 0) return;
        counts.delete(itemId);
        setSelected((prev) => {
          if (!prev.has(itemId)) return prev;
          const next = new Map(prev);
          next.delete(itemId);
          return next;
        });
      }, 0);
    };
  }, []);

  const [pending, startTransition] = useTransition();
  const run = useCallback(
    (action: () => Promise<void>) => {
      exit();
      startTransition(action);
    },
    [exit],
  );

  const value = useMemo(
    () => ({ selecting, selected, start, exit, toggle, mount, run, pending }),
    [selecting, selected, start, exit, toggle, mount, run, pending],
  );
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

/** The header switch. Its label says what tapping it does, and `aria-pressed` says the mode. */
export function SelectToggle() {
  const { selecting, start, exit, pending } = useSelection();
  if (pending) {
    return (
      <span
        role="status"
        className="rounded-[7px] border border-border-strong bg-bg px-[8px] py-[5px] text-[12px] text-text-dim"
      >
        Saving…
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={selecting}
      aria-label={selecting ? 'Done selecting' : 'Select multiple'}
      title={selecting ? 'Done selecting' : 'Select multiple'}
      onClick={selecting ? exit : start}
      className={
        selecting
          ? 'rounded-[7px] border border-transparent bg-accent px-[8px] py-[5px] text-[12px] font-semibold text-accent-fg'
          : 'rounded-[7px] border border-border-strong bg-bg px-[7px] py-[6px]'
      }
    >
      {selecting ? 'Done' : <CheckSquare size={15} aria-hidden className="text-text-dim" />}
    </button>
  );
}

/**
 * One row, selectable.
 *
 * Outside select mode it renders exactly what it is given — the state glyph (`menu`) and the
 * row's link. Inside it, the circle becomes a checkbox and a tap anywhere on the row toggles the
 * selection instead of following the link: the click is caught on the way down, before the link
 * sees it, so the row's server-rendered `<Link>` needs no change.
 */
export function SelectableRow({
  itemId,
  number,
  closable,
  indent,
  menu,
  children,
}: {
  itemId: string;
  number: number;
  closable: boolean;
  /** Left padding in px — the row's nesting indent, which the page works out. */
  indent: number;
  menu: React.ReactNode;
  children: React.ReactNode;
}) {
  const { selecting, selected, toggle, mount } = useSelection();
  const on = selecting && selected.has(itemId);

  // Leaving the screen leaves the selection — see the provider.
  useEffect(() => mount(itemId), [itemId, mount]);

  // One tree in both modes, so toggling select mode swaps the leading slot and nothing else — the
  // row's link and content stay mounted. The frame lives here, not on the page, so a selected row is
  // shaded edge to edge, checkbox column and indent included.
  return (
    <div
      className={`flex w-full items-start gap-[2px] border-b border-border ${on ? 'bg-raised' : 'bg-bg'}`}
      style={{ paddingLeft: indent }}
    >
      <div className="pt-[4px]">
        {selecting ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={on}
            aria-label={`Select #${number}`}
            onClick={() => toggle(itemId, closable)}
            className="flex size-[32px] shrink-0 items-center justify-center rounded-full hover:bg-surface"
          >
            <span
              className={
                on
                  ? 'flex size-[18px] items-center justify-center rounded-full bg-accent text-accent-fg'
                  : 'size-[18px] rounded-full border-[1.5px] border-border-strong'
              }
            >
              {on ? <Check size={12} strokeWidth={3} aria-hidden /> : null}
            </span>
          </button>
        ) : (
          menu
        )}
      </div>
      <div
        className="flex min-w-0 flex-1"
        onClickCapture={
          selecting
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggle(itemId, closable);
              }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The bar that acts on the selection — shown in the pinned header once anything is selected, so it
 * stays in reach however far down the list the last tick was.
 *
 * **Close** opens a confirmation in place that states the count and offers the same two reasons as
 * the row menu. It clears the selection and leaves select mode straight away; the server action
 * re-renders the list with the change already applied. **Tag** (#72) offers Tag Later and Tag Discuss for
 * the whole selection — apply only. (Set status went with the boards in #71.)
 */
export function BulkActionBar(props: { returnTo: string }) {
  const { selecting, selected } = useSelection();
  // The bar's body only exists while something is selected, so its open panel goes with it: emptying
  // the selection — by ×, by un-ticking, or by an action — can never leave a confirmation already
  // expanded under the next selection.
  if (!selecting || selected.size === 0) return null;
  return <BarBody {...props} />;
}

function BarBody({ returnTo }: { returnTo: string }) {
  const { selected, exit, run } = useSelection();
  const [open, setOpen] = useState<'close' | 'tag' | null>(null);

  const ids = [...selected.keys()];
  const closable = ids.filter((id) => selected.get(id)?.closable);
  const skipped = ids.length - closable.length;

  const chip =
    'rounded-[7px] border border-border-strong bg-bg px-[9px] py-[5px] text-[12px] font-semibold text-text-dim';

  return (
    <div className="border-t border-border bg-surface px-[16px] py-[8px]">
      <div className="flex items-center gap-[8px]">
        <span className="text-[13px] font-semibold text-text">
          {ids.length} selected
          {ids.length >= BULK_LIMIT ? (
            <span className="ml-[6px] text-[11px] font-normal text-text-faint">
              (the most at once)
            </span>
          ) : null}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          aria-expanded={open === 'close'}
          onClick={() => setOpen(open === 'close' ? null : 'close')}
          className={chip}
        >
          Close
        </button>
        <button
          type="button"
          aria-expanded={open === 'tag'}
          onClick={() => setOpen(open === 'tag' ? null : 'tag')}
          className={chip}
        >
          Tag
        </button>
        <button
          type="button"
          aria-label="Clear selection"
          onClick={exit}
          className="rounded-full p-[4px] text-text-faint hover:bg-raised"
        >
          <X size={15} aria-hidden />
        </button>
      </div>

      {open === 'close' ? (
        <div className="mt-[8px]">
          {closable.length === 0 ? (
            <p className="text-[12px] text-text-dim">
              Nothing selected can be closed — issues that are already closed aren’t
              closed this way.
            </p>
          ) : (
            <>
              <p className="text-[12px] text-text-dim">
                Close {closable.length} issue{closable.length === 1 ? '' : 's'}
                {skipped > 0 ? ` (${skipped} skipped — already closed)` : ''}
                ?
              </p>
              <div className="mt-[6px] flex flex-wrap gap-[6px]">
                <button
                  type="button"
                  onClick={() => run(() => setIssueStateMany(closable, 'COMPLETED', returnTo))}
                  className={`${chip} flex items-center gap-[5px]`}
                >
                  <CircleCheck size={13} aria-hidden className="text-st-done" />
                  As done
                </button>
                <button
                  type="button"
                  onClick={() => run(() => setIssueStateMany(closable, 'NOT_PLANNED', returnTo))}
                  className={`${chip} flex items-center gap-[5px]`}
                >
                  <CircleMinus size={13} aria-hidden className="text-st-dropped" />
                  As not planned
                </button>
                <button type="button" onClick={() => setOpen(null)} className={chip}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* Tag (#72): apply only — through the same per-item write as a single tag, capped the same. */}
      {open === 'tag' ? (
        <div className="mt-[8px]">
          <p className="text-[12px] text-text-dim">
            Tag {ids.length} item{ids.length === 1 ? '' : 's'}:
          </p>
          <div className="mt-[6px] flex flex-wrap gap-[6px]">
            <button
              type="button"
              onClick={() => run(() => setTagMany(ids, 'later', returnTo))}
              className={`${chip} flex items-center gap-[5px]`}
            >
              <Clock size={13} aria-hidden />
              Tag Later
            </button>
            <button
              type="button"
              onClick={() => run(() => setTagMany(ids, 'discuss', returnTo))}
              className={`${chip} flex items-center gap-[5px]`}
            >
              <MessageCircle size={13} aria-hidden />
              Tag Discuss
            </button>
            <button type="button" onClick={() => setOpen(null)} className={chip}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
