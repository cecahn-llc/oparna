import { SidebarTrigger } from '@/components/Sidebar';

/**
 * The fixed header for a screen with no view strip — Machine, Stored Sessions, Remote Start.
 *
 * Same treatment as `ListHeader`: pinned to the viewport so the way out survives a long list, with
 * the hamburger beside a title that names the destination exactly as the drawer does. `children`
 * takes whatever filters the screen has — the session window pills, for instance — so they are
 * pinned with it rather than scrolling away from the list they filter.
 */
export function PlaneHeader({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  /** One small control at the header's right edge — Remote Start's Add repo, for instance. */
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 w-full border-b border-border bg-bg pt-[8px]">
      <div className="flex items-center gap-[10px] px-[16px] pb-[9px]">
        <SidebarTrigger />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[20px] font-bold tracking-[-0.2px] text-text">{title}</h1>
          {subtitle ? <p className="mt-[2px] text-[11px] text-text-faint">{subtitle}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </header>
  );
}
