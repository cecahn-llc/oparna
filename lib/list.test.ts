import { beforeEach, describe, expect, it, vi } from 'vitest';

// The live In progress snapshot runs git over every repo's checkout; these tests inject their own.
vi.mock('./inProgress', () => ({ inProgressSet: async () => new Set<string>() }));

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { buildList, openPrCount } = await import('./list');

/**
 * The list, exercised through `buildList` against a real database rather than a hand-built array:
 * the interesting cases — a parent in a hidden repo, a closed item past the window — are properties
 * of the query, not of the algorithm.
 */

const NOW = 2_000_000_000;
const DAY = 86_400;

async function repo(name: string, visibility: 'auto' | 'shown' | 'hidden' = 'shown') {
  await db.insert(schema.repos).values({ repo: name, path: `/code/${name}`, visibility });
}

let n = 0;
async function item(opts: {
  repo?: string;
  kind?: 'Issue' | 'PullRequest';
  state?: 'OPEN' | 'CLOSED' | 'MERGED';
  updatedAt?: number;
  closedAt?: number | null;
  mergedAt?: number | null;
  parent?: string;
  id?: string;
  labels?: string[];
}): Promise<string> {
  n += 1;
  const id = opts.id ?? `I_${n}`;
  await db.insert(schema.issues).values({
    nodeId: id,
    kind: opts.kind ?? 'Issue',
    repo: opts.repo ?? 'a/one',
    number: n,
    title: `Item ${n}`,
    state: opts.state ?? 'OPEN',
    updatedAt: opts.updatedAt ?? NOW - n,
    closedAt: opts.closedAt ?? null,
    mergedAt: opts.mergedAt ?? null,
    parentNodeId: opts.parent ?? null,
    labels: JSON.stringify(opts.labels ?? []),
  });
  return id;
}

const ids = (rows: { id: string; children?: { id: string }[] }[]) => rows.map((r) => r.id);

beforeEach(async () => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
  for (const t of [schema.issueAssignees, schema.issues, schema.repos]) await db.delete(t);
  n = 0;
  await repo('a/one');
  await repo('b/two');
});

describe('Active and Done', () => {
  it('Active is every open item across repos, newest-updated first', async () => {
    const older = await item({ repo: 'a/one', updatedAt: NOW - 100 });
    const newer = await item({ repo: 'b/two', updatedAt: NOW - 10 });
    await item({ state: 'CLOSED', closedAt: NOW - 5 });

    const { rows } = await buildList('issues', { state: 'active', now: NOW });
    expect(ids(rows)).toEqual([newer, older]);
  });

  it('Done is closed within 30 days, and not under Active', async () => {
    const recent = await item({ state: 'CLOSED', closedAt: NOW - 3 * DAY });
    await item({ state: 'CLOSED', closedAt: NOW - 40 * DAY });

    const done = await buildList('issues', { state: 'done', now: NOW });
    expect(ids(done.rows)).toEqual([recent]);
    const active = await buildList('issues', { state: 'active', now: NOW });
    expect(active.rows).toHaveLength(0);
  });

  it('a merged PR is Done by its merge time', async () => {
    const merged = await item({
      kind: 'PullRequest',
      state: 'MERGED',
      mergedAt: NOW - DAY,
      closedAt: NOW - DAY,
    });
    await item({ kind: 'Issue', state: 'CLOSED', closedAt: NOW - DAY });

    const { rows } = await buildList('pull_requests', { state: 'done', now: NOW });
    expect(ids(rows)).toEqual([merged]);
    expect(rows[0].state).toBe('MERGED');
  });

  it('keeps issues and PRs apart', async () => {
    const issue = await item({ kind: 'Issue' });
    const pr = await item({ kind: 'PullRequest' });
    expect(ids((await buildList('issues', { state: 'active', now: NOW })).rows)).toEqual([issue]);
    expect(ids((await buildList('pull_requests', { state: 'active', now: NOW })).rows)).toEqual([
      pr,
    ]);
  });
});

describe('repos', () => {
  it('leaves out hidden repos entirely', async () => {
    await repo('c/hidden', 'hidden');
    await item({ repo: 'c/hidden' });
    const shown = await item({ repo: 'a/one' });

    const { rows, repos } = await buildList('issues', { state: 'active', now: NOW });
    expect(ids(rows)).toEqual([shown]);
    expect(repos.map((r) => r.repo)).toEqual(['a/one']);
  });

  it('filters to the chosen repos, while the chips still offer every repo on the tab', async () => {
    const one = await item({ repo: 'a/one', updatedAt: NOW - 50 });
    await item({ repo: 'b/two', updatedAt: NOW - 1 });

    const { rows, repos } = await buildList('issues', {
      state: 'active',
      repos: ['a/one'],
      now: NOW,
    });
    expect(ids(rows)).toEqual([one]);
    // Most recently active first, with counts.
    expect(repos.map((r) => [r.repo, r.count])).toEqual([
      ['b/two', 1],
      ['a/one', 1],
    ]);
  });

  it('offers a chip only for repos with something on this tab', async () => {
    await item({ repo: 'a/one' });
    await item({ repo: 'b/two', state: 'CLOSED', closedAt: NOW - DAY });

    const { repos } = await buildList('issues', { state: 'active', now: NOW });
    expect(repos.map((r) => r.repo)).toEqual(['a/one']);
  });
});

describe('nesting', () => {
  it('puts a child under its parent and takes it out of the top level', async () => {
    const parent = await item({ updatedAt: NOW - 100 });
    const a = await item({ parent, updatedAt: NOW - 1 });
    const b = await item({ parent, updatedAt: NOW - 2 });

    const { rows } = await buildList('issues', { state: 'active', now: NOW });
    expect(ids(rows)).toEqual([parent]);
    expect(ids(rows[0].children ?? [])).toEqual([a, b]);
  });

  it('leaves a child top-level when its parent is not in the list', async () => {
    await repo('c/hidden', 'hidden');
    const parent = await item({ repo: 'c/hidden' });
    const child = await item({ parent });

    const { rows } = await buildList('issues', { state: 'active', now: NOW });
    expect(ids(rows)).toEqual([child]);
  });

  it('flattens a grandchild to one level rather than recursing', async () => {
    const top = await item({});
    const mid = await item({ parent: top });
    const leaf = await item({ parent: mid });

    const { rows } = await buildList('issues', { state: 'active', now: NOW });
    expect(ids(rows)).toEqual([top]);
    expect(ids(rows[0].children ?? []).sort()).toEqual([mid, leaf].sort());
  });

  it('survives a parent cycle rather than hanging', async () => {
    await item({ id: 'X', parent: 'Y' });
    await item({ id: 'Y', parent: 'X' });
    const { rows } = await buildList('issues', { state: 'active', now: NOW });
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe('openPrCount', () => {
  it('counts open PRs in visible repos only', async () => {
    await repo('c/hidden', 'hidden');
    await item({ kind: 'PullRequest' });
    await item({ kind: 'PullRequest', repo: 'b/two' });
    await item({ kind: 'PullRequest', repo: 'c/hidden' });
    await item({ kind: 'PullRequest', state: 'MERGED', mergedAt: NOW });
    await item({ kind: 'Issue' });

    expect(await openPrCount(NOW)).toBe(2);
  });
});

describe('tags (#72)', () => {
  it('reads In progress from the snapshot and Later / Discuss from labels', async () => {
    const a = await item({ repo: 'a/one', labels: ['discuss', 'bug'] });
    const { rows } = await buildList('issues', {
      state: 'active',
      now: NOW,
      inProgress: new Set(['a/one#1']),
    });
    expect(rows.find((r) => r.id === a)?.tags).toEqual(['in-progress', 'discuss']);
  });

  it('filters to a tag, combined with the repo filter, and keeps every repo chip', async () => {
    const inA = await item({ repo: 'a/one', labels: ['discuss'] });
    await item({ repo: 'a/one' });
    await item({ repo: 'b/two', labels: ['discuss'] });

    const both = await buildList('issues', { state: 'active', now: NOW, tags: ['discuss'], inProgress: new Set() });
    expect(both.rows).toHaveLength(2);
    expect(both.repos.map((c) => c.repo).sort()).toEqual(['a/one', 'b/two']);

    const one = await buildList('issues', {
      state: 'active',
      now: NOW,
      repos: ['a/one'],
      tags: ['discuss'],
      inProgress: new Set(),
    });
    expect(ids(one.rows)).toEqual([inA]);
    // Counts are within the repo filter and before the tag filter.
    expect(one.tagCounts).toEqual({ 'in-progress': 0, later: 0, discuss: 1 });
  });

  it('ANDs several tags', async () => {
    const both = await item({ labels: ['later', 'discuss'] });
    await item({ labels: ['later'] });
    const { rows } = await buildList('issues', {
      state: 'active',
      now: NOW,
      tags: ['later', 'discuss'],
      inProgress: new Set(),
    });
    expect(ids(rows)).toEqual([both]);
  });
});
