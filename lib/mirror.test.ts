import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { upsertRepoItem, pruneRepo, DONE_WINDOW_DAYS, FLIP_BACK_GUARD_S } = await import('./mirror');
import type { RepoItem } from './github/repoItems';

const NOW = 1_800_000_000;
const DAY = 86_400;

function item(n: number, over: Partial<RepoItem> = {}): RepoItem {
  return {
    nodeId: `I_${n}`,
    kind: 'Issue',
    repo: 'cecahn-llc/oparna',
    number: n,
    title: `Issue ${n}`,
    state: 'OPEN',
    stateReason: null,
    headRefName: null,
    url: `https://github.com/cecahn-llc/oparna/issues/${n}`,
    author: 'dk',
    authorAvatarUrl: null,
    updatedAt: NOW - 100,
    assignees: [],
    parentNodeId: null,
    subIssuesTotal: 0,
    subIssuesCompleted: 0,
    labels: [],
    closedAt: null,
    mergedAt: null,
    isDraft: false,
    closingRefs: [],
    ...over,
  };
}

const row = async (nodeId: string) =>
  (await db.select().from(schema.issues)).find((r) => r.nodeId === nodeId);

beforeAll(() => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
});

beforeEach(async () => {
  await db.delete(schema.issueAssignees);
  await db.delete(schema.issues);
});

describe('upsertRepoItem', () => {
  it('stores labels, closing refs and assignees', async () => {
    await upsertRepoItem(
      item(1, {
        kind: 'PullRequest',
        headRefName: '70-mirror',
        labels: ['later'],
        closingRefs: ['cecahn-llc/oparna#70'],
        assignees: [{ login: 'dk', name: null, avatarUrl: 'u' }],
      }),
    );
    const r = await row('I_1');
    expect(r?.headRefName).toBe('70-mirror');
    expect(JSON.parse(r!.labels)).toEqual(['later']);
    expect(JSON.parse(r!.closingRefs)).toEqual(['cecahn-llc/oparna#70']);
    expect(await db.select().from(schema.issueAssignees)).toHaveLength(1);
  });

  it('reports a change only when GitHub moved updatedAt', async () => {
    expect(await upsertRepoItem(item(1))).toBe(true);
    expect(await upsertRepoItem(item(1))).toBe(false);
    expect(await upsertRepoItem(item(1, { updatedAt: NOW }))).toBe(true);
  });

  it('never lets a copy older than a local write flip the row back', async () => {
    await upsertRepoItem(item(1));
    // oparna closes it locally, ahead of GitHub.
    await db
      .update(schema.issues)
      .set({ state: 'CLOSED', stateReason: 'COMPLETED', localWriteAt: NOW });

    // A poll that read GitHub before the write landed still says OPEN.
    await upsertRepoItem(item(1, { updatedAt: NOW - 5 }), NOW + 60);
    expect((await row('I_1'))?.state).toBe('CLOSED');

    // Once GitHub has the write, its copy is newer and wins — and the guard is spent.
    await upsertRepoItem(item(1, { state: 'CLOSED', stateReason: 'COMPLETED', updatedAt: NOW + 1 }));
    const r = await row('I_1');
    expect(r?.state).toBe('CLOSED');
    expect(r?.localWriteAt).toBeNull();
  });

  it('lets GitHub’s copy win once the guard lapses, for a write GitHub never registered', async () => {
    await upsertRepoItem(item(1, { updatedAt: NOW - 100 }));
    // A write that changed nothing on GitHub — its updatedAt will never pass the guard.
    await db.update(schema.issues).set({ title: 'stale local', localWriteAt: NOW });

    await upsertRepoItem(item(1, { title: 'from GitHub', updatedAt: NOW - 100 }), NOW + 60);
    expect((await row('I_1'))?.title).toBe('stale local');

    await upsertRepoItem(
      item(1, { title: 'from GitHub', updatedAt: NOW - 100 }),
      NOW + FLIP_BACK_GUARD_S + 1,
    );
    const r = await row('I_1');
    expect(r?.title).toBe('from GitHub');
    expect(r?.localWriteAt).toBeNull();
  });
});

describe('pruneRepo (full pass)', () => {
  it('removes open rows missing from the open set, and closed rows past the Done window', async () => {
    const old = NOW - (DONE_WINDOW_DAYS + 15) * DAY;
    await upsertRepoItem(item(1)); // open, seen
    await upsertRepoItem(item(2)); // open, not seen → deleted/transferred
    await upsertRepoItem(item(3, { state: 'CLOSED', closedAt: NOW - 10 * DAY, updatedAt: NOW - 10 * DAY }));
    await upsertRepoItem(item(4, { state: 'CLOSED', closedAt: old, updatedAt: old }));
    await upsertRepoItem(
      item(5, { kind: 'PullRequest', state: 'MERGED', mergedAt: old, closedAt: old, updatedAt: old }),
    );
    await upsertRepoItem(item(6, { repo: 'cecahn-llc/other' })); // another repo — untouched

    const removed = await pruneRepo('cecahn-llc/oparna', new Set(['I_1']), NOW);

    expect(removed).toBe(3);
    const left = (await db.select().from(schema.issues)).map((r) => r.nodeId).sort();
    expect(left).toEqual(['I_1', 'I_3', 'I_6']);
  });

  it('keeps a row oparna just wrote even if the open set does not have it yet', async () => {
    await upsertRepoItem(item(1));
    await db.update(schema.issues).set({ localWriteAt: NOW - 30 });
    expect(await pruneRepo('cecahn-llc/oparna', new Set(), NOW)).toBe(0);
  });
});
