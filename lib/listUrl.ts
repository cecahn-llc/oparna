/**
 * Where a list is, and the one way to build a URL back to it.
 *
 * Two kinds of path reach a list screen — a link the page renders, and a redirect at the end of a
 * server action — and they once disagreed: half carried the list's position and half went to the
 * bare route, so every write silently threw the position away. The fix was structural and still
 * is: exactly one function knows how to say "the list", and it cannot be called without saying
 * where the list is.
 *
 * Since #71 a position is **which tab (Active / Done), which repos, which tags, and what search**.
 * Boards, views and collapsed groups are gone; `legacyListRedirect` sends an old link carrying them
 * to the clean address.
 */

export type ListTab = 'issues' | 'pull_requests';

export type ListState = 'active' | 'done';

/** The list's position — everything that must survive a round trip through a link or a redirect. */
export type ListPosition = {
  /** Absent or `active` means Active, which keeps a bare `/issues` the default screen. */
  state?: ListState | null;
  /** `owner/name`s. Empty means every visible repo. */
  repos?: readonly string[] | null;
  /** Tag filters (#72). Carried through, not interpreted here. */
  tags?: readonly string[] | null;
  /** Search text (#73). Carried through, not interpreted here. */
  q?: string | null;
};

const PATH: Record<ListTab, string> = { issues: '/issues', pull_requests: '/prs' };

/** `state=` as the URL has it → the tab. Anything but `done` is Active. */
export function parseState(raw: string | string[] | undefined): ListState {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === 'done' ? 'done' : 'active';
}

/** A repeatable param (`repo=a&repo=b`) → a de-duplicated list, empties dropped. */
export function parseMulti(raw: string | string[] | undefined): string[] {
  if (raw === undefined) return [];
  const all = Array.isArray(raw) ? raw : [raw];
  return [...new Set(all.map((v) => v.trim()).filter((v) => v.length > 0))];
}

/**
 * A URL for a list screen, carrying its position.
 *
 * `extra` is for what opens *over* the list — `item`, `picker`, `capture`. Those are layers on top
 * of a position, never a replacement for one, which is why they are a separate argument.
 */
export function listHref(
  tab: ListTab,
  position: ListPosition,
  extra: Record<string, string | undefined> = {},
): string {
  const params = new URLSearchParams();

  // Position leads, so a URL read at a glance says where you were before it says what is open.
  if (position.state === 'done') params.set('state', 'done');
  for (const repo of position.repos ?? []) params.append('repo', repo);
  for (const tag of position.tags ?? []) params.append('tag', tag);
  if (position.q && position.q.trim() !== '') params.set('q', position.q);

  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined) params.set(key, value);
  }

  const query = params.toString();
  return query ? `${PATH[tab]}?${query}` : PATH[tab];
}

/** Params that named a board-era position (#71). Any of them on a request means redirect. */
const LEGACY = ['board', 'view', 'closed', 'gap', 'sheet'] as const;

/**
 * The clean URL for a request still carrying board-era params, or null when there are none.
 *
 * Keeps what still means something — the open item, the tab, the repo, tag and search filters —
 * and drops the rest, so an old bookmark lands on the same list rather than an error.
 */
export function legacyListRedirect(
  tab: ListTab,
  params: Record<string, string | string[] | undefined>,
): string | null {
  if (!LEGACY.some((k) => params[k] !== undefined)) return null;
  const item = Array.isArray(params.item) ? params.item[0] : params.item;
  return listHref(
    tab,
    {
      state: parseState(params.state),
      repos: parseMulti(params.repo),
      tags: parseMulti(params.tag),
      q: Array.isArray(params.q) ? params.q[0] : params.q,
    },
    { item },
  );
}
