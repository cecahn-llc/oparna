import 'server-only';

import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { repoPollState, repos } from '@/db/schema';
import { capture } from '@/lib/machine/introspect';
import { MAX_CHECKOUT_DEPTH } from './addInput';
import { namesToLookUp, planRecord, type Identities } from './canonical';
import { lookupIdentities } from './identity';
import { parseGitHubRemote } from './remote';

/**
 * Repo discovery: which GitHub repos have a checkout on this machine.
 *
 * **The checkouts ARE the configuration.** oparna used to read GitHub Projects boards someone had to
 * connect by hand; now a repo is tracked because you cloned it. A scan walks the scan roots, folds
 * every worktree into its main checkout, reads the `origin` remote for the repo's real name and the
 * newest local branch commit for how recently it was touched, and upserts one `repos` row per `owner/name`.
 *
 * **Never throws.** Every subprocess goes through `capture` (4s timeout, failures come back as
 * values), an unreadable directory is skipped, and the boot hook and the Rescan button both get a
 * summary rather than an exception.
 */

/** How deep below a scan root a checkout may sit: `~/code/<org>/<repo>` is 2, with one to spare. */
const MAX_DEPTH = MAX_CHECKOUT_DEPTH;

/** How many checkouts are asked about at once. Each costs three `git` calls. */
const CONCURRENCY = 8;

/**
 * `SCAN_ROOTS`, colon-separated like `PATH`, with `~` expanded. Defaults to `~/code`.
 *
 * Read per scan rather than at import so a changed `.env` takes effect on the next restart without
 * anything caching the old value in between.
 */
export function scanRoots(env = process.env.SCAN_ROOTS): string[] {
  const raw = env?.trim() ? env : '~/code';
  return raw
    .split(':')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => resolve(r === '~' ? homedir() : r.startsWith('~/') ? join(homedir(), r.slice(2)) : r));
}

/**
 * Folders a walk never descends into.
 *
 * `node_modules` is the obvious cost; dot-folders hide caches and tool state; and `*-worktrees` is
 * the conventional sibling folder of worktrees — every one of which folds back into a checkout the
 * walk already reaches, so walking them is pure `git` calls for nothing.
 */
function skipped(name: string): boolean {
  return name === 'node_modules' || name.startsWith('.') || name.endsWith('-worktrees');
}

/**
 * Every directory under `root` (to `MAX_DEPTH`) holding a `.git` — a directory for a checkout, a
 * file for a worktree or submodule. A checkout is not descended into: a repo nested inside another
 * repo is vanishingly rare under `~/code`, and stopping is what keeps a scan to a few hundred stats.
 * Symlinked folders are not followed, so a link back up the tree cannot loop the walk.
 */
async function findCheckouts(root: string): Promise<string[]> {
  const found: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.name === '.git')) {
      found.push(dir);
      return;
    }
    if (depth >= MAX_DEPTH) return;
    await Promise.all(
      entries
        .filter((e) => e.isDirectory() && !skipped(e.name))
        .map((e) => walk(join(dir, e.name), depth + 1)),
    );
  }

  await walk(root, 0);
  return found;
}

export type Checkout = {
  repo: string;
  /** The main checkout, even when the walk found a worktree. */
  path: string;
  lastCommitAt: number | null;
};

/**
 * What git says about one directory, or null when it is not a GitHub checkout.
 *
 * `--git-common-dir` is what folds worktrees: every worktree of a repo shares the main checkout's
 * `.git`, so its parent is the main checkout whichever worktree was found. A common dir that is not
 * named `.git` (a bare repo, a submodule's `.git/modules/x`) has no such parent, so the directory
 * itself stands.
 */
async function inspect(dir: string): Promise<Checkout | null> {
  const common = await capture('git', [
    '-C',
    dir,
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  if (common.error || !common.stdout.trim()) return null;
  const commonDir = common.stdout.trim();
  const path = basename(commonDir) === '.git' ? dirname(commonDir) : dir;

  const [remote, log] = await Promise.all([
    capture('git', ['-C', path, 'remote', 'get-url', 'origin']),
    // `--branches`, not HEAD: the main checkout usually sits on `main` while the work happens on
    // worktree branches, so HEAD alone dated a busy repo to July while it was in daily use in November.
    // Local branches only — remote-tracking refs move on every fetch, which is not your activity.
    capture('git', ['-C', path, 'log', '-1', '--branches', '--format=%ct']),
  ]);

  const repo = remote.error ? null : parseGitHubRemote(remote.stdout);
  if (!repo) return null;

  const ct = Number(log.stdout.trim());
  return {
    repo,
    path,
    lastCommitAt: !log.error && Number.isInteger(ct) && ct > 0 ? ct : null,
  };
}

/** `fn` over `items`, at most `limit` at a time, results in input order. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * One `owner/name` per repo.
 *
 * Worktrees already resolved to the same main checkout, so the only real collision is two separate
 * clones of one repo. The one with the newer commit wins — the clone you are actually working in. Keyed
 * case-insensitively because GitHub is: `Owner/Repo` and `owner/repo` are one repo.
 */
export function dedupe(found: Checkout[]): Checkout[] {
  const byRepo = new Map<string, Checkout>();
  for (const c of found) {
    const key = c.repo.toLowerCase();
    const have = byRepo.get(key);
    if (!have) {
      byRepo.set(key, c);
      continue;
    }
    if (have.path === c.path) continue;
    if ((c.lastCommitAt ?? 0) > (have.lastCommitAt ?? 0)) byRepo.set(key, c);
  }
  return [...byRepo.values()];
}

/** Walk the scan roots and resolve each find to a checkout. No writes. */
export async function discoverCheckouts(): Promise<Checkout[]> {
  const roots = scanRoots();
  const walked = (await Promise.all(roots.map(findCheckouts))).flat();
  const dirs = [...new Set(walked.map((d) => resolve(d)))];
  const results = await pool(dirs, CONCURRENCY, (dir) => inspect(dir));
  return dedupe(results.filter((c): c is Checkout => c !== null));
}

export type ScanSummary = {
  /** Repos found on this scan. */
  found: number;
  /** Of those, how many had no row before. */
  added: number;
  ms: number;
  error: string | null;
};

/**
 * Upsert what the scan found.
 *
 * Path and last commit are re-derived every scan, so they are overwritten; `visibility` and
 * `open_count` belong to the human and the poller and are never touched here. A repo that was not
 * found keeps its row — its `last_seen_at` simply stops moving.
 */
async function record(
  found: Checkout[],
  now: number,
  full = false,
  lookup: (names: string[]) => Promise<Identities> = lookupIdentities,
): Promise<{ keyed: Checkout[]; added: number }> {
  const existing = await db
    .select({ repo: repos.repo, path: repos.path, remote: repos.remote, githubId: repos.githubId })
    .from(repos);
  const before = new Set(existing.map((r) => r.repo));
  // Places each checkout on the row GitHub's id says it is — see `canonical.ts`. GitHub is asked
  // only about names no row answers to, which on most scans is none.
  const need = namesToLookUp(found, existing);
  const plan = planRecord(found, existing, need.length > 0 ? await lookup(need) : new Map());

  for (const c of plan.upserts) {
    const set = {
      path: c.path,
      remote: c.remote,
      lastCommitAt: c.lastCommitAt,
      lastSeenAt: now,
      ...(c.githubId !== null ? { githubId: c.githubId } : {}),
    };
    await db
      .insert(repos)
      .values({ repo: c.repo, ...set })
      .onConflictDoUpdate({ target: repos.repo, set });
  }
  for (const { repo, githubId } of plan.ids) {
    await db.update(repos).set({ githubId }).where(eq(repos.repo, repo));
  }
  // A checkout whose origin now names a different repo: the old row's repo isn't here any more.
  // Only on a full scan — `recordCheckout` sees one path and can't tell a move from a displacement.
  if (full) {
    for (const gone of plan.displaced) {
      await db.delete(repoPollState).where(eq(repoPollState.repo, gone));
      await db.delete(repos).where(eq(repos.repo, gone));
      console.log(`[repos] ${gone}: its checkout now holds a different repo — dropped`);
    }
  }
  const keyed: Checkout[] = plan.upserts.map((u) => ({
    repo: u.repo,
    path: u.path,
    lastCommitAt: u.lastCommitAt,
  }));
  return { keyed, added: keyed.filter((c) => !before.has(c.repo)).length };
}

/**
 * Inspect one checkout and record it — for a clone oparna just made (#77), which should not wait
 * on, or pay for, a scan of every root. Returns what was recorded, or null when `path` is not a
 * GitHub checkout.
 */
export async function recordCheckout(path: string): Promise<Checkout | null> {
  const c = await inspect(resolve(path));
  if (!c) return null;
  // The key it was recorded under — GitHub's name if the poll has already learned it.
  return (await record([c], Math.floor(Date.now() / 1000))).keyed[0];
}

declare global {
  var __oparnaRepoScan: Promise<ScanSummary> | undefined;
}

/**
 * Scan and record. Concurrent calls share one scan.
 *
 * The boot hook, the 10-minute timer and the Rescan button can all land together, and two scans
 * racing to upsert the same rows is wasted `git` calls at best — so a call during a scan gets that
 * scan's answer rather than starting its own.
 */
export function rescanRepos(): Promise<ScanSummary> {
  if (globalThis.__oparnaRepoScan) return globalThis.__oparnaRepoScan;

  const started = Date.now();
  globalThis.__oparnaRepoScan = (async (): Promise<ScanSummary> => {
    try {
      const found = await discoverCheckouts();
      const { added } = await record(found, Math.floor(Date.now() / 1000), true);
      return { found: found.length, added, ms: Date.now() - started, error: null };
    } catch (err) {
      return {
        found: 0,
        added: 0,
        ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      globalThis.__oparnaRepoScan = undefined;
    }
  })();
  return globalThis.__oparnaRepoScan;
}

/** How often the scan repeats while the server is up. */
const RESCAN_MS = 10 * 60 * 1000;

declare global {
  var __oparnaRepoTimer: ReturnType<typeof setInterval> | undefined;
}

/**
 * Rescan every 10 minutes. Independent of the poller on purpose: the poller is rebuilt around repos
 * in #70, and discovery should not be the thing that rewrite has to carry.
 */
export function startRepoRescans(): void {
  if (globalThis.__oparnaRepoTimer) return;
  globalThis.__oparnaRepoTimer = setInterval(() => {
    void rescanRepos().then((s) => {
      if (s.error) console.error(`[repos] rescan failed: ${s.error}`);
      else if (s.added > 0) console.log(`[repos] rescan: ${s.found} repos, ${s.added} new`);
    });
  }, RESCAN_MS);
  globalThis.__oparnaRepoTimer.unref?.();
}
