import 'server-only';

import { max } from 'drizzle-orm';

import { db } from '@/db';
import { issues, repoColours, repos as reposTable } from '@/db/schema';
import { hueFor, type RepoHue } from './design';
import { createIssue, repositoryId } from './github/mutations';
import { isVisible } from './repos/visibility';

/**
 * Capture — filing a new issue without leaving the list.
 *
 * This is `/issue-stub` in a sheet, not `/issue-create`: no analysis loop, no drafted acceptance
 * criteria, no labels or templates. Since #71 it is one write: pick a repo, and the issue is
 * created there. No board, no status, no priority.
 */

export type CaptureTarget = {
  /** `owner/name` — what the client hands back, re-resolved here against the visible repos. */
  key: string;
  repo: string;
  /** Short name, for the picker row. */
  name: string;
  hue: RepoHue;
};

/** A target with the activity stamp it is ordered by. */
type Ranked = CaptureTarget & { activity: number };

/**
 * Every visible repo, most recently active first — a local commit or an issue/PR update, whichever
 * is newer. The repo you are working in is then at the top without capture guessing a default.
 */
export async function captureTargets(now = Math.floor(Date.now() / 1000)): Promise<CaptureTarget[]> {
  const [repoRows, colours, latest] = await Promise.all([
    db.select().from(reposTable),
    db.select().from(repoColours),
    db
      .select({ repo: issues.repo, at: max(issues.updatedAt) })
      .from(issues)
      .groupBy(issues.repo),
  ]);

  const storedHue = new Map(colours.map((c) => [c.repo, c.hue]));
  const latestAt = new Map(latest.map((l) => [l.repo, l.at ?? 0]));

  return repoRows
    .filter((r) => isVisible(r, now))
    .map(
      (r): Ranked => ({
        key: r.repo,
        repo: r.repo,
        name: r.repo.includes('/') ? r.repo.split('/')[1] : r.repo,
        hue: hueFor(r.repo, storedHue.get(r.repo)),
        activity: Math.max(r.lastCommitAt ?? 0, latestAt.get(r.repo) ?? 0),
      }),
    )
    .sort((a, b) => b.activity - a.activity || a.repo.localeCompare(b.repo))
    .map((t) => ({ key: t.key, repo: t.repo, name: t.name, hue: t.hue }));
}

/**
 * The target a client-supplied key names, or null.
 *
 * The key is never trusted: it must name one of the targets offered, so a stale, hidden or
 * fabricated repo resolves to nothing and the write cannot start.
 */
export function resolveCaptureTarget(
  key: unknown,
  targets: readonly CaptureTarget[],
): CaptureTarget | null {
  if (typeof key !== 'string' || key === '') return null;
  return targets.find((t) => t.key === key) ?? null;
}

/** What happened. One write now, so one outcome — but still said, never thrown. */
export type CaptureResult = {
  issue: { ok: true; number: number; url: string } | { ok: false; error: string };
};

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Create the issue in the repo, then put it in the mirror so it appears in the list the sheet closes
 * back to rather than waiting for the next poll — keyed by its node id, like every row (#71).
 */
export async function captureIssue(input: {
  target: CaptureTarget;
  title: string;
  body: string;
}): Promise<CaptureResult> {
  const { target, title, body } = input;

  // Taken before the request: GitHub's `createdAt`/`updatedAt` for this issue can only be later, so
  // the guard below never outlives the write it protects (`upsertRepoItem` skips older copies).
  const sent = Math.floor(Date.now() / 1000);
  let created: { nodeId: string; number: number; url: string };
  try {
    created = await createIssue(await repositoryId(target.repo), title, body || undefined);
  } catch (err) {
    return { issue: { ok: false, error: message(err) } };
  }

  await db
    .insert(issues)
    .values({
      nodeId: created.nodeId,
      kind: 'Issue',
      repo: target.repo,
      number: created.number,
      title,
      state: 'OPEN',
      url: created.url,
      updatedAt: sent,
      // Arms the flip-back guard, so a poll already in flight cannot drop the row it never saw.
      localWriteAt: sent,
    })
    .onConflictDoNothing();

  return { issue: { ok: true, number: created.number, url: created.url } };
}
