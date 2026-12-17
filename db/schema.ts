/**
 * The SQLite schema.
 *
 * `db/migrations/` is the single migration directory for the sprint; migrations are sequential and
 * must not be renumbered once another issue's has landed on the branch.
 *
 * Groups: repo identity → the mirror → the write path → discovered repos and their poll state →
 * Remote Start's own start log.
 * The board tables (connections, fields, project items, views, gaps, per-board poll state) were
 * dropped in #75 (migration 0017); GitHub, not this file, is where boards still live.
 */

import { sql } from 'drizzle-orm';
import {
  blob,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

/* ──────────────────────────────  Group 1 — repo identity (#5)  ────────────────────────────── */

/**
 * A repo's identity colour.
 *
 * Keyed on the **repo**: one repo has one identity everywhere it shows up, which is the entire
 * point of the colour rule. One bright palette — a tinted tag is the same hue at 10%.
 */
export const repoColours = sqliteTable('repo_colours', {
  repo: text('repo').primaryKey(),
  /** 1–8. */
  hue: integer('hue').notNull(),
});

export type RepoColour = typeof repoColours.$inferSelect;

/* ──────────────────────────────  Group 2 — the mirror (#6)  ────────────────────────────── */

/**
 * An issue or PR, read straight from its repo (#70). Keyed on its GraphQL node id, which is the
 * item id everywhere else in the app: list rows, the sheet's `?item=`, writes and write failures.
 */
export const issues = sqliteTable(
  'issues',
  {
    nodeId: text('node_id').primaryKey(),
    kind: text('kind').notNull(),
    /** Null for a draft issue, which has no repository. */
    repo: text('repo'),
    /** Null for draft and redacted items. */
    number: integer('number'),
    title: text('title').notNull(),
    /** `OPEN`/`CLOSED`, or `OPEN`/`CLOSED`/`MERGED` for a PR. */
    state: text('state'),
    /** `CLOSED` alone conflates done with won't-do; this is what separates them. */
    stateReason: text('state_reason'),
    /**
     * A pull request's head branch. Null for issues and drafts.
     *
     * Stored so the Machine plane can ask "has this worktree's branch been merged" without a network
     * call per lane. Only covers PRs in a polled repo — a branch whose PR is not
     * mirrored reads as unknown, and reap is refused rather than guessed at.
     */
    headRefName: text('head_ref_name'),
    url: text('url'),
    /** Nullable — a deleted account leaves a null author. */
    author: text('author'),
    /** The author's picture URL — PRs only (#50). Feeds the avatar mirror; the row never loads it. */
    authorAvatarUrl: text('author_avatar_url'),
    updatedAt: integer('updated_at'),
    /**
     * The issue this is a sub-issue of. Null for a top-level issue, and for every PR.
     *
     * The relationship belongs to the issue: a parent and child in different repos still nest.
     */
    parentNodeId: text('parent_node_id'),
    /**
     * How many sub-issues it has, and how many are closed.
     *
     * Both come back with the item query at no cost, and they are worth storing rather than
     * deriving: the count is authoritative even for children in repos oparna does not watch, so a
     * parent can honestly say "6 sub-issues" when the list can only show four of them.
     */
    subIssuesTotal: integer('sub_issues_total').notNull().default(0),
    subIssuesCompleted: integer('sub_issues_completed').notNull().default(0),
    /* ── #70: read straight from repos. ── */
    /** JSON `string[]` of label names, as GitHub spells them. */
    labels: text('labels').notNull().default('[]'),
    /** Unix seconds. Null while open. A merged PR has both this and `mergedAt`. */
    closedAt: integer('closed_at'),
    /** Unix seconds. PRs only. */
    mergedAt: integer('merged_at'),
    /** PRs only. */
    isDraft: integer('is_draft', { mode: 'boolean' }).notNull().default(false),
    /** JSON `string[]` of `owner/name#n` — the issues a PR says it closes (#72's In progress). */
    closingRefs: text('closing_refs').notNull().default('[]'),
    /**
     * Unix seconds of the last write oparna made to this row ahead of GitHub.
     *
     * The flip-back guard: a fetched copy whose `updatedAt` is older than this predates the write,
     * so storing it would briefly undo what the user just did. The poll skips such a row.
     */
    localWriteAt: integer('local_write_at'),
  },
  (t) => [index('issues_repo').on(t.repo), index('issues_parent').on(t.parentNodeId)],
);

/** Who an issue or PR is assigned to (#70). Keyed on the issue. */
export const issueAssignees = sqliteTable(
  'issue_assignees',
  {
    issueNodeId: text('issue_node_id')
      .notNull()
      .references(() => issues.nodeId, { onDelete: 'cascade' }),
    login: text('login').notNull(),
    name: text('name'),
    avatarUrl: text('avatar_url'),
  },
  (t) => [primaryKey({ columns: [t.issueNodeId, t.login] })],
);

export type IssueAssignee = typeof issueAssignees.$inferSelect;

/**
 * Avatar bytes, mirrored.
 *
 * **Keyed by login rather than by item, because a person is not a row.** Three people account for
 * every assigned item in the live mirror; storing the picture per item would hold the same few
 * kilobytes a hundred times over.
 *
 * **The bytes are here rather than hotlinked because of a promise the list already makes:** it
 * renders from the mirror so it is complete and instant with no network. An avatar loaded from
 * `avatars.githubusercontent.com` would be the first thing in the list to break that — a row with a
 * hole in it on a cold offline start. #21 chose the face over the two-letter square knowing this
 * mirroring is what the choice costs.
 */
export const avatars = sqliteTable('avatars', {
  login: text('login').primaryKey(),
  /** The URL these bytes came from, so a changed avatar is re-fetched and an unchanged one is not. */
  url: text('url').notNull(),
  bytes: blob('bytes', { mode: 'buffer' }).notNull(),
  contentType: text('content_type').notNull(),
  fetchedAt: integer('fetched_at').notNull(),
});

export type Issue = typeof issues.$inferSelect;

/* ───────────────────────────  Group 4 — the write path (#10)  ─────────────────────────── */

/**
 * A write that reached the mirror but not GitHub.
 *
 * Writes are optimistic: the mirror is updated and the screen re-renders before GitHub answers, so
 * the confirmation lands after the user has moved on. When it fails the value is rolled back — and
 * a rollback nobody sees is exactly the "optimism that silently swallows a failure" the design
 * rejects. This table is how the next render gets to say what happened.
 *
 * **Deliberately no foreign key to `issues`.** Everywhere else in this schema a cascade is right,
 * but here it would let a poll's prune delete the record of a failure before anyone read it. The
 * message has to outlive the row it is about.
 *
 * Board-era rows (keyed on project item ids) were deleted by #75's migration; every row since is
 * keyed on an issue node id.
 */
export const writeFailures = sqliteTable(
  'write_failures',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** The issue or PR's node id — `issues.node_id`, the app's item id. */
    issueNodeId: text('issue_node_id').notNull(),
    /** `owner` | `state` | `label` — what the sentence says was being changed. */
    what: text('what').notNull(),
    /** The value that did not stick, quoted back so the message is specific rather than generic. */
    attempted: text('attempted'),
    /** GitHub's own words. A paraphrase here would be a second place for the truth to drift. */
    error: text('error').notNull(),
    at: integer('at')
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [index('write_failures_issue').on(t.issueNodeId)],
);

export type WriteFailure = typeof writeFailures.$inferSelect;

/* ─────────────────────────────  Group 7 — discovered repos (#69)  ───────────────────────────── */

/**
 * A GitHub repo with a checkout on this machine — the axis that replaces boards.
 *
 * **Found, not configured.** `lib/repos/discover.ts` walks the scan roots and upserts a row per
 * `owner/name` it finds; nothing here is typed in. Worktrees fold into their main checkout before
 * they get here, so a repo with five worktrees is still one row, keyed on the name GitHub knows it by.
 *
 * **`visibility` is the only column the human owns**, and discovery never writes it after the
 * insert. `auto` defers to the rule in `lib/repos/visibility.ts` (recent local commit, or anything
 * open on GitHub); `shown` and `hidden` beat that rule until reset. Everything else is re-derived on
 * every scan, so a stale value costs one scan, never a wrong decision that sticks.
 *
 * A repo whose checkout disappears is not deleted: its `last_seen_at` stops moving. A row that
 * vanished on a missed scan would take its Hide/Show choice with it.
 */
export const repos = sqliteTable('repos', {
  /** `owner/name`, as GitHub spells it in the remote. */
  repo: text('repo').primaryKey(),
  /** The main checkout's absolute path — never a worktree's. */
  path: text('path').notNull(),
  /**
   * The `owner/name` the checkout's `origin` said on the last scan, before any re-key to GitHub's
   * name. It is how a rename (origin unchanged, row re-keyed) is told from a repointed origin (a
   * different repo now lives at this path). Null on rows from before it was recorded.
   */
  remote: text('remote'),
  /**
   * GitHub's numeric repository id (`databaseId`). Unlike any name it survives renames and
   * transfers, so it is what decides whether a checkout whose origin changed still holds this repo.
   * Learned from the first poll, or looked up by discovery when it needs it. Null until then.
   */
  githubId: integer('github_id'),
  /** Unix seconds of the newest commit on any local branch. Null when git could not say (empty repo). */
  lastCommitAt: integer('last_commit_at'),
  /** Open issues + PRs on GitHub. Filled by the poller (#70); null until it has looked. */
  openCount: integer('open_count'),
  visibility: text('visibility', { enum: ['auto', 'shown', 'hidden'] })
    .notNull()
    .default('auto'),
  discoveredAt: integer('discovered_at')
    .notNull()
    .default(sql`(unixepoch())`),
  lastSeenAt: integer('last_seen_at')
    .notNull()
    .default(sql`(unixepoch())`),
});

export type RepoRow = typeof repos.$inferSelect;

/**
 * Per-repo sync state (#70) — the input to the adaptive schedule, replacing the per-board
 * `poll_state`.
 *
 * Plain text key rather than a foreign key to `repos`: a repo row is never deleted today, but the
 * poll's record of a failure should not depend on that staying true.
 */
export const repoPollState = sqliteTable('repo_poll_state', {
  repo: text('repo').primaryKey(),
  lastAttemptAt: integer('last_attempt_at'),
  lastSuccessAt: integer('last_success_at'),
  /** Last time this repo returned a change — drives how hard it backs off. */
  lastChangeAt: integer('last_change_at'),
  /** Last full pass (all open + the 30-day window). Only a full pass prunes. */
  lastFullAt: integer('last_full_at'),
  lastError: text('last_error'),
  /** This repo's share of its batch's `rateLimit.cost`, measured rather than believed. */
  lastCost: integer('last_cost'),
});

export type RepoPollState = typeof repoPollState.$inferSelect;

/* ──────────────────────────────  Group 5 — Remote Start (#76)  ────────────────────────────── */

/**
 * One row per session Remote Start brought up — what the tab sorts by, "most recently started first".
 *
 * oparna launches sessions itself (#76) and keeps its own log of them, which is the only thing the
 * Remote Start order reads (#90).
 *
 * Plain text `repo` rather than a foreign key to `repos`, for the same reason as `repo_poll_state`.
 */
export const remoteStarts = sqliteTable(
  'remote_starts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** `owner/name`, as in `repos` — or `folder:<path>` for an added folder (#85). */
    repo: text('repo').notNull(),
    /** Unix seconds. */
    at: integer('at')
      .notNull()
      .default(sql`(unixepoch())`),
    worktree: integer('worktree', { mode: 'boolean' }).notNull().default(false),
    /** The tmux session name. */
    session: text('session').notNull(),
    /** The Remote Control link, when it could be read off the pane. */
    url: text('url'),
  },
  (t) => [index('remote_starts_repo_at').on(t.repo, t.at)],
);

export type RemoteStartRow = typeof remoteStarts.$inferSelect;

/**
 * Folders Remote Start can start in that aren't GitHub repos (#85) — a notes vault, a scratch
 * directory, a git repo with no remote. **Typed in, never found**: discovery has no signal for which
 * plain directories you want, so Settings → Repos keeps this list by hand.
 *
 * Nothing but Remote Start reads it. A folder's starts go in `remote_starts` under the key
 * `folder:<path>` (see `folderKey` in `lib/machine/remoteStart.ts`).
 */
export const folders = sqliteTable('folders', {
  /** Absolute, normalised, no trailing slash — as `lib/folders/validate.ts` resolved it. */
  path: text('path').primaryKey(),
  addedAt: integer('added_at')
    .notNull()
    .default(sql`(unixepoch())`),
});

export type FolderRow = typeof folders.$inferSelect;
