import { beforeEach, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { captureTargets, resolveCaptureTarget } = await import('@/lib/capture');
const { captureNewIssue } = await import('./actions');

const NOW = 2_000_000_000;

beforeEach(async () => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
  for (const t of [schema.issues, schema.repos]) await db.delete(t);
  await db.insert(schema.repos).values([
    { repo: 'a/quiet', path: '/code/quiet', lastCommitAt: NOW - 10 * 86_400, visibility: 'shown' },
    { repo: 'b/busy', path: '/code/busy', lastCommitAt: NOW - 3 * 86_400, visibility: 'shown' },
    { repo: 'c/hidden', path: '/code/hidden', lastCommitAt: NOW, visibility: 'hidden' },
  ]);
});

/** #71: capture picks a visible repo, most recently active first, and files straight into it. */
describe('captureTargets', () => {
  it('lists visible repos only, most recent activity first', async () => {
    expect((await captureTargets(NOW)).map((t) => t.repo)).toEqual(['b/busy', 'a/quiet']);
  });

  it('counts a recent issue update as activity, not just a local commit', async () => {
    await db.insert(schema.issues).values({
      nodeId: 'I_1',
      kind: 'Issue',
      repo: 'a/quiet',
      number: 1,
      title: 't',
      updatedAt: NOW - 60,
    });
    expect((await captureTargets(NOW)).map((t) => t.repo)).toEqual(['a/quiet', 'b/busy']);
  });
});

describe('resolveCaptureTarget', () => {
  it('resolves a key naming an offered repo', async () => {
    const targets = await captureTargets(NOW);
    expect(resolveCaptureTarget('a/quiet', targets)?.repo).toBe('a/quiet');
  });

  it('refuses an empty, non-string, hidden or unknown key', async () => {
    const targets = await captureTargets(NOW);
    expect(resolveCaptureTarget('', targets)).toBeNull();
    expect(resolveCaptureTarget(42, targets)).toBeNull();
    expect(resolveCaptureTarget('c/hidden', targets)).toBeNull();
    expect(resolveCaptureTarget('alice/gadgets', targets)).toBeNull();
  });
});

/**
 * #23's guarantee is a negative one — that a capture with no target writes NOTHING. The sheet's
 * disabled button is a courtesy; this is the defence.
 */
describe('captureNewIssue — a target that cannot be resolved', () => {
  it('refuses a hidden repo and writes nothing', async () => {
    const result = await captureNewIssue({ key: 'c/hidden', title: 'a real title', body: '' });
    expect(result.issue.ok).toBe(false);
    expect(await db.select().from(schema.issues)).toHaveLength(0);
  });

  it('refuses an empty key', async () => {
    const result = await captureNewIssue({ key: '', title: 'a real title', body: '' });
    expect(result.issue).toEqual({ ok: false, error: 'that repo is not one oparna shows' });
  });
});
