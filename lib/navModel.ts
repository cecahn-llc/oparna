/**
 * The nav's shape and its pure rules — **no server imports, deliberately.**
 *
 * `Sidebar` is a client component and has to call `isCurrentItem`. Its siblings in `lib/nav.ts`
 * reach the database, so that module is `server-only`; importing a *value* from it pulled
 * `better-sqlite3` into the client bundle and took the whole app down with a module-not-found. The
 * types had always crossed safely because `import type` is erased at compile time — a function is
 * not. So the data model and the matching live here, and only the queries live there.
 */

/** Icons cross to the client as names — a component cannot be serialised through a prop. */
export type NavIcon =
  | 'local'
  | 'git'
  | 'settings'
  | 'issues'
  | 'prs'
  | 'running'
  | 'stored'
  | 'start'
  | 'repos';

export type NavItem = {
  label: string;
  href: string;
  /** The route this item lives on. */
  path: string;
  /** Match child routes too — `/repos/<anything>` is still Repos. */
  prefix?: boolean;
  icon: NavIcon;
  /** Open PRs. Omitted or zero draws no badge. */
  count?: number;
};

export type NavSection = { id: string; label: string; icon: NavIcon; items: NavItem[] };

/** Whether a nav item is the destination currently on screen. Filters are state within it. */
export function isCurrentItem(item: NavItem, pathname: string): boolean {
  return item.prefix
    ? pathname === item.path || pathname.startsWith(`${item.path}/`)
    : pathname === item.path;
}

/**
 * The navigation tree, grouped by what things are: **Local** (this machine's Claude sessions),
 * **Git** (issues and PRs across every visible repo) and **Settings**.
 *
 * Remote Start leads Local because it is what gets reached for most. PRs carries the open count —
 * the one number in the app that says "something needs you". The same tree feeds the desktop
 * column and the phone drawer.
 */
export function buildNavSections(prCount: number): NavSection[] {
  return [
    {
      id: 'local',
      label: 'Local',
      icon: 'local',
      items: [
        // Exact, NOT prefix: `/machine` is a prefix of `/machine/sessions` and `/machine/start`, so
        // prefix matching here would light two rows up at once.
        { label: 'Remote Start', href: '/machine/start', path: '/machine/start', icon: 'start' },
        { label: 'Running', href: '/machine', path: '/machine', icon: 'running' },
        {
          label: 'Stored Sessions',
          href: '/machine/sessions',
          path: '/machine/sessions',
          icon: 'stored',
        },
      ],
    },
    {
      id: 'git',
      label: 'Git',
      icon: 'git',
      items: [
        { label: 'Issues', href: '/issues', path: '/issues', icon: 'issues' },
        { label: 'PRs', href: '/prs', path: '/prs', icon: 'prs', count: prCount },
      ],
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: 'settings',
      items: [
        // Prefix, so any future child route (a repo's own page) is still Repos — and it has no
        // sibling route to collide with.
        { label: 'Repos', href: '/repos', path: '/repos', prefix: true, icon: 'repos' },
      ],
    },
  ];
}

/**
 * Every open PR across the visible repos — what the hamburger badge counts. Found by the PRs item's
 * route, not its section, so regrouping the sidebar cannot silently zero the badge.
 */
export function totalOpenPrs(sections: NavSection[]): number {
  return sections
    .flatMap((s) => s.items)
    .filter((i) => i.path === '/prs')
    .reduce((n, i) => n + (i.count ?? 0), 0);
}
