import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

vi.mock('./github/client', () => ({
  graphql: vi.fn(),
  restPost: vi.fn(),
  GitHubError: class GitHubError extends Error {},
}));

const { graphql } = await import('./github/client');
const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { applyTagLocally, pushTag } = await import('./tagWrite');
const { forgetLabel } = await import('./github/mutations');
const { listFailures } = await import('./writes');

const mockGraphql = vi.mocked(graphql);

/** GraphQL as GitHub would answer it: the label exists; mutations succeed unless `fail` names one. */
function github(fail?: (labelableId: string) => boolean) {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];
  mockGraphql.mockImplementation(async (query: string, variables = {}) => {
    calls.push({ query, variables });
    if (query.includes('LabelId')) return { data: { repository: { label: { id: 'L_later' } } } } as never;
    if (fail?.(variables.labelableId as string)) throw new Error('GitHub said no');
    return { data: {} } as never;
  });
  return calls;
}

async function labelsOf(id: string) {
  const [row] = await db.select().from(schema.issues).where(eq(schema.issues.nodeId, id));
  return { labels: JSON.parse(row.labels) as string[], localWriteAt: row.localWriteAt };
}

beforeAll(() => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
});

beforeEach(async () => {
  mockGraphql.mockReset();
  forgetLabel('a/one', 'later');
  forgetLabel('b/two', 'later');
  for (const t of [schema.writeFailures, schema.issueAssignees, schema.issues]) await db.delete(t);
  await db.insert(schema.issues).values([
    { nodeId: 'I_1', kind: 'Issue', repo: 'a/one', number: 1, title: 'one', labels: '["bug"]' },
    { nodeId: 'I_2', kind: 'Issue', repo: 'b/two', number: 2, title: 'two', labels: '[]' },
    { nodeId: 'I_3', kind: 'Issue', repo: 'b/two', number: 3, title: 'three', labels: '["later"]' },
  ]);
});

describe('tagging Later', () => {
  it('shows on the mirror at once, then adds the label on GitHub', async () => {
    const calls = github();

    const ready = await applyTagLocally(['I_1'], 'later', true);
    expect(await labelsOf('I_1')).toMatchObject({ labels: ['bug', 'later'] });
    expect((await labelsOf('I_1')).localWriteAt).not.toBeNull();

    expect(await pushTag(ready, 'later', true)).toEqual({ ok: 1, failed: 0 });
    const add = calls.find((c) => c.query.includes('AddLabels'));
    expect(add?.variables).toEqual({ labelableId: 'I_1', labelIds: ['L_later'] });
  });

  it('skips an item that already has it, and writes the rest across repos', async () => {
    const calls = github();

    const ready = await applyTagLocally(['I_1', 'I_2', 'I_3', 'I_2'], 'later', true);
    expect(ready.map((r) => r.issueNodeId)).toEqual(['I_1', 'I_2']);

    await pushTag(ready, 'later', true);
    expect(calls.filter((c) => c.query.includes('AddLabels'))).toHaveLength(2);
  });

  it('rolls back the one GitHub refused, disarms its guard and records it', async () => {
    github((id) => id === 'I_2');

    const ready = await applyTagLocally(['I_1', 'I_2'], 'later', true);
    expect(await pushTag(ready, 'later', true)).toEqual({ ok: 1, failed: 1 });

    expect(await labelsOf('I_1')).toMatchObject({ labels: ['bug', 'later'] });
    expect(await labelsOf('I_2')).toEqual({ labels: [], localWriteAt: null });

    const [failure] = await listFailures();
    expect([failure.issueNodeId, failure.what, failure.attempted]).toEqual(['I_2', 'label', 'tag it Later']);
  });

  it('untags with removeLabelsFromLabelable', async () => {
    const calls = github();

    const ready = await applyTagLocally(['I_3'], 'later', false);
    expect(await labelsOf('I_3')).toMatchObject({ labels: [] });

    await pushTag(ready, 'later', false);
    expect(calls.some((c) => c.query.includes('RemoveLabels'))).toBe(true);
  });
});
