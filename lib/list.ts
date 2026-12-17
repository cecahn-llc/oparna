import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import { mirroredAvatars } from '@/lib/avatars';
import { initialsFor } from '@/lib/owner';
import { issueAssignees, issues, repoColours, repos as reposTable } from '@/db/schema';
import { hueFor, type ListItem, type Owner, type RepoHue } from './design';
import type { ListState } from './listUrl';
import { inProgressSet } from './inProgress';
import { DONE_WINDOW_DAYS } from './mirror';
import { isVisible } from './repos/visibility';
import { itemRef, tagsFor, TAG_KEYS, type TagKey } from './tags';
import type { SearchRow } from './search';

/**
 * Building the list (#71).
 *
 * One flat list per screen, across every **visible** repo, read entirely from the mirror — never
 * GitHub — so it is instant and stays usable while a poll is in flight. Boards, statuses, views and
 * grouping are gone: an item is where GitHub says it is (open, or closed/merged lately), and the
 * order is simply most recently updated first.
 *
 * **Four stages, in order: collect → filter → nest → sort.** Filters slot in at stage two: repo, then
 * #72's tags (AND with repo and tab), and #73's search joins there without touching anything else.
 */

export type ListRowData = ListItem & {
  /** `owner/name` — the full form the repo filter speaks. `repo` is the short name the row draws. */
  repoFull: string;
  updatedAt: number;
  /** Labels as GitHub spells them (#72 reads these for Later / Discuss). */
  labels: string[];
  /** In progress, Later, Discuss — whichever apply, in that order (#72). */
  tags: TagKey[];
  /** The issue's own node id's parent — what nesting reads. */
  parentNodeId: string | null;
  /**
   * Sub-issues nested under this row, one visual level deep.
   *
   * Structure rather than content, which is why it lives here and not on `ListItem`: a child is a
   * fully-formed row that happens to be drawn indented.
   */
  children?: ListRowData[];
};

/** A repo chip: a visible repo with something in the current tab. */
export type RepoChip = { repo: string; name: string; hue: RepoHue; count: number };

export type ListResult = {
  /** Top-level rows, newest first, children nested inside. */
  rows: ListRowData[];
  /**
   * The repos the filter bar offers — every visible repo with at least one item in this tab
   * (Active or Done), **before** the repo filter is applied, so picking one chip never hides the
   * others. Most recently active first.
   */
  repos: RepoChip[];
  /**
   * How many rows carry each tag, within the repo filter but before the tag filter — so a tag chip
   * says what tapping it would show, and picking one never zeroes the others.
   */
  tagCounts: Record<TagKey, number>;
};

export type ListOptions = {
  state: ListState;
  /** `owner/name`s. Empty means every visible repo. */
  repos?: readonly string[];
  /**
   * Tag keys. Every one listed must apply (AND). The chips only ever set one at a time; a
   * hand-written URL with several narrows to items carrying all of them.
   */
  tags?: readonly TagKey[];
  /** The `owner/name#n` refs in progress. Injectable for tests; defaults to the live snapshot. */
  inProgress?: ReadonlySet<string>;
  /** Unix seconds; injectable for tests. */
  now?: number;
};

const DAY = 24 * 60 * 60;

function shortRepo(repo: string): string {
  return repo.includes('/') ? repo.split('/')[1] : repo;
}

function parseLabels(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The visible repos' names. Visibility is derived at read time — see `lib/repos/visibility.ts`. */
export async function visibleRepoNames(now = Math.floor(Date.now() / 1000)): Promise<string[]> {
  const rows = await db.select().from(reposTable);
  return rows.filter((r) => isVisible(r, now)).map((r) => r.repo);
}

/** Whether an item belongs on the given tab. Done is closed or merged within the window. */
export function inState(
  item: { state: string | null; closedAt: number | null; mergedAt: number | null },
  state: ListState,
  now: number,
): boolean {
  if (item.state === 'OPEN') return state === 'active';
  if (state !== 'done') return false;
  const when = item.mergedAt ?? item.closedAt;
  return when !== null && when >= now - DONE_WINDOW_DAYS * DAY;
}

/* ────────────────────────────────  1 · collect  ──────────────────────────────── */

/**
 * Every item of one kind in the visible repos, on one tab, resolved into rows.
 *
 * A handful of bulk queries joined in memory rather than a query per row: the list resolves a few
 * hundred items per render and per-row queries are the one place this would go quadratic.
 */
async function collect(
  tab: 'issues' | 'pull_requests',
  state: ListState,
  now: number,
  inProgress: ReadonlySet<string>,
): Promise<ListRowData[]> {
  const visible = await visibleRepoNames(now);
  if (visible.length === 0) return [];

  const kind = tab === 'issues' ? 'Issue' : 'PullRequest';
  const rows = (
    await db
      .select()
      .from(issues)
      .where(and(eq(issues.kind, kind), inArray(issues.repo, visible)))
  ).filter((i) => inState(i, state, now));
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.nodeId);
  const [assigneeRows, colourRows] = await Promise.all([
    db.select().from(issueAssignees).where(inArray(issueAssignees.issueNodeId, ids)),
    db.select().from(repoColours),
  ]);
  const storedHue = new Map(colourRows.map((c) => [c.repo, c.hue]));

  const assigneesOf = new Map<string, { login: string; name: string | null }[]>();
  for (const a of assigneeRows) {
    const list = assigneesOf.get(a.issueNodeId) ?? [];
    list.push({ login: a.login, name: a.name });
    assigneesOf.set(a.issueNodeId, list);
  }

  return rows.map((issue) => {
    const repo = issue.repo as string;
    const labels = parseLabels(issue.labels);
    const owners = (assigneesOf.get(issue.nodeId) ?? []).sort((a, b) =>
      a.login.localeCompare(b.login),
    );
    return {
      // The issue's node id IS the row's identity (#71): rows, `?item=`, selection and writes.
      id: issue.nodeId,
      title: issue.title,
      number: issue.number ?? 0,
      repo: shortRepo(repo),
      repoFull: repo,
      hue: hueFor(repo, storedHue.get(repo)),
      owner:
        owners.length > 0
          ? {
              login: owners[0].login,
              initials: initialsFor(owners[0].login, owners[0].name),
              // Filled in one query below, not per row.
              avatar: null,
            }
          : null,
      url: issue.url,
      state: issue.state,
      stateReason: issue.stateReason,
      kind: issue.kind,
      isDraft: issue.isDraft,
      closable: issue.kind === 'Issue',
      // Only where it is drawn: an issue's author would be a face inlined into the page for nothing.
      author: issue.kind === 'PullRequest' ? authorOf(issue.author) : undefined,
      updatedAt: issue.updatedAt ?? 0,
      labels,
      // Only an open item is in progress: a branch left behind after its issue closed says nothing
      // about the work now, and "In progress" on a Done row reads as a contradiction.
      tags: tagsFor(
        labels,
        issue.state === 'OPEN' &&
          issue.number !== null &&
          inProgress.has(itemRef(repo, issue.number)),
      ),
      parentNodeId: issue.parentNodeId,
      subIssues:
        issue.subIssuesTotal > 0
          ? { total: issue.subIssuesTotal, done: issue.subIssuesCompleted }
          : undefined,
    };
  });
}

/* ────────────────────────────────  2 · filter  ──────────────────────────────── */

/** The chips: every repo present on this tab, most recently active first. */
function chipsFor(rows: ListRowData[]): RepoChip[] {
  const byRepo = new Map<string, RepoChip & { latest: number }>();
  for (const r of rows) {
    const chip = byRepo.get(r.repoFull) ?? {
      repo: r.repoFull,
      name: r.repo,
      hue: r.hue,
      count: 0,
      latest: 0,
    };
    chip.count += 1;
    chip.latest = Math.max(chip.latest, r.updatedAt);
    byRepo.set(r.repoFull, chip);
  }
  return [...byRepo.values()]
    .sort((a, b) => b.latest - a.latest || a.repo.localeCompare(b.repo))
    .map((c) => ({ repo: c.repo, name: c.name, hue: c.hue, count: c.count }));
}

/** An empty repo list means every repo, not none. */
function byRepo(rows: ListRowData[], wanted: readonly string[]): ListRowData[] {
  if (wanted.length === 0) return rows;
  const set = new Set(wanted);
  return rows.filter((r) => set.has(r.repoFull));
}

/** Rows carrying every wanted tag. An empty list means no tag filter. */
function byTags(rows: ListRowData[], wanted: readonly TagKey[]): ListRowData[] {
  if (wanted.length === 0) return rows;
  return rows.filter((r) => wanted.every((t) => r.tags.includes(t)));
}

function countTags(rows: ListRowData[]): Record<TagKey, number> {
  const counts = Object.fromEntries(TAG_KEYS.map((t) => [t, 0])) as Record<TagKey, number>;
  for (const r of rows) for (const t of r.tags) counts[t] += 1;
  return counts;
}

/* ─────────────────────────────────  3 · nest  ───────────────────────────────── */

/**
 * Attach children to their parents, and take them out of the top level.
 *
 * Three rules, each of which is an acceptance criterion:
 *
 *  - **A child whose parent is not in the list stays top-level.** Its parent may be in a hidden
 *    repo, on the other tab, or filtered out. Either way the child must not vanish — that would be
 *    the list quietly omitting things, which is the failure the whole product exists to avoid.
 *  - **Nesting happens after filtering**, so a parent and child in different repos still pair up
 *    when both are shown.
 *  - **One visual level.** GitHub allows sub-issues of sub-issues; a grandchild attaches to the
 *    top-most ancestor present rather than recursing, so the renderer never needs a tree.
 */
function nest(rows: ListRowData[]): ListRowData[] {
  const byNode = new Map<string, ListRowData>();
  for (const r of rows) byNode.set(r.id, r);

  /** Walk up to the top-most ancestor that is actually in the list. */
  const rootOf = (r: ListRowData): ListRowData => {
    const seen = new Set<string>();
    let cur = r;
    while (cur.parentNodeId) {
      // A cycle cannot happen on GitHub, but a mirror mid-poll is not GitHub — and an infinite
      // loop in the list builder would take the whole surface down rather than one row.
      if (seen.has(cur.parentNodeId)) break;
      seen.add(cur.parentNodeId);

      const parent = byNode.get(cur.parentNodeId);
      if (!parent) break;
      cur = parent;
    }
    return cur;
  };

  const top: ListRowData[] = [];
  const childrenOf = new Map<string, ListRowData[]>();

  for (const r of rows) {
    const root = rootOf(r);
    if (root === r) {
      top.push(r);
      continue;
    }
    childrenOf.set(root.id, [...(childrenOf.get(root.id) ?? []), r]);
  }

  for (const parent of top) {
    const kids = childrenOf.get(parent.id);
    if (kids) parent.children = kids;
  }
  return top;
}

/* ──────────────────────────────────  helpers  ────────────────────────────────── */

/**
 * Stamp each row's owner with their mirrored picture.
 *
 * A set operation: the list holds many rows and few people, so this is one lookup keyed by login
 * rather than a join that would return the same bytes once per row.
 */
async function attachAvatars(rows: ListItem[]): Promise<void> {
  const logins = rows
    .flatMap((r) => [r.owner?.login, r.author?.login])
    .filter((l): l is string => Boolean(l));
  if (logins.length === 0) return;

  const byLogin = await mirroredAvatars([...new Set(logins)]);
  for (const row of rows) {
    // Absent bytes leave `avatar` null, which falls back to the square rather than to nothing — an
    // assigned row must never read as unassigned just because a poll has not caught up.
    if (row.owner) row.owner.avatar = byLogin.get(row.owner.login) ?? null;
    if (row.author) row.author.avatar = byLogin.get(row.author.login) ?? null;
  }
}

/**
 * A PR's author as a row draws it (#50).
 *
 * A deleted account leaves the mirror a null author, and GitHub shows those as `ghost` — so does
 * this, rather than leaving the slot empty and the row reading as authorless.
 */
export function authorOf(login: string | null): Owner {
  const who = login ?? 'ghost';
  return { login: who, initials: initialsFor(who, null), avatar: null };
}

/* ───────────────────────────────────  entry  ─────────────────────────────────── */

export async function buildList(
  tab: 'issues' | 'pull_requests',
  opts: ListOptions,
): Promise<ListResult> {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const inProgress = opts.inProgress ?? (await inProgressSet());
  const all = await collect(tab, opts.state, now, inProgress);
  // Repo chips before either filter, tag counts before the tag filter: picking a chip never makes
  // its neighbours vanish.
  const chips = chipsFor(all);

  const inRepos = byRepo(all, opts.repos ?? []);
  const tagCounts = countTags(inRepos);
  const shown = byTags(inRepos, opts.tags ?? []);
  // One query for the whole list, before nesting tucks children out of sight.
  await attachAvatars(shown);

  const newest = (a: ListRowData, b: ListRowData) => b.updatedAt - a.updatedAt;
  const rows = nest(shown).sort(newest);
  for (const r of rows) r.children?.sort(newest);

  return { rows, repos: chips, tagCounts };
}

/**
 * Open pull requests across the visible repos — the one count the nav carries.
 *
 * GitHub's own open state, not a board's "not Merged" status: since #71 there is no board to ask.
 */
export async function openPrCount(now = Math.floor(Date.now() / 1000)): Promise<number> {
  const visible = await visibleRepoNames(now);
  if (visible.length === 0) return 0;
  const rows = await db
    .select({ nodeId: issues.nodeId })
    .from(issues)
    .where(
      and(
        eq(issues.kind, 'PullRequest'),
        eq(issues.state, 'OPEN'),
        inArray(issues.repo, visible),
      ),
    );
  return rows.length;
}

/**
 * Every person these rows draw, children included.
 *
 * The page declares each mirrored picture once in a stylesheet rather than once per row — see
 * `avatarStyles`. Children are the easy half to miss, since they are tucked inside their parents.
 */
export function ownersIn(rows: ListRowData[]): Owner[] {
  const found: Owner[] = [];
  const visit = (list: ListRowData[]) => {
    for (const row of list) {
      if (row.owner) found.push(row.owner);
      if (row.author) found.push(row.author);
      if (row.children) visit(row.children);
    }
  };
  visit(rows);
  return found;
}

/**
 * The list's rows keyed for the client search filter (#73) — only what `matchQuery` reads, so the
 * avatars and labels on a row are not serialized a second time into the client props.
 */
export function searchRowsOf(rows: readonly ListRowData[]): SearchRow[] {
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    number: r.number,
    repo: r.repoFull,
    children: r.children?.map((c) => ({
      id: c.id,
      title: c.title,
      number: c.number,
      repo: c.repoFull,
    })),
  }));
}
