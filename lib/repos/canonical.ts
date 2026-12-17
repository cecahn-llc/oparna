import 'server-only';

import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { issues, remoteStarts, repoColours, repoPollState, repos } from '@/db/schema';

/**
 * One name per repo, and it is GitHub's (#79 review).
 *
 * Discovery reads a repo's name off its `origin` remote, but the mirror's rows carry GitHub's
 * `nameWithOwner` — and the two drift: a remote typed in another case, or still pointing at a repo's
 * name from before it was renamed or transferred (GitHub redirects the old name, so it keeps
 * working). Every list joins `issues.repo` to `repos.repo` exactly, so a mismatch hides the repo's
 * items, breaks its prune and its In progress refs.
 *
 * So the poll, which is told the canonical name with every answer, **re-keys** the repo to it
 * (`rekeyRepo`) and records GitHub's numeric id for it. Discovery then places every checkout it
 * finds by that id (`planRecord`): a name no row answers to is looked up on GitHub, and only an id
 * says whether it is the same repo under another name or a different repo at the same path.
 */

/** Who a name is on GitHub: its stable numeric id and its current `owner/name`. */
export type Identity = { id: number; canonical: string };

/**
 * GitHub's answers, keyed by lower-cased `owner/name`: an `Identity`, `null` when no such repo is
 * visible, or absent when GitHub couldn't be asked. Absent means "don't know".
 */
export type Identities = Map<string, Identity | null>;

export type ExistingRow = {
  repo: string;
  path: string;
  remote?: string | null;
  githubId?: number | null;
};

export type FoundCheckout = { repo: string; path: string; lastCommitAt: number | null };

export type RecordPlan<C extends FoundCheckout> = {
  /** One per key: what to upsert. `remote` is the origin's own spelling. */
  upserts: (C & { remote: string; githubId: number | null })[];
  /** Existing rows whose id was just learned. */
  ids: { repo: string; githubId: number }[];
  /** Rows whose checkout now holds a different repo — dropped on a full scan. */
  displaced: string[];
};

const lc = (s: string) => s.toLowerCase();

/**
 * The names discovery has to ask GitHub about: a found origin no row is keyed by, and — so the answer can be compared — the row at that checkout's path when
 * its own id isn't known yet. Pure.
 */
export function namesToLookUp(
  found: readonly { repo: string; path: string }[],
  existing: readonly ExistingRow[],
): string[] {
  const out = new Set<string>();
  for (const c of found) {
    if (placedByName(c.repo, existing)) continue;
    out.add(lc(c.repo));
    const atPath = existing.find((e) => e.path === c.path);
    if (atPath && atPath.githubId == null) out.add(lc(atPath.repo));
  }
  return [...out];
}

/**
 * The row a name already belongs to: its key, in any case. Only the key — a row's recorded `remote`
 * is an old spelling, and a different repo can take that name later (rename `me/foo` to `me/bar`,
 * then create a new `me/foo`). A checkout matching only by `remote` is looked up, and GitHub's id
 * decides.
 */
function placedByName(name: string, existing: readonly ExistingRow[]): ExistingRow | undefined {
  const n = lc(name);
  return existing.find((e) => lc(e.repo) === n);
}

/**
 * Which row a found checkout is, decided by GitHub's id rather than by guessing from names. Pure.
 *
 *  1. A row whose key is the origin's name, in any case — that row.
 *  2. Otherwise GitHub's answer for the name:
 *     - an id some row has → that row. A rename (origin updated or not), a transfer, or a second
 *       clone still under an old name all land here, on the one row the repo already has;
 *     - an id no row has → a new row under GitHub's current name. If another row claimed this path,
 *       its checkout now holds a different repo (a fork, a different clone) and that row is displaced;
 *     - no such repo → a new row under the origin's spelling; the poll will report it unreadable;
 *     - no answer → **defer**: leave whatever row has this path alone until GitHub can be asked.
 */
export function planRecord<C extends FoundCheckout>(
  found: readonly C[],
  existing: readonly ExistingRow[],
  ids: Identities,
): RecordPlan<C> {
  // Fill in ids GitHub just told us for rows that lacked them, so step 2 can compare.
  const learned: { repo: string; githubId: number }[] = [];
  const rows = existing.map((e) => {
    if (e.githubId != null) return e;
    const id = ids.get(lc(e.repo));
    if (!id) return e;
    learned.push({ repo: e.repo, githubId: id.id });
    return { ...e, githubId: id.id };
  });

  const byKey = new Map<string, C & { remote: string; githubId: number | null }>();
  const decided = new Map<string, string>(); // path → key, for checkouts placed definitively

  for (const c of found) {
    let key: string;
    let githubId: number | null = null;
    const named = placedByName(c.repo, rows);
    if (named) {
      key = named.repo;
      githubId = named.githubId ?? null;
    } else {
      const answer = ids.get(lc(c.repo));
      if (answer === undefined) {
        // Don't know. A row at this path stays as it is; a path nobody claims is new either way.
        if (rows.some((e) => e.path === c.path)) continue;
        key = c.repo;
      } else if (answer === null) {
        key = c.repo;
      } else {
        const same =
          rows.find((e) => e.githubId === answer.id) ??
          rows.find((e) => lc(e.repo) === lc(answer.canonical));
        key = same ? same.repo : answer.canonical;
        githubId = answer.id;
      }
    }
    decided.set(c.path, key);

    // Two clones of one repo: one row, kept at the path it already has.
    const prior = byKey.get(key);
    const rowPath = rows.find((e) => e.repo === key)?.path;
    if (prior && (prior.path === rowPath || c.path !== rowPath)) continue;
    byKey.set(key, { ...c, repo: key, remote: c.repo, githubId });
  }

  const kept = new Set(byKey.keys());
  const displaced = rows
    .filter((e) => decided.has(e.path) && decided.get(e.path) !== e.repo && !kept.has(e.repo))
    .map((e) => e.repo);

  return { upserts: [...byKey.values()], ids: learned, displaced };
}

/**
 * Move every row keyed on `from` to `to`. A no-op when they are equal or `from` has no row.
 *
 * When `to` already has a row (two clones of one repo, found under both names), `to` is kept and
 * `from` folded into it: a human visibility choice on `from` carries over only if `to` has none.
 */
export async function rekeyRepo(from: string, to: string): Promise<void> {
  if (from === to) return;
  const moved = db.transaction((tx) => {
    const [old] = tx.select().from(repos).where(eq(repos.repo, from)).all();
    if (!old) return false;
    const [have] = tx.select().from(repos).where(eq(repos.repo, to)).all();

    if (have) {
      if (have.visibility === 'auto' && old.visibility !== 'auto') {
        tx.update(repos).set({ visibility: old.visibility }).where(eq(repos.repo, to)).run();
      }
      tx.delete(repos).where(eq(repos.repo, from)).run();
    } else {
      tx.update(repos).set({ repo: to }).where(eq(repos.repo, from)).run();
    }

    // Poll state and colour are one row per repo: the canonical one wins if it exists.
    for (const table of [repoPollState, repoColours] as const) {
      const [exists] = tx.select({ repo: table.repo }).from(table).where(eq(table.repo, to)).all();
      if (exists) tx.delete(table).where(eq(table.repo, from)).run();
      else tx.update(table).set({ repo: to }).where(eq(table.repo, from)).run();
    }
    tx.update(remoteStarts).set({ repo: to }).where(eq(remoteStarts.repo, from)).run();
    // And every mirrored item: the lists match `issues.repo` exactly, and an incremental pass only
    // rewrites what changed, so items left under the old name would vanish until a full pass.
    tx.update(issues).set({ repo: to }).where(eq(issues.repo, from)).run();
    return true;
  });
  if (moved) console.log(`[repos] re-keyed ${from} → ${to} (GitHub's name for it)`);
}
