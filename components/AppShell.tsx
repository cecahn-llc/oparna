import { Suspense } from 'react';

import { SidebarProvider } from '@/components/Sidebar';
import { navSections, totalOpenPrs } from '@/lib/nav';

/**
 * The chrome every plane sits in: the navigation drawer, and nothing else.
 *
 * One component rather than four near-identical layouts, which is what they had become — each
 * pinning a nav bar to the bottom of a flex column and counting the same badge.
 *
 * **`Suspense` because the nav reads the URL.** The sidebar reads the path to know what is
 * current, and the App Router requires a boundary around any client component that does. The
 * fallback renders the page without the nav rather than a spinner — a blank frame where the whole
 * app should be is worse than one that is briefly missing its chrome. It mirrors the resolved tree's
 * row layout so that resolving does not shift the list sideways.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const sections = await navSections();

  return (
    <Suspense fallback={<div className="flex min-h-dvh"><div className="flex min-w-0 flex-1 flex-col">{children}</div></div>}>
      <SidebarProvider sections={sections} prCount={totalOpenPrs(sections)}>
        {children}
      </SidebarProvider>
    </Suspense>
  );
}
