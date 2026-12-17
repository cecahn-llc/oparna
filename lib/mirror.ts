import 'server-only';

import { and, eq, inArray, isNull, lt, ne, notInArray, or, sql } from 'drizzle-orm';

import { db } from '@/db';
import { issueAssignees, issues, repoPollState, repos } from '@/db/schema';
import {
  BATCH_SIZE,
  PROBE_BATCH,
  fetchRepoBatch,
  probeRepos,
  type RepoItem,
  type RepoWindow,
} from './github/repoItems';
import { rekeyRepo } from './repos/canonical';
import { isVisible } from './repos/visibility';

/**
 * The mirror, read straight from repos (#70).
 *
 * Every visible repo's issues and PRs land in `issues` (+ `issue_assignees`), keyed by issue node id.
 * There is no board anywhere in this path: a PR that sits on no board is stored like any other,
 * which is what lets the Running screen match its branch.
 *
 * **What the mirror holds:** everything open, plus anything closed or merged in the last
 * `DONE_WINDOW_DAYS` — the Done tab's window. A full pass (a repo's first, then daily) reads all of
 * that and prunes what fell out of it; incremental passes read only what changed since the last
 * success, and never delete.
 */

/** The Done window: closed or merged in the last 30 days. */
export const DONE_WINDOW_DAYS = 30;
const DAY = 86_400;

/** Incremental overlap: re-read the last two minutes, so clock skew can never drop an edit. */
export const INCREMENTAL_OVERLAP_S = 120;

/**
 * A row oparna wrote this recently is never pruned on a full pass, even if the pass did not see it
 * — a just-reopened issue may not be in GitHub's open set the moment after the write.
 */
const PRUNE_GRACE_S = 10 * 60;

/**
 * How long a local write holds off older fetched copies. Long enough for any poll that read GitHub
 * before the write to land; short enough that a write GitHub never registered — one that changed
 * nothing there, so `updatedAt` never moves — can't freeze the row. After it, GitHub's copy wins.
 */
export const FLIP_BACK_GUARD_S = 10 * 60;

export type RepoSyncResult = {
  repo: string;
  mode: 'full' | 'incremental';
  seen: number;
  removed: number;
  changed: boolean;
  cost: number;
  error: string | null;
};

export type BatchSyncResult = {
  results: RepoSyncResult[];
  cost: number;
  requests: number;
  remaining: number | null;
};

const json = (v: string[]) => JSON.stringify(v);

/**
 * Write one fetched item. Returns true if it was new or GitHub had moved its `updatedAt`.
 *
 * **The flip-back guard.** A row oparna wrote locally carries `local_write_at`. A fetched copy whose
 * `updatedAt` is older than that was read before GitHub saw the write, so storing it would briefly
 * undo what the user just did — the row is left alone and the next pass, which will carry the newer
 * `updatedAt`, settles it. The guard lapses after `FLIP_BACK_GUARD_S`: a write that never moved
 * GitHub's `updatedAt` (a no-op there) must not hold the row forever.
 */
export async function upsertRepoItem(
  item: RepoItem,
  now = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const [existing] = await db
    .select({ updatedAt: issues.updatedAt, localWriteAt: issues.localWriteAt })
    .from(issues)
    .where(eq(issues.nodeId, item.nodeId))
    .limit(1);

  if (
    existing?.localWriteAt != null &&
    existing.localWriteAt > now - FLIP_BACK_GUARD_S &&
    (item.updatedAt === null || item.updatedAt < existing.localWriteAt)
  ) {
    return false;
  }
  // Written even when unchanged — rows mirrored from a board before #70 share an `updatedAt` with
  // GitHub but lack labels, closed/merged times and closing refs. "Changed" only drives the backoff.
  const changed = !existing || existing.updatedAt !== item.updatedAt;

  const row = {
    kind: item.kind,
    repo: item.repo,
    number: item.number,
    title: item.title,
    state: item.state,
    stateReason: item.stateReason,
    headRefName: item.headRefName,
    url: item.url,
    author: item.author,
    authorAvatarUrl: item.authorAvatarUrl,
    updatedAt: item.updatedAt,
    // Kept current on every pass: a sub-issue can be re-parented or detached on GitHub.
    parentNodeId: item.parentNodeId,
    subIssuesTotal: item.subIssuesTotal,
    subIssuesCompleted: item.subIssuesCompleted,
    labels: json(item.labels),
    closedAt: item.closedAt,
    mergedAt: item.mergedAt,
    isDraft: item.isDraft,
    closingRefs: json(item.closingRefs),
    // GitHub has caught up with any local write, so the guard is spent.
    localWriteAt: null,
  };

  await db
    .insert(issues)
    .values({ nodeId: item.nodeId, ...row })
    .onConflictDoUpdate({ target: issues.nodeId, set: row });

  // Replaced, not merged: an unassignment has to be able to remove a row.
  await db.delete(issueAssignees).where(eq(issueAssignees.issueNodeId, item.nodeId));
  if (item.assignees.length > 0) {
    await db
      .insert(issueAssignees)
      .values(
        item.assignees.map((a) => ({
          issueNodeId: item.nodeId,
          login: a.login,
          name: a.name,
          avatarUrl: a.avatarUrl,
        })),
      )
      .onConflictDoNothing();
  }

  return changed;
}

/**
 * Make a repo's rows match a full pass. Returns how many rows went.
 *
 * Two removals, and only these two:
 *  - an **open** row the pass did not see in the complete open set — deleted or transferred on
 *    GitHub. Only ever run with a complete open set (`openSeen`), never a partial one.
 *  - a **closed or merged** row that left the Done window, by date. Never "because the pass did not
 *    page as far as it" — the date is the rule.
 */
export async function pruneRepo(
  repo: string,
  openSeen: Set<string>,
  now: number,
): Promise<number> {
  const graceCutoff = now - PRUNE_GRACE_S;
  const notRecentlyWritten = or(isNull(issues.localWriteAt), lt(issues.localWriteAt, graceCutoff));

  const seen = [...openSeen];
  const goneOpen = await db
    .select({ nodeId: issues.nodeId })
    .from(issues)
    .where(
      and(
        eq(issues.repo, repo),
        eq(issues.state, 'OPEN'),
        notRecentlyWritten,
        seen.length > 0 ? notInArray(issues.nodeId, seen) : undefined,
      ),
    );

  const cutoff = now - DONE_WINDOW_DAYS * DAY;
  const aged = await db
    .select({ nodeId: issues.nodeId })
    .from(issues)
    .where(
      and(
        eq(issues.repo, repo),
        ne(issues.state, 'OPEN'),
        notRecentlyWritten,
        lt(sql`coalesce(${issues.mergedAt}, ${issues.closedAt}, ${issues.updatedAt}, 0)`, cutoff),
      ),
    );

  const doomed = [...goneOpen, ...aged].map((r) => r.nodeId);
  for (let i = 0; i < doomed.length; i += 500) {
    await db.delete(issues).where(inArray(issues.nodeId, doomed.slice(i, i + 500)));
  }
  return doomed.length;
}

type PollPatch = Partial<Omit<typeof repoPollState.$inferInsert, 'repo'>>;

export async function recordRepoPoll(repo: string, patch: PollPatch): Promise<void> {
  await db
    .insert(repoPollState)
    .values({ repo, ...patch })
    .onConflictDoUpdate({ target: repoPollState.repo, set: patch });
}

/**
 * Poll one batch of repos (≤ `BATCH_SIZE`) and store what came back.
 *
 * One repo's failure — `NOT_FOUND`, `FORBIDDEN`, a failed follow-up page — is recorded on that
 * repo's `repo_poll_state` alone; the rest of the batch is stored. Only a failure of the request as
 * a whole is recorded against every repo in it, and then rethrown.
 */
export async function pollRepoBatch(windows: RepoWindow[]): Promise<BatchSyncResult> {
  const now = Math.floor(Date.now() / 1000);
  for (const w of windows) await recordRepoPoll(w.repo, { lastAttemptAt: now });

  let fetched;
  try {
    fetched = await fetchRepoBatch(windows);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    for (const w of windows) await recordRepoPoll(w.repo, { lastError: message });
    throw err;
  }

  const results: RepoSyncResult[] = [];
  for (const fetchedRepo of fetched.repos) {
    // Re-keyed to GitHub's name before anything is written, so the repo row, its poll state and
    // its items all agree on one spelling from here on.
    const r = await canonicalise(fetchedRepo);
    const cost = Math.round(r.cost);
    let changed = false;
    // Items are stored even when a follow-up page failed: what arrived is still true.
    for (const item of r.items.values()) {
      if (await upsertRepoItem(item)) changed = true;
    }

    if (r.openCount !== null) {
      await db.update(repos).set({ openCount: r.openCount }).where(eq(repos.repo, r.repo));
    }

    if (r.error) {
      await recordRepoPoll(r.repo, { lastError: r.error, lastCost: cost });
      results.push({
        repo: r.repo,
        mode: r.full ? 'full' : 'incremental',
        seen: r.items.size,
        removed: 0,
        changed,
        cost,
        error: r.error,
      });
      continue;
    }

    const removed = r.full && r.openSeen ? await pruneRepo(r.repo, r.openSeen, now) : 0;
    if (removed > 0) changed = true;

    if (r.openIncomplete) {
      console.warn(`[mirror] ${r.repo}: full pass could not read every open item — not pruned`);
    }

    await recordRepoPoll(r.repo, {
      lastSuccessAt: now,
      lastError: null,
      lastCost: cost,
      // Stamped even when the open set came back incomplete (and so nothing was pruned). Leaving
      // it unstamped made the repo "never fully synced" forever — a ~900-point full read every
      // five minutes and on every page load, until the hourly budget ran out for every repo. A
      // repo too big to read whole tries again on the daily full cadence like any other.
      ...(r.full ? { lastFullAt: now } : {}),
      ...(changed ? { lastChangeAt: now } : {}),
    });

    results.push({
      repo: r.repo,
      mode: r.full ? 'full' : 'incremental',
      seen: r.items.size,
      removed,
      changed,
      cost,
      error: null,
    });
  }

  return { results, cost: fetched.cost, requests: fetched.requests, remaining: fetched.remaining };
}

/**
 * Re-key the repo to GitHub's name when it answered with a different one, and record GitHub's id for
 * it — the id is what lets discovery place a checkout whose origin changed (`canonical.ts`).
 */
async function canonicalise<
  T extends { repo: string; canonical: string | null; githubId: number | null },
>(r: T): Promise<T> {
  const out = !r.canonical || r.canonical === r.repo ? r : { ...r, repo: r.canonical };
  if (out !== r) await rekeyRepo(r.repo, out.repo);
  if (r.githubId !== null) {
    await db.update(repos).set({ githubId: r.githubId }).where(eq(repos.repo, out.repo));
  }
  return out;
}

/**
 * Delete mirrored rows whose repo is not a discovered one — rows from the board era (repos that
 * were on a board but have no checkout here), or from a spelling since re-keyed. Nothing can show
 * them and no prune would ever reach them. Case-insensitive, like every other repo-name match.
 * Draft issues (null repo) were board-only and go too.
 */
export async function pruneOrphans(): Promise<number> {
  const gone = await db
    .delete(issues)
    .where(
      or(
        isNull(issues.repo),
        sql`lower(${issues.repo}) not in (select lower(${repos.repo}) from ${repos})`,
      ),
    )
    .returning({ nodeId: issues.nodeId });
  return gone.length;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Poll any number of repos: probe the incremental ones, then read content in batches.
 *
 * An incremental repo whose newest issue and PR are both older than its window is recorded as a
 * successful, unchanged pass straight from the probe — no content read at all. Full passes skip the
 * probe: they need the open sets whatever changed.
 *
 * Never throws. A failed request is recorded against every repo it covered (by `pollRepoBatch`, or
 * here for a probe) and the rest carry on — a partial read still beats a blank list.
 */
export async function pollRepos(windows: RepoWindow[]): Promise<BatchSyncResult> {
  const out: BatchSyncResult = { results: [], cost: 0, requests: 0, remaining: null };
  const toRead: RepoWindow[] = windows.filter((w) => w.full);
  const now = Math.floor(Date.now() / 1000);

  for (const group of chunk(windows.filter((w) => !w.full), PROBE_BATCH)) {
    for (const w of group) await recordRepoPoll(w.repo, { lastAttemptAt: now });
    let probed;
    try {
      probed = await probeRepos(group.map((w) => w.repo));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      for (const w of group) {
        await recordRepoPoll(w.repo, { lastError: message });
        out.results.push({ repo: w.repo, mode: 'incremental', seen: 0, removed: 0, changed: false, cost: 0, error: message });
      }
      continue;
    }
    out.cost += probed.cost;
    out.requests += 1;
    out.remaining = probed.remaining ?? out.remaining;

    for (const [i, probedRepo] of probed.results.entries()) {
      const p = await canonicalise(probedRepo);
      const w = { ...group[i], repo: p.repo };
      if (p.openCount !== null) {
        await db.update(repos).set({ openCount: p.openCount }).where(eq(repos.repo, p.repo));
      }
      if (p.error) {
        await recordRepoPoll(p.repo, { lastError: p.error });
        out.results.push({ repo: p.repo, mode: 'incremental', seen: 0, removed: 0, changed: false, cost: 0, error: p.error });
        continue;
      }
      if (p.newest !== null && p.newest >= w.since) {
        toRead.push(w);
        continue;
      }
      await recordRepoPoll(p.repo, { lastSuccessAt: now, lastError: null, lastCost: 0 });
      out.results.push({ repo: p.repo, mode: 'incremental', seen: 0, removed: 0, changed: false, cost: 0, error: null });
    }
  }

  for (const batch of chunk(toRead, BATCH_SIZE)) {
    try {
      const r = await pollRepoBatch(batch);
      out.results.push(...r.results);
      out.cost += r.cost;
      out.requests += r.requests;
      out.remaining = r.remaining ?? out.remaining;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      for (const w of batch) {
        out.results.push({ repo: w.repo, mode: w.full ? 'full' : 'incremental', seen: 0, removed: 0, changed: false, cost: 0, error: message });
      }
    }
  }

  // Only after a full pass, which is the pass that owns removals — and only once anything has been
  // re-keyed, so a repo's rows are never swept under the spelling it just left.
  if (windows.some((w) => w.full)) {
    try {
      const swept = await pruneOrphans();
      if (swept > 0) console.log(`[mirror] removed ${swept} row(s) from repos no longer tracked`);
    } catch (err) {
      console.error('[mirror] orphan sweep failed:', err instanceof Error ? err.message : err);
    }
  }

  return out;
}

/** The window a repo is read over, given its poll state. */
export function windowFor(
  repo: string,
  state: { lastSuccessAt: number | null; lastFullAt: number | null } | undefined,
  full: boolean,
  now: number,
): RepoWindow {
  if (full || !state?.lastSuccessAt) {
    return { repo, since: now - DONE_WINDOW_DAYS * DAY, full: true };
  }
  return { repo, since: state.lastSuccessAt - INCREMENTAL_OVERLAP_S, full: false };
}

/** The repos the poller reads: every discovered repo the human has not hidden. */
export async function pollableRepos(): Promise<string[]> {
  const rows = await db
    .select({ repo: repos.repo })
    .from(repos)
    .where(ne(repos.visibility, 'hidden'));
  return rows.map((r) => r.repo).sort();
}

/** The repos the lists show: discovered, not hidden by hand, and visible by the rule. */
export async function visibleRepos(now = Math.floor(Date.now() / 1000)): Promise<string[]> {
  const rows = await db.select().from(repos);
  return rows
    .filter((r) => isVisible(r, now))
    .map((r) => r.repo)
    .sort();
}

export type MirrorFreshness = {
  oldestSuccessAt: number | null;
  /** A repo that HAS been read is failing now — the list may be behind. */
  anyFailing: boolean;
  neverSynced: boolean;
  /** The first real error text, so the failure strip can say what actually went wrong. */
  firstError: string | null;
  /**
   * Repos that have never once been read and are failing — deleted, forbidden, a remote that
   * names nothing. Reported apart from the freshness: they have no rows to be stale, and letting
   * one null the stamp pinned the failure strip on every list for good (#79 review).
   */
  unreadable: string[];
};

/**
 * Freshness for the header — over the given repos, or over every VISIBLE one.
 *
 * The number is the OLDEST successful poll among them, because a merged list is only as fresh as
 * its stalest source. Auto-hidden repos are polled (their open count can bring them back) but
 * shown nowhere, so they don't get a say in how fresh the lists are.
 */
export async function mirrorFreshness(repoNames?: string[] | null): Promise<MirrorFreshness> {
  const wanted = repoNames ?? (await visibleRepos());
  if (wanted.length === 0) {
    return { oldestSuccessAt: null, anyFailing: false, neverSynced: true, firstError: null, unreadable: [] };
  }

  const rows = await db.select().from(repoPollState).where(inArray(repoPollState.repo, wanted));
  return freshnessOf(wanted, rows);
}

/** The pure half of `mirrorFreshness`. Exported for testing. */
export function freshnessOf(
  wanted: string[],
  rows: { repo: string; lastSuccessAt: number | null; lastError: string | null }[],
): MirrorFreshness {
  const stateOf = new Map(rows.map((r) => [r.repo, r]));
  const unreadable: string[] = [];
  const successes: number[] = [];
  let pending = false;
  let firstError: string | null = null;
  let firstUnreadable: string | null = null;

  for (const repo of wanted) {
    const st = stateOf.get(repo);
    if (st?.lastSuccessAt != null) {
      successes.push(st.lastSuccessAt);
      if (st.lastError !== null && firstError === null) firstError = `${repo}: ${st.lastError}`;
    } else if (st?.lastError != null) {
      unreadable.push(repo);
      firstUnreadable ??= `${repo}: ${st.lastError}`;
    } else {
      // Not read yet and not failing — its first pass is still to come.
      pending = true;
    }
  }

  // Nothing has ever been read and something is failing: that is not one bad repo, it is the poll
  // (a dead token, no network) — the strip has to say so.
  if (successes.length === 0 && firstError === null) firstError = firstUnreadable;

  return {
    // A repo still waiting on its first read means no honest stamp yet; a broken one does not.
    oldestSuccessAt: successes.length > 0 && !pending ? Math.min(...successes) : null,
    anyFailing: firstError !== null,
    neverSynced: successes.length === 0,
    firstError,
    unreadable,
  };
}
