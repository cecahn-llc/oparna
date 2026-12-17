import { beforeEach, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { intervalFor, dueRepos, dueWindow, batches } = await import('./poll');

beforeEach(() => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
});

const MINUTE = 60;
const HOUR = 3600;
const NOW = 1_800_000_000;

/**
 * The backoff table IS the polling policy, so it is asserted rather than eyeballed. The property
 * that matters is monotonicity: a board that has been quiet longer must never be polled *more*
 * often than one that just changed.
 */
describe('intervalFor', () => {
  it('polls a board that just changed at the fastest cadence', () => {
    expect(intervalFor(NOW - MINUTE, NOW, false)).toBe(2 * MINUTE);
  });

  it('backs off as a board goes quiet', () => {
    expect(intervalFor(NOW - 2 * HOUR, NOW, false)).toBe(10 * MINUTE);
    expect(intervalFor(NOW - 12 * HOUR, NOW, false)).toBe(30 * MINUTE);
    expect(intervalFor(NOW - 3 * 24 * HOUR, NOW, false)).toBe(2 * HOUR);
  });

  it('never speeds up as a board goes quieter', () => {
    const quietFor = [0, MINUTE, 29 * MINUTE, 31 * MINUTE, 5 * HOUR, 7 * HOUR, 23 * HOUR, 25 * HOUR];
    const intervals = quietFor.map((q) => intervalFor(NOW - q, NOW, false));
    for (let i = 1; i < intervals.length; i += 1) {
      expect(intervals[i]).toBeGreaterThanOrEqual(intervals[i - 1]);
    }
  });

  it('drops everything to the slowest cadence when nobody is watching', () => {
    // Even a board that changed seconds ago: if no one has the app open, freshness buys nothing.
    expect(intervalFor(NOW - 10, NOW, true)).toBe(2 * HOUR);
  });

  it('treats a board that has never reported a change as quiet, not urgent', () => {
    expect(intervalFor(null, NOW, false)).toBe(30 * MINUTE);
  });
});

/**
 * The regression this file exists for second: a repo that is erroring RIGHT NOW must not be
 * re-attempted on every tick, however long ago its last full pass was.
 */
describe('dueWindow', () => {
  const FIRST_SYNC_RETRY = 5 * MINUTE;
  const state = (s: Partial<{
    lastSuccessAt: number | null;
    lastFullAt: number | null;
    lastAttemptAt: number | null;
    lastChangeAt: number | null;
    lastError: string | null;
  }>) => ({
    repo: 'cecahn-llc/oparna',
    lastSuccessAt: null,
    lastFullAt: null,
    lastAttemptAt: null,
    lastChangeAt: null,
    lastError: null,
    lastCost: null,
    ...s,
  });

  it('gives a never-polled repo a full pass over the 30-day window', () => {
    const w = dueWindow('cecahn-llc/oparna', undefined, NOW, false);
    expect(w).toEqual({ repo: 'cecahn-llc/oparna', since: NOW - 30 * 24 * HOUR, full: true });
  });

  it('does not re-attempt a repo that failed seconds ago, even if its full pass is a month overdue', () => {
    const s = state({
      lastSuccessAt: NOW - 30 * 24 * HOUR,
      lastFullAt: NOW - 30 * 24 * HOUR,
      lastAttemptAt: NOW - 10,
      lastError: 'NOT_FOUND',
    });
    expect(dueWindow(s.repo, s, NOW, false)).toBeNull();
  });

  it('re-attempts it once the floor has passed', () => {
    const s = state({
      lastSuccessAt: NOW - 30 * 24 * HOUR,
      lastFullAt: NOW - 30 * 24 * HOUR,
      lastAttemptAt: NOW - FIRST_SYNC_RETRY - 1,
      lastError: 'NOT_FOUND',
    });
    expect(dueWindow(s.repo, s, NOW, false)?.full).toBe(true);
  });

  it('gives a healthy repo a full pass once a day', () => {
    const s = state({ lastSuccessAt: NOW - 60, lastFullAt: NOW - 25 * HOUR, lastAttemptAt: NOW - 60 });
    expect(dueWindow(s.repo, s, NOW, false)?.full).toBe(true);
  });

  it('reads incrementally from two minutes before the last success — a DateTime, not a date', () => {
    const s = state({
      lastSuccessAt: NOW - 5 * MINUTE,
      lastFullAt: NOW - HOUR,
      lastAttemptAt: NOW - 5 * MINUTE,
      lastChangeAt: NOW - MINUTE,
    });
    expect(dueWindow(s.repo, s, NOW, false)).toEqual({
      repo: s.repo,
      since: NOW - 5 * MINUTE - 120,
      full: false,
    });
  });

  it('leaves a repo alone inside its backoff interval', () => {
    const s = state({
      lastSuccessAt: NOW - 30,
      lastFullAt: NOW - HOUR,
      lastAttemptAt: NOW - 30,
      lastChangeAt: NOW - MINUTE,
    });
    expect(dueWindow(s.repo, s, NOW, false)).toBeNull();
  });
});

describe('dueRepos', () => {
  beforeEach(async () => {
    await db.delete(schema.repoPollState);
    await db.delete(schema.repos);
  });

  it('polls auto-hidden repos but never hand-hidden ones', async () => {
    await db.insert(schema.repos).values([
      { repo: 'a/shown', path: '/a', visibility: 'shown' },
      { repo: 'a/auto', path: '/b', visibility: 'auto', lastCommitAt: 0 },
      { repo: 'a/hidden', path: '/c', visibility: 'hidden' },
    ]);
    const due = await dueRepos(NOW);
    expect(due.map((d) => d.repo).sort()).toEqual(['a/auto', 'a/shown']);
  });
});

describe('batches', () => {
  it('splits into groups of ten', () => {
    const sizes = batches(Array.from({ length: 23 }, (_, i) => i)).map((b) => b.length);
    expect(sizes).toEqual([10, 10, 3]);
  });
});
