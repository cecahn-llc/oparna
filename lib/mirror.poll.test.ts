import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The mirror's write side over a mocked GitHub (#79 review): what a poll stamps, re-keys and
 * sweeps. Kept apart from `mirror.test.ts`, which drives the real repoItems with no mock.
 */

vi.mock('./github/client', () => ({ graphqlPartial: vi.fn() }));

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { graphqlPartial } = await import('./github/client');
const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { pollRepoBatch, pollRepos, pruneOrphans, freshnessOf, mirrorFreshness, upsertRepoItem } =
  await import('./mirror');
const { dueWindow } = await import('./poll');

const mockGql = vi.mocked(graphqlPartial);
const pg = (nodes: unknown[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes });
const iso = (s: number) => new Date(s * 1000).toISOString();
const pollState = async (repo: string) =>
  (await db.select().from(schema.repoPollState)).find((r) => r.repo === repo);

beforeAll(() => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
});

beforeEach(async () => {
  mockGql.mockReset();
  await db.delete(schema.issueAssignees);
  await db.delete(schema.issues);
  await db.delete(schema.repoPollState);
  await db.delete(schema.remoteStarts);
  await db.delete(schema.repoColours);
  await db.delete(schema.repos);
});

describe('a full pass that cannot read every open item', () => {
  it('is stamped full, prunes nothing, and is not due again on the next tick', async () => {
    await db.insert(schema.repos).values({ repo: 'a/big', path: '/a/big', visibility: 'shown' });
    const now = Math.floor(Date.now() / 1000);
    await upsertRepoItem({
      nodeId: 'I_stale', kind: 'Issue', repo: 'a/big', number: 9, title: 'old', state: 'OPEN',
      stateReason: null, headRefName: null, url: '', author: null, authorAvatarUrl: null,
      updatedAt: now - 99_999, assignees: [], parentNodeId: null, subIssuesTotal: 0,
      subIssuesCompleted: 0, labels: [], closedAt: null, mergedAt: null, isDraft: false,
      closingRefs: [],
    });
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'a/big',
          openIssues: { totalCount: 4000 },
          openPrsCount: { totalCount: 0 },
          issues: pg([]),
          pullRequests: pg([]),
          open: pg([]),
          // openPrs missing → open set incomplete
        },
      },
      rateLimit: { cost: 90, remaining: 4000, limit: 5000 },
      errors: [],
    } as never);

    const res = await pollRepoBatch([{ repo: 'a/big', since: now - 30 * 86_400, full: true }]);
    expect(res.results[0]).toMatchObject({ error: null, removed: 0 });
    // Not pruned: an incomplete open set must never delete.
    expect((await db.select().from(schema.issues)).map((r) => r.nodeId)).toEqual(['I_stale']);

    const st = await pollState('a/big');
    expect(st?.lastFullAt).toBe(st?.lastSuccessAt);
    // Five minutes on — the old bug re-ran the full pass here, every time.
    const later = dueWindow('a/big', st, now + 5 * 60, false);
    expect(later?.full ?? false).toBe(false);
  });
});

describe('canonical repo names', () => {
  it('re-keys a repo, its poll state, colour and starts to the name GitHub answers with', async () => {
    await db.insert(schema.repos).values({ repo: 'alice/Widgets', path: '/code/widgets' });
    await db.insert(schema.repoColours).values({ repo: 'alice/Widgets', hue: 3 });
    await db
      .insert(schema.remoteStarts)
      .values({ repo: 'alice/Widgets', session: 's1' });
    const now = Math.floor(Date.now() / 1000);
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'cecahn-llc/oparna',
          openIssues: { totalCount: 1 },
          openPrsCount: { totalCount: 0 },
          issues: pg([
            {
              __typename: 'Issue', id: 'I_1', number: 1, title: 'x', state: 'OPEN',
              updatedAt: iso(now - 10), repository: { nameWithOwner: 'cecahn-llc/oparna' },
            },
          ]),
          pullRequests: pg([]),
          open: pg([{ __typename: 'Issue', id: 'I_1', updatedAt: iso(now - 10) }]),
          openPrs: pg([]),
        },
      },
      rateLimit: { cost: 1, remaining: 4999, limit: 5000 },
      errors: [],
    } as never);

    await pollRepos([{ repo: 'alice/Widgets', since: now - 86_400, full: true }]);

    expect((await db.select().from(schema.repos)).map((r) => [r.repo, r.openCount])).toEqual([
      ['cecahn-llc/oparna', 1],
    ]);
    expect((await db.select().from(schema.repoPollState)).map((r) => r.repo)).toEqual(['cecahn-llc/oparna']);
    expect((await db.select().from(schema.repoColours)).map((r) => r.repo)).toEqual(['cecahn-llc/oparna']);
    expect((await db.select().from(schema.remoteStarts)).map((r) => r.repo)).toEqual(['cecahn-llc/oparna']);
    // The item survived the orphan sweep, because the repo now has the name its rows carry.
    expect((await db.select().from(schema.issues)).map((r) => r.repo)).toEqual(['cecahn-llc/oparna']);
  });

  it('re-keys from the change probe too, and reads content under the new name', async () => {
    await db.insert(schema.repos).values({ repo: 'old/name', path: '/code/name' });
    const now = Math.floor(Date.now() / 1000);
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'new/name',
          databaseId: 4242,
          openIssues: { totalCount: 0 },
          openPrsCount: { totalCount: 0 },
          newestIssue: { nodes: [{ updatedAt: iso(now - 5) }] },
          newestPr: { nodes: [] },
        },
      },
      rateLimit: { cost: 1, remaining: 4999, limit: 5000 },
      errors: [],
    } as never);
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'new/name',
          openIssues: { totalCount: 0 },
          openPrsCount: { totalCount: 0 },
          issues: pg([]),
          pullRequests: pg([]),
        },
      },
      rateLimit: { cost: 1, remaining: 4998, limit: 5000 },
      errors: [],
    } as never);

    await pollRepos([{ repo: 'old/name', since: now - 3600, full: false }]);

    expect(mockGql.mock.calls[1][1]).toMatchObject({ o0: 'new', n0: 'name' });
    expect((await db.select().from(schema.repoPollState)).map((r) => r.repo)).toEqual(['new/name']);
    expect((await db.select().from(schema.repos)).map((r) => r.repo)).toEqual(['new/name']);
    // And GitHub's id, which is what lets discovery place a checkout whose origin changes later.
    expect((await db.select().from(schema.repos)).map((r) => r.githubId)).toEqual([4242]);
  });

  it('moves items the incremental pass didn’t touch to the new name too', async () => {
    await db.insert(schema.repos).values({ repo: 'old/name', path: '/code/name' });
    await db.insert(schema.issues).values({
      nodeId: 'untouched',
      kind: 'Issue',
      repo: 'old/name',
      number: 3,
      title: 'quiet',
      state: 'OPEN',
    } as never);
    const now = Math.floor(Date.now() / 1000);
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'new/name',
          databaseId: 1,
          openIssues: { totalCount: 1 },
          openPrsCount: { totalCount: 0 },
          newestIssue: { nodes: [{ updatedAt: iso(now - 999_999) }] },
          newestPr: { nodes: [] },
        },
      },
      rateLimit: { cost: 1, remaining: 4999, limit: 5000 },
      errors: [],
    } as never);
    await pollRepos([{ repo: 'old/name', since: now - 3600, full: false }]);
    expect((await db.select().from(schema.issues)).map((r) => [r.nodeId, r.repo])).toEqual([
      ['untouched', 'new/name'],
    ]);
  });

  it('sweeps rows from repos that are not discovered, case-insensitively', async () => {
    await db.insert(schema.repos).values({ repo: 'Cecahn-LLC/oparna', path: '/x' });
    await db.insert(schema.issues).values([
      { nodeId: 'keep', kind: 'Issue', repo: 'cecahn-llc/oparna', title: 'k' },
      { nodeId: 'board-era', kind: 'Issue', repo: 'alice/widgets', title: 'b' },
      { nodeId: 'draft', kind: 'DraftIssue', repo: null, title: 'd' },
    ] as never);
    expect(await pruneOrphans()).toBe(2);
    expect((await db.select().from(schema.issues)).map((r) => r.nodeId)).toEqual(['keep']);
  });
});

describe('freshness', () => {
  it('ignores auto-hidden repos', async () => {
    const now = Math.floor(Date.now() / 1000);
    await db.insert(schema.repos).values([
      { repo: 'a/live', path: '/l', visibility: 'shown' },
      // Auto, nothing recent, nothing open: polled, shown nowhere.
      { repo: 'a/dead', path: '/d', visibility: 'auto', lastCommitAt: 0, openCount: 0 },
    ]);
    await db.insert(schema.repoPollState).values([
      { repo: 'a/live', lastSuccessAt: now - 30 },
      { repo: 'a/dead', lastError: 'NOT_FOUND: gone', lastAttemptAt: now },
    ]);
    const f = await mirrorFreshness();
    expect(f).toMatchObject({ oldestSuccessAt: now - 30, anyFailing: false, unreadable: [] });
  });

  it('reports a visible repo that never succeeded apart from the stamp', () => {
    const f = freshnessOf(
      ['a/live', 'a/gone'],
      [
        { repo: 'a/live', lastSuccessAt: 100, lastError: null },
        { repo: 'a/gone', lastSuccessAt: null, lastError: 'NOT_FOUND: gone' },
      ],
    );
    expect(f).toEqual({
      oldestSuccessAt: 100,
      anyFailing: false,
      neverSynced: false,
      firstError: null,
      unreadable: ['a/gone'],
    });
  });

  it('still fails loudly when nothing has ever been read', () => {
    const f = freshnessOf(['a/x'], [{ repo: 'a/x', lastSuccessAt: null, lastError: 'Bad credentials' }]);
    expect(f.anyFailing).toBe(true);
    expect(f.firstError).toBe('a/x: Bad credentials');
  });

  it('withholds the stamp while a repo still awaits its first read', () => {
    const f = freshnessOf(['a/x', 'a/new'], [{ repo: 'a/x', lastSuccessAt: 100, lastError: null }]);
    expect(f.oldestSuccessAt).toBeNull();
  });
});
