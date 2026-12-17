import 'server-only';

import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { repos, type RepoRow } from '@/db/schema';
import { isVisible, type Visibility } from './visibility';

/**
 * Reads and the one human write over `repos`. Discovery's writes live in `discover.ts`.
 */

export type RepoListing = RepoRow & { visible: boolean };

/**
 * Every discovered repo, visible ones first, each half most recently touched first.
 *
 * Visibility is computed here, at read time, rather than stored: the rule depends on `now`, so a
 * stored answer would go stale at the 60-day edge with nothing to re-derive it.
 */
export async function listRepos(now = Math.floor(Date.now() / 1000)): Promise<RepoListing[]> {
  const rows = await db.select().from(repos);
  return rows
    .map((r) => ({ ...r, visible: isVisible(r, now) }))
    .sort(
      (a, b) =>
        Number(b.visible) - Number(a.visible) ||
        (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0) ||
        a.repo.localeCompare(b.repo),
    );
}

/** The Hide / Show / Auto toggle. Only touches a row discovery already made. */
export async function setRepoVisibility(repo: string, visibility: Visibility): Promise<void> {
  await db.update(repos).set({ visibility }).where(eq(repos.repo, repo));
}
