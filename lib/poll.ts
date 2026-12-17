import 'server-only';

import { eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import { repoPollState, type RepoPollState } from '@/db/schema';
import { BATCH_SIZE, type RepoWindow } from './github/repoItems';
import { pollRepos, pollableRepos, windowFor, type RepoSyncResult } from './mirror';

/**
 * The poll scheduler.
 *
 * Three modes, because one interval is the wrong shape for this problem:
 *
 *  - **On view** — a page load refreshes the repos it shows. This is what makes "as of 20s ago"
 *    true *when you are looking*, which is the only time freshness matters.
 *  - **Background sweep** — each repo backs off according to how often it actually changes, and
 *    everything backs off hard when nobody has looked for a while. Polling a cockpit nobody has
 *    open is the waste worth cutting.
 *  - **Full pass** — a repo's first poll, then daily. Not an optimisation: an incremental read only
 *    returns items that changed, so only a full pass can notice a deletion or age a row out.
 *
 * **The unit is a repo, polled in batches** (#70): whatever is due is grouped up to `BATCH_SIZE`
 * repos per GraphQL request, each repo with its own window. Budget context: 5,000 points/hour.
 */

const MINUTE = 60;
const HOUR = 3600;

/** Repo backoff: how recently it changed → how often to look. */
const CADENCE: { changedWithin: number; interval: number }[] = [
  { changedWithin: 30 * MINUTE, interval: 2 * MINUTE },
  { changedWithin: 6 * HOUR, interval: 10 * MINUTE },
  { changedWithin: 24 * HOUR, interval: 30 * MINUTE },
];

/** Everything quieter than the table above, and everything at all when idle. */
const SLOWEST = 2 * HOUR;

/** No page load for this long and the app is considered unwatched. */
const IDLE_AFTER = 10 * MINUTE;

/** A repo gets a full pass at least this often, so removals and aged-out rows cannot linger. */
const FULL_EVERY = 24 * HOUR;

/** Floor between attempts at a failing repo, so a broken one cannot spin. */
const FIRST_SYNC_RETRY = 5 * MINUTE;

/**
 * What one content batch of ten is expected to cost, at most. **An assertion, not a budget** —
 * nothing is refused when it trips; `rateLimit.cost` is not a documented contract, so a surprise
 * should be a log line rather than a rate limit nobody saw coming.
 *
 * Measured 2026-12-15 over the 42 discovered repos: a full batch of ten costs 76–89 (the open sets
 * are `first: 100` with nested assignees and labels), an incremental content batch 25, and the
 * change probe ~2 for all of them. A daily full pass of everything is ~340 points.
 */
const EXPECTED_MAX_COST_PER_BATCH = 100;

/** Last time a page was rendered. Process-local on purpose — it is a hint, not state worth keeping. */
let lastViewerActivity = 0;

/** Called from rendering paths so the sweep knows whether anyone is watching. */
export function noteViewerActivity(): void {
  lastViewerActivity = Math.floor(Date.now() / 1000);
}

export function isIdle(now = Math.floor(Date.now() / 1000)): boolean {
  return now - lastViewerActivity > IDLE_AFTER;
}

/** Exported for testing — the backoff table is the whole policy, so it is worth asserting. */
export function intervalFor(lastChangeAt: number | null, now: number, idle: boolean): number {
  if (idle) return SLOWEST;
  if (lastChangeAt === null) return CADENCE[CADENCE.length - 1].interval;

  const quietFor = now - lastChangeAt;
  for (const tier of CADENCE) {
    if (quietFor <= tier.changedWithin) return tier.interval;
  }
  return SLOWEST;
}

export type DueRepo = RepoWindow;

/**
 * Which repos want looking at right now, and over what window.
 *
 * Every repo the human has not hidden is polled — auto-hidden ones included, because their open
 * count is what can make them visible again.
 */
export async function dueRepos(now = Math.floor(Date.now() / 1000)): Promise<DueRepo[]> {
  const names = await pollableRepos();
  const states = await db.select().from(repoPollState);
  const stateOf = new Map(states.map((s) => [s.repo, s]));
  const idle = isIdle(now);

  const due: DueRepo[] = [];
  for (const repo of names) {
    const state = stateOf.get(repo);
    const window = dueWindow(repo, state, now, idle);
    if (window) due.push(window);
  }
  return due;
}

/** One repo's due decision — pure, so the policy is asserted rather than eyeballed. */
export function dueWindow(
  repo: string,
  state: RepoPollState | undefined,
  now: number,
  idle: boolean,
): DueRepo | null {
  // A repo that is CURRENTLY FAILING gets a floor between attempts, whether or not it ever
  // succeeded. Keyed on `lastError` rather than on never-having-succeeded, because "is it broken
  // right now" is the question: the board poller once retried three dead boards every 60 seconds
  // for a month (138,512 failed polls) because they had succeeded once. A repo that recovers clears
  // its error on the next successful pass and returns to its normal cadence immediately.
  if (state?.lastError && state.lastAttemptAt && now - state.lastAttemptAt < FIRST_SYNC_RETRY) {
    return null;
  }

  // Never synced, or overdue a full pass — only a full pass can prune.
  if (!state?.lastSuccessAt || !state.lastFullAt) {
    if (state?.lastAttemptAt && now - state.lastAttemptAt < FIRST_SYNC_RETRY) return null;
    return windowFor(repo, state, true, now);
  }
  if (now - state.lastFullAt >= FULL_EVERY) return windowFor(repo, state, true, now);

  const interval = intervalFor(state.lastChangeAt, now, idle);
  if (now - (state.lastAttemptAt ?? 0) >= interval) return windowFor(repo, state, false, now);
  return null;
}

/** Split into request-sized batches. */
export function batches<T>(items: T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Repos currently being polled.
 *
 * `refreshForView` (every page load) and the background sweep decide independently what is due, so
 * without this they can poll the same repo at the same moment and interleave their writes. In-process
 * is sufficient: there is exactly one process by design.
 */
const inFlight = new Set<string>();

export type PassResult = {
  results: RepoSyncResult[];
  cost: number;
  requests: number;
  remaining: number | null;
};

/** Poll the given windows, skipping any repo already in flight. Never throws. */
async function run(windows: DueRepo[]): Promise<PassResult> {
  const mine = windows.filter((w) => !inFlight.has(w.repo));
  for (const w of mine) inFlight.add(w.repo);

  try {
    const pass = await pollRepos(mine);
    const budget = batches(mine).length * EXPECTED_MAX_COST_PER_BATCH;
    if (pass.cost > budget) {
      console.warn(
        `[poll] ${mine.length} repo(s) cost ${pass.cost} points over ${pass.requests} request(s) ` +
          `(expected <= ${budget})`,
      );
    }
    for (const res of pass.results) {
      if (res.error) console.error(`[poll] ${res.repo} failed: ${res.error}`);
    }
    return pass;
  } finally {
    for (const w of mine) inFlight.delete(w.repo);
  }
}

/** Run whatever is due. Returns what it did, so the caller can log cost. */
export async function runDuePolls(): Promise<PassResult> {
  return run(await dueRepos());
}

/**
 * How long a page load waits before re-polling a repo it just polled.
 *
 * This debounce exists for RELOADS. Opening the list twice in a few seconds is not a change, and
 * re-polling every repo on every render would spend rate budget to learn nothing.
 *
 * It deliberately does NOT apply to a person who asked. `reconcileAll` — what the header's refresh
 * control and the failure band's retry both run — never consults this, because debouncing someone
 * who just tapped *refresh* tells them the app ignored them. That asymmetry is the whole point:
 * cheap when nobody asked, correct when somebody did.
 */
export const VIEW_REFRESH_DEBOUNCE_SECONDS = 20;

/** Whether a page load should leave this repo alone because it was polled moments ago. */
export function skipsAsRecentlyPolled(
  lastAttemptAt: number | null | undefined,
  now: number,
): boolean {
  if (!lastAttemptAt) return false;
  return now - lastAttemptAt < VIEW_REFRESH_DEBOUNCE_SECONDS;
}

/**
 * Refresh now, because someone is looking — at the given repos, or every polled one.
 *
 * A repo overdue a full pass gets one; otherwise this is an incremental read since its last
 * success, which on a repo is cheap and exact (a DateTime `since`, not the board era's date).
 *
 * Still best-effort: the page renders from the mirror either way, so a slow or failing refresh must
 * never hold up or blank the screen. Callers invoke it inside `after()`, which is what makes that
 * true.
 */
export async function refreshForView(repoNames?: string[]): Promise<void> {
  noteViewerActivity();
  const now = Math.floor(Date.now() / 1000);

  const all = await pollableRepos();
  const wanted = repoNames ? all.filter((r) => repoNames.includes(r)) : all;
  const states = await db.select().from(repoPollState);
  const stateOf = new Map(states.map((s) => [s.repo, s]));

  const windows: DueRepo[] = [];
  for (const repo of wanted) {
    const state = stateOf.get(repo);
    // Don't re-poll something looked at seconds ago — a page refresh is not a change. An explicit
    // refresh does not come through here, so it is never subject to this.
    if (skipsAsRecentlyPolled(state?.lastAttemptAt, now)) continue;
    // The failing floor applies here too: opening the app must not hammer a dead repo.
    if (state?.lastError && state.lastAttemptAt && now - state.lastAttemptAt < FIRST_SYNC_RETRY) {
      continue;
    }
    const full = !state?.lastFullAt || now - state.lastFullAt >= FULL_EVERY;
    windows.push(windowFor(repo, state, full, now));
  }

  await run(windows);
  await catchUpAvatars();
}

/**
 * Fetch any avatar bytes the mirror is missing.
 *
 * **Called from `refreshForView` and nowhere else**, which means always inside `after()`, which
 * means nobody is ever waiting on it. It is deliberately not called from `reconcileAll`: that is
 * awaited by the refresh action behind the header button, so a hung picture host would hold the
 * spinner open indefinitely — the "no UI path waits on GitHub" rule failing in a new costume, and
 * the same mistake as awaiting a refresh before render. Pictures catch up on the next page load,
 * which is what a mirror is for.
 *
 * Cheap when there is nothing to do: one query that returns empty once everyone assigned is
 * mirrored, which is the normal case after the first pass.
 */
async function catchUpAvatars(): Promise<void> {
  try {
    const { mirrorAvatars } = await import('./avatars');
    const stored = await mirrorAvatars();
    if (stored > 0) console.log(`[avatars] mirrored ${stored}`);
  } catch (err) {
    // A picture is the least important thing a poll fetches. It must never cost the poll.
    console.error('[avatars] pass failed:', err instanceof Error ? err.message : err);
  }
}

/* ────────────────────────────────  the background loop  ──────────────────────────────── */

const TICK = 60 * 1000;

declare global {
  var __oparnaPoller: NodeJS.Timeout | undefined;
}

/**
 * Start the sweep. Idempotent, and guarded on globalThis because Next re-evaluates modules on HMR
 * and a second timer would double every poll.
 */
export function startPoller(): void {
  if (globalThis.__oparnaPoller) return;

  globalThis.__oparnaPoller = setInterval(() => {
    void runDuePolls().then((pass) => {
      if (pass.results.length === 0) return;
      const changed = pass.results.filter((r) => r.changed).length;
      const failed = pass.results.filter((r) => r.error).length;
      console.log(
        `[poll] ${pass.results.length} repo(s) in ${pass.requests} request(s), ${changed} changed` +
          (failed ? `, ${failed} failed` : '') +
          `, ${pass.cost} points` +
          (isIdle() ? ' (idle cadence)' : ''),
      );
    });
  }, TICK);

  // Node keeps the process alive for a timer; this one should not be the reason it stays up.
  globalThis.__oparnaPoller.unref?.();
}

export function stopPoller(): void {
  if (!globalThis.__oparnaPoller) return;
  clearInterval(globalThis.__oparnaPoller);
  globalThis.__oparnaPoller = undefined;
}

/**
 * Force a full pass on every polled repo — the "something looks wrong" button. No debounce: a
 * person who tapped refresh has chosen correctness over cost.
 */
export async function reconcileAll(): Promise<PassResult> {
  const now = Math.floor(Date.now() / 1000);
  const names = await pollableRepos();
  const states = await db.select().from(repoPollState).where(inArray(repoPollState.repo, names));
  const stateOf = new Map(states.map((s) => [s.repo, s]));
  return run(names.map((repo) => windowFor(repo, stateOf.get(repo), true, now)));
}

/** Clear a repo's recorded failure so the UI's Retry can re-arm it. */
export async function clearPollError(repo: string): Promise<void> {
  await db.update(repoPollState).set({ lastError: null }).where(eq(repoPollState.repo, repo));
}

/**
 * A full pass on one repo, now — for a repo that was just cloned (#77), so its issues and PRs are
 * in the lists before the person who added it gets there. Shares the in-flight guard, so it can't
 * race the sweep on the same repo.
 */
export async function pollRepoNow(repo: string): Promise<PassResult> {
  return run([windowFor(repo, undefined, true, Math.floor(Date.now() / 1000))]);
}
