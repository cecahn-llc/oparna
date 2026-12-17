import { Freshness } from '@/components/Freshness';
import { RefreshButton } from '@/components/RefreshButton';
import { SidebarTrigger } from '@/components/Sidebar';
import type { Freshness as FreshnessState } from '@/lib/design';

export type ListHeaderProps = {
  title: string;
  freshness: FreshnessState;
  /**
   * Runs a full pass over every polled repo.
   *
   * Lives here rather than on either page because both tabs render this header — one control, not
   * two that agree. One pass reads issues and PRs together.
   */
  onRefresh?: () => Promise<void>;
  /** Extra controls at the front of the right-hand cluster — the Issues tab's select toggle (#58). */
  actions?: React.ReactNode;
  /** The filter bar (`ListFilters`), inside the sticky header so it stays in reach. */
  filters?: React.ReactNode;
  /** Pinned under the filters, inside the sticky header — the bulk bar rides here (#58). */
  below?: React.ReactNode;
};

/**
 * The header of a list screen: title, refresh, freshness stamp, then the filter bar.
 *
 * Pinned to the viewport, not to the top of the document — the filters and the way out have to stay
 * reachable on a list longer than a screen, which is every list worth filtering.
 */
export function ListHeader({ title, freshness, onRefresh, actions, filters, below }: ListHeaderProps) {
  return (
    <header className="sticky top-0 z-30 w-full border-b border-border bg-bg">
      <div className="flex w-full items-center justify-between gap-[10px] pt-[8px] pr-[16px] pb-[9px] pl-[16px]">
        <div className="flex min-w-0 items-center gap-[10px]">
          <SidebarTrigger />
          <h1 className="truncate text-[20px] font-bold tracking-[-0.2px] text-text">{title}</h1>
        </div>

        <div className="flex items-center gap-[10px]">
          {actions}
          {/*
            A form rather than a click handler keeps the header a server component — and because the
            action does not redirect, submitting it leaves the URL alone, so the filters survive.
          */}
          {onRefresh ? (
            <form action={onRefresh}>
              <RefreshButton />
            </form>
          ) : null}
          <Freshness freshness={freshness} />
        </div>
      </div>

      {filters}
      {below}
    </header>
  );
}
