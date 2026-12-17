/**
 * Shared types for the design system.
 *
 * These are the shapes components accept. They are deliberately *data*-shaped rather than
 * fixture-shaped, so the surfaces built on them (#8 onward) compose rather than rewrite.
 *
 * Extracted from frame 0 of design/oparna-design.pen.
 */

import type { TagKey } from './tags';

/** The eight repo identity hues. A stored `repo_colours` row wins; otherwise `hueFor` derives one. */
export type RepoHue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const REPO_HUE_CLASS: Record<RepoHue, string> = {
  1: 'bg-repo-1',
  2: 'bg-repo-2',
  3: 'bg-repo-3',
  4: 'bg-repo-4',
  5: 'bg-repo-5',
  6: 'bg-repo-6',
  7: 'bg-repo-7',
  8: 'bg-repo-8',
};

/**
 * A repo's hue: the stored choice if there is one, otherwise a stable hash of its name.
 *
 * Before #71 every repo reached a list through a board whose Connections page assigned it a colour;
 * discovered repos (#69) have no such page, and landing all of them on hue 8 would make the repo
 * dot and the repo chips say nothing. A hash keeps a repo the same colour on every screen.
 */
export function hueFor(repo: string, stored?: number | null): RepoHue {
  if (stored && stored >= 1 && stored <= 8) return stored as RepoHue;
  let h = 0;
  for (let i = 0; i < repo.length; i++) h = (h * 31 + repo.charCodeAt(i)) >>> 0;
  return ((h % 8) + 1) as RepoHue;
}

export const REPO_HUE_TEXT_CLASS: Record<RepoHue, string> = {
  1: 'text-repo-1',
  2: 'text-repo-2',
  3: 'text-repo-3',
  4: 'text-repo-4',
  5: 'text-repo-5',
  6: 'text-repo-6',
  7: 'text-repo-7',
  8: 'text-repo-8',
};

/** An owner of an item. A row with no owner draws nothing at all — see `OwnerSquare`. */
export type Owner = {
  login: string;
  /**
   * Two letters, always derivable.
   *
   * Non-null on purpose: `owner: null` is the ONLY way to say unassigned. It used to be sayable two
   * ways — a null owner, or an owner with null initials — and #21 turns on drawing nothing when
   * nobody is assigned, which is not a distinction worth having two spellings of.
   */
  initials: string;
  /**
   * The mirrored picture as a data URI, or null when it has not been fetched yet.
   *
   * Null is a normal, temporary state — a person assigned since the last poll has no bytes yet — and
   * it falls back to the square rather than to nothing, because an assigned row must never look
   * unassigned.
   */
  avatar: string | null;
};

/** A row in the issues or PRs list. */
export type ListItem = {
  id: string;
  title: string;
  number: number;
  repo: string;
  hue: RepoHue;
  owner: Owner | null;
  /**
   * Who wrote it — PRs only (#50), and kept apart from `owner`, which is the ASSIGNEE. On a PR those
   * two are often different people, and telling them apart is the point: an unassigned PR still has
   * an author, and merging someone else's PR is the case this exists to make visible. Absent on
   * issues and drafts; a deleted account is `ghost`, as GitHub itself shows it.
   */
  author?: Owner;
  /** Null for a draft issue, which has no GitHub page — such a row renders unlinked. */
  url: string | null;
  /**
   * Set on a parent — how many sub-issues it has and how many are done.
   *
   * `done` is rendered **only when it is greater than zero**, which is what stops a finished parent
   * (`6 sub-issues · 6 done`) reading identically to an unstarted one (`3 sub-issues`). That trap
   * is named in #15's own rabbit holes and settled in Phase 0 without adding a new signal.
   */
  subIssues?: { total: number; done: number };
  /**
   * GitHub's own state and why — `OPEN`, `CLOSED` (with `COMPLETED` / `NOT_PLANNED` on an
   * issue), or `MERGED` on a PR. What the row's state glyph reads (`itemStateOf`).
   */
  state?: string | null;
  stateReason?: string | null;
  /** `Issue` or `PullRequest`. */
  kind?: string;
  /** PRs only. */
  isDraft?: boolean;
  /** True for an issue — the only kind the row menu can close or reopen. PRs aren't. */
  closable?: boolean;
  /** In progress, Later, Discuss — whichever apply (#72). Drawn as markers on the row. */
  tags?: TagKey[];
};

/**
 * Where an item stands, as the row's leading glyph draws it.
 *
 * Read straight off GitHub's own state — there is no board status any more (#71). A PR has two
 * closed shapes that must not look alike: merged is the happy ending, closed-unmerged is abandoned.
 */
export type ItemState = 'open' | 'draft' | 'done' | 'not_planned' | 'merged' | 'closed';

export function itemStateOf(
  item: Pick<ListItem, 'state' | 'stateReason' | 'kind' | 'isDraft'>,
): ItemState {
  if (item.state === 'MERGED') return 'merged';
  if (item.state === 'CLOSED') {
    if (item.kind === 'PullRequest') return 'closed';
    return item.stateReason === 'NOT_PLANNED' ? 'not_planned' : 'done';
  }
  return item.kind === 'PullRequest' && item.isDraft ? 'draft' : 'open';
}

/**
 * Where a row sits, which is the only thing that varies about how it draws.
 *
 * One object rather than a family of boolean props, so the row's situations stay countable.
 */
export type RowContext = {
  /** A child nests one visual level under the top-most ancestor present in the list. */
  nested?: boolean;
  /**
   * The row's state glyph sits in front of it (the Issues tab's menu circle), so the wrapper holding
   * it owns the row's indent, border and background, and the number becomes a GitHub pill.
   */
  lead?: boolean;
  /** The PRs tab: the row names the PR's author ahead of its assignee (#50). */
  showAuthor?: boolean;
};

/** How fresh the mirror is. The list never blanks; a failed poll still shows the last good read. */
export type Freshness =
  | { state: 'fresh'; label: string }
  | { state: 'stale'; label: string }
  | { state: 'failed'; label: string };
