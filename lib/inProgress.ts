import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import { issues, repos as reposTable } from '@/db/schema';
import { capture } from './machine/introspect';
import { deriveInProgress, parseForEachRef, parseWorktreeBranches, type LocalRepo } from './inProgressDerive';
import { isVisible } from './repos/visibility';

/**
 * What is in progress, read from this machine and the mirror (#72) — the I/O half. The rule itself
 * is `deriveInProgress`, pure and tested; this only gathers its inputs.
 *
 * **One snapshot, held for a minute, shared by every render.** A list renders a few hundred rows;
 * running git per row — or even per render — would put dozens of subprocesses in front of every
 * page. The snapshot lives on `globalThis` so dev's hot reload does not stack up copies of it, and a
 * read in flight is shared rather than started twice.
 */

const TTL_MS = 60_000;
/** Repos read at once — enough to hide git's latency, few enough not to fork-bomb a scan. */
const CONCURRENCY = 6;

type Snapshot = { at: number; set: ReadonlySet<string> };
type Holder = { snapshot: Snapshot | null; inflight: Promise<ReadonlySet<string>> | null };

const holder: Holder = ((globalThis as { __oparnaInProgress?: Holder }).__oparnaInProgress ??= {
  snapshot: null,
  inflight: null,
});

/** Every local branch of one checkout, worktrees' included. A git failure reads as "none". */
async function localBranches(path: string): Promise<string[]> {
  const [refs, worktrees] = await Promise.all([
    capture('git', ['-C', path, 'for-each-ref', '--format=%(refname:short)', 'refs/heads']),
    capture('git', ['-C', path, 'worktree', 'list', '--porcelain']),
  ]);
  return [...new Set([...parseForEachRef(refs.stdout), ...parseWorktreeBranches(worktrees.stdout)])];
}

/** Run `fn` over `items`, at most `limit` at a time, keeping order. */
async function mapLimited<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function read(): Promise<ReadonlySet<string>> {
  const now = Math.floor(Date.now() / 1000);
  const visible = (await db.select().from(reposTable)).filter((r) => isVisible(r, now));

  const local: LocalRepo[] = await mapLimited(visible, CONCURRENCY, async (r) => ({
    repo: r.repo,
    branches: await localBranches(r.path),
  }));

  const prs =
    visible.length === 0
      ? []
      : await db
          .select({
            repo: issues.repo,
            number: issues.number,
            headRefName: issues.headRefName,
            closingRefs: issues.closingRefs,
          })
          .from(issues)
          .where(
            and(
              eq(issues.kind, 'PullRequest'),
              eq(issues.state, 'OPEN'),
              inArray(
                issues.repo,
                visible.map((r) => r.repo),
              ),
            ),
          );

  return deriveInProgress({
    local,
    openPrs: prs.map((p) => ({
      repo: p.repo ?? '',
      number: p.number,
      headRefName: p.headRefName,
      closingRefs: parseRefs(p.closingRefs),
    })),
  });
}

function parseRefs(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The `owner/name#n` of every item in progress. Never throws: a snapshot that cannot be read is an
 * empty one, and the list still renders — just without the marker.
 */
export async function inProgressSet(): Promise<ReadonlySet<string>> {
  const snap = holder.snapshot;
  if (snap && Date.now() - snap.at < TTL_MS) return snap.set;
  if (holder.inflight) return holder.inflight;

  holder.inflight = read()
    .then((set) => {
      holder.snapshot = { at: Date.now(), set };
      return set;
    })
    .catch(() => snap?.set ?? new Set<string>())
    .finally(() => {
      holder.inflight = null;
    });
  return holder.inflight;
}
