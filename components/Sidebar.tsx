'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Archive,
  CircleDot,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Laptop,
  Menu,
  Radio,
  Rocket,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react';

import { isCurrentItem, type NavIcon, type NavItem, type NavSection } from '@/lib/navModel';

/**
 * Navigation: a column beside the list when there is room, a drawer when there is not.
 *
 * **It replaces the bottom nav bar, which failed at both of its jobs.** It listed four planes when
 * the things actually navigated between are boards — reaching one board meant a tab and
 * then a pill that looked like a filter. And it was pinned to the bottom of a flex column rather
 * than to the viewport, so on any list longer than a screen it scrolled away: the one control
 * guaranteed to be off-screen exactly when you wanted to leave.
 *
 * **Two navs, not one that changes mode.** The persistent column and the drawer render as separate
 * elements, each shown by a media query. One element switching between them would have to know the
 * viewport in JavaScript to get `aria-hidden` and `tabIndex` right — a persistent sidebar marked
 * hidden from assistive tech is worse than no sidebar — and a media-query hook has no server
 * snapshot, so it renders the wrong mode for a frame on every load. The shared tree below means the
 * duplication is markup, not logic.
 *
 * The breakpoint is `sm` (640px), chosen because the real case is a half-width desktop window: wide
 * enough for a column beside the list, while a phone still gets the drawer.
 */

const ICONS: Record<NavIcon, LucideIcon> = {
  local: Laptop,
  git: GitBranch,
  settings: Settings,
  issues: CircleDot,
  prs: GitPullRequest,
  running: Radio,
  stored: Archive,
  start: Rocket,
  repos: FolderGit2,
};

type SidebarState = { open: boolean; setOpen: (open: boolean) => void; prCount: number };
const Ctx = createContext<SidebarState | null>(null);

/**
 * Null outside a provider, and that is deliberate rather than lax.
 *
 * `ListHeader` carries the trigger, and `/fixtures` renders `ListHeader` as a visual reference
 * outside every plane. Throwing there made a shared header component unusable anywhere but in the
 * shell — and failed the build rather than the pixel. The trigger renders inert instead.
 */
function useSidebar(): SidebarState | null {
  return useContext(Ctx);
}

/**
 * Where the URL currently is. Only the path decides a destination — tabs, filters and sheets are
 * all state *within* one, so including them would stop the destination matching itself.
 */
function useCurrent(): { pathname: string; key: string } {
  const pathname = usePathname();
  return { pathname, key: pathname };
}

function NavLink({
  item,
  current,
  tabbable,
}: {
  item: NavItem;
  current: ReturnType<typeof useCurrent>;
  tabbable: boolean;
}) {
  const isCurrent = isCurrentItem(item, current.pathname);
  const Icon = ICONS[item.icon];

  return (
    <Link
      href={item.href}
      aria-current={isCurrent ? 'page' : undefined}
      tabIndex={tabbable ? 0 : -1}
      className={`flex items-center gap-[9px] py-[9px] pr-[16px] pl-[36px] text-[14px] ${
        isCurrent ? 'bg-bg font-semibold text-accent' : 'font-medium text-text'
      }`}
    >
      <Icon size={14} aria-hidden className={`shrink-0 ${isCurrent ? 'text-accent' : 'text-text-faint'}`} />
      <span className="flex-1">{item.label}</span>
      {item.count ? (
        <span className="rounded-[9px] bg-accent px-[6px] py-[1px] text-[10px] font-bold text-accent-fg">
          {item.count}
        </span>
      ) : null}
    </Link>
  );
}

/** The sections and their destinations. Identical in both navs; only the chrome around it differs. */
function NavTree({
  sections,
  current,
  tabbable,
}: {
  sections: NavSection[];
  current: ReturnType<typeof useCurrent>;
  tabbable: boolean;
}) {
  return (
    <>
      {sections.map((section) => {
        const SectionIcon = ICONS[section.icon];
        return (
          <div key={section.id} className="border-b border-border py-[8px]">
            <div className="flex items-center gap-[7px] px-[16px] py-[6px]">
              <SectionIcon size={13} aria-hidden className="shrink-0 text-text-faint" />
              <span className="text-[11px] font-semibold tracking-[0.5px] text-text-dim uppercase">
                {section.label}
              </span>
            </div>

            {section.items.length === 0 ? (
              <p className="px-[16px] py-[6px] pl-[36px] text-[12px] text-text-faint">
                none connected
              </p>
            ) : (
              section.items.map((item) => (
                <NavLink key={item.href} item={item} current={current} tabbable={tabbable} />
              ))
            )}
          </div>
        );
      })}
    </>
  );
}

export function SidebarProvider({
  sections,
  prCount,
  children,
}: {
  sections: NavSection[];
  prCount: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const current = useCurrent();

  // Close on navigation. Without this, tapping a destination leaves the drawer covering the screen
  // it just took you to. Adjusted during render rather than in an effect, which is the documented
  // pattern for "reset state when something changes" — an effect would paint the drawer over the
  // new screen for a frame first, and then re-render to remove it.
  const [openedAt, setOpenedAt] = useState(current.key);
  if (openedAt !== current.key) {
    setOpenedAt(current.key);
    if (open) setOpen(false);
  }

  /**
   * Close the drawer when the viewport grows past the breakpoint.
   *
   * **Without this the page freezes.** The drawer locks body scroll while open, and above 640px both
   * it and the hamburger become `display:none` — so widening a half-width window with the drawer
   * open left `overflow: hidden` on the body with no control on screen to clear it. Measured: a real
   * 600px wheel moved scrollY 0 → 0, and clearing the style by hand moved it to 600. Resizing a
   * window is this app's normal gesture, not a contrived one.
   *
   * A media-query subscription is what an effect is actually for — synchronising React with an
   * external system — so this one is not the `setState`-in-an-effect pattern the close-on-navigation
   * case above deliberately avoids.
   */
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 640px)');
    const sync = () => {
      if (wide.matches) setOpen(false);
    };
    sync();
    wide.addEventListener('change', sync);
    return () => wide.removeEventListener('change', sync);
  }, []);

  // Escape closes it, and the page behind does not scroll while it is open. Only ever relevant to
  // the drawer: the persistent column has no open state to close.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const close = useCallback(() => setOpen(false), []);

  return (
    <Ctx.Provider value={{ open, setOpen, prCount }}>
      <div className="flex min-h-dvh">
        {/* The persistent column, 640px and up. Sticky and full-height so it stays put while the
            list scrolls beside it — the whole complaint about the nav bar it replaced. */}
        <nav
          aria-label="Main"
          className="sticky top-0 hidden h-dvh w-[236px] shrink-0 flex-col overflow-y-auto border-r border-border bg-surface sm:flex"
        >
          <div className="border-b border-border px-[16px] py-[12px]">
            <span className="text-[15px] font-bold tracking-[-0.2px] text-text">oparna</span>
          </div>
          <NavTree sections={sections} current={current} tabbable />
        </nav>

        {/* `min-w-0` or a long row's text refuses to shrink and pushes the column off-screen. */}
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>

      {/* Below 640px: the drawer, and a backdrop that is a real button so it dismisses by tap and
          by keyboard rather than only by finding the X. */}
      {open ? (
        <button
          type="button"
          aria-label="Close menu"
          onClick={close}
          className="fixed inset-0 z-40 cursor-default bg-black/50 sm:hidden"
        />
      ) : null}

      <nav
        aria-label="Main"
        aria-hidden={!open}
        className={`fixed top-0 left-0 z-50 flex h-dvh w-[272px] flex-col overflow-y-auto border-r border-border bg-surface transition-transform duration-200 sm:hidden ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-border px-[16px] py-[12px]">
          <span className="text-[15px] font-bold tracking-[-0.2px] text-text">oparna</span>
          <button
            type="button"
            onClick={close}
            aria-label="Close menu"
            className="cursor-pointer rounded-[7px] border border-border-strong bg-bg px-[7px] py-[6px]"
            // Not in the tab order while closed — a drawer off-screen must not be tabbable.
            tabIndex={open ? 0 : -1}
          >
            <X size={15} aria-hidden className="text-text-dim" />
          </button>
        </div>
        <NavTree sections={sections} current={current} tabbable={open} />
      </nav>
    </Ctx.Provider>
  );
}

/**
 * The hamburger. Lives in each screen's fixed header, beside the title.
 *
 * **Hidden from 640px up**, where the column is always on screen and a button to reveal it would be
 * a control for a thing that is already there.
 *
 * **The PR badge rides this button, not a row inside the drawer.** Its whole job is to say something
 * is waiting on you *while you are doing something else* — a count only visible once the drawer is
 * open is a count that never reaches you. Above the breakpoint the count in the column
 * do that job directly, which is why losing the badge with the button costs nothing.
 */
export function SidebarTrigger() {
  const sidebar = useSidebar();
  const open = sidebar?.open ?? false;
  const prCount = sidebar?.prCount ?? 0;

  return (
    <button
      type="button"
      disabled={!sidebar}
      onClick={() => sidebar?.setOpen(!open)}
      aria-label={prCount > 0 ? `Open menu — ${prCount} open pull requests` : 'Open menu'}
      aria-expanded={open}
      className="relative shrink-0 cursor-pointer rounded-[7px] border border-border-strong bg-bg px-[7px] py-[6px] sm:hidden"
    >
      <Menu size={16} aria-hidden className="text-text-dim" />
      {prCount > 0 ? (
        // The 2px ring is $bg drawn OUTSIDE the badge, punching it out of the button it overlaps
        // rather than letting the two shapes touch — same treatment the nav bar's badge used.
        <span className="absolute top-[-6px] right-[-6px] flex h-[16px] min-w-[16px] items-center justify-center rounded-[8px] bg-accent px-[3px] text-[9px] font-bold text-accent-fg ring-2 ring-bg">
          {prCount}
        </span>
      ) : null}
    </button>
  );
}
