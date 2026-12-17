import 'server-only';

import { and, desc, eq } from 'drizzle-orm';

import { db } from '@/db';
import { issueAssignees, issues, writeFailures } from '@/db/schema';

/**
 * The optimistic write path.
 *
 * **Optimism lives in the mirror, not in React.** A write updates `issues` / `issue_assignees` and
 * the page re-renders from the mirror immediately; GitHub is told afterwards. That keeps the list a
 * server component and keeps a tap off the network.
 *
 * The price is that a failure arrives after the user has moved on, so this module also owns the
 * rollback and the record of what went wrong. `write_failures` is read by the list; a rollback
 * nobody sees would be worse than a spinner.
 *
 * Everything is keyed on the **issue node id** (#71) — there are no board items left to write.
 */

/** What a failed write was trying to do. */
export type WriteWhat = 'owner' | 'state' | 'label';

/* ─────────────────────────────────  open and closed  ───────────────────────────────── */

/**
 * An issue's open/closed state, as the mirror spells it — `OPEN`, or `CLOSED` with the reason that
 * separates done (`COMPLETED`) from won't-do (`NOT_PLANNED`).
 */
export type IssueState = {
  state: string | null;
  stateReason: string | null;
  /** Carried on a target's `previous`, so a rollback restores it exactly. */
  closedAt?: number | null;
};

/** The issue node id, if the mirror holds that issue — the guard every write starts from. */
export async function issueNodeIdFor(id: string): Promise<string | null> {
  const [issue] = await db
    .select({ nodeId: issues.nodeId })
    .from(issues)
    .where(eq(issues.nodeId, id))
    .limit(1);
  return issue?.nodeId ?? null;
}

/**
 * An issue's state before we touch it, read straight from `issues` by node id.
 *
 * Null for an id the mirror has never seen, and for a PR: only issues close from here — a PR's
 * state is merged/closed through review, not a menu.
 */
export async function issueStateTargetFor(
  id: string,
): Promise<{ issueNodeId: string; previous: IssueState } | null> {
  const issueNodeId = await issueNodeIdFor(id);
  if (!issueNodeId) return null;

  const [issue] = await db
    .select({
      state: issues.state,
      stateReason: issues.stateReason,
      closedAt: issues.closedAt,
      kind: issues.kind,
    })
    .from(issues)
    .where(eq(issues.nodeId, issueNodeId))
    .limit(1);
  if (!issue || issue.kind !== 'Issue') return null;

  return {
    issueNodeId,
    previous: { state: issue.state, stateReason: issue.stateReason, closedAt: issue.closedAt },
  };
}

/**
 * Stamp a local write, arming the flip-back guard: a poll that read GitHub before the write landed
 * carries an older `updatedAt` and is not allowed to overwrite this row (see `upsertRepoItem`).
 */
export async function markLocalWrite(issueNodeId: string): Promise<void> {
  await db
    .update(issues)
    .set({ localWriteAt: Math.floor(Date.now() / 1000) })
    .where(eq(issues.nodeId, issueNodeId));
}

/** Write the state to the mirror, ahead of GitHub — and arm the flip-back guard. */
export async function applyStateLocally(issueNodeId: string, next: IssueState): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await db
    .update(issues)
    .set({
      state: next.state,
      stateReason: next.stateReason,
      closedAt: next.state === 'OPEN' ? null : now,
      localWriteAt: now,
    })
    .where(eq(issues.nodeId, issueNodeId));
}

/**
 * Put the state back after GitHub refused — and **disarm** the guard.
 *
 * A refused write never moves GitHub's `updatedAt`, so a guard left armed here would block every
 * later poll of this issue until something else touched it on GitHub.
 */
export async function rollbackStateLocally(issueNodeId: string, previous: IssueState): Promise<void> {
  await db
    .update(issues)
    .set({
      state: previous.state,
      stateReason: previous.stateReason,
      ...(previous.closedAt !== undefined ? { closedAt: previous.closedAt } : {}),
      localWriteAt: null,
    })
    .where(eq(issues.nodeId, issueNodeId));
}

/* ────────────────────────────────  assignees, locally  ──────────────────────────────── */

/**
 * The issue's assignees, including the avatar URL.
 *
 * The URL rides along because this feeds the ROLLBACK: put back less than was there and the undo is
 * lossy, which is the one thing a rollback may not be.
 */
export async function assigneesFor(
  issueNodeId: string,
): Promise<{ login: string; name: string | null; avatarUrl: string | null }[]> {
  return db
    .select({
      login: issueAssignees.login,
      name: issueAssignees.name,
      avatarUrl: issueAssignees.avatarUrl,
    })
    .from(issueAssignees)
    .where(eq(issueAssignees.issueNodeId, issueNodeId));
}

/**
 * Write the issue's assignees to the mirror, optimistically, and stamp the local write.
 *
 * **`avatarUrl` is carried, not dropped.** This deletes and reinserts, so anything the caller does
 * not supply is gone — and a null URL means `mirrorAvatars` skips that person entirely. On the
 * rollback path the issue's `updatedAt` never moved, so no incremental poll would repair it.
 */
export async function applyAssigneesLocally(
  issueNodeId: string,
  next: { login: string; name: string | null; avatarUrl?: string | null }[],
  opts: { rollback?: boolean } = {},
): Promise<void> {
  await db.delete(issueAssignees).where(eq(issueAssignees.issueNodeId, issueNodeId));
  if (next.length > 0) {
    await db.insert(issueAssignees).values(
      next.map((a) => ({
        issueNodeId,
        login: a.login,
        name: a.name,
        avatarUrl: a.avatarUrl ?? null,
      })),
    );
  }
  // A rollback disarms the guard rather than arming it — see `rollbackStateLocally`.
  if (opts.rollback) {
    await db.update(issues).set({ localWriteAt: null }).where(eq(issues.nodeId, issueNodeId));
  } else {
    await markLocalWrite(issueNodeId);
  }
}

/* ──────────────────────────────────  labels (#72)  ────────────────────────────────── */

/** What a label write needs: the item, its repo (labels live per repo), and its labels before. */
export type LabelTarget = { issueNodeId: string; repo: string; previous: string[] };

/**
 * An item's labels before we touch them. Issues **and** PRs — both are labelable on GitHub, so
 * Later and Discuss mean the same thing on either.
 */
export async function labelTargetFor(id: string): Promise<LabelTarget | null> {
  const [row] = await db
    .select({ nodeId: issues.nodeId, repo: issues.repo, labels: issues.labels })
    .from(issues)
    .where(eq(issues.nodeId, id))
    .limit(1);
  if (!row || !row.repo) return null;
  let previous: string[] = [];
  try {
    const v = JSON.parse(row.labels);
    if (Array.isArray(v)) previous = v.filter((l): l is string => typeof l === 'string');
  } catch {
    previous = [];
  }
  return { issueNodeId: row.nodeId, repo: row.repo, previous };
}

/**
 * Write the labels to the mirror ahead of GitHub, arming the flip-back guard — or, with `rollback`,
 * put them back and **disarm** it (see `rollbackStateLocally` for why a rollback must).
 */
export async function applyLabelsLocally(
  issueNodeId: string,
  labels: string[],
  opts: { rollback?: boolean } = {},
): Promise<void> {
  await db
    .update(issues)
    .set({
      labels: JSON.stringify(labels),
      localWriteAt: opts.rollback ? null : Math.floor(Date.now() / 1000),
    })
    .where(eq(issues.nodeId, issueNodeId));
}

/* ────────────────────────────────────  failures  ──────────────────────────────────── */

/**
 * Record a write that did not reach GitHub.
 *
 * Called from the deferred confirmation, so by the time this runs the user has usually moved on —
 * which is exactly why it is written down rather than thrown.
 */
export async function recordFailure(
  itemId: string,
  what: WriteWhat,
  attempted: string | null,
  error: unknown,
): Promise<void> {
  await db.insert(writeFailures).values({
    issueNodeId: itemId,
    what,
    attempted,
    error: error instanceof Error ? error.message : String(error),
  });
}

/** A later success on the same field supersedes the earlier complaint about it. */
export async function clearFailuresFor(itemId: string, what: WriteWhat): Promise<void> {
  await db
    .delete(writeFailures)
    .where(and(eq(writeFailures.issueNodeId, itemId), eq(writeFailures.what, what)));
}

export async function clearAllFailures(): Promise<void> {
  await db.delete(writeFailures);
}

/** Most recent first — the strip shows the newest, because that is the one just caused. */
export async function listFailures(limit = 5) {
  return db.select().from(writeFailures).orderBy(desc(writeFailures.at)).limit(limit);
}

/* ─────────────────────────────────────  bulk  ───────────────────────────────────── */

/**
 * Run one GitHub write per entry, **one after another**, each settled on its own (#58).
 *
 * Sequential on purpose: N concurrent mutations against one token is exactly the burst GitHub's
 * secondary rate limit exists to refuse, and a refusal there would fail the whole batch rather than
 * the one item that actually had a problem. A cleanup batch is tens of items, so a few seconds of
 * background time is the whole cost — and nobody is waiting on it.
 *
 * Every entry gets its own try/catch, so one refusal undoes that entry (`onFail`) and the rest still
 * land (`onOk`). Neither callback is allowed to stop the loop: a failure while recording a failure
 * is swallowed rather than skipping every item after it.
 */
export async function writeEach<T>(
  entries: readonly T[],
  write: (entry: T) => Promise<void>,
  onOk: (entry: T) => Promise<void>,
  onFail: (entry: T, err: unknown) => Promise<void>,
): Promise<{ ok: number; failed: number }> {
  let ok = 0;
  let failed = 0;
  for (const entry of entries) {
    try {
      await write(entry);
      ok += 1;
      await onOk(entry).catch(() => {});
    } catch (err) {
      failed += 1;
      await onFail(entry, err).catch(() => {});
    }
  }
  return { ok, failed };
}
